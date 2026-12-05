import { after, beforeEach, describe, expect, test } from '@odoo/hoot';
import { click, edit, fill, press, queryAll, queryAllTexts, queryFirst } from '@odoo/hoot-dom';
import { Deferred, advanceTime, animationFrame } from '@odoo/hoot-mock';

import { browser } from '@web/core/browser/browser';
import { assets } from '@web/core/assets';
import { clearProcessedTemplates, registerTemplate, registerTemplateExtension } from '@web/core/templates';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { MainComponentsContainer } from '@web/core/main_components_container';
import { NavBar } from '@web/webclient/navbar/navbar';

import {
    contains,
    defineMenus,
    defineModels,
    fields,
    getMockEnv,
    mockService,
    models,
    mountView,
    mountWithCleanup,
    onRpc,
    patchWithCleanup,
} from '@web/../tests/web_test_helpers';

import { defineMailModels } from '@mail/../tests/mail_test_helpers';

import '@muk_web_appsbar/webclient/menus/app_menu_service';
import '@muk_web_theme/webclient/navbar/navbar';
import '@kakigori_theme/webclient/shell/patches';
import '@kakigori_theme/webclient/a11y/a11y';

import { GlassBookmarks, currentTarget, navigation, sameTarget } from '@kakigori_theme/webclient/features/bookmarks';
import { bumpFeatures, glassFeature } from '@kakigori_theme/webclient/features/features';
import { GlassLangSwitch, langBadge } from '@kakigori_theme/webclient/features/lang_switch';
import '@kakigori_theme/webclient/features/line_search';
import {
    GlassPrintPreview,
    PRINT_SANDBOX,
    clampZoom,
    emailAction,
} from '@kakigori_theme/webclient/features/print_preview';
import { glassPrintHandler } from '@kakigori_theme/webclient/features/print_handler';
import {
    isVisible,
    lineMatches,
    previewFields,
    previewSpecification,
    previewStatusField,
} from '@kakigori_theme/webclient/features/preview_utils';
import { pushRecent, recentApps, sanitizeRecent } from '@kakigori_theme/webclient/features/recent_apps';
import '@kakigori_theme/webclient/features/record_preview';

describe.current.tags('desktop');
defineMailModels();

const EVIL = '<img src=x onerror="window.__glassPwn=1">';

class GItem extends models.Model {
    _name = 'gitem';

    name = fields.Char();
    amount = fields.Float();
    stage = fields.Selection({
        selection: [
            ['new', 'New'],
            ['won', 'Won'],
        ],
    });
    secret = fields.Char();
    note = fields.Char();

    _records = [
        { id: 1, name: 'First', amount: 10, stage: 'new', secret: 'S1', note: 'N1' },
        { id: 2, name: 'Second', amount: 20, stage: 'new', secret: 'S2', note: 'N2' },
        { id: 3, name: 'Third', amount: 30, stage: 'won', secret: 'S3', note: 'N3' },
    ];

    _views = {
        'list,false': `<list><field name="name"/><field name="amount"/></list>`,
        'form,false': `
            <form>
                <header><field name="stage" widget="statusbar"/></header>
                <sheet>
                    <group>
                        <field name="name"/>
                        <field name="amount"/>
                        <field name="secret" invisible="stage == 'won'"/>
                        <field name="note" password="True"/>
                    </group>
                    <notebook><page string="More"><field name="note"/></page></notebook>
                </sheet>
            </form>`,
    };
}

class GLine extends models.Model {
    _name = 'gline';

    name = fields.Char();
    qty = fields.Float();
    order_id = fields.Many2one({ relation: 'gorder' });

    _records = [
        { id: 1, name: 'Banana split', qty: 1, order_id: 1 },
        { id: 2, name: 'Apple pie', qty: 2, order_id: 1 },
        { id: 3, name: 'Éclair', qty: 3, order_id: 1 },
    ];
}

class GOrder extends models.Model {
    _name = 'gorder';

    name = fields.Char();
    line_ids = fields.One2many({ relation: 'gline', relation_field: 'order_id' });
    tag_ids = fields.Many2many({ relation: 'gline' });

    _records = [{ id: 1, name: 'Order 1', line_ids: [1, 2, 3], tag_ids: [1, 2, 3] }];
}

class GBig extends models.Model {
    _name = 'gbig';

    name = fields.Char();
    amount = fields.Float();

    _records = Array.from({ length: 500 }, (_, i) => ({ id: i + 1, name: `Row ${i + 1}`, amount: i }));

    _views = {
        'list,false': `<list editable="bottom" limit="500"><field name="name"/><field name="amount"/></list>`,
    };
}
defineModels([GItem, GLine, GOrder, GBig]);

const ALL_ON = { rec_preview: true, print_preview: true, line_search: true, bookmarks: true, lang_switch: true };
let company;

function setFeatures(glass = ALL_ON) {
    company = { id: 1, name: 'Acme', glass: { ...glass } };
    patchWithCleanup(user, {
        get activeCompany() {
            return company;
        },
    });
}

beforeEach(() => {
    delete window.__glassPwn;
    setFeatures();
});

/** Let the mocked RPCs (get_views, web_read) and the following renders finish. */
async function settle() {
    await animationFrame();
    await advanceTime(100);
    await animationFrame();
}

// ----------------------------------------------------------------------
// Pure helpers
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('feature gate reads the company switches and only knows the five features', () => {
    expect(glassFeature('bookmarks')).toBe(true);
    company.glass.bookmarks = false;
    expect(glassFeature('bookmarks')).toBe(false);
    expect(glassFeature('debrand')).toBe(false); // not one of the W8 switches
    expect(glassFeature('__proto__')).toBe(false);
    company = null;
    expect(glassFeature('bookmarks')).toBe(false);
});

test.tags('kakigori_theme');
test('lineMatches: every word, accent and case insensitive, empty matches all', () => {
    expect(lineMatches(['Banana split', '1.00'], '')).toBe(true);
    expect(lineMatches(['Banana split', '1.00'], 'BAN spl')).toBe(true);
    expect(lineMatches(['Banana split'], 'apple')).toBe(false);
    expect(lineMatches(['Éclair'], 'eclair')).toBe(true);
    expect(lineMatches(['<b>x</b>'], '<b>')).toBe(true); // compared as text only
});

