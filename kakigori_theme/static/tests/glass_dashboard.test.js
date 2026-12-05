import { describe, expect, test } from '@odoo/hoot';
import { click, press, queryAll, queryAllTexts, queryFirst } from '@odoo/hoot-dom';
import { advanceTime, animationFrame, Deferred } from '@odoo/hoot-mock';

import { browser } from '@web/core/browser/browser';
import { currencies } from '@web/core/currency';
import { localization } from '@web/core/l10n/localization';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { session } from '@web/session';

import { makeMockEnv, mockService, mountWithCleanup, onRpc, patchTranslations, patchWithCleanup } from '@web/../tests/web_test_helpers';

import { defineMailModels } from '@mail/../tests/mail_test_helpers';

import '@kakigori_theme/webclient/dashboard/dashboard_action';
import {
    CHART_HEIGHT,
    chartLayout,
    compactValue,
} from '@kakigori_theme/webclient/dashboard/bar_chart';
import {
    DASHBOARD_TTL,
    GlassDashboard,
    QUICK_ACTIONS,
    RANGE_KEYS,
    deltaPill,
    isEmptyData,
    isOnboardingDismissed,
    kpiAction,
    kpiCards,
    lookCustomised,
    myDayAction,
    myDayCards,
    onboardingKey,
    overdueDomain,
} from '@kakigori_theme/webclient/dashboard/dashboard';
import { ATTRS, DEFAULTS } from '@kakigori_theme/webclient/drawer/options';
import { bumpFeatures } from '@kakigori_theme/webclient/features/features';
import { greetingName } from '@kakigori_theme/webclient/shell/utils';

describe.current.tags('desktop');
defineMailModels();

const { Settings } = luxon;
const EVIL = '<img src=x onerror="window.__glassPwn=1">';

function payload(extra = {}) {
    return {
        range: { key: 'this_month', start: '2026-11-01', end: '2026-11-14' },
        currency_id: 1,
        my_day: { overdue: 35, today: 3, next7: 12, unread: 8 },
        kpis: {
            sales: { value: 12708, delta: 18 },
            invoiced: { value: 8412, delta: -6 },
            collect: { value: 52074, overdue: 20324 },
            quotations: { value: 7210, sent: 5 },
        },
        chart: {
            source: 'invoiced',
            bars: [6200, 8900, 5400, 11200, 9600, 7100, 12400, 4300].map((value, i) => ({ week: 38 + i, value })),
        },
        overdue: [
            { id: 11, name: 'Deco Addict', ref: 'INV/2026/00004', amount: 31750, currency_id: 1, days_late: 32 },
            { id: 12, name: EVIL, ref: EVIL, amount: 750, currency_id: 1, days_late: 17 },
        ],
        quick: ['quotation', 'invoice', 'lead', 'contact'],
        ...extra,
    };
}

async function open(data = payload(), onCall = () => {}) {
    patchWithCleanup(user, { name: 'Mitchell Admin' });
    patchWithCleanup(currencies, { 1: { symbol: '$', position: 'before', digits: [69, 2] } });
    const calls = [];
    onRpc('glass.dashboard', 'get_data', ({ args }) => {
        calls.push(args);
        onCall(args);
        return typeof data === 'function' ? data(args) : data;
    });
    delete window.__glassPwn;
    await mountWithCleanup(GlassDashboard);
    await animationFrame();
    return calls;
}

// ----------------------------------------------------------------------
// Pure helpers
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('chartLayout: one slot per bar, heights relative to the tallest, last bar flagged', () => {
    const bars = chartLayout([{ week: 1, value: 10 }, { week: 2, value: 5 }, { week: 3, value: 0 }]);
    expect(bars.length).toBe(3);
    expect(bars[0].height).toBeGreaterThan(bars[1].height);
    expect(bars[1].height).toBeGreaterThan(0);
    expect(bars[2].height).toBe(0);
    expect(bars.map((bar) => bar.last)).toEqual([false, false, true]);
    expect(bars.every((bar) => bar.y + bar.height < CHART_HEIGHT)).toBe(true);
    expect(bars[0].label).toBe('W1');
});

test.tags('kakigori_theme');
test('chartLayout survives junk: negative, text, missing values and non arrays', () => {
    const bars = chartLayout([{ week: 1, value: -5 }, { week: 2, value: 'x' }, {}, null]);
    expect(bars.map((bar) => bar.height)).toEqual([0, 0, 0, 0]);
    expect(chartLayout(undefined)).toEqual([]);
    expect(chartLayout('nope')).toEqual([]);
    expect(chartLayout([{ value: 3 }])[0].label).toBe('W');
});

test.tags('kakigori_theme');
test('compactValue keeps numbers readable', () => {
    patchWithCleanup(Settings, { defaultLocale: 'en-US' });
    expect(compactValue(6200)).toBe('6.2K');
    expect(compactValue(950)).toBe('950');
    expect(compactValue(950.4)).toBe('950');
    expect(compactValue(1240000)).toBe('1.2M');
    expect(compactValue(-6200)).toBe('-6.2K');
    expect(compactValue('x')).toBe('0');
});

