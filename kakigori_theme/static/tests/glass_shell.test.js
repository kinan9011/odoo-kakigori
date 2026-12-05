import { afterEach, beforeEach, describe, expect, test } from '@odoo/hoot';
import { click, fill, press, queryAll, queryAllTexts, queryFirst } from '@odoo/hoot-dom';
import { advanceTime, animationFrame, mockDate } from '@odoo/hoot-mock';

import { browser } from '@web/core/browser/browser';
import { cookie } from '@web/core/browser/cookie';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { utils as uiUtils } from '@web/core/ui/ui_service';
import { NavBar } from '@web/webclient/navbar/navbar';
import { UserMenu } from '@web/webclient/user_menu/user_menu';

import {
    contains,
    defineActions,
    defineMenus,
    defineModels,
    fields,
    getMockEnv,
    getService,
    models,
    mockService,
    mountWebClient,
    mountWithCleanup,
    onRpc,
    patchWithCleanup,
} from '@web/../tests/web_test_helpers';

import { defineMailModels } from '@mail/../tests/mail_test_helpers';

import '@web/webclient/user_menu/user_menu_items';

import { AppsBar } from '@muk_web_appsbar/webclient/appsbar/appsbar';
import '@muk_web_appsbar/webclient/menus/app_menu_service';
import '@muk_web_theme/webclient/navbar/navbar';

import '@kakigori_theme/webclient/drawer/theme_drawer'; // registers the lazy drawer the service opens
import { DEFAULTS, applyPreview } from '@kakigori_theme/webclient/drawer/options';
import {
    GlassAppStrip,
    GlassMenuPanel,
    flattenSections,
} from '@kakigori_theme/webclient/shell/shell';
import {
    GlassDarkToggle,
    GlassImStatus,
    GlassSearchTrigger,
} from '@kakigori_theme/webclient/shell/patches';
import {
    appHue,
    applySidebarType,
    dayPart,
    filterLauncher,
    glassIconSrc,
    glassMenuLayout,
    readSidebarType,
    rovingFocus,
    shellState,
} from '@kakigori_theme/webclient/shell/utils';

describe.current.tags('desktop');
defineMailModels();

class Partner extends models.Model {
    _name = 'partner';
    name = fields.Char();
    _records = [{ id: 1, name: 'One' }];
    _views = { list: '<list><field name="name"/></list>', search: '<search/>' };
}
defineModels([Partner]);
defineActions([
    { id: 11, name: 'Alpha', res_model: 'partner', type: 'ir.actions.act_window', views: [[false, 'list']] },
]);

const EVIL = '<img src=x onerror="window.__glassPwn=1">';

const TREE = {
    id: 1,
    appID: 1,
    name: 'Alpha',
    xmlid: 'app.alpha',
    actionID: 11,
    webIconData: null,
    childrenTree: [
        { id: 10, appID: 1, name: 'Orders', actionID: 21, childrenTree: [] },
        {
            id: 12,
            appID: 1,
            name: 'Configuration',
            childrenTree: [
                { id: 13, appID: 1, name: 'Settings', actionID: 22, childrenTree: [] },
                { id: 14, appID: 1, name: 'Tags', actionID: 23, childrenTree: [] },
            ],
        },
        { id: 15, appID: 1, name: EVIL, actionID: 24, childrenTree: [] },
    ],
};

function mockMenus({ currentApp = TREE, apps = [TREE], onSelect = () => {} } = {}) {
    mockService('menu', {
        getCurrentApp: () => currentApp,
        getMenuAsTree: () => currentApp,
        selectMenu: onSelect,
    });
    mockService('app_menu', {
        getAppsMenuItems: () =>
            apps.map((a) => ({
                id: a.id,
                xmlid: a.xmlid,
                label: a.name,
                href: `/odoo/action-${a.actionID}`,
                actionID: a.actionID,
                webIconData: a.webIconData,
            })),
        getCurrentApp: () => currentApp,
        selectApp: (app) => onSelect(app),
    });
    mockService('action', { currentController: { action: { id: 22 } } });
}

function setLayout(value) {
    const previous = document.documentElement.dataset.glassMenu;
    if (value === undefined) {
        delete document.documentElement.dataset.glassMenu;
    } else {
        document.documentElement.dataset.glassMenu = value;
    }
    return () => {
        if (previous === undefined) {
            delete document.documentElement.dataset.glassMenu;
        } else {
            document.documentElement.dataset.glassMenu = previous;
        }
    };
}

let restoreLayout;
beforeEach(() => {
    delete window.__glassPwn;
});
afterEach(() => {
    restoreLayout?.();
    restoreLayout = null;
    document.body.classList.remove(
        'mk_sidebar_type_large',
        'mk_sidebar_type_small',
        'mk_sidebar_type_invisible',
    );
});

// ----------------------------------------------------------------------
// Pure helpers
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('layout attribute is allowlisted and defaults to sidebar', () => {
    for (const value of ['sidebar', 'iconbar', 'top']) {
        const el = document.createElement('div');
        el.dataset.glassMenu = value;
        expect(glassMenuLayout(el)).toBe(value);
    }
    for (const value of ['', 'Sidebar', 'javascript:1', '"><x>', undefined]) {
        const el = document.createElement('div');
        if (value !== undefined) {
            el.dataset.glassMenu = value;
        }
        expect(glassMenuLayout(el)).toBe('sidebar');
    }
});

test.tags('kakigori_theme');
test('sidebar type is read from and written to the muk body class', () => {
    const body = document.createElement('body');
    expect(readSidebarType(body)).toBe('large');
    applySidebarType('small', body);
    expect(readSidebarType(body)).toBe('small');
    applySidebarType('nope', body);
    expect(body.className).toBe('mk_sidebar_type_small');
    applySidebarType('invisible', body);
    expect(body.className).toBe('mk_sidebar_type_invisible');
});