test.tags('kakigori_theme');
test('previewFields keeps top level fields only and fails closed', () => {
    const fieldsInfo = {
        name: { type: 'char', string: 'Name' },
        stage: { type: 'selection', string: 'Stage', selection: [['new', 'New']] },
        lines: { type: 'one2many', string: 'Lines' },
        photo: { type: 'binary', string: 'Photo' },
        body: { type: 'html', string: 'Body' },
        secret: { type: 'char', string: 'Secret' },
        pwd: { type: 'char', string: 'Pwd' },
        partner: { type: 'many2one', string: 'Partner' },
    };
    const arch = `
        <form>
            <header><field name="stage" widget="statusbar"/></header>
            <sheet>
                <div name="button_box"><field name="secret"/></div>
                <group invisible="stage == 'won'">
                    <field name="name"/>
                    <field name="partner"/>
                    <field name="lines"/>
                    <field name="photo"/>
                    <field name="body"/>
                    <field name="pwd" password="True"/>
                    <field name="missing"/>
                    <field name="secret" invisible="1"/>
                </group>
                <notebook><page string="P"><field name="name"/></page></notebook>
            </sheet>
            <chatter/>
        </form>`;
    const entries = previewFields(arch, fieldsInfo);
    expect(entries.map((e) => e.name)).toEqual(['name', 'partner']);
    expect(entries[0].invisible).toEqual(["stage == 'won'"]);
    expect(previewStatusField(arch, fieldsInfo).name).toBe('stage');
    expect(previewFields(arch, fieldsInfo, 1)).toHaveLength(1);
    const spec = previewSpecification(entries, previewStatusField(arch, fieldsInfo));
    expect(Object.keys(spec).sort()).toEqual(['display_name', 'name', 'partner', 'stage']);
    expect(spec.partner).toEqual({ fields: { display_name: {} } });
    // evaluation errors hide the field
    expect(isVisible(entries[0], () => false)).toBe(true);
    expect(isVisible(entries[0], () => true)).toBe(false);
    expect(
        isVisible(entries[0], () => {
            throw new Error('NameError');
        }),
    ).toBe(false);
});

test.tags('kakigori_theme');
test('recent apps: only positive integers, unique, newest first, validated against the menus', () => {
    expect(sanitizeRecent('[3,"<b>",3,0,-1,2.5,null,4,{"a":1}]')).toEqual([3, 4]);
    expect(sanitizeRecent('not json')).toEqual([]);
    expect(sanitizeRecent('{"a":1}')).toEqual([]);
    expect(sanitizeRecent(null)).toEqual([]);
    expect(sanitizeRecent(JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8]))).toHaveLength(6);
    expect(pushRecent([1, 2, 3], 3)).toEqual([3, 1, 2]);
    expect(pushRecent([1], 'x')).toEqual([1]);
    const apps = [
        { id: 1, label: 'A' },
        { id: 2, label: 'B' },
    ];
    expect(recentApps([2, 99, 1], apps).map((a) => a.label)).toEqual(['B', 'A']);
    expect(recentApps([1, 2], apps, 1)).toHaveLength(1);
});

test.tags('kakigori_theme');
test('bookmark tuple of the current page: no URL, valid shapes only', () => {
    const action = { type: 'ir.actions.act_window', id: 12 };
    expect(currentTarget({ action, props: { resModel: 'gitem', type: 'list' } })).toEqual({
        res_model: 'gitem',
        res_id: 0,
        action_id: 12,
        view_type: 'list',
    });
    expect(currentTarget({ action, props: { resModel: 'gitem', type: 'form', resId: 5 } }).res_id).toBe(5);
    expect(currentTarget({ action, props: { resModel: 'gitem', type: 'form', resId: false } })).toBe(false);
    expect(currentTarget({ action, props: { resModel: 'gitem', type: 'list', resId: 5 } })).toBe(false);
    expect(currentTarget({ action, props: { resModel: 'x; drop', type: 'list' } })).toBe(false);
    expect(currentTarget({ action, props: { resModel: 'gitem', type: 'javascript' } })).toBe(false);
    expect(currentTarget({ action: { type: 'ir.actions.client', id: 3 }, props: { resModel: 'gitem', type: 'list' } }).action_id).toBe(false);
    expect(currentTarget(null)).toBe(false);
    expect(sameTarget({ res_model: 'gitem', res_id: 0, action_id: [12, 'x'], view_type: 'list' }, currentTarget({ action, props: { resModel: 'gitem', type: 'list' } }))).toBe(true);
    // navigation only uses the tuple fields
    expect(navigation({ res_model: 'gitem', res_id: 3, action_id: 12, view_type: 'form' })).toEqual({
        request: 12,
        options: { clearBreadcrumbs: true, viewType: 'form', props: { resId: 3 } },
    });
    const free = navigation({ res_model: 'gitem', res_id: 0, action_id: false, view_type: 'list', url: 'javascript:alert(1)' });
    expect(free.request.type).toBe('ir.actions.act_window');
    expect(JSON.stringify(free)).not.toInclude('javascript');
});

test.tags('kakigori_theme');
test('print helpers: zoom clamp, email action only for integer ids', () => {
    expect(clampZoom(10)).toBe(80);
    expect(clampZoom(500)).toBe(130);
    expect(clampZoom('abc')).toBe(100);
    expect(clampZoom(105)).toBe(105);
    expect(emailAction({ context: {} })).toBe(false);
    expect(emailAction({ context: { active_model: 'x y', active_ids: [1] } })).toBe(false);
    expect(emailAction({ context: { active_model: 'gitem', active_ids: ['1'] } })).toBe(false);
    expect(emailAction({ context: { active_model: 'gitem', active_ids: [1] } }).context).toEqual({
        default_model: 'gitem',
        default_res_ids: [1],
        default_composition_mode: 'comment',
    });
    expect(langBadge('fr_FR')).toBe('FR');
    expect(langBadge(undefined)).toBe('');
});

// ----------------------------------------------------------------------
// Record preview
// ----------------------------------------------------------------------

const LIST_CONFIG = {
    views: [
        [false, 'list'],
        [false, 'form'],
    ],
};

function mountList(config = LIST_CONFIG) {
    return mountView({ type: 'list', resModel: 'gitem', config });
}

test.tags('kakigori_theme');
test('record preview: pill only with the switch on and a form view', async () => {
    await mountList();
    expect('.o_data_row .o_glass_preview_pill').toHaveCount(3);
    expect('.o_data_row .o_list_record_open_form_view').toHaveCount(0);
});

test.tags('kakigori_theme');
test('record preview: no pill with the switch off or without a form view', async () => {
    setFeatures({ ...ALL_ON, rec_preview: false });
    await mountList();
    expect('.o_glass_preview_pill').toHaveCount(0);
});

test.tags('kakigori_theme');
test('record preview: no pill without a form view in the action', async () => {
    await mountList({ views: [[false, 'list']] });
    expect('.o_glass_preview_pill').toHaveCount(0);
});

