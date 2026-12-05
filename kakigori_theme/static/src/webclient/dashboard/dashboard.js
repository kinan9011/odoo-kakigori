import { Component, onWillDestroy, useEffect, useRef, useState } from '@odoo/owl';

import { browser } from '@web/core/browser/browser';
import { _t } from '@web/core/l10n/translation';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { formatDate } from '@web/core/l10n/dates';
import { useService } from '@web/core/utils/hooks';
import { escape } from '@web/core/utils/strings';
import { formatMonetary } from '@web/views/fields/formatters';
import { session } from '@web/session';

import { ATTRS, DEFAULTS, pickOptions } from '../drawer/options';
import { featureState } from '../features/features';
import { greetingText } from '../shell/utils';
import { GlassBarChart } from './bar_chart';

const { DateTime } = luxon;

export const RANGE_KEYS = Object.freeze(['today', 'yesterday', 'last_7', 'this_month', 'last_month', 'this_year']);

/** An answer is reused for this long (ms) when the same range is asked again from the same dashboard. */
export const DASHBOARD_TTL = 30000;

/** KPI cards that follow the period switch; every other card is a point-in-time figure ("Right now"). */
export const PERIOD_KPIS = Object.freeze(['sales', 'invoiced']);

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
        ['overdue', _t('Activities overdue'), 'fa-exclamation-circle', 'bad'],
        ['today', _t('Activities due today'), 'fa-calendar-check-o', 'acc'],
        ['next7', _t('Activities in the next 7 days'), 'fa-calendar', 'muted'],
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
            pill: late > 0
                ? { tone: 'down', icon: 'fa-clock-o', text: _t('%s overdue', fmt(late)) }
                : { tone: 'up', icon: 'fa-check', text: _t('Nothing overdue') },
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

/**
 * What a tile opens (BL-087). Models, fields and operators are constants here; the only values taken from the answer are
 * the two ISO dates of the selected range, which are validated as dates first. Record rules and access rights apply to
 * the list as to any other, so a user never sees more than the dashboard counted.
 */
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function dayStart(iso, end = false) {
    const day = DateTime.fromISO(iso).startOf('day');
    return (end ? day.plus({ days: 1 }) : day).toUTC().toFormat('yyyy-MM-dd HH:mm:ss');
}

/** The list says what it is filtered by (the domain itself is invisible): the period goes into its name and its empty text. */
function periodTexts(range) {
    const from = formatDate(DateTime.fromISO(range.start));
    const to = formatDate(DateTime.fromISO(range.end));
    return { from, to };
}

/** `help` is shown by core when the list is empty; the text is a constant plus two formatted dates, escaped anyway. */
function emptyHelp(text) {
    return `<p class="o_view_nocontent_smiling_face">${escape(text)}</p>`;
}

export function kpiAction(key, range = {}) {
    const dated = ISO_DAY.test(range.start) && ISO_DAY.test(range.end);
    const { from, to } = dated ? periodTexts(range) : {};
    const open = [['move_type', '=', 'out_invoice'], ['state', '=', 'posted'], ['payment_state', 'in', ['not_paid', 'partial']]];
    const specs = {
        sales: dated && {
            name: _t('Sales: %(from)s to %(to)s', { from, to }),
            help: emptyHelp(_t('No confirmed sales between %(from)s and %(to)s.', { from, to })),
            res_model: 'sale.order',
            domain: [['state', '=', 'sale'], ['date_order', '>=', dayStart(range.start)], ['date_order', '<', dayStart(range.end, true)]],
        },
        invoiced: dated && {
            name: _t('Invoiced: %(from)s to %(to)s', { from, to }),
            help: emptyHelp(_t('No posted invoices between %(from)s and %(to)s.', { from, to })),
            res_model: 'account.move',
            domain: [['move_type', 'in', ['out_invoice', 'out_refund']], ['state', '=', 'posted'], ['invoice_date', '>=', range.start], ['invoice_date', '<=', range.end]],
            context: { default_move_type: 'out_invoice' },
        },
        collect: { name: _t('To collect'), help: emptyHelp(_t('No open invoice. Everything is paid.')), res_model: 'account.move', domain: open, context: { default_move_type: 'out_invoice' } },
        quotations: { name: _t('Open quotations'), help: emptyHelp(_t('No open quotation.')), res_model: 'sale.order', domain: [['state', 'in', ['draft', 'sent']]] },
        pipeline: { name: _t('Pipeline'), help: emptyHelp(_t('No open opportunity.')), res_model: 'crm.lead', domain: [['type', '=', 'opportunity'], ['probability', '<', 100]], context: { default_type: 'opportunity' } },
    };
    return specs[key] || null;
}

