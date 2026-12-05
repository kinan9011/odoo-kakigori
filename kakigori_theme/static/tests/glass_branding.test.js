import { Component, xml } from '@odoo/owl';
import { afterEach, beforeEach, describe, expect, test } from '@odoo/hoot';
import { click, queryAllTexts } from '@odoo/hoot-dom';
import { animationFrame } from '@odoo/hoot-mock';

import { browser } from '@web/core/browser/browser';
import { Dialog } from '@web/core/dialog/dialog';
import { ErrorDialog, RPCErrorDialog, SessionExpiredDialog, WarningDialog } from '@web/core/errors/error_dialogs';
import { MainComponentsContainer } from '@web/core/main_components_container';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { ActionDialog } from '@web/webclient/actions/action_dialog';

import { getMockEnv, getService, mountWithCleanup, patchWithCleanup } from '@web/../tests/web_test_helpers';
import { defineMailModels } from '@mail/../tests/mail_test_helpers';

import { brandName, debrandOn, rebrand } from '@kakigori_theme/webclient/branding/branding';

describe.current.tags('desktop');
defineMailModels();

const EVIL = '"><img src=x onerror=window.__glassPwn=1>';
const BASE = { debrand: true, debrand_title: true, debrand_menu: true, debrand_errors: true, brand_name: 'Acme', help_url: '' };

let company;
let titleBackup;

function setCompany(glass, name = 'My <i>Company</i>') {
    company = { id: 1, name, glass: { ...BASE, ...glass } };
    patchWithCleanup(user, {
        get activeCompany() {
            return company;
        },
    });
}

beforeEach(() => {
    titleBackup = document.title;
    delete window.__glassPwn;
});
afterEach(() => {
    document.title = titleBackup;
});

function menuItem(id) {
    return registry.category('user_menuitems').get(id)(getMockEnv());
}

// ----------------------------------------------------------------------
// helpers
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('debrandOn needs the master switch and the sub switch', () => {
    setCompany({ debrand: false, debrand_menu: true });
    expect(debrandOn('menu')).toBe(false);
    setCompany({ debrand: true, debrand_menu: false });
    expect(debrandOn('menu')).toBe(false);
    setCompany({ debrand: true, debrand_menu: true });
    expect(debrandOn('menu')).toBe(true);
    expect(debrandOn('nothing')).toBe(false);
});

test.tags('kakigori_theme');
test('brandName falls back to the company name and rebrand replaces whole words as text', () => {
    setCompany({ brand_name: '  Acme  ' });
    expect(brandName()).toBe('Acme');
    setCompany({ brand_name: '' });
    expect(brandName()).toBe('My <i>Company</i>');
    setCompany({ brand_name: '$& $1 $$' });
    expect(rebrand('Odoo Server Error')).toBe('$& $1 $$ Server Error');
    expect(rebrand('Odoo Odoo')).toBe('$& $1 $$ $& $1 $$');
    expect(rebrand('Odooist')).toBe('Odooist');
    setCompany({ brand_name: 'Acme', debrand_errors: false });
    expect(rebrand('Odoo Warning')).toBe('Odoo Warning');
    setCompany({ brand_name: 'Acme', debrand: false });
    expect(rebrand('Odoo Warning')).toBe('Odoo Warning');
});

// ----------------------------------------------------------------------
// Browser tab title
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('the tab title falls back to the brand instead of Odoo, as plain text', async () => {
    setCompany({ brand_name: EVIL });
    await mountWithCleanup(MainComponentsContainer);
    const { syncTitle } = getService('glass_branding');
    document.title = 'Odoo';
    syncTitle();
    expect(document.title).toBe(EVIL);
    expect(document.querySelectorAll('title img')).toHaveLength(0);
    expect(window.__glassPwn).toBe(undefined);
    document.title = '(3) Odoo';
    syncTitle();
    expect(document.title).toBe(`(3) ${EVIL}`);
    // a real page title is left alone
    document.title = 'Sales - Quotations';
    syncTitle();
    expect(document.title).toBe('Sales - Quotations');
});

test.tags('kakigori_theme');
test('a brand named Odoo does not make the title observer rewrite the title forever', async () => {
    setCompany({ brand_name: 'Odoo' });
    await mountWithCleanup(MainComponentsContainer);
    const { syncTitle } = getService('glass_branding');
    const original = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
    let writes = 0;
    Object.defineProperty(document, 'title', {
        configurable: true,
        get: () => original.get.call(document),
        set: (value) => {
            if (++writes > 20) {
                throw new Error('document.title is rewritten in a loop');
            }
            original.set.call(document, value);
        },
    });
    try {
        document.title = 'Odoo';
        for (let i = 0; i < 5; i++) {
            await animationFrame();
        }
        expect(writes).toBe(1); // only the write above: the observer found nothing to change
        syncTitle();
        expect(writes).toBe(1); // the title already is the brand: no write
        expect(document.title).toBe('Odoo');
    } finally {
        delete document.title;
    }
});

