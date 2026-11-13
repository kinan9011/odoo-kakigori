import { afterEach, beforeEach, describe, expect, test } from '@odoo/hoot';
import { click, edit, press, queryAll, queryAllTexts, queryFirst } from '@odoo/hoot-dom';
import { animationFrame } from '@odoo/hoot-mock';

import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { MainComponentsContainer } from '@web/core/main_components_container';

import {
    getMockEnv,
    getService,
    makeServerError,
    mountWithCleanup,
    onRpc,
    patchWithCleanup,
} from '@web/../tests/web_test_helpers';

import { defineMailModels } from '@mail/../tests/mail_test_helpers';

import {
    ThemeDrawer,
    GlassThemeButton,
    GlassThemeSettings,
} from '@muk_web_glass_theme/webclient/drawer/theme_drawer';
import {
    ATTRS,
    DEFAULTS,
    PRESETS,
    SAVE_KEYS,
    applyPreview,
    pickOptions,
    presetValues,
    toServerVals,
} from '@muk_web_glass_theme/webclient/drawer/options';
import { shellState } from '@muk_web_glass_theme/webclient/shell/utils';

describe.current.tags('desktop');
defineMailModels();

const EVIL = '<img src=x onerror="window.__glassPwn=1">';
const ROOT = document.documentElement;
const STORED = {
    ...DEFAULTS,
    variant: 'clear',
    menu: 'sidebar',
    accent_template: 'ocean',
};

let company;
let saved;
let attrBackup;

function setAdmin(isSystem = true) {
    company = { id: 7, name: 'Acme <b>Ltd</b>', glass: { ...STORED } };
    patchWithCleanup(user, {
        isSystem,
        get activeCompany() {
            return company;
        },
    });
}

function dataset() {
    return Object.fromEntries(Object.values(ATTRS).map((key) => [key, ROOT.dataset[key]]));
}

beforeEach(() => {
    saved = [];
    attrBackup = {
        dataset: dataset(),
        light: ROOT.style.getPropertyValue('--glass-acc-light'),
        shell: shellState.menuLayout,
    };
    // the page the admin sees when the drawer opens: the stored options
    applyPreview(ROOT, STORED);
    ROOT.style.removeProperty('--glass-acc-light');
    ROOT.style.removeProperty('--glass-acc-dark');
    delete window.__glassPwn;
});

afterEach(() => {
    for (const [key, value] of Object.entries(attrBackup.dataset)) {
        if (value === undefined) {
            delete ROOT.dataset[key];
        } else {
            ROOT.dataset[key] = value;
        }
    }
    ROOT.style.removeProperty('--glass-acc-light');
    ROOT.style.removeProperty('--glass-acc-dark');
    ROOT.style.removeProperty('--glass-acc-fg-light');
    ROOT.style.removeProperty('--glass-acc-fg-dark');
    shellState.menuLayout = attrBackup.shell;
});

async function openDrawer() {
    setAdmin(true);
    await mountWithCleanup(MainComponentsContainer);
    expect(getService('glass_theme_drawer').open()).toBe(true);
    await animationFrame();
}

function onSave(result) {
    onRpc('res.company', 'glass_save_options', ({ args }) => {
        saved.push(args);
        return typeof result === 'function' ? result(args) : result;
    });
}

async function tap(selector) {
    await click(selector);
    await animationFrame();
}

function expectAttrs(expected) {
    const current = dataset();
    for (const [key, value] of Object.entries(expected)) {
        expect(current[key]).toBe(value);
    }
}

function tile(option) {
    return `.o_glass_drawer [data-option="${option}"]`;
}

// ----------------------------------------------------------------------
// Pure helpers
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme');
test('toServerVals sends only whitelisted keys, prefixed, with empty accents as false', () => {
    const vals = toServerVals({ ...DEFAULTS, evil: 1, name: 'x', 'glass_foo': 1 });
    expect(Object.keys(vals)).toEqual(SAVE_KEYS.map((key) => `glass_${key}`));
    expect(vals.glass_accent_custom_light).toBe(false);
    expect('name' in vals).toBe(false);
});

