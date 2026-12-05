import { Component, xml } from '@odoo/owl';
import { after, afterEach, beforeEach, describe, expect, getFixture, test } from '@odoo/hoot';
import { click, edit, press, queryAll, queryAllTexts, queryFirst, setInputFiles, waitFor } from '@odoo/hoot-dom';
import { Deferred, advanceTime, animationFrame } from '@odoo/hoot-mock';

import { assets } from '@web/core/assets';
import { browser } from '@web/core/browser/browser';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { MainComponentsContainer } from '@web/core/main_components_container';
import { utils as uiUtils } from '@web/core/ui/ui_service';

import {
    getMockEnv,
    getService,
    makeServerError,
    mountWithCleanup,
    onRpc,
    patchWithCleanup,
} from '@web/../tests/web_test_helpers';

import { defineMailModels } from '@mail/../tests/mail_test_helpers';

import { ThemeDrawer } from '@kakigori_theme/webclient/drawer/theme_drawer';
import { GlassThemeButton, GlassThemeSettings } from '@kakigori_theme/webclient/drawer/drawer_service';
import {
    ATTRS,
    DEFAULTS,
    LOGIN_PREVIEW_URL,
    PRESETS,
    SAVE_KEYS,
    applyPreview,
    isHttpsUrl,
    isPlainText,
    pickOptions,
    presetValues,
    toServerVals,
    uploadError,
} from '@kakigori_theme/webclient/drawer/options';
import { shellState } from '@kakigori_theme/webclient/shell/utils';

describe.current.tags('desktop');
defineMailModels();

const EVIL = '<img src=x onerror="window.__glassPwn=1">';
const EVIL_SHORT = '"><img src=x onerror=__p=1>';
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
    ROOT.style.removeProperty('--glass-dash-light');
    ROOT.style.removeProperty('--glass-dash-dark');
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
    ROOT.style.removeProperty('--glass-dash-light');
    ROOT.style.removeProperty('--glass-dash-dark');
    shellState.menuLayout = attrBackup.shell;
});

const SECTION_TABS = {
    shell: 'look', controls: 'look', colors: 'look', fonts: 'look', features: 'features', branding: 'identity', login: 'identity', pwa: 'identity',
};

/** Open a section of the drawer: its primary tab, then its pill when the tab has sections (W14, BL-072). */
async function openSection(id) {
    await tap(`#o_glass_tab_${SECTION_TABS[id]}`);
    await animationFrame();
    if (queryFirst(`.o_glass_drawer_section_btn[data-section="${id}"]`)) {
        await tap(`.o_glass_drawer_section_btn[data-section="${id}"]`);
        await animationFrame();
    }
}

/** One harmless change so Save is enabled (W14, BL-075: Save stays off while nothing changed). */
async function change() {
    await openSection('shell');
    await tap(tile('menu:top'));
}