test.tags('kakigori_theme');
test('record preview: opens the panel with the form fields, hides invisible and password fields', async () => {
    await mountList();
    await click('.o_data_row:eq(0) .o_glass_preview_pill');
    await settle();
    expect('.o_glass_record_preview').toHaveCount(1);
    expect('.o_glass_record_preview').toHaveAttribute('role', 'complementary');
    expect('.o_glass_pv_title').toHaveText('First');
    expect('.o_glass_pv_status').toHaveText('New');
    expect(queryAllTexts('.o_glass_pv_grid dt')).toEqual(['Name', 'Amount', 'Secret']);
    expect(queryAllTexts('.o_glass_pv_grid dd')).toInclude('S1');
    expect(queryFirst('.o_glass_record_preview').textContent).not.toInclude('N1'); // password field
    expect('.o_data_row:eq(0) .o_glass_preview_pill').toHaveAttribute('aria-pressed', 'true');
    // another row switches the panel; "won" hides the secret by its invisible expression
    await click('.o_data_row:eq(2) .o_glass_preview_pill');
    await settle();
    expect('.o_glass_pv_title').toHaveText('Third');
    expect(queryFirst('.o_glass_record_preview').textContent).not.toInclude('S3');
    expect('.o_glass_record_preview').toHaveCount(1);
});

test.tags('kakigori_theme');
test('record preview: Escape and the close button close the panel', async () => {
    await mountList();
    await click('.o_data_row:eq(0) .o_glass_preview_pill');
    await settle();
    expect('.o_glass_record_preview').toHaveCount(1);
    await press('escape');
    await settle();
    expect('.o_glass_record_preview').toHaveCount(0);
    await click('.o_data_row:eq(1) .o_glass_preview_pill');
    await settle();
    await click('.o_glass_pv_close');
    await settle();
    expect('.o_glass_record_preview').toHaveCount(0);
    expect('.o_data_row:eq(1) .o_glass_preview_pill').toHaveAttribute('aria-pressed', 'false');
});

test.tags('kakigori_theme');
test('record preview: Shift+Enter on a row opens the preview, focus moves in and Escape returns to the row', async () => {
    await mountList();
    expect('.o_data_row:eq(0) .o_glass_preview_pill').toHaveAttribute('aria-keyshortcuts', 'Shift+Enter');
    queryFirst('.o_data_row .o_data_cell').focus();
    await press(['shift', 'enter']);
    await settle();
    expect('.o_glass_record_preview').toHaveCount(1);
    expect('.o_glass_pv_title').toHaveText('First');
    expect('.o_glass_record_preview').toBeFocused();
    await press('escape');
    await settle();
    expect('.o_glass_record_preview').toHaveCount(0);
    expect('.o_data_row:eq(0) .o_glass_preview_pill').toBeFocused();
});

test.tags('kakigori_theme');
test('list: the sorted column header has aria-sort, the others none (BL-071)', async () => {
    await mountList();
    expect('thead th.o_column_sortable[aria-sort="none"]').toHaveCount(2);
    await click('thead th[data-name="name"]');
    await settle();
    expect('thead th[data-name="name"]').toHaveAttribute('aria-sort', 'ascending');
    expect('thead th[data-name="amount"]').toHaveAttribute('aria-sort', 'none');
    await click('thead th[data-name="name"]');
    await settle();
    expect('thead th[data-name="name"]').toHaveAttribute('aria-sort', 'descending');
});

test.tags('kakigori_theme');
test('list: selection checkboxes get names (BL-065)', async () => {
    await mountList();
    const boxes = queryAll('.o_list_record_selector input.form-check-input');
    expect(boxes).toHaveLength(4); // header + 3 rows
    for (const box of boxes) {
        expect(box.getAttribute('aria-label')).toMatch(/^Select (all records|record)$/);
    }
    expect(boxes[0].getAttribute('aria-label')).toBe('Select all records');
    expect(boxes[1].getAttribute('aria-label')).toBe('Select record');
});

// ----------------------------------------------------------------------
// List accessibility repairs without a per-render effect (kakigori#331): every repair still happens for what is added later
// ----------------------------------------------------------------------

const EDITABLE = `<list editable="bottom"><field name="name"/><field name="amount"/></list>`;
const OPTIONAL = `<list><field name="name"/><field name="amount" optional="hide"/></list>`;

function unlabelledSelectors() {
    return queryAll('.o_list_record_selector input.form-check-input').filter((input) => !input.hasAttribute('aria-label'));
}

test.tags('kakigori_theme');
test('list: the selector of a row added later is named (kakigori#331)', async () => {
    await mountView({ type: 'list', resModel: 'gitem', arch: EDITABLE });
    await settle();
    expect(queryAll('.o_list_record_selector input.form-check-input')).toHaveLength(4);
    await click('.o_list_button_add');
    await settle();
    expect('.o_selected_row').toHaveCount(1);
    expect(queryAll('.o_list_record_selector input.form-check-input').length).toBeGreaterThan(4);
    expect(unlabelledSelectors()).toHaveLength(0);
    expect(queryFirst('.o_selected_row .o_list_record_selector input')).toHaveAttribute('aria-label', 'Select record');
});

test.tags('kakigori_theme');
test('list: the selectors of the rows of an expanded group are named (kakigori#331)', async () => {
    await mountView({ type: 'list', resModel: 'gitem', groupBy: ['stage'] });
    await settle();
    expect(queryAll('.o_data_row')).toHaveLength(0);
    await click('.o_group_header:eq(0)');
    await settle();
    expect(queryAll('.o_data_row').length).toBeGreaterThan(0);
    expect(queryAll('.o_data_row .o_list_record_selector input.form-check-input').length).toBeGreaterThan(0);
    expect(unlabelledSelectors()).toHaveLength(0);
});

test.tags('kakigori_theme');
test('list: the icon-only optional columns toggle is named (kakigori#331)', async () => {
    await mountView({ type: 'list', resModel: 'gitem', arch: OPTIONAL });
    await settle();
    expect('.o_optional_columns_dropdown button').toHaveAttribute('aria-label', 'Optional columns');
});

test.tags('kakigori_theme');
test('list: a column shown later gets its sort state, a click on it sorts and says so (kakigori#331)', async () => {
    await mountView({ type: 'list', resModel: 'gitem', arch: OPTIONAL });
    await settle();
    expect('thead th[data-name="amount"]').toHaveCount(0);
    await click('.o_optional_columns_dropdown button');
    await animationFrame();
    await click('.o-dropdown--menu .o-checkbox input');
    await settle();
    expect('thead th[data-name="amount"]').toHaveCount(1);
    expect('thead th[data-name="amount"]').toHaveAttribute('aria-sort', 'none');
    expect('thead th[data-name="name"]').toHaveAttribute('aria-sort', 'none');
    await click('thead th[data-name="amount"]');
    await settle();
    expect('thead th[data-name="amount"]').toHaveAttribute('aria-sort', 'ascending');
    expect('thead th[data-name="name"]').toHaveAttribute('aria-sort', 'none');
});