test.tags('kakigori_theme');
test('app hue is stable, an integer in 0-359 and not constant', () => {
    expect(appHue('sale.sale_menu_root')).toBe(appHue('sale.sale_menu_root'));
    const hues = ['sale', 'crm', 'mail.menu_root_discuss', 'project', 'calendar', ''].map(appHue);
    for (const hue of hues) {
        expect(Number.isInteger(hue)).toBe(true);
        expect(hue >= 0 && hue < 360).toBe(true);
    }
    expect(new Set(hues).size).toBeGreaterThan(3);
    // golden values (FNV-1a 32 bit % 360): a change here re-tints every app for every user
    expect(appHue('sale.sale_menu_root')).toBe(140);
    expect(appHue('abc')).toBe(251);
    expect(appHue('')).toBe(61);
    expect(appHue('crm.crm_menu_root')).toBe(314);
});

test.tags('kakigori_theme');
test('icon source allowlist keeps core forms and rejects everything else', () => {
    const ok = [
        'data:image/png;base64,iVBORw0KGgo=',
        'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        '/web/image/res.company/1/background_image',
        '/web/static/img/default_icon_app.png',
        '/base/static/description/icon.png',
        '/sale/static/description/icon.png',
    ];
    for (const src of ok) {
        expect(glassIconSrc(src)).toBe(src);
    }
    const bad = [
        'javascript:alert(1)',
        'https://evil.example/x.png',
        '//evil.example/x.png',
        'data:text/html;base64,PHNjcmlwdD4=',
        'data:image/png;base64,AAA" onerror="x',
        '/web/static/../../etc/passwd',
        '/web/image/x" onerror="1',
        '',
        null,
        undefined,
        42,
    ];
    for (const src of bad) {
        expect(glassIconSrc(src)).toBe('/base/static/description/icon.png');
    }
});

test.tags('kakigori_theme');
test('launcher filter matches apps and sub menus, ignoring case and accents', () => {
    const apps = [
        { id: 1, label: 'Sales' },
        { id: 2, label: 'Contacts' },
        { id: 3, label: 'Café' },
    ];
    const items = [
        { id: 10, parents: 'Sales', label: 'Quotations' },
        { id: 11, parents: 'Contacts / Configuration', label: 'Tags' },
    ];
    expect(filterLauncher(apps, items, '').apps).toHaveLength(3);
    expect(filterLauncher(apps, items, '').hits).toHaveLength(0);
    expect(filterLauncher(apps, items, '  SAL ').apps.map((a) => a.id)).toEqual([1]);
    expect(filterLauncher(apps, items, 'cafe').apps.map((a) => a.id)).toEqual([3]);
    expect(filterLauncher(apps, items, 'quot').hits.map((h) => h.id)).toEqual([10]);
    expect(filterLauncher(apps, items, 'configuration').hits.map((h) => h.id)).toEqual([11]);
    expect(filterLauncher(apps, items, 'zzz')).toEqual({ apps: [], hits: [] });
    expect(filterLauncher(apps, items, 'o', 1).hits).toHaveLength(1);
});

test.tags('kakigori_theme');
test('greeting follows the hour of the day', () => {
    expect([0, 11, 12, 17, 18, 23].map(dayPart)).toEqual([
        'morning',
        'morning',
        'afternoon',
        'afternoon',
        'evening',
        'evening',
    ]);
});

test.tags('kakigori_theme');
test('sections flatten into groups and leaves', () => {
    const entries = flattenSections(TREE.childrenTree);
    expect(entries.map((e) => [e.group, e.label, e.depth])).toEqual([
        [false, 'Orders', 0],
        [true, 'Configuration', 0],
        [false, 'Settings', 1],
        [false, 'Tags', 1],
        [false, EVIL, 0],
    ]);
});

test.tags('kakigori_theme');
test('roving focus wraps and honours Home / End', () => {
    const container = document.createElement('div');
    container.innerHTML = '<button class="i">a</button><button class="i">b</button><button class="i">c</button>';
    document.body.append(container);
    const [a, b, c] = container.querySelectorAll('.i');
    const key = (target, k) => {
        const ev = new KeyboardEvent('keydown', { key: k, cancelable: true });
        Object.defineProperty(ev, 'target', { value: target });
        return [rovingFocus(ev, container, '.i'), ev.defaultPrevented];
    };
    expect(key(a, 'ArrowDown')).toEqual([true, true]);
    expect(document.activeElement).toBe(b);
    key(c, 'ArrowDown');
    expect(document.activeElement).toBe(a);
    key(a, 'ArrowUp');
    expect(document.activeElement).toBe(c);
    key(b, 'Home');
    expect(document.activeElement).toBe(a);
    key(b, 'End');
    expect(document.activeElement).toBe(c);
    expect(key(a, 'x')).toEqual([false, false]);
    // a key from something that is not an item (e.g. a toggle button) is left alone
    const outside = document.createElement('button');
    container.append(outside);
    expect(key(outside, 'ArrowUp')).toEqual([false, false]);
    container.remove();
});

// ----------------------------------------------------------------------
// Layout -> component
// ----------------------------------------------------------------------

async function mountShell(layout) {
    restoreLayout = setLayout(layout);
    defineMenus(
        [{ id: 1, name: 'Alpha', xmlid: 'app.alpha', actionID: 11, children: [{ id: 10, appID: 1, name: 'Orders', actionID: 21 }] }],
        { mode: 'replace' },
    );
    await mountWebClient();
    getService('menu').setCurrentMenu(1);
    await animationFrame();
}

test.tags('kakigori_theme');
test('iconbar layout mounts the app panel next to the rail', async () => {
    await mountShell('iconbar');
    expect('.o_glass_menu_panel').toHaveCount(1);
    expect('.o_glass_app_strip').toHaveCount(0);
    expect('.mk_apps_sidebar_panel').toHaveCount(1);
});