test.tags('muk_web_glass_theme');
test('pickOptions drops unknown keys and normalizes missing accents', () => {
    const picked = pickOptions({ variant: 'aurora', accent_custom_light: false, evil: 'x' });
    expect(picked.variant).toBe('aurora');
    expect(picked.accent_custom_light).toBe('');
    expect('evil' in picked).toBe(false);
    expect(pickOptions(undefined)).toEqual(DEFAULTS);
});

test.tags('muk_web_glass_theme');
test('applyPreview skips values that are not on the allowlists', () => {
    const before = dataset();
    applyPreview(ROOT, {
        variant: '"><script>',
        menu: 'nope',
        topbar: 5,
        font_size: 99,
        accent_template: 'url(x)',
        accent_custom_light: '#fff;}body{display:none}',
    });
    expect(dataset()).toEqual(before);
    expect(ROOT.style.getPropertyValue('--glass-acc-light')).toBe('');
});

test.tags('muk_web_glass_theme');
test('applyPreview sets the attributes, the custom accent and the live menu layout', () => {
    applyPreview(ROOT, { ...presetValues('aurora'), accent_custom_light: '#123456', font_size: 15 });
    expect(ROOT.dataset.glassVariant).toBe('aurora');
    expect(ROOT.dataset.glassMenu).toBe('iconbar');
    expect(ROOT.dataset.glassFontSize).toBe('15');
    expect(ROOT.style.getPropertyValue('--glass-acc-light')).toBe('#123456');
    expect(shellState.menuLayout).toBe('iconbar');
});

test.tags('muk_web_glass_theme');
test('presets cover every variant and reset values are defaults plus the preset', () => {
    for (const variant of Object.keys(PRESETS)) {
        expect(presetValues(variant)).toEqual({ ...DEFAULTS, variant, ...PRESETS[variant] });
    }
    expect(presetValues('does-not-exist').variant).toBe('clear');
});

// ----------------------------------------------------------------------
// Entry points
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme');
test('systray button opens the drawer for an administrator', async () => {
    setAdmin(true);
    await mountWithCleanup(MainComponentsContainer);
    await mountWithCleanup(GlassThemeButton);
    expect('.o_glass_theme_btn').toHaveAttribute('aria-label');
    expect('.o_glass_drawer').toHaveCount(0);
    await tap('.o_glass_theme_btn');
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(1);
    await tap('.o_glass_theme_btn'); // a second drawer never opens
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(1);
});

test.tags('muk_web_glass_theme');
test('user menu item opens the drawer for an administrator', async () => {
    setAdmin(true);
    await mountWithCleanup(MainComponentsContainer);
    const item = registry.category('user_menuitems').get('glass_theme_settings')(getMockEnv());
    expect(item.hide).toBe(false);
    expect(item.type).toBe('item');
    item.callback();
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(1);
});

test.tags('muk_web_glass_theme');
test('non administrators see no entry point and cannot open the drawer', async () => {
    setAdmin(false);
    await mountWithCleanup(MainComponentsContainer);
    const systray = registry.category('systray').get('muk_web_glass_theme.theme');
    expect(systray.isDisplayed()).toBe(false);
    const item = registry.category('user_menuitems').get('glass_theme_settings')({});
    expect(item.hide).toBe(true);
    expect(getService('glass_theme_drawer').open()).toBe(false);
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(0);
});

test.tags('muk_web_glass_theme');
test('the settings card opens the drawer and the widget is registered', async () => {
    setAdmin(true);
    expect(registry.category('view_widgets').contains('glass_theme_settings')).toBe(true);
    await mountWithCleanup(MainComponentsContainer);
    await mountWithCleanup(GlassThemeSettings, {
        props: { record: { resId: 1, fields: {}, activeFields: {} }, readonly: false },
    });
    expect('.o_glass_theme_card').toHaveCount(1);
    await tap('.o_glass_theme_open');
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(1);
});

