from __future__ import annotations

import json
import re
from pathlib import Path

from odoo.exceptions import AccessError, ValidationError
from odoo.tests import tagged
from odoo.tests.common import TransactionCase, new_test_user

from odoo.addons.muk_web_glass_theme.models.res_company import (
    ACCENT_TEMPLATES,
    GLASS_BOOLEANS,
    GLASS_DEFAULTS,
    GLASS_FIELDS,
    GLASS_PRESETS,
    GLASS_SELECTIONS,
)

MODULE = Path(__file__).parents[1]
DRAWER = MODULE / 'static/src/webclient/drawer'

HEX_BAD = [
    'red',
    '2f5bd3',
    '#12345g',
    '#fff;}',
    '#fff;}body{display:none}',
    'url(https://evil.example/x)',
    '#ffffffff',
    '#ffffff\n',
    '#fff"><script>',
    ['#fff'],
    7,
    True,
]
UNKNOWN_KEYS = [
    'name',
    'partner_id',
    'write_uid',
    'currency_id',
    'glass_foo',
    'glass_variant ',
    'GLASS_VARIANT',
    '',
    'glass_variant; DROP TABLE res_company',
]


@tagged('post_install', '-at_install')
class TestSaveOptions(TransactionCase):
    """``res.company.glass_save_options``: authorization, whitelist, strict types, atomicity."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.company = cls.env.company
        cls.other_company = cls.env['res.company'].create({'name': 'Elsewhere Co'})
        cls.admin = new_test_user(cls.env, login='glass_save_admin', groups='base.group_system')
        cls.manager = new_test_user(
            cls.env, login='glass_save_manager', groups='base.group_user,base.group_erp_manager'
        )
        cls.user = new_test_user(cls.env, login='glass_save_user', groups='base.group_user')
        cls.portal = new_test_user(cls.env, login='glass_save_portal', groups='base.group_portal')
        for user in (cls.admin, cls.manager, cls.user):
            user.company_ids = [(4, cls.company.id)]
            user.company_id = cls.company

    def _save(self, vals, user=None, company=None):
        company = company or self.company
        return company.with_user(user or self.admin).glass_save_options(vals)

    def _stored(self):
        self.company.invalidate_recordset()
        return self.company.sudo()._glass_clean()

    # ----------------------------------------------------------
    # Positive
    # ----------------------------------------------------------

    def test_admin_saves_every_option(self) -> None:
        vals = {
            'glass_variant': 'graphite',
            'glass_menu': 'top',
            'glass_topbar': 'tiles',
            'glass_tabs': 'boxed',
            'glass_buttons': 'square',
            'glass_checkbox': 'switch',
            'glass_radio': 'segmented',
            'glass_field': 'underline',
            'glass_popup_anim': 'slide-right',
            'glass_accent_template': 'forest',
            'glass_accent_custom_light': '#112233',
            'glass_accent_custom_dark': '#ABC',
            'glass_accent_custom_dash': '#c2410c',
            'glass_font_size': 15,
            'glass_rec_preview': False,
            'glass_print_preview': False,
            'glass_line_search': False,
            'glass_bookmarks': False,
            'glass_lang_switch': False,
            'glass_brand_name': 'Acme Corp',
            'glass_help_url': 'https://help.example.com/docs?a=1',
            'glass_debrand': True,
            'glass_debrand_title': False,
            'glass_debrand_powered': True,
            'glass_debrand_email': False,
            'glass_debrand_menu': True,
            'glass_debrand_errors': False,
            'glass_debrand_upgrade': True,
            'glass_debrand_db': False,
            'glass_login_design': 'split',
            'glass_login_bg': 'grid',
            'glass_login_mode': 'auto',
            'glass_login_headline': 'Hello <b>there</b>',
            'glass_login_subtext': 'Please sign in',
            'glass_login_logo': False,
            'glass_font_family': 'inter',
            'glass_pwa_name': 'Acme <App>',
            'glass_pwa_short_name': 'Acme',
            'glass_pwa_theme_color': '#102030',
            'glass_pwa_bg_color': '#F0E0D0',
            'glass_pwa_start': 'discuss',
            'glass_pwa_display': 'minimal-ui',
        }
        self.assertEqual(set(vals), set(GLASS_FIELDS))
        result = self._save(vals)
        expected = {k[len('glass_'):]: v for k, v in vals.items()}
        self.assertEqual({k: result[k] for k in expected}, expected)
        # ``ai_*``: booleans added by the optional muk_web_glass_theme_ai addon (own tests)
        self.assertEqual({k for k in result if not k.startswith('ai_')} - set(expected), {'has_favicon', 'has_login_bg', 'has_pwa_icon', 'has_pwa_icon_maskable', 'has_pwa_icon_ios', 'has_pwa_splash', 'has_default_sidebar_logo'})
        self.assertEqual(result, self.company.sudo()._glass_client_values())
        self.assertEqual(self._stored(), vals)

    def test_empty_dict_is_a_noop(self) -> None:
        before = self._stored()
        self.assertEqual(self._save({}), self.company.sudo()._glass_client_values())
        self.assertEqual(self._stored(), before)

    def test_clearing_custom_accent(self) -> None:
        self._save({'glass_accent_custom_light': '#112233'})
        for empty in (False, '', None):
            self._save({'glass_accent_custom_light': '#112233'})
            self._save({'glass_accent_custom_light': empty})
            self.assertEqual(self._stored()['glass_accent_custom_light'], '')

    def test_partial_save_keeps_other_options(self) -> None:
        self._save({'glass_variant': 'aurora'})
        self._save({'glass_font_size': 12})
        stored = self._stored()
        self.assertEqual((stored['glass_variant'], stored['glass_font_size']), ('aurora', 12))

    def test_every_preset_is_saveable(self) -> None:
        for variant, preset in GLASS_PRESETS.items():
            self._save({'glass_variant': variant, **preset})
            stored = self._stored()
            self.assertEqual(stored['glass_variant'], variant)
            for name, value in preset.items():
                self.assertEqual(stored[name], value)

    # ----------------------------------------------------------
    # Authorization
    # ----------------------------------------------------------

    def test_non_admin_is_denied_and_nothing_is_written(self) -> None:
        before = self._stored()
        for user in (self.manager, self.user, self.portal):
            with self.subTest(user=user.login):
                with self.assertRaises(AccessError):
                    self._save({'glass_variant': 'graphite'}, user=user)
                with self.assertRaises(AccessError):
                    self._save({}, user=user)
        self.assertEqual(self._stored(), before)

    def test_admin_cannot_save_a_company_of_someone_else(self) -> None:
        before = self.other_company.sudo()._glass_clean()
        self.assertNotIn(self.other_company, self.admin.company_ids)
        with self.assertRaises(AccessError):
            self._save({'glass_variant': 'graphite'}, company=self.other_company)
        self.other_company.invalidate_recordset()
        self.assertEqual(self.other_company.sudo()._glass_clean(), before)

    def test_requires_a_single_record(self) -> None:
        both = (self.company | self.other_company).with_user(self.admin)
        with self.assertRaises(ValueError):
            both.glass_save_options({'glass_variant': 'graphite'})

    # ----------------------------------------------------------
    # Whitelist
    # ----------------------------------------------------------

    def test_unknown_keys_are_rejected_without_echo(self) -> None:
        before = self._stored()
        name_before = self.company.name
        for key in UNKNOWN_KEYS:
            with self.subTest(key=key):
                with self.assertRaises(ValidationError) as ctx:
                    self._save({key: 'Hacked', 'glass_variant': 'graphite'})
                if key:
                    self.assertNotIn(key, str(ctx.exception))
        with self.assertRaises(ValidationError):
            self._save({1: 'x'})
        self.company.invalidate_recordset()
        self.assertEqual(self.company.name, name_before)
        self.assertEqual(self._stored(), before)

    def test_vals_must_be_a_dict(self) -> None:
        for bad in (None, [], ['glass_variant'], 'glass_variant', 3, [('glass_variant', 'clear')]):
            with self.subTest(vals=bad):
                with self.assertRaises(ValidationError):
                    self._save(bad)

    # ----------------------------------------------------------
    # Strict types and values
    # ----------------------------------------------------------

    def test_selection_values(self) -> None:
        before = self._stored()
        bad = ['', 'CLEAR', 'clear ', 'clear"><script>', 'aurora;}', None, False, 1, [], ['clear'], {}]
        for name in GLASS_SELECTIONS:
            for value in bad:
                with self.subTest(name=name, value=value):
                    with self.assertRaises(ValidationError):
                        self._save({name: value})
        self.assertEqual(self._stored(), before)

    def test_boolean_values_need_a_real_boolean(self) -> None:
        before = self._stored()
        for name in GLASS_BOOLEANS:
            for value in (1, 0, 'true', 'false', None, [], 'on'):
                with self.subTest(name=name, value=value):
                    with self.assertRaises(ValidationError):
                        self._save({name: value})
        self.assertEqual(self._stored(), before)

    def test_font_size_values(self) -> None:
        for value in (11, 17, 0, -1, 99999999999, '14', 14.0, 14.5, True, False, None, [], [14]):
            with self.subTest(value=value):
                with self.assertRaises(ValidationError):
                    self._save({'glass_font_size': value})
        for value in (12, 13, 14, 15, 16):
            self._save({'glass_font_size': value})
            self.assertEqual(self._stored()['glass_font_size'], value)

    def test_invalid_hex_is_rejected(self) -> None:
        before = self._stored()
        for name in ('glass_accent_custom_light', 'glass_accent_custom_dark'):
            for value in HEX_BAD:
                with self.subTest(name=name, value=value):
                    with self.assertRaises(ValidationError):
                        self._save({name: value})
        self.assertEqual(self._stored(), before)

    # ----------------------------------------------------------
    # Atomicity
    # ----------------------------------------------------------

    def test_partial_failure_writes_nothing(self) -> None:
        self._save({'glass_variant': 'clear', 'glass_font_size': 13})
        before = self._stored()
        bad_calls = (
            {'glass_variant': 'graphite', 'glass_accent_custom_light': '#fff;}'},
            {'glass_variant': 'graphite', 'glass_font_size': 99},
            {'glass_variant': 'graphite', 'glass_menu': 'nope'},
            {'glass_variant': 'graphite', 'glass_rec_preview': 1},
            {'glass_variant': 'graphite', 'name': 'Hacked'},
        )
        for vals in bad_calls:
            with self.subTest(vals=vals):
                with self.assertRaises(ValidationError):
                    self._save(vals)
                self.assertEqual(self._stored(), before)
                self.assertEqual(self.company.sudo().glass_variant, 'clear')

    def test_valid_options_survive_a_rejected_call(self) -> None:
        self._save({'glass_variant': 'aurora'})
        with self.assertRaises(ValidationError):
            self._save({'glass_variant': 'graphite', 'glass_font_size': 'big'})
        self.assertEqual(self._stored()['glass_variant'], 'aurora')

    # ----------------------------------------------------------
    # Shape of the exposed method / sync with the client constants
    # ----------------------------------------------------------

    def test_result_is_the_session_payload_only(self) -> None:
        result = self._save({'glass_variant': 'aurora'})
        self.assertNotIn('name', result)
        self.assertTrue(all(not key.startswith('glass_') for key in result))
        self.assertEqual(result['variant'], 'aurora')

    def test_drawer_constants_equal_the_server(self) -> None:
        source = (DRAWER / 'options.js').read_text()
        block = source.split('// glass-json:begin', 1)[1].split('// glass-json:end', 1)[0]
        data = json.loads(block[block.index('{'):block.rindex('}') + 1])
        self.assertEqual(
            data['defaults'],
            {k[len('glass_'):]: v for k, v in GLASS_DEFAULTS.items()},
        )
        self.assertEqual(
            data['presets'],
            {
                variant: {k[len('glass_'):]: v for k, v in preset.items()}
                for variant, preset in GLASS_PRESETS.items()
            },
        )
        self.assertEqual(data['templates'], [list(t) for t in ACCENT_TEMPLATES])
        self.assertEqual(
            set(data['selections']),
            {name[len('glass_'):] for name in GLASS_SELECTIONS},
        )
        for name, selection in GLASS_SELECTIONS.items():
            self.assertEqual(
                data['selections'][name[len('glass_'):]], [key for key, _label in selection]
            )

    def test_drawer_sources_have_no_unsafe_sinks(self) -> None:
        unsafe = re.compile(r'localStorage|sessionStorage|innerHTML|outerHTML|insertAdjacentHTML|markup\(|t-raw|t-html|eval\(|new Function')
        for path in DRAWER.iterdir():
            if path.suffix in {'.js', '.xml'}:
                with self.subTest(file=path.name):
                    self.assertIsNone(unsafe.search(path.read_text()), path.name)

    def test_drawer_has_no_external_urls(self) -> None:
        for path in DRAWER.iterdir():
            text = path.read_text()
            with self.subTest(file=path.name):
                self.assertNotRegex(text, r'https?://|url\(')

    def test_settings_view_has_the_theme_block_for_admins_only(self) -> None:
        arch = self.env.ref('muk_web_glass_theme.view_res_config_settings_theme_drawer').arch
        self.assertIn('glass_theme_settings', arch)
        self.assertIn('groups="base.group_system"', arch)