test.tags('kakigori_theme');
test("list: another module's inherit on the sortable header cell still applies next to aria-sort (kakigori#331)", async () => {
    const template = `
        <t t-inherit="web.ListRenderer" t-inherit-mode="extension">
            <xpath expr="//th[@t-att-data-name='column.name']" position="attributes">
                <attribute name="data-other-module">1</attribute>
            </xpath>
        </t>`;
    const url = '/web/static/src/other_module_list.xml'; // a web url: the runner only keeps templates of the modules the test depends on
    after(registerTemplate('other_module.ListAnchor', url, '<t t-name="other_module.ListAnchor"/>'));
    after(registerTemplateExtension('web.ListRenderer', url, template));
    clearProcessedTemplates();
    after(() => clearProcessedTemplates());
    await mountList();
    await settle();
    expect('thead th[data-name="name"]').toHaveAttribute('data-other-module', '1');
    expect('thead th[data-name="name"]').toHaveAttribute('aria-sort', 'none');
});

test.tags('kakigori_theme');
test('form: a field that turns invalid and valid again on a mounted form is described to assistive technology (kakigori#331)', async () => {
    await mountView({
        type: 'form',
        resModel: 'gitem',
        resId: 1,
        arch: `<form><field name="name" required="1"/></form>`,
    });
    await settle();
    expect('.o_field_widget[name="name"] input').not.toHaveAttribute('aria-invalid');
    await contains('.o_field_widget[name="name"] input').edit('', { confirm: 'blur' });
    await contains('.o_form_button_save').click();
    await settle();
    expect('.o_field_widget[name="name"]').toHaveClass('o_field_invalid');
    expect('.o_field_widget[name="name"] input').toHaveAttribute('aria-invalid', 'true');
    expect('.o_field_widget[name="name"] input').toHaveAttribute('aria-description', 'This field is required');
    await contains('.o_field_widget[name="name"] input').edit('Fixed', { confirm: 'blur' });
    await settle();
    expect('.o_field_widget[name="name"]').not.toHaveClass('o_field_invalid');
    expect('.o_field_widget[name="name"] input').not.toHaveAttribute('aria-invalid');
    expect('.o_field_widget[name="name"] input').not.toHaveAttribute('aria-description');
});

test.tags('kakigori_theme');
test('class changes outside of fields do not start a repair pass (kakigori#331)', async () => {
    await mountList();
    await settle();
    // every repair pass ends with the landmark check: a pass that ran is a pass that was woken
    const original = document.querySelector;
    let passes = 0;
    document.querySelector = function (selector) {
        if (String(selector).includes('o-mail-Discuss')) {
            passes++;
        }
        return original.apply(this, arguments);
    };
    after(() => (document.querySelector = original));
    const row = queryFirst('.o_data_row');
    for (let i = 0; i < 5; i++) {
        row.classList.toggle('o_glass_probe');
        document.body.classList.toggle('o_glass_probe');
    }
    await animationFrame();
    await animationFrame();
    expect(passes).toBe(0);
});

test.tags('kakigori_theme');
test('removing a node or changing text starts no repair pass, only an added element does (kakigori#331)', async () => {
    await mountList();
    await settle();
    const probe = document.createElement('div');
    document.body.append(probe);
    await settle(); // the added element is repaired: that pass is not what is measured
    // every repair pass ends with the landmark check: a pass that ran is a pass that was woken
    const original = document.querySelector;
    let passes = 0;
    document.querySelector = function (selector) {
        if (String(selector).includes('o-mail-Discuss')) {
            passes++;
        }
        return original.apply(this, arguments);
    };
    after(() => (document.querySelector = original));
    probe.textContent = 'changed'; // a text node is no element: nothing to repair
    probe.remove(); // a removal leaves nothing to repair
    await animationFrame();
    await animationFrame();
    expect(passes).toBe(0);
    document.body.append(probe); // control: an added element does start one pass
    await animationFrame();
    await animationFrame();
    expect(passes).toBe(1);
    probe.remove();
});

test.tags('kakigori_theme');
test('list of 500 editable rows: unrelated renders do not scan the list again (kakigori#331)', async () => {
    // before the fix the per-render effect ran 3 selector scans over the whole list root on each of the 10 renders (30 scans)
    const original = Element.prototype.querySelectorAll;
    const REPAIR = /o_list_record_selector|o_column_sortable|o_optional_columns/;
    let scans = 0;
    let counting = false;
    Element.prototype.querySelectorAll = function (selector) {
        if (counting && this.classList?.contains('o_list_renderer') && REPAIR.test(selector)) {
            scans++;
        }
        return original.apply(this, arguments);
    };
    after(() => (Element.prototype.querySelectorAll = original));
    await mountView({ type: 'list', resModel: 'gbig' });
    await settle();
    expect('.o_data_row').toHaveCount(500);
    expect(unlabelledSelectors()).toHaveLength(0);
    counting = true;
    for (let i = 0; i < 10; i++) {
        await click(`.o_data_row:eq(${i}) .o_list_record_selector input`); // a selection re-renders the list, nothing is added
        await settle();
    }
    counting = false;
    expect('.o_data_row_selected').toHaveCount(10);
    expect(scans).toBe(0);
    expect(unlabelledSelectors()).toHaveLength(0);
});

test.tags('kakigori_theme');
test('record preview: when the record leaves the list, focus moves to the list instead of <body> (BL-069)', async () => {
    let filtered = false;
    onRpc('gitem', 'web_search_read', ({ parent }) => {
        const result = parent();
        // after the first load the server no longer returns "First": the record leaves the list on the next reload
        return filtered ? { ...result, records: result.records.filter((rec) => rec.id !== 1), length: result.records.length - 1 } : result;
    });
    await mountList();
    await click('.o_data_row:eq(0) .o_glass_preview_pill');
    await settle();
    expect('.o_glass_record_preview').toHaveCount(1);
    filtered = true;
    await click('.o_list_renderer th[data-name="name"]'); // sorting reloads the list
    await settle();
    expect('.o_data_row').toHaveCount(2);
    expect('.o_glass_record_preview').toHaveCount(0);
    expect('.o_list_renderer').toBeFocused();
});

test.tags('kakigori_theme');
test('record preview: an access error is shown as text and nothing else', async () => {
    onRpc('gitem', 'web_read', () => {
        throw new Error(EVIL);
    });
    await mountList();
    await click('.o_data_row:eq(0) .o_glass_preview_pill');
    await settle();
    expect('.o_glass_pv_error').toHaveCount(1);
    expect('.o_glass_record_preview img').toHaveCount(0);
    expect(window.__glassPwn).toBe(undefined);
});