test.tags('kakigori_theme');
test('top layout mounts the app strip and no panel', async () => {
    await mountShell('top');
    expect('.o_glass_app_strip').toHaveCount(1);
    expect('.o_glass_menu_panel').toHaveCount(0);
});

test.tags('kakigori_theme');
test('sidebar layout and unknown values mount neither panel nor strip', async () => {
    await mountShell('sidebar');
    expect('.o_glass_menu_panel').toHaveCount(0);
    expect('.o_glass_app_strip').toHaveCount(0);
    expect('.mk_apps_sidebar_panel').toHaveCount(1);
});

test.tags('kakigori_theme');
test('an invalid layout value falls back to the sidebar', async () => {
    await mountShell('"><script>');
    expect('.o_glass_menu_panel').toHaveCount(0);
    expect('.o_glass_app_strip').toHaveCount(0);
});

test.tags('kakigori_theme');
test('the icon bar panel closes when the sidebar is collapsed', async () => {
    await mountShell('iconbar');
    shellState.sidebarType = 'small';
    await animationFrame();
    expect('.o_glass_menu_panel').toHaveCount(0);
    shellState.sidebarType = 'large';
    await animationFrame();
    expect('.o_glass_menu_panel').toHaveCount(1);
});

// ----------------------------------------------------------------------
// Live layout switch from the drawer save path (kakigori#360)
// ----------------------------------------------------------------------

const ROOT = document.documentElement;

/** The shell mounted as an administrator whose company stores `layout`; `save` answers with what was sent, like the server. */
async function mountShellForDrawer(layout, { answer = (vals) => vals } = {}) {
    const company = { id: 7, name: 'Acme', glass: { ...DEFAULTS, variant: 'clear', menu: layout, accent_template: 'ocean' } };
    patchWithCleanup(user, {
        isSystem: true,
        get activeCompany() {
            return company;
        },
    });
    const sent = [];
    onRpc('res.company', 'glass_save_options', ({ args }) => {
        sent.push(args[1]);
        const vals = Object.fromEntries(Object.entries(args[1]).map(([key, value]) => [key.replace(/^glass_/, ''), value]));
        return { ...company.glass, ...answer(vals) };
    });
    await mountShell(layout);
    return { company, sent };
}

async function openDrawerSection(section) {
    expect(getService('glass_theme_drawer').open()).toBe(true);
    await animationFrame();
    await click('#o_glass_tab_look');
    await animationFrame();
    if (queryFirst(`.o_glass_drawer_section_btn[data-section="${section}"]`)) {
        await click(`.o_glass_drawer_section_btn[data-section="${section}"]`);
        await animationFrame();
    }
}

const drawerTile = (option) => `.o_glass_drawer [data-option="${option}"]`;

async function saveDrawer() {
    await click('.o_glass_drawer_save');
    await animationFrame();
    await advanceTime(50);
}

function expectShell(layout) {
    expect(ROOT.dataset.glassMenu).toBe(layout);
    expect(shellState.menuLayout).toBe(layout);
    expect('.o_glass_menu_panel').toHaveCount(layout === 'iconbar' ? 1 : 0);
    expect('.o_glass_app_strip').toHaveCount(layout === 'top' ? 1 : 0);
    expect('.mk_apps_sidebar_panel').toHaveCount(1); // muk's sidebar is mounted in every layout, only the stylesheet decides
}

test.tags('kakigori_theme');
test('saving a new menu layout in the drawer switches the shell at once, in every direction', async () => {
    const { sent } = await mountShellForDrawer('sidebar');
    const manager = queryFirst('.o_action_manager');
    expectShell('sidebar');
    // all six directed switches: s>t, t>i, i>t, t>s, s>i, i>s
    for (const layout of ['top', 'iconbar', 'top', 'sidebar', 'iconbar', 'sidebar']) {
        await openDrawerSection('shell');
        await click(drawerTile(`menu:${layout}`));
        await animationFrame();
        expectShell(layout); // the preview already shows it
        await saveDrawer();
        expect('.o_glass_drawer').toHaveCount(0);
        expectShell(layout); // and the saved layout stays
        expect(sent.at(-1).glass_menu).toBe(layout);
        expect(queryFirst('.o_action_manager')).toBe(manager); // the open action is not re-rendered
    }
    expect(sent).toHaveLength(6);
});

test.tags('kakigori_theme');
test('a layout switch keeps focus on the control that changed, then on the opener', async () => {
    await mountShellForDrawer('sidebar');
    const opener = queryFirst('.o_user_menu .dropdown-toggle');
    opener.focus();
    await openDrawerSection('shell');
    const tileEl = queryFirst(drawerTile('menu:top'));
    await click(tileEl);
    await animationFrame();
    expectShell('top');
    expect(document.activeElement).toBe(tileEl); // the shell re-renders around the drawer, never inside it
    await saveDrawer();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(opener);
});

test.tags('kakigori_theme');
test('Cancel after a layout change puts the old layout and the focus back', async () => {
    await mountShellForDrawer('iconbar');
    const opener = queryFirst('.o_user_menu .dropdown-toggle');
    opener.focus();
    await openDrawerSection('shell');
    await click(drawerTile('menu:top'));
    await animationFrame();
    expectShell('top');
    await click('.o_glass_drawer_cancel');
    await animationFrame();
    await advanceTime(50);
    expectShell('iconbar');
    expect(document.activeElement).toBe(opener);
});

