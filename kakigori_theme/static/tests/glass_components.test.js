import { after, describe, expect, getFixture, test } from '@odoo/hoot';

describe.current.tags('desktop');

// Option attributes live on <html data-glass-*> (templates/webclient.xml). Each test sets what it needs
// and restores the previous attributes afterwards.
// Several calls per test are fine: the original attribute values are recorded once, on first touch.
let originals = null;
function setGlass(attrs = {}) {
    const root = document.documentElement;
    if (!originals) {
        originals = new Map();
        after(() => {
            for (const [name, value] of originals) {
                if (value === null) {
                    root.removeAttribute(name);
                } else {
                    root.setAttribute(name, value);
                }
            }
            originals = null;
        });
    }
    for (const [key, value] of Object.entries({ variant: 'clear', ...attrs })) {
        const name = `data-glass-${key}`;
        if (!originals.has(name)) {
            originals.set(name, root.getAttribute(name));
        }
        root.setAttribute(name, value);
    }
}

function mount(html) {
    const fixture = getFixture();
    fixture.innerHTML = html;
    return fixture;
}

const css = (el, prop, pseudo) => getComputedStyle(el, pseudo)[prop];
const rootVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

test.tags('kakigori_theme');
test('buttons option changes --btn-r and the real .btn-primary radius', () => {
    const fixture = mount('<button class="btn btn-primary">Save</button>');
    const button = fixture.querySelector('.btn-primary');
    setGlass({ buttons: 'rounded' });
    expect(css(button, 'borderRadius')).toBe('8px');
    setGlass({ buttons: 'pill' });
    expect(rootVar('--btn-r')).toBe('999px');
    expect(css(button, 'borderRadius')).toBe('999px');
    setGlass({ buttons: 'square' });
    expect(rootVar('--btn-r')).toBe('2px');
    expect(css(button, 'borderRadius')).toBe('2px');
});

test.tags('kakigori_theme');
test('soft buttons use the translucent accent, sizes and disabled state follow the sheet', () => {
    const fixture = mount(`
        <button class="btn btn-primary" id="a">A</button>
        <button class="btn btn-primary btn-sm" id="s">S</button>
        <button class="btn btn-primary btn-lg" id="l">L</button>
        <button class="btn btn-primary" id="d" disabled>D</button>`);
    setGlass({ buttons: 'rounded' });
    const solid = css(fixture.querySelector('#a'), 'backgroundColor');
    setGlass({ buttons: 'soft' });
    const soft = css(fixture.querySelector('#a'), 'backgroundColor');
    expect(soft).not.toBe(solid);
    expect(fixture.querySelector('#s').getBoundingClientRect().height).toBe(28);
    expect(fixture.querySelector('#a').getBoundingClientRect().height).toBe(34);
    expect(fixture.querySelector('#l').getBoundingClientRect().height).toBe(40);
    expect(css(fixture.querySelector('#d'), 'opacity')).toBe('0.45');
    expect(rootVar('--focus-ring')).toMatch(/^0 0 0 2px .+, 0 0 0 4px .+$/);
});

test.tags('kakigori_theme');
test('field option drives border / radius of .o_input', () => {
    const fixture = mount('<input class="o_input" value="x"/>');
    const input = fixture.querySelector('input');
    setGlass({ field: 'filled' });
    expect(css(input, 'borderRadius')).toBe('8px');
    expect(css(input, 'borderTopColor')).not.toBe('rgba(0, 0, 0, 0)');
    setGlass({ field: 'outlined' });
    // W13 (BL-046): the outlined field edge is --control-edge (3:1), no longer the --border-strong hairline
    expect(rootVar('--fld-bd')).toMatch(/^1px solid oklch\(\.55 \.012 265\)$/);
    setGlass({ field: 'underline' });
    expect(css(input, 'borderRadius')).toBe('0px');
    expect(css(input, 'borderTopColor')).toBe('rgba(0, 0, 0, 0)');
    expect(css(input, 'borderBottomWidth')).toBe('1px');
    expect(css(input, 'backgroundColor')).toBe('rgba(0, 0, 0, 0)');
});

