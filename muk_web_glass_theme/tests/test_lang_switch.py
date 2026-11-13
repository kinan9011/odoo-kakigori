from __future__ import annotations

from odoo.exceptions import AccessError, ValidationError
from odoo.tests import TransactionCase, tagged
from odoo.tests.common import new_test_user


@tagged('post_install', '-at_install')
class TestGlassLangSwitch(TransactionCase):
    """The language switcher writes the user's own ``lang`` (no endpoint): only active languages are accepted."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        ctx = {'no_reset_password': True, 'mail_notrack': True, 'mail_create_nosubscribe': True}
        cls.user_a = new_test_user(cls.env, login='glass_lang_a', groups='base.group_user', context=ctx)
        cls.user_b = new_test_user(cls.env, login='glass_lang_b', groups='base.group_user', context=ctx)
        Lang = cls.env['res.lang'].with_context(active_test=False)
        cls.active = Lang._activate_lang('fr_FR')
        cls.inactive = Lang.search([('code', '=', 'es_ES')])
        cls.inactive.active = False
        cls.env['res.lang'].with_context(active_test=False).search([('code', '=', 'de_DE')]).active = False

    def test_installed_list_has_only_active_languages(self):
        codes = [code for code, _name in self.env['res.lang'].with_user(self.user_a).get_installed()]
        self.assertIn('en_US', codes)
        self.assertIn('fr_FR', codes)
        self.assertNotIn('es_ES', codes)
        self.assertNotIn('de_DE', codes)

    def test_write_own_active_language(self):
        self.user_a.with_user(self.user_a).write({'lang': 'fr_FR'})
        self.assertEqual(self.user_a.lang, 'fr_FR')

    def test_inactive_or_unknown_language_rejected(self):
        for code in ('es_ES', 'de_DE', 'xx_XX', 'fr_FR; DROP TABLE res_users', 'EN_us'):
            with self.subTest(code=code), self.assertRaises(ValidationError):
                self.user_a.with_user(self.user_a).write({'lang': code})
        self.assertNotEqual(self.user_a.lang, 'es_ES')

    def test_cannot_switch_for_another_user(self):
        with self.assertRaises(AccessError):
            self.user_b.with_user(self.user_a).write({'lang': 'fr_FR'})
        self.assertNotEqual(self.user_b.lang, 'fr_FR')
