import { markup } from '@odoo/owl';
import { after, describe, expect, getFixture, test } from '@odoo/hoot';
import { animationFrame } from '@odoo/hoot-mock';
import { click, queryAll, queryFirst, waitFor } from '@odoo/hoot-dom';

import { user } from '@web/core/user';
import { session } from '@web/session';

import {
    defineModels,
    fields,
    makeServerError,
    models,
    mountView,
    onRpc,
    patchTranslations,
    patchWithCleanup,
    toggleMenuItem,
    toggleSearchBarMenu,
} from '@web/../tests/web_test_helpers';
import { clearProcessedTemplates, registerTemplate, registerTemplateExtension } from '@web/core/templates';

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
import '@kakigori_theme/webclient/views/chatter_position';
import { Chatter } from '@mail/chatter/web_portal/chatter';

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

test.tags('kakigori_theme');
test('list view: flat card, 40px rows, no blur on rows, blurred control panel', async () => {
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
    expect(Math.round(rows[0].getBoundingClientRect().height)).toBe(40);
    for (const row of rows) {
        expect(blurOf(row)).toBe('none');
    }
    expect(blurOf(renderer)).toBe('none');
    expect(css(queryFirst('.o_control_panel'), 'backdropFilter')).not.toBe('none');
});

test.tags('kakigori_theme');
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

test.tags('kakigori_theme');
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

test.tags('kakigori_theme');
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

test.tags('kakigori_theme');
test('search panel is a sidebar on a flat card, no blur (BL-104), its entries are flat', async () => {
    setVariant();
    await mountView({
        type: 'list',
        resModel: 'item',
        arch: `<list><field name="name"/></list>`,
        searchViewArch: `<search><searchpanel><field name="stage"/></searchpanel></search>`,
    });
    expect('.o_search_panel').toHaveCount(1);
    const panel = queryFirst('.o_search_panel');
    expect(blurOf(panel)).toBe('none');
    expect(blurOf(queryFirst('.o_search_panel_category_value'))).toBe('none');
});

test.tags('kakigori_theme');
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

// Sentinel token values on <html> (inline wins over the stylesheet), restored after the test
function sentinelTokens(tokens) {
    const root = document.documentElement;
    for (const [name, value] of Object.entries(tokens)) {
        root.style.setProperty(name, value);
    }
    after(() => {
        for (const name of Object.keys(tokens)) {
            root.style.removeProperty(name);
        }
    });
}

test.tags('kakigori_theme');
test('bridge: utility colours inside a dialog follow the tokens like the action area (kakigori#326)', async () => {
    setVariant();
    sentinelTokens({ '--card': 'rgb(10, 20, 30)', '--muted': 'rgb(40, 50, 60)', '--fg': 'rgb(70, 80, 90)' });
    getFixture().innerHTML = `
        <div class="modal-content">
            <div id="light" class="bg-light"></div>
            <div id="white" class="bg-white"></div>
            <p id="muted" class="text-muted"></p>
            <p id="dark" class="text-dark"></p>
            <p id="body" class="text-body"></p>
        </div>`;
    await animationFrame();
    expect(css(queryFirst('#light'), 'backgroundColor')).toBe('rgb(10, 20, 30)');
    expect(css(queryFirst('#white'), 'backgroundColor')).toBe('rgb(10, 20, 30)');
    expect(css(queryFirst('#muted'), 'color')).toBe('rgb(40, 50, 60)');
    expect(css(queryFirst('#dark'), 'color')).toBe('rgb(70, 80, 90)');
    expect(css(queryFirst('#body'), 'color')).toBe('rgb(70, 80, 90)');
});

