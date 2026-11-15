import { describe, expect, test } from '@odoo/hoot';
import { click, edit, queryAll, queryAllTexts, queryFirst, waitFor } from '@odoo/hoot-dom';
import { advanceTime, animationFrame } from '@odoo/hoot-mock';
import { Component, reactive, xml } from '@odoo/owl';
import { Chatter } from '@mail/chatter/web_portal/chatter';

import { browser } from '@web/core/browser/browser';
import { RPCError } from '@web/core/network/rpc';
import { SearchBar } from '@web/search/search_bar/search_bar';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { MainComponentsContainer } from '@web/core/main_components_container';

import {
    contains,
    defineModels,
    fields,
    getService,
    mockService,
    models,
    mountView,
    mountWithCleanup,
    onRpc,
    patchTranslations,
    patchWithCleanup,
} from '@web/../tests/web_test_helpers';

import { defineMailModels, openFormView, start, startServer } from '@mail/../tests/mail_test_helpers';

import { AI_FLAGS, aiErrorMessage, aiErrorState, appendText, glassAiEnabled, glassAiOn, glassAiReady } from '@muk_web_glass_theme_ai/ai';
import { GlassAiTab, aiRows, keyInvalid } from '@muk_web_glass_theme_ai/ai_tab';
import '@muk_web_glass_theme_ai/chatter_summary';
import { insertDraft } from '@muk_web_glass_theme_ai/discuss_draft';
import { noticeSeen, rememberNotice } from '@muk_web_glass_theme_ai/privacy';
import { GlassAiResult } from '@muk_web_glass_theme_ai/result_dialog';
import '@muk_web_glass_theme_ai/search_ai';
import { GlassAiButton, MUK_AI_SYSTRAY } from '@muk_web_glass_theme_ai/systray';

describe.current.tags('desktop');
defineMailModels();

// import time: the registry is restored between tests, so the registration is captured here
const REGISTERED_TAB = registry.category('glass_drawer_tabs').get('ai', null);

const EVIL = '<img src=x onerror="window.__glassAiPwn=1">';
const KEY = 'sk-LEAK-CANARY-0123456789';

class GAiPartner extends models.Model {
    _name = 'gai.partner';
    name = fields.Char();
    _records = [{ id: 1, name: 'Bob Builder' }, { id: 2, name: 'Alice' }];
    _views = {
        list: '<list><field name="name"/></list>',
        search: '<search><field name="name"/></search>',
    };
}
defineModels([GAiPartner]);

// MuK AI registers its own systray entry: the glass button hides while it is there (BL-040)
function mukSystray(present) {
    const systray = registry.category('systray');
    if (present && !systray.contains(MUK_AI_SYSTRAY)) {
        systray.add(MUK_AI_SYSTRAY, { Component: class extends Component { static template = xml`<span/>`; static props = {}; } });
    } else if (!present && systray.contains(MUK_AI_SYSTRAY)) {
        systray.remove(MUK_AI_SYSTRAY);
    }
}

function setGlass(extra = {}) {
    const company = {
        id: 1,
        name: 'Acme',
        glass: { ai_top: true, ai_search: true, ai_chatter: true, ai_discuss: true, ai_ready: true, ...extra },
    };
    patchWithCleanup(user, {
        get activeCompany() {
            return company;
        },
    });
    delete window.__glassAiPwn;
}

// ----------------------------------------------------------------------
// Pure helpers
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme_ai');
test('a touch point is on only with its switch and a configured provider', () => {
    setGlass();
    for (const flag of AI_FLAGS) {
        expect(glassAiOn(flag)).toBe(true);
    }
    setGlass({ ai_ready: false });
    expect(glassAiOn('ai_top')).toBe(false);
    setGlass({ ai_top: false, ai_search: 'true', ai_chatter: 1, ai_discuss: undefined });
    expect(AI_FLAGS.map((flag) => glassAiOn(flag))).toEqual([false, false, false, false]);
    expect(glassAiOn('glass_ai_top')).toBe(false);
    expect(glassAiOn('constructor')).toBe(false);
});

test.tags('muk_web_glass_theme_ai');
test('enabled and ready are separate: a switched-on feature without a provider is enabled, not on', () => {
    setGlass({ ai_ready: false });
    expect(glassAiEnabled('ai_chatter')).toBe(true);
    expect(glassAiReady()).toBe(false);
    expect(glassAiOn('ai_chatter')).toBe(false);
    setGlass({ ai_chatter: false });
    expect(glassAiEnabled('ai_chatter')).toBe(false);
    expect(glassAiReady()).toBe(true);
    expect(glassAiEnabled('constructor')).toBe(false);
});

test.tags('muk_web_glass_theme_ai');
test('appendText adds after what is written and never trims the new text', () => {
    expect(appendText('', 'Hello')).toBe('Hello');
    expect(appendText('  ', 'Hello')).toBe('Hello');
    expect(appendText('Draft\n', 'Hello')).toBe('Draft\n\nHello');
    expect(appendText(undefined, 'Hello')).toBe('Hello');
});