// ----------------------------------------------------------------------
// Dialog behaviour
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme');
test('the drawer is a modal dialog with the focus inside, Escape closes and reverts', async () => {
    await openDrawer();
    expect('.o_glass_drawer').toHaveAttribute('role', 'dialog');
    expect('.o_glass_drawer').toHaveAttribute('aria-modal', 'true');
    expect('.o_glass_drawer').toHaveAttribute('aria-labelledby', 'o_glass_drawer_title');
    expect('#o_glass_drawer_title').toHaveText('Theme Settings');
    expect(queryFirst('.o_glass_drawer').contains(document.activeElement)).toBe(true);
    expect('.o_glass_drawer_sub').toHaveText('Changes show live. Save applies them for all users of Acme <b>Ltd</b>.');
    await tap(tile('variant:graphite'));
    expect(ROOT.dataset.glassVariant).toBe('graphite');
    await press('Escape');
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(0);
    expect(ROOT.dataset.glassVariant).toBe('clear');
    expect(saved).toHaveLength(0);
});

test.tags('muk_web_glass_theme');
test('Tab stays inside the drawer', async () => {
    await openDrawer();
    queryAll('.o_glass_drawer button, .o_glass_drawer input').at(-1).focus();
    const focusable = queryAll('.o_glass_drawer button:not([disabled]), .o_glass_drawer input');
    focusable.at(-1).focus();
    await press('Tab');
    expect(queryFirst('.o_glass_drawer').contains(document.activeElement)).toBe(true);
});

test.tags('muk_web_glass_theme');
test('tabs: ARIA tablist, six tabs, arrow keys move between them', async () => {
    await openDrawer();
    expect('.o_glass_drawer_tabs').toHaveAttribute('role', 'tablist');
    expect(queryAllTexts('.o_glass_drawer_tab')).toEqual([
        'Style',
        'Colours',
        'Fonts',
        'Branding',
        'Login',
        'Progressive Web App',
    ]);
    expect('#o_glass_tab_style').toHaveAttribute('aria-selected', 'true');
    queryFirst('#o_glass_tab_style').focus();
    await press('ArrowRight');
    expect('#o_glass_tab_colours').toBeFocused();
    await press('Enter');
    await animationFrame();
    expect('#o_glass_tab_colours').toHaveAttribute('aria-selected', 'true');
    expect('.o_glass_swatch').toHaveCount(16);
});

// ----------------------------------------------------------------------
// Live preview
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme');
test('Style tab: nine sections of tiles, selection chip and five toggles', async () => {
    await openDrawer();
    expect('.o_glass_drawer_section').toHaveCount(9);
    expect('.o_glass_tile .o_glass_wire').toHaveCount(3 + 3 + 3 + 4 + 4 + 4 + 4 + 3 + 5);
    expect('.o_glass_tile img').toHaveCount(0);
    expect(tile('variant:clear')).toHaveAttribute('aria-pressed', 'true');
    expect(tile('variant:aurora')).toHaveAttribute('aria-pressed', 'false');
    expect('.o_glass_toggle input[role=switch]').toHaveCount(5);
});

test.tags('muk_web_glass_theme');
test('a layout tile previews the whole preset live, including the menu layout', async () => {
    await openDrawer();
    await tap(tile('variant:aurora'));
    expectAttrs({
        glassVariant: 'aurora',
        glassMenu: 'iconbar',
        glassTopbar: 'pill',
        glassTabs: 'pills',
        glassButtons: 'pill',
        glassCheckbox: 'circle',
        glassRadio: 'ring',
        glassField: 'outlined',
        glassAccent: 'royal',
    });
    expect(shellState.menuLayout).toBe('iconbar');
    expect(tile('variant:aurora')).toHaveAttribute('aria-pressed', 'true');
    expect(tile('menu:iconbar')).toHaveAttribute('aria-pressed', 'true');
    await tap(tile('buttons:soft'));
    await tap(tile('popup_anim:slide-up'));
    expect(ROOT.dataset.glassButtons).toBe('soft');
    expect(ROOT.dataset.glassPopupAnim).toBe('slide-up');
    expect(saved).toHaveLength(0);
});

