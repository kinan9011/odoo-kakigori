import { describe, expect, test } from '@odoo/hoot';

import {
    accentContrastOk,
    accentForeground,
    applyGlassAccent,
    clampAccent,
    hexLuminance,
} from '@muk_web_glass_theme/core/glass_accent';

describe.current.tags('desktop');

function apply(glass) {
    const el = document.createElement('div');
    applyGlassAccent(el, glass);
    return el;
}

test.tags('muk_web_glass_theme');
test('valid custom accents are set per mode', () => {
    const el = apply({ accent_custom_light: '#2f5bd3', accent_custom_dark: '#ABC' });
    expect(el.style.getPropertyValue('--glass-acc-light')).toBe('#2f5bd3');
    expect(el.style.getPropertyValue('--glass-acc-dark')).toBe('#ABC');
    expect(el.style.getPropertyValue('--glass-acc-fg-light')).toBe('#fff');
    expect(el.style.getPropertyValue('--glass-acc-fg-dark')).toBe('#000');
});

test.tags('muk_web_glass_theme');
test('empty, missing and non-string accents remove the properties', () => {
    const el = apply({ accent_custom_light: '#2f5bd3' });
    applyGlassAccent(el, { accent_custom_light: '', accent_custom_dark: 5 });
    expect(el.style.getPropertyValue('--glass-acc-light')).toBe('');
    expect(el.style.getPropertyValue('--glass-acc-dark')).toBe('');
    applyGlassAccent(el, undefined);
    expect(el.style.getPropertyValue('--glass-acc-fg-light')).toBe('');
});

test.tags('muk_web_glass_theme');
test('invalid or malicious accents never reach the style', () => {
    const payloads = [
        'red',
        '#12345',
        '#1234567',
        '#12g456',
        '#ffffffff',
        '#fff;}body{display:none}',
        'url(https://evil.example/x)',
        '#fff\n',
        ' #fff',
        'expression(alert(1))',
    ];
    for (const value of payloads) {
        const el = apply({ accent_custom_light: value, accent_custom_dark: value });
        expect(el.style.getPropertyValue('--glass-acc-light')).toBe('');
        expect(el.style.getPropertyValue('--glass-acc-dark')).toBe('');
        expect(el.getAttribute('style') || '').toBe('');
    }
});

test.tags('muk_web_glass_theme');
test('luminance orders black below white', () => {
    expect(hexLuminance('#000')).toBeLessThan(hexLuminance('#808080'));
    expect(hexLuminance('#fff')).toBeCloseTo(1);
});

// Same table as FOREGROUND_CASES in tests/test_hardening.py: the server and the browser pick the same colour.
const FOREGROUND_CASES = [
    ['#f59e0b', '#000'],
    ['#7cb342', '#000'],
    ['#2f5bd3', '#fff'],
    ['#000', '#fff'],
    ['#fff', '#000'],
    ['#767676', '#000'],
    ['#009688', '#000'],
];

// Same table as ACCENT_CASES in tests/test_hardening.py: [accent, mode, readable on the worst surface].
const ACCENT_CASES = [
    ['#ffee00', 'light', false],
    ['#f8f8f8', 'light', false],
    ['#101010', 'dark', false],
    ['#000', 'dark', false],
    ['#fff', 'light', false],
    ['#123456', 'light', true],
    ['#112233', 'light', true],
    ['#000', 'light', true],
    ['#fff', 'dark', true],
    ['#abc', 'dark', true],
];

test.tags('muk_web_glass_theme');
test('text color on a custom accent is the better of black and white (>= AA)', () => {
    for (const [value, fg] of FOREGROUND_CASES) {
        const el = apply({ accent_custom_light: value });
        expect(el.style.getPropertyValue('--glass-acc-fg-light')).toBe(fg);
        expect(accentForeground(value)).toBe(fg);
    }
    // no grey level gets less than 4.5:1 from the chosen colour (the old #111 / 0.19 rule gave 4.32:1 at the crossover)
    for (let level = 0; level < 256; level++) {
        const lum = hexLuminance('#' + level.toString(16).padStart(2, '0').repeat(3));
        const black = (lum + 0.05) / 0.05;
        const white = 1.05 / (lum + 0.05);
        expect(Math.max(black, white)).toBeGreaterThan(4.5);
    }
});

test.tags('muk_web_glass_theme');
test('accentContrastOk follows the server rule for pale and dark accents', () => {
    for (const [value, mode, ok] of ACCENT_CASES) {
        expect(accentContrastOk(value, mode)).toBe(ok);
    }
});

// Same table as the one `test_js_clamp_fixtures_equal_the_python_clamp` reads: [colour, mode, clamped colour].
// Server (`contrast_math.clamp_accent`) and browser (`clampAccent`) must agree.
const CLAMP_CASES = [
    ['#ffee00', 'light', '#5e5700'],
    ['#ffff00', 'light', '#595900'],
    ['#ffffff', 'light', '#565656'],
    ['#2f5bd3', 'light', '#274eb6'],
    ['#00ff00', 'light', '#006400'],
    ['#ff00ff', 'light', '#960096'],
    ['#101010', 'dark', '#b7b7b7'],
    ['#000000', 'dark', '#b7b7b7'],
    ['#2f5bd3', 'dark', '#acb4e6'],
    ['#808080', 'dark', '#b7b7b7'],
    ['#ffee00', 'dark', '#ffee00'],
    ['#101010', 'light', '#101010'],
    ['#82c9b0', 'light', '#3a5d51'],
    ['#b791f7', 'dark', '#c4a8f8'],
    ['#0ed9c5', 'light', '#026057'],
    ['#ee6617', 'dark', '#f29f89'],
    ['#7f83d4', 'light', '#4f5187'],
    ['#1a8c82', 'dark', '#9fbdb9'],
];

test.tags('muk_web_glass_theme');
test('clampAccent equals the server clamp and keeps readable colours', () => {
    for (const [value, mode, expected] of CLAMP_CASES) {
        expect(clampAccent(value, mode)).toBe(expected);
        expect(accentContrastOk(clampAccent(value, mode), mode)).toBe(true);
    }
    expect(clampAccent('#abc', 'dark')).toBe('#abc');
});

test.tags('muk_web_glass_theme');
test('dashboard colour is set per mode, clamped, and removed when empty', () => {
    const el = apply({ accent_custom_dash: '#ffee00' });
    expect(el.style.getPropertyValue('--glass-dash-light')).toBe('#5e5700');
    expect(el.style.getPropertyValue('--glass-dash-dark')).toBe('#ffee00');
    applyGlassAccent(el, { accent_custom_dash: '' });
    expect(el.style.getPropertyValue('--glass-dash-light')).toBe('');
    expect(el.style.getPropertyValue('--glass-dash-dark')).toBe('');
    applyGlassAccent(el, { accent_custom_dash: '#123456' });
    applyGlassAccent(el, undefined);
    expect(el.getAttribute('style') || '').toBe('');
});

test.tags('muk_web_glass_theme');
test('a malicious dashboard colour never reaches the style', () => {
    for (const value of ['red', '#12345', '#fff;}body{display:none}', 'url(https://evil.example/x)', 'var(--acc)', ' #fff', '#fff\n', 5, ['#fff'], null]) {
        const el = apply({ accent_custom_dash: value });
        expect(el.style.getPropertyValue('--glass-dash-light')).toBe('');
        expect(el.style.getPropertyValue('--glass-dash-dark')).toBe('');
        expect(el.getAttribute('style') || '').toBe('');
    }
});