test.tags('muk_web_glass_theme_ai');
test('the summarise notice is remembered per person, and a failing storage shows it every time', () => {
    expect(noticeSeen(7)).toBe(false);
    rememberNotice(7);
    expect(noticeSeen(7)).toBe(true);
    expect(noticeSeen(8)).toBe(false);
    patchWithCleanup(browser, {
        localStorage: {
            getItem() { throw new Error('blocked'); },
            setItem() { throw new Error('blocked'); },
        },
    });
    expect(noticeSeen(7)).toBe(false);
    rememberNotice(7); // must not throw
});

test.tags('muk_web_glass_theme_ai');
test('error texts are the server message or a fixed text, never an object', () => {
    patchTranslations();
    const error = new RPCError('x');
    error.data = { name: 'odoo.exceptions.UserError', message: 'Too many assistant requests. Wait a minute and try again.' };
    expect(aiErrorMessage(error)).toBe('Too many assistant requests. Wait a minute and try again.');
    // W17: an error of the database or of Python that reached the RPC layer is never shown, whatever it says
    const raw = new RPCError('x');
    raw.data = { name: 'psycopg2.errors.UndefinedColumn', message: 'column res_partner.x does not exist' };
    expect(String(aiErrorMessage(raw))).toBe('The assistant request failed. Try again later.');
    const anonymous = new RPCError('x');
    anonymous.data = { message: 'Traceback (most recent call last): ...' };
    expect(String(aiErrorMessage(anonymous))).toBe('The assistant request failed. Try again later.');
    const typed = new RPCError('x');
    typed.data = { name: 'odoo.addons.muk_web_glass_theme_ai.models.glass_ai.GlassAiError', message: 'Fixed.', context: { glass_ai_kind: 'budget' } };
    expect(aiErrorMessage(typed)).toBe('Fixed.');
    const weird = new RPCError('x');
    weird.data = { message: { a: 1 } };
    expect(String(aiErrorMessage(weird))).toBe('The assistant request failed. Try again later.');
    expect(String(aiErrorMessage(new Error('leak ' + KEY)))).toBe('The assistant request failed. Try again later.');
    expect(String(aiErrorMessage(null))).toBe('The assistant request failed. Try again later.');
});

test.tags('muk_web_glass_theme_ai');
test('keyInvalid accepts printable ASCII without spaces only', () => {
    expect(keyInvalid('')).toBe(false);
    expect(keyInvalid(null)).toBe(false);
    expect(keyInvalid(KEY)).toBe(false);
    for (const bad of ['a b', 'a\nb', 'clé', 'x'.repeat(513), '\u0000']) {
        expect(keyInvalid(bad)).toBe(true);
    }
    expect(aiRows().map((row) => row[0])).toEqual(AI_FLAGS);
});

test.tags('muk_web_glass_theme_ai');
test('insertDraft only fills the composer text: it appends and never sends', () => {
    const composer = { composerText: '' };
    insertDraft(composer, null, 'Hello');
    expect(composer.composerText).toBe('Hello');
    insertDraft(composer, null, 'World');
    expect(composer.composerText).toBe('Hello\n\nWorld');
    const area = document.createElement('textarea');
    insertDraft({ composerText: '' }, area, 'Typed');
    expect(area.value).toBe('Typed');
});

test.tags('muk_web_glass_theme_ai');
test('the AI tab is registered for the theme drawer with its six keys', () => {
    expect(REGISTERED_TAB).not.toBe(null);
    expect(REGISTERED_TAB.component).toBe(GlassAiTab);
    expect(REGISTERED_TAB.keys).toEqual([...AI_FLAGS, 'ai_provider_id', 'ai_api_key']);
    expect(REGISTERED_TAB.valid({ ai_api_key: 'a b' })).toBe(false);
    expect(REGISTERED_TAB.valid({ ai_api_key: null })).toBe(true);
});

// ----------------------------------------------------------------------
// Top bar button
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme_ai');
test('the top-bar button opens the MuK AI chat and follows the switches', async () => {
    const actions = [];
    mockService('action', { doAction: (action) => actions.push(action) });
    setGlass();
    mukSystray(false);
    await mountWithCleanup(GlassAiButton);
    expect('.o_glass_ai_button').toHaveCount(1);
    await click('.o_glass_ai_button');
    expect(actions).toEqual(['muk_ai.action_ai_chat']);
});

test.tags('muk_web_glass_theme_ai');
test('the top-bar button hides while MuK AI shows its own systray button (one AI icon)', async () => {
    setGlass();
    mukSystray(true);
    await mountWithCleanup(GlassAiButton);
    expect('.o_glass_ai_button').toHaveCount(0);
});

test.tags('muk_web_glass_theme_ai');
test('the top-bar button is absent when the switch is off or no provider is ready', async () => {
    mukSystray(false);
    setGlass({ ai_top: false });
    await mountWithCleanup(GlassAiButton);
    expect('.o_glass_ai_button').toHaveCount(0);
});

test.tags('muk_web_glass_theme_ai');
test('the top-bar button is absent without a provider', async () => {
    mukSystray(false);
    setGlass({ ai_ready: false });
    await mountWithCleanup(GlassAiButton);
    expect('.o_glass_ai_button').toHaveCount(0);
});