test.tags('kakigori_theme');
test('compactValue follows the language of the user, no hardcoded k suffix (kakigori#323)', () => {
    patchWithCleanup(Settings, { defaultLocale: 'de-DE' });
    // German has no thousands suffix: thousands are written out with the German separator
    expect(compactValue(6200)).toBe('6200');
    expect(compactValue(12400)).toBe('12.400');
    expect(compactValue(1240000)).toBe('1,2\u00a0Mio.');
    expect(compactValue(950)).toBe('950');
});

test.tags('kakigori_theme');
test('deltaPill, kpiCards and myDayCards only show what the server sent', () => {
    expect(deltaPill(18).tone).toBe('up');
    expect(deltaPill(-3).tone).toBe('down');
    expect(deltaPill(null).tone).toBe('muted');
    expect(kpiCards({}).length).toBe(0);
    expect(kpiCards({ sales: { value: 1, delta: 1 } }).map((card) => card.key)).toEqual(['sales']);
    expect(kpiCards(payload().kpis).map((card) => card.key)).toEqual(['sales', 'invoiced', 'collect', 'quotations']);
    expect(myDayCards({ today: 2 }).map((card) => card.key)).toEqual(['today']);
    expect(myDayCards({ today: '2', overdue: 1.5 }).length).toBe(0);
    expect(myDayCards(undefined).length).toBe(0);
});

test.tags('kakigori_theme');
test('range keys and quick actions are fixed constants', () => {
    expect(RANGE_KEYS).toEqual(['today', 'yesterday', 'last_7', 'this_month', 'last_month', 'this_year']);
    expect(Object.keys(QUICK_ACTIONS)).toEqual(['quotation', 'invoice', 'lead', 'contact']);
    expect(overdueDomain('2026-11-14')).toEqual([
        ['move_type', '=', 'out_invoice'],
        ['state', '=', 'posted'],
        ['payment_state', 'in', ['not_paid', 'partial']],
        ['invoice_date_due', '<', '2026-11-14'],
    ]);
});

// ----------------------------------------------------------------------
// Component
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('renders hero, my day, KPI cards, the 8-bar chart and the overdue list', async () => {
    await open();
    expect('.o_glass_dash_title').toHaveText(/Mitchell/);
    expect(queryAll('.o_glass_dash_myday .o_glass_dash_stat').length).toBe(4);
    expect(queryAllTexts('.o_glass_dash_kpi .o_glass_dash_kpi_label')).toEqual(['Sales', 'Invoiced', 'To collect', 'Open quotations']);
    expect('.o_glass_dash_kpi[data-key="sales"] .o_glass_dash_kpi_value').toHaveText(/12,708/);
    expect('.o_glass_dash_kpi[data-key="sales"] .o_glass_pill_up').toHaveCount(1);
    expect('.o_glass_dash_kpi[data-key="invoiced"] .o_glass_pill_down').toHaveCount(1);
    expect(queryAll('.o_glass_chart rect').length).toBe(8);
    expect(queryAll('.o_glass_chart_last').length).toBe(1);
    expect(queryAll('.o_glass_chart_last rect').length).toBe(1);
    expect(queryAll('.o_glass_dash_row').length).toBe(2);
    expect('.o_glass_dash_quick_btn').toHaveCount(4);
    expect('.o_glass_dash_converted').toHaveCount(0);
});

test.tags('kakigori_theme');
test('chart: the picture is hidden from assistive tech, a data table carries the 8 values (BL-054)', async () => {
    await open();
    expect('svg.o_glass_chart').toHaveAttribute('aria-hidden', 'true');
    expect('svg.o_glass_chart [tabindex]').toHaveCount(0); // nothing focusable inside an aria-hidden subtree
    expect('svg.o_glass_chart [role=img]').toHaveCount(0);
    expect('table.o_glass_chart_table').toHaveCount(1);
    expect('table.o_glass_chart_table caption').toHaveText(/by week, last 8 weeks/);
    expect('table.o_glass_chart_table tbody tr').toHaveCount(8);
    expect(queryAllTexts('table.o_glass_chart_table thead th')).toEqual(['Week', 'Amount']);
    expect(queryAllTexts('table.o_glass_chart_table tbody tr:first-child th, table.o_glass_chart_table tbody tr:first-child td')[0]).toBe('W38');
    // the table carries the full formatted value, not the compact "6.2k" of the picture
    expect(queryAllTexts('table.o_glass_chart_table tbody tr:first-child td')[0]).toMatch(/6,200|6200/);
});

test.tags('kakigori_theme');
test('chart table rows show the week start date when the server sends one and escape everything', async () => {
    const data = payload();
    data.chart.bars = data.chart.bars.map((bar, i) => ({ ...bar, start: i === 0 ? '2026-09-14' : EVIL }));
    await open(data);
    expect(queryAllTexts('table.o_glass_chart_table tbody tr th')[0]).toBe('W38 (09/14/2026)'); // the user's date format, not ISO
    expect(queryAllTexts('table.o_glass_chart_table tbody tr th')[1]).toBe('W39'); // not a date: ignored, never rendered
    expect(queryAll('table.o_glass_chart_table img')).toHaveLength(0);
    expect(window.__glassPwn).toBe(undefined);
});

