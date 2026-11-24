import { registry } from '@web/core/registry';
import { user } from '@web/core/user';

// Same grammar as the server validator (muk_web_colors COLOR_REGEX).
export const HEX_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

// AA plus the margin the 12 % tint needs (same value as ACC_MIN_CONTRAST in contrast_math.py).
const ACC_MIN_CONTRAST = 4.6;
const ACC_SOFT_ALPHA = 0.12; // --acc-soft = the accent at 12 % over the surface

// Worst surface (gamma sRGB) an accent must be readable on, per mode. Same numbers as ACC_WORST_SURFACE in
// contrast_math.py (the server clamps with them; tests/test_hardening.py keeps both in step with the tokens).
const ACC_WORST_SURFACE = {
    light: [0.889832, 0.847688, 0.99926],
    dark: [0.049783, 0.248835, 0.251372],
};

function hexRgb(hex) {
    let digits = hex.slice(1);
    if (digits.length === 3) {
        digits = [...digits].map((c) => c + c).join('');
    }
    return [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16) / 255);
}

function rgbLuminance(rgb) {
    const [r, g, b] = rgb.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
    const [hi, lo] = [rgbLuminance(a), rgbLuminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

/**
 * Relative luminance of a validated hex color (WCAG).
 */
export function hexLuminance(hex) {
    return rgbLuminance(hexRgb(hex));
}

/**
 * Text color on an accent-filled element: pure black or white, whichever measures better (always >= 4.58:1).
 */
export function accentForeground(hex) {
    const lum = hexLuminance(hex);
    return (lum + 0.05) / 0.05 >= 1.05 / (lum + 0.05) ? '#000' : '#fff';
}

/**
 * Whether a custom accent reads as text, and as text on its 12 % tint, on the worst surface of the mode
 * (the server clamps colors that fail this, see `accent_ok` in contrast_math.py).
 */
export function accentContrastOk(hex, mode) {
    const acc = hexRgb(hex);
    const under = ACC_WORST_SURFACE[mode];
    const tint = acc.map((v, i) => v * ACC_SOFT_ALPHA + under[i] * (1 - ACC_SOFT_ALPHA));
    return contrastRatio(acc, under) >= ACC_MIN_CONTRAST && contrastRatio(acc, tint) >= ACC_MIN_CONTRAST;
}

function toGamma(v) {
    return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
}

function toLinear(v) {
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

// Python's `round()` (half to even), like `rgb_to_hex` in contrast_math.py: a channel on x.5 must land on the same value
function roundHalfEven(x) {
    const floor = Math.floor(x);
    const diff = x - floor;
    if (diff === 0.5) {
        return floor % 2 === 0 ? floor : floor + 1;
    }
    return diff > 0.5 ? floor + 1 : floor;
}

function rgbHex(rgb) {
    return '#' + rgb.map((v) => roundHalfEven(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
}

/**
 * The closest readable colour with the same hue (port of `clamp_accent` in contrast_math.py, same constants and the
 * same bisection, so server and client agree; `tests/test_dash_colour.py` checks both against one fixture table).
 * Used for the dashboard colour, which is one value for both modes and therefore clamped per mode at the client.
 * `hex` must be a validated `#rgb` / `#rrggbb`.
 */
export function clampAccent(hex, mode) {
    if (accentContrastOk(hex, mode)) {
        return hex;
    }
    const linear = hexRgb(hex).map(toLinear);
    const shifted = (t) =>
        rgbHex(linear.map((v) => toGamma(mode === 'light' ? v * (1 - t) : v + (1 - v) * t)));
    let low = 0;
    let high = 1;
    for (let step = 0; step < 24; step++) {
        const middle = (low + high) / 2;
        if (accentContrastOk(shifted(middle), mode)) {
            high = middle;
        } else {
            low = middle;
        }
    }
    return shifted(high);
}

/**
 * Apply the custom accent colors of a company to the root element.
 *
 * Values are re-validated here and set through the CSSOM (`style.setProperty`), never as
 * markup or CSS text, so nothing but a plain color can reach the stylesheet.
 */
export function applyGlassAccent(rootEl, glass) {
    for (const mode of ['light', 'dark']) {
        const value = glass && glass[`accent_custom_${mode}`];
        if (typeof value === 'string' && HEX_REGEX.test(value)) {
            rootEl.style.setProperty(`--glass-acc-${mode}`, value);
            rootEl.style.setProperty(
                `--glass-acc-fg-${mode}`,
                accentForeground(value)
            );
        } else {
            rootEl.style.removeProperty(`--glass-acc-${mode}`);
            rootEl.style.removeProperty(`--glass-acc-fg-${mode}`);
        }
    }
    // Dashboard colour (BL-044): one validated value, clamped per mode so the eyebrow and the last bar stay readable
    const dash = glass && glass.accent_custom_dash;
    for (const mode of ['light', 'dark']) {
        if (typeof dash === 'string' && HEX_REGEX.test(dash)) {
            rootEl.style.setProperty(`--glass-dash-${mode}`, clampAccent(dash, mode));
        } else {
            rootEl.style.removeProperty(`--glass-dash-${mode}`);
        }
    }
}

export const glassThemeService = {
    start() {
        applyGlassAccent(document.documentElement, user.activeCompany?.glass);
    },
};

registry.category('services').add('glass_theme', glassThemeService);