// ----------------------------------------------------------------------
// Result dialog
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme_ai');
test('the result is escaped text with an AI-generated label and its scope', async () => {
    await mountWithCleanup(MainComponentsContainer);
    getService('dialog').add(GlassAiResult, { title: 'Summary', scope: 'Summary of up to the last 40 messages you can read.', run: async () => EVIL });
    await animationFrame();
    await animationFrame();
    expect('.o_glass_ai_badge').toHaveText(/AI-generated/);
    expect('.o_glass_ai_scope').toHaveText(/last 40 messages/);
    expect('.o_glass_ai_text').toHaveText(EVIL);
    expect(queryAll('.o_glass_ai_result img').length).toBe(0);
    expect(window.__glassAiPwn).toBe(undefined);
    expect(queryFirst('.o_glass_ai_result').innerHTML).not.toInclude('<img');
});

function deferred() {
    const result = {};
    result.promise = new Promise((resolve, reject) => Object.assign(result, { resolve, reject }));
    return result;
}

test.tags('muk_web_glass_theme_ai');
test('the result dialog waits, copies, regenerates, and a late answer after Stop is ignored', async () => {
    const copied = [];
    patchWithCleanup(browser.navigator.clipboard, { writeText: async (text) => copied.push(text) });
    await mountWithCleanup(MainComponentsContainer);
    const answers = [deferred(), deferred(), deferred()];
    let call = 0;
    getService('dialog').add(GlassAiResult, { title: 'Summary', run: () => answers[call++].promise });
    await animationFrame();
    expect('.o_glass_ai_loading').toHaveCount(1);
    expect('.o_glass_ai_text').toHaveCount(0);
    expect('.o_glass_ai_copy').toHaveCount(0);
    answers[0].resolve('First');
    await animationFrame();
    expect('.o_glass_ai_text').toHaveText('First');
    await click('.o_glass_ai_copy');
    await animationFrame();
    expect(copied).toEqual(['First']);
    await click('.o_glass_ai_regenerate');
    await animationFrame();
    expect('.o_glass_ai_loading').toHaveCount(1);
    await click('.o_glass_ai_stop');
    await animationFrame();
    expect('.o_glass_ai_error').toHaveText(/Stopped/);
    answers[1].resolve('Late');
    await animationFrame();
    expect('.o_glass_ai_text').toHaveCount(0);
    await click('.o_glass_ai_regenerate');
    answers[2].resolve('Second');
    await animationFrame();
    expect('.o_glass_ai_text').toHaveText('Second');
    expect('.o_glass_ai_note_btn').toHaveCount(0); // no composer to hand the text to
    await click('.o_glass_ai_close');
    await animationFrame();
    expect('.o_glass_ai_result').toHaveCount(0);
});

test.tags('muk_web_glass_theme_ai');
test('a failed request is shown in the dialog as the server message', async () => {
    await mountWithCleanup(MainComponentsContainer);
    getService('dialog').add(GlassAiResult, {
        title: 'Summary',
        run: async () => {
            const error = new RPCError('x');
            error.data = { name: 'odoo.exceptions.UserError', message: 'The assistant is not set up yet. Ask an administrator.' };
            throw error;
        },
    });
    await animationFrame();
    await animationFrame();
    expect('.o_glass_ai_error').toHaveText('The assistant is not set up yet. Ask an administrator.');
    expect('.o_glass_ai_copy').toHaveCount(0);
});

// ----------------------------------------------------------------------
// AI tab of the drawer
// ----------------------------------------------------------------------

const SETTINGS = {
    provider_id: 5,
    providers: [
        { id: 5, label: 'OpenAI', has_key: true, ready: true },
        { id: 6, label: 'Anthropic', has_key: false, ready: false },
    ],
};

async function openTab(values = {}, glass = { ai_ready: true }) {
    const merged = reactive({ ai_top: true, ai_search: true, ai_chatter: true, ai_discuss: false, ai_provider_id: null, ai_api_key: null, ...values });
    onRpc('res.company', 'glass_ai_settings', () => SETTINGS);
    const component = await mountWithCleanup(GlassAiTab, { props: { values: merged, company: { id: 1, name: 'Acme', glass } } });
    await animationFrame();
    return { values: component.props.values };
}

test.tags('muk_web_glass_theme_ai');
test('the AI tab shows the four switches, the providers and an empty password field', async () => {
    await openTab();
    expect(queryFirst('#o_glass_ai_api_key').getAttribute('value')).toBe(null);
    expect(queryAllTexts('.o_glass_toggle_title')).toEqual([
        'AI button in the top bar',
        'AI in the search bar',
        'Summarize in the chatter',
        'Draft replies in Discuss',
    ]);
    expect('#o_glass_toggle_ai_top').toBeChecked();
    expect('#o_glass_toggle_ai_discuss').not.toBeChecked();
    expect(queryAllTexts('.o_glass_chip_btn').map((text) => text.replace(/\s*\(ready\)/, ''))).toEqual(['OpenAI', 'Anthropic']);
    expect('[data-option="ai_provider:5"]').toHaveClass('selected');
    expect('#o_glass_ai_api_key').toHaveAttribute('type', 'password');
    expect('#o_glass_ai_api_key').toHaveValue('');
    expect('.o_glass_ai_status').toHaveText('A key is stored.');
    expect(document.body.innerHTML).not.toInclude(KEY);
});