test.tags('kakigori_theme');
test('chart table dates and the "My day" group follow the language of the user (kakigori#323)', async () => {
    await makeMockEnv(); // the mock environment resets the localization: patch after it
    patchWithCleanup(localization, { dateFormat: 'dd.MM.yyyy' });
    patchWithCleanup(Settings, { defaultLocale: 'de-DE' });
    const data = payload();
    data.chart.bars = data.chart.bars.map((bar, i) => ({ ...bar, start: i === 0 ? '2026-09-14' : null }));
    await open(data);
    expect(queryAllTexts('table.o_glass_chart_table tbody tr th')[0]).toBe('W38 (14.09.2026)');
    expect(queryAllTexts('.o_glass_chart_value').slice(0, 4)).toEqual(['6200', '8900', '5400', '11.200']);
    // aria-label is only valid on an element with a role
    expect('.o_glass_dash_myday').toHaveAttribute('role', 'group');
    expect('.o_glass_dash_myday').toHaveAttribute('aria-label', 'My day');
});

test.tags('kakigori_theme');
test('the dashboard root is the main landmark (BL-060)', async () => {
    await open();
    expect('main.o_glass_dashboard').toHaveCount(1);
});

test.tags('kakigori_theme');
test('cards of apps the user cannot use are not rendered', async () => {
    await open(payload({ kpis: {}, my_day: { today: 1 }, chart: null, overdue: [], quick: ['contact'] }));
    expect('.o_glass_dash_kpi').toHaveCount(0);
    expect('.o_glass_dash_myday .o_glass_dash_stat').toHaveCount(1);
    expect('.o_glass_chart').toHaveCount(0);
    expect('.o_glass_dash_row').toHaveCount(0);
    expect('.o_glass_dash_quick_btn').toHaveCount(1);
    expect('.o_glass_dash_title').toHaveCount(1);
});

test.tags('kakigori_theme');
test('names from the server are text, never markup', async () => {
    await open();
    expect(queryAll('.o_glass_dashboard img').length).toBe(0);
    expect(window.__glassPwn).toBe(undefined);
    expect(queryAllTexts('.o_glass_dash_row_name')).toInclude(EVIL);
    expect(queryFirst('.o_glass_dashboard').innerHTML).not.toInclude('<img');
});

test.tags('kakigori_theme');
test('changing the range asks the server again, an unknown range is never sent', async () => {
    const calls = await open();
    expect(calls).toEqual([['this_month']]);
    await click('.o_glass_dash_range[data-range="last_7"]');
    await animationFrame();
    expect(calls).toEqual([['this_month'], ['last_7']]);
    expect('.o_glass_dash_range[data-range="last_7"]').toHaveAttribute('aria-pressed', 'true');
    expect('.o_glass_dash_range[data-range="this_month"]').toHaveAttribute('aria-pressed', 'false');
});

test.tags('kakigori_theme');
test('clicking back to the range that is shown while another request is pending shows it again, from the memo', async () => {
    const calls = await open();
    await click('.o_glass_dash_range[data-range="last_7"]');
    await click('.o_glass_dash_range[data-range="this_month"]');
    await animationFrame();
    expect(calls.map((args) => args[0])).toEqual(['this_month', 'last_7']);
    expect('.o_glass_dash_range[data-range="this_month"]').toHaveAttribute('aria-pressed', 'true');
});

test.tags('kakigori_theme');
test('a range asked again within 30 s makes no call, after that it does', async () => {
    const calls = await open();
    await click('.o_glass_dash_range[data-range="last_7"]');
    await animationFrame();
    await click('.o_glass_dash_range[data-range="this_month"]');
    await animationFrame();
    await click('.o_glass_dash_range[data-range="last_7"]');
    await animationFrame();
    expect(calls.map((args) => args[0])).toEqual(['this_month', 'last_7']);
    expect('.o_glass_dash_range[data-range="last_7"]').toHaveAttribute('aria-pressed', 'true');
    await advanceTime(DASHBOARD_TTL + 1000);
    await click('.o_glass_dash_range[data-range="this_month"]');
    await animationFrame();
    expect(calls.map((args) => args[0])).toEqual(['this_month', 'last_7', 'this_month']);
});

test.tags('kakigori_theme');
test('a failed range can be clicked again and a Retry button repeats the call', async () => {
    let fail = false;
    const calls = await open(payload(), () => {
        if (fail) {
            fail = false;
            throw new Error('offline');
        }
    });
    fail = true;
    await click('.o_glass_dash_range[data-range="last_7"]');
    await animationFrame();
    expect('.o_glass_dash_error').toHaveCount(1);
    expect('.o_glass_dash_retry').toHaveCount(1);
    expect('.o_glass_dashboard').toHaveClass('o_glass_dash_stale');
    // the stale figures keep the tab they belong to
    expect('.o_glass_dash_range[data-range="this_month"]').toHaveAttribute('aria-pressed', 'true');
    // the same range again is a new request, not ignored
    await click('.o_glass_dash_range[data-range="last_7"]');
    await animationFrame();
    expect(calls.map((args) => args[0])).toEqual(['this_month', 'last_7', 'last_7']);
    expect('.o_glass_dash_error').toHaveCount(0);
    expect('.o_glass_dash_range[data-range="last_7"]').toHaveAttribute('aria-pressed', 'true');
    // Retry
    fail = true;
    await click('.o_glass_dash_range[data-range="last_month"]');
    await animationFrame();
    await click('.o_glass_dash_retry');
    await animationFrame();
    expect(calls.map((args) => args[0])).toEqual(['this_month', 'last_7', 'last_7', 'last_month', 'last_month']);
    expect('.o_glass_dash_error').toHaveCount(0);
    expect('.o_glass_dash_range[data-range="last_month"]').toHaveAttribute('aria-pressed', 'true');
});

