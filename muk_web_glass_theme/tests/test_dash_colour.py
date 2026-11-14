"""W12 (BL-044): the dashboard colour ``glass_accent_custom_dash`` (design ``cDash``, token ``--dash``).

Same trust model as the custom accents: system-only field, strict hex grammar on every write path, and a
per-mode readable colour at the client. Every test here failed on the W11 code (see HANDOFF)."""
from __future__ import annotations

import random
import re
from pathlib import Path

from odoo.exceptions import AccessError, ValidationError
from odoo.tests import tagged
from odoo.tests.common import TransactionCase, new_test_user

from odoo.addons.muk_web_glass_theme import contrast_math
from odoo.addons.muk_web_glass_theme.models.res_company import GLASS_DEFAULTS, GLASS_FIELDS, GLASS_SAVE_KEYS

from . import contrast

MODULE = Path(__file__).parents[1]
FIELD = 'glass_accent_custom_dash'
BAD = [
    'red',
    '2f5bd3',
    '#12345g',
    '#fff;}',
    '#fff;}body{display:none}',
    'url(https://evil.example/x)',
    'var(--acc)',
    'javascript:alert(1)',
    '#ffffffff',
    '#ffffff\n',
    '#fff"><script>',
    ['#fff'],
    7,
    True,
]