test.tags('muk_web_glass_theme');
test('Colours tab: template and custom hex preview with live validation', async () => {
    await openDrawer();
    await tap('#o_glass_tab_colours');
    await tap(tile('accent_template:forest'));
    expect(ROOT.dataset.glassAccent).toBe('forest');
    expect(tile('accent_template:forest')).toHaveAttribute('aria-pressed', 'true');
    expect('.o_glass_chip').toHaveCount(0);

    await tap('#o_glass_hex_light');
    await edit('#123456');
    await animationFrame();
    expect(ROOT.style.getPropertyValue('--glass-acc-light')).toBe('#123456');
    expect('.o_glass_chip').toHaveText('In use');
    expect(tile('accent_template:forest')).toHaveAttribute('aria-pressed', 'false');
    expect('#o_glass_hex_light').toHaveAttribute('aria-invalid', 'false');

    await tap('#o_glass_hex_dark');
    await edit('#12');
    await animationFrame();
    expect('#o_glass_hex_dark').toHaveAttribute('aria-invalid', 'true');
    expect('.o_glass_hex_error').toHaveCount(1);
    expect('.o_glass_drawer_save').toHaveProperty('disabled', true);
    expect(ROOT.style.getPropertyValue('--glass-acc-dark')).toBe('');

    await edit('#fff;}body{display:none}');
    await animationFrame();
    expect(ROOT.style.getPropertyValue('--glass-acc-dark')).toBe('');

    await edit('#abc');
    await animationFrame();
    expect(ROOT.style.getPropertyValue('--glass-acc-dark')).toBe('#abc');
    expect('.o_glass_hex_error').toHaveCount(0);
    expect('.o_glass_drawer_save').toHaveProperty('disabled', false);

    await tap(tile('accent_template:sunset')); // back to a template drops both custom colours
    expect(ROOT.style.getPropertyValue('--glass-acc-light')).toBe('');
    expect(ROOT.style.getPropertyValue('--glass-acc-dark')).toBe('');
    expect('#o_glass_hex_light').toHaveValue('');
});

test.tags('muk_web_glass_theme');
test('Fonts tab: size scale only, previews the size attribute', async () => {
    await openDrawer();
    await tap('#o_glass_tab_fonts');
    expect('.o_glass_size').toHaveCount(5);
    expect(queryAllTexts('.o_glass_size')).toEqual(['Default', '12 px', '14 px', '15 px', '16 px']);
    expect(tile('font_size:13')).toHaveAttribute('aria-pressed', 'true');
    await tap(tile('font_size:15'));
    expect(ROOT.dataset.glassFontSize).toBe('15');
    expect('.o_glass_drawer_body input').toHaveCount(0); // no family picker, no external font loader
});

test.tags('muk_web_glass_theme');
test('Branding, Login and PWA are disabled placeholders without any control', async () => {
    await openDrawer();
    for (const tab of ['branding', 'login', 'pwa']) {
        await tap(`#o_glass_tab_${tab}`);
        expect('.o_glass_placeholder').toHaveCount(1);
        expect('.o_glass_placeholder').toHaveAttribute('aria-disabled', 'true');
        expect('.o_glass_drawer_body input, .o_glass_drawer_body button, .o_glass_drawer_body select').toHaveCount(0);
    }
});

