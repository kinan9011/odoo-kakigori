from __future__ import annotations

import json

from psycopg2 import IntegrityError

from odoo.exceptions import AccessError, ValidationError
from odoo.tests import HttpCase, tagged
from odoo.tests.common import new_test_user
from odoo.tools import mute_logger

from odoo.addons.muk_web_glass_theme.models.glass_bookmark import BOOKMARK_LIMIT


@tagged('post_install', '-at_install')
class TestGlassBookmark(HttpCase):
    """Owner-only bookmarks: ACL / record rule matrix (ORM and RPC), limits and reference validation."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        ctx = {'no_reset_password': True, 'mail_notrack': True, 'mail_create_nosubscribe': True}
        cls.user_a = new_test_user(cls.env, login='glass_bm_a', password='glass_bm_a', groups='base.group_user', context=ctx)
        cls.user_b = new_test_user(cls.env, login='glass_bm_b', password='glass_bm_b', groups='base.group_user', context=ctx)
        cls.portal = new_test_user(cls.env, login='glass_bm_p', password='glass_bm_p', groups='base.group_portal', context=ctx)
        cls.partner = cls.env['res.partner'].create({'name': 'Visible Partner'})
        cls.secret = cls.env['res.partner'].create({'name': 'Secret Partner'})
        cls.env['ir.rule'].create({
            'name': 'glass test: hide secret partner',
            'model_id': cls.env['ir.model']._get_id('res.partner'),
            'domain_force': "[('name', '!=', 'Secret Partner')]",
            'groups': [(6, 0, [cls.env.ref('base.group_user').id])],
        })
        cls.partner_action = cls.env.ref('base.action_partner_form')
        cls.users_action = cls.env.ref('base.action_res_users')
        cls.admin_action = cls.env['ir.actions.act_window'].create({
            'name': 'Glass admin only',
            'res_model': 'res.partner',
            'view_mode': 'list,form',
            'group_ids': [(6, 0, [cls.env.ref('base.group_system').id])],
        })

    # ----------------------------------------------------------
    # Helper
    # ----------------------------------------------------------

    def _vals(self, **extra):
        return {'name': 'Partners', 'res_model': 'res.partner', 'view_type': 'list', **extra}

    def _create(self, user, **extra):
        return self.env['glass.bookmark'].with_user(user).create(self._vals(**extra))

    def _rpc(self, model, method, *args, **kwargs):
        response = self.url_open(
            f'/web/dataset/call_kw/{model}/{method}',
            data=json.dumps({
                'jsonrpc': '2.0',
                'method': 'call',
                'params': {'model': model, 'method': method, 'args': list(args), 'kwargs': kwargs},
            }),
            headers={'Content-Type': 'application/json'},
        )
        return response.json()

    # ----------------------------------------------------------
    # Own bookmarks
    # ----------------------------------------------------------

    def test_owner_crud(self):
        bookmark = self._create(self.user_a)
        self.assertEqual(bookmark.user_id, self.user_a)
        bookmark.with_user(self.user_a).write({'name': 'Renamed'})
        self.assertEqual(bookmark.with_user(self.user_a).read(['name'])[0]['name'], 'Renamed')
        self.assertEqual(bookmark.with_user(self.user_a).glass_target()['view_type'], 'list')
        bookmark.with_user(self.user_a).unlink()
        self.assertFalse(bookmark.exists())

    def test_form_bookmark_and_action(self):
        bookmark = self._create(
            self.user_a, name='Visible', res_id=self.partner.id, view_type='form', action_id=self.partner_action.id,
        )
        self.assertEqual(
            bookmark.with_user(self.user_a).glass_target(),
            {'res_model': 'res.partner', 'res_id': self.partner.id, 'action_id': self.partner_action.id, 'view_type': 'form'},
        )

    def test_form_bookmark_through_action_without_form_mode(self):
        action = self.env['ir.actions.act_window'].create(
            {'name': 'Glass list only', 'res_model': 'res.partner', 'view_mode': 'list'},
        )
        bookmark = self._create(self.user_a, res_id=self.partner.id, view_type='form', action_id=action.id)
        self.assertEqual(bookmark.with_user(self.user_a).glass_target()['view_type'], 'form')
        with self.assertRaises(ValidationError):  # other views must still be offered by the action
            self._create(self.user_a, view_type='pivot', action_id=action.id)

    # ----------------------------------------------------------
    # ORM matrix: user A vs user B
    # ----------------------------------------------------------

    def test_orm_isolation(self):
        bookmark = self._create(self.user_b)
        as_a = bookmark.with_user(self.user_a)
        with self.assertRaises(AccessError):
            as_a.read(['name'])
        with self.assertRaises(AccessError):
            as_a.write({'name': 'mine now'})
        with self.assertRaises(AccessError):
            as_a.unlink()
        with self.assertRaises(AccessError):
            as_a.glass_target()
        self.assertFalse(self.env['glass.bookmark'].with_user(self.user_a).search([('id', '=', bookmark.id)]))
        with self.assertRaises(AccessError):
            self._create(self.user_a, user_id=self.user_b.id)

    def test_context_default_cannot_choose_the_owner(self):
        """``default_user_id`` of the RPC context must not make the INSERT run for another user: it answered with the
        unique index error when the victim owned the tuple and with an access error otherwise (an existence oracle)."""
        self._create(self.user_b)  # B owns (res.partner, list)
        as_a = self.env['glass.bookmark'].with_user(self.user_a).with_context(default_user_id=self.user_b.id)
        owners = [as_a.create(self._vals(view_type=view_type)).user_id for view_type in ('list', 'kanban')]
        self.assertEqual(owners, [self.user_a, self.user_a])  # same outcome for a tuple B has and one B lacks
        self.assertEqual(self.env['glass.bookmark'].sudo().search_count([('user_id', '=', self.user_b.id)]), 1)

    def test_admin_does_not_see_foreign_bookmarks(self):
        bookmark = self._create(self.user_b)
        admin = self.env.ref('base.user_admin')
        self.assertFalse(self.env['glass.bookmark'].with_user(admin).search([('id', '=', bookmark.id)]))
        with self.assertRaises(AccessError):
            bookmark.with_user(admin).unlink()

    def test_cannot_hand_over(self):
        bookmark = self._create(self.user_a)
        with self.assertRaises(AccessError):
            bookmark.with_user(self.user_a).write({'user_id': self.user_b.id})
        self.assertEqual(bookmark.user_id, self.user_a)

    def test_portal_has_no_access(self):
        with self.assertRaises(AccessError):
            self._create(self.portal)
        bookmark = self._create(self.user_a)
        with self.assertRaises(AccessError):
            bookmark.with_user(self.portal).read(['name'])

    # ----------------------------------------------------------
    # RPC matrix (authenticated JSON-RPC, same route as the web client)
    # ----------------------------------------------------------

    def _error(self, payload) -> str:
        self.assertIn('error', payload, payload)
        return payload['error']['data']['name']

    def test_rpc_isolation(self):
        bookmark_b = self._create(self.user_b)
        bookmark_a = self._create(self.user_a, name='Mine')
        self.authenticate('glass_bm_a', 'glass_bm_a')
        # search only returns the own record
        found = self._rpc('glass.bookmark', 'search_read', [], fields=['name'])['result']
        self.assertEqual([r['id'] for r in found], [bookmark_a.id])
        # explicit foreign ids
        found = self._rpc('glass.bookmark', 'search_read', [['id', '=', bookmark_b.id]], fields=['name'])['result']
        self.assertEqual(found, [])
        self.assertIn('AccessError', self._error(self._rpc('glass.bookmark', 'read', [bookmark_b.id], ['name'])))
        self.assertIn('AccessError', self._error(self._rpc('glass.bookmark', 'write', [bookmark_b.id], {'name': 'x'})))
        self.assertIn('AccessError', self._error(self._rpc('glass.bookmark', 'unlink', [bookmark_b.id])))
        self.assertIn('AccessError', self._error(self._rpc('glass.bookmark', 'glass_target', [bookmark_b.id])))
        self.assertIn('AccessError', self._error(self._rpc('glass.bookmark', 'web_read', [bookmark_b.id], specification={'name': {}})))
        self.assertIn(
            'AccessError',
            self._error(self._rpc('glass.bookmark', 'create', [self._vals(user_id=self.user_b.id)])),
        )
        self.assertIn(
            'AccessError',
            self._error(self._rpc('glass.bookmark', 'write', [bookmark_a.id], {'user_id': self.user_b.id})),
        )
        self.assertTrue(bookmark_b.exists())
        self.assertEqual(bookmark_b.name, 'Partners')
        # the own record works through the same route
        self.assertEqual(self._rpc('glass.bookmark', 'glass_target', [bookmark_a.id])['result']['res_model'], 'res.partner')
        self.assertTrue(self._rpc('glass.bookmark', 'unlink', [bookmark_a.id])['result'])

    def test_rpc_portal_denied(self):
        self.authenticate('glass_bm_p', 'glass_bm_p')
        self.assertIn('AccessError', self._error(self._rpc('glass.bookmark', 'search_read', [], fields=['name'])))

    # ----------------------------------------------------------
    # Name, limit, uniqueness
    # ----------------------------------------------------------

    def test_name_rules(self):
        for name in ('', '   ', 'x' * (80 + 1)):
            with self.subTest(name=name), self.assertRaises(ValidationError):
                self._create(self.user_a, name=name)
        self.assertTrue(self._create(self.user_a, name='x' * 80))

    def test_limit_per_user(self):
        Bookmark = self.env['glass.bookmark'].with_user(self.user_a)
        # distinct, valid targets: one form bookmark per existing partner
        partners = self.env['res.partner'].create([{'name': f'P{i}'} for i in range(BOOKMARK_LIMIT + 1)])
        for partner in partners[:BOOKMARK_LIMIT]:
            Bookmark.create(self._vals(name=partner.name, res_id=partner.id, view_type='form'))
        with self.assertRaises(ValidationError):
            Bookmark.create(self._vals(name='one too many', res_id=partners[-1].id, view_type='form'))
        # another user is not affected
        self.assertTrue(self._create(self.user_b))

    def test_duplicate(self):
        self._create(self.user_a)
        with self.assertRaises(IntegrityError), mute_logger('odoo.sql_db'), self.cr.savepoint():
            self._create(self.user_a, name='again')
        self.assertTrue(self._create(self.user_b))  # same target, other owner

    # ----------------------------------------------------------
    # Reference validation
    # ----------------------------------------------------------

    def test_invalid_references(self):
        cases = {
            'unknown model': self._vals(res_model='does.not.exist'),
            'free text model': self._vals(res_model='javascript:alert(1)'),
            'abstract model': self._vals(res_model='base'),
            'transient model': self._vals(res_model='res.config.settings'),
            'model without read access': self._vals(res_model='ir.config_parameter'),
            'form without record': self._vals(view_type='form', res_id=0),
            'list with record': self._vals(view_type='list', res_id=self.partner.id),
            'missing record': self._vals(view_type='form', res_id=self.partner.id + 10_000_000),
            'negative id': self._vals(view_type='form', res_id=-1),
            'record hidden by rule': self._vals(view_type='form', res_id=self.secret.id),
            'action of another model': self._vals(action_id=self.users_action.id),
            'action of missing groups': self._vals(action_id=self.admin_action.id),
            'view not offered by the action': self._vals(view_type='pivot', action_id=self.partner_action.id),
        }
        for label, vals in cases.items():
            with self.subTest(label), self.assertRaises(ValidationError):
                self.env['glass.bookmark'].with_user(self.user_a).create(vals)

    def test_error_does_not_leak(self):
        with self.assertRaises(ValidationError) as hidden, self.cr.savepoint():
            self._create(self.user_a, view_type='form', res_id=self.secret.id)
        with self.assertRaises(ValidationError) as missing, self.cr.savepoint():
            self._create(self.user_a, view_type='form', res_id=self.partner.id + 10_000_000)
        self.assertEqual(str(hidden.exception), str(missing.exception))
        self.assertNotIn('Secret', str(hidden.exception))

    def test_target_is_revalidated(self):
        bookmark = self._create(self.user_a, res_id=self.partner.id, view_type='form', name='Visible')
        self.assertTrue(bookmark.with_user(self.user_a).glass_target())
        self.partner.name = 'Secret Partner'  # the record is now hidden for user A by the rule
        with self.assertRaises(ValidationError):
            bookmark.with_user(self.user_a).glass_target()
        self.partner.unlink()
        with self.assertRaises(ValidationError):
            bookmark.with_user(self.user_a).glass_target()

    def test_no_url_field(self):
        fields = self.env['glass.bookmark']._fields
        self.assertFalse([name for name in fields if 'url' in name or 'href' in name or 'link' in name])