test.tags('kakigori_theme');
test('a failed first load renders a Retry button that loads the dashboard', async () => {
    let fail = true;
    const calls = await open(payload(), () => {
        if (fail) {
            fail = false;
            throw new Error('offline');
        }
    });
    expect('.o_glass_dash_kpi').toHaveCount(0);
    expect('.o_glass_dash_error .o_glass_dash_retry').toHaveCount(1);
    await click('.o_glass_dash_retry');
    await animationFrame();
    expect(calls).toHaveLength(2);
    expect('.o_glass_dash_error').toHaveCount(0);
    expect('.o_glass_dash_kpi').toHaveCount(4);
});

test.tags('kakigori_theme');
test('tiles are grouped into "Selected period" and "Right now"', async () => {
    await open(payload({ kpis: { ...payload().kpis, pipeline: { value: 216000, count: 4 } } }));
    expect(queryAllTexts('.o_glass_dash_group_title')).toEqual(['Selected period', 'Right now']);
    expect(queryAllTexts('.o_glass_dash_period .o_glass_dash_kpi_label')).toEqual(['Sales', 'Invoiced']);
    expect(queryAllTexts('.o_glass_dash_now .o_glass_dash_kpi_label')).toEqual(['To collect', 'Open quotations', 'Pipeline']);
    expect('.o_glass_dash_group:eq(1) .o_glass_dash_myday .o_glass_dash_stat').toHaveCount(4);
});

test.tags('kakigori_theme');
test('a converted multi-currency total is flagged', async () => {
    await open(payload({ mixed_currency: true }));
    expect('.o_glass_dash_converted').toHaveCount(1);
});

test.tags('kakigori_theme');
test('the chart states its window and the fallback source', async () => {
    await open();
    expect('.o_glass_dash_chartpanel .o_glass_dash_panel_sub:first').toHaveText('Last 8 weeks, invoiced, without taxes');
    expect('.o_glass_dash_chart_note').toHaveCount(0);
});

test.tags('kakigori_theme');
test('without invoices the chart says it shows confirmed sales', async () => {
    const base = payload();
    await open(payload({ chart: { ...base.chart, source: 'sales' } }));
    expect('.o_glass_dash_panel_title:first').toHaveText('Sales');
    expect('.o_glass_dash_chartpanel .o_glass_dash_panel_sub:first').toHaveText('Last 8 weeks, confirmed sales, without taxes');
    expect('.o_glass_dash_chart_note').toHaveText('No invoices yet, showing confirmed sales');
});

test.tags('kakigori_theme');
test('quick create opens a fixed form action and only for keys the server allowed', async () => {
    const actions = [];
    mockService('action', { doAction: (action) => actions.push(action) });
    await open(payload({ quick: ['invoice', 'evil'] }));
    expect('.o_glass_dash_quick_btn').toHaveCount(1);
    await click('.o_glass_dash_quick_btn[data-quick="invoice"]');
    expect(actions.length).toBe(1);
    expect(actions[0]).toMatchObject({
        type: 'ir.actions.act_window',
        res_model: 'account.move',
        views: [[false, 'form']],
        context: { default_move_type: 'out_invoice' },
    });
});

test.tags('kakigori_theme');
test('an overdue row opens that invoice, View all opens the fixed overdue list', async () => {
    const actions = [];
    mockService('action', { doAction: (action) => actions.push(action) });
    await open();
    await click('.o_glass_dash_row');
    expect(actions[0]).toMatchObject({ res_model: 'account.move', res_id: 11, views: [[false, 'form']] });
    await click('.o_glass_dash_viewall');
    expect(actions[1].res_model).toBe('account.move');
    expect(actions[1].domain[0]).toEqual(['move_type', '=', 'out_invoice']);
});

test.tags('kakigori_theme');
test('a failing request shows a message and no numbers', async () => {
    patchWithCleanup(user, { name: 'Mitchell Admin' });
    onRpc('glass.dashboard', 'get_data', () => {
        throw new Error('boom');
    });
    await mountWithCleanup(GlassDashboard);
    await animationFrame();
    expect('.o_glass_dash_error').toHaveCount(1);
    expect('.o_glass_dash_kpi').toHaveCount(0);
});

// ----------------------------------------------------------------------
// W14 states and hierarchy (BL-073, BL-087, BL-088, BL-098)
// ----------------------------------------------------------------------

const EMPTY = () => payload({
    my_day: { overdue: 0, today: 0, next7: 0, unread: 0 },
    kpis: { sales: { value: 0, delta: null }, invoiced: { value: 0, delta: null }, collect: { value: 0, overdue: 0 }, quotations: { value: 0, sent: 0 } },
    chart: { source: 'invoiced', bars: [1, 2, 3, 4, 5, 6, 7, 8].map((week) => ({ week, value: 0 })) },
    overdue: [],
});