test.tags('muk_web_glass_theme_ai');
test('without a ready provider the tab says that the switched-on features are not active yet', async () => {
    await openTab({}, { ai_ready: false });
    expect('.o_glass_ai_banner').toHaveCount(1);
    expect('.o_glass_ai_banner').toHaveText(/not active yet/);
    expect(queryAll('.o_glass_toggle input:not([disabled])').length).toBe(4); // switches stay editable: one save sets all
});

test.tags('muk_web_glass_theme_ai');
test('the banner is absent with a ready provider or with every switch off', async () => {
    await openTab({}, { ai_ready: true });
    expect('.o_glass_ai_banner').toHaveCount(0);
});

test.tags('muk_web_glass_theme_ai');
test('the banner is absent when every switch is off', async () => {
    await openTab({ ai_top: false, ai_search: false, ai_chatter: false, ai_discuss: false }, { ai_ready: false });
    expect('.o_glass_ai_banner').toHaveCount(0);
});

test.tags('muk_web_glass_theme_ai');
test('switches, provider and key go into the drawer values; the key only when typed', async () => {
    const { values } = await openTab();
    await click('#o_glass_toggle_ai_discuss');
    expect(values.ai_discuss).toBe(true);
    await click('#o_glass_toggle_ai_top');
    expect(values.ai_top).toBe(false);
    expect(values.ai_api_key).toBe(null);
    await click('[data-option="ai_provider:6"]');
    await animationFrame();
    expect(values.ai_provider_id).toBe(6);
    expect('.o_glass_ai_status').toHaveText('No key stored yet.');
    await click('#o_glass_ai_api_key');
    await edit(KEY);
    await animationFrame();
    expect(values.ai_api_key).toBe(KEY);
    expect('.o_glass_ai_status').toHaveText('A new key will be stored when you save.');
    expect('#o_glass_ai_api_key').toHaveValue(KEY);
});

test.tags('muk_web_glass_theme_ai');
test('a pending key is still shown after leaving the tab and coming back', async () => {
    const { values } = await openTab();
    await click('#o_glass_ai_api_key');
    await edit(KEY);
    await animationFrame();
    const again = await mountWithCleanup(GlassAiTab, { props: { values, company: { id: 1, name: 'Acme' } } });
    await animationFrame();
    expect(values.ai_api_key).toBe(KEY);
    expect(again.props.values.ai_api_key).toBe(KEY);
    expect(queryAll('#o_glass_ai_api_key').map((input) => input.value)).toEqual([KEY, KEY]);
    expect(queryAllTexts('.o_glass_ai_status')).toEqual([
        'A new key will be stored when you save.',
        'A new key will be stored when you save.',
    ]);
});

test.tags('muk_web_glass_theme_ai');
test('the stored key can be removed and the removal can be taken back', async () => {
    const { values } = await openTab();
    await click('.o_glass_ai_remove_key');
    await animationFrame();
    expect(values.ai_api_key).toBe(false);
    expect('.o_glass_ai_status').toHaveText('The stored key will be removed when you save.');
    expect('#o_glass_ai_api_key').toHaveValue('');
    expect(REGISTERED_TAB.valid(values)).toBe(true);
    expect('.o_glass_ai_remove_key').toHaveCount(0);
    await click('.o_glass_ai_keep_key');
    await animationFrame();
    expect(values.ai_api_key).toBe(null);
    expect('.o_glass_ai_status').toHaveText('A key is stored.');
    await click('[data-option="ai_provider:6"]');
    await animationFrame();
    expect('.o_glass_ai_remove_key').toHaveCount(0); // nothing is stored for this provider
});

test.tags('muk_web_glass_theme_ai');
test('typing a key after a removal replaces the removal', async () => {
    const { values } = await openTab();
    await click('.o_glass_ai_remove_key');
    await click('#o_glass_ai_api_key');
    await edit(KEY);
    await animationFrame();
    expect(values.ai_api_key).toBe(KEY);
});

test.tags('muk_web_glass_theme_ai');
test('an invalid key is flagged and vetoes Save through the registry entry', async () => {
    const { values } = await openTab();
    await click('#o_glass_ai_api_key');
    await edit('has space');
    await animationFrame();
    expect('#o_glass_ai_api_key').toHaveAttribute('aria-invalid', 'true');
    expect('.o_glass_hex_error').toHaveCount(1);
    expect(REGISTERED_TAB.valid(values)).toBe(false);
});

test.tags('muk_web_glass_theme_ai');
test('a failing provider list shows an alert and keeps the tab usable', async () => {
    onRpc('res.company', 'glass_ai_settings', () => {
        throw new Error('nope');
    });
    await mountWithCleanup(GlassAiTab, { props: { values: { ai_top: true }, company: { id: 1 } } });
    await animationFrame();
    expect('.o_glass_ai_tab .o_glass_hex_error').toHaveCount(1);
    expect('#o_glass_toggle_ai_top').toHaveCount(1);
});

