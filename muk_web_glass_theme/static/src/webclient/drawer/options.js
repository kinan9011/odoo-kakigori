import { _t } from '@web/core/l10n/translation';

import { applyGlassAccent, HEX_REGEX } from '@muk_web_glass_theme/core/glass_accent';
import { shellState } from '../shell/utils';

/**
 * Data and pure helpers of the theme settings drawer.
 *
 * The constants between the `glass-json` markers mirror `models/res_company.py`
 * (`GLASS_DEFAULTS`, `GLASS_PRESETS`, `GLASS_SELECTIONS`, `ACCENT_TEMPLATES`);
 * `tests/test_save_options.py` asserts they are equal. The server stays the authority: every value is
 * validated again there, and nothing from this file is ever built from user input.
 */

// glass-json:begin
export const GLASS_JSON = {
    "defaults": {
        "variant": "clear",
        "menu": "sidebar",
        "topbar": "bar",
        "tabs": "underline",
        "buttons": "rounded",
        "checkbox": "square",
        "radio": "dot",
        "field": "filled",
        "popup_anim": "fade",
        "accent_template": "ocean",
        "accent_custom_light": false,
        "accent_custom_dark": false,
        "accent_custom_dash": false,
        "font_size": 13,
        "rec_preview": true,
        "print_preview": true,
        "line_search": true,
        "bookmarks": true,
        "lang_switch": true,
        "brand_name": "Frost",
        "help_url": "",
        "debrand": false,
        "debrand_title": true,
        "debrand_powered": true,
        "debrand_email": true,
        "debrand_menu": true,
        "debrand_errors": true,
        "debrand_upgrade": true,
        "debrand_db": true,
        "login_design": "card",
        "login_bg": "aurora",
        "login_mode": "light",
        "login_headline": "Welcome back",
        "login_subtext": "Sign in to continue.",
        "login_logo": true,
        "font_family": "geist",
        "pwa_name": "",
        "pwa_short_name": "",
        "pwa_theme_color": "#2f5bd3",
        "pwa_bg_color": "#ffffff",
        "pwa_start": "home",
        "pwa_display": "standalone"
    },
    "presets": {
        "clear": {
            "menu": "sidebar",
            "topbar": "bar",
            "tabs": "underline",
            "buttons": "rounded",
            "checkbox": "square",
            "radio": "dot",
            "field": "filled",
            "accent_template": "ocean"
        },
        "aurora": {
            "menu": "iconbar",
            "topbar": "pill",
            "tabs": "pills",
            "buttons": "pill",
            "checkbox": "circle",
            "radio": "ring",
            "field": "outlined",
            "accent_template": "royal"
        },
        "graphite": {
            "menu": "top",
            "topbar": "tiles",
            "tabs": "boxed",
            "buttons": "square",
            "checkbox": "rounded",
            "radio": "filled",
            "field": "underline",
            "accent_template": "emerald"
        }
    },
    "selections": {
        "variant": [
            "clear",
            "aurora",
            "graphite"
        ],
        "menu": [
            "sidebar",
            "iconbar",
            "top"
        ],
        "topbar": [
            "pill",
            "bar",
            "tiles"
        ],
        "tabs": [
            "underline",
            "pills",
            "boxed",
            "segmented"
        ],
        "buttons": [
            "rounded",
            "pill",
            "square",
            "soft"
        ],
        "checkbox": [
            "square",
            "rounded",
            "circle",
            "switch"
        ],
        "radio": [
            "dot",
            "ring",
            "filled",
            "segmented"
        ],
        "field": [
            "filled",
            "outlined",
            "underline"
        ],
        "popup_anim": [
            "none",
            "fade",
            "zoom",
            "slide-up",
            "slide-right"
        ],
        "accent_template": [
            "ocean",
            "emerald",
            "royal",
            "sunset",
            "graphite",
            "teal",
            "rose",
            "indigo",
            "amber",
            "plum",
            "sky",
            "forest",
            "crimson",
            "olive",
            "mocha",
            "midnight"
        ],
        "login_design": [
            "default",
            "split",
            "card",
            "picture",
            "gradient",
            "minimal",
            "side"
        ],
        "login_bg": [
            "aurora",
            "mesh",
            "waves",
            "grid",
            "picture"
        ],
        "login_mode": [
            "light",
            "dark",
            "auto"
        ],
        "font_family": [
            "geist",
            "inter",
            "plus_jakarta_sans",
            "manrope",
            "dm_sans",
            "ibm_plex_sans",
            "outfit",
            "figtree",
            "work_sans",
            "rubik",
            "source_sans_3",
            "nunito_sans",
            "lato",
            "open_sans",
            "noto_sans",
            "onest"
        ],
        "pwa_start": [
            "home",
            "discuss",
            "calendar",
            "contacts"
        ],
        "pwa_display": [
            "standalone",
            "fullscreen",
            "minimal-ui"
        ]
    },
    "templates": [
        [
            "ocean",
            "Ocean",
            255,
            0.17
        ],
        [
            "emerald",
            "Emerald",
            160,
            0.15
        ],
        [
            "royal",
            "Royal",
            292,
            0.18
        ],
        [
            "sunset",
            "Sunset",
            45,
            0.17
        ],
        [
            "graphite",
            "Graphite",
            265,
            0.025
        ],
        [
            "teal",
            "Teal",
            190,
            0.12
        ],
        [
            "rose",
            "Rose",
            5,
            0.18
        ],
        [
            "indigo",
            "Indigo",
            275,
            0.17
        ],
        [
            "amber",
            "Amber",
            75,
            0.15
        ],
        [
            "plum",
            "Plum",
            320,
            0.16
        ],
        [
            "sky",
            "Sky",
            225,
            0.13
        ],
        [
            "forest",
            "Forest",
            145,
            0.13
        ],
        [
            "crimson",
            "Crimson",
            20,
            0.19
        ],
        [
            "olive",
            "Olive",
            120,
            0.12
        ],
        [
            "mocha",
            "Mocha",
            50,
            0.07
        ],
        [
            "midnight",
            "Midnight",
            255,
            0.06
        ]
    ],
    "fonts": [
        [
            "geist",
            "Geist"
        ],
        [
            "inter",
            "Inter"
        ],
        [
            "plus_jakarta_sans",
            "Plus Jakarta Sans"
        ],
        [
            "manrope",
            "Manrope"
        ],
        [
            "dm_sans",
            "DM Sans"
        ],
        [
            "ibm_plex_sans",
            "IBM Plex Sans"
        ],
        [
            "outfit",
            "Outfit"
        ],
        [
            "figtree",
            "Figtree"
        ],
        [
            "work_sans",
            "Work Sans"
        ],
        [
            "rubik",
            "Rubik"
        ],
        [
            "source_sans_3",
            "Source Sans 3"
        ],
        [
            "nunito_sans",
            "Nunito Sans"
        ],
        [
            "lato",
            "Lato"
        ],
        [
            "open_sans",
            "Open Sans"
        ],
        [
            "noto_sans",
            "Noto Sans"
        ],
        [
            "onest",
            "Onest"
        ]
    ]
};
// glass-json:end

