from __future__ import annotations

import re
from pathlib import Path

from psycopg2 import IntegrityError

from odoo.exceptions import AccessError, ValidationError
from odoo.tests import tagged
from odoo.tests.common import TransactionCase, new_test_user

from odoo.addons.kakigori_theme.contrast_math import clamp_accent
from odoo.addons.kakigori_theme.models.res_company import (
    ACCENT_TEMPLATES,
    GLASS_BOOLEANS,
    GLASS_DEFAULTS,
    GLASS_FIELDS,
    GLASS_PRESETS,
    GLASS_SELECTIONS,
)

SCSS = Path(__file__).parents[1] / 'static/src/scss/primary_variables.scss'

HEX_OK = ['#2f5bd3', '#ABC', '#abcdef', '#000', '#FFFFFF']
HEX_BAD = [
    'red',
    '2f5bd3',
    '#12345',
    '#1234567',
    '#12g456',
    '#ffffffff',
    '#fff;}',
    '#fff;}body{display:none}',
    'url(https://evil.example/x)',
    '#ffffff\n',
    ' #fff',
    'rgb(0,0,0)',
    'expression(alert(1))',
    '#fff"><script>',
]
INJECTION = ['', 'clear"><script>', 'aurora;}', "x' OR 1=1 --", 'CLEAR', 'clear ', 'oklch(0 0 0)']