async function openDrawer(extra = {}) {
    setAdmin(true);
    Object.assign(company.glass, extra);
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

test.tags('kakigori_theme');
test('toServerVals sends only whitelisted keys, prefixed, with empty accents as false', () => {
    const vals = toServerVals({ ...DEFAULTS, evil: 1, name: 'x', 'glass_foo': 1 });
    expect(Object.keys(vals)).toEqual(SAVE_KEYS.map((key) => `glass_${key}`));
    expect(vals.glass_accent_custom_light).toBe(false);
    expect('name' in vals).toBe(false);
});

test.tags('kakigori_theme');
test('pickOptions drops unknown keys and normalizes missing accents', () => {
    const picked = pickOptions({ variant: 'aurora', accent_custom_light: false, evil: 'x' });
    expect(picked.variant).toBe('aurora');
    expect(picked.accent_custom_light).toBe('');
    expect('evil' in picked).toBe(false);
    expect(pickOptions(undefined)).toEqual(DEFAULTS);
});

test.tags('kakigori_theme');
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

test.tags('kakigori_theme');
test('applyPreview sets the attributes, the custom accent and the live menu layout', () => {
    applyPreview(ROOT, { ...presetValues('aurora'), accent_custom_light: '#123456', font_size: 15 });
    expect(ROOT.dataset.glassVariant).toBe('aurora');
    expect(ROOT.dataset.glassMenu).toBe('iconbar');
    expect(ROOT.dataset.glassFontSize).toBe('15');
    expect(ROOT.style.getPropertyValue('--glass-acc-light')).toBe('#123456');
    expect(shellState.menuLayout).toBe('iconbar');
});

test.tags('kakigori_theme');
test('presets cover every variant and reset values are defaults plus the preset', () => {
    for (const variant of Object.keys(PRESETS)) {
        expect(presetValues(variant)).toEqual({ ...DEFAULTS, variant, ...PRESETS[variant] });
    }
    expect(presetValues('does-not-exist').variant).toBe('clear');
});

// ----------------------------------------------------------------------
// Entry points
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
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

test.tags('kakigori_theme');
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

test.tags('kakigori_theme');
test('non administrators see no entry point and cannot open the drawer', async () => {
    setAdmin(false);
    await mountWithCleanup(MainComponentsContainer);
    // the drawer is reached through the Appearance menu: its theme row only shows for administrators
    expect(registry.category('systray').contains('kakigori_theme.theme')).toBe(false);
    const item = registry.category('user_menuitems').get('glass_theme_settings')({});
    expect(item.hide).toBe(true);
    expect(getService('glass_theme_drawer').open()).toBe(false);
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(0);
});

test.tags('kakigori_theme');
test('the settings card opens the drawer and the widget is registered', async () => {
    setAdmin(true);
    expect(registry.category('view_widgets').contains('glass_theme_settings')).toBe(true);
    await mountWithCleanup(MainComponentsContainer);
    await mountWithCleanup(GlassThemeSettings, {
        props: { record: { resId: 1, fields: {}, activeFields: {} }, readonly: false },
    });
    expect('.o_glass_theme_open').toHaveCount(1);
    await tap('.o_glass_theme_open');
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(1);
});

test.tags('kakigori_theme');
test('every Settings row opens the drawer on its own section; an unknown section falls back to the first (BL-078)', async () => {
    setAdmin(true);
    await mountWithCleanup(MainComponentsContainer);
    const expected = { shell: 'look', colors: 'look', fonts: 'look', branding: 'identity', login: 'identity', pwa: 'identity' };
    for (const [section, tab] of Object.entries(expected)) {
        expect(getService('glass_theme_drawer').open({ section })).toBe(true);
        await animationFrame();
        expect(`#o_glass_tab_${tab}`).toHaveAttribute('aria-selected', 'true');
        expect(`.o_glass_drawer_section_btn[data-section="${section}"]`).toHaveAttribute('aria-pressed', 'true');
        getService('glass_theme_drawer').close();
        await animationFrame();
    }
    expect(getService('glass_theme_drawer').open({ section: '"><img src=x onerror=__p=1>' })).toBe(true);
    await animationFrame();
    expect('#o_glass_tab_look').toHaveAttribute('aria-selected', 'true');
    expect('.o_glass_drawer_section_btn[data-section="shell"]').toHaveAttribute('aria-pressed', 'true');
    expect('.o_glass_drawer img').toHaveCount(0);
});

// ----------------------------------------------------------------------
// Dialog behaviour
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('the drawer is a modal dialog with the focus inside, Escape closes and reverts', async () => {
    await openDrawer();
    expect('.o_glass_drawer').toHaveAttribute('role', 'dialog');
    // useActiveElement traps Tab and switches page hotkeys off at every width: the drawer is modal for assistive technology too
    expect('.o_glass_drawer').toHaveAttribute('aria-modal', 'true');
    expect('.o_glass_drawer').toHaveAttribute('aria-labelledby', 'o_glass_drawer_title');
    expect('#o_glass_drawer_title').toHaveText('Theme settings');
    expect(queryFirst('.o_glass_drawer').contains(document.activeElement)).toBe(true);
    expect('.o_glass_drawer_sub').toHaveText('Changes show live. Save applies them for all users of Acme <b>Ltd</b>.');
    await tap(tile('variant:graphite'));
    expect(ROOT.dataset.glassVariant).toBe('graphite');
    await press('Escape');
    await animationFrame();
    expect('.modal').toHaveCount(1); // W17: a pending change is asked about first
    await tap('.modal-footer .btn-danger');
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(0);
    expect(ROOT.dataset.glassVariant).toBe('clear');
    expect(saved).toHaveLength(0);
});

test.tags('kakigori_theme');
test('below 768 the drawer is a modal sheet (aria-modal)', async () => {
    patchWithCleanup(uiUtils, { isSmall: () => true });
    await openDrawer();
    expect('.o_glass_drawer').toHaveAttribute('aria-modal', 'true');
});

test.tags('kakigori_theme');
test('only the selected tab points at a panel (no dangling aria-controls)', async () => {
    await openDrawer();
    expect('.o_glass_drawer_tab[aria-controls]').toHaveCount(1);
    expect('#o_glass_tab_look').toHaveAttribute('aria-controls', 'o_glass_panel_look');
    expect('#o_glass_panel_look').toHaveCount(1);
    expect('#o_glass_tab_features').not.toHaveAttribute('aria-controls');
    queryFirst('#o_glass_tab_look').focus();
    await press('ArrowRight');
    await press('Enter');
    await animationFrame();
    expect('.o_glass_drawer_tab[aria-controls]').toHaveCount(1);
    expect('#o_glass_tab_features').toHaveAttribute('aria-controls', 'o_glass_panel_features');
    expect('#o_glass_panel_features').toHaveCount(1);
});

test.tags('kakigori_theme');
test('focus goes back to the opener after Escape and Cancel, also when the opener never took focus', async () => {
    setAdmin(true);
    // a click that did not focus the button (synthetic / touch): focus is on <body> when the drawer opens
    const opener = document.createElement('button');
    opener.className = 'o_glass_theme_btn';
    getFixture().append(opener);
    document.activeElement?.blur?.();
    await mountWithCleanup(MainComponentsContainer);
    expect(getService('glass_theme_drawer').open()).toBe(true);
    await animationFrame();
    await press('Escape');
    await animationFrame();
    await advanceTime(50);
    expect('.o_glass_drawer').toHaveCount(0);
    expect(opener).toBeFocused();
    opener.blur();
    expect(getService('glass_theme_drawer').open()).toBe(true);
    await animationFrame();
    await click('.o_glass_drawer_cancel');
    await animationFrame();
    await advanceTime(50);
    expect(opener).toBeFocused();
});

test.tags('kakigori_theme');
test('Tab stays inside the drawer', async () => {
    await openDrawer();
    queryAll('.o_glass_drawer button, .o_glass_drawer input').at(-1).focus();
    const focusable = queryAll('.o_glass_drawer button:not([disabled]), .o_glass_drawer input');
    focusable.at(-1).focus();
    await press('Tab');
    expect(queryFirst('.o_glass_drawer').contains(document.activeElement)).toBe(true);
});

test.tags('kakigori_theme');
test('tabs: three primary tabs in one row, arrow order equals visual order, sections on a second row (BL-072)', async () => {
    await openDrawer();
    expect('.o_glass_drawer_tabs').toHaveAttribute('role', 'tablist');
    expect(queryAllTexts('.o_glass_drawer_tab')).toEqual(['Look', 'Features', 'Identity']);
    // one row: every tab has the same top, and no tab spans columns
    const tops = queryAll('.o_glass_drawer_tab').map((el) => Math.round(el.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
    expect(queryAll('.o_glass_drawer_tab').every((el) => !el.getAttribute('style'))).toBe(true);
    expect('#o_glass_tab_look').toHaveAttribute('aria-selected', 'true');
    expect(queryAllTexts('.o_glass_drawer_section_btn')).toEqual(['Shell', 'Controls', 'Colors', 'Fonts']);
    queryFirst('#o_glass_tab_look').focus();
    await press('ArrowRight');
    expect('#o_glass_tab_features').toBeFocused();
    await press('ArrowRight');
    expect('#o_glass_tab_identity').toBeFocused();
    await press('Enter');
    await animationFrame();
    expect('#o_glass_tab_identity').toHaveAttribute('aria-selected', 'true');
    expect(queryAllTexts('.o_glass_drawer_section_btn')).toEqual(['Branding', 'Login page', 'App install']);
});

test.tags('kakigori_theme');
test('the footer counts unsaved changes; Save is off with none and Reset names what it resets (BL-075)', async () => {
    await openDrawer();
    expect('.o_glass_drawer_dirty').toHaveText('No changes');
    expect('.o_glass_drawer_save').toHaveProperty('disabled', true);
    expect('.o_glass_drawer_reset').toHaveText('Reset to Clear defaults');
    await tap(tile('menu:top'));
    expect('.o_glass_drawer_dirty').toHaveText('1 unsaved change');
    expect('.o_glass_drawer_save').toHaveProperty('disabled', false);
    await openSection('controls');
    await tap(tile('buttons:soft'));
    expect('.o_glass_drawer_dirty').toHaveText('2 unsaved changes');
    await tap(tile('buttons:rounded'));
    expect('.o_glass_drawer_dirty').toHaveText('1 unsaved change');
    await openSection('shell');
    await tap(tile('variant:aurora'));
    expect('.o_glass_drawer_reset').toHaveText('Reset to Aurora defaults');
});

// ----------------------------------------------------------------------
// Live preview
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('Look tab: shell and controls hold the nine sections of tiles; the five switches are on the Features tab', async () => {
    await openDrawer();
    expect('.o_glass_drawer_section').toHaveCount(3);
    expect('.o_glass_tile .o_glass_wire').toHaveCount(3 + 3 + 3);
    expect('.o_glass_tile img').toHaveCount(0);
    expect(tile('variant:clear')).toHaveAttribute('aria-pressed', 'true');
    expect(tile('variant:aurora')).toHaveAttribute('aria-pressed', 'false');
    expect('.o_glass_toggle input[role=switch]').toHaveCount(0);
    await openSection('controls');
    expect('.o_glass_drawer_section').toHaveCount(6);
    expect('.o_glass_tile .o_glass_wire').toHaveCount(4 + 4 + 4 + 4 + 3 + 5);
    await openSection('features');
    expect('.o_glass_toggle input[role=switch]').toHaveCount(5);
    expect('.o_glass_tile').toHaveCount(0);
});

test.tags('kakigori_theme');
test('a layout tile previews the whole preset live, including the menu layout', async () => {
    await openDrawer();
    await tap(tile('variant:aurora'));
    await openSection('controls');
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
    await openSection('shell');
    expect(tile('variant:aurora')).toHaveAttribute('aria-pressed', 'true');
    expect(tile('menu:iconbar')).toHaveAttribute('aria-pressed', 'true');
    await openSection('controls');
    await tap(tile('buttons:soft'));
    await tap(tile('popup_anim:slide-up'));
    expect(ROOT.dataset.glassButtons).toBe('soft');
    expect(ROOT.dataset.glassPopupAnim).toBe('slide-up');
    expect(saved).toHaveLength(0);
});

test.tags('kakigori_theme');
test('Colours tab: a pale or very dark custom accent shows an error and blocks Save', async () => {
    await openDrawer();
    await openSection('colors');
    await tap('#o_glass_hex_light');
    await edit('#ffee00');
    await animationFrame();
    expect('#o_glass_hex_light').toHaveAttribute('aria-invalid', 'true');
    expect('.o_glass_hex_error').toHaveCount(1);
    expect('.o_glass_hex_error').toHaveText(/too light/);
    expect('.o_glass_drawer_save').toHaveProperty('disabled', true);

    await edit('#123456');
    await animationFrame();
    expect('.o_glass_hex_error').toHaveCount(0);
    expect('.o_glass_drawer_save').toHaveProperty('disabled', false);

    await tap('#o_glass_hex_dark');
    await edit('#101010');
    await animationFrame();
    expect('.o_glass_hex_error').toHaveText(/too dark/);
    expect('.o_glass_drawer_save').toHaveProperty('disabled', true);

    await edit('#aabbff');
    await animationFrame();
    expect('.o_glass_hex_error').toHaveCount(0);
    expect('.o_glass_drawer_save').toHaveProperty('disabled', false);
});

test.tags('kakigori_theme');
test('Colours tab: the dashboard colour previews clamped per mode, validates the format and survives templates', async () => {
    await openDrawer();
    await openSection('colors');
    expect('#o_glass_hex_dash').toHaveCount(1);
    await tap('#o_glass_hex_dash');
    await edit('#12');
    await animationFrame();
    expect('#o_glass_hex_dash').toHaveAttribute('aria-invalid', 'true');
    expect('.o_glass_hex_error').toHaveText(/hex color/);
    expect('.o_glass_drawer_save').toHaveProperty('disabled', true);
    expect(ROOT.style.getPropertyValue('--glass-dash-light')).toBe('');
    await edit('#fff;}body{display:none}');
    await animationFrame();
    expect(ROOT.style.getPropertyValue('--glass-dash-light')).toBe('');
    // a pale colour is not an error (one value serves both modes): it is shown per mode in a readable shade
    await edit('#ffee00');
    await animationFrame();
    expect('.o_glass_hex_error').toHaveCount(0);
    expect('.o_glass_drawer_save').toHaveProperty('disabled', false);
    expect(ROOT.style.getPropertyValue('--glass-dash-light')).toBe('#5e5700');
    expect(ROOT.style.getPropertyValue('--glass-dash-dark')).toBe('#ffee00');
    expect('.o_glass_dash_colour .o_glass_chip').toHaveText('In use');
    // it is its own option: a template does not drop it, "Follow the accent" does
    await tap(tile('accent_template:forest'));
    expect(ROOT.style.getPropertyValue('--glass-dash-dark')).toBe('#ffee00');
    await tap('.o_glass_dash_clear');
    expect(ROOT.style.getPropertyValue('--glass-dash-light')).toBe('');
    expect('#o_glass_hex_dash').toHaveValue('');
});

test.tags('kakigori_theme');
test('Save sends the dashboard colour and adopts the answer', async () => {
    onSave((args) => Object.fromEntries(Object.entries(args[1]).map(([k, v]) => [k.slice(6), v || ''])));
    await openDrawer({ accent_custom_dash: '#123456' });
    await openSection('colors');
    expect('#o_glass_hex_dash').toHaveValue('#123456');
    await tap('#o_glass_hex_dash');
    await edit('#7c2d12');
    await animationFrame();
    await tap('.o_glass_drawer_save');
    await animationFrame();
    expect(saved).toHaveLength(1);
    expect(saved[0][1].glass_accent_custom_dash).toBe('#7c2d12');
    expect(company.glass.accent_custom_dash).toBe('#7c2d12');
    expect(ROOT.style.getPropertyValue('--glass-dash-light')).toBe('#7c2d12');
});

test.tags('kakigori_theme');
test('toServerVals sends an empty dashboard colour as false', () => {
    expect(SAVE_KEYS).toInclude('accent_custom_dash');
    expect(toServerVals(pickOptions({})).glass_accent_custom_dash).toBe(false);
    expect(toServerVals(pickOptions({ accent_custom_dash: '#abc' })).glass_accent_custom_dash).toBe('#abc');
});

test.tags('kakigori_theme');
test('Colours tab: template and custom hex preview with live validation', async () => {
    await openDrawer();
    await openSection('colors');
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

test.tags('kakigori_theme');
test('Fonts tab: 16 bundled families preview live, then the size scale', async () => {
    await openDrawer();
    await openSection('fonts');
    expect('.o_glass_font').toHaveCount(16);
    expect(queryAllTexts('.o_glass_font .o_glass_tile_label').slice(0, 3)).toEqual(['Geist', 'Inter', 'Plus Jakarta Sans']);
    expect(tile('font_family:geist')).toHaveAttribute('aria-pressed', 'true');
    await tap(tile('font_family:inter'));
    expect(ROOT.dataset.glassFontFamily).toBe('inter');
    expect(tile('font_family:inter')).toHaveAttribute('aria-pressed', 'true');
    expect(tile('font_family:geist')).toHaveAttribute('aria-pressed', 'false');
    expect('.o_glass_size').toHaveCount(5);
    expect(queryAllTexts('.o_glass_size')).toEqual(['Default', '12 px', '14 px', '15 px', '16 px']);
    expect(tile('font_size:13')).toHaveAttribute('aria-pressed', 'true');
    await tap(tile('font_size:15'));
    expect(ROOT.dataset.glassFontSize).toBe('15');
    // no free text font field, no external font loader
    expect('.o_glass_drawer_body input').toHaveCount(0);
    expect('.o_glass_drawer_body a, .o_glass_drawer_body link').toHaveCount(0);
});

test.tags('kakigori_theme');
test('a font family is saved, cancelled and kept by presets', async () => {
    await openDrawer();
    await openSection('fonts');
    await tap(tile('font_family:lato'));
    await openSection('shell');
    await tap(tile('variant:aurora'));
    expect(ROOT.dataset.glassFontFamily).toBe('lato'); // a layout preset does not touch the font
    await tap('.o_glass_drawer_reset');
    expect(ROOT.dataset.glassFontFamily).toBe('lato');
    await tap('.o_glass_drawer_cancel');
    expect(ROOT.dataset.glassFontFamily).toBe('geist'); // the stored value comes back
});

test.tags('kakigori_theme');
test('the font family cannot reach the page unless it is on the whitelist', async () => {
    const before = ROOT.dataset.glassFontFamily;
    applyPreview(ROOT, { ...DEFAULTS, font_family: 'Instrument Sans' });
    expect(ROOT.dataset.glassFontFamily).toBe(before);
    applyPreview(ROOT, { ...DEFAULTS, font_family: "x'}</style><script>" });
    expect(ROOT.dataset.glassFontFamily).toBe(before);
    expect(SAVE_KEYS.includes('font_family')).toBe(true);
});

test.tags('kakigori_theme');
test('PWA tab: names, counter, uploads, colours, opens-on and window', async () => {
    await openDrawer();
    await openSection('pwa');
    expect('.o_glass_placeholder').toHaveCount(0);
    expect(queryAllTexts('.o_glass_pwa_upload .o_glass_toggle_title')).toEqual([
        'Android icon', 'Android adaptive icon', 'iPhone and iPad icon', 'iPhone start screen',
    ]);
    expect('#o_glass_pwa_short_name').toHaveAttribute('maxlength', '12');
    expect('.o_glass_pwa_len').toHaveText('0 / 12');
    await setText('#o_glass_pwa_short_name', 'Acme Cloud');
    expect('.o_glass_pwa_len').toHaveText('10 / 12');
    await setText('#o_glass_pwa_name', 'Acme Cloud Platform');
    expect('.o_glass_drawer_save').toHaveProperty('disabled', false);
    expect(queryAllTexts('.o_glass_custom_label').includes('Top bar')).toBe(true);
    await tap(tile('pwa_start:calendar'));
    await tap(tile('pwa_display:fullscreen'));
    expect(tile('pwa_start:calendar')).toHaveAttribute('aria-pressed', 'true');
    expect(tile('pwa_display:fullscreen')).toHaveAttribute('aria-pressed', 'true');
});

test.tags('kakigori_theme');
test('PWA tab: the adaptive icon takes PNG only, markup in names is plain text, and only changes are sent', async () => {
    onSave((args) => ({ ...Object.fromEntries(Object.entries(args[1]).map(([k, v]) => [k.slice(6), v || ''])) }));
    await openDrawer();
    await openSection('pwa');
    expect('#o_glass_file_pwa_icon_maskable').toHaveAttribute('accept', 'image/png');
    expect(uploadError({ type: 'image/jpeg', size: 10 }, 'pwa_icon_maskable')).not.toBe('');
    expect(uploadError({ type: 'image/png', size: 10 }, 'pwa_icon_maskable')).toBe('');
    expect(uploadError({ type: 'image/jpeg', size: 10 }, 'pwa_icon')).toBe('');
    expect(uploadError({ type: 'image/svg+xml', size: 10 }, 'pwa_icon')).not.toBe('');
    await setText('#o_glass_pwa_short_name', EVIL_SHORT.slice(0, 12));
    await setText('#o_glass_pwa_name', EVIL);
    expect(window.__glassPwn).toBe(undefined);
    expect('.o_glass_drawer_body img').toHaveCount(0);
    await tap('.o_glass_drawer_save');
    const vals = saved[0][1];
    expect(vals.glass_pwa_name).toBe(EVIL);
    expect(vals.glass_pwa_start).toBe('home');
    expect(vals.glass_pwa_display).toBe('standalone');
    expect(vals.glass_pwa_theme_color).toBe('#2f5bd3');
    for (const key of ['glass_pwa_icon', 'glass_pwa_icon_maskable', 'glass_pwa_icon_ios', 'glass_pwa_splash']) {
        expect(key in vals).toBe(false); // untouched pictures are not re-sent
    }
});

test.tags('kakigori_theme');
test('PWA tab: a picked file is sent once, saved with Save, and can be removed', async () => {
    onSave((args) => ({ ...Object.fromEntries(Object.entries(args[1]).map(([k, v]) => [k.slice(6), v || ''])) }));
    await openDrawer();
    await openSection('pwa');
    await chooseFile('#o_glass_file_pwa_icon', pngFile('icon.png'));
    // FileReader resolves on a real task: two animation frames are not enough on a loaded machine (flaky before W10)
    await waitFor('.o_glass_pwa_upload .o_glass_upload_body:contains("icon.png")', { timeout: 5000 });
    expect(queryAllTexts('.o_glass_pwa_upload .o_glass_upload_body')[0]).toMatch(/icon\.png/);
    await chooseFile('#o_glass_file_pwa_splash', pngFile('start.svg', 'image/svg+xml'));
    expect('.o_glass_pwa_upload .o_glass_hex_error').toHaveCount(1);
    await tap('.o_glass_drawer_save');
    expect(saved[0][1].glass_pwa_icon).toBe(PNG_B64);
    expect('glass_pwa_splash' in saved[0][1]).toBe(false);
});

test.tags('kakigori_theme');
test('PWA colours: only strict #rrggbb values are accepted from the picker', async () => {
    expect(SAVE_KEYS.includes('pwa_theme_color')).toBe(true);
    expect(SAVE_KEYS.includes('pwa_bg_color')).toBe(true);
    expect(toServerVals({ ...DEFAULTS, pwa_theme_color: '#112233' }).glass_pwa_theme_color).toBe('#112233');
});

// ----------------------------------------------------------------------
// Cancel / Reset / Save
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('Cancel restores the snapshot (attributes, custom accent, menu layout) without a request', async () => {
    await openDrawer();
    await tap(tile('variant:graphite'));
    await openSection('colors');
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

test.tags('kakigori_theme');
test('the close button cancels too, after asking about the pending change (W17)', async () => {
    await openDrawer();
    await openSection('controls');
    await tap(tile('buttons:square'));
    await tap('.o_glass_drawer_close');
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(1); // asked first
    expect('.modal').toHaveCount(1);
    await tap('.modal-footer .btn-danger'); // Discard changes
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(0);
    expect(ROOT.dataset.glassButtons).toBe('rounded');
});

test.tags('kakigori_theme');
test('Escape closes an untouched drawer at once (W17)', async () => {
    await openDrawer();
    await press('escape');
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(0);
    expect('.modal').toHaveCount(0);
});

test.tags('kakigori_theme');
test('Escape asks before it discards, a second Escape does not stack a second dialog and Keep editing keeps everything (W17)', async () => {
    await openDrawer();
    await openSection('controls');
    await tap(tile('buttons:square'));
    await press('escape');
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(1);
    expect('.modal').toHaveCount(1);
    expect(queryFirst('.modal-body').textContent).toInclude('1 change has not been saved.');
    await press('escape'); // closes the question, not the drawer
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(1);
    expect(ROOT.dataset.glassButtons).toBe('square');
    await press('escape');
    await animationFrame();
    expect('.modal').toHaveCount(1);
    await tap('.modal-footer .btn-secondary'); // Keep editing
    await animationFrame();
    expect('.modal').toHaveCount(0);
    expect('.o_glass_drawer').toHaveCount(1);
    expect(ROOT.dataset.glassButtons).toBe('square');
});

test.tags('kakigori_theme');
test('the Cancel button is explicit and immediate, with pending changes too (W17)', async () => {
    await openDrawer();
    await openSection('controls');
    await tap(tile('buttons:square'));
    await tap('.o_glass_drawer_cancel');
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(0);
    expect('.modal').toHaveCount(0);
    expect(ROOT.dataset.glassButtons).toBe('rounded');
});

test.tags('kakigori_theme');
test('a Look says it also sets the layout and top bar (W17)', async () => {
    await openDrawer();
    expect('.o_glass_look_hint').toHaveCount(1);
    expect(queryFirst('.o_glass_look_hint').textContent).toInclude('also sets the menu layout and the top bar');
});

test.tags('kakigori_theme');
test('Reset restores the look of the current layout and keeps text size, popup animation and the five switches (kakigori#314)', async () => {
    await openDrawer();
    await tap(tile('variant:graphite'));
    await openSection('controls');
    await tap(tile('buttons:soft'));
    await tap(tile('tabs:segmented'));
    await tap(tile('popup_anim:zoom'));
    await openSection('fonts');
    await tap(tile('font_size:16'));
    await openSection('features');
    for (const key of ['rec_preview', 'print_preview', 'line_search', 'bookmarks', 'lang_switch']) {
        await tap(`.o_glass_toggle input[id=o_glass_toggle_${key}]`); // all five default to on: switch them off
    }
    await openSection('colors');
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
        glassFontSize: '16',
        glassPopupAnim: 'zoom',
    });
    expect(ROOT.style.getPropertyValue('--glass-acc-light')).toBe('');
    expect('#o_glass_hex_light').toHaveValue('');
    await openSection('features');
    for (const key of ['rec_preview', 'print_preview', 'line_search', 'bookmarks', 'lang_switch']) {
        expect(`.o_glass_toggle input[id=o_glass_toggle_${key}]`).not.toBeChecked();
    }
    expect('.o_glass_drawer').toHaveCount(1); // Reset only edits the draft
    expect(saved).toHaveLength(0);
});

test.tags('kakigori_theme');
test('the Reset help says exactly what is kept (kakigori#314)', async () => {
    await openDrawer();
    const help = queryFirst('.o_glass_drawer_reset').getAttribute('title');
    for (const word of ['Text size', 'popup animation', 'features']) {
        expect(help).toInclude(word);
    }
});

test.tags('kakigori_theme');
test('a look keeps the custom accent and Undo puts the previous draft back (kakigori#317)', async () => {
    await openDrawer();
    await openSection('colors');
    await tap('#o_glass_hex_light');
    await edit('#654321');
    await animationFrame();
    await openSection('controls');
    await tap(tile('buttons:soft'));
    await openSection('shell');
    expect('.o_glass_undo').toHaveCount(0);
    await tap(tile('variant:aurora'));
    expectAttrs({ glassVariant: 'aurora', glassMenu: 'iconbar', glassButtons: 'pill' });
    expect(ROOT.style.getPropertyValue('--glass-acc-light')).toBe('#654321'); // the custom accent survives
    await openSection('colors');
    expect('#o_glass_hex_light').toHaveValue('#654321');
    await openSection('shell');
    expect('.o_glass_undo_note').toHaveAttribute('role', 'status');
    expect('.o_glass_undo').toHaveCount(1);
    await tap('.o_glass_undo');
    expectAttrs({ glassVariant: 'clear', glassMenu: 'sidebar', glassButtons: 'soft', glassAccent: 'ocean' });
    expect(ROOT.style.getPropertyValue('--glass-acc-light')).toBe('#654321');
    expect('.o_glass_undo').toHaveCount(0);
    expect('.o_glass_drawer_dirty').toHaveText('2 unsaved changes'); // custom accent + buttons: back to the state before the look
});

test.tags('kakigori_theme');
test('Reset clears the Undo offer of the last look change (kakigori#317)', async () => {
    await openDrawer();
    await tap(tile('variant:aurora'));
    expect('.o_glass_undo').toHaveCount(1);
    await tap('.o_glass_drawer_reset');
    expect('.o_glass_undo').toHaveCount(0);
});

test.tags('kakigori_theme');
test('Save sends one whitelisted payload, adopts the answer and closes', async () => {
    onSave((args) => {
        const vals = args[1];
        return Object.fromEntries(Object.entries(vals).map(([k, v]) => [k.slice(6), v || '']));
    });
    await openDrawer();
    await tap(tile('variant:aurora'));
    await openSection('controls');
    await tap(tile('radio:segmented'));
    await openSection('features');
    await tap('.o_glass_toggle input[id=o_glass_toggle_bookmarks]');
    await openSection('colors');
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

test.tags('kakigori_theme');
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

test.tags('kakigori_theme');
test('Save is blocked while a custom colour is invalid', async () => {
    onSave({});
    await openDrawer();
    await openSection('colors');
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

test.tags('kakigori_theme');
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
    expect(ThemeDrawer.template).toBe('kakigori_theme.ThemeDrawer');
});

// ----------------------------------------------------------------------
// Review fixes: layout pick keeps unrelated options, teardown reverts an unsaved preview
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('picking a layout keeps the popup animation (it belongs to no preset)', async () => {
    await openDrawer();
    await openSection('controls');
    await tap(tile('popup_anim:zoom'));
    expect(ROOT.dataset.glassPopupAnim).toBe('zoom');
    await openSection('shell');
    await tap(tile('variant:aurora'));
    expect(ROOT.dataset.glassVariant).toBe('aurora');
    expect(ROOT.dataset.glassPopupAnim).toBe('zoom');
});

test.tags('kakigori_theme');
test('closing the drawer by any other way than Save still reverts the unsaved preview', async () => {
    const before = dataset();
    await openDrawer();
    await tap(tile('variant:aurora'));
    await openSection('colors');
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

test.tags('kakigori_theme');
test('Save stays disabled without an active company', async () => {
    setAdmin(true);
    company = undefined; // e.g. a session whose payload has no glass options
    await mountWithCleanup(MainComponentsContainer);
    expect(getService('glass_theme_drawer').open()).toBe(true);
    await animationFrame();
    expect('.o_glass_drawer_save').toHaveProperty('disabled', true);
});


// ----------------------------------------------------------------------
// W6: Branding + Login tabs
// ----------------------------------------------------------------------

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function pngFile(name = 'icon.png', type = 'image/png') {
    const bytes = Uint8Array.from(atob(PNG_B64), (c) => c.charCodeAt(0));
    return new File([bytes], name, { type });
}

async function chooseFile(selector, file) {
    await click(selector);
    await setInputFiles([file]);
    await file.arrayBuffer(); // a real task: the FileReader of the drawer needs one too (two frames alone are racy)
    await animationFrame();
    await animationFrame();
}

async function setText(selector, text) {
    await click(selector);
    await edit(text);
    await animationFrame();
}

test.tags('kakigori_theme');
test('branding helpers: https links, plain text caps, upload pre-checks', () => {
    for (const good of ['https://help.example.com', 'https://help.example.com/a?b=c#d']) {
        expect(isHttpsUrl(good)).toBe(true);
    }
    for (const bad of [
        'javascript:alert(1)', 'data:text/html,x', 'http://a.example.com', '//a.example.com', 'https:///x',
        'https://u:p@a.example.com', 'https://a b.example.com', 'https://a.example.com/"><x>', '', 5, null,
        'https://' + 'a'.repeat(2100) + '.com',
    ]) {
        expect(isHttpsUrl(bad)).toBe(false);
    }
    expect(isPlainText('x'.repeat(40), 40)).toBe(true);
    expect(isPlainText('x'.repeat(41), 40)).toBe(false);
    expect(isPlainText('a\nb', 40)).toBe(false);
    expect(isPlainText('a\u0000b', 40)).toBe(false);
    expect(isPlainText(EVIL, 120)).toBe(true); // markup is legal text: it is escaped at every sink
    expect(isPlainText(5, 40)).toBe(false);
    expect(uploadError(pngFile())).toBe('');
    expect(uploadError(pngFile('x.svg', 'image/svg+xml'))).not.toBe('');
    expect(uploadError(pngFile('x.png', 'text/html'))).not.toBe('');
    expect(uploadError(pngFile('x.gif', 'image/gif'))).not.toBe('');
    expect(uploadError({ type: 'image/png', size: 2 * 1024 * 1024 + 1 })).not.toBe('');
    expect(uploadError(null)).toBe('');
});

test.tags('kakigori_theme');
test('toServerVals adds uploads only for pictures that were changed', () => {
    const none = toServerVals({ ...DEFAULTS }, { favicon: undefined, login_bg_image: undefined });
    expect('glass_favicon' in none).toBe(false);
    expect('glass_login_bg_image' in none).toBe(false);
    const some = toServerVals({ ...DEFAULTS }, { favicon: PNG_B64, login_bg_image: false });
    expect(some.glass_favicon).toBe(PNG_B64);
    expect(some.glass_login_bg_image).toBe(false);
    expect(Object.keys(toServerVals({ ...DEFAULTS, glass_favicon: 'x' }))).toEqual(SAVE_KEYS.map((k) => `glass_${k}`));
});

test.tags('kakigori_theme');
test('applyPreview shows the upgrade attribute only with master and sub switch on', () => {
    applyPreview(ROOT, { ...STORED, debrand: true, debrand_upgrade: true });
    expect(ROOT.dataset.glassDebrandUpgrade).toBe('1');
    applyPreview(ROOT, { ...STORED, debrand: true, debrand_upgrade: false });
    expect('glassDebrandUpgrade' in ROOT.dataset).toBe(false);
    applyPreview(ROOT, { ...STORED, debrand: false, debrand_upgrade: true });
    expect('glassDebrandUpgrade' in ROOT.dataset).toBe(false);
    applyPreview(ROOT, { ...STORED, debrand: true, debrand_upgrade: 'yes' });
    expect('glassDebrandUpgrade' in ROOT.dataset).toBe(false);
    delete ROOT.dataset.glassDebrandUpgrade;
});

test.tags('kakigori_theme');
test('Branding tab: sub switches follow the master switch', async () => {
    await openDrawer();
    await openSection('branding');
    expect('#o_glass_toggle_debrand').not.toBeChecked();
    expect('#o_glass_toggle_debrand_title').toHaveProperty('disabled', true);
    expect('.o_glass_remove').toHaveClass('o_glass_dim');
    await tap('#o_glass_toggle_debrand');
    expect('#o_glass_toggle_debrand_title').toHaveProperty('disabled', false);
    expect('.o_glass_remove').not.toHaveClass('o_glass_dim');
    expect(queryAll('.o_glass_remove input[type=checkbox]')).toHaveLength(7);
    // the enterprise switch previews live, the master switch gates it
    expect(ROOT.dataset.glassDebrandUpgrade).toBe('1');
    await tap('#o_glass_toggle_debrand_upgrade');
    expect('glassDebrandUpgrade' in ROOT.dataset).toBe(false);
    await tap('#o_glass_toggle_debrand_upgrade');
    await tap('#o_glass_toggle_debrand');
    expect('glassDebrandUpgrade' in ROOT.dataset).toBe(false);
});

test.tags('kakigori_theme');
test('Branding tab: brand name is capped and markup stays inert text', async () => {
    onSave((args) => ({ ...Object.fromEntries(Object.entries(args[1]).map(([k, v]) => [k.slice(6), v || ''])) }));
    await openDrawer();
    await openSection('branding');
    await setText('#o_glass_brand_name', EVIL_SHORT);
    expect('#o_glass_brand_name').not.toHaveClass('is-invalid');
    expect('.o_glass_drawer img').toHaveCount(0);
    expect(window.__glassPwn).toBe(undefined);
    expect('.o_glass_upload_mark').toHaveText('"');
    expect('.o_glass_drawer_save').not.toHaveAttribute('disabled');
    await setText('#o_glass_brand_name', 'x'.repeat(41));
    expect('#o_glass_brand_name').toHaveClass('is-invalid');
    expect('.o_glass_drawer_save').toHaveAttribute('disabled');
    await setText('#o_glass_brand_name', 'Acme');
    expect('.o_glass_drawer_save').not.toHaveAttribute('disabled');
    await tap('.o_glass_drawer_save');
    expect(saved).toHaveLength(1);
    expect(saved[0][1].glass_brand_name).toBe('Acme');
    expect(window.__glassPwn).toBe(undefined);
});

test.tags('kakigori_theme');
test('Branding tab: the help link must be https', async () => {
    await openDrawer();
    await openSection('branding');
    for (const bad of ['javascript:alert(1)', 'http://help.example.com', 'data:text/html,x', 'https://a.b/"><x>']) {
        await setText('#o_glass_help_url', bad);
        expect('#o_glass_help_url').toHaveClass('is-invalid');
        expect('.o_glass_drawer_save').toHaveAttribute('disabled');
        expect('.o_glass_drawer .o_glass_hex_error').toHaveCount(1);
    }
    await setText('#o_glass_help_url', 'https://help.example.com/docs');
    expect('#o_glass_help_url').not.toHaveClass('is-invalid');
    expect('.o_glass_drawer_save').not.toHaveAttribute('disabled');
    await setText('#o_glass_help_url', '');
    expect('.o_glass_drawer_save').toHaveAttribute('disabled'); // back to what was stored: nothing to save
});

test.tags('kakigori_theme');
test('Branding tab: favicon upload is pre-checked and sent only when changed', async () => {
    onSave((args) => ({ ...Object.fromEntries(Object.entries(args[1]).map(([k, v]) => [k.slice(6), v || ''])), has_favicon: true }));
    await openDrawer();
    await openSection('branding');
    await chooseFile('#o_glass_file_favicon', pngFile('logo.svg', 'image/svg+xml'));
    expect('.o_glass_upload .o_glass_hex_error').toHaveCount(1);
    await change();
    await tap('.o_glass_drawer_save');
    expect(saved).toHaveLength(1);
    expect('glass_favicon' in saved[0][1]).toBe(false);
});

test.tags('kakigori_theme');
test('Branding tab: a valid picture is sent as base64, remove sends false', async () => {
    onSave((args) => ({ ...Object.fromEntries(Object.entries(args[1]).map(([k, v]) => [k.slice(6), v || ''])) }));
    await openDrawer();
    await openSection('branding');
    await chooseFile('#o_glass_file_favicon', pngFile('logo.png'));
    expect('.o_glass_upload_body').toHaveText(/logo\.png/);
    expect('.o_glass_upload .o_glass_hex_error').toHaveCount(0);
    await tap('.o_glass_drawer_save');
    expect(saved[0][1].glass_favicon).toBe(PNG_B64);
});

test.tags('kakigori_theme');
test('Branding tab: a stored favicon can be removed', async () => {
    onSave((args) => ({ ...Object.fromEntries(Object.entries(args[1]).map(([k, v]) => [k.slice(6), v || ''])) }));
    await openDrawer({ has_favicon: true });
    await openSection('branding');
    expect('.o_glass_upload_body').toHaveText(/An icon is set/);
    await tap('.o_glass_upload .o_glass_link_btn');
    await tap('.o_glass_drawer_save');
    expect(saved[0][1].glass_favicon).toBe(false);
});

test.tags('kakigori_theme');
test('Login tab: designs, backgrounds, texts and colours go into the saved payload', async () => {
    onSave((args) => ({ ...Object.fromEntries(Object.entries(args[1]).map(([k, v]) => [k.slice(6), v || ''])) }));
    await openDrawer();
    await openSection('login');
    expect(queryAll('.o_glass_tile[data-option^="login_design:"]')).toHaveLength(7);
    expect(queryAll('.o_glass_tile[data-option^="login_bg:"]')).toHaveLength(5);
    expect(queryAll('.o_glass_tile[data-option^="login_mode:"]')).toHaveLength(3);
    expect(tile('login_design:card')).toHaveClass('selected');
    await tap(tile('login_design:split'));
    await tap(tile('login_bg:grid'));
    await tap(tile('login_mode:auto'));
    await setText('#o_glass_login_headline', EVIL);
    await setText('#o_glass_login_subtext', 'Sign in <b>now</b>');
    await tap('#o_glass_toggle_login_logo');
    expect('.o_glass_drawer img').toHaveCount(0);
    expect('.o_glass_drawer b').toHaveCount(0);
    expect(window.__glassPwn).toBe(undefined);
    await tap('.o_glass_drawer_save');
    const vals = saved[0][1];
    expect(vals.glass_login_design).toBe('split');
    expect(vals.glass_login_bg).toBe('grid');
    expect(vals.glass_login_mode).toBe('auto');
    expect(vals.glass_login_headline).toBe(EVIL);
    expect(vals.glass_login_subtext).toBe('Sign in <b>now</b>');
    expect(vals.glass_login_logo).toBe(false);
    expect('glass_login_bg_image' in vals).toBe(false);
});

test.tags('kakigori_theme');
test('Login tab: the picture upload only shows for the picture background and caps the texts', async () => {
    await openDrawer();
    await openSection('login');
    expect('#o_glass_file_login_bg_image').toHaveCount(0);
    await tap(tile('login_bg:picture'));
    expect('#o_glass_file_login_bg_image').toHaveCount(1);
    await setText('#o_glass_login_headline', 'x'.repeat(121));
    expect('#o_glass_login_headline').toHaveClass('is-invalid');
    expect('.o_glass_drawer_save').toHaveAttribute('disabled');
    await setText('#o_glass_login_headline', 'ok');
    await setText('#o_glass_login_subtext', 'x'.repeat(241));
    expect('#o_glass_login_subtext').toHaveClass('is-invalid');
    expect('.o_glass_drawer_save').toHaveAttribute('disabled');
});

test.tags('kakigori_theme');
test('Preview login page opens the fixed saved-settings URL and nothing else', async () => {
    const opened = [];
    patchWithCleanup(browser, { open: (...args) => opened.push(args) });
    await openDrawer();
    await openSection('login');
    await tap(tile('login_design:minimal'));
    await setText('#o_glass_login_headline', 'Unsaved <headline>');
    await tap('.o_glass_preview_login');
    expect(opened).toEqual([[LOGIN_PREVIEW_URL, '_blank', 'noopener']]);
    expect(LOGIN_PREVIEW_URL).toBe('/web/login?glass_preview=1');
    expect(saved).toHaveLength(0);
});

test.tags('kakigori_theme');
test('a layout switch and Reset keep the branding and login choices', async () => {
    await openDrawer();
    await openSection('login');
    await tap(tile('login_design:side'));
    await setText('#o_glass_login_headline', 'Keep me');
    await openSection('branding');
    await setText('#o_glass_brand_name', 'Keeper');
    await openSection('shell');
    await tap(tile('variant:graphite'));
    await tap('.o_glass_drawer_reset');
    await openSection('login');
    expect(tile('login_design:side')).toHaveClass('selected');
    expect('#o_glass_login_headline').toHaveValue('Keep me');
    await openSection('branding');
    expect('#o_glass_brand_name').toHaveValue('Keeper');
});

// ----------------------------------------------------------------------
// Tabs of other addons (registry glass_drawer_tabs, W9)
// ----------------------------------------------------------------------

class ExtTab extends Component {
    static props = { '*': true };
    static template = xml`
        <div class="o_ext_tab">
            <input type="checkbox" class="o_ext_flag" t-att-checked="props.values.ext_flag"
                t-on-change="(ev) => props.values.ext_flag = ev.target.checked"/>
            <input type="password" class="o_ext_secret" t-on-input="(ev) => props.values.ext_secret = ev.target.value"/>
            <span class="o_ext_name" t-esc="props.company.name"/>
        </div>`;
}

function addExtension(extra = {}) {
    registry.category('glass_drawer_tabs').add('test_ext', {
        label: 'Extra',
        span: 4,
        component: ExtTab,
        keys: ['ext_flag', 'ext_secret'],
        ...extra,
    });
}

test.tags('kakigori_theme');
test('a registered tab is added after the core tabs and renders its component with the draft values', async () => {
    addExtension();
    await openDrawer({ ext_flag: true });
    expect(queryAllTexts('.o_glass_drawer_tab').at(-1)).toBe('Extra');
    expect(queryAll('.o_glass_drawer_tab')).toHaveLength(4);
    await tap('#o_glass_tab_ext_test_ext');
    expect('#o_glass_tab_ext_test_ext').toHaveAttribute('aria-selected', 'true');
    expect('.o_ext_flag').toBeChecked();
    expect('.o_ext_name').toHaveText('Acme <b>Ltd</b>');
    expect(queryAll('.o_glass_drawer_body b').length).toBe(0);
});

test.tags('kakigori_theme');
test('a registered tab sends only its declared keys, and only the ones that were set', async () => {
    addExtension();
    onSave((args) => ({ ...STORED, ext_flag: args[1].glass_ext_flag }));
    await openDrawer({ ext_flag: false });
    await change();
    await tap('.o_glass_drawer_save');
    expect(saved[0][1].glass_ext_flag).toBe(false);
    expect('glass_ext_secret' in saved[0][1]).toBe(false); // write-only secret: never sent while untouched
    expect(Object.keys(saved[0][1]).filter((key) => key.startsWith('glass_ext_')).sort()).toEqual(['glass_ext_flag']);
});

test.tags('kakigori_theme');
test('a typed secret is sent with Save and the field starts empty', async () => {
    addExtension();
    onSave(() => ({ ...STORED, ext_flag: false }));
    await openDrawer({ ext_flag: false });
    await tap('#o_glass_tab_ext_test_ext');
    expect('.o_ext_secret').toHaveValue('');
    await setText('.o_ext_secret', 'typed-secret');
    await tap('.o_glass_drawer_save');
    expect(saved[0][1].glass_ext_secret).toBe('typed-secret');
});

test.tags('kakigori_theme');
test('a tab can veto Save while its values are invalid', async () => {
    addExtension({ valid: (values) => values.ext_flag !== true });
    await openDrawer({ ext_flag: true });
    expect('.o_glass_drawer_save').toHaveProperty('disabled', true);
});

test.tags('kakigori_theme');
test('without registered tabs the drawer keeps its three tabs and sends no extra key', async () => {
    onSave(STORED);
    await openDrawer();
    expect(queryAll('.o_glass_drawer_tab')).toHaveLength(3);
    await change();
    await tap('.o_glass_drawer_save');
    expect(Object.keys(saved[0][1]).every((key) => SAVE_KEYS.includes(key.slice(6)) || key.startsWith('glass_'))).toBe(true);
    expect(Object.keys(saved[0][1]).length).toBe(SAVE_KEYS.length);
});


// ---------------------------------------------------------------------------
// W17: the lazy bundle fails, the drawer opens on a section named by an addon tab
// ---------------------------------------------------------------------------

test.tags('kakigori_theme');
test('a drawer bundle that fails to load says so, leaves no dead overlay and can be tried again (W17, FF-5)', async () => {
    setAdmin(true);
    const lazy = registry.category('lazy_components');
    const drawerClass = lazy.get('kakigori_theme.ThemeDrawer');
    lazy.remove('kakigori_theme.ThemeDrawer');
    after(() => lazy.add('kakigori_theme.ThemeDrawer', drawerClass));
    let attempts = 0;
    patchWithCleanup(assets, {
        loadBundle: async () => {
            attempts++;
            throw new Error('offline');
        },
    });
    await mountWithCleanup(MainComponentsContainer);
    expect(getService('glass_theme_drawer').open()).toBe(true);
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(0);
    expect('.o_notification').toHaveCount(1);
    expect(queryFirst('.o_notification').textContent).toInclude('could not be loaded');
    expect(getService('glass_theme_drawer').isOpen).toBe(false);
    expect(getService('glass_theme_drawer').open()).toBe(true); // not stuck in "loading"
    await animationFrame();
    expect(attempts).toBe(2);
});

test.tags('kakigori_theme');
test('the drawer opens on the tab of an addon when the section names it, and on Look for anything else (W17)', async () => {
    setAdmin(true);
    registry.category('glass_drawer_tabs').add('w17tab', { label: 'W17 tab', component: class extends Component {
        static template = xml`<p class="o_w17_tab">tab body</p>`;
        static props = ['*'];
    }, keys: [] }, { sequence: 90 });
    after(() => registry.category('glass_drawer_tabs').remove('w17tab'));
    await mountWithCleanup(MainComponentsContainer);
    expect(getService('glass_theme_drawer').open({ section: 'w17tab' })).toBe(true);
    await animationFrame();
    expect('.o_w17_tab').toHaveCount(1);
    getService('glass_theme_drawer').close();
    await animationFrame();
    expect(getService('glass_theme_drawer').open({ section: 'not-a-tab' })).toBe(true);
    await animationFrame();
    expect('.o_w17_tab').toHaveCount(0);
    expect('.o_glass_drawer_section_btn[data-section="shell"]').toHaveCount(1);
});

test.tags('kakigori_theme');
test('closing the drawer while its code is still loading leaves no drawer behind (W17)', async () => {
    setAdmin(true);
    const lazy = registry.category('lazy_components');
    const drawerClass = lazy.get('kakigori_theme.ThemeDrawer');
    lazy.remove('kakigori_theme.ThemeDrawer');
    after(() => lazy.contains('kakigori_theme.ThemeDrawer') || lazy.add('kakigori_theme.ThemeDrawer', drawerClass));
    const gate = new Deferred();
    patchWithCleanup(assets, {
        loadBundle: async () => {
            await gate;
            lazy.add('kakigori_theme.ThemeDrawer', drawerClass);
        },
    });
    await mountWithCleanup(MainComponentsContainer);
    expect(getService('glass_theme_drawer').open()).toBe(true);
    expect(getService('glass_theme_drawer').open()).toBe(false); // one at a time while loading
    getService('glass_theme_drawer').close();
    gate.resolve();
    await animationFrame();
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(0);
    expect(getService('glass_theme_drawer').open()).toBe(true); // and it can be opened again
    await animationFrame();
    expect('.o_glass_drawer').toHaveCount(1);
});