test.tags('kakigori_theme');
test('the tab title stays Odoo while the title switch or the master switch is off', async () => {
    setCompany({ debrand_title: false });
    await mountWithCleanup(MainComponentsContainer);
    const { syncTitle } = getService('glass_branding');
    document.title = 'Odoo';
    syncTitle();
    expect(document.title).toBe('Odoo');
    setCompany({ debrand: false });
    document.title = '(2) Odoo';
    syncTitle();
    expect(document.title).toBe('(2) Odoo');
});

// ----------------------------------------------------------------------
// User menu
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('Help points to the custom https link, a forged value is ignored', () => {
    const opened = [];
    patchWithCleanup(browser, { open: (...args) => opened.push(args) });
    setCompany({ help_url: 'https://help.example.com/docs', debrand: false });
    const item = menuItem('support');
    expect(item.href).toBe('https://help.example.com/docs');
    item.callback();
    expect(opened).toEqual([['https://help.example.com/docs', '_blank', 'noopener']]);

    for (const forged of ['javascript:alert(1)', 'data:text/html,x', 'http://help.example.com', '//help.example.com']) {
        setCompany({ help_url: forged, debrand: false });
        const plain = menuItem('support');
        expect(plain.href).not.toBe(forged);
        expect(plain.show?.() ?? true).toBe(true);
        plain.callback();
        expect(opened.some(([url]) => url === forged)).toBe(false);
    }
});

test.tags('kakigori_theme');
test('Help is hidden without a link when Odoo links are removed, and My Odoo.com Account too', () => {
    setCompany({ help_url: '', debrand_menu: true });
    expect(menuItem('support').show()).toBe(false);
    expect(menuItem('odoo_account').show()).toBe(false);
    setCompany({ help_url: 'https://help.example.com', debrand_menu: true });
    expect(menuItem('support').href).toBe('https://help.example.com');
    expect(menuItem('odoo_account').show()).toBe(false);
    setCompany({ help_url: '', debrand_menu: false });
    expect(menuItem('support').show?.() ?? true).toBe(true);
    expect(menuItem('odoo_account').show()).toBe(true);
    setCompany({ help_url: '', debrand: false });
    expect(menuItem('support').show?.() ?? true).toBe(true);
    expect(menuItem('odoo_account').show()).toBe(true);
});

// ----------------------------------------------------------------------
// Dialog titles
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('warning dialog titles use the brand as text', async () => {
    setCompany({ brand_name: EVIL });
    await mountWithCleanup(MainComponentsContainer);
    getService('dialog').add(WarningDialog, { message: 'Something happened' });
    await animationFrame();
    expect('.modal-title').toHaveText(`${EVIL} Warning`);
    expect('.modal-title img').toHaveCount(0);
    expect(window.__glassPwn).toBe(undefined);
});

test.tags('kakigori_theme');
test('warning dialog titles stay Odoo when the error switch is off', async () => {
    setCompany({ debrand_errors: false });
    await mountWithCleanup(MainComponentsContainer);
    getService('dialog').add(WarningDialog, { message: 'Something happened' });
    await animationFrame();
    expect('.modal-title').toHaveText('Odoo Warning');
});

test.tags('kakigori_theme');
test('the technical title of an error dialog is branded', async () => {
    setCompany({ brand_name: 'Acme' });
    await mountWithCleanup(MainComponentsContainer);
    getService('dialog').add(RPCErrorDialog, {
        type: 'server',
        name: 'RPC_ERROR',
        message: 'm',
        traceback: 't',
        data: { debug: '' },
    });
    await animationFrame();
    await click('.o_error_dialog button.btn-link');
    await animationFrame();
    expect(queryAllTexts('.o_error_detail b')).toEqual(['Acme Server Error']);
});

test.tags('kakigori_theme');
test('the session expired dialog is branded', async () => {
    setCompany({ brand_name: 'Acme' });
    await mountWithCleanup(MainComponentsContainer);
    getService('dialog').add(SessionExpiredDialog, {});
    await animationFrame();
    expect('.modal-title').toHaveText('Acme Session Expired');
    expect('.modal-body').toHaveText(/Your Acme session expired/);
});