test.tags('kakigori_theme');
test('an empty dashboard is one calm block with one action, not a wall of zeros (BL-073)', async () => {
    await open(EMPTY());
    expect(isEmptyData(EMPTY())).toBe(true);
    expect('.o_glass_dash_empty').toHaveCount(1);
    expect('.o_glass_dash_empty_title').toHaveText('No activity yet'); // W17: "Nothing due" congratulated a new admin
    expect('.o_glass_dash_kpi').toHaveCount(0);
    expect('.o_glass_dash_stat').toHaveCount(0);
    expect('.o_glass_chart').toHaveCount(0);
    expect('.o_glass_dash_sub').toHaveText('Nothing to look at yet. Start with a quotation or an invoice.');
    expect(queryAllTexts('.o_glass_dash_empty_btn')).toEqual(['New Quotation', 'New Invoice']);
    expect('.o_glass_dash_range').toHaveCount(6); // the period can still be changed
});

test.tags('kakigori_theme');
test('zero activity counters collapse into one calm line while the figures stay (BL-073)', async () => {
    await open(payload({ my_day: { overdue: 0, today: 0, next7: 0, unread: 0 } }));
    expect(isEmptyData(payload({ my_day: { overdue: 0 } }))).toBe(false);
    expect('.o_glass_dash_calm').toHaveText(/Nothing due: you are all caught up/);
    expect('.o_glass_dash_stat').toHaveCount(0);
    expect('.o_glass_dash_kpi').toHaveCount(4);
});

test.tags('kakigori_theme');
test('the first load shows a skeleton, not a blank page, and the page replaces it (BL-073)', async () => {
    const gate = new Deferred();
    patchWithCleanup(user, { name: 'Mitchell Admin' });
    patchWithCleanup(currencies, { 1: { symbol: '$', position: 'before', digits: [69, 2] } });
    onRpc('glass.dashboard', 'get_data', async () => {
        await gate;
        return payload();
    });
    await mountWithCleanup(GlassDashboard);
    await animationFrame();
    expect('.o_glass_dash_skeleton').toHaveCount(1);
    expect('.o_glass_dash_skeleton').toHaveAttribute('aria-hidden', 'true');
    expect('main.o_glass_dashboard').toHaveAttribute('aria-busy', 'true');
    expect('.o_glass_dash_title').toHaveCount(1);
    gate.resolve();
    await animationFrame();
    expect('.o_glass_dash_skeleton').toHaveCount(0);
    expect('.o_glass_dash_kpi').toHaveCount(4);
});

test.tags('kakigori_theme');
test('a pressed tab moves at once, the result is announced, a failure names the range and offers Retry (BL-073)', async () => {
    const gates = {};
    const failing = new Set();
    await open((args) => {
        if (failing.has(args[0])) {
            throw new Error('offline');
        }
        return gates[args[0]] ? gates[args[0]].then(() => payload()) : payload();
    });
    expect('.o_glass_dash_live').toHaveAttribute('aria-live', 'polite');
    gates.last_month = new Deferred();
    await click('.o_glass_dash_range[data-range="last_month"]');
    await animationFrame();
    // optimistic: pressed before the answer, the shown figures are still this month's
    expect('.o_glass_dash_range[data-range="last_month"]').toHaveAttribute('aria-pressed', 'true');
    expect('.o_glass_dash_range[data-range="this_month"]').toHaveAttribute('aria-pressed', 'false');
    gates.last_month.resolve();
    await animationFrame();
    expect('.o_glass_dash_live').toHaveText(/^Showing Last month/);
    // failure
    failing.add('this_year');
    await click('.o_glass_dash_range[data-range="this_year"]');
    await animationFrame();
    expect('.o_glass_dash_error').toHaveText(/This year could not be loaded\. The figures shown are still those of Last month\./);
    // the pressed tab falls back to the figures that are shown
    expect('.o_glass_dash_range[data-range="last_month"]').toHaveAttribute('aria-pressed', 'true');
    expect('.o_glass_dash_range[data-range="this_year"]').toHaveAttribute('aria-pressed', 'false');
    expect('.o_glass_dash_live').toHaveText(/This year could not be loaded/);
    expect('.o_glass_dash_error .o_glass_dash_retry').toHaveCount(1);
});

test.tags('kakigori_theme');
test('tiles are buttons that open the filtered list; unread opens the inbox (BL-087)', async () => {
    const actions = [];
    mockService('action', { doAction: (action) => actions.push(action) });
    patchWithCleanup(user, { userId: 2 });
    await open();
    expect(queryAll('.o_glass_dash_kpi').every((el) => el.tagName === 'BUTTON')).toBe(true);
    expect(queryAll('.o_glass_dash_stat').every((el) => el.tagName === 'BUTTON')).toBe(true);
    await click('.o_glass_dash_kpi[data-key="collect"]');
    expect(actions[0]).toMatchObject({ res_model: 'account.move', views: [[false, 'list'], [false, 'form']] });
    expect(actions[0].domain).toInclude(['payment_state', 'in', ['not_paid', 'partial']]);
    await click('.o_glass_dash_kpi[data-key="invoiced"]');
    expect(actions[1].domain).toInclude(['invoice_date', '>=', '2026-11-01']);
    expect(actions[1].domain).toInclude(['invoice_date', '<=', '2026-11-14']);
    await click('.o_glass_dash_stat[data-key="overdue"]');
    expect(actions[2]).toMatchObject({ res_model: 'mail.activity' });
    expect(actions[2].domain).toInclude(['user_id', '=', 2]);
    await click('.o_glass_dash_stat[data-key="unread"]');
    expect(actions[3]).toBe('mail.action_discuss');
});

