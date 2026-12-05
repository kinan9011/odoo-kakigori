from __future__ import annotations

import logging
import unittest
from datetime import datetime, time, timedelta
from unittest.mock import patch

from odoo import Command, fields
from odoo.exceptions import AccessError
from odoo.tests import tagged
from odoo.modules.registry import Registry
from odoo.tests.common import TransactionCase, get_db_name, new_test_user

_logger = logging.getLogger(__name__)
CTX = {'no_reset_password': True, 'mail_notrack': True, 'mail_create_nosubscribe': True}

try:  # the accounting test base only exists next to the account addon
    from odoo.addons.account.tests.common import AccountTestInvoicingCommon
except ImportError:  # pragma: no cover
    AccountTestInvoicingCommon = TransactionCase


def _need(env, *models: str) -> None:
    """The dashboard is optional-app aware, so its app cards are only testable where the apps are installed."""
    missing = [m for m in models if m not in env]
    if missing:
        raise unittest.SkipTest(f'needs {", ".join(missing)} (run with the sales / accounting / CRM apps installed)')


@tagged('post_install', '-at_install')
class TestGlassDashboardSales(TransactionCase):
    """Sales cards under the user's rights: record rules, multi company, previous-period delta, chart buckets."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        _need(cls.env, 'sale.order')
        cls.company_a = cls.env.company
        cls.company_b = cls.env['res.company'].create({'name': 'Glass Other Co', 'currency_id': cls.company_a.currency_id.id})
        cls.today = fields.Date.context_today(cls.env['res.partner'])
        both = [Command.set([cls.company_a.id, cls.company_b.id])]
        cls.seller_x = new_test_user(cls.env, login='glass_sale_x', groups='base.group_user,sales_team.group_sale_salesman', context=CTX)
        cls.seller_y = new_test_user(cls.env, login='glass_sale_y', groups='base.group_user,sales_team.group_sale_salesman', context=CTX)
        cls.seller_x.write({'company_ids': both})
        cls.seller_y.write({'company_ids': both})
        cls.employee = new_test_user(cls.env, login='glass_sale_e', groups='base.group_user', context=CTX)
        cls.partner = cls.env['res.partner'].create({'name': 'Glass Customer'})

    @classmethod
    def order(cls, user, amount, company=None, day=None, state='sale', currency=None):
        company = company or cls.company_a
        day = day or cls.today
        order = cls.env['sale.order'].with_user(user).with_company(company).create({
            'partner_id': cls.partner.id,
            'company_id': company.id,
            'user_id': user.id,
            'order_line': [Command.create({'name': 'Glass line', 'product_uom_qty': 1, 'price_unit': amount})],
        })
        values = {'date_order': datetime.combine(day, time(12, 0)), 'state': state}
        if currency:
            values['currency_id'] = currency.id
        order.sudo().write(values)  # test setup only: positions the order in a period / state
        return order

    def get(self, user, companies=None, key='this_month'):
        companies = companies or self.company_a
        return self.env['glass.dashboard'].with_user(user).with_context(allowed_company_ids=companies.ids).get_data(key)

    def test_sales_total_and_open_quotations(self):
        self.order(self.seller_x, 100)
        self.order(self.seller_x, 50, state='draft')
        self.order(self.seller_x, 25, state='sent')
        kpis = self.get(self.seller_x)['kpis']
        self.assertAlmostEqual(kpis['sales']['value'], 100)
        self.assertAlmostEqual(kpis['quotations']['value'], 75)
        self.assertEqual(kpis['quotations']['sent'], 1)

    def test_record_rule_limits_the_salesman_to_own_orders(self):
        self.order(self.seller_x, 100)
        self.order(self.seller_y, 900)
        self.assertAlmostEqual(self.get(self.seller_x)['kpis']['sales']['value'], 100)
        self.assertAlmostEqual(self.get(self.seller_y)['kpis']['sales']['value'], 900)

    def test_only_allowed_companies_count(self):
        self.order(self.seller_x, 100, company=self.company_a)
        self.order(self.seller_x, 7, company=self.company_b)
        self.assertAlmostEqual(self.get(self.seller_x, self.company_a)['kpis']['sales']['value'], 100)
        self.assertAlmostEqual(self.get(self.seller_x, self.company_b)['kpis']['sales']['value'], 7)
        both = self.company_a | self.company_b
        self.assertAlmostEqual(self.get(self.seller_x, both)['kpis']['sales']['value'], 107)

    def test_a_company_the_user_may_not_use_is_refused(self):
        """A forged ``allowed_company_ids`` cannot widen the scope: core refuses the context."""
        self.order(self.seller_x, 7, company=self.company_b)
        self.seller_x.write({'company_ids': [Command.set([self.company_a.id])], 'company_id': self.company_a.id})
        forged = self.env['glass.dashboard'].with_user(self.seller_x).with_context(
            allowed_company_ids=[self.company_a.id, self.company_b.id]
        )
        with self.assertRaises(AccessError):
            forged.get_data('this_month')

    def test_delta_against_the_previous_period(self):
        # "last_7": the 7 days before are the previous period
        self.order(self.seller_x, 150, day=self.today)
        self.order(self.seller_x, 100, day=self.today - timedelta(days=8))
        kpis = self.get(self.seller_x, key='last_7')['kpis']
        self.assertAlmostEqual(kpis['sales']['value'], 150)
        self.assertEqual(kpis['sales']['delta'], 50.0)

    def test_delta_is_none_without_previous_data(self):
        self.order(self.seller_x, 150)
        self.assertIsNone(self.get(self.seller_x, key='last_7')['kpis']['sales']['delta'])

    def test_other_currency_is_converted_to_the_company_currency(self):
        other = self.env['res.currency'].with_context(active_test=False).search([('id', '!=', self.company_a.currency_id.id)], limit=1)
        other.active = True
        self.env['res.currency.rate'].create({
            'currency_id': other.id, 'company_id': self.company_a.id, 'name': self.today - timedelta(days=400), 'rate': 2.0,
        })
        order = self.order(self.seller_x, 100, currency=other)
        total = self.get(self.seller_x)['kpis']['sales']['value']
        self.assertAlmostEqual(total, other._convert(order.amount_untaxed, self.company_a.currency_id, self.company_a, self.today))
        self.assertNotAlmostEqual(total, 100)

    def test_chart_has_eight_week_buckets_and_the_last_is_this_week(self):
        # company B has no invoices (the demo data of accounting sits in company A): the chart falls back to sales
        b = self.company_b
        self.order(self.seller_x, 80, company=b)
        self.order(self.seller_x, 20, company=b, day=self.today - timedelta(weeks=3))
        self.order(self.seller_x, 999, company=b, day=self.today - timedelta(weeks=9))  # outside the window
        chart = self.get(self.seller_x, b)['chart']
        self.assertEqual(chart['source'], 'sales')
        self.assertEqual(len(chart['bars']), 8)
        self.assertAlmostEqual(chart['bars'][-1]['value'], 80)
        self.assertAlmostEqual(chart['bars'][-4]['value'], 20)
        self.assertAlmostEqual(sum(b['value'] for b in chart['bars']), 100)

    def test_chart_week_follows_monday_whatever_the_language_week_start(self):
        """``:week`` groups follow the language (Sunday in en_US); the chart folds days into Monday weeks itself."""
        monday = self.today - timedelta(days=self.today.weekday())
        b = self.company_b
        self.order(self.seller_x, 10, company=b, day=monday)
        self.order(self.seller_x, 5, company=b, day=monday - timedelta(days=1))  # the Sunday before: the previous week
        bars = self.get(self.seller_x, b)['chart']['bars']
        self.assertAlmostEqual(bars[-1]['value'], 10)
        self.assertAlmostEqual(bars[-2]['value'], 5)

    def test_day_bounds_follow_the_users_timezone(self):
        """A sale at 01:00 local time (UTC+10) is 15:00 UTC of the day before: it belongs to the local day."""
        self.seller_x.tz = 'Australia/Brisbane'
        dash = self.env['glass.dashboard'].with_user(self.seller_x)
        start = dash._glass_dt(self.today)
        end = dash._glass_dt(self.today, True)
        self.assertEqual(end - start, timedelta(days=1))
        self.assertEqual(start, datetime.combine(self.today - timedelta(days=1), time(14, 0)))
        self.seller_x.tz = 'America/Los_Angeles'
        start = self.env['glass.dashboard'].with_user(self.seller_x)._glass_dt(self.today)
        self.assertIn(start.hour, (7, 8))

    def test_chart_is_absent_for_an_employee(self):
        self.order(self.seller_x, 80, company=self.company_b)
        self.assertIsNone(self.get(self.employee)['chart'])  # (company B is not even allowed to an employee: see the forged-context test)

    def test_employee_without_sales_rights_gets_no_sales_cards(self):
        self.order(self.seller_x, 100)
        data = self.get(self.employee)
        self.assertNotIn('sales', data['kpis'])
        self.assertNotIn('quotations', data['kpis'])
        self.assertNotIn('quotation', data['quick'])

    def test_salesman_can_start_a_quotation(self):
        self.assertIn('quotation', self.get(self.seller_x)['quick'])


@tagged('post_install', '-at_install')
class TestGlassDashboardInvoices(AccountTestInvoicingCommon):
    """Accounting cards: invoiced, to collect, overdue list. Names come from records the user may read."""

    @classmethod
    def setUpClass(cls) -> None:
        if 'account.move' not in Registry(get_db_name()):
            raise unittest.SkipTest('needs account.move (run with the accounting app installed)')
        super().setUpClass()
        cls.today = fields.Date.context_today(cls.env['res.partner'])
        cls.accountant = new_test_user(
            cls.env, login='glass_acc', groups='base.group_user,account.group_account_invoice', context=CTX,
        )
        cls.employee = new_test_user(cls.env, login='glass_acc_e', groups='base.group_user', context=CTX)

    def invoice(self, amount, days_ago=0, due_days_ago=None, post=True):
        date = self.today - timedelta(days=days_ago)
        move = self._create_invoice_one_line(price_unit=amount, tax_ids=[], invoice_date=date, partner_id=self.partner_a.id)
        if due_days_ago is not None:
            move.invoice_date_due = self.today - timedelta(days=due_days_ago)
        if post:
            move.action_post()
            if due_days_ago is not None:
                move.invoice_date_due = self.today - timedelta(days=due_days_ago)  # the payment term must not move it
        return move

    def get(self, user, key='this_month'):
        return self.env['glass.dashboard'].with_user(user).get_data(key)

    def test_invoiced_collect_and_overdue(self):
        self.invoice(300, due_days_ago=5)
        self.invoice(200, due_days_ago=-10)
        self.invoice(999, post=False)  # draft: never counted
        data = self.get(self.accountant, 'last_7')
        self.assertAlmostEqual(data['kpis']['invoiced']['value'], 500)
        self.assertAlmostEqual(data['kpis']['collect']['value'], 500)
        self.assertAlmostEqual(data['kpis']['collect']['overdue'], 300)

    def test_overdue_list_is_sorted_limited_and_plain(self):
        for n in range(7):
            self.invoice(100 + n, due_days_ago=10 + n)
        rows = self.get(self.accountant)['overdue']
        self.assertEqual(len(rows), 5)
        self.assertEqual([r['days_late'] for r in rows], sorted((r['days_late'] for r in rows), reverse=True))
        self.assertEqual(rows[0]['name'], self.partner_a.display_name)
        self.assertEqual(set(rows[0]), {'id', 'name', 'ref', 'amount', 'currency_id', 'days_late'})

    def test_employee_without_accounting_rights_sees_nothing(self):
        self.invoice(300, due_days_ago=5)
        data = self.get(self.employee)
        for key in ('invoiced', 'collect'):
            self.assertNotIn(key, data['kpis'])
        self.assertEqual(data['overdue'], [])
        self.assertNotIn('invoice', data['quick'])

    def test_previous_period_delta_for_invoices(self):
        self.invoice(100, days_ago=10)
        self.invoice(50, days_ago=1)
        kpis = self.get(self.accountant, 'last_7')['kpis']
        self.assertAlmostEqual(kpis['invoiced']['value'], 50)
        self.assertEqual(kpis['invoiced']['delta'], -50.0)

    def test_chart_uses_invoiced_revenue(self):
        self.invoice(300)
        chart = self.get(self.accountant)['chart']
        self.assertEqual(chart['source'], 'invoiced')
        self.assertEqual(len(chart['bars']), 8)
        self.assertAlmostEqual(chart['bars'][-1]['value'], 300)


@tagged('post_install', '-at_install')
class TestGlassDashboardConversionQueries(TransactionCase):
    """Currency conversion of the chart and of the totals: same figures as a row by row ``_convert``, and no query per row."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        _need(cls.env, 'account.move')
        cls.company = cls.env.company
        cls.today = fields.Date.context_today(cls.env['res.partner'])
        currencies = cls.env['res.currency'].with_context(active_test=False).search(
            [('id', '!=', cls.company.currency_id.id)], limit=3, order='id',
        )
        currencies.active = True
        cls.foreign = cls.env['res.company'].browse()
        for n, currency in enumerate(currencies):
            company = cls.env['res.company'].create({'name': f'Glass Rate Co {n}', 'currency_id': currency.id})
            cls.env['res.currency.rate'].create({
                'currency_id': currency.id, 'company_id': company.id, 'name': cls.today - timedelta(days=400), 'rate': 1.5 + n,
            })
            cls.foreign |= company
        monday = cls.today - timedelta(days=cls.today.weekday())
        cls.weeks = [monday - timedelta(weeks=n) for n in range(7, -1, -1)]

    def _rows(self, daily: bool) -> list:
        """What ``_read_group`` of the invoices answers: one amount per (day, company), the companies sharing one prefetch."""
        days = [self.weeks[0] + timedelta(days=n) for n in range((self.today - self.weeks[0]).days + 1)] if daily else self.weeks
        return [(day, company, 10.0 + day.toordinal() % 7) for day in days for company in self.foreign]

    def _measure(self, daily: bool):
        rows = self._rows(daily)

        def read_group(model, domain, groupby=(), aggregates=(), **_kw):
            if groupby[0].startswith('invoice_date'):
                return [(day, company, amount) for day, company, amount in rows]
            totals = {}
            for _day, company, amount in rows:
                totals[company] = totals.get(company, 0.0) + amount
            return list(totals.items())

        dash = self.env['glass.dashboard']
        self.env.invalidate_all()
        before = self.env.cr.sql_log_count
        with patch.object(type(self.env['account.move']), '_read_group', read_group):
            chart = dash._glass_chart(self.today, set())
            total = dash._glass_total('account.move', [], 'amount_untaxed_signed', 'company_id', self.today, set())
        queries = self.env.cr.sql_log_count - before
        # reference: the plain core conversion of every row, the way the dashboard did it before
        target = self.company.currency_id
        expected = dict.fromkeys(self.weeks, 0.0)
        for day, company, amount in rows:
            week = day - timedelta(days=day.weekday())
            expected[week] += company.currency_id._convert(amount, target, company, week)
        self.assertEqual([bar['value'] for bar in chart['bars']], [round(v, 2) for v in expected.values()])
        by_company = {}
        for _day, company, amount in rows:
            by_company[company] = by_company.get(company, 0.0) + amount
        self.assertAlmostEqual(
            total, sum(c.currency_id._convert(a, target, c, self.today) for c, a in by_company.items()),
        )
        return queries

    def test_queries_do_not_grow_with_the_number_of_days(self):
        self._measure(False)  # warm up: the first run pays the registry caches, not the conversions
        weekly, daily = self._measure(False), self._measure(True)
        _logger.info('CONVERSION-QUERIES weekly=%s daily=%s', weekly, daily)
        self.assertEqual(daily, weekly, 'one conversion per row must not mean one query per row')