@tagged('post_install', '-at_install')
class TestDashColour(TransactionCase):

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.company = cls.env.company
        cls.admin = new_test_user(cls.env, login='glass_w12_admin', groups='base.group_system')
        cls.user = new_test_user(cls.env, login='glass_w12_user', groups='base.group_user')
        for user in (cls.admin, cls.user):
            user.company_ids = [(4, cls.company.id)]
            user.company_id = cls.company

    def _save(self, vals, user=None):
        return self.company.with_user(user or self.admin).glass_save_options(vals)

    def test_the_option_is_declared_everywhere(self):
        self.assertIn(FIELD, GLASS_FIELDS)
        self.assertIn(FIELD, GLASS_SAVE_KEYS)
        self.assertIs(GLASS_DEFAULTS[FIELD], False)
        self.assertEqual(self.env['res.company']._fields[FIELD].groups, 'base.group_system')

    def test_default_is_empty_and_follows_the_accent(self):
        self.assertEqual(self.company._glass_clean()[FIELD], '')
        self.assertEqual(self.company._glass_client_values()['accent_custom_dash'], '')

    def test_admin_saves_and_clears_it(self):
        result = self._save({FIELD: '#c2410c'})
        self.assertEqual(result['accent_custom_dash'], '#c2410c')
        self.assertEqual(self.company.sudo()[FIELD], '#c2410c')
        self.assertEqual(self._save({FIELD: '#ABC'})['accent_custom_dash'], '#ABC')
        for empty in (False, None, ''):
            self._save({FIELD: '#c2410c'})
            self.assertEqual(self._save({FIELD: empty})['accent_custom_dash'], '')

    def test_it_is_independent_of_the_accent_options(self):
        self._save({FIELD: '#c2410c', 'glass_accent_template': 'amber'})
        self._save({'glass_accent_template': 'forest', 'glass_accent_custom_light': False})
        self.assertEqual(self.company._glass_clean()[FIELD], '#c2410c')

    def test_malicious_values_are_rejected_and_nothing_is_stored(self):
        self._save({FIELD: '#123456'})
        for value in BAD:
            with self.subTest(value=value):
                with self.assertRaises(ValidationError):
                    self._save({FIELD: value, 'glass_variant': 'aurora'})
                self.company.invalidate_recordset()
                self.assertEqual(self.company.sudo()[FIELD], '#123456')
                self.assertEqual(self.company.sudo().glass_variant, 'clear')

    def test_the_constraint_covers_plain_writes(self):
        for value in ('#fff;}', 'red', '#12345'):
            with self.subTest(value=value), self.assertRaises(ValidationError):
                self.company.sudo().write({FIELD: value})

    def test_non_admin_cannot_save_or_write_it(self):
        for user in (self.user, new_test_user(self.env, login='glass_w12_mgr', groups='base.group_user,base.group_erp_manager')):
            user.company_ids = [(4, self.company.id)]
            with self.subTest(user=user.login):
                with self.assertRaises(AccessError):
                    self._save({FIELD: '#c2410c'}, user=user)
                with self.assertRaises(AccessError):
                    self.company.with_user(user).write({FIELD: '#c2410c'})
        self.assertEqual(self.company.sudo()[FIELD], False)

    def test_junk_written_around_the_orm_never_reaches_the_client(self):
        for junk in ('#fff;}body{display:none}', 'red', 'url(x)'):
            self.env.cr.execute(f'UPDATE res_company SET {FIELD} = %s WHERE id = %s', (junk, self.company.id))  # noqa: S608
            self.env.invalidate_all()
            with self.subTest(junk=junk):
                self.assertEqual(self.company._glass_clean()[FIELD], '')
                self.assertEqual(self.company._glass_client_values()['accent_custom_dash'], '')

    def test_it_is_exposed_to_every_user_as_a_plain_string(self):
        self._save({FIELD: '#c2410c'})
        glass = self.company.with_user(self.user)._glass_client_values()
        self.assertEqual(glass['accent_custom_dash'], '#c2410c')
        self.assertRegex(glass['accent_custom_dash'], r'^#[0-9a-fA-F]{3,6}$')

    def test_js_clamp_fixtures_equal_the_python_clamp(self):
        """``glass_accent.test.js`` asserts the JS clamp against the same table, so the two ports cannot drift."""
        js = (MODULE / 'static/tests/glass_accent.test.js').read_text()
        rows = re.findall(r"\['(#[0-9a-f]{6})',\s*'(light|dark)',\s*'(#[0-9a-f]{6})'\]", js)
        self.assertGreaterEqual(len(rows), 8)
        for value, mode, expected in rows:
            with self.subTest(value=value, mode=mode):
                self.assertEqual(contrast_math.clamp_accent(value, mode), expected)

    def test_the_dash_colour_is_not_clamped_on_the_server(self):
        """One value serves both modes: the server keeps it as picked, the client clamps it per mode."""
        company = self.env['res.company']
        self.assertEqual(company._glass_accent(FIELD, '#ffee00'), '#ffee00')
        self.assertNotEqual(company._glass_accent('glass_accent_custom_light', '#ffee00'), '#ffee00')
        self.assertEqual(company._glass_accent('glass_accent_custom_dark', '#ffee00'), '#ffee00')

    def test_clamped_dash_holds_the_non_text_floor_on_every_surface(self):
        """The dashboard colour is clamped per mode; whatever the admin picks it keeps 3:1 (graphics) and 4.5:1 (the
        eyebrow and last-bar label are text) on every surface of every variant."""
        rng = random.Random(12)
        samples = [f'#{rng.randrange(1 << 24):06x}' for _n in range(120)] + list(contrast.CUSTOM_DASH_EDGES)
        for mode in contrast.MODES:
            surfaces = [
                contrast.surface_under(tokens, surface, backdrop)
                for variant in contrast.VARIANTS
                for tokens in (contrast.tokens_of(variant, mode),)
                for _where, backdrop in contrast.backdrops(tokens)
                for surface in (*contrast.SURFACES, 'solid')
            ]
            for value in samples:
                dash = contrast_math.hex_to_rgb(contrast_math.clamp_accent(value, mode))
                with self.subTest(value=value, mode=mode):
                    for under in surfaces:
                        self.assertGreaterEqual(contrast.contrast(dash, under), 4.5)

    def test_the_matrix_checks_the_dash_token(self):
        checks = {row[3] for row in contrast.matrix()}
        self.assertIn('dash text on card', checks)
        self.assertIn('dash fill on card', checks)
        self.assertIn('custom dash text on card', checks)
        self.assertEqual(contrast.failures(), [])

    def test_the_token_is_the_accent_until_a_colour_is_set(self):
        scss = (MODULE / 'static/src/scss/primary_variables.scss').read_text()
        self.assertIn('"dash": "var(--glass-dash-light, var(--acc))"', scss)
        self.assertIn('"dash": "var(--glass-dash-dark, var(--acc))"', scss)
        dash = (MODULE / 'static/src/webclient/dashboard/dashboard.scss').read_text()
        self.assertNotRegex(dash, r'--dash:\s*var\(--acc\)')
