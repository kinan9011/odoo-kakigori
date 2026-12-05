import { reactive } from '@odoo/owl';

import { _t } from '@web/core/l10n/translation';

/**
 * Pure helpers of the glass shell (header, menu layouts, home launcher).
 *
 * Nothing here touches the DOM beyond reading attributes, and no helper builds markup:
 * every value that ends up in a template is plain text, an allowlisted URL or an integer.
 */

export const MENU_LAYOUTS = ['sidebar', 'iconbar', 'top'];
export const SIDEBAR_TYPES = ['invisible', 'small', 'large'];

/** Layout delivered by the server as `<html data-glass-menu>`; anything else falls back to the sidebar. */
export function glassMenuLayout(rootEl = document.documentElement) {
    const value = rootEl?.dataset?.glassMenu;
    return MENU_LAYOUTS.includes(value) ? value : 'sidebar';
}

/** Current muk sidebar type, read from the body class set by `muk_web_appsbar`. */
export function readSidebarType(bodyEl = document.body) {
    for (const type of SIDEBAR_TYPES) {
        if (bodyEl?.classList.contains(`mk_sidebar_type_${type}`)) {
            return type;
        }
    }
    return 'large';
}

/** Swap the muk body class so the layout follows the preference without a reload. */
export function applySidebarType(type, bodyEl = document.body) {
    if (!SIDEBAR_TYPES.includes(type)) {
        return;
    }
    for (const other of SIDEBAR_TYPES) {
        bodyEl.classList.toggle(`mk_sidebar_type_${other}`, other === type);
    }
}

/**
 * Shared reactive state: the sidebar type decides whether the icon bar shows its panel, the menu
 * layout (sidebar | iconbar | top) follows `data-glass-menu` and changes live in the theme drawer.
 */
export const shellState = reactive({ sidebarType: 'large', menuLayout: 'sidebar' });

/**
 * Stable hue (0-359) of an app: FNV-1a over its xmlid (or label). Never random, so an app keeps
 * its tint across sessions, users and reloads. The result is an integer, safe in a style value.
 */
export function appHue(key) {
    let hash = 0x811c9dc5;
    for (const char of String(key ?? '')) {
        hash ^= char.codePointAt(0);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash % 360;
}

const DATA_IMAGE = /^data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
const CORE_PATH = /^\/(?:web\/image|web\/static|base\/static|[a-z0-9_]+\/static)\/[\w\-./?=&%]*$/i;

export const FALLBACK_ICON = '/base/static/description/icon.png';

/**
 * Only icon sources Odoo itself produces are rendered: base64 raster/SVG data URIs of
 * `web_icon_data` and same-origin core asset paths. Everything else gets the bundled icon.
 */
export function glassIconSrc(src) {
    if (
        typeof src === 'string' &&
        !src.includes('..') &&
        (DATA_IMAGE.test(src) || CORE_PATH.test(src))
    ) {
        return src;
    }
    return FALLBACK_ICON;
}

/** Lowercase, accent-free text for client side matching. */
export function normalize(text) {
    return String(text ?? '')
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .trim();
}

/**
 * Filter the already loaded menu data. Returns the matching apps and, when there is a query,
 * the matching sub menus (never more than `limit`). No request is made.
 */
export function filterLauncher(apps, menuItems, query, limit = 12) {
    const needle = normalize(query);
    if (!needle) {
        return { apps, hits: [] };
    }
    const matchedApps = apps.filter((app) => normalize(app.label).includes(needle));
    const hits = (menuItems || [])
        .filter((item) => normalize(`${item.parents} ${item.label}`).includes(needle))
        .slice(0, limit);
    return { apps: matchedApps, hits };
}

/** Time-of-day greeting key: morning / afternoon / evening. */
export function dayPart(hour) {
    if (hour < 12) {
        return 'morning';
    }
    return hour < 18 ? 'afternoon' : 'evening';
}

/** "Mitchell Admin" -> "Mitchell"; an account named after its role ("Administrator") gets a plain greeting (BL-098). */
const ROLE_NAMES = new Set(['administrator', 'admin', 'odoobot', 'root', 'user', 'demo']);
export function greetingName(fullName) {
    const first = (fullName || '').trim().split(/\s+/)[0] || '';
    return ROLE_NAMES.has(first.toLowerCase()) ? '' : first;
}

/** The greeting of the dashboard hero and the home launcher: "Good morning, Mitchell", or "Good morning" without a usable name. */
export function greetingText(fullName, hour) {
    const name = greetingName(fullName);
    const part = dayPart(hour);
    if (!name) {
        return { morning: _t('Good morning'), afternoon: _t('Good afternoon') }[part] || _t('Good evening');
    }
    if (part === 'morning') {
        return _t('Good morning, %s', name);
    }
    return part === 'afternoon' ? _t('Good afternoon, %s', name) : _t('Good evening, %s', name);
}

/**
 * Roving focus for a vertical (or horizontal) list: Arrow keys, Home and End move between the
 * focusable items of `container`. Returns true when the key was handled.
 */
export function rovingFocus(ev, container, selector, { horizontal = false } = {}) {
    const rtl = horizontal && getComputedStyle(container).direction === 'rtl';
    const next = horizontal ? (rtl ? 'ArrowLeft' : 'ArrowRight') : 'ArrowDown';
    const prev = horizontal ? (rtl ? 'ArrowRight' : 'ArrowLeft') : 'ArrowUp';
    if (![next, prev, 'Home', 'End'].includes(ev.key) || ev.ctrlKey || ev.altKey || ev.metaKey) {
        return false;
    }
    const items = [...container.querySelectorAll(selector)].filter((el) => !el.disabled);
    if (!items.length) {
        return false;
    }
    const index = items.indexOf(ev.target.closest(selector));
    if (index === -1) {
        return false; // the key comes from something that is not an item (e.g. the sidebar toggle)
    }
    let target;
    if (ev.key === 'Home') {
        target = items[0];
    } else if (ev.key === 'End') {
        target = items.at(-1);
    } else if (ev.key === next) {
        target = items[(index + 1) % items.length];
    } else {
        target = items[(index - 1 + items.length) % items.length];
    }
    ev.preventDefault();
    target.focus();
    return true;
}

export const HELP_URL_MAX = 2048;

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