test.tags('kakigori_theme');
test('a layout value that is not one of the three is ignored by the preview and by the saved answer', async () => {
    const { company } = await mountShellForDrawer('top', { answer: (vals) => ({ ...vals, menu: '"><script>' }) });
    const strip = queryFirst('.o_glass_app_strip');
    applyPreview(ROOT, { menu: 'javascript:1' });
    applyPreview(ROOT, { menu: undefined });
    await animationFrame();
    expectShell('top');
    await openDrawerSection('controls');
    await click(drawerTile('buttons:pill'));
    await animationFrame();
    await saveDrawer();
    expect(company.glass.menu).toBe('"><script>'); // what the server (mock) answered is kept as data, never applied
    expectShell('top');
    expect(queryFirst('.o_glass_app_strip')).toBe(strip);
});

test.tags('kakigori_theme');
test('saving the layout that is already shown re-renders nothing', async () => {
    const { sent } = await mountShellForDrawer('top');
    const strip = queryFirst('.o_glass_app_strip');
    const manager = queryFirst('.o_action_manager');
    await openDrawerSection('controls');
    await click(drawerTile('buttons:pill')); // another option changes, the layout stays
    await animationFrame();
    await saveDrawer();
    expect(sent.at(-1).glass_menu).toBe('top');
    expect(sent.at(-1).glass_buttons).toBe('pill');
    expectShell('top');
    expect(queryFirst('.o_glass_app_strip')).toBe(strip);
    expect(queryFirst('.o_action_manager')).toBe(manager);
});

// ----------------------------------------------------------------------
// Panel (icon bar)
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('panel lists the sections of the current app with aria attributes', async () => {
    mockMenus();
    await mountWithCleanup(GlassMenuPanel);
    expect('nav.o_glass_menu_panel').toHaveAttribute('aria-label');
    expect('.o_glass_panel_name').toHaveText('Alpha');
    // W13 (BL-066): a plain list of buttons, not an ARIA menu
    expect('.o_glass_panel_list').not.toHaveAttribute('role');
    expect(queryAllTexts('.o_glass_panel_item')).toEqual(['Orders', 'Settings', 'Tags', EVIL]);
    expect(queryAllTexts('.o_glass_panel_group')).toEqual(['Configuration']);
    expect('.o_glass_panel_item[role]').toHaveCount(0);
    // the item of the current action is marked
    expect('.o_glass_panel_item[aria-current=page]').toHaveCount(1);
    expect('.o_glass_panel_item[aria-current=page]').toHaveText('Settings');
});

test.tags('kakigori_theme');
test('panel item click selects the menu', async () => {
    const selected = [];
    mockMenus({ onSelect: (m) => selected.push(m.id) });
    await mountWithCleanup(GlassMenuPanel);
    await click('.o_glass_panel_item:eq(0)');
    await animationFrame();
    expect(selected).toEqual([10]);
    expect('.o_glass_panel_item:eq(0)').toHaveAttribute('aria-current', 'page');
});

test.tags('kakigori_theme');
test('panel arrow keys move focus between items', async () => {
    restoreLayout = setLayout('iconbar'); // the panel only shows in its own layout (kakigori#360 hides it elsewhere)
    mockMenus();
    await mountWithCleanup(GlassMenuPanel);
    queryFirst('.o_glass_panel_item').focus();
    await press('ArrowDown');
    expect('.o_glass_panel_item:eq(1)').toBeFocused();
    await press('End');
    expect('.o_glass_panel_item:eq(3)').toBeFocused();
    await press('ArrowDown');
    expect('.o_glass_panel_item:eq(0)').toBeFocused();
    await press('ArrowUp');
    expect('.o_glass_panel_item:eq(3)').toBeFocused();
    await press('Home');
    expect('.o_glass_panel_item:eq(0)').toBeFocused();
});

test.tags('kakigori_theme');
test('menu names are rendered as text, never as markup', async () => {
    mockMenus();
    await mountWithCleanup(GlassMenuPanel);
    expect(queryAll('.o_glass_menu_panel img[src=x]')).toHaveLength(0);
    expect(window.__glassPwn).toBe(undefined);
    expect(queryAllTexts('.o_glass_panel_item').at(-1)).toBe(EVIL);
});

// ----------------------------------------------------------------------
// App strip (top layout)
// ----------------------------------------------------------------------

const APP_B = { id: 2, appID: 2, name: 'Beta', xmlid: 'app.beta', actionID: 12, childrenTree: [] };

test.tags('kakigori_theme');
test('strip shows one entry per app in app_menu order and marks the current one', async () => {
    mockMenus({ apps: [APP_B, TREE], currentApp: TREE });
    await mountWithCleanup(GlassAppStrip);
    expect('nav.o_glass_app_strip').toHaveAttribute('aria-label');
    expect('.o_glass_strip_list').not.toHaveAttribute('role');
    expect('.o_glass_strip_item').toHaveCount(2);
    expect(queryAll('.o_glass_strip_item').map((el) => el.dataset.menuXmlid)).toEqual([
        'app.beta',
        'app.alpha',
    ]);
    expect('.o_glass_strip_item[aria-current=page]').toHaveCount(1);
    expect('.o_glass_strip_active .o_glass_strip_label').toHaveText('Alpha');
    expect('.o_glass_strip_item[role]').toHaveCount(0);
});

test.tags('kakigori_theme');
test('strip tints each app with a numeric hue and renders only allowlisted icons', async () => {
    mockMenus({ apps: [{ ...APP_B, webIconData: 'javascript:alert(1)' }, TREE], currentApp: TREE });
    const strip = await mountWithCleanup(GlassAppStrip);
    for (const el of queryAll('.o_glass_strip_item')) {
        expect(el.getAttribute('style')).toMatch(/^--glass-app-h:\d{1,3}$/);
    }
    // (HOOT swaps every <img src> for a placeholder, so the allowlist is checked on the source of the template value)
    expect(strip.iconSrc({ webIconData: 'javascript:alert(1)' })).toBe('/base/static/description/icon.png');
    expect(strip.iconSrc({ webIconData: 'https://evil.example/x.png' })).toBe('/base/static/description/icon.png');
    expect(strip.iconSrc({ webIconData: '/web/static/img/default_icon_app.png' })).toBe('/web/static/img/default_icon_app.png');
    expect(strip.hue({ xmlid: 'sale.sale_menu_root' })).toBe(140);
});