test.tags('kakigori_theme');
test('tile actions are constants; a forged range or key opens nothing (BL-087)', () => {
    patchTranslations();
    expect(kpiAction('evil', { start: '2026-11-01', end: '2026-11-14' })).toBe(null);
    expect(kpiAction('sales', { start: 'x" OR 1=1', end: '2026-11-14' })).toBe(null);
    expect(kpiAction('invoiced', {})).toBe(null);
    expect(kpiAction('collect').res_model).toBe('account.move');
    expect(myDayAction('overdue', 'not a day')).toBe(null);
    expect(myDayAction('evil', '2026-11-14')).toBe(null);
    expect(myDayAction('next7', '2026-11-14').domain).toInclude(['date_deadline', '<=', '2026-11-21']);
});

test.tags('kakigori_theme');
test('whole units on the tiles, cents in the chart readout, one primary figure, proportional digits (BL-087, BL-088)', async () => {
    const data = payload({ kpis: { ...payload().kpis, sales: { value: 12708.56, delta: 3 } } });
    await open(data);
    expect('.o_glass_dash_kpi[data-key="sales"] .o_glass_dash_kpi_value').toHaveText('$ 12,709');
    expect(queryAll('.o_glass_dash_kpi_primary').length).toBe(1);
    expect('.o_glass_dash_kpi_primary').toHaveAttribute('data-key', 'sales');
    expect('.o_glass_dash_panel_total').toHaveText(/\.\d\d/); // the chart total keeps the cents
});

test.tags('kakigori_theme');
test('overdue label says what is overdue and a zero collect pill says nothing is (BL-087)', async () => {
    await open(payload({ kpis: { ...payload().kpis, collect: { value: 100, overdue: 0 } } }));
    expect(queryAllTexts('.o_glass_dash_stat .o_glass_dash_stat_label')).toEqual([
        'Activities overdue', 'Activities due today', 'Activities in the next 7 days', 'Unread messages',
    ]);
    expect('.o_glass_dash_kpi[data-key="collect"] .o_glass_dash_pill').toHaveText('Nothing overdue');
    expect('.o_glass_dash_kpi[data-key="collect"] .o_glass_pill_up').toHaveCount(1);
});

test.tags('kakigori_theme');
test('a role name is not a greeting name; long customer names carry a title (BL-098)', async () => {
    expect(greetingName('Mitchell Admin')).toBe('Mitchell');
    expect(greetingName('Administrator')).toBe('');
    expect(greetingName('  OdooBot ')).toBe('');
    expect(greetingName('')).toBe('');
    patchWithCleanup(currencies, { 1: { symbol: '$', position: 'before', digits: [69, 2] } });
    patchWithCleanup(user, { name: 'Administrator' });
    onRpc('glass.dashboard', 'get_data', () => payload());
    await mountWithCleanup(GlassDashboard);
    await animationFrame();
    expect('.o_glass_dash_title').toHaveText(/^Good (morning|afternoon|evening)$/);
    expect('.o_glass_dash_row_name:first').toHaveAttribute('title', 'Deco Addict');
});

test.tags('kakigori_theme');
test('chart: date labels from the week start, bars capped at 24px, the partial week is marked (BL-088)', async () => {
    const data = payload();
    data.chart.bars = data.chart.bars.map((bar, i) => ({ ...bar, start: `2026-0${i + 1}-02` }));
    await open(data);
    const labels = queryAllTexts('.o_glass_chart_label');
    expect(labels.length).toBeGreaterThan(3);
    expect(labels.at(-1)).toMatch(/Aug 2/); // the last label is always shown
    expect(labels.every((label) => !/^W\d+$/.test(label))).toBe(true);
    expect(queryAll('.o_glass_chart_rect').every((rect) => Number(rect.getAttribute('width')) <= 24)).toBe(true);
    expect('.o_glass_chart_last .o_glass_chart_rect').toHaveCount(1); // drawn unfilled with a dashed edge (CSS)
    expect(queryAll('.o_glass_chart image, .o_glass_chart pattern').length).toBe(0);
});

test.tags('kakigori_theme');
test('a tile list is named after its period and explains itself when empty; a restored breadcrumb has a name (W17)', () => {
    patchTranslations();
    const sales = kpiAction('sales', { start: '2026-11-01', end: '2026-11-14' });
    expect(String(sales.name)).toMatch(/^Sales: .+ to .+$/);
    expect(String(sales.name)).not.toInclude('undefined');
    expect(sales.help).toInclude('o_view_nocontent_smiling_face');
    expect(sales.help).toMatch(/No confirmed sales between/);
    expect(String(kpiAction('invoiced', { start: '2026-11-01', end: '2026-11-14' }).name)).toMatch(/^Invoiced: /);
    for (const key of ['collect', 'quotations', 'pipeline']) {
        expect(kpiAction(key).help).toInclude('<p class="o_view_nocontent_smiling_face">');
    }
    // core takes the breadcrumb of a restored stack from the registered class: "Unnamed" without it
    const action = registry.category('actions').get('glass_dashboard');
    expect(String(action.displayName)).toBe('Kakigori overview');
});

