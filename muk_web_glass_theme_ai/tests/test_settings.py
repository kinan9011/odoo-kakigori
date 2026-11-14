from __future__ import annotations

import json

from odoo.exceptions import AccessError, ValidationError
from odoo.tests import HttpCase, tagged
from odoo.tests.common import new_test_user

from odoo.addons.muk_web_glass_theme_ai.models.res_company import AI_DEFAULTS, AI_SAVE_KEYS, AI_TOGGLES

CTX = {'no_reset_password': True, 'mail_notrack': True, 'mail_create_nosubscribe': True}
KEY = 'sk-LEAK-CANARY-0123456789abcdef'


@tagged('post_install', '-at_install')
class TestGlassAISettings(HttpCase):
    """The AI tab: admin-only, strictly typed, atomic, key stored in MuK AI only and never read back."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.company = cls.env.company
        cls.admin = new_test_user(
            cls.env, login='glass_ai_admin', password='glass_ai_admin', groups='base.group_user,base.group_system', context=CTX,
        )
        cls.employee = new_test_user(cls.env, login='glass_ai_emp', password='glass_ai_emp', groups='base.group_user', context=CTX)
        cls.provider = cls.env.ref('muk_ai.provider_openai')
        cls.provider_b = cls.env.ref('muk_ai.provider_anthropic')
        cls.provider.sudo().write({'api_key': False, 'active': True})
        cls.provider_b.sudo().write({'api_key': False, 'active': True})
        cls.company.default_ai_provider_id = False
        cls.other_company = cls.env['res.company'].create({'name': 'Glass AI Other Co'})

    def save(self, vals, user=None, company=None):
        return (company or self.company).with_user(user or self.admin).glass_save_options(vals)

    # ------------------------------------------------------------------- admin

    def test_defaults_follow_the_design(self):
        company = self.env['res.company'].create({'name': 'Fresh Co'})
        self.assertEqual({n: company[n] for n in AI_TOGGLES}, AI_DEFAULTS)
        self.assertEqual(AI_DEFAULTS, {'glass_ai_top': True, 'glass_ai_search': True, 'glass_ai_chatter': True, 'glass_ai_discuss': False})

    def test_admin_saves_switches_provider_and_key(self):
        result = self.save({
            'glass_ai_top': False, 'glass_ai_search': False, 'glass_ai_chatter': False, 'glass_ai_discuss': True,
            'glass_ai_provider_id': self.provider.id, 'glass_ai_api_key': KEY, 'glass_variant': 'aurora',
        })
        self.assertEqual((result['ai_top'], result['ai_search'], result['ai_chatter'], result['ai_discuss']), (False, False, False, True))
        self.assertTrue(result['ai_ready'])
        self.assertEqual(result['variant'], 'aurora')  # the core keys of the same call are stored too
        self.assertEqual(self.company.default_ai_provider_id, self.provider)
        self.assertEqual(self.provider.sudo().api_key, KEY, 'the key lives in the MuK AI provider')
        self.assertNotIn(KEY, json.dumps(result))

    def test_key_without_provider_goes_to_the_current_default(self):
        self.company.default_ai_provider_id = self.provider_b
        self.save({'glass_ai_api_key': KEY})
        self.assertEqual(self.provider_b.sudo().api_key, KEY)
        self.assertFalse(self.provider.sudo().api_key)

    def test_empty_key_leaves_the_stored_key_alone(self):
        self.provider.sudo().api_key = KEY
        self.save({'glass_ai_provider_id': self.provider.id, 'glass_ai_api_key': ''})
        self.assertEqual(self.provider.sudo().api_key, KEY)

    def test_no_second_place_keeps_the_key(self):
        self.save({'glass_ai_provider_id': self.provider.id, 'glass_ai_api_key': KEY})
        self.env.cr.execute("SELECT row_to_json(t)::text FROM res_company t")
        self.assertNotIn(KEY, ' '.join(r[0] for r in self.env.cr.fetchall()))
        self.env.cr.execute("SELECT key || value FROM ir_config_parameter")
        self.assertNotIn(KEY, ' '.join(r[0] for r in self.env.cr.fetchall()))
        self.assertNotIn('api_key', self.env['res.company']._fields)

    def test_key_never_comes_back(self):
        self.save({'glass_ai_provider_id': self.provider.id, 'glass_ai_api_key': KEY})
        settings = self.env['res.company'].with_user(self.admin).glass_ai_settings()
        self.assertNotIn(KEY, json.dumps(settings))
        self.assertEqual(settings['provider_id'], self.provider.id)
        entry = next(p for p in settings['providers'] if p['id'] == self.provider.id)
        self.assertEqual(set(entry), {'id', 'label', 'has_key', 'ready'})
        self.assertTrue(entry['has_key'] and entry['ready'])
        self.assertFalse(next(p for p in settings['providers'] if p['id'] == self.provider_b.id)['has_key'])
        for user in (self.admin, self.employee):
            values = self.company.with_user(user)._glass_client_values()
            self.assertNotIn(KEY, json.dumps(values))
            self.assertFalse([k for k in values if k.startswith('ai_') and k not in {'ai_top', 'ai_search', 'ai_chatter', 'ai_discuss', 'ai_ready'}])

    def test_session_info_carries_booleans_only(self):
        self.save({'glass_ai_provider_id': self.provider.id, 'glass_ai_api_key': KEY, 'glass_ai_discuss': True})
        for login in ('glass_ai_admin', 'glass_ai_emp'):
            self.authenticate(login, login)
            response = self.url_open('/web/session/get_session_info', data=json.dumps({'jsonrpc': '2.0', 'method': 'call', 'params': {}}),
                                     headers={'Content-Type': 'application/json'})
            self.assertNotIn(KEY, response.text)
            self.assertNotIn('openai.com', response.text)
            glass = response.json()['result']['user_companies']['allowed_companies'][str(self.company.id)]['glass']
            self.assertIs(glass['ai_ready'], True)
            self.assertIs(glass['ai_discuss'], True)
            self.assertTrue(all(type(glass[k]) is bool for k in ('ai_top', 'ai_search', 'ai_chatter', 'ai_discuss', 'ai_ready')))

    def test_ai_ready_is_false_without_a_key(self):
        self.company.default_ai_provider_id = self.provider
        self.assertFalse(self.company._glass_client_values()['ai_ready'])

    # ---------------------------------------------------------------- denials

    def test_only_system_administrators_save_or_list(self):
        for vals in ({'glass_ai_top': False}, {'glass_ai_api_key': KEY}, {'glass_ai_provider_id': self.provider.id}):
            with self.subTest(vals=vals), self.assertRaises(AccessError):
                self.save(vals, user=self.employee)
        with self.assertRaises(AccessError):
            self.env['res.company'].with_user(self.employee).glass_ai_settings()
        self.assertFalse(self.provider.sudo().api_key)

    def test_other_companies_are_refused(self):
        with self.assertRaises(AccessError):
            self.save({'glass_ai_top': False}, company=self.other_company)

    def test_employee_cannot_write_the_fields_directly(self):
        for name in AI_TOGGLES:
            with self.subTest(name=name), self.assertRaises(AccessError):
                self.company.with_user(self.employee).write({name: False})
            with self.assertRaises(AccessError):
                self.company.with_user(self.employee).read([name])

    # -------------------------------------------------------------- validation

    def test_strict_types_and_atomicity(self):
        before = {n: self.company[n] for n in AI_TOGGLES}
        bad = [
            {'glass_ai_top': 1}, {'glass_ai_top': 'true'}, {'glass_ai_top': None}, {'glass_ai_top': [True]},
            {'glass_ai_provider_id': True}, {'glass_ai_provider_id': '1'}, {'glass_ai_provider_id': 0}, {'glass_ai_provider_id': 99999999},
            {'glass_ai_provider_id': -1}, {'glass_ai_provider_id': None}, {'glass_ai_provider_id': 1.0},
            {'glass_ai_api_key': 'a b'}, {'glass_ai_api_key': 'key\nx'}, {'glass_ai_api_key': 'clé'}, {'glass_ai_api_key': 'x' * 513},
            {'glass_ai_api_key': 5}, {'glass_ai_api_key': ['x']}, {'glass_ai_api_key': True}, {'glass_ai_api_key': '\x00'},
        ]
        for vals in bad:
            with self.subTest(vals=vals), self.assertRaises(ValidationError) as caught:
                self.save({'glass_ai_discuss': True, 'glass_variant': 'graphite', **vals})
            self.assertNotIn(KEY, str(caught.exception))
            self.assertEqual({n: self.company[n] for n in AI_TOGGLES}, before)
            self.assertNotEqual(self.company.glass_variant, 'graphite')

    def test_archived_provider_is_refused(self):
        self.provider_b.sudo().active = False
        try:
            with self.assertRaises(ValidationError):
                self.save({'glass_ai_provider_id': self.provider_b.id})
        finally:
            self.provider_b.sudo().active = True

    def test_key_without_any_provider_is_refused(self):
        providers = self.env['muk_ai.provider'].sudo().search([])
        providers.write({'active': False})
        try:
            with self.assertRaises(ValidationError):
                self.save({'glass_ai_api_key': KEY})
        finally:
            providers.write({'active': True})

    def test_core_whitelist_still_rejects_unknown_keys(self):
        for vals in ({'glass_ai_evil': True}, {'ai_top': True}, {'glass_ai_top': True, 'glass_evil': 1}):
            with self.subTest(vals=vals), self.assertRaises(ValidationError):
                self.save(vals)
        self.assertEqual(set(AI_SAVE_KEYS), {*AI_TOGGLES, 'glass_ai_provider_id', 'glass_ai_api_key'})

    def test_core_values_are_still_validated_when_ai_keys_come_along(self):
        with self.assertRaises(ValidationError):
            self.save({'glass_ai_top': False, 'glass_variant': 'nope'})
        self.assertTrue(self.company.glass_ai_top)