test.tags('kakigori_theme');
test('strip click selects the app and arrow keys move focus', async () => {
    const selected = [];
    restoreLayout = setLayout('top'); // the strip only shows in its own layout (kakigori#360 hides it elsewhere)
    mockMenus({ apps: [APP_B, TREE], currentApp: TREE, onSelect: (a) => selected.push(a.id) });
    await mountWithCleanup(GlassAppStrip);
    queryFirst('.o_glass_strip_item').focus();
    await press('ArrowRight');
    expect('.o_glass_strip_item:eq(1)').toBeFocused();
    await press('ArrowRight');
    expect('.o_glass_strip_item:eq(0)').toBeFocused();
    await click('.o_glass_strip_item:eq(0)');
    expect(selected).toEqual([2]);
});

test.tags('kakigori_theme');
test('strip section dropdown lists the sections of the current app as text', async () => {
    const selected = [];
    mockMenus({ apps: [TREE], currentApp: TREE, onSelect: (m) => selected.push(m.id) });
    await mountWithCleanup(GlassAppStrip);
    await click('.o_glass_strip_active');
    await animationFrame();
    expect(queryAllTexts('.o_glass_strip_menu .dropdown-item')).toEqual(['Orders', 'Settings', 'Tags', EVIL]);
    expect(window.__glassPwn).toBe(undefined);
    await click('.o_glass_strip_menu .dropdown-item:eq(1)');
    expect(selected).toEqual([13]);
});

// ----------------------------------------------------------------------
// Home launcher (muk_web_theme apps menu)
// ----------------------------------------------------------------------

const LAUNCHER_MENUS = [
    {
        id: 1,
        name: 'Sales',
        xmlid: 'sale.root',
        actionID: 11,
        children: [
            { id: 10, appID: 1, name: 'Quotations', actionID: 21 },
            {
                id: 12,
                appID: 1,
                name: 'Configuration',
                children: [{ id: 13, appID: 1, name: 'Pricelists', actionID: 22 }],
            },
        ],
    },
    { id: 2, name: 'Contacts', xmlid: 'contacts.root', actionID: 12 },
    { id: 3, name: EVIL, xmlid: 'evil.root', actionID: 13 },
];

async function openLauncher() {
    patchWithCleanup(user, {
        get activeCompany() {
            return { id: 1, has_background_image: false };
        },
    });
    defineMenus(LAUNCHER_MENUS, { mode: 'replace' });
    await mountWithCleanup(NavBar);
    await contains('.o_navbar_apps_menu button.dropdown-toggle').click();
}

async function launcherGreetingOf(fullName) {
    mockDate('2026-11-14 09:30:00');
    patchWithCleanup(user, {
        get name() {
            return fullName;
        },
    });
    await openLauncher();
    return queryFirst('.o_glass_launcher_greeting');
}

test.tags('kakigori_theme');
test('launcher greeting has no dangling comma for an empty user name (kakigori#319)', async () => {
    expect(await launcherGreetingOf('')).toHaveText('Good morning');
});

test.tags('kakigori_theme');
test('launcher greeting does not greet a role name like "Administrator" (kakigori#319)', async () => {
    expect(await launcherGreetingOf('Administrator')).toHaveText('Good morning');
});

test.tags('kakigori_theme');
test('launcher greeting uses the first name of a real user (kakigori#319)', async () => {
    expect(await launcherGreetingOf('Mitchell Admin')).toHaveText('Good morning, Mitchell');
});

test.tags('kakigori_theme');
test('launcher shows eyebrow, greeting, search and one tinted tile per app', async () => {
    await openLauncher();
    expect('.o_glass_launcher_eyebrow').toHaveCount(1);
    expect('.o_glass_launcher_greeting').toHaveText(/^Good (morning|afternoon|evening),/);
    expect('.o_glass_launcher_search').toHaveAttribute('role', 'search');
    expect('.o_glass_launcher_input').toHaveAttribute('aria-label');
    expect('.mk_app_menu .o_app').toHaveCount(3);
    for (const a of queryAll('.mk_app_menu .o_app > a')) {
        expect(a.getAttribute('style')).toMatch(/^--glass-app-h:\d{1,3}$/);
    }
    // muk contract is kept
    expect('.mk_app_menu .o_app:first').toHaveAttribute('href', '/odoo/action-11');
    expect('.mk_app_menu .o_app:first').toHaveAttribute('data-menu-xmlid', 'sale.root');
    expect('.mk_app_menu .mk_app_icon').toHaveCount(3);
    expect(queryAllTexts('.mk_app_menu .mk_app_name').slice(0, 2)).toEqual(['Sales', 'Contacts']);
});

test.tags('kakigori_theme');
test('launcher search filters apps and lists matching sub menus', async () => {
    await openLauncher();
    await click('.o_glass_launcher_input');
    await fill('pricel');
    await animationFrame();
    expect('.mk_app_menu .o_app').toHaveCount(0);
    expect('.o_glass_menu_hit').toHaveCount(1);
    expect('.o_glass_hit_label').toHaveText('Pricelists');
    expect('.o_glass_hit_path').toHaveText('Sales / Configuration');
    await fill('', { instantly: true });
    await click('.o_glass_launcher_input');
    await press(['ctrl', 'a']);
    await fill('cont');
    await animationFrame();
    expect('.mk_app_menu .o_app').toHaveCount(1);
    expect('.mk_app_name').toHaveText('Contacts');
});