test.tags('kakigori_theme');
test('eight weeks of zero are one line, not eight labels over a blank plot (W17)', async () => {
    await open(payload({ chart: { source: 'invoiced', bars: [1, 2, 3, 4, 5, 6, 7, 8].map((week) => ({ week, value: 0 })) } }));
    expect('.o_glass_chart_wrap').toHaveCount(0);
    expect('.o_glass_dash_chart_empty').toHaveCount(1);
    expect('.o_glass_dash_chartpanel').toHaveCount(1);
});

// ----------------------------------------------------------------------
// First-run card (kakigori#356)
// ----------------------------------------------------------------------

const CARD = '.o_glass_dash_onboard';

/** An administrator whose company stores the install defaults, unless `glass` says otherwise. */
function asAdmin(glass = {}, { isSystem = true } = {}) {
    const company = { id: 7, name: 'Acme', glass: { ...DEFAULTS, ...glass } };
    patchWithCleanup(user, {
        isSystem,
        get activeCompany() {
            return company;
        },
    });
    return company;
}

test.tags('kakigori_theme');
test('lookCustomised: only the look differs from the defaults, nothing else does', () => {
    expect(lookCustomised(undefined)).toBe(false);
    expect(lookCustomised({ ...DEFAULTS })).toBe(false);
    for (const key of Object.keys(ATTRS)) {
        const other = typeof DEFAULTS[key] === 'number' ? DEFAULTS[key] + 1 : 'other';
        expect(lookCustomised({ ...DEFAULTS, [key]: other })).toBe(true);
    }
    for (const key of ['accent_custom_light', 'accent_custom_dark', 'accent_custom_dash']) {
        expect(lookCustomised({ ...DEFAULTS, [key]: '#123456' })).toBe(true);
    }
    // features, branding, login and app settings are not "the look"
    expect(lookCustomised({ ...DEFAULTS, brand_name: 'Acme', bookmarks: false, debrand: true })).toBe(false);
});

test.tags('kakigori_theme');
test('the card shows to an administrator of a default look, named by a heading, with two buttons', async () => {
    asAdmin();
    await open();
    expect(CARD).toHaveCount(1);
    expect(`${CARD} h2`).toHaveText('Make it yours');
    const heading = queryFirst(`${CARD} h2`);
    expect(queryFirst(CARD).getAttribute('aria-labelledby')).toBe(heading.id);
    const buttons = queryAll(`${CARD} button`);
    expect(buttons.map((button) => button.type)).toEqual(['button', 'button']);
    expect(queryAllTexts(`${CARD} button`)).toEqual(['Open theme settings', 'Dismiss']);
});

test.tags('kakigori_theme');
test('the card is in the first frame and stays the same node when the figures arrive (no layout shift)', async () => {
    asAdmin();
    const gate = new Deferred();
    await open(() => gate);
    expect('.o_glass_dash_skeleton').toHaveCount(1); // the figures are still on their way
    const card = queryFirst(CARD);
    expect(card).not.toBe(null);
    gate.resolve(payload());
    await animationFrame();
    expect('.o_glass_dash_skeleton').toHaveCount(0);
    expect(queryFirst(CARD)).toBe(card);
    // it sits between the hero and the figures
    const children = [...card.parentElement.children];
    expect(children.indexOf(card)).toBe(children.indexOf(queryFirst('.o_glass_dash_hero')) + 1);
});

test.tags('kakigori_theme');
test('the card never shows to anyone who cannot save the theme, flag or no flag', async () => {
    asAdmin({}, { isSystem: false });
    expect(isOnboardingDismissed()).toBe(false);
    await open();
    expect('.o_glass_dashboard').toHaveCount(1);
    expect(CARD).toHaveCount(0);
    bumpFeatures();
    await animationFrame();
    expect(isOnboardingDismissed()).toBe(false); // nothing is written on behalf of someone who cannot save
});

test.tags('kakigori_theme');
test('no card for an administrator whose active company has no theme payload (the drawer cannot open there)', async () => {
    for (const glass of [undefined, null]) {
        const company = { id: 7, name: 'Acme' };
        if (glass !== undefined) {
            company.glass = glass;
        }
        patchWithCleanup(user, {
            isSystem: true,
            get activeCompany() {
                return company;
            },
        });
        await open();
    }
    expect(queryAll('.o_glass_dash_hero')).toHaveLength(2); // both dashboards render
    expect(CARD).toHaveCount(0);
});

test.tags('kakigori_theme');
test('the card is not shown for a look that was already changed, and goes when a save changes it', async () => {
    asAdmin({ menu: 'top' });
    await open();
    expect(CARD).toHaveCount(0);
    const company = asAdmin();
    await open();
    expect(CARD).toHaveCount(1);
    company.glass = { ...DEFAULTS, variant: 'aurora' }; // an administrator saved a look (Save bumps the same signal)
    bumpFeatures();
    await animationFrame();
    expect(CARD).toHaveCount(0);
});