// ----------------------------------------------------------------------
// Search chip
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme_ai');
test('the AI chip turns the typed text into a filter facet through the server-validated domain', async () => {
    setGlass();
    const calls = [];
    const searches = [];
    onRpc('glass.ai', 'search_domain', ({ args }) => {
        calls.push(args);
        return { domain: [['name', 'ilike', 'bob']], description: 'Name contains <b>bob</b>' };
    });
    onRpc('gai.partner', 'web_search_read', ({ kwargs }) => {
        searches.push(kwargs.domain);
    });
    await mountView({ type: 'list', resModel: 'gai.partner' });
    expect('.o_glass_ai_chip').toHaveCount(1);
    // W13 (BL-061, label in name): the accessible name starts with the visible text "AI"
    expect('.o_glass_ai_chip').toHaveText('AI');
    expect(queryFirst('.o_glass_ai_chip').getAttribute('aria-label')).toMatch(/^AI\b/);
    expect('.o_glass_ai_chip').toHaveProperty('disabled', true);
    await click('.o_searchview_input');
    await edit('people called bob');
    await animationFrame();
    expect('.o_glass_ai_chip').toHaveProperty('disabled', false);
    await click('.o_glass_ai_chip');
    await animationFrame();
    expect(calls).toEqual([['gai.partner', 'people called bob']]);
    expect(queryAllTexts('.o_searchview_facet')).toEqual(['Name contains <b>bob</b>']);
    expect(queryAll('.o_searchview_facet b').length).toBe(0);
    expect(JSON.stringify(searches.at(-1))).toInclude('bob');
});

test.tags('muk_web_glass_theme_ai');
test('a refused request is a warning and adds no facet', async () => {
    setGlass();
    const notes = [];
    mockService('notification', { add: (message) => notes.push(String(message)) });
    onRpc('glass.ai', 'search_domain', () => {
        const error = new RPCError('x');
        error.data = { message: 'The assistant request failed. Try again later.' };
        throw error;
    });
    await mountView({ type: 'list', resModel: 'gai.partner' });
    await click('.o_searchview_input');
    await edit('anything');
    await animationFrame();
    await click('.o_glass_ai_chip');
    await animationFrame();
    expect('.o_searchview_facet').toHaveCount(0);
    expect(notes).toEqual(['The assistant request failed. Try again later.']);
});

test.tags('muk_web_glass_theme_ai');
test('without a provider the AI chip is muted, explains itself and calls nothing (user)', async () => {
    setGlass({ ai_ready: false });
    patchWithCleanup(user, { isSystem: false });
    const notes = [];
    mockService('notification', { add: (message, options) => notes.push([String(message), options]) });
    let called = 0;
    onRpc('glass.ai', 'search_domain', () => called++);
    await mountView({ type: 'list', resModel: 'gai.partner' });
    expect('.o_glass_ai_chip.o_glass_ai_unavailable').toHaveCount(1);
    expect('.o_glass_ai_chip').toHaveAttribute('aria-disabled', 'true');
    expect('.o_glass_ai_chip').toHaveAttribute('title', 'AI is not set up yet. Ask an administrator.');
    expect('.o_glass_ai_chip').toHaveProperty('disabled', false);
    await click('.o_glass_ai_chip');
    await animationFrame();
    expect(called).toBe(0);
    expect(notes).toHaveLength(1);
    expect(notes[0][0]).toBe('AI is not set up yet. Ask an administrator.');
    expect(notes[0][1].buttons).toBe(undefined);
});

test.tags('muk_web_glass_theme_ai');
test('without a provider an administrator gets a button to the provider setup', async () => {
    setGlass({ ai_ready: false });
    patchWithCleanup(user, { isSystem: true });
    const notes = [];
    const actions = [];
    mockService('notification', { add: (message, options) => notes.push([String(message), options]) });
    mockService('action', { doAction: (action) => actions.push(action) });
    await mountView({ type: 'list', resModel: 'gai.partner' });
    await click('.o_glass_ai_chip');
    await animationFrame();
    expect(notes[0][0]).toMatch(/no provider is set up yet/);
    expect(notes[0][1].buttons).toHaveLength(1);
    notes[0][1].buttons[0].onClick();
    expect(actions).toEqual(['muk_ai.action_muk_ai_provider']);
});

test.tags('muk_web_glass_theme_ai');
test('the AI chip is absent when the search switch is off', async () => {
    setGlass({ ai_search: false });
    await mountView({ type: 'list', resModel: 'gai.partner' });
    expect('.o_glass_ai_chip').toHaveCount(0);
});

// ----------------------------------------------------------------------
// Chatter: Summarise
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme_ai');
test('Summarise opens the answer as escaped, AI-labelled text', async () => {
    const calls = [];
    onRpc('glass.ai', 'summarise', ({ args }) => {
        calls.push(args);
        return { text: EVIL, generated: true };
    });
    const pyEnv = await startServer();
    const partnerId = pyEnv['res.partner'].create({ name: 'Thread' });
    await start();
    setGlass(); // after start(): the mock environment resets the user
    rememberNotice(user.userId);
    await openFormView('res.partner', partnerId);
    await contains('.o_glass_ai_summarise').click();
    await animationFrame();
    await animationFrame();
    expect(calls).toEqual([['res.partner', partnerId]]);
    expect('.o_glass_ai_badge').toHaveCount(1);
    expect('.o_glass_ai_text').toHaveText(EVIL);
    expect('.o_glass_ai_scope').toHaveText(/last 40 messages/);
    expect(queryAll('.modal img').length).toBe(0);
    expect(window.__glassAiPwn).toBe(undefined);
});