test.tags('kakigori_theme');
test('launcher search shows an empty state', async () => {
    await openLauncher();
    await click('.o_glass_launcher_input');
    await fill('qqqqq');
    await animationFrame();
    expect('.o_glass_launcher_empty').toHaveCount(1);
    expect('.mk_app_menu .o_app').toHaveCount(0);
});

test.tags('kakigori_theme');
test('typing in the launcher search does not open the command palette', async () => {
    const calls = [];
    mockService('command', {
        openMainPalette(config) {
            calls.push(config);
        },
    });
    await openLauncher();
    await click('.o_glass_launcher_input');
    await fill('sal');
    await animationFrame();
    expect(calls).toHaveLength(0);
});

test.tags('kakigori_theme');
test('launcher keyboard: ArrowDown reaches the first result, Enter opens the first match', async () => {
    const selected = [];
    await openLauncher();
    patchWithCleanup(getService('menu'), {
        selectMenu(menu) {
            selected.push(menu);
        },
    });
    await click('.o_glass_launcher_input');
    await press('ArrowDown');
    expect('.mk_app_menu .o_app:first').toBeFocused();
    queryFirst('.o_glass_launcher_input').focus();
    await fill('cont');
    await press('Enter');
    expect(selected).toEqual([2]);
});

test.tags('kakigori_theme');
test('menu and app names are escaped in the launcher', async () => {
    await openLauncher();
    expect(queryAll('.mk_app_menu img[src=x]')).toHaveLength(0);
    expect(window.__glassPwn).toBe(undefined);
    expect(queryAllTexts('.mk_app_name')).toInclude(EVIL);
    await click('.o_glass_launcher_input');
    await fill('img');
    await animationFrame();
    expect(queryAll('.mk_app_menu img[src=x]')).toHaveLength(0);
    expect(window.__glassPwn).toBe(undefined);
});

// ----------------------------------------------------------------------
// Systray + user menu
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('search trigger opens the existing command palette', async () => {
    const calls = [];
    mockService('command', {
        openMainPalette(config) {
            calls.push(config);
        },
    });
    await mountWithCleanup(GlassSearchTrigger);
    // W13 (BL-061): no aria-label; the accessible name is the content, so it is the visible text (label and shortcut hint) by construction
    expect('.o_glass_search_btn').not.toHaveAttribute('aria-label');
    expect('.o_glass_search_kbd').toHaveText(/K$/);
    expect('.o_glass_search_kbd').not.toHaveAttribute('aria-hidden');
    expect('.o_glass_search_btn').toHaveAttribute('aria-keyshortcuts');
    expect(queryFirst('.o_glass_search_btn').textContent.replace(/\s+/g, ' ')).toInclude(queryFirst('.o_glass_search_label').textContent);
    await click('.o_glass_search_btn');
    expect(calls).toHaveLength(1);
});

test.tags('kakigori_theme');
test('dark toggle writes only the native color_scheme cookie and reloads', async () => {
    const written = [];
    let reloads = 0;
    patchWithCleanup(cookie, {
        get(key) {
            return key === 'color_scheme' ? 'light' : '';
        },
        set(key, value) {
            written.push([key, value]);
        },
    });
    patchWithCleanup(browser.location, { reload: () => reloads++ });
    await mountWithCleanup(GlassDarkToggle);
    expect('.o_glass_dark_btn').toHaveAttribute('aria-pressed', 'false');
    await click('.o_glass_dark_btn');
    expect(written).toEqual([['color_scheme', 'dark']]);
    expect(reloads).toBe(1);
});

test.tags('kakigori_theme');
test('dark toggle switches back to light', async () => {
    const written = [];
    patchWithCleanup(cookie, {
        get: (key) => (key === 'color_scheme' ? 'dark' : ''),
        set(key, value) {
            written.push([key, value]);
        },
    });
    patchWithCleanup(browser.location, { reload: () => {} });
    await mountWithCleanup(GlassDarkToggle);
    expect('.o_glass_dark_btn').toHaveAttribute('aria-pressed', 'true');
    await click('.o_glass_dark_btn');
    expect(written).toEqual([['color_scheme', 'light']]);
});

test.tags('kakigori_theme');
test('dark toggle keeps one name in both states, aria-pressed carries the state (BL-067)', async () => {
    const colorScheme = { value: 'light' };
    patchWithCleanup(cookie, { get: (key) => (key === 'color_scheme' ? colorScheme.value : ''), set() {} });
    const light = await mountWithCleanup(GlassDarkToggle);
    const nameLight = queryFirst('.o_glass_dark_btn').getAttribute('aria-label');
    expect(nameLight).toBe('Dark mode');
    expect('.o_glass_dark_btn').toHaveAttribute('aria-pressed', 'false');
    colorScheme.value = 'dark';
    light.render();
    await animationFrame();
    expect(queryFirst('.o_glass_dark_btn').getAttribute('aria-label')).toBe(nameLight);
    expect('.o_glass_dark_btn').toHaveAttribute('aria-pressed', 'true');
});

test.tags('kakigori_theme');
test('user menu registry carries the glass card and the presence control', () => {
    const items = registry.category('user_menuitems');
    expect(items.contains('glass_user_card')).toBe(true);
    expect(items.get('im_status')({}).contentComponent).toBe(GlassImStatus);
    // native items stay
    for (const key of ['preferences', 'install_pwa', 'log_out']) {
        expect(items.contains(key)).toBe(true);
    }
});

test.tags('kakigori_theme');
test('presence control is a radio group that calls the core status route', async () => {
    const statuses = [];
    mockService('mail.store', { self: { im_status: 'away' } });
    onRpc('/mail/set_manual_im_status', async (request) => {
        const { params } = await request.json();
        statuses.push(params.status);
        return true;
    });
    await mountWithCleanup(GlassImStatus);
    expect('.o_glass_presence').toHaveAttribute('role', 'radiogroup');
    expect('.o_glass_presence_opt[role=radio]').toHaveCount(4);
    expect('.o_glass_presence_opt[aria-checked=true]').toHaveCount(1);
    expect('.o_glass_presence_opt[aria-checked=true]').toHaveAttribute('data-status', 'away');
    await click('.o_glass_presence_opt[data-status=busy]');
    await animationFrame();
    expect(statuses).toEqual(['busy']);
    expect('.o_glass_presence_opt[aria-checked=true]').toHaveAttribute('data-status', 'busy');
});

