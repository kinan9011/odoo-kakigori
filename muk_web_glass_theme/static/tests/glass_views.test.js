import { after, describe, expect, test } from '@odoo/hoot';
import { animationFrame } from '@odoo/hoot-mock';
import { queryAll, queryFirst } from '@odoo/hoot-dom';

import { session } from '@web/session';

import {
    defineModels,
    fields,
    models,
    mountView,
    patchWithCleanup,
} from '@web/../tests/web_test_helpers';

import {
    SIZES,
    defineMailModels,
    openFormView,
    patchUiSize,
    start,
    startServer,
} from '@mail/../tests/mail_test_helpers';

import '@muk_web_chatter/views/form/form_compiler';
import '@muk_web_chatter/views/form/form_renderer';

describe.current.tags('desktop');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// The theme attributes live on <html data-glass-*> in the real client (templates/webclient.xml);
// the unit test page is not the web client, so each test sets what it needs and restores the rest.
function setVariant(variant = 'clear') {
    const root = document.documentElement;
    const previous = root.getAttribute('data-glass-variant');
    root.setAttribute('data-glass-variant', variant);
    after(() => {
        if (previous === null) {
            root.removeAttribute('data-glass-variant');
        } else {
            root.setAttribute('data-glass-variant', previous);
        }
    });
}

const css = (el, prop) => getComputedStyle(el)[prop];
const blurOf = (el) => css(el, 'backdropFilter') || css(el, 'webkitBackdropFilter') || 'none';

class Item extends models.Model {
    _name = 'item';

    name = fields.Char();
    amount = fields.Float();
    stage = fields.Selection({
        selection: [
            ['new', 'New'],
            ['won', 'Won'],
        ],
    });
    date = fields.Date();

    _records = [
        { id: 1, name: 'First', amount: 10, stage: 'new', date: '2026-11-02' },
        { id: 2, name: 'Second', amount: 20, stage: 'new', date: '2026-11-03' },
        { id: 3, name: 'Third', amount: 30, stage: 'won', date: '2026-11-04' },
    ];
}
defineModels([Item]);

// ---------------------------------------------------------------------------
// View types render with the theme attributes
// ---------------------------------------------------------------------------

test.tags('muk_web_glass_theme');
test('list view: flat card, 46px rows, no blur on rows, blurred control panel', async () => {
    setVariant();
    await mountView({
        type: 'list',
        resModel: 'item',
        arch: `<list><field name="name"/><field name="amount" sum="Total"/></list>`,
    });
    expect('.o_list_renderer').toHaveCount(1);
    const renderer = queryFirst('.o_list_renderer');
    const rows = queryAll('.o_data_row');
    expect(rows).toHaveLength(3);
    expect(Math.round(rows[0].getBoundingClientRect().height)).toBe(46);
    for (const row of rows) {
        expect(blurOf(row)).toBe('none');
    }
    expect(blurOf(renderer)).toBe('none');
    expect(css(queryFirst('.o_control_panel'), 'backdropFilter')).not.toBe('none');
});

test.tags('muk_web_glass_theme');
test('grouped kanban: 300px glass columns and flat cards (no blur on repeated items)', async () => {
    setVariant();
    await mountView({
        type: 'kanban',
        resModel: 'item',
        groupBy: ['stage'],
        arch: `
            <kanban>
                <templates>
                    <t t-name="card"><field name="name"/></t>
                </templates>
            </kanban>`,
    });
    const columns = queryAll('.o_kanban_group');
    expect(columns).toHaveLength(2);
    expect(css(columns[0], 'width')).toBe('300px');
    expect(blurOf(columns[0])).toBe('none');
    const cards = queryAll('.o_kanban_record:not(.o_kanban_ghost)');
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
        expect(blurOf(card)).toBe('none');
    }
});

test.tags('muk_web_glass_theme');
test('form view: sheet card padding, action bar, mono title, invalid cue stays visible', async () => {
    setVariant();
    await mountView({
        type: 'form',
        resModel: 'item',
        resId: 1,
        arch: `
            <form>
                <header><button string="Go" class="btn-primary"/></header>
                <sheet>
                    <div class="oe_title"><h1><field name="name"/></h1></div>
                    <group><field name="amount"/></group>
                    <notebook><page string="Lines"><field name="date"/></page></notebook>
                </sheet>
            </form>`,
    });
    const sheet = queryFirst('.o_form_sheet');
    expect(css(sheet, 'paddingTop')).toBe('28px');
    expect(css(sheet, 'paddingLeft')).toBe('32px');
    expect(blurOf(sheet)).toBe('none');
    expect(blurOf(queryFirst('.o_form_statusbar'))).not.toBe('none');
    expect(css(queryFirst('.oe_title h1'), 'fontFamily')).toInclude('Geist Mono');

    // an invalid field keeps a visible danger cue
    const widget = queryFirst('.o_field_widget[name="amount"]');
    widget.classList.add('o_field_invalid');
    const input = widget.querySelector('input');
    expect(css(input, 'boxShadow')).not.toBe('none');
});

