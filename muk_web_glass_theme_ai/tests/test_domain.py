from __future__ import annotations

from odoo.exceptions import AccessError, UserError
from odoo.tests import tagged
from odoo.tests.common import TransactionCase, new_test_user

from odoo.addons.muk_web_glass_theme_ai.tools import (
    DomainError,
    clean_description,
    parse_model_json,
    readable_fields,
    validate_domain,
)

CTX = {'no_reset_password': True, 'mail_notrack': True, 'mail_create_nosubscribe': True}


@tagged('post_install', '-at_install')
class TestGlassAIDomain(TransactionCase):
    """The model proposes, the validator decides: an allowlist matrix, run as an ordinary employee."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.employee = new_test_user(cls.env, login='glass_ai_dom', groups='base.group_user', context=CTX)
        cls.env = cls.env(user=cls.employee)
        cls.be = cls.env.ref('base.be').id

    def check(self, raw, model='res.partner'):
        return validate_domain(self.env, model, raw)

    # ------------------------------------------------------------------ valid

    def test_valid_domains_pass_and_are_normalised_to_lists(self):
        cases = [
            [['name', 'ilike', 'acme']],
            [['country_id', '=', self.be]],
            ['|', ['name', 'ilike', 'a'], ['email', 'ilike', 'b']],
            ['!', ['active', '=', False]],
            [['category_id.name', 'ilike', 'vip']],
            [['create_date', '>=', '2026-01-01']],
            [['create_date', '<', '2026-01-01 10:00:00']],
            [['type', 'in', ['contact', 'invoice']]],
            [['country_id', '=', False]],
            [['name', '=', False]],
            [['color', '>', 3], ['name', 'not ilike', 'x']],
            [['country_id', 'in', [self.be, self.be + 1]]],
            [('name', '=', 'x')],
            ['&', ['name', '=', 'a'], '|', ['email', '=', 'b'], ['phone', '=', 'c']],
        ]
        for raw in cases:
            with self.subTest(raw=raw):
                domain = self.check(raw)
                self.assertTrue(all(isinstance(token, (str, list)) for token in domain))

    # ---------------------------------------------------------------- invalid

    def assertRejected(self, raw, model='res.partner'):
        with self.assertRaises(UserError, msg=repr(raw)):
            self.check(raw, model)

    def test_shape_and_size(self):
        leaf = ['name', '=', 'x']
        for raw in (None, 'x', {}, 5, True, {'domain': []}, (leaf,), [], [[]], [leaf, leaf[:2]], [leaf + ['y']],
                    [leaf] * 13, ['|'] * 31, [[leaf]], ['&', leaf], ['|'], ['!'], ['AND', leaf], ['&&', leaf, leaf],
                    ['|', leaf], [leaf, '|'], ['!', '!', leaf, leaf][:3] + ['x']):
            with self.subTest(raw=raw):
                self.assertRejected(raw)

    def test_thirteen_leaves_fail_and_twelve_pass(self):
        leaf = ['name', 'ilike', 'x']
        self.check([leaf] * 12)
        self.assertRejected([leaf] * 13)

    def test_unknown_blocked_and_unreadable_fields(self):
        for path in ('nope', '', 'Name', 'name; drop table res_partner', 'name\n', '__class__', '_name', 'id.__class__', 'a.b.c',
                     'parent_id.country_id.name', 'name.x', 'category_id.nope', 'country_id.', '.name', 'name..x',
                     'image_1920', 'comment', 'message_ids.body'):
            with self.subTest(path=path):
                self.assertRejected([[path, '=', 'x']])
                self.assertRejected([[path, 'ilike', 'x']])

    def test_field_groups_of_the_calling_user_apply(self):
        """``glass_variant`` is a system-only field of ``res.company``: an employee cannot filter on it."""
        self.assertRejected([['glass_variant', '=', 'clear']], 'res.company')
        self.assertNotIn('glass_variant', readable_fields(self.env, 'res.company'))
        admin_fields = readable_fields(self.env(user=self.env.ref('base.user_admin')), 'res.company')
        self.assertIn('glass_variant', admin_fields)

    def test_secret_named_fields_are_never_offered(self):
        for model in ('res.users', 'res.company', 'res.partner', 'ir.attachment'):
            if model not in self.env or not self.env[model].has_access('read'):
                continue
            for name in readable_fields(self.env, model):
                with self.subTest(model=model, name=name):
                    self.assertFalse(set(name.split('_')) & {'password', 'secret', 'token', 'totp', 'signature', 'key', 'hash'})
        self.assertRejected([['password', '=', 'x']], 'res.users')
        self.assertRejected([['api_key_ids', 'in', [1]]], 'res.users')

    def test_hop_to_an_unreadable_model_is_refused(self):
        self.assertFalse(self.env['ir.model.access'].has_access('read'))
        self.assertRejected([['model_access.name', 'ilike', 'x']], 'res.groups')

    def test_operators_allowlist(self):
        for operator in ('child_of', 'parent_of', '=like', '=ilike', 'any', 'not any', 'IN', 'in ', ' =', '', None, 5,
                         ['='], 'like%', '<>', 'is', 'not', '=?', '!=like'):
            with self.subTest(operator=operator):
                self.assertRejected([['name', operator, 'x']])
        for operator in ('=', '!=', 'like', 'not like', 'ilike', 'not ilike'):
            self.check([['name', operator, 'x']])

    def test_operator_must_fit_the_field_type(self):
        self.assertRejected([['color', 'ilike', 'x']])  # text operator on an integer
        self.assertRejected([['create_date', 'like', '2026']])  # ... on a datetime
        self.assertRejected([['name', '>', 'a']])  # ordering on a char
        self.assertRejected([['type', '<', 'a']])  # ... on a selection
        self.assertRejected([['category_id', '>', 1]])  # ordering on a relation
        self.assertRejected([['category_id', 'ilike', 'x']])  # text operator on a many2many
        self.assertRejected([['active', 'ilike', 'x']])  # ... on a boolean
        self.check([['country_id', 'ilike', 'bel']])  # a many2one searches by name

    def test_values_have_to_match_the_field(self):
        long = 'x' * 201
        impossible_dates = [[['create_date', '>=', '2025-13-45']], [['create_date', '>=', '2026-02-30']], [['create_date', '>=', '2026-01-01 25:00:00']]]
        for raw in impossible_dates + [[['color', '>', 2**60]], [['color', '>', 1e308]], [['color', '=', float('inf')]], [['color', '=', float('nan')]]]:
            with self.subTest(raw=raw):
                self.assertRejected(raw)
        bad = [
            [['name', '=', ['a']]], [['name', '=', {'a': 1}]], [['name', '=', None]], [['name', '=', 5]],
            [['name', '=', long]], [['name', 'ilike', long]], [['name', 'ilike', 'a\x00b']], [['name', 'ilike', '']],
            [['name', 'ilike', 5]], [['name', 'ilike', False]],
            [['color', '=', 'x']], [['color', '=', True]], [['color', '>', None]], [['color', '=', False]],
            [['active', '=', 1]], [['active', '=', 'true']],
            [['create_date', '>=', 'yesterday']], [['create_date', '>=', '2026-13']], [['create_date', '>=', 5]],
            [['create_date', '>=', "2026-01-01'; drop"]],
            [['type', '=', 'nope']], [['type', 'in', ['contact', 'nope']]], [['type', '=', 5]],
            [['country_id', '=', 'Belgium']], [['country_id', '=', True]], [['country_id', '=', 1.5]],
            [['country_id', 'in', []]], [['country_id', 'in', [[1]]]], [['country_id', 'in', 5]], [['country_id', 'in', list(range(51))]],
            [['name', 'in', ['a', ['b']]]], [['name', 'in', 'abc']], [['name', 'in', ['a'] * 51]],
        ]
        for raw in bad:
            with self.subTest(raw=raw):
                self.assertRejected(raw)
        self.check([['name', 'in', ['a'] * 50]])
        self.check([['name', '=', 'x' * 200]])

    def test_models_that_cannot_be_searched(self):
        leaf = [['name', '=', 'x']]
        for model in (None, 5, '', 'no.such.model', 'mail.thread', 'base.language.install', ['res.partner'], 'res.partner;'):
            with self.subTest(model=model):
                with self.assertRaises(UserError):
                    validate_domain(self.env, model, leaf)
        self.assertFalse(self.env['ir.cron'].has_access('read'))
        with self.assertRaises(AccessError):
            validate_domain(self.env, 'ir.cron', leaf)

    def test_the_error_never_echoes_the_answer(self):
        secret = 'SECRET-CANARY-42'
        for raw in ([[secret, '=', 'x']], [['name', secret, 'x']], secret, [['name', '=', [secret]]]):
            with self.assertRaises(DomainError) as caught:
                self.check(raw)
            self.assertNotIn(secret, str(caught.exception))

    # ------------------------------------------------------------------ JSON

    def test_json_answer_parsing(self):
        self.assertEqual(parse_model_json('{"domain": []}'), {'domain': []})
        self.assertEqual(parse_model_json('```json\n{"domain": [1]}\n```'), {'domain': [1]})
        self.assertEqual(parse_model_json('  ```\n{"a": 1}\n```  '), {'a': 1})
        for bad in ('{"domain": NaN}', '{"domain": [["color", ">", Infinity]]}', '{"a": -Infinity}', '', '  ', 'not json', '[1]', '"x"', '1', 'null', '{"a":', None, 5, ['x'], '{"a": "' + 'x' * 4000 + '"}'):
            with self.subTest(bad=bad), self.assertRaises(DomainError):
                parse_model_json(bad)

    def test_description_is_plain_short_text(self):
        self.assertEqual(clean_description('  Open   quotes \n', 'fb'), 'Open quotes')
        self.assertEqual(clean_description(None, 'fallback'), 'fallback')
        self.assertEqual(clean_description(5, 'fallback'), 'fallback')
        self.assertEqual(len(clean_description('x' * 500, 'fb')), 80)
        self.assertEqual(clean_description('a\x00b\x07c', 'fb'), 'a b c')
        self.assertEqual(clean_description('<b>x</b>', 'fb'), '<b>x</b>')  # text only: the client renders it escaped
        self.assertEqual(len(clean_description('', 'y' * 500)), 80)
