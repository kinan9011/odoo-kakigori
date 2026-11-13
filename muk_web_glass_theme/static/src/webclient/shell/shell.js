import { Component, useRef, useState } from '@odoo/owl';

import { Dropdown } from '@web/core/dropdown/dropdown';
import { DropdownItem } from '@web/core/dropdown/dropdown_item';
import { _t } from '@web/core/l10n/translation';
import { useBus, useService } from '@web/core/utils/hooks';

import { appHue, glassIconSrc, rovingFocus } from './utils';

/**
 * Flatten the children of a menu tree into render entries: group headers and selectable leaves.
 * `depth` indents nested groups; names are kept as plain strings (templates escape them).
 */
export function flattenSections(children, depth = 0) {
    const entries = [];
    for (const child of children || []) {
        if (child.childrenTree?.length) {
            entries.push({ key: `g${child.id}`, group: true, label: child.name, depth });
            entries.push(...flattenSections(child.childrenTree, depth + 1));
        } else {
            entries.push({
                key: `m${child.id}`,
                group: false,
                id: child.id,
                label: child.name,
                actionID: child.actionID,
                depth,
                menu: child,
            });
        }
    }
    return entries;
}

/**
 * Current-app menu panel of the icon bar layout (208px next to the 62px rail).
 * Data comes from the `menu` service tree; nothing is fetched.
 */
export class GlassMenuPanel extends Component {
    static template = 'muk_web_glass_theme.GlassMenuPanel';
    static props = {};

    setup() {
        this.menu = useService('menu');
        this.action = useService('action');
        this.state = useState({ activeId: null });
        useBus(this.env.bus, 'MENUS:APP-CHANGED', () => {
            this.state.activeId = null;
            this.render();
        });
        useBus(this.env.bus, 'ACTION_MANAGER:UI-UPDATED', () => {
            // the loaded action decides the highlight again (breadcrumbs, palette, links)
            this.state.activeId = null;
            this.render();
        });
        this.listRef = useRef('list');
    }

    get app() {
        return this.menu.getCurrentApp();
    }

    get label() {
        return _t('App menu');
    }

    get iconSrc() {
        return glassIconSrc(this.app?.webIconData);
    }

    get entries() {
        const app = this.app;
        return app ? flattenSections(this.menu.getMenuAsTree(app.id).childrenTree) : [];
    }

    isActive(entry) {
        if (this.state.activeId !== null) {
            return this.state.activeId === entry.id;
        }
        return Boolean(
            entry.actionID && this.action.currentController?.action?.id === entry.actionID,
        );
    }

    onSelect(entry) {
        this.state.activeId = entry.id;
        this.menu.selectMenu(entry.menu);
    }

    onKeydown(ev) {
        rovingFocus(ev, this.listRef.el, 'button.o_glass_panel_item');
    }
}

/**
 * Top menu layout: one button per app (user ordering of `app_menu`), the current app shown as
 * a pill whose dropdown lists its sections.
 */
export class GlassAppStrip extends Component {
    static template = 'muk_web_glass_theme.GlassAppStrip';
    static components = { Dropdown, DropdownItem };
    static props = {};

    setup() {
        this.appMenu = useService('app_menu');
        this.menu = useService('menu');
        this.stripRef = useRef('strip');
        useBus(this.env.bus, 'MENUS:APP-CHANGED', () => this.render());
    }

    get label() {
        return _t('Applications');
    }

    get apps() {
        return this.appMenu.getAppsMenuItems();
    }

    get currentAppId() {
        return this.appMenu.getCurrentApp()?.id;
    }

    sections(app) {
        return flattenSections(this.menu.getMenuAsTree(app.id).childrenTree);
    }

    hue(app) {
        return appHue(app.xmlid || app.label);
    }

    iconSrc(app) {
        return glassIconSrc(app.webIconData);
    }

    onSelectApp(app) {
        this.appMenu.selectApp(app);
    }

    onSelectSection(entry) {
        this.menu.selectMenu(entry.menu);
    }

    onKeydown(ev) {
        rovingFocus(ev, this.stripRef.el, '.o_glass_strip_item', { horizontal: true });
    }
}
