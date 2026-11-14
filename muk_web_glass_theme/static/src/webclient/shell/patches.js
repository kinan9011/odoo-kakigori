import { Component, useEffect, useState } from '@odoo/owl';

import { browser } from '@web/core/browser/browser';
import { cookie } from '@web/core/browser/cookie';
import { isMacOS } from '@web/core/browser/feature_detection';
import { _t } from '@web/core/l10n/translation';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { useService } from '@web/core/utils/hooks';
import { rpc } from '@web/core/network/rpc';
import { patch } from '@web/core/utils/patch';
import { imageUrl } from '@web/core/utils/urls';
import { session } from '@web/session';

import { NavBar } from '@web/webclient/navbar/navbar';
import { SwitchCompanyMenu } from '@web/webclient/switch_company_menu/switch_company_menu';
import { computeAppsAndMenuItems } from '@web/webclient/menus/menu_helpers';
import { WebClient } from '@web/webclient/webclient';

import { ImStatusDropdown } from '@mail/core/common/im_status_dropdown';
import { AppsBar } from '@muk_web_appsbar/webclient/appsbar/appsbar';

import { GlassAppStrip, GlassMenuPanel } from './shell';
import {
    appHue,
    applySidebarType,
    dayPart,
    filterLauncher,
    glassIconSrc,
    glassMenuLayout,
    readSidebarType,
    rovingFocus,
    shellState,
} from './utils';

const { DateTime } = luxon;

// ----------------------------------------------------------------------
// Web client: mount the panel / strip that belongs to the layout
// ----------------------------------------------------------------------

patch(WebClient, {
    components: {
        ...WebClient.components,
        GlassMenuPanel,
        GlassAppStrip,
    },
});

patch(WebClient.prototype, {
    setup() {
        super.setup(...arguments);
        shellState.sidebarType = readSidebarType();
        shellState.menuLayout = glassMenuLayout();
        this.glassShell = useState(shellState);
    },

    /** Reactive: the theme drawer previews the menu layout without a reload. */
    get glassLayout() {
        return this.glassShell.menuLayout;
    },
});

// ----------------------------------------------------------------------
// Sidebar (muk_web_appsbar): brand, collapse toggle, keyboard navigation
// ----------------------------------------------------------------------

patch(AppsBar.prototype, {
    setup() {
        super.setup(...arguments);
        this.orm = useService('orm');
        this.glassShell = useState(shellState);
    },

    get glassBrandName() {
        return user.activeCompany?.name || '';
    },

    get glassBrandInitial() {
        return this.glassBrandName.trim().charAt(0).toUpperCase() || '·';
    },

    get glassNavLabel() {
        return _t('Applications');
    },

    get glassToggleLabel() {
        return this.glassShell.sidebarType === 'large'
            ? _t('Collapse sidebar')
            : _t('Expand sidebar');
    },

    glassIconSrc(app) {
        return glassIconSrc(app.webIconData);
    },

    glassHue(app) {
        return appHue(app.xmlid || app.label);
    },

    /** Large <-> small, stored in the user's own `sidebar_type` (core self-writeable field). */
    async onGlassToggle() {
        if (this.glassToggling) {
            return;
        }
        this.glassToggling = true;
        const previous = shellState.sidebarType;
        const next = previous === 'large' ? 'small' : 'large';
        shellState.sidebarType = next;
        applySidebarType(next);
        try {
            await this.orm.write('res.users', [user.userId], { sidebar_type: next });
        } catch (error) {
            // the server refused or is unreachable: show what is actually stored
            shellState.sidebarType = previous;
            applySidebarType(previous);
            throw error;
        } finally {
            this.glassToggling = false;
        }
    },

    onGlassKeydown(ev) {
        rovingFocus(ev, ev.currentTarget, 'a.nav-link');
    },
});

// ----------------------------------------------------------------------
// Company chip (core SwitchCompanyMenu)
// ----------------------------------------------------------------------

patch(SwitchCompanyMenu.prototype, {
    get glassInitial() {
        return (user.activeCompany?.name || '').trim().charAt(0).toUpperCase() || '·';
    },
});

// ----------------------------------------------------------------------
// Home launcher (muk_web_theme apps menu): greeting, date, client side search
// ----------------------------------------------------------------------