test.tags('muk_web_glass_theme_ai');
test('the first Summarise shows what leaves the instance once; Cancel sends nothing', async () => {
    const calls = [];
    onRpc('glass.ai', 'summarise', ({ args }) => {
        calls.push(args);
        return { text: 'Short summary', generated: true };
    });
    const pyEnv = await startServer();
    const partnerId = pyEnv['res.partner'].create({ name: 'Thread' });
    await start();
    setGlass();
    await openFormView('res.partner', partnerId);
    await waitFor('.o_glass_ai_summarise');
    expect('.o_glass_ai_summarise').toHaveAttribute('title', /sends the recent messages of this record to the AI provider/);
    await contains('.o_glass_ai_summarise').click();
    await animationFrame();
    expect('.modal').toHaveCount(1);
    expect('.modal-body').toHaveText(/last 40 messages \(12,000 characters\)/);
    expect(calls).toHaveLength(0);
    await click('.modal-footer .btn-secondary'); // Cancel
    await animationFrame();
    expect(calls).toHaveLength(0);
    expect(noticeSeen(user.userId)).toBe(false);
    await contains('.o_glass_ai_summarise').click();
    await animationFrame();
    await click('.modal-footer .btn-primary'); // Summarise
    await animationFrame();
    await animationFrame();
    expect(calls).toEqual([['res.partner', partnerId]]);
    expect(noticeSeen(user.userId)).toBe(true);
    expect('.o_glass_ai_text').toHaveText('Short summary');
    await click('.o_glass_ai_close');
    await animationFrame();
    await contains('.o_glass_ai_summarise').click(); // seen: straight to the answer
    await animationFrame();
    await animationFrame();
    expect(calls).toHaveLength(2);
    expect('.modal-body .o_glass_ai_result').toHaveCount(1);
});

test.tags('muk_web_glass_theme_ai');
test('Add as internal note fills the note composer and posts nothing', async () => {
    onRpc('glass.ai', 'summarise', () => ({ text: 'Summary text', generated: true }));
    let posted = 0;
    onRpc('/mail/message/post', () => posted++);
    const pyEnv = await startServer();
    const partnerId = pyEnv['res.partner'].create({ name: 'Thread' });
    await start();
    setGlass();
    rememberNotice(user.userId);
    await openFormView('res.partner', partnerId);
    await contains('.o_glass_ai_summarise').click();
    await animationFrame();
    await animationFrame();
    await click('.o_glass_ai_note_btn');
    await animationFrame();
    await animationFrame();
    expect('.o_glass_ai_result').toHaveCount(0);
    expect('.o-mail-Composer-input').toHaveValue('Summary text');
    expect(posted).toBe(0);
});

test.tags('muk_web_glass_theme_ai');
test('without a provider Summarise is muted, explains itself and calls nothing', async () => {
    let called = 0;
    onRpc('glass.ai', 'summarise', () => called++);
    const notes = [];
    mockService('notification', { add: (message) => notes.push(String(message)) });
    const pyEnv = await startServer();
    const partnerId = pyEnv['res.partner'].create({ name: 'Thread' });
    await start();
    setGlass({ ai_ready: false });
    await openFormView('res.partner', partnerId);
    await waitFor('.o_glass_ai_summarise');
    expect('.o_glass_ai_summarise.o_glass_ai_unavailable').toHaveCount(1);
    expect('.o_glass_ai_summarise').toHaveAttribute('aria-disabled', 'true');
    await contains('.o_glass_ai_summarise').click();
    await animationFrame();
    expect(called).toBe(0);
    expect('.modal').toHaveCount(0);
    expect(notes).toHaveLength(1);
});

test.tags('muk_web_glass_theme_ai');
test('Summarise is absent when its switch is off', async () => {
    const pyEnv = await startServer();
    const partnerId = pyEnv['res.partner'].create({ name: 'Thread' });
    await start();
    setGlass({ ai_chatter: false });
    await openFormView('res.partner', partnerId);
    await waitFor('.o-mail-Chatter-sendMessage');
    expect('.o_glass_ai_summarise').toHaveCount(0);
});

test.tags('muk_web_glass_theme_ai');
test('Add as internal note refuses when the chatter moved to another record', async () => {
    patchTranslations();
    const notes = [];
    const calls = [];
    const thread = { composer: { composerText: '' } };
    const fake = {
        state: { thread: { composer: { composerText: 'other record' } } },
        glassAiNotification: { add: (message) => notes.push(String(message)) },
        toggleComposer: (...args) => calls.push(args),
    };
    Chatter.prototype.glassAiInsertNote.call(fake, thread, 'Summary text');
    expect(calls).toHaveLength(0);
    expect(fake.state.thread.composer.composerText).toBe('other record');
    expect(thread.composer.composerText).toBe('');
    expect(notes).toHaveLength(1);
    // the same record: the text is added after what is written and no composer key of another addon is invented
    fake.state.thread = thread;
    Chatter.prototype.glassAiInsertNote.call(fake, thread, 'Summary text');
    expect(calls).toEqual([['note', { force: true }]]);
    expect(thread.composer.composerText).toBe('Summary text');
    expect('notifyInternalFollowers' in fake.state).toBe(false);
});