// ----------------------------------------------------------------------
// Cancel / Reset / Save
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme');
test('Cancel restores the snapshot (attributes, custom accent, menu layout) without a request', async () => {
    await openDrawer();
    await tap(tile('variant:graphite'));
    await tap('#o_glass_tab_colours');
    await tap('#o_glass_hex_light');
    await edit('#654321');
    await animationFrame();
    expect(ROOT.style.getPropertyValue('--glass-acc-light')).toBe('#654321');
    await tap('.o_glass_drawer_cancel');
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(0);
    expectAttrs({ glassVariant: 'clear', glassMenu: 'sidebar', glassAccent: 'ocean' });
    expect(ROOT.style.getPropertyValue('--glass-acc-light')).toBe('');
    expect(shellState.menuLayout).toBe('sidebar');
    expect(company.glass).toEqual(STORED);
    expect(saved).toHaveLength(0);
});

test.tags('muk_web_glass_theme');
test('the close button cancels too', async () => {
    await openDrawer();
    await tap(tile('buttons:square'));
    await tap('.o_glass_drawer_close');
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(0);
    expect(ROOT.dataset.glassButtons).toBe('rounded');
});

test.tags('muk_web_glass_theme');
test('Reset restores defaults plus the preset of the current layout', async () => {
    await openDrawer();
    await tap(tile('variant:graphite'));
    await tap(tile('buttons:soft'));
    await tap(tile('tabs:segmented'));
    await tap('#o_glass_tab_fonts');
    await tap(tile('font_size:16'));
    await tap('#o_glass_tab_colours');
    await tap('#o_glass_hex_light');
    await edit('#654321');
    await animationFrame();
    await tap('.o_glass_drawer_reset');
    await animationFrame();
    expectAttrs({
        glassVariant: 'graphite',
        glassMenu: 'top',
        glassTopbar: 'tiles',
        glassTabs: 'boxed',
        glassButtons: 'square',
        glassAccent: 'emerald',
        glassFontSize: '13',
    });
    expect(ROOT.style.getPropertyValue('--glass-acc-light')).toBe('');
    expect('#o_glass_hex_light').toHaveValue('');
    expect('.o_glass_drawer').toHaveCount(1); // Reset only edits the draft
    expect(saved).toHaveLength(0);
});

test.tags('muk_web_glass_theme');
test('Save sends one whitelisted payload, adopts the answer and closes', async () => {
    onSave((args) => {
        const vals = args[1];
        return Object.fromEntries(Object.entries(vals).map(([k, v]) => [k.slice(6), v || '']));
    });
    await openDrawer();
    await tap(tile('variant:aurora'));
    await tap(tile('radio:segmented'));
    await tap('.o_glass_toggle input[id=o_glass_toggle_bookmarks]');
    await tap('#o_glass_tab_colours');
    await tap('#o_glass_hex_light');
    await edit('#112233');
    await animationFrame();
    await tap('.o_glass_drawer_save');
    await animationFrame();
    expect(saved).toHaveLength(1);
    const [ids, vals] = saved[0];
    expect(ids).toEqual([7]);
    expect(Object.keys(vals)).toEqual(SAVE_KEYS.map((key) => `glass_${key}`));
    const expected = {
        glass_variant: 'aurora',
        glass_menu: 'iconbar',
        glass_radio: 'segmented',
        glass_bookmarks: false,
        glass_accent_custom_light: '#112233',
        glass_accent_custom_dark: false,
        glass_font_size: 13,
    };
    for (const [key, value] of Object.entries(expected)) {
        expect(vals[key]).toBe(value);
    }
    expect('.o_glass_drawer').toHaveCount(0);
    expect(company.glass.variant).toBe('aurora');
    expect(company.glass.accent_custom_light).toBe('#112233');
    expect(ROOT.dataset.glassVariant).toBe('aurora');
    expect(ROOT.style.getPropertyValue('--glass-acc-light')).toBe('#112233');
    expect('.o_notification').toHaveCount(1);
    expect('.o_notification').toHaveText(/Theme saved for all users of Acme <b>Ltd<\/b>\./);
    expect('.o_notification b').toHaveCount(0);
});