test.tags('kakigori_theme');
test('record preview: switching the feature off removes the pill without reload', async () => {
    await mountList();
    expect('.o_glass_preview_pill').toHaveCount(3);
    company.glass.rec_preview = false;
    bumpFeatures();
    await settle();
    expect('.o_glass_preview_pill').toHaveCount(0);
});

// ----------------------------------------------------------------------
// Line search
// ----------------------------------------------------------------------

async function mountOrder() {
    await mountView({
        type: 'form',
        resModel: 'gorder',
        resId: 1,
        arch: `
            <form>
                <sheet>
                    <field name="line_ids"><list><field name="name"/><field name="qty"/></list></field>
                    <field name="tag_ids"><list><field name="name"/></list></field>
                </sheet>
            </form>`,
    });
}

test.tags('kakigori_theme');
test('line search: one box above one2many lines only, filters rows as you type, never writes', async () => {
    const writes = [];
    onRpc('gorder', 'web_save', ({ args }) => writes.push(args));
    await mountOrder();
    expect('.o_glass_line_search_input').toHaveCount(1); // not on the many2many
    expect('.o_glass_line_search_input').toHaveAttribute('aria-label', 'Search lines');
    expect('.o_field_x2many:eq(0) .o_data_row').toHaveCount(3);
    await click('.o_glass_line_search_input');
    await fill('apple');
    await advanceTime(300);
    await animationFrame();
    expect('.o_field_x2many:eq(0) .o_data_row:not(.d-none)').toHaveCount(1);
    expect('.o_field_x2many:eq(0) .o_data_row:not(.d-none) .o_data_cell:first').toHaveText('Apple pie');
    // accents are ignored
    await press(['ctrl', 'a']);
    await fill('ECLAIR');
    await advanceTime(300);
    await animationFrame();
    expect('.o_field_x2many:eq(0) .o_data_row:not(.d-none)').toHaveCount(1);
    // Escape clears the box and restores every row
    await press('escape');
    await advanceTime(300);
    await animationFrame();
    expect('.o_glass_line_search_input').toHaveValue('');
    expect('.o_field_x2many:eq(0) .o_data_row:not(.d-none)').toHaveCount(3);
    expect(writes).toHaveLength(0);
    expect('.o_form_status_indicator_buttons').toHaveClass('invisible'); // the record never became dirty
});

test.tags('kakigori_theme');
test('line search: switching the feature off restores every row', async () => {
    await mountOrder();
    await click('.o_glass_line_search_input');
    await fill('apple');
    await advanceTime(300);
    await animationFrame();
    expect('.o_field_x2many:eq(0) .o_data_row:not(.d-none)').toHaveCount(1);
    company.glass.line_search = false;
    bumpFeatures();
    await animationFrame();
    expect('.o_glass_line_search_input').toHaveCount(0);
    expect('.o_field_x2many:eq(0) .o_data_row:not(.d-none)').toHaveCount(3);
});

test.tags('kakigori_theme');
test('line search: absent when the switch is off', async () => {
    setFeatures({ ...ALL_ON, line_search: false });
    await mountOrder();
    expect('.o_glass_line_search_input').toHaveCount(0);
    expect('.o_field_x2many:eq(0) .o_data_row').toHaveCount(3);
});

// ----------------------------------------------------------------------
// Print preview
// ----------------------------------------------------------------------

const REPORT = {
    type: 'ir.actions.report',
    report_type: 'qweb-pdf',
    report_name: 'sale.report_saleorder',
    display_name: 'Quotation <b>S1</b>',
    context: { active_model: 'gitem', active_ids: [1] },
};

test.tags('kakigori_theme');
test('print preview: handler mounts a sandboxed report frame, zoom is bounded', async () => {
    await mountWithCleanup(MainComponentsContainer);
    expect(await glassPrintHandler(REPORT, {}, getMockEnv())).toBe(true); // resolves once the lazy dialog code is in (W15)
    await animationFrame();
    expect('.o_glass_print_dialog').toHaveCount(1);
    const iframe = queryFirst('iframe.o_glass_print_frame');
    expect(iframe.getAttribute('sandbox')).toBe(PRINT_SANDBOX);
    expect(PRINT_SANDBOX).not.toInclude('allow-scripts');
    expect(PRINT_SANDBOX).not.toInclude('allow-top-navigation');
    expect(PRINT_SANDBOX).not.toInclude('allow-popups');
    // HOOT moves every `src` of a template to `data-src` (no request); the value is the report URL
    expect(iframe.getAttribute('data-src')).toMatch(/^\/report\/html\/sale\.report_saleorder\/1\?context=/);
    expect('.o_glass_print_title').toHaveText('Quotation <b>S1</b>'); // text, not markup
    expect('.o_glass_print_title b').toHaveCount(0);
    expect('.o_glass_print_zoom_value').toHaveText('100%');
    for (let i = 0; i < 5; i++) {
        await click('.o_glass_print_zoom_in');
        await animationFrame();
    }
    expect('.o_glass_print_zoom_value').toHaveText('130%');
    expect('.o_glass_print_zoom_in').toHaveProperty('disabled', true);
    for (let i = 0; i < 8; i++) {
        await click('.o_glass_print_zoom_out');
        await animationFrame();
    }
    expect('.o_glass_print_zoom_value').toHaveText('80%');
    expect('.o_glass_print_stage').toHaveAttribute('style', '--glass-print-zoom: 0.8');
    expect('.o_glass_print_email').toHaveCount(1);
    expect('.o_glass_print_download').toHaveCount(1);
    expect('.o_glass_print_go').toHaveCount(1);
});

test.tags('kakigori_theme');
test('print preview: Escape closes it', async () => {
    await mountWithCleanup(MainComponentsContainer);
    await glassPrintHandler(REPORT, {}, getMockEnv());
    await animationFrame();
    await press('escape');
    await animationFrame();
    expect('.o_glass_print_dialog').toHaveCount(0);
});

test.tags('kakigori_theme');
test('print preview: when the lazy bundle cannot be loaded the handler leaves the report to core (W15)', async () => {
    await mountWithCleanup(MainComponentsContainer);
    const lazy = registry.category('lazy_components');
    const saved = lazy.get('kakigori_theme.PrintPreview');
    lazy.remove('kakigori_theme.PrintPreview');
    patchWithCleanup(assets, { loadBundle: () => Promise.reject(new Error('offline')) });
    expect(await glassPrintHandler(REPORT, {}, getMockEnv())).toBe(false);
    expect('.o_glass_print_dialog').toHaveCount(0);
    lazy.add('kakigori_theme.PrintPreview', saved);
});