test.tags('muk_web_glass_theme_ai');
test('a second click on Summarise does not stack a second notice', async () => {
    onRpc('glass.ai', 'summarise', () => ({ text: 'x', generated: true }));
    const pyEnv = await startServer();
    const partnerId = pyEnv['res.partner'].create({ name: 'Thread' });
    await start();
    setGlass();
    await openFormView('res.partner', partnerId);
    await waitFor('.o_glass_ai_summarise');
    await click('.o_glass_ai_summarise');
    await click('.o_glass_ai_summarise');
    await animationFrame();
    expect('.modal').toHaveCount(1);
    await click('.modal-footer .btn-secondary'); // Cancel
    await animationFrame();
    expect('.modal').toHaveCount(0);
    await click('.o_glass_ai_summarise'); // the guard is released with the dialog
    await animationFrame();
    expect('.modal').toHaveCount(1);
});

// ----------------------------------------------------------------------
// W14 (BL-090): one state per failure cause
// ----------------------------------------------------------------------

function serverError(kind, seconds = 0, message = 'Fixed server text.') {
    const error = new RPCError('x');
    error.data = { message, context: { glass_ai_kind: kind, glass_ai_retry_after: seconds } };
    return error;
}

test.tags('muk_web_glass_theme_ai');
test('aiErrorState maps the cause word to a state, clamps the wait and ignores anything else', () => {
    patchTranslations();
    expect(aiErrorState(serverError('rate', 12))).toMatchObject({ kind: 'rate', retryAfter: 12, canRetry: true, title: 'Too many requests' });
    expect(aiErrorState(serverError('rate', 12)).text).toBe('Too many assistant requests. Try again in 12 seconds.');
    expect(aiErrorState(serverError('rate', 99999)).retryAfter).toBe(60);
    expect(aiErrorState(serverError('rate', -5)).retryAfter).toBe(0);
    expect(aiErrorState(serverError('rate', '<b>x</b>')).retryAfter).toBe(0);
    expect(aiErrorState(serverError('budget'))).toMatchObject({ kind: 'budget', canRetry: false, title: 'AI budget used up', retryAfter: 0 });
    expect(aiErrorState(serverError('unavailable'))).toMatchObject({ kind: 'unavailable', canRetry: false });
    expect(aiErrorState(serverError('off'))).toMatchObject({ kind: 'off', canRetry: false });
    expect(aiErrorState(serverError('failed'))).toMatchObject({ kind: 'failed', canRetry: true });
    // a word that is not on the list, a missing context, a plain Error: the generic failure, the text is never markup
    expect(aiErrorState(serverError('<img src=x onerror=1>')).kind).toBe('failed');
    expect(aiErrorState(new RPCError('x')).kind).toBe('failed');
    expect(String(aiErrorState(new Error('leak ' + KEY)).text)).toBe('The assistant request failed. Try again later.');
    // the seconds only ever matter for the rate limit
    expect(aiErrorState(serverError('failed', 30)).retryAfter).toBe(0);
});

test.tags('muk_web_glass_theme_ai');
test('rate limit: the dialog names the cause, counts down and only then enables Retry', async () => {
    await mountWithCleanup(MainComponentsContainer);
    let calls = 0;
    getService('dialog').add(GlassAiResult, {
        title: 'Summary',
        run: async () => {
            calls++;
            if (calls === 1) {
                throw serverError('rate', 3);
            }
            return 'Second answer';
        },
    });
    await animationFrame();
    await animationFrame();
    expect('.o_glass_ai_fail_rate').toHaveCount(1);
    expect('.o_glass_ai_fail_title').toHaveText('Too many requests');
    expect('.o_glass_ai_error').toHaveText('Too many assistant requests. Try again in 3 seconds.');
    expect('.o_glass_ai_regenerate').toHaveProperty('disabled', true);
    expect('.o_glass_ai_regenerate').toHaveText('Retry in 3 s');
    await advanceTime(1000);
    expect('.o_glass_ai_regenerate').toHaveText('Retry in 2 s');
    await advanceTime(2000);
    await animationFrame();
    expect('.o_glass_ai_regenerate').toHaveProperty('disabled', false);
    expect('.o_glass_ai_regenerate').toHaveText('Retry');
    await click('.o_glass_ai_regenerate');
    await animationFrame();
    expect(calls).toBe(2);
    expect('.o_glass_ai_text').toHaveText('Second answer');
    expect('.o_glass_ai_fail').toHaveCount(0);
});

test.tags('muk_web_glass_theme_ai');
test('budget, not set up and turned off have no Retry; a provider failure does (dialog)', async () => {
    await mountWithCleanup(MainComponentsContainer);
    for (const [kind, retry] of [['budget', false], ['unavailable', false], ['off', false], ['failed', true]]) {
        getService('dialog').add(GlassAiResult, {
            title: `Summary ${kind}`,
            run: async () => {
                throw serverError(kind);
            },
        });
        await animationFrame();
        await animationFrame();
        expect(`.o_glass_ai_fail_${kind}`).toHaveCount(1);
        expect('.o_glass_ai_regenerate').toHaveCount(retry ? 1 : 0);
        expect('.o_glass_ai_fail .fa').toHaveCount(1);
        await click('.o_glass_ai_close');
        await animationFrame();
    }
});

