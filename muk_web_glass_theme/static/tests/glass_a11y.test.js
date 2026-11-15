import { Component, xml } from '@odoo/owl';
import { describe, expect, getFixture, test } from '@odoo/hoot';
import { click, press, queryAll, queryFirst } from '@odoo/hoot-dom';
import { animationFrame } from '@odoo/hoot-mock';

import { Notebook } from '@web/core/notebook/notebook';
import { mountWithCleanup, patchTranslations } from '@web/../tests/web_test_helpers';

import { defineMailModels } from '@mail/../tests/mail_test_helpers';

import { repairAria, repairLandmarks } from '@muk_web_glass_theme/webclient/a11y/a11y';

describe.current.tags('desktop');
defineMailModels();

/** Parse a constant markup string of the test into the fixture (never data from the page). */
function mount(html) {
    const fixture = getFixture();
    fixture.innerHTML = `<div class="o_web_client">${html}</div>`;
    return fixture;
}

test.tags('muk_web_glass_theme');
test('repairAria removes aria-selected where the role cannot carry it and keeps it where it can (BL-065)', () => {
    const fixture = mount(`
        <input id="c" role="combobox" aria-selected="false"/>
        <div id="f" class="o_searchview_facet" aria-selected="true"></div>
        <div role="listbox"><div id="o" role="option" aria-selected="true">x</div></div>
        <div role="tablist"><a id="t" role="tab" aria-selected="false">t</a></div>`);
    repairAria(fixture);
    expect('#c').not.toHaveAttribute('aria-selected');
    expect('#f').not.toHaveAttribute('aria-selected');
    expect('#o').toHaveAttribute('aria-selected', 'true');
    expect('#t').toHaveAttribute('aria-selected', 'false');
});

test.tags('muk_web_glass_theme');
test('repairAria: the navbar is not a menu, avatars and icons get valid semantics (BL-066, BL-065)', () => {
    const fixture = mount(`
        <div class="o_menu_sections" role="menu"><a id="s" class="dropdown-item" role="menuitem" href="#">Sec</a></div>
        <div class="o_menu_systray" role="menu"><button id="y" role="menuitem">Y</button></div>
        <a id="b" class="o_menu_brand" role="menuitem" href="#">App</a>
        <div id="m" class="o-mail-Message-avatarContainer" aria-label="Open card"><img id="i"/></div>
        <i id="g" role="image"></i>
        <div id="l" class="o_searchview_facet" role="listitem" aria-label="search" tabindex="0">Mine</div>`);
    repairAria(fixture);
    for (const id of ['#s', '#y', '#b']) {
        expect(id).not.toHaveAttribute('role');
    }
    expect('.o_menu_sections').not.toHaveAttribute('role');
    expect('.o_menu_systray').not.toHaveAttribute('role');
    expect('#m').not.toHaveAttribute('aria-label');
    expect('#i').toHaveAttribute('alt', '');
    expect('#g').toHaveAttribute('role', 'img');
    expect('#l').not.toHaveAttribute('role');
    expect('#l').not.toHaveAttribute('aria-label');
});

test.tags('muk_web_glass_theme');
test('repairAria names icon-only controls, never overwrites a name and never turns page text into markup', () => {
    const evil = '<img src=x onerror="window.__glassPwn=1">';
    patchTranslations(); // _t() throws until translations are loaded
    const fixture = mount(`
        <button id="back" class="o_back_button"></button>
        <button id="named" class="o_back_button" aria-label="Go back"></button>
        <div class="o_cp_switch_buttons"><button id="sw"></button></div>
        <div class="o_control_panel_navigation"><button id="srch" class="btn"><i class="fa fa-search"></i></button></div>
        <a id="call" class="o_phone_form_link" href="tel:1"></a>
        <a id="sms" class="o_field_phone_sms" href="sms:1"></a>
        <img id="withalt" alt="Photo"/>
        <span id="evil" class="o_searchview_facet_label" role="button"></span>`);
    delete window.__glassPwn;
    queryFirst('#evil').dataset.note = evil;
    repairAria(fixture);
    expect('#back').toHaveAttribute('aria-label', 'Back');
    expect('#named').toHaveAttribute('aria-label', 'Go back');
    expect('#sw').toHaveAttribute('aria-label', 'Switch view');
    expect('#srch').toHaveAttribute('aria-label', 'Search');
    expect('#call').toHaveAttribute('aria-label', 'Call');
    expect('#sms').toHaveAttribute('aria-label', 'Send SMS');
    expect('#withalt').toHaveAttribute('alt', 'Photo');
    expect('#evil').toHaveAttribute('aria-label', 'Filter');
    expect(queryAll('img[src=x]')).toHaveLength(0);
    expect(window.__glassPwn).toBe(undefined);
});

test.tags('muk_web_glass_theme');
test('repairAria on a subtree repairs its root and descendants only; native option / row keep aria-selected', () => {
    const fixture = mount(`
        <div id="scope"><input id="in" role="combobox" aria-selected="false"/></div>
        <input id="out" role="combobox" aria-selected="false"/>
        <select><option id="opt" aria-selected="true">a</option></select>
        <table><tbody><tr id="row" aria-selected="true"><td>x</td></tr></tbody></table>`);
    repairAria(queryFirst('#scope'));
    expect('#in').not.toHaveAttribute('aria-selected');
    expect('#out').toHaveAttribute('aria-selected', 'false'); // outside the repaired subtree
    repairAria(queryFirst('#in')); // the root itself
    repairAria(fixture);
    expect('#out').not.toHaveAttribute('aria-selected');
    expect('#opt').toHaveAttribute('aria-selected', 'true');
    expect('#row').toHaveAttribute('aria-selected', 'true');
});

