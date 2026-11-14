import { Component, onWillDestroy, onWillStart, useState } from '@odoo/owl';

import { _t } from '@web/core/l10n/translation';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { useService } from '@web/core/utils/hooks';
import { formatMonetary } from '@web/views/fields/formatters';

import { dayPart } from '../shell/utils';
import { GlassBarChart } from './bar_chart';

const { DateTime } = luxon;

export const RANGE_KEYS = Object.freeze(['today', 'yesterday', 'last_7', 'this_month', 'last_month', 'this_year']);

/** Quick-create buttons: the server only names the keys, the actions live here (nothing from the server is a model or URL). */
export const QUICK_ACTIONS = Object.freeze({
    quotation: { icon: 'fa-file-o', model: 'sale.order', context: {} },
    invoice: { icon: 'fa-file-text-o', model: 'account.move', context: { default_move_type: 'out_invoice' } },
    lead: { icon: 'fa-bullseye', model: 'crm.lead', context: { default_type: 'opportunity' } },
    contact: { icon: 'fa-user-plus', model: 'res.partner', context: {} },
});

export function rangeOptions() {
    return [
        ['today', _t('Today')],
        ['yesterday', _t('Yesterday')],
        ['last_7', _t('Last 7 days')],
        ['this_month', _t('This month')],
        ['last_month', _t('Last month')],
        ['this_year', _t('This year')],
    ].map(([id, label]) => ({ id, label }));
}

export function quickLabel(key) {
    return {
        quotation: _t('New Quotation'),
        invoice: _t('New Invoice'),
        lead: _t('New Lead'),
        contact: _t('New Contact'),
    }[key];
}

/** The "my day" counters present in the answer (absent ones are not shown). */
export function myDayCards(myDay = {}) {
    const defs = [
        ['overdue', _t('Overdue'), 'fa-exclamation-circle', 'bad'],
        ['today', _t('Due today'), 'fa-calendar-check-o', 'acc'],
        ['next7', _t('Next 7 days'), 'fa-calendar', 'muted'],
        ['unread', _t('Unread messages'), 'fa-inbox', 'muted'],
    ];
    return defs
        .filter(([key]) => Number.isInteger(myDay[key]))
        .map(([key, label, icon, tone]) => ({ key, label, icon, tone, value: myDay[key] }));
}

/** Pill of a KPI: tone `up` / `down` / `acc` / `muted`, icon and plain text. */
export function deltaPill(delta) {
    if (delta === null || delta === undefined) {
        return { tone: 'muted', icon: 'fa-minus', text: _t('No previous period') };
    }
    const tone = delta >= 0 ? 'up' : 'down';
    return {
        tone,
        icon: delta >= 0 ? 'fa-arrow-up' : 'fa-arrow-down',
        text: _t('%s%% vs previous period', Math.abs(delta)),
    };
}

/** KPI cards present in the answer; `fmt` formats an amount with the company currency. */
export function kpiCards(kpis = {}, fmt = (value) => String(value)) {
    const cards = [];
    if (kpis.sales) {
        cards.push({ key: 'sales', label: _t('Sales'), icon: 'fa-shopping-bag', value: fmt(kpis.sales.value), pill: deltaPill(kpis.sales.delta) });
    }
    if (kpis.invoiced) {
        cards.push({ key: 'invoiced', label: _t('Invoiced'), icon: 'fa-file-text-o', value: fmt(kpis.invoiced.value), pill: deltaPill(kpis.invoiced.delta) });
    }
    if (kpis.collect) {
        const late = kpis.collect.overdue || 0;
        cards.push({
            key: 'collect',
            label: _t('To collect'),
            icon: 'fa-money',
            value: fmt(kpis.collect.value),
            pill: { tone: late > 0 ? 'down' : 'up', icon: 'fa-clock-o', text: _t('%s overdue', fmt(late)) },
        });
    }
    if (kpis.quotations) {
        cards.push({
            key: 'quotations',
            label: _t('Open quotations'),
            icon: 'fa-paper-plane-o',
            value: fmt(kpis.quotations.value),
            pill: { tone: 'acc', icon: 'fa-hourglass-half', text: _t('%s waiting for the customer', kpis.quotations.sent || 0) },
        });
    }
    if (kpis.pipeline) {
        cards.push({
            key: 'pipeline',
            label: _t('Pipeline'),
            icon: 'fa-line-chart',
            value: fmt(kpis.pipeline.value),
            pill: { tone: 'acc', icon: 'fa-bullseye', text: _t('Open: %s', kpis.pipeline.count || 0) },
        });
    }
    return cards;
}