export const DEFAULTS = Object.freeze({
    ...GLASS_JSON.defaults,
    accent_custom_light: '',
    accent_custom_dark: '',
    accent_custom_dash: '',
});
export const PRESETS = GLASS_JSON.presets;
export const SELECTIONS = GLASS_JSON.selections;
export const TEMPLATES = GLASS_JSON.templates;
export const FONT_FAMILIES = GLASS_JSON.fonts;
export const FONT_SIZE_RANGE = [12, 16];

/** Option key -> `<html>` dataset key; the single list of attributes a preview may touch. */
export const ATTRS = Object.freeze({
    variant: 'glassVariant',
    menu: 'glassMenu',
    topbar: 'glassTopbar',
    tabs: 'glassTabs',
    buttons: 'glassButtons',
    checkbox: 'glassCheckbox',
    radio: 'glassRadio',
    field: 'glassField',
    popup_anim: 'glassPopupAnim',
    accent_template: 'glassAccent',
    font_size: 'glassFontSize',
    font_family: 'glassFontFamily',
});

/** W6 branding keys (server: `glass_<key>`; `favicon` / `login_bg_image` are uploads, see `UPLOAD_KEYS`). */
export const DEBRAND_ROWS = Object.freeze([
    ['debrand_title', _t('Browser tab title and icon')],
    ['debrand_powered', _t('“Powered by Odoo” on login, portal and website')],
    ['debrand_email', _t('“Powered by Odoo” in emails')],
    ['debrand_menu', _t('Odoo links in the user menu and apps')],
    ['debrand_errors', _t('“Odoo” in error and warning titles')],
    ['debrand_upgrade', _t('Enterprise upgrade prompts')],
    ['debrand_db', _t('“Manage databases” link on the login page')],
]);
export const BRANDING_KEYS = Object.freeze([
    'brand_name',
    'help_url',
    'debrand',
    ...DEBRAND_ROWS.map(([key]) => key),
]);
export const LOGIN_KEYS = Object.freeze([
    'login_design',
    'login_bg',
    'login_mode',
    'login_headline',
    'login_subtext',
    'login_logo',
]);
/** W7: PWA tab keys (server: `glass_<key>`). Colors are strict `#rrggbb`. */
export const PWA_KEYS = Object.freeze([
    'pwa_name',
    'pwa_short_name',
    'pwa_theme_color',
    'pwa_bg_color',
    'pwa_start',
    'pwa_display',
]);
export const PWA_COLOR_KEYS = Object.freeze(['pwa_theme_color', 'pwa_bg_color']);
/** Kept by layout presets / reset: everything that is not part of a layout. */
export const NON_PRESET_KEYS = Object.freeze(['font_family', 'accent_custom_dash', ...BRANDING_KEYS, ...LOGIN_KEYS, ...PWA_KEYS]);
/** Upload key (draft) -> server key. Sent only when the admin picked or removed a file. */
export const UPLOAD_KEYS = Object.freeze({
    favicon: 'glass_favicon',
    login_bg_image: 'glass_login_bg_image',
    pwa_icon: 'glass_pwa_icon',
    pwa_icon_maskable: 'glass_pwa_icon_maskable',
    pwa_icon_ios: 'glass_pwa_icon_ios',
    pwa_splash: 'glass_pwa_splash',
});
/** Upload key -> "has a picture" flag of `session_info`. */
export const HAS_FLAGS = Object.freeze({
    favicon: 'has_favicon',
    login_bg_image: 'has_login_bg',
    pwa_icon: 'has_pwa_icon',
    pwa_icon_maskable: 'has_pwa_icon_maskable',
    pwa_icon_ios: 'has_pwa_icon_ios',
    pwa_splash: 'has_pwa_splash',
});
/** Adaptive icons must be PNG (the server checks again, with the exact dimensions of each slot). */
export const UPLOAD_TYPES_BY_KEY = Object.freeze({ pwa_icon_maskable: ['image/png'] });
/** Text caps (mirror `GLASS_TEXT_FIELDS`; the server is the authority). */
export const TEXT_LIMITS = Object.freeze({
    brand_name: 40,
    login_headline: 120,
    login_subtext: 240,
    pwa_name: 60,
    pwa_short_name: 12,
});
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const UPLOAD_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp']);
export const HELP_URL_MAX = 2048;

