import { describe, expect, test } from '@odoo/hoot';

import { applyGlassAccent, hexLuminance } from '@muk_web_glass_theme/core/glass_accent';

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
    expect(el.style.getPropertyValue('--glass-acc-fg-dark')).toBe('#111');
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

test.tags('muk_web_glass_theme');
test('text color on a custom accent keeps the better contrast', () => {
    const cases = [
        ['#f59e0b', '#111'],
        ['#7cb342', '#111'],
        ['#2f5bd3', '#fff'],
        ['#000', '#fff'],
        ['#fff', '#111'],
    ];
    for (const [value, fg] of cases) {
        const el = apply({ accent_custom_light: value });
        expect(el.style.getPropertyValue('--glass-acc-fg-light')).toBe(fg);
    }
});