test.tags('kakigori_theme');
test('checkbox option sets the shape, on = accent, switch is 36x20', () => {
    const fixture = mount(`
        <div class="o-checkbox form-check"><input type="checkbox" class="form-check-input" id="off"/></div>
        <div class="o-checkbox form-check"><input type="checkbox" class="form-check-input" id="on" checked/></div>
        <div class="o_field_boolean"><div class="o-checkbox form-check"><input type="checkbox" class="form-check-input" id="bool"/></div></div>
        <div class="form-check form-switch"><input type="checkbox" class="form-check-input" id="native"/></div>`);
    const off = fixture.querySelector('#off');
    const on = fixture.querySelector('#on');
    setGlass({ checkbox: 'square' });
    expect(css(off, 'borderRadius')).toBe('3px');
    setGlass({ checkbox: 'rounded' });
    expect(css(off, 'borderRadius')).toBe('5px');
    setGlass({ checkbox: 'circle' });
    expect(css(off, 'borderRadius')).toBe('50%');
    expect(css(on, 'backgroundColor')).not.toBe(css(off, 'backgroundColor'));
    expect(css(on, 'borderTopColor')).toBe(css(on, 'backgroundColor'));
    expect(css(on, 'backgroundImage')).toMatch(/^url\("data:image\/svg\+xml,/);
    // native switch is always the 36x20 track
    expect(css(fixture.querySelector('#native'), 'width')).toBe('36px');
    expect(css(fixture.querySelector('#native'), 'height')).toBe('20px');
    // the switch option affects boolean fields only
    expect(css(fixture.querySelector('#bool'), 'width')).toBe('16px');
    setGlass({ checkbox: 'switch' });
    expect(css(fixture.querySelector('#bool'), 'width')).toBe('36px');
    expect(css(fixture.querySelector('#bool'), 'height')).toBe('20px');
    expect(css(off, 'width')).toBe('16px');
});

test.tags('kakigori_theme');
test('radio option: dot / ring / filled borders, segmented keeps the input focusable', () => {
    const fixture = mount(`
        <div class="o_field_radio"><div role="radiogroup">
            <div class="form-check o_radio_item"><input type="radio" name="r" class="form-check-input o_radio_input" id="r1" checked/><label class="form-check-label" for="r1">A</label></div>
            <div class="form-check o_radio_item"><input type="radio" name="r" class="form-check-input o_radio_input" id="r2"/><label class="form-check-label" for="r2">B</label></div>
        </div></div>`);
    const checked = fixture.querySelector('#r1');
    setGlass({ radio: 'dot' });
    expect(css(checked, 'borderTopWidth')).toBe('5px');
    setGlass({ radio: 'ring' });
    expect(css(checked, 'borderTopWidth')).toBe('2px');
    expect(css(checked, 'backgroundImage')).toMatch(/radial-gradient/);
    setGlass({ radio: 'filled' });
    expect(css(checked, 'borderTopWidth')).toBe('1px');
    expect(css(checked, 'backgroundImage')).toMatch(/^url\("data:image\/svg\+xml,/);
    setGlass({ radio: 'segmented' });
    // never display:none / visibility:hidden: the input must stay keyboard-focusable
    expect(css(checked, 'display')).not.toBe('none');
    expect(css(checked, 'visibility')).toBe('visible');
    expect(css(checked, 'opacity')).toBe('0');
    expect(css(fixture.querySelector('[role=radiogroup]'), 'borderRadius')).toBe('999px');
});

test.tags('kakigori_theme');
test('tabs option switches between underline, pills, boxed and segmented', () => {
    const fixture = mount(`
        <div class="o_notebook"><div class="o_notebook_headers"><ul class="nav nav-tabs">
            <li class="nav-item"><a class="nav-link active" href="#">One</a></li>
            <li class="nav-item"><a class="nav-link" href="#">Two</a></li>
        </ul></div></div>
        <span id="probe" style="background:var(--acc);color:var(--acc)"></span>`);
    const active = fixture.querySelector('.nav-link.active');
    const tabs = fixture.querySelector('.nav-tabs');
    setGlass({ tabs: 'underline' });
    const accent = css(fixture.querySelector('#probe'), 'backgroundColor');
    expect(css(active, 'borderBottomColor')).toBe(accent);
    expect(css(active, 'borderBottomWidth')).toBe('2px');
    setGlass({ tabs: 'pills' });
    expect(css(active, 'borderRadius')).toBe('999px');
    expect(css(active, 'backgroundColor')).toBe(accent);
    setGlass({ tabs: 'boxed' });
    expect(css(active, 'borderTopWidth')).toBe('1px');
    expect(css(active, 'borderTopColor')).toBe(accent);
    setGlass({ tabs: 'segmented' });
    expect(css(tabs, 'paddingTop')).toBe('3px');
    expect(css(active, 'boxShadow')).not.toBe('none');
});

test.tags('kakigori_theme');
test('popovers and dialogs are not blurred and follow the popup animation option', () => {
    const fixture = mount(`
        <div class="dropdown-menu show" id="dd"><a class="dropdown-item" href="#">Item</a></div>
        <div class="popover" id="po"></div>
        <div class="modal-content" id="mo"></div>`);
    // HOOT mocks animations (animation-name is forced to none), so assert the token the rules consume.
    setGlass({ 'popup-anim': 'zoom' });
    expect(rootVar('--glass-popup-anim')).toMatch(/^glass-zoom \.22s/);
    setGlass({ 'popup-anim': 'slide-up' });
    expect(rootVar('--glass-popup-anim')).toMatch(/^glass-up /);
    setGlass({ 'popup-anim': 'none' });
    expect(rootVar('--glass-popup-anim')).toBe('none');
    for (const id of ['#dd', '#po', '#mo']) {
        expect(css(fixture.querySelector(id), 'backdropFilter')).toBe('none');
    }
    expect(css(fixture.querySelector('.dropdown-item'), 'minHeight')).toBe('34px');
});

test.tags('kakigori_theme');
test('tag color index maps to a distinct hue and index 0 is neutral', () => {
    const fixture = mount(
        [0, 1, 4, 11]
            .map((i) => `<span class="o_tag o_badge badge rounded-pill o_tag_color_${i}" id="t${i}">x</span>`)
            .join('')
    );
    setGlass();
    const colors = [0, 1, 4, 11].map((i) => css(fixture.querySelector(`#t${i}`), 'color'));
    expect(new Set(colors).size).toBe(4);
    const bgs = [0, 1, 4, 11].map((i) => css(fixture.querySelector(`#t${i}`), 'backgroundColor'));
    expect(new Set(bgs).size).toBe(4);
});

test.tags('kakigori_theme');
test('font-size option scales the root so rem based components follow', () => {
    setGlass({ 'font-size': '16' });
    expect(Math.round(parseFloat(css(document.documentElement, 'fontSize')) * 0.875)).toBe(16);
    setGlass({ 'font-size': '13' });
    expect(Math.round(parseFloat(css(document.documentElement, 'fontSize')) * 0.875)).toBe(13);
});

test.tags('kakigori_theme');
test('breadcrumb list is transparent and its links use the token colors (no white box in dark)', () => {
    setGlass();
    const fixture = mount(`
        <ol class="breadcrumb"><li class="breadcrumb-item"><a href="#" id="crumb">Quotations</a></li>
        <li class="breadcrumb-item active">S00001</li></ol>`);
    const list = fixture.querySelector('.breadcrumb');
    expect(css(list, 'backgroundColor')).toBe('rgba(0, 0, 0, 0)');
    expect(css(fixture.querySelector('#crumb'), 'backgroundColor')).toBe('rgba(0, 0, 0, 0)');
});

test.tags('kakigori_theme');
test('radius tokens follow the variant radius: the scale steps and the inner step', () => {
    const fixture = mount('<div id="r_probe"></div>');
    const probe = fixture.querySelector('#r_probe');
    const radius = (token) => {
        probe.style.borderRadius = `var(${token})`;
        return css(probe, 'borderTopLeftRadius');
    };
    const steps = { '--r-inner': -2, '--r-sm': -4, '--r-md': 0, '--r-pop': 2, '--r-lg': 4, '--r-side': 6, '--r-xl': 8 };
    for (const [variant, base] of Object.entries({ clear: 12, aurora: 18, graphite: 8 })) {
        setGlass({ variant });
        for (const [token, delta] of Object.entries(steps)) {
            expect(radius(token)).toBe(`${base + delta}px`, { message: `${token} in ${variant}` });
        }
    }
});

test.tags('kakigori_theme');
test('type scale tokens keep scaling with the text size option', () => {
    const fixture = mount('<div id="fs_probe"></div>');
    const probe = fixture.querySelector('#fs_probe');
    const size = (token) => {
        probe.style.fontSize = `var(${token})`;
        return parseFloat(css(probe, 'fontSize'));
    };
    const scale = { '--fs-xs': 11, '--fs-sm': 12, '--fs-md': 13, '--fs-lg': 14, '--fs-xl': 16 };
    for (const base of [12, 13, 15, 16]) {
        setGlass({ 'font-size': String(base) });
        for (const [token, px] of Object.entries(scale)) {
            const expected = (px * base) / 13;
            expect(Math.abs(size(token) - expected) < 0.01).toBe(true, {
                message: `${token} at ${base}px option: ${size(token)} instead of ${expected}`,
            });
        }
    }
});
