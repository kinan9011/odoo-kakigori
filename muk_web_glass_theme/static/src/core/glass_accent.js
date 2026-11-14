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
}

export const glassThemeService = {
    start() {
        applyGlassAccent(document.documentElement, user.activeCompany?.glass);
    },
};

registry.category('services').add('glass_theme', glassThemeService);