patch(NavBar.prototype, {
    setup() {
        super.setup(...arguments);
        this.launcher = useState({ query: '' });
    },

    /** The search starts empty each time the launcher opens. */
    resetLauncher() {
        this.launcher.query = '';
    },

    /** Typing starts in the search field, so the command palette of muk's window listener never opens. */
    focusLauncher() {
        document.querySelector('.mk_app_menu .o_glass_launcher_input')?.focus();
    },

    get launcherData() {
        const apps = this.appMenuService.getAppsMenuItems();
        // sub menus are only needed (and traversed) when there is something to search for
        const menuItems = this.launcher.query.trim()
            ? computeAppsAndMenuItems(this.menuService.getMenuAsTree('root')).menuItems
            : [];
        return filterLauncher(apps, menuItems, this.launcher.query);
    },

    get launcherEyebrow() {
        return DateTime.now().toLocaleString({ weekday: 'long', day: 'numeric', month: 'long' });
    },

    get launcherGreeting() {
        const name = (user.name || '').trim().split(/\s+/)[0] || '';
        const hour = DateTime.now().hour;
        const part = dayPart(hour);
        if (part === 'morning') {
            return _t('Good morning, %s', name);
        }
        return part === 'afternoon' ? _t('Good afternoon, %s', name) : _t('Good evening, %s', name);
    },

    launcherHue(item) {
        return appHue(item.xmlid || item.label);
    },

    launcherIcon(app) {
        return glassIconSrc(app.webIconData);
    },

    onLauncherInput(ev) {
        this.launcher.query = ev.target.value;
    },

    onLauncherKeydown(ev) {
        // Printable keys stay in the field: muk's window listener would open the command palette.
        if (ev.key.length === 1 && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
            ev.stopPropagation();
            return;
        }
        const menu = ev.target.closest('.mk_app_menu');
        if (ev.key === 'ArrowDown') {
            ev.preventDefault();
            ev.stopPropagation();
            menu?.querySelector('.o_app, .o_glass_menu_hit')?.focus();
        } else if (ev.key === 'Enter') {
            ev.preventDefault();
            ev.stopPropagation();
            const { apps, hits } = this.launcherData;
            const first = apps[0] || hits[0];
            if (first) {
                this.menuService.selectMenu(first.id);
                this.launcher.query = '';
            }
        }
    },
});

// ----------------------------------------------------------------------
// Systray: search trigger (core command palette) and native dark mode toggle
// ----------------------------------------------------------------------

export class GlassSearchTrigger extends Component {
    static template = 'muk_web_glass_theme.SearchTrigger';
    static props = {};

    setup() {
        this.command = useService('command');
    }

    get label() {
        return _t('Search or jump to…');
    }

    get hotkey() {
        return isMacOS() ? '⌘K' : 'Ctrl K';
    }

    onClick() {
        this.command.openMainPalette({});
    }
}

export class GlassDarkToggle extends Component {
    static template = 'muk_web_glass_theme.DarkToggle';
    static props = {};

    get isDark() {
        return cookie.get('color_scheme') === 'dark';
    }

    get label() {
        return this.isDark ? _t('Switch to light mode') : _t('Switch to dark mode');
    }

    /** Odoo's own mechanism: the `color_scheme` cookie is read by the server on the next page load. */
    onClick() {
        cookie.set('color_scheme', this.isDark ? 'light' : 'dark');
        browser.location.reload();
    }
}

registry.category('systray').add('muk_web_glass_theme.search', { Component: GlassSearchTrigger }, { sequence: 1000 });
registry.category('systray').add('muk_web_glass_theme.dark', { Component: GlassDarkToggle }, { sequence: 5 });

// ----------------------------------------------------------------------
// User menu: identity card and presence control (mail's `manual_im_status`)
// ----------------------------------------------------------------------

export class GlassUserCard extends Component {
    static template = 'muk_web_glass_theme.UserCard';
    static props = {};

    setup() {
        this.name = user.name;
        this.login = user.login;
        this.dbName = this.env.debug ? session.db : '';
        this.source = imageUrl('res.partner', user.partnerId, 'avatar_128', { unique: user.writeDate });
    }
}

export class GlassImStatus extends ImStatusDropdown {
    static template = 'muk_web_glass_theme.ImStatus';
    static components = {};
    static props = [];

    setup() {
        super.setup();
        this.state = useState({ pending: null });
        // The store answers through the bus: drop the optimistic value once it changed.
        useEffect(
            () => {
                this.state.pending = null;
            },
            () => [this.store.self?.im_status],
        );
    }

    get options() {
        return [
            { value: 'online', label: _t('Online') },
            { value: 'away', label: _t('Away') },
            { value: 'busy', label: _t('Busy') },
            { value: 'offline', label: _t('Offline') },
        ];
    }

    get groupLabel() {
        return _t('Presence');
    }

    isSelected(value) {
        const current = this.state.pending ?? (this.store.self?.im_status || 'offline');
        return current.includes(value);
    }

    /** Same core route as the native dropdown; the optimistic value is dropped if the call fails. */
    async onSelect(value) {
        this.state.pending = value;
        try {
            await rpc('/mail/set_manual_im_status', { status: value });
        } catch (error) {
            this.state.pending = null;
            throw error;
        }
    }

    onKeydown(ev) {
        if (rovingFocus(ev, ev.currentTarget, 'button.o_glass_presence_opt', { horizontal: true })) {
            ev.stopPropagation(); // keep the dropdown's own arrow navigation out of the control
        }
    }
}

registry.category('user_menuitems').add(
    'glass_user_card',
    () => ({ type: 'component', contentComponent: GlassUserCard, sequence: 1 }),
    { sequence: 1 },
);
registry.category('user_menuitems').add(
    'im_status',
    () => ({ type: 'component', contentComponent: GlassImStatus, sequence: 45 }),
    { force: true },
);