test.tags('kakigori_theme');
test('record preview: when the lazy bundle cannot be loaded nothing opens, the list stays usable and the person is told (W17, FF-3)', async () => {
    await mountList();
    const lazy = registry.category('lazy_components');
    const saved = lazy.get('kakigori_theme.RecordPreview');
    lazy.remove('kakigori_theme.RecordPreview');
    patchWithCleanup(assets, { loadBundle: () => Promise.reject(new Error('offline')) });
    await click('.o_data_row:eq(0) .o_glass_preview_pill');
    await settle();
    expect('.o_glass_record_preview').toHaveCount(0);
    expect('.o_data_row:eq(0) .o_glass_preview_pill').toHaveAttribute('aria-pressed', 'false');
    expect('.o_notification').toHaveCount(1);
    expect(queryFirst('.o_notification').textContent).toInclude('could not be loaded');
    // the list still renders and answers: back online, the same pill opens the panel
    lazy.add('kakigori_theme.RecordPreview', saved);
    await click('.o_data_row:eq(0) .o_glass_preview_pill');
    await settle();
    expect('.o_glass_record_preview').toHaveCount(1);
});

test.tags('kakigori_theme');
test('record preview: a second click on the same pill while the bundle loads closes the panel again (kakigori#321)', async () => {
    await mountList();
    const lazy = registry.category('lazy_components');
    const saved = lazy.get('kakigori_theme.RecordPreview');
    lazy.remove('kakigori_theme.RecordPreview');
    const loading = new Deferred();
    patchWithCleanup(assets, { loadBundle: () => loading });
    await click('.o_data_row:eq(0) .o_glass_preview_pill');
    await click('.o_data_row:eq(0) .o_glass_preview_pill');
    lazy.add('kakigori_theme.RecordPreview', saved);
    loading.resolve();
    await settle();
    expect('.o_glass_record_preview').toHaveCount(0);
    expect('.o_data_row:eq(0) .o_glass_preview_pill').toHaveAttribute('aria-pressed', 'false');
    // the token is gone: the next click opens the panel
    await click('.o_data_row:eq(0) .o_glass_preview_pill');
    await settle();
    expect('.o_glass_record_preview').toHaveCount(1);
});

test.tags('kakigori_theme');
test('record preview: clicking another row while the bundle loads previews the last row only (kakigori#321)', async () => {
    await mountList();
    const lazy = registry.category('lazy_components');
    const saved = lazy.get('kakigori_theme.RecordPreview');
    lazy.remove('kakigori_theme.RecordPreview');
    const loading = new Deferred();
    patchWithCleanup(assets, { loadBundle: () => loading });
    await click('.o_data_row:eq(0) .o_glass_preview_pill');
    await click('.o_data_row:eq(1) .o_glass_preview_pill');
    lazy.add('kakigori_theme.RecordPreview', saved);
    loading.resolve();
    await settle();
    expect('.o_data_row:eq(0) .o_glass_preview_pill').toHaveAttribute('aria-pressed', 'false');
    expect('.o_data_row:eq(1) .o_glass_preview_pill').toHaveAttribute('aria-pressed', 'true');
});

test.tags('kakigori_theme');
test('record preview: a rejected load clears the loading mark, so the next click opens (kakigori#321)', async () => {
    await mountList();
    const lazy = registry.category('lazy_components');
    const saved = lazy.get('kakigori_theme.RecordPreview');
    lazy.remove('kakigori_theme.RecordPreview');
    patchWithCleanup(assets, { loadBundle: () => Promise.reject(new Error('offline')) });
    await click('.o_data_row:eq(0) .o_glass_preview_pill');
    await settle();
    expect('.o_notification').toHaveCount(1);
    expect('.o_data_row:eq(0) .o_glass_preview_pill').toHaveAttribute('aria-pressed', 'false');
    // back online: one click opens (a stale loading mark would have turned it into a close)
    lazy.add('kakigori_theme.RecordPreview', saved);
    await click('.o_data_row:eq(0) .o_glass_preview_pill');
    await settle();
    expect('.o_glass_record_preview').toHaveCount(1);
});

test.tags('kakigori_theme');
test('record preview: a load of an older row that fails neither warns nor cancels the row asked since (kakigori#321)', async () => {
    await mountList();
    const lazy = registry.category('lazy_components');
    const saved = lazy.get('kakigori_theme.RecordPreview');
    lazy.remove('kakigori_theme.RecordPreview');
    const loads = [new Deferred(), new Deferred()]; // one per click: row A, then row B
    patchWithCleanup(assets, { loadBundle: () => loads.shift() });
    const [loadA, loadB] = [...loads];
    await click('.o_data_row:eq(0) .o_glass_preview_pill');
    await click('.o_data_row:eq(1) .o_glass_preview_pill');
    loadA.reject(new Error('offline'));
    await settle();
    expect('.o_notification').toHaveCount(0);
    expect('.o_glass_record_preview').toHaveCount(0);
    lazy.add('kakigori_theme.RecordPreview', saved);
    loadB.resolve();
    await settle();
    expect('.o_notification').toHaveCount(0);
    expect('.o_glass_record_preview').toHaveCount(1);
    expect('.o_data_row:eq(0) .o_glass_preview_pill').toHaveAttribute('aria-pressed', 'false');
    expect('.o_data_row:eq(1) .o_glass_preview_pill').toHaveAttribute('aria-pressed', 'true');
});

test.tags('kakigori_theme');
test('print preview: handler leaves everything else to core', async () => {
    const env = getMockEnv();
    expect(glassPrintHandler({ ...REPORT, report_type: 'qweb-html' }, {}, env)).toBe(false);
    expect(glassPrintHandler({ ...REPORT, report_type: 'qweb-text' }, {}, env)).toBe(false);
    expect(glassPrintHandler({ ...REPORT, report_name: '../../web/login' }, {}, env)).toBe(false);
    expect(glassPrintHandler({ ...REPORT, report_name: 'a b' }, {}, env)).toBe(false);
    setFeatures({ ...ALL_ON, print_preview: false });
    expect(glassPrintHandler(REPORT, {}, env)).toBe(false);
    expect(registry.category('ir.actions.report handlers').contains('glass_print_preview')).toBe(true);
    expect(GlassPrintPreview.template).toBe('kakigori_theme.PrintPreview');
});

test.tags('kakigori_theme');
test('print preview: no Email button without a record context', async () => {
    await mountWithCleanup(MainComponentsContainer);
    glassPrintHandler({ ...REPORT, context: {} }, {}, getMockEnv());
    await animationFrame();
    expect('.o_glass_print_email').toHaveCount(0);
});

// ----------------------------------------------------------------------
// Bookmarks
// ----------------------------------------------------------------------

let calls;
let stored;

