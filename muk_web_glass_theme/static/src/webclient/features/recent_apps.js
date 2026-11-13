import { useState } from '@odoo/owl';

import { browser } from '@web/core/browser/browser';
import { user } from '@web/core/user';
import { useBus } from '@web/core/utils/hooks';
import { patch } from '@web/core/utils/patch';

import { NavBar } from '@web/webclient/navbar/navbar';

export const RECENT_STORE_MAX = 6;
export const RECENT_SHOWN_MAX = 4;

const storageKey = () => `glass_recent_apps_${Number.isInteger(user.userId) ? user.userId : 0}`;

/**
 * Parse the stored value: only positive integers survive (anything else, e.g. markup written into
 * the storage by hand, is dropped), unique, newest first, at most `limit`.
 */
export function sanitizeRecent(raw, limit = RECENT_STORE_MAX) {
    let ids;
    try {
        ids = JSON.parse(raw);
    } catch {
        return [];
    }
    if (!Array.isArray(ids)) {
        return [];
    }
    return [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))].slice(0, limit);
}

export function pushRecent(ids, id, limit = RECENT_STORE_MAX) {
    return Number.isInteger(id) && id > 0 ? [id, ...ids.filter((other) => other !== id)].slice(0, limit) : ids;
}

/** Only apps the menu service really offers are shown (forged or stale ids are ignored). */
export function recentApps(ids, apps, limit = RECENT_SHOWN_MAX) {
    const byId = new Map(apps.map((app) => [app.id, app]));
    return ids.map((id) => byId.get(id)).filter(Boolean).slice(0, limit);
}

function readStored() {
    try {
        return sanitizeRecent(browser.localStorage.getItem(storageKey()));
    } catch {
        return []; // storage blocked: the strip simply stays empty
    }
}

function writeStored(ids) {
    try {
        browser.localStorage.setItem(storageKey(), JSON.stringify(ids));
    } catch {
        // storage full or blocked: per-viewer convenience only
    }
}

// There is no server side usage data for apps (neither muk_web_appsbar nor core keeps any), so the
// last opened apps are remembered per user in this browser. It is a convenience, never a permission.
patch(NavBar.prototype, {
    setup() {
        super.setup(...arguments);
        this.glassRecent = useState({ ids: readStored() });
        useBus(this.env.bus, 'MENUS:APP-CHANGED', () => this.glassRememberApp());
    },

    glassRememberApp() {
        const app = this.appMenuService.getCurrentApp();
        if (app) {
            this.glassRecent.ids = pushRecent(this.glassRecent.ids, app.id);
            writeStored(this.glassRecent.ids);
        }
    },

    /** Up to four recently used apps, hidden while the launcher search is in use. */
    get launcherRecent() {
        if (this.launcher.query.trim()) {
            return [];
        }
        return recentApps(this.glassRecent.ids, this.appMenuService.getAppsMenuItems());
    },
});