/** Keys the client may send; each one maps to the server field `glass_<key>`. */
export const SAVE_KEYS = Object.freeze([
    ...new Set([
        ...Object.keys(SELECTIONS),
        'accent_custom_light',
        'accent_custom_dark',
        'accent_custom_dash',
        'font_size',
        'rec_preview',
        'print_preview',
        'line_search',
        'bookmarks',
        'lang_switch',
        ...BRANDING_KEYS,
        ...LOGIN_KEYS,
        ...PWA_KEYS,
    ]),
]);

export function isHex(value) {
    return typeof value === 'string' && HEX_REGEX.test(value);
}

/** Strict `#rrggbb` (PWA colors: no shorthand). */
export function isHex6(value) {
    return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

/** UX check only (the server validates again): an https address with a host, no spaces, no credentials. */
export function isHttpsUrl(value) {
    if (typeof value !== 'string' || !value || value.length > HELP_URL_MAX || /[\s<>"'\\`]/.test(value)) {
        return false;
    }
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && !!url.hostname && !url.username && !url.password && /^https:\/\/[^/?#@]/.test(value);
    } catch {
        return false;
    }
}

/** Why `file` is not an acceptable upload (UX check only; the server sniffs the bytes), else `''`. */
export function uploadError(file, key = '') {
    if (!file) {
        return '';
    }
    const types = UPLOAD_TYPES_BY_KEY[key] || UPLOAD_TYPES;
    if (!types.includes(file.type)) {
        return types.length === 1 ? _t('Use a PNG image.') : _t('Use a PNG, JPEG or WEBP image.');
    }
    if (file.size > MAX_UPLOAD_BYTES) {
        return _t('The image is too large (maximum 2 MB).');
    }
    return '';
}

/** Text of a plain-text option within its cap and without control characters. */
export function isPlainText(value, limit) {
    return typeof value === 'string' && value.trim().length <= limit && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value);
}

export function isFontSize(value) {
    return Number.isInteger(value) && value >= FONT_SIZE_RANGE[0] && value <= FONT_SIZE_RANGE[1];
}

/** `#abc` -> `#aabbcc`, the only form `<input type="color">` accepts. */
export function expandHex(value) {
    if (typeof value === 'string' && /^#[0-9a-fA-F]{3}$/.test(value)) {
        return '#' + [...value.slice(1)].map((c) => c + c).join('');
    }
    return value;
}

/** Defaults overlaid with the option bundle of a layout preset. */
export function presetValues(variant) {
    const key = Object.hasOwn(PRESETS, variant) ? variant : DEFAULTS.variant;
    return { ...DEFAULTS, variant: key, ...PRESETS[key] };
}

/** Copy of the options the drawer edits (only known keys, normalized). */
export function pickOptions(glass) {
    const values = { ...DEFAULTS };
    for (const key of SAVE_KEYS) {
        if (glass && glass[key] !== undefined && glass[key] !== null) {
            values[key] = glass[key];
        }
    }
    values.accent_custom_light = values.accent_custom_light || '';
    values.accent_custom_dark = values.accent_custom_dark || '';
    values.accent_custom_dash = values.accent_custom_dash || '';
    values.help_url = values.help_url || '';
    return values;
}

/**
 * Payload of `res.company.glass_save_options`: whitelisted keys only, `glass_` prefix.
 * `uploads` (draft key -> base64 text, or `false` to remove) are added only for pictures the admin changed.
 */
export function toServerVals(values, uploads = {}) {
    const vals = {};
    for (const key of SAVE_KEYS) {
        let value = values[key];
        if (key.startsWith('accent_custom_')) {
            value = value || false;
        }
        vals[`glass_${key}`] = value;
    }
    for (const [key, serverKey] of Object.entries(UPLOAD_KEYS)) {
        if (uploads[key] !== undefined) {
            vals[serverKey] = uploads[key];
        }
    }
    return vals;
}

/**
 * Live preview: set the W1 `data-glass-*` attributes and the custom accent on `rootEl`.
 * Values that are not on the allowlists are skipped, so a forged object cannot reach the DOM.
 */
export function applyPreview(rootEl, values) {
    for (const [key, datasetKey] of Object.entries(ATTRS)) {
        const value = values[key];
        if (key === 'font_size' ? isFontSize(value) : SELECTIONS[key]?.includes(value)) {
            rootEl.dataset[datasetKey] = String(value);
        }
    }
    if (SELECTIONS.menu.includes(values.menu)) {
        shellState.menuLayout = values.menu;
    }
    // "Remove Odoo branding" + "Enterprise upgrade prompts": one boolean attribute the SCSS reads
    if (typeof values.debrand === 'boolean') {
        if (values.debrand && values.debrand_upgrade === true) {
            rootEl.dataset.glassDebrandUpgrade = '1';
        } else {
            delete rootEl.dataset.glassDebrandUpgrade;
        }
    }
    applyGlassAccent(rootEl, values);
}

// ----------------------------------------------------------------------
// Wireframes (design `PV`, GlassTheme L1078-1089): rectangles of a 64x36 tile
// ----------------------------------------------------------------------

const COLORS = {
    W: 'var(--solid)',
    A: 'var(--acc)',
    AS: 'var(--acc-soft)',
    G: 'var(--border-strong)',
    F: 'var(--fg)',
    H: 'var(--hover)',
    T: 'transparent',
    P1: 'oklch(.75 .14 300/.6)',
    P2: 'oklch(.8 .12 190/.6)',
    WH: 'oklch(1 0 0/.55)',
    STRIPES: 'repeating-linear-gradient(45deg,var(--border-strong) 0 3px,transparent 3px 6px)',
    GRAD: 'linear-gradient(135deg,var(--acc),oklch(.72 .14 200))',
};
const BORDERS = {
    N: 'none',
    S: '1px solid var(--border-strong)',
    L: '1px solid var(--border)',
    A: '1px solid var(--acc)',
    D: '1px dashed var(--border-strong)',
    A35: '3.5px solid var(--acc)',
    A15: '1.5px solid var(--acc)',
    F: '1px solid var(--fg)',
};

function R(x, y, w, h, c = 'G', r = 2, b = 'N', o = 1) {
    return { x, y, w, h, c, r, b, o };
}

const PV = {
    variant: {
        clear: [R(4, 4, 14, 28, 'W', 3), R(21, 4, 39, 8, 'W', 3), R(21, 15, 39, 17, 'W', 3), R(7, 8, 8, 3, 'A', 1)],
        aurora: [R(-6, -8, 30, 30, 'P1', 15), R(36, 12, 30, 30, 'P2', 15), R(6, 6, 52, 24, 'WH', 9, 'L')],
        graphite: [R(0, 0, 64, 8, 'F', 0), R(4, 12, 56, 20, 'W', 1, 'S'), R(8, 16, 14, 3, 'A', 0)],
    },
    menu: {
        sidebar: [R(4, 4, 14, 28, 'W', 3), R(21, 4, 39, 28, 'W', 3), R(7, 8, 8, 2, 'A', 1), R(7, 12, 8, 2, 'G', 1)],
        iconbar: [R(4, 4, 6, 28, 'W', 3), R(12, 4, 13, 28, 'W', 3), R(27, 4, 33, 28, 'W', 3), R(5, 8, 4, 4, 'A', 1), R(14, 8, 9, 2, 'A', 1)],
        top: [R(4, 4, 56, 7, 'W', 3), R(4, 13, 56, 19, 'W', 3), R(7, 6, 8, 3, 'A', 1), R(18, 6, 6, 3, 'G', 1), R(26, 6, 6, 3, 'G', 1)],
    },
    topbar: {
        pill: [R(24, 12, 36, 12, 'W', 6, 'L'), R(29, 16, 4, 4, 'A', 2), R(36, 16, 4, 4, 'G', 2), R(43, 16, 4, 4, 'A', 2), R(4, 16, 14, 3, 'G', 1)],
        bar: [R(4, 12, 56, 12, 'W', 3, 'L'), R(8, 16, 10, 4, 'G', 1), R(44, 16, 4, 4, 'A', 2), R(51, 16, 4, 4, 'A', 2)],
        tiles: [R(30, 12, 9, 12, 'W', 3, 'L'), R(41, 12, 9, 12, 'W', 3, 'L'), R(52, 12, 9, 12, 'A', 3), R(4, 16, 14, 3, 'G', 1)],
    },
    tabs: {
        underline: [R(8, 13, 12, 3, 'F', 1), R(26, 13, 12, 3, 'G', 1), R(44, 13, 12, 3, 'G', 1), R(7, 20, 14, 2, 'A', 1), R(4, 23, 56, 1, 'G', 0)],
        pills: [R(6, 12, 16, 11, 'A', 6), R(25, 12, 16, 11, 'G', 6, 'N', 0.5), R(44, 12, 16, 11, 'G', 6, 'N', 0.5)],
        boxed: [R(6, 12, 16, 12, 'AS', 2, 'A'), R(25, 12, 16, 12, 'W', 2, 'S'), R(44, 12, 16, 12, 'W', 2, 'S')],
        segmented: [R(5, 10, 54, 16, 'G', 5, 'N', 0.45), R(7, 12, 17, 12, 'W', 4), R(28, 16, 12, 3, 'G', 1), R(44, 16, 12, 3, 'G', 1)],
    },
    buttons: {
        rounded: [R(14, 11, 36, 14, 'A', 4)],
        pill: [R(14, 11, 36, 14, 'A', 7)],
        square: [R(14, 11, 36, 14, 'A', 0)],
        soft: [R(14, 11, 36, 14, 'AS', 4), R(24, 16, 16, 4, 'A', 1)],
    },
    checkbox: {
        square: [R(18, 12, 12, 12, 'A', 2), R(34, 12, 12, 12, 'W', 2, 'S')],
        rounded: [R(18, 12, 12, 12, 'A', 4), R(34, 12, 12, 12, 'W', 4, 'S')],
        circle: [R(18, 12, 12, 12, 'A', 6), R(34, 12, 12, 12, 'W', 6, 'S')],
        switch: [R(12, 12, 19, 12, 'A', 6), R(21, 14, 8, 8, 'W', 4), R(34, 12, 19, 12, 'G', 6), R(36, 14, 8, 8, 'W', 4)],
    },
    radio: {
        dot: [R(18, 12, 12, 12, 'W', 6, 'A35'), R(34, 12, 12, 12, 'W', 6, 'S')],
        ring: [R(18, 12, 12, 12, 'W', 6, 'A15'), R(21, 15, 6, 6, 'A', 3), R(34, 12, 12, 12, 'W', 6, 'S')],
        filled: [R(18, 12, 12, 12, 'A', 6), R(34, 12, 12, 12, 'W', 6, 'S')],
        segmented: [R(11, 12, 21, 12, 'A', 6), R(33, 12, 21, 12, 'W', 6, 'S')],
    },
    field: {
        underline: [R(8, 9, 16, 3, 'G', 1), R(8, 24, 48, 1, 'F', 0)],
        filled: [R(8, 9, 16, 3, 'G', 1), R(8, 15, 48, 13, 'G', 3, 'N', 0.6)],
        outlined: [R(8, 9, 16, 3, 'G', 1), R(8, 15, 48, 13, 'W', 3, 'F')],
    },
    // design `PV.login` (GlassTheme L1088): the seven login layouts
    login_design: {
        default: [R(0, 0, 64, 36, 'H', 0), R(24, 8, 16, 20, 'W', 2, 'L')],
        split: [R(0, 0, 32, 36, 'AS', 0), R(32, 0, 32, 36, 'W', 0), R(40, 12, 16, 3, 'G', 1), R(40, 18, 16, 4, 'A', 1)],
        card: [R(0, 0, 64, 36, 'AS', 0), R(22, 7, 20, 22, 'W', 3)],
        picture: [R(0, 0, 64, 36, 'STRIPES', 0), R(38, 7, 20, 22, 'W', 3)],
        gradient: [R(0, 0, 64, 36, 'GRAD', 0), R(22, 7, 20, 22, 'W', 3)],
        minimal: [R(0, 0, 64, 36, 'W', 0), R(24, 10, 16, 3, 'F', 1), R(24, 16, 16, 3, 'G', 1), R(24, 22, 16, 4, 'A', 1)],
        side: [R(0, 0, 64, 36, 'AS', 0), R(40, 0, 24, 36, 'W', 0), R(44, 14, 16, 3, 'G', 1), R(44, 20, 16, 4, 'A', 1)],
    },
    popup_anim: {
        none: [R(18, 8, 28, 20, 'W', 4, 'S')],
        fade: [R(18, 8, 28, 20, 'W', 4, 'S', 0.4)],
        zoom: [R(18, 8, 28, 20, 'T', 4, 'D'), R(23, 12, 18, 12, 'W', 3, 'A')],
        'slide-up': [R(18, 6, 28, 20, 'T', 4, 'D'), R(18, 13, 28, 20, 'W', 4, 'A')],
        'slide-right': [R(14, 8, 28, 20, 'T', 4, 'D'), R(24, 8, 28, 20, 'W', 4, 'A')],
    },
};

/** Inline style of one wireframe rectangle; every part comes from the constants above. */
export function rectStyle(rect) {
    return (
        `left:${rect.x}px;top:${rect.y}px;width:${rect.w}px;height:${rect.h}px;` +
        `background:${COLORS[rect.c]};border-radius:${rect.r}px;border:${BORDERS[rect.b]};opacity:${rect.o}`
    );
}

/** Wireframe rectangles of an option tile. */
export function wireframe(section, value) {
    return PV[section]?.[value] || [];
}

/** Swatch colors of an accent template (design `TPL` tile, L1432). */
export function swatchStyle(hue, chroma) {
    return {
        c1: `oklch(.52 ${chroma} ${hue})`,
        c2: `oklch(.78 ${+(chroma * 0.7).toFixed(4)} ${hue})`,
        c3: `oklch(.36 ${+(chroma * 0.8).toFixed(4)} ${hue})`,
    };
}

// ----------------------------------------------------------------------
// Labels (design copy)
// ----------------------------------------------------------------------

export function styleSections() {
    return [
        { key: 'variant', title: _t('Look'), cols: 3, options: [['clear', _t('Clear')], ['aurora', _t('Aurora')], ['graphite', _t('Graphite')]] },
        { key: 'menu', title: _t('Menu layout'), cols: 3, options: [['sidebar', _t('Sidebar')], ['iconbar', _t('Icon bar + panel')], ['top', _t('Top menu')]] },
        { key: 'topbar', title: _t('Top bar'), cols: 3, options: [['pill', _t('Glass pill')], ['bar', _t('One bar')], ['tiles', _t('Tiles')]] },
        { key: 'tabs', title: _t('Tabs'), cols: 4, options: [['underline', _t('Underline')], ['pills', _t('Pills')], ['boxed', _t('Boxed')], ['segmented', _t('Segmented')]] },
        { key: 'buttons', title: _t('Buttons'), cols: 4, options: [['rounded', _t('Rounded')], ['pill', _t('Pill')], ['square', _t('Square')], ['soft', _t('Soft')]] },
        { key: 'checkbox', title: _t('Checkboxes'), cols: 4, options: [['square', _t('Square')], ['rounded', _t('Rounded')], ['circle', _t('Circle')], ['switch', _t('Switch')]] },
        { key: 'radio', title: _t('Radio buttons'), cols: 4, options: [['dot', _t('Dot')], ['ring', _t('Ring')], ['filled', _t('Filled')], ['segmented', _t('Buttons')]] },
        { key: 'field', title: _t('Fields'), cols: 3, options: [['underline', _t('Underline')], ['filled', _t('Filled')], ['outlined', _t('Outlined')]] },
        { key: 'popup_anim', title: _t('Popup animation'), cols: 5, options: [['none', _t('None')], ['fade', _t('Fade')], ['zoom', _t('Zoom')], ['slide-up', _t('Slide up')], ['slide-right', _t('Slide right')]] },
    ];
}

/**
 * Drawer information architecture (W14, BL-072): three primary tabs (Look, Features, Identity) plus the tabs of other
 * addons. Look and Identity hold sections; every section id is on this frozen list, so a deep link (`open({ section })`,
 * the Settings card) can only ever reach a known panel.
 */
export const SECTION_TAB = Object.freeze({
    shell: 'look',
    controls: 'look',
    colors: 'look',
    fonts: 'look',
    features: 'features',
    branding: 'identity',
    login: 'identity',
    pwa: 'identity',
});
export const SECTION_IDS = Object.freeze(Object.keys(SECTION_TAB));
export const SHELL_KEYS = Object.freeze(['variant', 'menu', 'topbar']);
export const CONTROL_KEYS = Object.freeze(['tabs', 'buttons', 'checkbox', 'radio', 'field', 'popup_anim']);

/** Unknown ids fall back to the first section. */
export function resolveSection(id) {
    return Object.hasOwn(SECTION_TAB, id) ? id : 'shell';
}

/** Sections of one primary tab, in visual order. */
export function sectionsOf(tab) {
    return {
        look: [
            ['shell', _t('Shell')],
            ['controls', _t('Controls')],
            ['colors', _t('Colors')],
            ['fonts', _t('Fonts')],
        ],
        identity: [
            ['branding', _t('Branding')],
            ['login', _t('Login page')],
            ['pwa', _t('App install')],
        ],
    }[tab] || [];
}

export function styleToggles() {
    return [
        { key: 'rec_preview', label: _t('Record preview'), desc: _t('A Preview button at the end of each list row opens the record beside the list.') },
        { key: 'print_preview', label: _t('Print preview'), desc: _t('Printing opens a preview with letterhead, text size, print, download and email.') },
        { key: 'line_search', label: _t('Line search'), desc: _t('A search box above form lines (order lines, invoice lines) filters them as you type.') },
        { key: 'bookmarks', label: _t('Bookmarks in the top bar'), desc: _t('Save any menu, list or record and reopen it in one click.') },
        { key: 'lang_switch', label: _t('Language switcher in the top bar'), desc: _t('Shown when more than one language is installed.') },
    ];
}

export function fontSizes() {
    return [
        [13, _t('Default')],
        [12, _t('12 px')],
        [14, _t('14 px')],
        [15, _t('15 px')],
        [16, _t('16 px')],
    ];
}

/** W7 PWA tab: upload rows (design copy) and the "Opens on" / "Window" choices (keys = server selections). */
export function pwaSections() {
    return {
        uploads: [
            ['pwa_icon', _t('Android icon'), _t('Square PNG, 512 × 512')],
            ['pwa_icon_maskable', _t('Android adaptive icon'), _t('PNG, 512 × 512, logo inside the middle 80%')],
            ['pwa_icon_ios', _t('iPhone and iPad icon'), _t('Square PNG, 180 to 1024 pixels')],
            ['pwa_splash', _t('iPhone start screen'), _t('Portrait PNG, 1170 × 2532')],
        ],
        colors: [
            ['pwa_theme_color', _t('Top bar')],
            ['pwa_bg_color', _t('Start screen')],
        ],
        starts: [
            ['home', _t('Home')],
            ['discuss', _t('Discuss')],
            ['calendar', _t('Calendar')],
            ['contacts', _t('Contacts')],
        ],
        displays: [
            ['standalone', _t('App window')],
            ['fullscreen', _t('Full screen')],
            ['minimal-ui', _t('With browser buttons')],
        ],
    };
}

/** Branding / Login tab choices (labels = design copy; keys = server selections). */
export function loginSections() {
    return {
        designs: [
            ['default', _t('Odoo default')],
            ['split', _t('Split')],
            ['card', _t('Centered card')],
            ['picture', _t('Full picture')],
            ['gradient', _t('Gradient')],
            ['minimal', _t('Minimal')],
            ['side', _t('Side panel')],
        ],
        backgrounds: [
            ['aurora', _t('Soft blobs')],
            ['mesh', _t('Mesh')],
            ['waves', _t('Waves')],
            ['grid', _t('Grid')],
            ['picture', _t('My picture')],
        ],
        modes: [
            ['light', _t('Light')],
            ['dark', _t('Dark')],
            ['auto', _t('Match device')],
        ],
    };
}

export const LOGIN_PREVIEW_URL = '/web/login?glass_preview=1';