test.tags('kakigori_theme');
test('session expired dialog keeps the Odoo wording when debranding is off', async () => {
    setCompany({ debrand: false });
    await mountWithCleanup(MainComponentsContainer);
    getService('dialog').add(SessionExpiredDialog, {});
    await animationFrame();
    expect('.modal-title').toHaveText('Odoo Session Expired');
    expect('.modal-body').toHaveText(/Your Odoo session expired/);
});

class PlainDialog extends Component {
    static template = xml`<Dialog>Body</Dialog>`;
    static components = { Dialog };
    static props = ['*'];
}

test.tags('kakigori_theme');
test('an error dialog keeps core title handling while the error switch is off (kakigori#322)', async () => {
    setCompany({ debrand_errors: false });
    const titles = [];
    patchWithCleanup(ErrorDialog.prototype, {
        setup() {
            super.setup(...arguments);
            titles.push(this.title);
        },
    });
    await mountWithCleanup(MainComponentsContainer);
    getService('dialog').add(ErrorDialog, { name: 'n', message: 'm', traceback: 't' });
    await animationFrame();
    expect(titles).toEqual([undefined]); // core falls back to its own static title; we must not set one
    await click('.o_error_dialog button.btn-link');
    await animationFrame();
    expect(queryAllTexts('.o_error_detail b')).toEqual(['Odoo Error']);
});

test.tags('kakigori_theme');
test('an error dialog title is branded while the error switch is on (kakigori#322)', async () => {
    setCompany({ brand_name: 'Acme' });
    await mountWithCleanup(MainComponentsContainer);
    getService('dialog').add(ErrorDialog, { name: 'n', message: 'm', traceback: 't' });
    await animationFrame();
    await click('.o_error_dialog button.btn-link');
    await animationFrame();
    expect(queryAllTexts('.o_error_detail b')).toEqual(['Acme Error']);
});

test.tags('kakigori_theme');
test('a dialog without a title shows the brand, and "Odoo" when debranding is off (kakigori#322)', async () => {
    setCompany({ brand_name: 'Acme' });
    await mountWithCleanup(MainComponentsContainer);
    getService('dialog').add(PlainDialog);
    await animationFrame();
    expect('.modal-title').toHaveText('Acme');
    expect(Dialog.defaultProps.title).toBe('Acme');
    expect(ActionDialog.defaultProps.title).toBe('Acme');
    // a Save in the drawer applies at once: the default follows the options, it is not frozen at load
    company.glass.debrand = false;
    expect(Dialog.defaultProps.title).toBe('Odoo');
    expect(ActionDialog.defaultProps.title).toBe('Odoo');
    getService('dialog').add(PlainDialog);
    await animationFrame();
    expect(queryAllTexts('.modal-title')).toEqual(['Acme', 'Odoo']);
});

test.tags('kakigori_theme');
test('an action dialog without a title shows the brand only while the error switch is on (kakigori#322)', async () => {
    class Body extends Component {
        static template = xml`<div class="o_body">Hi</div>`;
        static props = ['*'];
    }
    setCompany({ brand_name: 'Acme' });
    await mountWithCleanup(MainComponentsContainer);
    getService('dialog').add(ActionDialog, { ActionComponent: Body, actionProps: {} });
    await animationFrame();
    expect('.modal-title').toHaveText('Acme');
    company.glass.debrand_errors = false;
    getService('dialog').add(ActionDialog, { ActionComponent: Body, actionProps: {} });
    await animationFrame();
    expect(queryAllTexts('.modal-title')).toEqual(['Acme', 'Odoo']);
});

// ----------------------------------------------------------------------
// Enterprise upgrade prompts (CSS)
// ----------------------------------------------------------------------

test.tags('kakigori_theme');
test('upgrade settings are hidden only while the debrand attribute is set', async () => {
    const root = document.documentElement;
    const fixture = document.createElement('div');
    fixture.innerHTML =
        '<div class="o_setting_box" id="up1"><div class="o_field_upgrade_boolean"></div></div>' +
        '<div class="o_setting_box" id="up2"><span class="o_enterprise_label">Enterprise</span></div>' +
        '<div class="o_setting_box" id="plain"><div class="o_field_boolean"></div></div>';
    document.body.append(fixture);
    const display = (id) => getComputedStyle(fixture.querySelector(`#${id}`)).display;
    try {
        delete root.dataset.glassDebrandUpgrade;
        expect([display('up1'), display('up2'), display('plain')]).not.toInclude('none');
        root.dataset.glassDebrandUpgrade = '1';
        expect(display('up1')).toBe('none');
        expect(display('up2')).toBe('none');
        expect(display('plain')).not.toBe('none');
    } finally {
        delete root.dataset.glassDebrandUpgrade;
        fixture.remove();
    }
});