test.tags('muk_web_glass_theme');
test('Discuss becomes the main landmark only when the page has none (BL-060)', () => {
    mount('<div id="d" class="o-mail-Discuss"></div>');
    repairLandmarks();
    expect('#d').toHaveAttribute('role', 'main');
    mount('<main></main><div id="d2" class="o-mail-Discuss"></div>');
    repairLandmarks();
    expect('#d2').not.toHaveAttribute('role');
});

test.tags('muk_web_glass_theme');
test('an invalid field gets aria-invalid and a description, and loses them when it becomes valid (BL-084)', () => {
    patchTranslations();
    const fixture = mount(`
        <div id="req" class="o_field_widget o_field_invalid o_required_modifier"><input id="a"/></div>
        <div id="inv" class="o_field_widget o_field_invalid"><input id="b"/></div>
        <div id="ok" class="o_field_widget"><input id="c"/></div>`);
    repairAria(fixture);
    expect('#a').toHaveAttribute('aria-invalid', 'true');
    expect('#a').toHaveAttribute('aria-description', 'This field is required');
    expect('#b').toHaveAttribute('aria-description', 'This value is not valid');
    expect('#c').not.toHaveAttribute('aria-invalid');
    // the field becomes valid: only what the repair set is taken back
    queryFirst('#req').classList.remove('o_field_invalid');
    repairAria(queryFirst('#req'));
    expect('#a').not.toHaveAttribute('aria-invalid');
    expect('#a').not.toHaveAttribute('aria-description');
    expect('#b').toHaveAttribute('aria-invalid', 'true');
});

test.tags('muk_web_glass_theme');
test('an input that was invalid in the page itself keeps its own aria-invalid (BL-084)', () => {
    const fixture = mount(`<div class="o_field_widget"><input id="own" aria-invalid="true"/></div>`);
    repairAria(fixture);
    expect('#own').toHaveAttribute('aria-invalid', 'true');
});

// ---------------------------------------------------------------------------
// W17 (FF-4): a notebook that says it is a tablist behaves like one
// ---------------------------------------------------------------------------

class PageOne extends Component {
    static template = xml`<p class="o_w17_page">one</p>`;
    static props = ['*'];
}
class PageTwo extends Component {
    static template = xml`<p class="o_w17_page">two</p>`;
    static props = ['*'];
}
class PageThree extends Component {
    static template = xml`<p class="o_w17_page">three</p>`;
    static props = ['*'];
}

test.tags('muk_web_glass_theme');
test('notebook tabs: aria-selected, one tab stop, arrows and Home / End move the focus, Space opens (W17, FF-4)', async () => {
    await mountWithCleanup(Notebook, {
        props: {
            pages: [
                { Component: PageOne, title: 'One', name: 'one' },
                { Component: PageTwo, title: 'Two', name: 'two' },
                { Component: PageThree, title: 'Three', name: 'three' },
            ],
        },
    });
    expect('ul[role="tablist"] a[role="tab"]').toHaveCount(3);
    expect('a[role="tab"]:eq(0)').toHaveAttribute('aria-selected', 'true');
    expect('a[role="tab"]:eq(1)').toHaveAttribute('aria-selected', 'false');
    expect(queryAll('a[role="tab"]').map((tab) => tab.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    expect('.tab-pane').toHaveAttribute('role', 'tabpanel');
    queryFirst('a[role="tab"]').focus();
    await press('ArrowRight');
    expect(document.activeElement).toBe(queryAll('a[role="tab"]')[1]);
    await press('End');
    expect(document.activeElement).toBe(queryAll('a[role="tab"]')[2]);
    await press('ArrowRight');
    expect(document.activeElement).toBe(queryAll('a[role="tab"]')[0]); // wraps
    await press('ArrowRight');
    await press(' ');
    await animationFrame();
    await animationFrame();
    expect('.o_w17_page').toHaveText('two');
    expect('a[role="tab"]:eq(1)').toHaveAttribute('aria-selected', 'true');
    expect('a[role="tab"]:eq(0)').toHaveAttribute('aria-selected', 'false');
    expect(queryAll('a[role="tab"]').map((tab) => tab.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
    await click('a[role="tab"]:eq(2)');
    await animationFrame();
    await animationFrame();
    expect('a[role="tab"]:eq(2)').toHaveAttribute('aria-selected', 'true');
});

test.tags('muk_web_glass_theme');
test('repairAria names an icon-only top bar button by its title and keeps a name it has (W17)', () => {
    const fixture = mount(`
        <nav class="o_main_navbar"><div class="o_menu_systray">
            <button id="robot" title="MuK AI"><i class="fa fa-android"></i></button>
            <button id="named" title="Clock" aria-label="Activities"><i class="fa fa-clock-o"></i></button>
            <button id="texty" title="Hint">Visible text</button>
        </div></nav>`);
    repairAria(fixture);
    expect('#robot').toHaveAttribute('aria-label', 'MuK AI');
    expect('#named').toHaveAttribute('aria-label', 'Activities');
    expect('#texty').not.toHaveAttribute('aria-label');
});
