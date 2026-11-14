from __future__ import annotations

import base64

from odoo.exceptions import AccessError, ValidationError
from odoo.tests.common import TransactionCase, new_test_user, tagged

INJECTION_PAYLOADS = [
    'red; } body{display:none} @import "x"',
    '#fff; } body{display:none}',
    '#fff;',
    '#fff}',
    '{#fff',
    '@import "https://evil.example/x.css"',
    'import',
    'url(https://evil.example/x)',
    '#fff /* c */',
    '/* */',
    '#fff\\',
    '#fff\n',
    '#fff\n$mk_color_primary: red',
    ' #fff',
    '#fff ',
    'red',
    'rgb(1, 2, 3)',
    '#',
    '#12',
    '#12345',
    '#1234567',
    '#123456789',
    '#ffff',
    '#a1b2c3d4',
    '#ggg',
    '$mk_color_primary',
]


@tagged('post_install', '-at_install')
class TestColorSecurity(TransactionCase):
    """Negative tests: untrusted values must never reach the SCSS source."""

    # ----------------------------------------------------------
    # Setup
    # ----------------------------------------------------------

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.editor = cls.env['muk_web_colors.color_assets_editor']
        cls.settings_model = cls.env['res.config.settings']
        cls.url = '/muk_web_colors/static/src/scss/colors_light.scss'
        cls.bundle = 'web._assets_primary_variables'
        cls.custom_url = cls.editor._get_custom_colors_url(cls.url, cls.bundle)
        cls.internal_user = new_test_user(
            cls.env,
            login='glass_color_internal',
            groups='base.group_user',
        )
        cls.manager_user = new_test_user(
            cls.env,
            login='glass_color_manager',
            groups='base.group_erp_manager',
        )

    def setUp(self) -> None:
        super().setUp()
        self._cleanup()

    # ----------------------------------------------------------
    # Helper
    # ----------------------------------------------------------

    def _cleanup(self) -> None:
        """Remove any customization of the light color asset."""
        self.env['ir.attachment'].search([('url', '=', self.custom_url)]).unlink()
        self.env['ir.asset'].search([('path', '=', self.custom_url)]).unlink()

    def _attachment(self) -> object:
        """Return the customized attachment (empty when none exists)."""
        return self.env['ir.attachment'].search([('url', '=', self.custom_url)])

    def _content(self) -> str:
        """Return the decoded customized SCSS content."""
        raw = self._attachment().datas or b''
        if isinstance(raw, str):
            raw = raw.encode('ascii')
        return base64.b64decode(raw).decode('utf-8')

    def _original(self) -> str:
        """Return the SCSS content shipped with the module."""
        return self.editor._get_default_colors(self.url).decode('utf-8')

    # ----------------------------------------------------------
    # Injection (T1)
    # ----------------------------------------------------------

    def test_injection_payloads_are_rejected_by_the_editor(self):
        for payload in INJECTION_PAYLOADS:
            with self.subTest(payload=payload):
                with self.assertRaises(ValidationError):
                    self.editor.replace_color_variables_values(
                        self.url,
                        self.bundle,
                        [{'name': 'color_brand', 'value': payload}],
                    )
                self.assertFalse(self._attachment())
                self.assertFalse(
                    self.env['ir.asset'].search([('path', '=', self.custom_url)])
                )

    def test_injection_payloads_are_rejected_via_settings(self):
        for payload in INJECTION_PAYLOADS:
            with self.subTest(payload=payload):
                settings = self.settings_model.create({'color_brand_light': payload})
                with self.assertRaises(ValidationError):
                    settings.execute()
                self.assertFalse(self._attachment())

    def test_one_bad_value_blocks_the_whole_write(self):
        with self.assertRaises(ValidationError):
            self.editor.replace_color_variables_values(
                self.url,
                self.bundle,
                [
                    {'name': 'color_brand', 'value': '#112233'},
                    {'name': 'color_primary', 'value': 'red; }'},
                ],
            )
        self.assertFalse(self._attachment())

    def test_non_string_values_are_rejected(self):
        for payload in (1, 1.5, ['#fff'], {'a': 'b'}, b'#fff', 0, [], {}, b''):
            with self.subTest(payload=payload):
                with self.assertRaises(ValidationError):
                    self.editor._replace_color_variables(
                        self._original(),
                        [{'name': 'color_brand', 'value': payload}],
                    )
                with self.assertRaises(ValidationError):
                    self.editor.replace_color_variables_values(
                        self.url,
                        self.bundle,
                        [{'name': 'color_brand', 'value': payload}],
                    )
                self.assertFalse(self._attachment())

    # ----------------------------------------------------------
    # Empty values (T2)
    # ----------------------------------------------------------

    def test_empty_values_reset_to_the_module_default(self):
        self.editor.replace_color_variables_values(
            self.url,
            self.bundle,
            [
                {'name': 'color_brand', 'value': '#112233'},
                {'name': 'color_primary', 'value': '#445566'},
            ],
        )
        self.editor.replace_color_variables_values(
            self.url,
            self.bundle,
            [
                {'name': 'color_brand', 'value': ''},
                {'name': 'color_primary', 'value': False},
                {'name': 'color_info', 'value': None},
            ],
        )
        content = self._content()
        self.assertNotIn('False', content)
        self.assertNotIn('None', content)
        values = self.editor.get_color_variables_values(
            self.url,
            self.bundle,
            ['color_brand', 'color_primary', 'color_info'],
        )
        self.assertEqual(values['color_brand'], '#243742')
        self.assertEqual(values['color_primary'], '#5D8DA8')
        self.assertEqual(values['color_info'], '#17A2B8')

    def test_empty_value_for_an_unknown_variable_is_skipped(self):
        self.editor.replace_color_variables_values(
            self.url,
            self.bundle,
            [{'name': 'color_does_not_exist', 'value': ''}],
        )
        self.assertFalse(self._attachment())

    def test_clearing_a_setting_field_never_writes_false(self):
        settings = self.settings_model.create({'color_brand_light': '#112233'})
        settings.execute()
        settings = self.settings_model.create({})
        settings.color_brand_light = False
        settings.execute()
        self.assertNotIn('False', self._content())
        self.assertEqual(
            self.settings_model.create({}).color_brand_light,
            '#243742',
        )

    # ----------------------------------------------------------
    # Variable names (T3)
    # ----------------------------------------------------------

    def test_regex_metacharacters_in_names_match_nothing(self):
        for name in (
            'color_brand|color_primary',
            'color.brand',
            '.*',
            '.+',
            'color_brand\\',
            '(',
            '[',
            '$',
            'color_brand\n',
            'color_brand)|(',
        ):
            with self.subTest(name=name):
                self.editor.replace_color_variables_values(
                    self.url,
                    self.bundle,
                    [{'name': name, 'value': '#abcdef'}],
                )
                self.assertFalse(self._attachment())

    def test_name_prefix_does_not_hit_other_variables(self):
        self.editor.replace_color_variables_values(
            self.url,
            self.bundle,
            [{'name': 'color_bran', 'value': '#abcdef'}],
        )
        self.assertFalse(self._attachment())

    def test_replacement_value_is_not_a_regex_template(self):
        # a backslash group reference must never be interpreted
        content = self.editor._replace_color_variables(
            self._original(),
            [{'name': 'color_brand', 'value': '#abcdef'}],
        )
        self.assertIn('$mk_color_brand: #abcdef;', content)
        self.assertEqual(content.count('#abcdef'), 1)

    # ----------------------------------------------------------
    # Round trip
    # ----------------------------------------------------------

    def test_valid_hex_values_round_trip(self):
        for value in ('#fff', '#FFF', '#a1b2c3', '#A1B2C3'):
            with self.subTest(value=value):
                self.editor.replace_color_variables_values(
                    self.url,
                    self.bundle,
                    [{'name': 'color_brand', 'value': value}],
                )
                values = self.editor.get_color_variables_values(
                    self.url,
                    self.bundle,
                    ['color_brand'],
                )
                self.assertEqual(values['color_brand'], value)
                self.assertIn(f'$mk_color_brand: {value};', self._content())

    def test_valid_value_via_settings_round_trips(self):
        self.settings_model.create({'color_brand_light': '#0a0b0c'}).execute()
        self.assertEqual(
            self.settings_model.create({}).color_brand_light,
            '#0a0b0c',
        )

    # ----------------------------------------------------------
    # Authorization (T4)
    # ----------------------------------------------------------

    def test_internal_user_cannot_write_color_assets(self):
        editor = self.editor.with_user(self.internal_user)
        with self.assertRaises(AccessError):
            editor.replace_color_variables_values(
                self.url,
                self.bundle,
                [{'name': 'color_brand', 'value': '#112233'}],
            )
        self.assertFalse(self._attachment())

    def test_non_system_manager_cannot_write_color_assets(self):
        editor = self.editor.with_user(self.manager_user)
        with self.assertRaises(AccessError):
            editor.replace_color_variables_values(
                self.url,
                self.bundle,
                [{'name': 'color_brand', 'value': '#112233'}],
            )
        self.assertFalse(self._attachment())

    def test_non_admin_cannot_reset_color_assets(self):
        self.editor.replace_color_variables_values(
            self.url,
            self.bundle,
            [{'name': 'color_brand', 'value': '#112233'}],
        )
        for user in (self.internal_user, self.manager_user):
            with self.subTest(user=user.login):
                with self.assertRaises(AccessError):
                    self.editor.with_user(user).reset_color_asset(
                        self.url,
                        self.bundle,
                    )
                self.assertTrue(self._attachment())

    def test_non_admin_cannot_change_colors_via_settings(self):
        with self.assertRaises(AccessError):
            settings = self.settings_model.with_user(self.internal_user).create(
                {'color_brand_light': '#112233'}
            )
            settings.execute()
        with self.assertRaises(AccessError):
            settings = self.settings_model.with_user(self.manager_user).create(
                {'color_brand_light': '#112233'}
            )
            settings.execute()
        self.assertFalse(self._attachment())

    def test_internal_user_cannot_read_color_assets(self):
        for user in (self.internal_user, self.manager_user):
            with self.subTest(user=user.login):
                with self.assertRaises(AccessError):
                    self.editor.with_user(user).get_color_variables_values(
                        self.url,
                        self.bundle,
                        ['color_brand'],
                    )

    # ----------------------------------------------------------
    # Legacy data / no-op saves
    # ----------------------------------------------------------

    def test_legacy_stored_value_does_not_block_other_colors(self):
        legacy = self._original().replace(
            '$mk_color_primary: #5D8DA8;',
            '$mk_color_primary: red;',
        )
        self.assertNotEqual(legacy, self._original())
        self.editor._save_color_asset(self.url, self.bundle, legacy)
        # the settings flow writes every field back, unchanged ones included
        self.editor.replace_color_variables_values(
            self.url,
            self.bundle,
            [
                {'name': 'color_brand', 'value': '#112233'},
                {'name': 'color_primary', 'value': 'red'},
            ],
        )
        content = self._content()
        self.assertIn('$mk_color_brand: #112233;', content)
        self.assertIn('$mk_color_primary: red;', content)
        # a changed value is still validated, and replacing it fixes the file
        with self.assertRaises(ValidationError):
            self.editor.replace_color_variables_values(
                self.url,
                self.bundle,
                [{'name': 'color_primary', 'value': 'blue; }'}],
            )
        self.editor.replace_color_variables_values(
            self.url,
            self.bundle,
            [{'name': 'color_primary', 'value': '#445566'}],
        )
        self.assertIn('$mk_color_primary: #445566;', self._content())

    def test_unchanged_values_create_no_customization(self):
        self.editor.replace_color_variables_values(
            self.url,
            self.bundle,
            [
                {'name': 'color_brand', 'value': '#243742'},
                {'name': 'color_primary', 'value': ''},
            ],
        )
        self.assertFalse(self._attachment())

    # ----------------------------------------------------------
    # URL restriction (T5)
    # ----------------------------------------------------------

    def test_only_scss_below_static_can_be_read(self):
        for url, bundle in (
            ('/muk_web_colors/__manifest__.py', self.bundle),
            ('/muk_web_colors/models/color_assets_editor.py', self.bundle),
            ('/muk_web_colors/views/res_config_settings.xml', self.bundle),
            ('/muk_web_colors/static/src/scss/../../__manifest__.py', self.bundle),
            ('/muk_web_colors/static/src/js/colors.js', self.bundle),
            ('muk_web_colors/static/src/scss/colors_light.scss', self.bundle),
            ('/base/data/res_users_data.xml', self.bundle),
            ('/muk_web_colors/models/colors_light.scss', 'x/static/y'),
            (self.url, 'web/../x'),
            (self.url, ''),
            ('', self.bundle),
            (self.url + '\n', self.bundle),
            ('/muk_web_colors/static/src/scss/nope.scss', self.bundle),
            ('/no_such_addon/static/src/scss/x.scss', self.bundle),
            (self.url, 'a b'),
        ):
            with self.subTest(url=url, bundle=bundle):
                with self.assertRaises(ValidationError):
                    self.editor.get_color_variables_values(
                        url,
                        bundle,
                        ['color_brand'],
                    )

    def test_only_scss_below_static_can_be_written_or_reset(self):
        with self.assertRaises(ValidationError):
            self.editor.replace_color_variables_values(
                '/muk_web_colors/__manifest__.py',
                self.bundle,
                [{'name': 'version', 'value': '#fff'}],
            )
        with self.assertRaises(ValidationError):
            self.editor.reset_color_asset(
                '/muk_web_colors/__manifest__.py',
                self.bundle,
            )

    def test_bundle_must_be_a_dotted_identifier(self):
        """A bundle of dots only (``..``) would put a traversal segment into the custom URL and the asset path."""
        for bundle in ('..', '.', 'web..assets', '.web', 'web.', '../web', 'web/assets', ''):
            with self.subTest(bundle=bundle):
                with self.assertRaises(ValidationError):
                    self.editor.replace_color_variables_values(self.url, bundle, [{'name': 'color_brand', 'value': '#fff'}])
                with self.assertRaises(ValidationError):
                    self.editor.reset_color_asset(self.url, bundle)

    # ----------------------------------------------------------
    # Exact asset lookup (T6)
    # ----------------------------------------------------------

    def test_reset_only_removes_the_exact_asset(self):
        self.editor.replace_color_variables_values(
            self.url,
            self.bundle,
            [{'name': 'color_brand', 'value': '#112233'}],
        )
        bystander = self.env['ir.asset'].create(
            {
                'name': 'bystander',
                'bundle': self.bundle,
                'path': f'{self.custom_url}x',
                'directive': 'append',
            }
        )
        self.editor.reset_color_asset(self.url, self.bundle)
        self.assertFalse(self._attachment())
        self.assertFalse(
            self.env['ir.asset'].search([('path', '=', self.custom_url)])
        )
        self.assertTrue(bystander.exists())