// ----------------------------------------------------------------------
// Sidebar (muk_web_appsbar extension)
// ----------------------------------------------------------------------

const SIDE_APPS = [
    { id: 1, xmlid: 'app.alpha', label: 'Alpha', href: '/odoo/alpha', webIconData: 'https://evil.example/i.png' },
    { id: 2, xmlid: 'app.beta', label: EVIL, href: '/odoo/beta' },
];

function mountSidebar(currentApp = { id: 2 }) {
    patchWithCleanup(user, {
        get activeCompany() {
            return { id: 1, name: 'Acme <b>Corp</b>', has_appsbar_image: false };
        },
    });
    mockService('app_menu', {
        getAppsMenuItems: () => SIDE_APPS,
        getCurrentApp: () => currentApp,
        selectApp: () => {},
    });
    document.body.classList.add('mk_sidebar_type_large');
    shellState.sidebarType = 'large';
    return mountWithCleanup(AppsBar);
}

test.tags('kakigori_theme');
test('sidebar has navigation roles, aria-current and escaped names', async () => {
    await mountSidebar();
    expect('.mk_apps_sidebar_panel').toHaveAttribute('role', 'navigation');
    expect('.mk_apps_sidebar_panel').toHaveAttribute('aria-label');
    expect('.mk_apps_sidebar_menu').not.toHaveAttribute('role');
    expect('.mk_apps_sidebar_menu .nav-link').toHaveCount(2);
    expect('.mk_apps_sidebar_menu .nav-link[role]').toHaveCount(0);
    expect('.nav-link[aria-current=page]').toHaveCount(1);
    expect('.nav-link[aria-current=page]').toHaveAttribute('data-menu-xmlid', 'app.beta');
    expect(queryAll('.mk_apps_sidebar_panel img[src=x]')).toHaveLength(0);
    expect(window.__glassPwn).toBe(undefined);
    expect('.o_glass_brand_name').toHaveText('Acme <b>Corp</b>');
    expect(queryAll('.o_glass_brand b')).toHaveLength(0);
    expect('.o_glass_brand_logo').toHaveText('A');
});

test.tags('kakigori_theme');
test('sidebar only renders allowlisted icon sources', async () => {
    const bar = await mountSidebar();
    expect(queryAll('.mk_apps_sidebar_icon')).toHaveLength(2);
    expect(bar.glassIconSrc(SIDE_APPS[0])).toBe('/base/static/description/icon.png');
    expect(bar.glassIconSrc({ webIconData: 'data:image/png;base64,AAAA' })).toBe('data:image/png;base64,AAAA');
});

test.tags('kakigori_theme');
test('sidebar toggle writes the own sidebar_type and swaps the body class', async () => {
    const writes = [];
    mockService('orm', {
        write(model, ids, values) {
            writes.push([model, ids, values]);
            return Promise.resolve(true);
        },
    });
    await mountSidebar();
    // W13 (BL-067): the name is the visible text and changes with the state; no state attribute on top ("Collapse sidebar, expanded")
    expect('.o_glass_sidebar_toggle').not.toHaveAttribute('aria-expanded');
    expect('.o_glass_sidebar_toggle').not.toHaveAttribute('aria-label');
    expect('.o_glass_sidebar_toggle .o_glass_sidebar_toggle_label').toHaveText('Collapse sidebar');
    await click('.o_glass_sidebar_toggle');
    await animationFrame();
    expect('.o_glass_sidebar_toggle .o_glass_sidebar_toggle_label').toHaveText('Expand sidebar');
    expect(writes).toEqual([['res.users', [user.userId], { sidebar_type: 'small' }]]);
    expect(document.body.classList.contains('mk_sidebar_type_small')).toBe(true);
    expect(document.body.classList.contains('mk_sidebar_type_large')).toBe(false);
    await click('.o_glass_sidebar_toggle');
    expect(writes.at(-1)[2]).toEqual({ sidebar_type: 'large' });
    expect(document.body.classList.contains('mk_sidebar_type_large')).toBe(true);
});

test.tags('kakigori_theme');
test('sidebar arrow keys move focus between apps', async () => {
    await mountSidebar();
    queryFirst('.mk_apps_sidebar_menu .nav-link').focus();
    await press('ArrowDown');
    expect('.mk_apps_sidebar_menu li:eq(1) .nav-link').toBeFocused();
    await press('ArrowUp');
    expect('.mk_apps_sidebar_menu li:eq(0) .nav-link').toBeFocused();
});

test.tags('kakigori_theme');
test('sidebar toggle rolls back when the write fails and ignores clicks while saving', async () => {
    let calls = 0;
    mockService('orm', {
        write() {
            calls++;
            return Promise.reject(new Error('offline'));
        },
    });
    const bar = await mountSidebar();
    patchWithCleanup(console, { error: () => {} });
    bar.glassShell.sidebarType = 'large';
    const first = bar.onGlassToggle();
    const second = bar.onGlassToggle(); // ignored: a write is in flight
    expect(shellState.sidebarType).toBe('small');
    await expect(first).rejects.toThrow('offline');
    await second;
    expect(calls).toBe(1);
    expect(shellState.sidebarType).toBe('large');
    expect(document.body.classList.contains('mk_sidebar_type_large')).toBe(true);
    expect(document.body.classList.contains('mk_sidebar_type_small')).toBe(false);
});