test.tags('muk_web_glass_theme');
test('pivot and graph render inside token cards', async () => {
    setVariant();
    await mountView({
        type: 'pivot',
        resModel: 'item',
        arch: `<pivot><field name="stage" type="row"/><field name="amount" type="measure"/></pivot>`,
    });
    expect('.o_pivot').toHaveCount(1);
    expect(blurOf(queryFirst('.o_pivot'))).toBe('none');
    expect(css(queryFirst('.o_pivot'), 'borderTopWidth')).toBe('1px');
});

test.tags('muk_web_glass_theme');
test('search panel is a glass sidebar, its entries are flat', async () => {
    setVariant();
    await mountView({
        type: 'list',
        resModel: 'item',
        arch: `<list><field name="name"/></list>`,
        searchViewArch: `<search><searchpanel><field name="stage"/></searchpanel></search>`,
    });
    expect('.o_search_panel').toHaveCount(1);
    const panel = queryFirst('.o_search_panel');
    expect(blurOf(panel)).not.toBe('none');
    expect(blurOf(queryFirst('.o_search_panel_category_value'))).toBe('none');
});

test.tags('muk_web_glass_theme');
test('bridge: Bootstrap variables and list text follow the tokens at runtime', async () => {
    setVariant();
    await mountView({
        type: 'list',
        resModel: 'item',
        arch: `<list><field name="name"/></list>`,
    });
    const root = document.documentElement;
    const rootVar = (name) => getComputedStyle(root).getPropertyValue(name).trim();
    expect(rootVar('--bs-body-color')).toBe(rootVar('--fg'));
    expect(rootVar('--bs-border-color')).toBe(rootVar('--border-strong'));
    expect(rootVar('--fg')).not.toBe('');
    // the list text color follows the token at runtime (this is what makes dark mode work on Community)
    root.style.setProperty('--fg', 'rgb(1, 2, 3)');
    after(() => root.style.removeProperty('--fg'));
    await animationFrame();
    expect(css(queryFirst('.o_list_renderer'), 'color')).toBe('rgb(1, 2, 3)');
});

// ---------------------------------------------------------------------------
// Chatter: beside and below
// ---------------------------------------------------------------------------

defineMailModels();

// the compiled form template is cached per arch: one arch per chatter position
const chatterArch = (position) => `
    <form string="Partners ${position}">
        <sheet><field name="name"/></sheet>
        <chatter/>
    </form>
`;

async function openChatter(position) {
    patchWithCleanup(session, { chatter_position: position });
    await patchUiSize({ size: SIZES.XXL });
    const pyEnv = await startServer();
    const partnerId = pyEnv['res.partner'].create({ name: 'Chatter Partner' });
    await start();
    await openFormView('res.partner', partnerId, { arch: chatterArch(position) });
}

test.tags('muk_web_glass_theme');
test('chatter beside: 360px glass aside (the only blurred layer next to the sheet)', async () => {
    setVariant();
    await openChatter('side');
    expect('.o-mail-Form-chatter.o-aside').toHaveCount(1);
    const aside = queryFirst('.o-mail-Form-chatter.o-aside');
    expect(blurOf(aside)).not.toBe('none');
    expect(Math.round(aside.getBoundingClientRect().width)).toBe(360);
    expect(blurOf(queryFirst('.o_form_sheet'))).toBe('none');
});

test.tags('muk_web_glass_theme');
test('chatter below: flat card under the sheet, no aside', async () => {
    setVariant();
    await openChatter('bottom');
    expect(queryAll('.o-mail-Form-chatter.o-aside:not(.o-isInFormSheetBg)')).toHaveLength(0);
    expect('.o-isInFormSheetBg').toHaveCount(1);
    const card = queryFirst('.o-isInFormSheetBg');
    expect(blurOf(card)).toBe('none');
    expect(css(card, 'borderTopWidth')).toBe('1px');
});
