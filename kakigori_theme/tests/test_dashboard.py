from __future__ import annotations

import re
from datetime import timedelta
from pathlib import Path

from odoo import fields
from odoo.exceptions import AccessError, ValidationError
from odoo.tests import tagged
from odoo.tests.common import TransactionCase, new_test_user

from odoo.addons.kakigori_theme.models.glass_dashboard import RANGE_KEYS

MODULE = Path(__file__).parents[1]
DASHBOARD = MODULE / 'static/src/webclient/dashboard'
FORBIDDEN_SINKS = (
    r't-raw', r't-out', r'markup\(', r'innerHTML', r'outerHTML', r'insertAdjacentHTML',
    r'document\.write', r'\beval\(', r'new Function', r'dangerouslySetInnerHTML', r'xml`',
    r'window\.open', r'location\.(href|assign|replace)\s*=',
)
CTX = {'no_reset_password': True, 'mail_notrack': True, 'mail_create_nosubscribe': True}


@tagged('post_install', '-at_install')
class TestGlassDashboardCore(TransactionCase):
    """``glass.dashboard.get_data``: range allowlist, internal users only, own counters, no card without its app."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.user = new_test_user(cls.env, login='glass_dash_a', groups='base.group_user', context=CTX)
        cls.other = new_test_user(cls.env, login='glass_dash_b', groups='base.group_user', context=CTX)
        cls.portal = new_test_user(cls.env, login='glass_dash_p', groups='base.group_portal', context=CTX)
        cls.record = cls.env['res.partner'].create({'name': 'Dash Record'})
        cls.todo = cls.env.ref('mail.mail_activity_data_todo')

    def get(self, user=None, key='this_month'):
        return self.env['glass.dashboard'].with_user(user or self.user).get_data(key)

    def schedule(self, user, days):
        return self.env['mail.activity'].create({
            'res_model_id': self.env['ir.model']._get_id('res.partner'),
            'res_id': self.record.id,
            'activity_type_id': self.todo.id,
            'user_id': user.id,
            # the day of the user the card is computed for (his timezone), not the day of the test runner: the two differ at night
            'date_deadline': fields.Date.context_today(self.record.with_user(user)) + timedelta(days=days),
        })

    def test_period_and_previous_period_dates(self):
        dash = self.env['glass.dashboard']
        monday = dash._glass_period('this_month', fields.Date.to_date('2026-11-14'))
        self.assertEqual([str(d) for d in monday], ['2026-11-01', '2026-11-14'])
        self.assertEqual([str(d) for d in dash._glass_previous(*monday)], ['2026-10-18', '2026-10-31'])

    def test_unknown_timezone_falls_back_to_utc(self):
        # the same fallback as ``context_today``: a bad ``tz`` in the RPC context must not break the dashboard
        dash = self.env['glass.dashboard'].with_context(tz='Not/AZone')
        day = fields.Date.to_date('2026-11-14')
        self.assertEqual(dash._glass_dt(day).isoformat(), '2026-11-14T00:00:00')
        self.assertEqual(dash._glass_dt(day, end=True).isoformat(), '2026-11-15T00:00:00')
        data = dash.with_user(self.user).get_data('last_7')
        self.assertEqual(data['range']['key'], 'last_7')

    def test_every_range_key_answers(self):
        for key in RANGE_KEYS:
            with self.subTest(key=key):
                data = self.get(key=key)
                self.assertEqual(data['range']['key'], key)
                self.assertLessEqual(data['range']['start'], data['range']['end'])

    def test_unknown_range_is_rejected(self):
        for bad in ('', 'week', 'THIS_MONTH', 'this_month; drop', None, 5, ['today'], {'a': 1}, True):
            with self.subTest(bad=bad), self.assertRaises(ValidationError):
                self.get(key=bad)

    def test_portal_user_is_denied(self):
        with self.assertRaises(AccessError):
            self.get(self.portal)

    def test_my_day_counts_only_the_users_own_activities(self):
        self.schedule(self.user, -3)
        self.schedule(self.user, 0)
        self.schedule(self.user, 2)
        self.schedule(self.other, -1)
        self.schedule(self.other, 0)
        mine = self.get(self.user)['my_day']
        self.assertEqual((mine['overdue'], mine['today'], mine['next7']), (1, 1, 1))
        theirs = self.get(self.other)['my_day']
        self.assertEqual((theirs['overdue'], theirs['today'], theirs['next7']), (1, 1, 0))

    def test_cards_of_missing_apps_are_absent(self):
        data = self.get()
        for model, key in (('sale.order', 'sales'), ('account.move', 'invoiced'), ('crm.lead', 'pipeline')):
            if model not in self.env:
                self.assertNotIn(key, data['kpis'], model)
        if 'account.move' not in self.env:
            self.assertEqual(data['overdue'], [])
            self.assertNotIn('invoice', data['quick'])
        if 'sale.order' not in self.env and 'account.move' not in self.env:
            self.assertIsNone(data['chart'])

    def test_a_user_without_the_apps_rights_gets_no_cards(self):
        """An employee has no access to sales / accounting / CRM documents: no card, no error."""
        data = self.get()
        for key in ('sales', 'quotations', 'invoiced', 'collect', 'pipeline'):
            self.assertNotIn(key, data['kpis'])
        self.assertEqual(data['overdue'], [])
        self.assertIsNone(data['chart'])
        self.assertEqual(set(data['quick']) - {'contact'}, set())

    def test_answer_holds_only_plain_numbers_and_strings(self):
        def walk(value):
            if isinstance(value, dict):
                for key, item in value.items():
                    self.assertIsInstance(key, str)
                    walk(item)
            elif isinstance(value, (list, tuple)):
                for item in value:
                    walk(item)
            else:
                self.assertIsInstance(value, (int, float, str, type(None)), value)

        walk(self.get())

    def test_the_model_never_uses_sudo(self):
        text = (MODULE / 'models/glass_dashboard.py').read_text()
        self.assertNotRegex(text, r'sudo\(|with_user\(|SUPERUSER|\.su\b|\.execute\(|\bcr\.')

    def test_quick_create_keys_are_whitelisted(self):
        from odoo.addons.kakigori_theme.models.glass_dashboard import QUICK_MODELS
        self.assertEqual(set(QUICK_MODELS), {'quotation', 'invoice', 'lead', 'contact'})
        js = (DASHBOARD / 'dashboard.js').read_text()
        for key in QUICK_MODELS:
            self.assertIn(f'{key}: {{', js)

    def test_client_sources_are_safe(self):
        files = sorted(p for p in DASHBOARD.iterdir() if p.suffix in {'.js', '.xml', '.scss'})
        self.assertEqual({p.name for p in files}, {'bar_chart.js', 'dashboard.js', 'dashboard.scss', 'dashboard.xml', 'dashboard_action.js'})
        for path in files:
            text = path.read_text()
            with self.subTest(path=path.name):
                for sink in FORBIDDEN_SINKS:
                    self.assertIsNone(re.search(sink, text), sink)
                self.assertNotRegex(text, r'https?://')
                self.assertNotRegex(text, r'\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\b')
                self.assertNotRegex(text, r'@import|url\(')
        js = (DASHBOARD / 'dashboard.js').read_text()
        self.assertEqual(re.findall(r"orm\.(\w+)\(\s*'([\w.]+)'", js), [('call', 'glass.dashboard')])
        self.assertNotRegex(js, r"\brpc\(")
        self.assertNotIn('<svg', ''.join(p.read_text() for p in files if p.suffix == '.js'))  # no chart library, only the template
        xml = (DASHBOARD / 'dashboard.xml').read_text()
        self.assertGreaterEqual(xml.count('t-esc='), 15)

    def test_menu_and_action_are_for_employees(self):
        menu = self.env.ref('kakigori_theme.menu_glass_dashboard')
        self.assertEqual(menu.group_ids, self.env.ref('base.group_user'))
        action = self.env.ref('kakigori_theme.action_glass_dashboard')
        self.assertEqual((action.type, action.tag), ('ir.actions.client', 'glass_dashboard'))
        self.assertTrue(menu.web_icon_data)
        self.assertEqual(self.env['ir.model.access'].search([('model_id.model', '=', 'glass.dashboard')]).ids, [])


@tagged('post_install', '-at_install')
class TestGlassOnboardingCardSources(TransactionCase):
    """kakigori#356: the first-run card is tokens only (light and dark), has no motion, and renders with the first frame."""

    def test_card_styles_use_tokens_and_no_motion(self):
        scss = (DASHBOARD / 'dashboard.scss').read_text()
        block = scss[scss.index('.o_glass_dash_onboard {'):scss.index('    .o_glass_dash_quick_btn,')]
        self.assertNotRegex(block, r'transition|animation|@keyframes', 'no motion: nothing to switch off for reduced motion')
        self.assertNotRegex(block, r'#[0-9a-fA-F]{3,8}\b|\brgba?\(|\boklch\(|\bhsl', 'colors come from the theme tokens, so both modes work')
        self.assertIn('var(--card)', block)
        self.assertIn('focus-visible', block)

    def test_card_markup_is_a_landmark_with_a_heading_and_two_buttons_in_the_first_frame(self):
        xml = (DASHBOARD / 'dashboard.xml').read_text()
        start = xml.index('<section t-if="showOnboarding"')
        card = xml[start:xml.index('</section>', start)]
        self.assertRegex(card, r'aria-labelledby="(\w+)"[\s\S]*<h2[^>]*id="\1"')
        self.assertEqual(len(re.findall(r'<button type="button"', card)), 2)
        # not inside `state.data`: it must not wait for the figures (no layout shift)
        self.assertLess(start, xml.index('<t t-if="state.data">'))
        self.assertLess(start, xml.index('o_glass_dash_skeleton'))
        self.assertIn('tabindex="-1" t-ref="title"', xml)  # Dismiss moves the focus here
