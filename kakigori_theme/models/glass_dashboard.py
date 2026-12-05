from __future__ import annotations

from datetime import date, datetime, time, timedelta

import pytz

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, ValidationError

RANGE_KEYS = ('today', 'yesterday', 'last_7', 'this_month', 'last_month', 'this_year')
CHART_WEEKS = 8
OVERDUE_LIMIT = 5
OUT_TYPES = ('out_invoice', 'out_refund')

# Quick-create buttons of the hero card: key -> model that must be creatable (the client holds the matching
# fixed action; nothing here is ever an URL or a free model name).
QUICK_MODELS = {
    'quotation': 'sale.order',
    'invoice': 'account.move',
    'lead': 'crm.lead',
    'contact': 'res.partner',
}


class GlassDashboard(models.AbstractModel):
    """Data of the Kakigori dashboard screen, computed entirely under the *calling user's* rights.

    There is no ``sudo`` anywhere: access rights, record rules and the multi-company rules (through the
    ``allowed_company_ids`` of the context, i.e. ``env.companies``) apply to every count and sum. A card
    whose model is not installed, or that the user may not read, is simply absent from the answer.
    """

    _name = 'glass.dashboard'
    _description = 'Kakigori Dashboard'

    # ----------------------------------------------------------
    # Helper
    # ----------------------------------------------------------

    @api.model
    def _glass_can(self, model: str, operation: str = 'read') -> bool:
        """Return whether ``model`` is installed in this registry and the user may ``operation`` on it."""
        return model in self.env and self.env[model].has_access(operation)

    @api.model
    def _glass_period(self, key: str, today: date) -> tuple[date, date]:
        """Return the inclusive ``(start, end)`` dates of a range key."""
        if key == 'today':
            return today, today
        if key == 'yesterday':
            day = today - timedelta(days=1)
            return day, day
        if key == 'last_7':
            return today - timedelta(days=6), today
        if key == 'last_month':
            end = today.replace(day=1) - timedelta(days=1)
            return end.replace(day=1), end
        if key == 'this_year':
            return today.replace(month=1, day=1), today
        return today.replace(day=1), today  # this_month

    @api.model
    def _glass_previous(self, start: date, end: date) -> tuple[date, date]:
        """Return the period of the same length that ends the day before ``start``."""
        days = (end - start).days + 1
        return start - timedelta(days=days), start - timedelta(days=1)

    @api.model
    def _glass_convert(self, amount: float, currency, on: date, company=None, foreign: set | None = None) -> float:
        """Return ``amount`` in the currency of the active company.

        An empty ``currency`` is taken as the active company currency (no conversion). ``company`` owns the rate:
        the company of the record, else the active company. The id of every currency that really needed a rate is
        added to ``foreign``, so the answer can say that a figure was converted.
        """
        target = self.env.company.currency_id
        if not currency or currency == target:
            return amount
        if foreign is not None and amount:
            foreign.add(currency.id)
        return currency._convert(amount, target, company or self.env.company, on)

    @api.model
    def _glass_total(self, model: str, domain: list, field: str, by: str, on: date, foreign: set | None = None) -> float:
        """Sum ``field`` over ``domain``, converted to the active company currency.

        ``by`` is ``currency_id`` (amount in a document currency) or ``company_id`` (amount in the company
        currency of each record, converted at the rate of that company). A record without company (or without
        currency) is counted in the currency of the active company.
        """
        rows = self.env[model]._read_group(domain, groupby=[by], aggregates=[f'{field}:sum'])
        total = 0.0
        for group, amount in rows:
            if by == 'currency_id':
                currency, owner = group, None
            else:
                currency, owner = group.currency_id, group
            total += self._glass_convert(amount or 0.0, currency, on, owner or None, foreign)
        return total

    @staticmethod
    def _glass_delta(current: float, previous: float):
        """Return the change in percent against the previous period, ``None`` when there is nothing to compare."""
        if not previous:
            return None
        return round((current - previous) / abs(previous) * 100, 1)

    @api.model
    def _glass_dt(self, day: date, end: bool = False) -> datetime:
        """Return the (naive UTC) instant the user's day starts at, or the day after when ``end``.

        The period dates come from ``context_today`` (the user's timezone), so the datetime bounds of
        ``date_order`` must be that local midnight too.
        """
        tz = self.env.tz  # same lookup as ``context_today``: an unknown name falls back to UTC
        local = tz.localize(datetime.combine(day + timedelta(days=1) if end else day, time.min))
        return local.astimezone(pytz.utc).replace(tzinfo=None)

    # ----------------------------------------------------------
    # Cards
    # ----------------------------------------------------------

    @api.model
    def _glass_my_day(self, today: date) -> dict:
        """Counters of the user's own activities and unread messages."""
        result = {}
        if self._glass_can('mail.activity'):
            activity = self.env['mail.activity']
            mine = [('user_id', '=', self.env.uid)]
            result['overdue'] = activity.search_count([*mine, ('date_deadline', '<', today)])
            result['today'] = activity.search_count([*mine, ('date_deadline', '=', today)])
            result['next7'] = activity.search_count(
                [*mine, ('date_deadline', '>', today), ('date_deadline', '<=', today + timedelta(days=7))]
            )
        if self._glass_can('mail.message'):
            result['unread'] = self.env['mail.message'].search_count([('needaction', '=', True)])
        return result

    @api.model
    def _glass_kpis(self, start: date, end: date, today: date, foreign: set) -> dict:
        """Sales, invoiced, to collect, open quotations and pipeline (only the installed, readable ones)."""
        p_start, p_end = self._glass_previous(start, end)
        kpis = {}
        if self._glass_can('sale.order'):
            def sales(a, b):
                return self._glass_total(
                    'sale.order',
                    [('state', '=', 'sale'), ('date_order', '>=', self._glass_dt(a)), ('date_order', '<', self._glass_dt(b, True))],
                    'amount_untaxed', 'currency_id', b, foreign,
                )
            value = sales(start, end)
            kpis['sales'] = {'value': value, 'delta': self._glass_delta(value, sales(p_start, p_end))}
            quotes = [('state', 'in', ('draft', 'sent'))]
            kpis['quotations'] = {
                'value': self._glass_total('sale.order', quotes, 'amount_untaxed', 'currency_id', today, foreign),
                'sent': self.env['sale.order'].search_count([('state', '=', 'sent')]),
            }
        if self._glass_can('account.move'):
            def invoiced(a, b):
                return self._glass_total(
                    'account.move',
                    [('move_type', 'in', OUT_TYPES), ('state', '=', 'posted'), ('invoice_date', '>=', a), ('invoice_date', '<=', b)],
                    'amount_untaxed_signed', 'company_id', b, foreign,
                )
            value = invoiced(start, end)
            kpis['invoiced'] = {'value': value, 'delta': self._glass_delta(value, invoiced(p_start, p_end))}
            open_domain = [('move_type', 'in', OUT_TYPES), ('state', '=', 'posted'), ('payment_state', 'in', ('not_paid', 'partial'))]
            kpis['collect'] = {
                'value': self._glass_total('account.move', open_domain, 'amount_residual_signed', 'company_id', today, foreign),
                'overdue': self._glass_total(
                    'account.move', [*open_domain, ('invoice_date_due', '<', today)], 'amount_residual_signed', 'company_id', today, foreign
                ),
            }
        if self._glass_can('crm.lead'):
            domain = [('type', '=', 'opportunity'), ('probability', '<', 100)]
            kpis['pipeline'] = {
                'value': self._glass_total('crm.lead', domain, 'expected_revenue', 'company_id', today, foreign),
                'count': self.env['crm.lead'].search_count(domain),
            }
        return kpis

    @api.model
    def _glass_chart(self, today: date, foreign: set) -> dict | None:
        """Revenue without taxes of the last eight weeks: invoiced, else (nothing invoiced yet) sold.

        Only the sources the user may read are tried; ``None`` when there is none.
        """
        monday = today - timedelta(days=today.weekday())
        weeks = [monday - timedelta(weeks=n) for n in range(CHART_WEEKS - 1, -1, -1)]
        sources = []
        if self._glass_can('account.move'):
            sources.append((
                'invoiced', 'account.move', 'amount_untaxed_signed', 'company_id', 'invoice_date',
                [('move_type', 'in', OUT_TYPES), ('state', '=', 'posted'), ('invoice_date', '>=', weeks[0])],
            ))
        if self._glass_can('sale.order'):
            sources.append((
                'sales', 'sale.order', 'amount_untaxed', 'currency_id', 'date_order',
                [('state', '=', 'sale'), ('date_order', '>=', self._glass_dt(weeks[0]))],
            ))
        chart = None
        for source, model, field, by, group, domain in sources:
            values = dict.fromkeys(weeks, 0.0)
            # by day, then folded into Monday weeks here: ``:week`` follows the week start of the user's language
            rows = self.env[model]._read_group(domain, groupby=[f'{group}:day', by], aggregates=[f'{field}:sum'])
            for bucket, record, amount in rows:
                day = fields.Date.to_date(bucket)
                day = day - timedelta(days=day.weekday())
                if day in values:
                    currency, owner = (record, None) if by == 'currency_id' else (record.currency_id, record)
                    values[day] += self._glass_convert(amount or 0.0, currency, day, owner or None, foreign)
            candidate = {
                'source': source,
                'bars': [
                    {'week': day.isocalendar()[1], 'start': day.isoformat(), 'value': round(value, 2)}  # start: data table row header (W13)
                    for day, value in values.items()
                ],
            }
            if any(bar['value'] for bar in candidate['bars']):
                return candidate
            chart = chart or candidate  # nothing anywhere: show the preferred source, empty
        return chart

    @api.model
    def _glass_overdue(self, today: date) -> list:
        """The most overdue customer invoices (names are read under the user's rights, ``sudo`` is never used)."""
        if not self._glass_can('account.move'):
            return []
        moves = self.env['account.move'].search(
            [
                ('move_type', '=', 'out_invoice'),
                ('state', '=', 'posted'),
                ('payment_state', 'in', ('not_paid', 'partial')),
                ('invoice_date_due', '<', today),
            ],
            order='invoice_date_due asc, id asc',
            limit=OVERDUE_LIMIT,
        )
        return [
            {
                'id': move.id,
                'name': move.invoice_partner_display_name or '',  # stored: a partner hidden by a record rule never raises
                'ref': move.name or '',
                'amount': move.amount_residual,
                'currency_id': move.currency_id.id,
                'days_late': (today - move.invoice_date_due).days,
            }
            for move in moves
        ]

    # ----------------------------------------------------------
    # Functions
    # ----------------------------------------------------------

    @api.model
    @api.readonly
    def get_data(self, range_key: str = 'this_month') -> dict:
        """Return every card of the dashboard for the range, as plain numbers and strings."""
        if not self.env.user._is_internal():
            raise AccessError(_('The dashboard is for internal users.'))
        if not isinstance(range_key, str) or range_key not in RANGE_KEYS:
            raise ValidationError(_('Unknown dashboard range.'))
        today = fields.Date.context_today(self)
        start, end = self._glass_period(range_key, today)
        foreign = set()  # currencies that needed a rate: any figure converted into the company currency is approximate
        return {
            'range': {'key': range_key, 'start': fields.Date.to_string(start), 'end': fields.Date.to_string(end)},
            'currency_id': self.env.company.currency_id.id,
            'my_day': self._glass_my_day(today),
            'kpis': self._glass_kpis(start, end, today, foreign),
            'chart': self._glass_chart(today, foreign),
            'overdue': self._glass_overdue(today),
            'quick': [
                key for key, model in QUICK_MODELS.items() if self._glass_can(model, 'create')
            ],
            'mixed_currency': bool(foreign),
        }