test.tags('kakigori_theme');
test('presence control drops the optimistic value when the status call fails', async () => {
    mockService('mail.store', { self: { im_status: 'online' } });
    onRpc('/mail/set_manual_im_status', () => {
        throw new Error('nope');
    });
    const control = await mountWithCleanup(GlassImStatus);
    await expect(control.onSelect('busy')).rejects.toThrow();
    await animationFrame();
    expect('.o_glass_presence_opt[aria-checked=true]').toHaveAttribute('data-status', 'online');
});

test.tags('kakigori_theme');
test('presence control arrow keys move between statuses', async () => {
    mockService('mail.store', { self: { im_status: 'online' } });
    await mountWithCleanup(GlassImStatus);
    queryFirst('.o_glass_presence_opt').focus();
    await press('ArrowRight');
    expect('.o_glass_presence_opt:eq(1)').toBeFocused();
    await press('End');
    expect('.o_glass_presence_opt:eq(3)').toBeFocused();
});

test.tags('kakigori_theme');
test('roving focus in a right-to-left container swaps the horizontal arrows', () => {
    const container = document.createElement('div');
    container.dir = 'rtl';
    container.innerHTML = '<button class="i">a</button><button class="i">b</button><button class="i">c</button>';
    document.body.append(container);
    const [a, b, c] = container.querySelectorAll('.i');
    const key = (target, k, horizontal = true) => {
        const ev = new KeyboardEvent('keydown', { key: k, cancelable: true });
        Object.defineProperty(ev, 'target', { value: target });
        return rovingFocus(ev, container, '.i', { horizontal });
    };
    expect(key(b, 'ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(a); // previous item
    key(a, 'ArrowLeft');
    expect(document.activeElement).toBe(b); // next item
    key(c, 'ArrowLeft');
    expect(document.activeElement).toBe(a); // wraps
    // vertical lists do not depend on the direction
    key(a, 'ArrowDown', false);
    expect(document.activeElement).toBe(b);
    container.remove();
});

test.tags('kakigori_theme');
test('user menu: the keyboard reaches the four presence radios', async () => {
    mockService('mail.store', { self: { im_status: 'online' } });
    await mountWithCleanup(UserMenu);
    await contains('.o_user_menu .dropdown-toggle').click();
    await animationFrame();
    const reached = new Set();
    for (let i = 0; i < 20; i++) {
        await press('ArrowDown');
        const status = document.activeElement?.dataset?.status;
        if (document.activeElement?.classList.contains('o_glass_presence_opt')) {
            reached.add(status);
        }
    }
    expect([...reached].sort()).toEqual(['away', 'busy', 'offline', 'online']);
});

test.tags('kakigori_theme');
test('launcher: opening it focuses the search, typing filters and Enter opens the first match', async () => {
    const palette = [];
    mockService('command', {
        openMainPalette(config) {
            palette.push(config);
        },
    });
    const selected = [];
    await openLauncher();
    patchWithCleanup(getService('menu'), {
        selectMenu(menu) {
            selected.push(menu);
        },
    });
    expect('.o_glass_launcher_input').toBeFocused();
    await fill('cont');
    await animationFrame();
    expect('.mk_app_menu .o_app').toHaveCount(1);
    await press('Enter');
    expect(selected).toEqual([2]);
    expect(palette).toHaveLength(0);
});

test.tags('kakigori_theme');
test('launcher search starts empty every time the menu opens', async () => {
    await openLauncher();
    await click('.o_glass_launcher_input');
    await fill('cont');
    await animationFrame();
    expect('.mk_app_menu .o_app').toHaveCount(1);
    getMockEnv().bus.trigger('ACTION_MANAGER:UI-UPDATED');
    await animationFrame();
    expect('.mk_app_menu').toHaveCount(0);
    await contains('.o_navbar_apps_menu button.dropdown-toggle').click();
    await animationFrame();
    expect('.o_glass_launcher_input').toHaveValue('');
    expect('.mk_app_menu .o_app').toHaveCount(3);
});

// ----------------------------------------------------------------------
// W13: phone menu panel (BL-062, BL-064)
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('phone hamburger is named; Escape closes the menu panel and focus returns to the toggle (BL-062, BL-064)', async () => {
    patchWithCleanup(uiUtils, { isSmall: () => true });
    patchWithCleanup(user, {
        get activeCompany() {
            return { id: 1, has_background_image: false };
        },
    });
    defineMenus(LAUNCHER_MENUS, { mode: 'replace' });
    await mountWithCleanup(NavBar);
    expect('a.o_menu_toggle').toHaveAttribute('aria-label', 'Menu');
    expect('a.o_menu_toggle').toHaveAttribute('aria-expanded', 'false');
    await click('a.o_menu_toggle');
    await advanceTime(300);
    await animationFrame();
    // the panel itself (a portal + Transition of core) and its focus handling are covered by the live matrix; here the state
    expect('a.o_menu_toggle').toHaveAttribute('aria-expanded', 'true');
    await press('Escape');
    await advanceTime(400);
    await animationFrame();
    expect('a.o_menu_toggle').toHaveAttribute('aria-expanded', 'false');
    expect('a.o_menu_toggle').toBeFocused();
});

test.tags('kakigori_theme');
test('backend skip links focus the content and the application menu (BL-070)', async () => {
    await mountShell('iconbar');
    expect('.o_glass_skip a.o_glass_skip_link').toHaveCount(2);
    expect(queryAllTexts('.o_glass_skip a.o_glass_skip_link')).toEqual(['Skip to content', 'Skip to app menu']);
    await click('.o_glass_skip a:eq(0)');
    expect(queryFirst('.o_action_manager').contains(document.activeElement)).toBe(true);
    await click('.o_glass_skip a:eq(1)');
    expect('.o_glass_menu_panel .o_glass_panel_item').toBeFocused();
});