test.tags('kakigori_theme');
test('a save while the dashboard is open ends the card for good, even if the look is back at the defaults', async () => {
    asAdmin();
    await open();
    expect(CARD).toHaveCount(1);
    bumpFeatures(); // Save, with the options unchanged from the defaults
    await animationFrame();
    expect(CARD).toHaveCount(0);
    expect(isOnboardingDismissed()).toBe(true);
});

test.tags('kakigori_theme');
test('Dismiss hides the card for good, keeps the focus on the page and survives a new dashboard', async () => {
    asAdmin();
    await open();
    await click(`${CARD} .o_glass_dash_onboard_dismiss`);
    await animationFrame();
    expect(CARD).toHaveCount(0);
    expect(document.activeElement).toBe(queryFirst('.o_glass_dash_title'));
    expect(browser.localStorage.getItem(onboardingKey())).toBe('1');
    expect(isOnboardingDismissed()).toBe(true);
    await open(); // the next visit
    expect(queryAll('.o_glass_dashboard')).toHaveLength(2);
    expect(CARD).toHaveCount(0);
});

test.tags('kakigori_theme');
test('both buttons work from the keyboard', async () => {
    const opened = [];
    mockService('glass_theme_drawer', { open: () => (opened.push(1), true) });
    asAdmin();
    await open();
    queryFirst(`${CARD} .o_glass_dash_onboard_open`).focus();
    await press('Enter');
    await animationFrame();
    expect(opened).toHaveLength(1);
    expect(CARD).toHaveCount(0);
});

test.tags('kakigori_theme');
test('"Open theme settings" opens the existing drawer service and ends the card', async () => {
    const calls = [];
    mockService('glass_theme_drawer', { open: (options) => (calls.push(options), true) });
    asAdmin();
    await open();
    await click(`${CARD} .o_glass_dash_onboard_open`);
    await animationFrame();
    expect(calls).toHaveLength(1);
    expect(CARD).toHaveCount(0);
    expect(isOnboardingDismissed()).toBe(true);
});

test.tags('kakigori_theme');
test('a drawer that does not open (not allowed) leaves the card and the flag alone', async () => {
    mockService('glass_theme_drawer', { open: () => false });
    asAdmin();
    await open();
    await click(`${CARD} .o_glass_dash_onboard_open`);
    await animationFrame();
    expect(CARD).toHaveCount(1);
    expect(isOnboardingDismissed()).toBe(false);
});

test.tags('kakigori_theme');
test('blocked storage: the dashboard renders, the card shows, Dismiss still works and nothing throws', async () => {
    // only the theme key is blocked: core and mail read their own keys at start-up
    const real = browser.localStorage;
    const mine = (key) => String(key).startsWith('glass_onboarding');
    patchWithCleanup(browser, {
        localStorage: {
            getItem(key) {
                if (mine(key)) {
                    throw new Error('storage blocked (getItem)');
                }
                return real.getItem(key);
            },
            setItem(key, value) {
                if (mine(key)) {
                    throw new Error('storage blocked (setItem)');
                }
                return real.setItem(key, value);
            },
            removeItem: (key) => real.removeItem(key),
            clear: () => real.clear(),
        },
    });
    asAdmin();
    await open();
    expect('.o_glass_dash_title').toHaveCount(1);
    expect(CARD).toHaveCount(1);
    await click(`${CARD} .o_glass_dash_onboard_dismiss`);
    await animationFrame();
    expect(CARD).toHaveCount(0); // hidden for this page, shown again at the next load
    expect(isOnboardingDismissed()).toBe(false);
});

test.tags('kakigori_theme');
test('the storage key is per database and user, and nothing but plain characters reaches it', () => {
    patchWithCleanup(session, { db: 'one' });
    patchWithCleanup(user, { userId: 7 });
    expect(onboardingKey()).toBe('glass_onboarding_one_7');
    patchWithCleanup(session, { db: 'two' });
    expect(onboardingKey()).toBe('glass_onboarding_two_7');
    patchWithCleanup(session, { db: `a<b>"c/d${'x'.repeat(100)}` });
    patchWithCleanup(user, { userId: '<img>' });
    const key = onboardingKey();
    expect(key).toMatch(/^glass_onboarding_[\w.-]{1,64}_0$/);
    expect(key).not.toInclude('<');
    patchWithCleanup(session, { db: undefined });
    expect(onboardingKey()).toBe('glass_onboarding__0');
});

test.tags('kakigori_theme');
test('only the exact stored flag counts: other values and other users do not hide the card', async () => {
    patchWithCleanup(user, { userId: 7 });
    asAdmin();
    browser.localStorage.setItem(onboardingKey(), 'true');
    await open();
    expect(CARD).toHaveCount(1);
    browser.localStorage.setItem(onboardingKey(), '1');
    patchWithCleanup(user, { userId: 8 });
    await open();
    expect(CARD).toHaveCount(2); // the second dashboard belongs to another user: the flag of user 7 does not apply
});