test.tags('muk_web_glass_theme');
test('server errors are shown inline as escaped text and the drawer stays open', async () => {
    onRpc('res.company', 'glass_save_options', () => {
        throw makeServerError({ type: 'ValidationError', message: EVIL });
    });
    await openDrawer();
    await tap(tile('variant:graphite'));
    await tap('.o_glass_drawer_save');
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(1);
    expect('.o_glass_drawer_error').toHaveAttribute('role', 'alert');
    expect('.o_glass_drawer_error').toHaveText(EVIL);
    expect('.o_glass_drawer_error img').toHaveCount(0);
    expect(window.__glassPwn).toBe(undefined);
    expect('.o_glass_drawer_save').toHaveProperty('disabled', false);
    expect(ROOT.dataset.glassVariant).toBe('graphite'); // preview kept for a correction
    expect(company.glass).toEqual(STORED);
    await tap(tile('variant:clear')); // editing clears the message
    expect('.o_glass_drawer_error').toHaveCount(0);
});

test.tags('muk_web_glass_theme');
test('Save is blocked while a custom colour is invalid', async () => {
    onSave({});
    await openDrawer();
    await tap('#o_glass_tab_colours');
    await tap('#o_glass_hex_light');
    await edit('nope');
    await animationFrame();
    await tap('.o_glass_drawer_save');
    await animationFrame();
    expect(saved).toHaveLength(0);
    expect('.o_glass_drawer').toHaveCount(1);
});

// ----------------------------------------------------------------------
// Sources
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme');
test('the drawer never touches browser storage', async () => {
    const touched = [];
    for (const name of ['localStorage', 'sessionStorage']) {
        try {
            patchWithCleanup(window[name].constructor.prototype, {
                setItem(...args) {
                    touched.push([name, ...args]);
                },
            });
        } catch {
            // storage unavailable in this runner: nothing can be written either
        }
    }
    onSave({});
    await openDrawer();
    await tap(tile('variant:aurora'));
    await tap('.o_glass_drawer_save');
    await animationFrame();
    // core writes its own cache keys (menus, presence): only theme / drawer keys would be ours
    expect(touched.filter(([, key]) => /glass|theme|drawer|accent|variant/i.test(String(key)))).toEqual([]);
    expect(touched.filter(([name]) => name === 'localStorage')).toEqual([]);
    expect(ThemeDrawer.template).toBe('muk_web_glass_theme.ThemeDrawer');
});

// ----------------------------------------------------------------------
// Review fixes: layout pick keeps unrelated options, teardown reverts an unsaved preview
// ----------------------------------------------------------------------

test.tags('muk_web_glass_theme');
test('picking a layout keeps the popup animation (it belongs to no preset)', async () => {
    await openDrawer();
    await tap(tile('popup_anim:zoom'));
    expect(ROOT.dataset.glassPopupAnim).toBe('zoom');
    await tap(tile('variant:aurora'));
    expect(ROOT.dataset.glassVariant).toBe('aurora');
    expect(ROOT.dataset.glassPopupAnim).toBe('zoom');
});

test.tags('muk_web_glass_theme');
test('closing the drawer by any other way than Save still reverts the unsaved preview', async () => {
    const before = dataset();
    await openDrawer();
    await tap(tile('variant:aurora'));
    await tap('#o_glass_tab_colours');
    await tap('#o_glass_hex_light');
    await edit('#112233');
    await animationFrame();
    expect(ROOT.dataset.glassVariant).toBe('aurora');
    getService('glass_theme_drawer').close(); // not Cancel: the overlay is simply removed
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(0);
    expect(dataset()).toEqual(before);
    expect(ROOT.style.getPropertyValue('--glass-acc-light')).toBe('');
});

test.tags('muk_web_glass_theme');
test('Save stays disabled without an active company', async () => {
    setAdmin(true);
    company = undefined; // e.g. a session whose payload has no glass options
    await mountWithCleanup(MainComponentsContainer);
    expect(getService('glass_theme_drawer').open()).toBe(true);
    await animationFrame();
    expect('.o_glass_drawer_save').toHaveProperty('disabled', true);
});
