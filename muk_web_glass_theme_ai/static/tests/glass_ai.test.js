import { describe, expect, test } from '@odoo/hoot';
import { click, edit, queryAll, queryAllTexts, queryFirst, waitFor } from '@odoo/hoot-dom';
import { animationFrame } from '@odoo/hoot-mock';
import { reactive } from '@odoo/owl';

import { RPCError } from '@web/core/network/rpc';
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

import { AI_FLAGS, aiErrorMessage, glassAiOn } from '@muk_web_glass_theme_ai/ai';
import { GlassAiTab, aiRows, keyInvalid } from '@muk_web_glass_theme_ai/ai_tab';
import '@muk_web_glass_theme_ai/chatter_summary';
import { insertDraft } from '@muk_web_glass_theme_ai/discuss_draft';
import { GlassAiResult } from '@muk_web_glass_theme_ai/result_dialog';
import '@muk_web_glass_theme_ai/search_ai';
import { GlassAiButton } from '@muk_web_glass_theme_ai/systray';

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
test('error texts are the server message or a fixed text, never an object', () => {
    patchTranslations();
    const error = new RPCError('x');
    error.data = { message: 'Too many assistant requests. Wait a minute and try again.' };
    expect(aiErrorMessage(error)).toBe('Too many assistant requests. Wait a minute and try again.');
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
    await mountWithCleanup(GlassAiButton);
    expect('.o_glass_ai_button').toHaveCount(1);
    await click('.o_glass_ai_button');
    expect(actions).toEqual(['muk_ai.action_ai_chat']);
});

test.tags('muk_web_glass_theme_ai');
test('the top-bar button is absent when the switch is off or no provider is ready', async () => {
    setGlass({ ai_top: false });
    await mountWithCleanup(GlassAiButton);
    expect('.o_glass_ai_button').toHaveCount(0);
});

test.tags('muk_web_glass_theme_ai');
test('the top-bar button is absent without a provider', async () => {
    setGlass({ ai_ready: false });
    await mountWithCleanup(GlassAiButton);
    expect('.o_glass_ai_button').toHaveCount(0);
});

// ----------------------------------------------------------------------
// Result dialog
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme_ai');
test('the result is escaped text with an AI-generated label', async () => {
    await mountWithCleanup(MainComponentsContainer);
    getService('dialog').add(GlassAiResult, { title: 'Summary', text: EVIL });
    await animationFrame();
    expect('.o_glass_ai_badge').toHaveText(/AI-generated/);
    expect('.o_glass_ai_text').toHaveText(EVIL);
    expect(queryAll('.o_glass_ai_result img').length).toBe(0);
    expect(window.__glassAiPwn).toBe(undefined);
    expect(queryFirst('.o_glass_ai_result').innerHTML).not.toInclude('<img');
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

async function openTab(values = {}) {
    const merged = reactive({ ai_top: true, ai_search: true, ai_chatter: true, ai_discuss: false, ai_provider_id: null, ai_api_key: null, ...values });
    onRpc('res.company', 'glass_ai_settings', () => SETTINGS);
    const component = await mountWithCleanup(GlassAiTab, { props: { values: merged, company: { id: 1, name: 'Acme' } } });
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
        'Summarise in the chatter',
        'Draft replies in Discuss',
    ]);
    expect('#o_glass_toggle_ai_top').toBeChecked();
    expect('#o_glass_toggle_ai_discuss').not.toBeChecked();
    expect(queryAllTexts('.o_glass_chip_btn')).toEqual(['OpenAI', 'Anthropic']);
    expect('[data-option="ai_provider:5"]').toHaveClass('selected');
    expect('#o_glass_ai_api_key').toHaveAttribute('type', 'password');
    expect('#o_glass_ai_api_key').toHaveValue('');
    expect('.o_glass_ai_status').toHaveText('A key is stored.');
    expect(document.body.innerHTML).not.toInclude(KEY);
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
    await openFormView('res.partner', partnerId);
    await contains('.o_glass_ai_summarise').click();
    await animationFrame();
    expect(calls).toEqual([['res.partner', partnerId]]);
    expect('.o_glass_ai_badge').toHaveCount(1);
    expect('.o_glass_ai_text').toHaveText(EVIL);
    expect(queryAll('.modal img').length).toBe(0);
    expect(window.__glassAiPwn).toBe(undefined);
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