/** Activities of the current user (the card counts exactly these). `today` is an ISO day. */
export function myDayAction(key, today) {
    if (!ISO_DAY.test(today)) {
        return null;
    }
    const mine = [['user_id', '=', user.userId]];
    const week = DateTime.fromISO(today).plus({ days: 7 }).toISODate();
    const domains = {
        overdue: [...mine, ['date_deadline', '<', today]],
        today: [...mine, ['date_deadline', '=', today]],
        next7: [...mine, ['date_deadline', '>', today], ['date_deadline', '<=', week]],
    };
    return domains[key] ? { name: _t('My activities'), res_model: 'mail.activity', domain: domains[key] } : null;
}

/** Nothing to show for the selected period: every figure is zero and there is nothing overdue. */
export function isEmptyData(data) {
    if (!data) {
        return false;
    }
    const kpiValues = Object.values(data.kpis || {}).map((kpi) => Number(kpi?.value) || 0);
    const day = Object.values(data.my_day || {}).map((value) => Number(value) || 0);
    const bars = (data.chart?.bars || []).map((bar) => Number(bar?.value) || 0);
    return [...kpiValues, ...day, ...bars].every((value) => value === 0) && !(data.overdue || []).length;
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
 * "Make it yours" card (kakigori#356). One flag per user and database in this browser, like the recent apps (the drawer itself
 * never writes to the browser); a blocked storage shows the card again at the next load, it never throws.
 */
export function onboardingKey() {
    const db = String(session.db ?? '').replace(/[^\w.-]/g, '_').slice(0, 64);
    return `glass_onboarding_${db}_${Number.isInteger(user.userId) ? user.userId : 0}`;
}

export function isOnboardingDismissed() {
    try {
        return browser.localStorage.getItem(onboardingKey()) === '1';
    } catch {
        return false;
    }
}

export function rememberOnboardingDismissed() {
    try {
        browser.localStorage.setItem(onboardingKey(), '1');
    } catch {
        // storage full or blocked: the card is hidden for this page only
    }
}

/** Whether the company look already differs from the install defaults (any administrator, any browser): the card has done its job. */
export function lookCustomised(glass) {
    const options = pickOptions(glass);
    return [...Object.keys(ATTRS), 'accent_custom_light', 'accent_custom_dark', 'accent_custom_dash'].some(
        (key) => options[key] !== DEFAULTS[key]
    );
}

/**
 * The Kakigori dashboard: hero + quick create, "my day" counters, KPI cards, a weekly revenue chart and the
 * overdue invoices. All numbers come from `glass.dashboard.get_data`, computed under the user's rights; a card
 * whose app is not installed (or readable) is absent from the answer and not rendered.
 */
export class GlassDashboard extends Component {
    static template = 'kakigori_theme.Dashboard';
    static components = { GlassBarChart };
    static props = { '*': true };

    setup() {
        this.orm = useService('orm');
        this.action = useService('action');
        this.drawer = useService('glass_theme_drawer');
        this.titleRef = useRef('title');
        this.features = useState(featureState); // every save bumps it: the card follows the saved look at once
        this.onboarding = useState({ dismissed: isOnboardingDismissed() });
        // a save while this dashboard is open (the card's own button, then Save) ends the card, even if the look went back to the defaults
        this.revAtStart = featureState.rev;
        useEffect(
            () => {
                if (this.savedWhileOpen) {
                    this.onboarding.dismissed = true;
                    rememberOnboardingDismissed();
                }
            },
            () => [this.features.rev]
        );
        this.ranges = rangeOptions();
        this.state = useState({
            range: 'this_month',
            // the tab pressed while its answer is on the way (BL-073): shown pressed at once, falls back on failure
            pending: null,
            data: null,
            loading: true,
            failed: false,
            failedRange: null,
            live: '', // announced politely to assistive technology
        });
        this.seq = 0;
        this.answers = new Map(); // `${range}|${companyIds}` -> { at, data }
        this.inflight = new Map(); // same key -> promise of the running call
        this.alive = true;
        onWillDestroy(() => {
            this.alive = false;
        });
        // not awaited: the first paint is a skeleton (BL-073), not a blank page
        this.load();
    }

    /** One server run per (range, companies) within `DASHBOARD_TTL`; a failed call is never kept. */
    fetchData(range) {
        const key = `${range}|${(user.activeCompanies || []).map((company) => company.id).join(',')}`;
        const hit = this.answers.get(key);
        if (hit && Date.now() - hit.at < DASHBOARD_TTL) {
            return Promise.resolve(hit.data);
        }
        if (!this.inflight.has(key)) {
            const call = this.orm.call('glass.dashboard', 'get_data', [range]).then((data) => {
                this.answers.set(key, { at: Date.now(), data });
                return data;
            }).finally(() => this.inflight.delete(key));
            this.inflight.set(key, call);
        }
        return this.inflight.get(key);
    }

    async load(range = this.state.range) {
        const seq = ++this.seq;
        const first = !this.state.data;
        this.requested = range;
        this.state.loading = true;
        this.state.failed = false;
        this.state.pending = first ? null : range;
        try {
            const data = await this.fetchData(range);
            if (this.alive && seq === this.seq) {
                this.state.data = data;
                this.state.range = range;
                this.state.live = first ? '' : _t('Showing %s, %s', this.rangeLabel(range), this.rangeLine);
            }
        } catch {
            if (this.alive && seq === this.seq) {
                // forget the request so the same tab can be clicked again; the shown figures stay those of `state.range`
                this.requested = null;
                this.state.failed = true;
                this.state.failedRange = range;
                this.state.live = this.errorText;
            }
        } finally {
            if (this.alive && seq === this.seq) {
                this.state.loading = false;
                this.state.pending = null;
            }
        }
    }

    retry() {
        this.load(this.state.failedRange || this.state.range);
    }

    get savedWhileOpen() {
        return user.isSystem && this.features.rev !== this.revAtStart;
    }

    /** Administrators only (the group the drawer and `glass_save_options` check), never for a look somebody already changed. */
    get showOnboarding() {
        const glass = user.activeCompany?.glass;
        return user.isSystem && !!glass && !this.onboarding.dismissed && !this.savedWhileOpen && !lookCustomised(glass);
    }

    dismissOnboarding() {
        // focus first: the button disappears with the card and the keyboard user stays on the page
        this.titleRef.el?.focus();
        this.onboarding.dismissed = true;
        rememberOnboardingDismissed();
    }

    openOnboarding() {
        if (this.drawer.open()) {
            this.onboarding.dismissed = true;
            rememberOnboardingDismissed();
        }
    }

    // ------------------------------------------------------------------
    // View model
    // ------------------------------------------------------------------

    /** Whole currency units on tiles (BL-087); the chart readout keeps the cents (`formatExact`). */
    format = (value) => formatMonetary(value, { currencyId: this.state.data?.currency_id, digits: [0, 0] });

    formatExact = (value) => formatMonetary(value, { currencyId: this.state.data?.currency_id });

    rangeLabel(key) {
        return this.ranges.find((range) => range.id === key)?.label || '';
    }

    get isEmpty() {
        return isEmptyData(this.state.data);
    }

    get heroSub() {
        return this.isEmpty
            ? _t('Nothing to look at yet. Start with a quotation or an invoice.')
            : _t('Here is what needs your attention today.');
    }

    /** The calm row that replaces the zero counters (BL-073). */
    get myDayCalm() {
        const cards = this.myDay;
        return cards.length > 0 && cards.every((card) => card.value === 0);
    }

    get myDayShown() {
        return this.myDay.filter((card) => card.value > 0);
    }

    /** The first steps offered on an empty dashboard: a quotation and an invoice (those the user may create), else the first allowed. */
    get emptyActions() {
        const wanted = this.quick.filter((item) => ['quotation', 'invoice'].includes(item.key));
        return wanted.length ? wanted : this.quick.slice(0, 1);
    }

    /** The pressed tab: the requested one while its answer is on the way. */
    isPressed(key) {
        return (this.state.pending || this.state.range) === key;
    }

    get dateLine() {
        return DateTime.now().toLocaleString({ weekday: 'long', day: 'numeric', month: 'long' });
    }

    get greeting() {
        return greetingText(user.name, DateTime.now().hour);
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

    get periodKpis() {
        // the first card of the period is the primary figure (BL-087): one number is bigger than the rest
        return kpiCards(this.state.data?.kpis, this.format)
            .filter((card) => PERIOD_KPIS.includes(card.key))
            .map((card, index) => ({ ...card, primary: index === 0 }));
    }

    get nowKpis() {
        return kpiCards(this.state.data?.kpis, this.format).filter((card) => !PERIOD_KPIS.includes(card.key));
    }

    get errorText() {
        const asked = this.rangeLabel(this.state.failedRange || this.state.range);
        return this.state.data
            ? _t('%s could not be loaded. The figures shown are still those of %s.', asked, this.rangeLabel(this.state.range))
            : _t('The dashboard could not be loaded for %s.', asked);
    }

    get chart() {
        return this.state.data?.chart || null;
    }

    /** Eight weeks of zero: one line instead of eight "0" labels over a blank plot (W17). */
    get chartEmpty() {
        return Boolean(this.chart) && (this.chart.bars || []).every((bar) => !Number(bar.value));
    }

    get chartTotal() {
        return this.formatExact((this.chart?.bars || []).reduce((sum, bar) => sum + (bar.value || 0), 0));
    }

    get chartTitle() {
        return this.chart?.source === 'sales' ? _t('Sales') : _t('Invoiced revenue');
    }

    /** The chart does not follow the period switch: it always covers the last 8 weeks. */
    get chartWindow() {
        return this.chart?.source === 'sales'
            ? _t('Last 8 weeks, confirmed sales, without taxes')
            : _t('Last 8 weeks, invoiced, without taxes');
    }

    get overdue() {
        return (this.state.data?.overdue || []).map((row) => ({
            ...row,
            amountText: formatMonetary(row.amount, { currencyId: row.currency_id }),
            title: row.name,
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

    openKpi(key) {
        const spec = kpiAction(key, this.state.data?.range);
        if (spec && this.state.data?.kpis?.[key]) {
            this.action.doAction({ type: 'ir.actions.act_window', views: [[false, 'list'], [false, 'form']], target: 'current', ...spec });
        }
    }

    openMyDay(key) {
        if (key === 'unread') {
            this.action.doAction('mail.action_discuss');
            return;
        }
        const spec = myDayAction(key, DateTime.now().toISODate());
        if (spec && Number.isInteger(this.state.data?.my_day?.[key])) {
            this.action.doAction({ type: 'ir.actions.act_window', views: [[false, 'list'], [false, 'form']], target: 'current', ...spec });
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

// W15: the client action is registered in the main bundle (dashboard_action.js); this file is lazy
registry.category('lazy_components').add('kakigori_theme.Dashboard', GlassDashboard);