@tagged('post_install', '-at_install')
class TestGlassOptions(TransactionCase):
    """Cover defaults, validation (positive and negative), and access control."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.company = cls.env['res.company'].create({'name': 'Glass Co'})
        cls.admin = new_test_user(cls.env, login='glass_admin', groups='base.group_system')
        cls.manager = new_test_user(
            cls.env, login='glass_manager', groups='base.group_user,base.group_erp_manager'
        )
        cls.user = new_test_user(cls.env, login='glass_user', groups='base.group_user')

    # ----------------------------------------------------------
    # Defaults / tables
    # ----------------------------------------------------------

    def test_defaults_equal_design(self):
        values = self.company._glass_clean()
        self.assertEqual(values, GLASS_DEFAULTS | {n: '' for n in ('glass_accent_custom_light', 'glass_accent_custom_dark', 'glass_accent_custom_dash')})
        self.assertEqual(set(values), set(GLASS_FIELDS))
        self.assertEqual(values['glass_font_size'], 13)
        self.assertTrue(all(values[b] is GLASS_DEFAULTS[b] for b in GLASS_BOOLEANS))

    def test_presets_cover_every_variant(self):
        self.assertEqual(set(GLASS_PRESETS), {k for k, _l in GLASS_SELECTIONS['glass_variant']})
        for preset in GLASS_PRESETS.values():
            for name, value in preset.items():
                self.assertIn(value, {k for k, _l in GLASS_SELECTIONS[name]})
        for name, value in GLASS_PRESETS['clear'].items():
            self.assertEqual(GLASS_DEFAULTS[name], value)

    def test_every_glass_field_default_comes_from_glass_defaults(self):
        """kakigori#334: no field repeats its default as a literal; a field without a default has an empty design value."""
        company = self.env['res.company']
        given = company.default_get(list(GLASS_FIELDS))
        for name in GLASS_FIELDS:
            with self.subTest(name=name):
                if name in given:
                    self.assertEqual(given[name], GLASS_DEFAULTS[name])
                    self.assertIs(type(given[name]), type(GLASS_DEFAULTS[name]))
                else:
                    self.assertFalse(GLASS_DEFAULTS[name])

    def test_picture_constraint_checks_exactly_the_picture_names(self):
        """kakigori#334: the favicon has its own constraint, so the shared list never carries it."""
        names = self.env['res.company']._glass_picture_names()
        self.assertNotIn('favicon', names)
        self.assertEqual(set(names), set(self.env['res.company']._check_glass_images._constrains))
        self.assertEqual(len(names), len(set(names)))

    def test_accent_table_equals_scss_copy(self):
        text = SCSS.read_text()
        block = re.search(r'\$glass-accent-templates:\s*\((.*?)\n\);', text, re.S).group(1)
        scss = [
            (key, int(hue), float(chroma))
            for key, hue, chroma in re.findall(r'"([a-z]+)":\s*\((\d+),\s*([\d.]+)\)', block)
        ]
        self.assertEqual(len(ACCENT_TEMPLATES), 16)
        self.assertEqual(scss, [(k, h, c) for k, _label, h, c in ACCENT_TEMPLATES])
        self.assertEqual(
            [k for k, _l in GLASS_SELECTIONS['glass_accent_template']],
            [k for k, *_rest in ACCENT_TEMPLATES],
        )

    def test_popup_anim_scss_keys_equal_selection(self):
        block = re.search(r'\$glass-popup-anims:\s*\((.*?)\n\);', SCSS.read_text(), re.S).group(1)
        self.assertEqual(
            re.findall(r'^\s*"([a-z-]+)":', block, re.M),
            [k for k, _l in GLASS_SELECTIONS['glass_popup_anim']],
        )

    # ----------------------------------------------------------
    # Validation
    # ----------------------------------------------------------

    def test_every_selection_key_is_accepted(self):
        for name, selection in GLASS_SELECTIONS.items():
            for key, _label in selection:
                with self.subTest(field=name, key=key):
                    self.company.write({name: key})
                    self.assertEqual(self.company[name], key)

    def test_injected_selection_values_are_rejected(self):
        for name in GLASS_SELECTIONS:
            for value in INJECTION:
                with self.subTest(field=name, value=value):
                    try:
                        with self.cr.savepoint():
                            self.company.write({name: value})
                    except (ValueError, ValidationError, IntegrityError):
                        pass  # savepoint rolled back
                    else:
                        self.fail(f'{value!r} was accepted for {name}')
                    self.company.invalidate_recordset()
                    self.assertEqual(self.company[name], GLASS_DEFAULTS[name])

    def test_constraint_rejects_values_written_around_the_orm(self):
        for name in GLASS_SELECTIONS:
            with self.subTest(field=name):
                self.cr.execute(
                    f'UPDATE res_company SET {name} = %s WHERE id = %s',  # noqa: S608 (fixed field names)
                    ('evil"><script>', self.company.id),
                )
                self.company.invalidate_recordset()
                with self.assertRaises(ValidationError):
                    self.company._check_glass_options()
                # nothing unvalidated is delivered to the HTML/session
                self.assertEqual(self.company._glass_clean()[name], GLASS_DEFAULTS[name])
                self.cr.execute(
                    f'UPDATE res_company SET {name} = %s WHERE id = %s',  # noqa: S608
                    (GLASS_DEFAULTS[name], self.company.id),
                )
                self.company.invalidate_recordset()

    def test_hex_values(self):
        for field in ('glass_accent_custom_light', 'glass_accent_custom_dark'):
            for value in HEX_OK:
                with self.subTest(field=field, value=value):
                    self.company.write({field: value})
                    # delivered colours are readable on the worst surface of their mode (unchanged when they already are)
                    self.assertEqual(self.company._glass_clean()[field], clamp_accent(value, field.rsplit('_', 1)[1]))
            for value in ('', False):
                with self.subTest(field=field, value=value):
                    self.company.write({field: value})
                    self.assertEqual(self.company._glass_clean()[field], '')
            for value in HEX_BAD:
                with self.subTest(field=field, value=value):
                    with self.assertRaises(ValidationError), self.cr.savepoint():
                        self.company.write({field: value})

    def test_hex_written_around_the_orm_is_not_delivered(self):
        self.cr.execute(
            'UPDATE res_company SET glass_accent_custom_light = %s WHERE id = %s',
            ('#fff;}body{display:none}', self.company.id),
        )
        self.company.invalidate_recordset()
        self.assertEqual(self.company._glass_clean()['glass_accent_custom_light'], '')
        with self.assertRaises(ValidationError):
            self.company._check_glass_options()

    def test_font_size_range(self):
        for size in (12, 13, 16):
            self.company.write({'glass_font_size': size})
            self.assertEqual(self.company._glass_clean()['glass_font_size'], size)
        for size in (11, 17, 0, -1, 10**9):
            with self.subTest(size=size), self.assertRaises(ValidationError), self.cr.savepoint():
                self.company.write({'glass_font_size': size})

    def test_font_size_written_around_the_orm_is_not_delivered(self):
        self.cr.execute('UPDATE res_company SET glass_font_size = 400 WHERE id = %s', (self.company.id,))
        self.company.invalidate_recordset()
        self.assertEqual(self.company._glass_clean()['glass_font_size'], 13)

    def test_html_data_is_whitelisted(self):
        self.company.write({'glass_variant': 'aurora', 'glass_popup_anim': 'slide-up', 'glass_font_size': 15})
        data = self.company._glass_html_data()
        self.assertEqual(data['data-glass-variant'], 'aurora')
        self.assertEqual(data['data-glass-popup-anim'], 'slide-up')
        self.assertEqual(data['data-glass-font-size'], '15')
        self.assertEqual(
            set(data),
            {
                'data-glass-variant', 'data-glass-menu', 'data-glass-topbar', 'data-glass-tabs',
                'data-glass-buttons', 'data-glass-checkbox', 'data-glass-radio', 'data-glass-field',
                'data-glass-popup-anim', 'data-glass-accent', 'data-glass-font-size', 'data-glass-font-family',
            },
        )
        # no custom colors in the HTML at all
        self.assertFalse([v for v in data.values() if v.startswith('#')])

    # ----------------------------------------------------------
    # Access control
    # ----------------------------------------------------------

    def test_system_can_write(self):
        self.company.with_user(self.admin).write({'glass_variant': 'graphite', 'glass_font_size': 14})
        self.assertEqual(self.company.glass_variant, 'graphite')

    def test_non_system_cannot_write(self):
        for user in (self.user, self.manager):
            for name, value in (
                ('glass_variant', 'aurora'),
                ('glass_accent_custom_light', '#fff'),
                ('glass_font_size', 14),
                ('glass_bookmarks', False),
            ):
                with self.subTest(user=user.login, field=name), self.assertRaises(AccessError):
                    self.company.with_user(user).write({name: value})
        self.assertEqual(self.company._glass_clean()['glass_variant'], 'clear')

    def test_non_system_cannot_read_fields(self):
        for user in (self.user, self.manager):
            with self.subTest(user=user.login), self.assertRaises(AccessError):
                self.company.with_user(user).read(['glass_variant'])

    def test_new_company_gets_the_design_defaults(self):
        company = self.env['res.company'].with_user(self.admin).create({'name': 'Created By Admin'})
        self.assertEqual(company._glass_clean()['glass_variant'], 'clear')
        company._check_glass_options()

    def test_settings_round_trip_and_acl(self):
        settings = self.env['res.config.settings'].with_user(self.admin).create(
            {'company_id': self.company.id, 'glass_variant': 'aurora', 'glass_accent_custom_dark': '#8fb0ff'}
        )
        settings.execute()
        self.assertEqual(self.company.glass_variant, 'aurora')
        self.assertEqual(self.company.glass_accent_custom_dark, '#8fb0ff')
        for user in (self.user, self.manager):
            with self.subTest(user=user.login), self.assertRaises(AccessError):
                self.env['res.config.settings'].with_user(user).create({'glass_variant': 'graphite'})

    def test_settings_reject_bad_values(self):
        settings = self.env['res.config.settings'].with_user(self.admin).create({'company_id': self.company.id})
        with self.assertRaises(ValidationError), self.cr.savepoint():
            settings.write({'glass_accent_custom_light': '#fff;}'})
        with self.assertRaises(ValidationError), self.cr.savepoint():
            settings.write({'glass_font_size': 99})