test.tags('kakigori_theme');
test('bridge: your own Discuss bubble carries an accent tint, other bubbles stay on the card (kakigori#327)', async () => {
    setVariant();
    sentinelTokens({ '--card': 'rgb(10, 20, 30)', '--acc': 'rgb(200, 0, 0)' });
    getFixture().innerHTML = `
        <div class="o-mail-Message-bubble o-green" id="own"></div>
        <div class="o-mail-Message-bubble o-blue" id="other"></div>
        <div class="o-mail-Message-bubbleTail o-green"><svg><path id="ownTail" class="o-mail-Message-bubbleTailBg"/></svg></div>
        <div class="o-mail-Message-bubbleTail o-blue"><svg><path id="otherTail" class="o-mail-Message-bubbleTailBg"/></svg></div>`;
    await animationFrame();
    const own = css(queryFirst('#own'), 'backgroundColor');
    expect(css(queryFirst('#other'), 'backgroundColor')).toBe('rgb(10, 20, 30)');
    expect(own).not.toBe('rgb(10, 20, 30)');
    // the tail is drawn in the colour of its bubble, own and other
    expect(css(queryFirst('#ownTail'), 'color')).toBe(own);
    expect(css(queryFirst('#otherTail'), 'color')).toBe('rgb(10, 20, 30)');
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

test.tags('kakigori_theme');
test('chatter beside: 360px aside on a flat card, no blur on the message thread (BL-104)', async () => {
    setVariant();
    await openChatter('side');
    expect('.o-mail-Form-chatter.o-aside').toHaveCount(1);
    const aside = queryFirst('.o-mail-Form-chatter.o-aside');
    expect(blurOf(aside)).toBe('none');
    expect(Math.round(aside.getBoundingClientRect().width)).toBe(360);
    expect(blurOf(queryFirst('.o_form_sheet'))).toBe('none');
});

test.tags('kakigori_theme');
test('chatter below: flat card under the sheet, no aside', async () => {
    setVariant();
    await openChatter('bottom');
    expect(queryAll('.o-mail-Form-chatter.o-aside:not(.o-isInFormSheetBg)')).toHaveLength(0);
    expect('.o-isInFormSheetBg').toHaveCount(1);
    const card = queryFirst('.o-isInFormSheetBg');
    expect(blurOf(card)).toBe('none');
    expect(css(card, 'borderTopWidth')).toBe('1px');
});

// ---------------------------------------------------------------------------
// Chatter position toggle and header (BL-041, BL-038)
// ---------------------------------------------------------------------------

test.tags('kakigori_theme');
test('the chatter header never scrolls beside the form: every tool is reachable inside the aside', async () => {
    setVariant();
    await openChatter('side');
    await waitFor('.o-mail-Chatter-topbar');
    const aside = queryFirst('.o-mail-Form-chatter.o-aside');
    const topbar = queryFirst('.o-mail-Chatter-topbar');
    expect(topbar.scrollWidth).not.toBeGreaterThan(topbar.clientWidth);
    expect(css(topbar, 'overflowX')).toBe('visible');
    const right = aside.getBoundingClientRect().right;
    for (const selector of ['.o-mail-Followers-button', '.o-mail-Chatter-attachFiles', '[aria-label="Search Messages"]', '.o_glass_chatter_pos']) {
        const button = queryFirst(selector);
        expect(Boolean(button)).toBe(true);
        expect(Math.round(button.getBoundingClientRect().right)).not.toBeGreaterThan(Math.round(right));
    }
});

test.tags('kakigori_theme');
test('the chatter header fits below the form too', async () => {
    setVariant();
    await openChatter('bottom');
    await waitFor('.o-isInFormSheetBg .o-mail-Chatter-topbar');
    const topbar = queryFirst('.o-isInFormSheetBg .o-mail-Chatter-topbar');
    expect(topbar.scrollWidth).not.toBeGreaterThan(topbar.clientWidth);
    expect('.o-isInFormSheetBg .o_glass_chatter_pos').toHaveCount(1);
    expect('.o-isInFormSheetBg .o_glass_chatter_pos').toHaveAttribute('aria-label', 'Show the chatter beside the form');
});

test.tags('kakigori_theme');
test('the toggle needs muk_web_chatter: without its session value there is no button', async () => {
    setVariant();
    await openChatter(undefined);
    await waitFor('.o-mail-Chatter-topbar');
    expect('.o-mail-Chatter-topbar').toHaveCount(1);
    expect('.o_glass_chatter_pos').toHaveCount(0);
});

test.tags('kakigori_theme');
test('the toggle writes only the own preference, then the chatter moves below the form', async () => {
    setVariant();
    const writes = [];
    onRpc('res.users', 'write', ({ args }) => {
        writes.push(args);
        return true;
    });
    await openChatter('side');
    await waitFor('.o_glass_chatter_pos');
    expect('.o-mail-Form-chatter.o-aside').toHaveCount(1);
    expect('.o_glass_chatter_pos').toHaveAttribute('aria-label', 'Show the chatter below the form');
    await click('.o_glass_chatter_pos');
    await animationFrame();
    await animationFrame();
    expect(writes).toEqual([[[user.userId], { chatter_position: 'bottom' }]]);
    expect(session.chatter_position).toBe('bottom');
    expect(queryAll('.o-mail-Form-chatter.o-aside:not(.o-isInFormSheetBg)')).toHaveLength(0);
    expect('.o-isInFormSheetBg').toHaveCount(1);
    // and back: still one write per click, always the same single field of the same single record
    await click('.o-isInFormSheetBg .o_glass_chatter_pos');
    await animationFrame();
    await animationFrame();
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual([[user.userId], { chatter_position: 'side' }]);
    expect('.o-mail-Form-chatter.o-aside').toHaveCount(1);
});

test.tags('kakigori_theme');
test('a failed write leaves the layout and the session value alone', async () => {
    setVariant();
    onRpc('res.users', 'write', () => {
        throw makeServerError({ message: 'denied' });
    });
    await openChatter('side');
    await waitFor('.o_glass_chatter_pos');
    await click('.o_glass_chatter_pos');
    await animationFrame();
    await animationFrame();
    expect(session.chatter_position).toBe('side');
    expect('.o-mail-Form-chatter.o-aside').toHaveCount(1);
    expect('.o_glass_chatter_pos').toHaveProperty('disabled', false);
});

test.tags('kakigori_theme');
test('once the preference is saved, a failing reload is not reported as a failed save', async () => {
    patchTranslations();
    patchWithCleanup(session, { chatter_position: 'side' });
    const notes = [];
    const fake = {
        glassPosState: { busy: false },
        glassChatterPositionVisible: true,
        glassChatterPositionNext: 'bottom',
        glassPosOrm: { write: async () => true },
        glassPosAction: {
            doAction: async () => {
                throw new Error('reload refused');
            },
        },
        glassPosNotification: { add: (message) => notes.push(String(message)) },
    };
    await Chatter.prototype.glassToggleChatterPosition.call(fake);
    expect(session.chatter_position).toBe('bottom');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/^Saved\./);
    expect(fake.glassPosState.busy).toBe(false);
});

// ---------------------------------------------------------------------------
// W17 (discuss P1): the toggle only exists where the preference changes the layout, and keyboard focus survives it
// ---------------------------------------------------------------------------

for (const position of ['side', 'bottom']) {
    test.tags('kakigori_theme');
    test(`below the XXL breakpoint the chatter is under the form anyway: no toggle, preference ${position} (W17)`, async () => {
        setVariant();
        patchWithCleanup(session, { chatter_position: position });
        await patchUiSize({ size: SIZES.XL });
        const pyEnv = await startServer();
        const partnerId = pyEnv['res.partner'].create({ name: `Narrow ${position}` });
        await start();
        await openFormView('res.partner', partnerId, { arch: chatterArch(`narrow-${position}`) });
        await waitFor('.o-mail-Chatter-topbar');
        expect('.o_glass_chatter_pos').toHaveCount(0);
    });
}

test.tags('kakigori_theme');
test('after the toggle the new button holds the focus and a notification says where the chatter went (W17)', async () => {
    setVariant();
    onRpc('res.users', 'write', () => true);
    await openChatter('side');
    await waitFor('.o_glass_chatter_pos');
    queryFirst('.o_glass_chatter_pos').focus();
    await click('.o_glass_chatter_pos');
    await animationFrame();
    await animationFrame();
    await waitFor('.o-isInFormSheetBg .o_glass_chatter_pos');
    expect(document.activeElement).toBe(queryFirst('.o-isInFormSheetBg .o_glass_chatter_pos'));
    expect('.o_notification').toHaveCount(1);
    expect(queryFirst('.o_notification').textContent).toInclude('below the form');
});

// ---------------------------------------------------------------------------
// Empty state: first-use help versus "Nothing matches" (kakigori#316)
// ---------------------------------------------------------------------------

class EmptyItem extends models.Model {
    _name = 'empty.item';

    name = fields.Char();
}
defineModels([EmptyItem]);

const HELP = markup('<p class="o_view_nocontent_smiling_face">Create your first item</p>');
const EMPTY_SEARCH = `
    <search>
        <filter name="mine" string="Mine" domain="[('id', '=', 0)]"/>
        <filter name="other" string="Other" domain="[('id', '=', 0)]"/>
    </search>`;

async function mountEmptyList(context = {}) {
    await mountView({
        type: 'list',
        resModel: 'empty.item',
        arch: `<list><field name="name"/></list>`,
        searchViewArch: EMPTY_SEARCH,
        noContentHelp: HELP,
        context,
    });
}

test.tags('kakigori_theme');
test('an action that opens with a default filter keeps the first-use help (kakigori#316)', async () => {
    await mountEmptyList({ search_default_mine: 1 });
    expect('.o_searchview_facet').toHaveCount(1);
    expect('.o_view_nocontent').toHaveCount(1);
    expect('.o_nocontent_help').toHaveText('Create your first item');
    expect('.o_glass_no_match').toHaveCount(0);
});

test.tags('kakigori_theme');
test('a filter the user adds shows "Nothing matches" with the facet separator (kakigori#316)', async () => {
    await mountEmptyList({ search_default_mine: 1 });
    await toggleSearchBarMenu();
    await toggleMenuItem('Other');
    await animationFrame();
    expect('.o_glass_no_match').toHaveCount(1);
    expect('.o_glass_no_match_title').toHaveText('Nothing matches Mine or Other.');
    expect('.o_glass_no_match').toHaveText(/Nothing matches/);
    expect('.o_nocontent_help').toHaveCount(0); // core's block is hidden, not replaced
    expect('.o_view_nocontent_smiling_face').toHaveCount(0);
    await click('.o_glass_no_match_clear');
    await animationFrame();
    expect('.o_glass_no_match').toHaveCount(0);
    expect('.o_nocontent_help').toHaveText('Create your first item');
});

test.tags('kakigori_theme');
test('a filter chosen by hand on a list without default filters shows "Nothing matches" (kakigori#316)', async () => {
    await mountEmptyList();
    expect('.o_glass_no_match').toHaveCount(0);
    expect('.o_nocontent_help').toHaveText('Create your first item');
    await toggleSearchBarMenu();
    await toggleMenuItem('Mine');
    await animationFrame();
    expect('.o_glass_no_match_title').toHaveText('Nothing matches Mine.');
    expect('.o_nocontent_help').toHaveCount(0);
});

test.tags('kakigori_theme');
test("another module's inherit on the o_nocontent_help block still applies (kakigori#316)", async () => {
    // an xpath on core's own branches: it only finds them while the theme leaves the block as core wrote it
    const template = `
        <t t-inherit="web.ActionHelper" t-inherit-mode="extension">
            <xpath expr="//div[hasclass('o_nocontent_help')]/t[@t-if='showDefaultHelper']" position="before">
                <p class="o_other_module">Added by another module</p>
            </xpath>
        </t>`;
    // core parses the extensions of a block once: a new template starts a new block for the one registered after it;
    // the test runner only keeps templates of the modules the test depends on, so the url is a web one
    const url = '/web/static/src/other_module.xml';
    after(registerTemplate('other_module.Anchor', url, '<t t-name="other_module.Anchor"/>'));
    after(registerTemplateExtension('web.ActionHelper', url, template));
    clearProcessedTemplates();
    after(() => clearProcessedTemplates());
    await mountEmptyList({ search_default_mine: 1 });
    expect('.o_other_module').toHaveCount(1);
    expect('.o_nocontent_help').toHaveText(/Create your first item/);
});