/** Domain of the "View all" button (a constant, the date is today's). */
export function overdueDomain(today) {
    return [
        ['move_type', '=', 'out_invoice'],
        ['state', '=', 'posted'],
        ['payment_state', 'in', ['not_paid', 'partial']],
        ['invoice_date_due', '<', today],
    ];
}

/**
 * The Frost dashboard: hero + quick create, "my day" counters, KPI cards, a weekly revenue chart and the
 * overdue invoices. All numbers come from `glass.dashboard.get_data`, computed under the user's rights; a card
 * whose app is not installed (or readable) is absent from the answer and not rendered.
 */
export class GlassDashboard extends Component {
    static template = 'muk_web_glass_theme.Dashboard';
    static components = { GlassBarChart };
    static props = { '*': true };

    setup() {
        this.orm = useService('orm');
        this.action = useService('action');
        this.ranges = rangeOptions();
        this.state = useState({ range: 'this_month', data: null, loading: true, failed: false });
        this.seq = 0;
        this.alive = true;
        onWillDestroy(() => {
            this.alive = false;
        });
        onWillStart(() => this.load());
    }

    async load(range = this.state.range) {
        const seq = ++this.seq;
        this.requested = range;
        this.state.loading = true;
        try {
            const data = await this.orm.call('glass.dashboard', 'get_data', [range]);
            if (this.alive && seq === this.seq) {
                this.state.data = data;
                this.state.range = range;
                this.state.failed = false;
            }
        } catch {
            if (this.alive && seq === this.seq) {
                this.state.failed = true;
            }
        } finally {
            if (this.alive && seq === this.seq) {
                this.state.loading = false;
            }
        }
    }

    // ------------------------------------------------------------------
    // View model
    // ------------------------------------------------------------------

    format = (value) => formatMonetary(value, { currencyId: this.state.data?.currency_id });

    get dateLine() {
        return DateTime.now().toLocaleString({ weekday: 'long', day: 'numeric', month: 'long' });
    }

    get greeting() {
        const name = (user.name || '').trim().split(/\s+/)[0] || '';
        const part = dayPart(DateTime.now().hour);
        if (part === 'morning') {
            return _t('Good morning, %s', name);
        }
        return part === 'afternoon' ? _t('Good afternoon, %s', name) : _t('Good evening, %s', name);
    }

    get rangeLine() {
        const range = this.state.data?.range;
        if (!range) {
            return '';
        }
        const show = (iso) => DateTime.fromISO(iso).toLocaleString(DateTime.DATE_MED);
        return `${show(range.start)} – ${show(range.end)}`;
    }

    get quick() {
        return (this.state.data?.quick || [])
            .filter((key) => Object.hasOwn(QUICK_ACTIONS, key))
            .map((key) => ({ key, label: quickLabel(key), icon: QUICK_ACTIONS[key].icon }));
    }

    get myDay() {
        return myDayCards(this.state.data?.my_day);
    }

    get kpis() {
        return kpiCards(this.state.data?.kpis, this.format);
    }

    get chart() {
        return this.state.data?.chart || null;
    }

    get chartTotal() {
        return this.format((this.chart?.bars || []).reduce((sum, bar) => sum + (bar.value || 0), 0));
    }

    get chartTitle() {
        return this.chart?.source === 'sales' ? _t('Sales') : _t('Invoiced revenue');
    }

    get overdue() {
        return (this.state.data?.overdue || []).map((row) => ({
            ...row,
            amountText: formatMonetary(row.amount, { currencyId: row.currency_id }),
            lateText: _t('%s d late', row.days_late),
        }));
    }

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    setRange(key) {
        if (RANGE_KEYS.includes(key) && key !== (this.requested ?? this.state.range)) {
            this.load(key);
        }
    }

    openQuick(key) {
        const def = QUICK_ACTIONS[key];
        if (!def || !this.state.data?.quick?.includes(key)) {
            return;
        }
        this.action.doAction({
            type: 'ir.actions.act_window',
            res_model: def.model,
            views: [[false, 'form']],
            target: 'current',
            context: { ...def.context },
        });
    }

    openInvoice(row) {
        if (!Number.isInteger(row.id)) {
            return;
        }
        this.action.doAction({
            type: 'ir.actions.act_window',
            res_model: 'account.move',
            res_id: row.id,
            views: [[false, 'form']],
            target: 'current',
        });
    }

    openOverdue() {
        this.action.doAction({
            type: 'ir.actions.act_window',
            name: _t('Overdue invoices'),
            res_model: 'account.move',
            views: [[false, 'list'], [false, 'form']],
            domain: overdueDomain(DateTime.now().toISODate()),
            context: { default_move_type: 'out_invoice' },
        });
    }
}

registry.category('actions').add('glass_dashboard', GlassDashboard);