function mockBookmarks({ controller, target } = {}) {
    calls = { create: [], unlink: [], target: [], doAction: [] };
    stored = [
        { id: 1, name: 'Sales / Quotes', res_model: 'gitem', res_id: 0, action_id: [12, 'Quotes'], view_type: 'list' },
        { id: 2, name: EVIL, res_model: 'gitem', res_id: 3, action_id: false, view_type: 'form' },
    ];
    onRpc('glass.bookmark', 'search_read', () => stored.map((item) => ({ ...item })));
    onRpc('glass.bookmark', 'create', ({ args }) => {
        calls.create.push(args[0][0]);
        stored.push({ id: 9, ...args[0][0], action_id: args[0][0].action_id ? [args[0][0].action_id, 'x'] : false });
        return [9];
    });
    onRpc('glass.bookmark', 'unlink', ({ args }) => {
        calls.unlink.push(args[0]);
        stored = stored.filter((item) => !args[0].includes(item.id));
        return true;
    });
    onRpc('glass.bookmark', 'glass_target', ({ args }) => {
        calls.target.push(args[0]);
        return (
            target || { res_model: 'gitem', res_id: 3, action_id: 12, view_type: 'form' }
        );
    });
    mockService('action', {
        currentController: controller || {
            action: { type: 'ir.actions.act_window', id: 12, name: 'Quotes' },
            props: { resModel: 'gitem', type: 'list' },
            displayName: 'Quotes',
        },
        doAction(request, options) {
            calls.doAction.push([request, options]);
        },
    });
    mockService('menu', { getCurrentApp: () => ({ name: 'Sales' }) });
}

test.tags('kakigori_theme');
test('bookmarks: hidden when the switch is off', async () => {
    setFeatures({ ...ALL_ON, bookmarks: false });
    mockBookmarks();
    await mountWithCleanup(GlassBookmarks);
    expect('.o_glass_bookmarks').toHaveCount(0);
});

test.tags('kakigori_theme');
test('bookmarks: lists own bookmarks as text, opens through glass_target and doAction', async () => {
    mockBookmarks();
    await mountWithCleanup(GlassBookmarks);
    await contains('.o_glass_bm_btn').click();
    expect(queryAllTexts('.o_glass_bm_name')).toEqual(['Sales / Quotes', EVIL]);
    expect('.o_glass_bm_name img').toHaveCount(0);
    expect(window.__glassPwn).toBe(undefined);
    await contains('.o_glass_bm_row:eq(1) .o_glass_bm_open').click();
    expect(calls.target).toEqual([[2]]);
    expect(calls.doAction).toEqual([
        [12, { clearBreadcrumbs: true, viewType: 'form', props: { resId: 3 } }],
    ]);
});

test.tags('kakigori_theme');
test('bookmarks: the keyboard reaches the remove buttons', async () => {
    mockBookmarks();
    await mountWithCleanup(GlassBookmarks);
    await contains('.o_glass_bm_btn').click();
    let removes = 0;
    for (let i = 0; i < 8; i++) {
        await press('ArrowDown');
        if (document.activeElement?.classList.contains('o_glass_bm_remove')) {
            removes++;
        }
    }
    expect(removes).toBeGreaterThan(1); // both saved bookmarks (the loop wraps around)
});

test.tags('kakigori_theme');
test('bookmarks: a failing background load shows no error and does not mark the list loaded', async () => {
    onRpc('glass.bookmark', 'search_read', () => {
        throw new Error('offline');
    });
    mockService('action', { currentController: null });
    mockService('menu', { getCurrentApp: () => ({ name: 'Sales' }) });
    const bookmarks = await mountWithCleanup(GlassBookmarks);
    await animationFrame();
    expect(bookmarks.state.loaded).toBe(false);
    expect('.o_glass_bookmarks').toHaveCount(1);
});

test.tags('kakigori_theme');
test('bookmarks: an older answer arriving last does not replace the newest one', async () => {
    const pending = [];
    onRpc('glass.bookmark', 'search_read', () => {
        const deferred = new Deferred();
        pending.push(deferred);
        return deferred;
    });
    mockService('action', { currentController: null });
    mockService('menu', { getCurrentApp: () => ({ name: 'Sales' }) });
    const bookmarks = await mountWithCleanup(GlassBookmarks); // first load (from the effect)
    bookmarks.load(); // second load
    await animationFrame();
    expect(pending).toHaveLength(2);
    pending[1].resolve([{ id: 2, name: 'newest', res_model: 'gitem', res_id: 0, action_id: false, view_type: 'list' }]);
    await animationFrame();
    pending[0].resolve([{ id: 1, name: 'oldest', res_model: 'gitem', res_id: 0, action_id: false, view_type: 'list' }]);
    await animationFrame();
    expect(bookmarks.state.items.map((item) => item.name)).toEqual(['newest']);
});

test.tags('kakigori_theme');
test('bookmarks: an answer without action opens the model view, never a URL', async () => {
    mockBookmarks({ target: { res_model: 'gitem', res_id: 0, action_id: false, view_type: 'list' } });
    await mountWithCleanup(GlassBookmarks);
    await contains('.o_glass_bm_btn').click();
    await contains('.o_glass_bm_row:eq(0) .o_glass_bm_open').click();
    const [[request]] = calls.doAction;
    expect(request.type).toBe('ir.actions.act_window');
    expect(request.res_model).toBe('gitem');
    expect(JSON.stringify(request)).not.toInclude('http');
});

test.tags('kakigori_theme');
test('bookmarks: add sends only the validated tuple and a short name, remove unlinks', async () => {
    mockBookmarks({
        controller: {
            action: { type: 'ir.actions.act_window', id: 77, name: 'Orders' },
            props: { resModel: 'gitem', type: 'kanban' },
            displayName: 'Orders',
        },
    });
    await mountWithCleanup(GlassBookmarks);
    await contains('.o_glass_bm_btn').click();
    expect('.o_glass_bm_toggle').toHaveText('Bookmark this page');
    await contains('.o_glass_bm_toggle').click();
    expect(calls.create).toEqual([
        { name: 'Sales / Orders', res_model: 'gitem', res_id: 0, action_id: 77, view_type: 'kanban' },
    ]);
    expect(Object.keys(calls.create[0]).sort()).toEqual(['action_id', 'name', 'res_id', 'res_model', 'view_type']);
    await contains('.o_glass_bm_btn').click();
    await contains('.o_glass_bm_row:eq(0) .o_glass_bm_remove').click();
    expect(calls.unlink).toEqual([[1]]);
});

test.tags('kakigori_theme');
test('bookmarks: a double click on remove sends one unlink, so no MissingError dialog (kakigori#320)', async () => {
    mockBookmarks();
    const release = new Deferred();
    onRpc('glass.bookmark', 'unlink', async ({ args }) => {
        calls.unlink.push(args[0]);
        await release;
        stored = stored.filter((item) => !args[0].includes(item.id));
        return true;
    });
    const bookmarks = await mountWithCleanup(GlassBookmarks);
    await contains('.o_glass_bm_btn').click();
    const remove = queryFirst('.o_glass_bm_row .o_glass_bm_remove');
    click(remove);
    click(remove);
    await animationFrame();
    expect(calls.unlink).toEqual([[1]]);
    expect(bookmarks.state.busy).toBe(true);
    release.resolve();
    await settle();
    expect(calls.unlink).toEqual([[1]]);
    expect(bookmarks.state.busy).toBe(false);
});

