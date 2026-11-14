import { describe, expect, test } from '@odoo/hoot';
import { click, queryAll, queryAllTexts, queryFirst } from '@odoo/hoot-dom';
import { animationFrame } from '@odoo/hoot-mock';

import { currencies } from '@web/core/currency';
import { user } from '@web/core/user';

import { mockService, mountWithCleanup, onRpc, patchWithCleanup } from '@web/../tests/web_test_helpers';

import { defineMailModels } from '@mail/../tests/mail_test_helpers';

import {
    CHART_HEIGHT,
    chartLayout,
    compactValue,
} from '@muk_web_glass_theme/webclient/dashboard/bar_chart';
import {
    GlassDashboard,
    QUICK_ACTIONS,
    RANGE_KEYS,
    deltaPill,
    kpiCards,
    myDayCards,
    overdueDomain,
} from '@muk_web_glass_theme/webclient/dashboard/dashboard';

describe.current.tags('desktop');
defineMailModels();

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

test.tags('muk_web_glass_theme');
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

test.tags('muk_web_glass_theme');
test('chartLayout survives junk: negative, text, missing values and non arrays', () => {
    const bars = chartLayout([{ week: 1, value: -5 }, { week: 2, value: 'x' }, {}, null]);
    expect(bars.map((bar) => bar.height)).toEqual([0, 0, 0, 0]);
    expect(chartLayout(undefined)).toEqual([]);
    expect(chartLayout('nope')).toEqual([]);
    expect(chartLayout([{ value: 3 }])[0].label).toBe('W');
});

test.tags('muk_web_glass_theme');
test('compactValue keeps numbers readable', () => {
    expect(compactValue(6200)).toBe('6.2k');
    expect(compactValue(950)).toBe('950');
    expect(compactValue('x')).toBe('0');
});

test.tags('muk_web_glass_theme');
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

test.tags('muk_web_glass_theme');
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

test.tags('muk_web_glass_theme');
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
});

test.tags('muk_web_glass_theme');
test('cards of apps the user cannot use are not rendered', async () => {
    await open(payload({ kpis: {}, my_day: { today: 1 }, chart: null, overdue: [], quick: ['contact'] }));
    expect('.o_glass_dash_kpi').toHaveCount(0);
    expect('.o_glass_dash_myday .o_glass_dash_stat').toHaveCount(1);
    expect('.o_glass_chart').toHaveCount(0);
    expect('.o_glass_dash_row').toHaveCount(0);
    expect('.o_glass_dash_quick_btn').toHaveCount(1);
    expect('.o_glass_dash_title').toHaveCount(1);
});

test.tags('muk_web_glass_theme');
test('names from the server are text, never markup', async () => {
    await open();
    expect(queryAll('.o_glass_dashboard img').length).toBe(0);
    expect(window.__glassPwn).toBe(undefined);
    expect(queryAllTexts('.o_glass_dash_row_name')).toInclude(EVIL);
    expect(queryFirst('.o_glass_dashboard').innerHTML).not.toInclude('<img');
});

test.tags('muk_web_glass_theme');
test('changing the range asks the server again, an unknown range is never sent', async () => {
    const calls = await open();
    expect(calls).toEqual([['this_month']]);
    await click('.o_glass_dash_range[data-range="last_7"]');
    await animationFrame();
    expect(calls).toEqual([['this_month'], ['last_7']]);
    expect('.o_glass_dash_range[data-range="last_7"]').toHaveAttribute('aria-pressed', 'true');
    expect('.o_glass_dash_range[data-range="this_month"]').toHaveAttribute('aria-pressed', 'false');
});

test.tags('muk_web_glass_theme');
test('clicking back to the range that is shown while another request is pending asks again', async () => {
    const calls = await open();
    await click('.o_glass_dash_range[data-range="last_7"]');
    await click('.o_glass_dash_range[data-range="this_month"]');
    await animationFrame();
    expect(calls.map((args) => args[0])).toEqual(['this_month', 'last_7', 'this_month']);
    expect('.o_glass_dash_range[data-range="this_month"]').toHaveAttribute('aria-pressed', 'true');
});

test.tags('muk_web_glass_theme');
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

test.tags('muk_web_glass_theme');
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

test.tags('muk_web_glass_theme');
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
