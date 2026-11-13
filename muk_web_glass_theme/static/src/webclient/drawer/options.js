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
        "font_size": 13,
        "rec_preview": true,
        "print_preview": true,
        "line_search": true,
        "bookmarks": true,
        "lang_switch": true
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
    ]
};
// glass-json:end

export const DEFAULTS = Object.freeze({
    ...GLASS_JSON.defaults,
    accent_custom_light: '',
    accent_custom_dark: '',
});
export const PRESETS = GLASS_JSON.presets;
export const SELECTIONS = GLASS_JSON.selections;
export const TEMPLATES = GLASS_JSON.templates;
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
});

/** Keys the client may send; each one maps to the server field `glass_<key>`. */
export const SAVE_KEYS = Object.freeze([
    ...Object.keys(SELECTIONS),
    'accent_custom_light',
    'accent_custom_dark',
    'font_size',
    'rec_preview',
    'print_preview',
    'line_search',
    'bookmarks',
    'lang_switch',
]);

export function isHex(value) {
    return typeof value === 'string' && HEX_REGEX.test(value);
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
    return values;
}

/** Payload of `res.company.glass_save_options`: whitelisted keys only, `glass_` prefix. */
export function toServerVals(values) {
    const vals = {};
    for (const key of SAVE_KEYS) {
        let value = values[key];
        if (key.startsWith('accent_custom_')) {
            value = value || false;
        }
        vals[`glass_${key}`] = value;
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
        { key: 'variant', title: _t('Theme layout'), cols: 3, options: [['clear', _t('Clear')], ['aurora', _t('Aurora')], ['graphite', _t('Graphite')]] },
        { key: 'menu', title: _t('Menu position'), cols: 3, options: [['sidebar', _t('Sidebar')], ['iconbar', _t('Icon bar + panel')], ['top', _t('Top menu')]] },
        { key: 'topbar', title: _t('Top bar'), cols: 3, options: [['pill', _t('Glass pill')], ['bar', _t('One bar')], ['tiles', _t('Tiles')]] },
        { key: 'tabs', title: _t('Tabs'), cols: 4, options: [['underline', _t('Underline')], ['pills', _t('Pills')], ['boxed', _t('Boxed')], ['segmented', _t('Segmented')]] },
        { key: 'buttons', title: _t('Buttons'), cols: 4, options: [['rounded', _t('Rounded')], ['pill', _t('Pill')], ['square', _t('Square')], ['soft', _t('Soft')]] },
        { key: 'checkbox', title: _t('Checkboxes'), cols: 4, options: [['square', _t('Square')], ['rounded', _t('Rounded')], ['circle', _t('Circle')], ['switch', _t('Switch')]] },
        { key: 'radio', title: _t('Radio buttons'), cols: 4, options: [['dot', _t('Dot')], ['ring', _t('Ring')], ['filled', _t('Filled')], ['segmented', _t('Buttons')]] },
        { key: 'field', title: _t('Fields'), cols: 3, options: [['underline', _t('Underline')], ['filled', _t('Filled')], ['outlined', _t('Outlined')]] },
        { key: 'popup_anim', title: _t('Popup animation'), cols: 5, options: [['none', _t('None')], ['fade', _t('Fade')], ['zoom', _t('Zoom')], ['slide-up', _t('Slide up')], ['slide-right', _t('Slide right')]] },
    ];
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