test.tags('kakigori_theme');
test('bookmarks: a failing remove resets the busy flag so the next click works (kakigori#320)', async () => {
    mockBookmarks();
    let fail = true;
    onRpc('glass.bookmark', 'unlink', ({ args }) => {
        calls.unlink.push(args[0]);
        if (fail) {
            throw new Error('boom');
        }
        stored = stored.filter((item) => !args[0].includes(item.id));
        return true;
    });
    const bookmarks = await mountWithCleanup(GlassBookmarks);
    await expect(bookmarks.remove(stored[0])).rejects.toThrow();
    expect(bookmarks.state.busy).toBe(false);
    fail = false;
    await bookmarks.remove(stored[0]);
    expect(calls.unlink).toEqual([[1], [1]]);
    expect(bookmarks.state.busy).toBe(false);
});

test.tags('kakigori_theme');
test('bookmarks: the current page offers removal when already saved; client pages cannot be bookmarked', async () => {
    mockBookmarks();
    await mountWithCleanup(GlassBookmarks);
    await contains('.o_glass_bm_btn').click();
    expect('.o_glass_bm_toggle').toHaveText('Remove this bookmark');
});

test.tags('kakigori_theme');
test('bookmarks: no add entry on a page without a bookmarkable view', async () => {
    mockBookmarks({
        controller: { action: { type: 'ir.actions.client', id: 5 }, props: {}, displayName: 'Dashboard' },
    });
    await mountWithCleanup(GlassBookmarks);
    await contains('.o_glass_bm_btn').click();
    expect('.o_glass_bm_toggle').toHaveCount(0);
});

// ----------------------------------------------------------------------
// Language switcher
// ----------------------------------------------------------------------

function mockLangs(langs) {
    const writes = [];
    onRpc('res.lang', 'get_installed', () => langs);
    onRpc('res.users', 'write', ({ args }) => {
        writes.push(args);
        return true;
    });
    patchWithCleanup(user, {
        get context() {
            return { lang: 'en_US', tz: 'UTC', uid: 7 };
        },
    });
    return writes;
}

test.tags('kakigori_theme');
test('language switch: lists active languages, writes the own lang and reloads', async () => {
    const writes = mockLangs([
        ['en_US', 'English'],
        ['fr_FR', EVIL],
    ]);
    let reloaded = 0;
    patchWithCleanup(browser.location, {
        reload: () => reloaded++,
    });
    await mountWithCleanup(GlassLangSwitch);
    await animationFrame();
    expect('.o_glass_lang_btn').toHaveText('EN');
    expect('.o_glass_lang_btn').toHaveAttribute('aria-label', 'EN, Language'); // the visible text is part of the name
    await contains('.o_glass_lang_btn').click();
    expect('.o_glass_lang_menu .dropdown-item').toHaveCount(2);
    expect('.o_glass_lang_menu img').toHaveCount(0);
    expect(window.__glassPwn).toBe(undefined);
    await contains('.o_glass_lang_menu .dropdown-item:eq(1)').click();
    await animationFrame();
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toEqual([user.userId]);
    expect(writes[0][1]).toEqual({ lang: 'fr_FR' });
    expect(reloaded).toBe(1);
});

test.tags('kakigori_theme');
test('language switch: the arrow keys move through the languages (W17)', async () => {
    mockLangs([
        ['en_US', 'English (US)'],
        ['fr_FR', 'French'],
    ]);
    await mountWithCleanup(GlassLangSwitch);
    await animationFrame();
    await contains('.o_glass_lang_btn').click();
    const items = queryAll('.o_glass_lang_menu .dropdown-item');
    expect(items).toHaveLength(2);
    await press('ArrowDown');
    expect(document.activeElement.closest('.o_glass_lang_menu')).not.toBe(null);
    const first = document.activeElement;
    await press('ArrowDown');
    expect(document.activeElement).not.toBe(first);
    expect(document.activeElement.closest('.o_glass_lang_menu')).not.toBe(null);
});

test.tags('kakigori_theme');
test('language switch: a failing language list shows no error and keeps the switcher hidden', async () => {
    onRpc('res.lang', 'get_installed', () => {
        throw new Error('offline');
    });
    const lang = await mountWithCleanup(GlassLangSwitch);
    await animationFrame();
    expect(lang.state.loaded).toBe(false);
    expect('.o_glass_lang').toHaveCount(0);
});

test.tags('kakigori_theme');
test('language switch: hidden with one language or with the switch off', async () => {
    mockLangs([['en_US', 'English']]);
    await mountWithCleanup(GlassLangSwitch);
    await animationFrame();
    expect('.o_glass_lang').toHaveCount(0);
});

test.tags('kakigori_theme');
test('language switch: follows the switch live', async () => {
    mockLangs([
        ['en_US', 'English'],
        ['fr_FR', 'Français'],
    ]);
    await mountWithCleanup(GlassLangSwitch);
    await animationFrame();
    expect('.o_glass_lang').toHaveCount(1);
    company.glass.lang_switch = false;
    bumpFeatures();
    await animationFrame();
    expect('.o_glass_lang').toHaveCount(0);
});

// ----------------------------------------------------------------------
// Home: recent apps
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('launcher shows recently used apps, ignoring forged ids, hidden while searching', async () => {
    setFeatures({ ...ALL_ON, bookmarks: false, lang_switch: false }); // keep the systray free of other RPCs
    defineMenus(
        [
            { id: 1, name: 'Sales', xmlid: 'sale.root', actionID: 11 },
            { id: 2, name: 'Contacts', xmlid: 'contacts.root', actionID: 12 },
            { id: 3, name: EVIL, xmlid: 'evil.root', actionID: 13 },
        ],
        { mode: 'replace' },
    );
    browser.localStorage.setItem(`glass_recent_apps_${user.userId}`, JSON.stringify([2, 999, '<b>x</b>', 3]));
    await mountWithCleanup(NavBar);
    await contains('.o_navbar_apps_menu button.dropdown-toggle').click();
    expect('.o_glass_launcher_recent').toHaveCount(1);
    expect(queryAllTexts('.o_glass_recent_name')).toEqual(['Contacts', EVIL]);
    expect('.o_glass_recent_name img').toHaveCount(0);
    expect(window.__glassPwn).toBe(undefined);
    await click('.o_glass_launcher_input');
    await fill('cont');
    await animationFrame();
    expect('.o_glass_launcher_recent').toHaveCount(0);
});
