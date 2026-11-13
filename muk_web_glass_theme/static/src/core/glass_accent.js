import { registry } from '@web/core/registry';
import { user } from '@web/core/user';

// Same grammar as the server validator (muk_web_colors COLOR_REGEX).
export const HEX_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

// Luminance where #111 and #fff give equal contrast; above it dark text reads better.
const FG_CROSSOVER = 0.19;

/**
 * Relative luminance of a validated hex color (WCAG), used to pick a readable text color.
 */
export function hexLuminance(hex) {
    let digits = hex.slice(1);
    if (digits.length === 3) {
        digits = [...digits].map((c) => c + c).join('');
    }
    const [r, g, b] = [0, 2, 4].map((i) => {
        const v = parseInt(digits.slice(i, i + 2), 16) / 255;
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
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
                hexLuminance(value) > FG_CROSSOVER ? '#111' : '#fff'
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