test.tags('muk_web_glass_theme_ai');
test('a failed search is a toast titled with its cause and a Retry button that asks again', async () => {
    setGlass();
    const notes = [];
    mockService('notification', { add: (message, options) => notes.push([String(message), options]) });
    let calls = 0;
    onRpc('glass.ai', 'search_domain', () => {
        calls++;
        throw serverError('failed');
    });
    await mountView({ type: 'list', resModel: 'gai.partner' });
    await click('.o_searchview_input');
    await edit('anything');
    await animationFrame();
    await click('.o_glass_ai_chip');
    await animationFrame();
    expect(notes).toHaveLength(1);
    expect(notes[0][1].title).toBe('The assistant could not answer');
    expect(notes[0][1].buttons).toHaveLength(1);
    expect(notes[0][1].buttons[0].name).toBe('Retry');
    notes[0][1].buttons[0].onClick();
    await animationFrame();
    expect(calls).toBe(2);
});

test.tags('muk_web_glass_theme_ai');
test('a budget refusal toast has no Retry button', async () => {
    setGlass();
    const notes = [];
    mockService('notification', { add: (message, options) => notes.push([String(message), options]) });
    onRpc('glass.ai', 'search_domain', () => {
        throw serverError('budget');
    });
    await mountView({ type: 'list', resModel: 'gai.partner' });
    await click('.o_searchview_input');
    await edit('anything');
    await animationFrame();
    await click('.o_glass_ai_chip');
    await animationFrame();
    expect(notes[0][1].title).toBe('AI budget used up');
    expect(notes[0][1].buttons).toBe(undefined);
});

test.tags('muk_web_glass_theme_ai');
test('the AI tab marks a ready provider and says the key belongs to the MuK AI provider (BL-101)', async () => {
    await openTab();
    expect('.o_glass_ai_tab .o_glass_drawer_hint:first').toHaveText(/MuK AI's own provider record/);
    expect('.o_glass_chip_btn .fa-check').not.toHaveCount(0);
    expect(queryAllTexts('.o_glass_toggle_text .o_glass_drawer_hint')[1]).toBe('Describe a filter in plain words; AI builds the filter.');
});

// ----------------------------------------------------------------------
// W17: AI states that read ambiguously, the reply draft, the live region
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme_ai');
test('the search chip tells "not set up", "type first" and "ready" apart (W17)', () => {
    patchTranslations();
    const title = (fake) => String(Object.getOwnPropertyDescriptor(SearchBar.prototype, 'glassAiTitle').get.call(fake));
    const idle = (fake) => Object.getOwnPropertyDescriptor(SearchBar.prototype, 'glassAiIdle').get.call(fake);
    const none = { glassAiReady: false, state: { query: '' } };
    const empty = { glassAiReady: true, state: { query: '  ' } };
    const typed = { glassAiReady: true, state: { query: 'customers in Vienna' } };
    expect(title(none)).toMatch(/not set up yet/);
    expect(title(empty)).toMatch(/Type what you are looking for/);
    expect(title(typed)).toMatch(/Turn this text into a filter/);
    expect([idle(none), idle(empty), idle(typed)]).toEqual([false, true, false]);
});

test.tags('muk_web_glass_theme_ai');
test('the Discuss reply draft is shown muted without a provider, spins while it waits and cannot be clicked twice (W17)', () => {
    const action = registry.category('mail.composer/actions').get('glass-ai-draft');
    const composer = { message: null, targetThread: { model: 'discuss.channel' } };
    setGlass({ ai_ready: false });
    expect(action.condition({ composer })).toBe(true); // used to vanish without a provider
    expect(action.btnClass()).toBe('o_glass_ai_unavailable');
    setGlass();
    expect(action.btnClass()).toBe('');
    setGlass({ ai_discuss: false });
    expect(action.condition({ composer })).toBe(false);
    const idleOwner = { glassAiState: { busy: false } };
    const busyOwner = { glassAiState: { busy: true } };
    expect(action.icon({ owner: idleOwner })).toBe('fa fa-magic');
    expect(action.icon({ owner: busyOwner })).toInclude('fa-spin');
    expect(action.disabledCondition({ owner: idleOwner })).toBe(false);
    expect(action.disabledCondition({ owner: busyOwner })).toBe(true);
});

test.tags('muk_web_glass_theme_ai');
test('the answer arrives in the live region that announced the waiting text (W17)', async () => {
    await mountWithCleanup(MainComponentsContainer);
    getService('dialog').add(GlassAiResult, { title: 'Summary', run: async () => 'The answer.' });
    await animationFrame();
    await animationFrame();
    expect('.o_glass_ai_live').toHaveCount(1);
    expect('.o_glass_ai_live').toHaveAttribute('role', 'status');
    expect('.o_glass_ai_live .o_glass_ai_text').toHaveText('The answer.');
    expect('.o_glass_ai_fail').toHaveCount(0);
});
