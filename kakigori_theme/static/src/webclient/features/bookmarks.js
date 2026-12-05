import { Component, useEffect, useState } from '@odoo/owl';

import { Dropdown } from '@web/core/dropdown/dropdown';
import { DropdownItem } from '@web/core/dropdown/dropdown_item';
import { _t } from '@web/core/l10n/translation';
import { registry } from '@web/core/registry';
import { useBus, useService } from '@web/core/utils/hooks';

import { useGlassFeatures } from './features';

export const BOOKMARK_NAME_MAX = 80;
export const BOOKMARK_VIEW_TYPES = ['list', 'kanban', 'form', 'calendar', 'pivot', 'graph', 'activity'];
const FIELDS = ['name', 'res_model', 'res_id', 'action_id', 'view_type'];
const MODEL_NAME = /^[A-Za-z0-9_.]+$/;

/** Many2one values arrive as `[id, name]` (or false); the tuple only needs the id. */
function actionIdOf(value) {
    return Array.isArray(value) ? value[0] : value || false;
}

/**
 * The tuple `(res_model, res_id, action_id, view_type)` of the page the user is looking at, or
 * `false` when the page cannot be bookmarked (client action, dashboard, ...). There is no URL: the
 * server validates the tuple against the user's access and only the tuple is used to navigate.
 */
export function currentTarget(controller) {
    const props = controller?.props || {};
    const action = controller?.action || {};
    const resModel = props.resModel;
    const viewType = props.type;
    if (
        typeof resModel !== 'string' ||
        !MODEL_NAME.test(resModel) ||
        !BOOKMARK_VIEW_TYPES.includes(viewType)
    ) {
        return false;
    }
    const resId = Number.isInteger(props.resId) && props.resId > 0 ? props.resId : 0;
    if ((viewType === 'form') !== Boolean(resId)) {
        return false; // new (unsaved) record, or a form without record
    }
    return {
        res_model: resModel,
        res_id: resId,
        action_id: action.type === 'ir.actions.act_window' && Number.isInteger(action.id) ? action.id : false,
        view_type: viewType,
    };
}

export function sameTarget(bookmark, target) {
    return (
        Boolean(target) &&
        bookmark.res_model === target.res_model &&
        (bookmark.res_id || 0) === target.res_id &&
        bookmark.view_type === target.view_type &&
        actionIdOf(bookmark.action_id) === target.action_id
    );
}

/** The action request to open a bookmark from the tuple the server returned (`glass_target`). */
export function navigation(target) {
    const resId = target.res_id || false;
    if (target.action_id) {
        return {
            request: target.action_id,
            options: {
                clearBreadcrumbs: true,
                viewType: target.view_type,
                ...(resId ? { props: { resId } } : {}),
            },
        };
    }
    const views = [[false, target.view_type]];
    if (target.view_type !== 'form') {
        views.push([false, 'form']);
    }
    return {
        request: {
            type: 'ir.actions.act_window',
            res_model: target.res_model,
            ...(resId ? { res_id: resId } : {}),
            views,
            target: 'current',
        },
        options: { clearBreadcrumbs: true },
    };
}

/** Header dropdown: the user's own bookmarks (`glass.bookmark`, owner-only), add the page, remove, open. */
export class GlassBookmarks extends Component {
    static template = 'kakigori_theme.Bookmarks';
    static components = { Dropdown, DropdownItem };
    static props = {};

    setup() {
        this.orm = useService('orm');
        this.actionService = useService('action');
        this.menu = useService('menu');
        this.notification = useService('notification');
        this.on = useGlassFeatures();
        this.state = useState({ items: [], loaded: false, busy: false });
        this.seq = 0;
        // the current controller is not reactive: show the state of the page that is open now
        useBus(this.env.bus, 'ACTION_MANAGER:UI-UPDATED', () => this.render());
        useEffect(
            () => {
                if (this.enabled) {
                    this.load();
                }
            },
            () => [this.enabled],
        );
    }

    get enabled() {
        return this.on('bookmarks');
    }

    get label() {
        return _t('Bookmarks');
    }

    get target() {
        return currentTarget(this.actionService.currentController);
    }

    get current() {
        const target = this.target;
        return target ? this.state.items.find((item) => sameTarget(item, target)) : undefined;
    }

    get pageName() {
        const controller = this.actionService.currentController;
        const app = this.menu.getCurrentApp()?.name;
        const page = controller?.displayName || controller?.action?.name || '';
        return [app, page].filter(Boolean).join(' / ').slice(0, BOOKMARK_NAME_MAX).trim();
    }

    /** Background load: a failure shows no dialog (the next open retries) and a stale answer never wins. */
    async load() {
        const seq = ++this.seq;
        try {
            const items = await this.orm.searchRead('glass.bookmark', [], FIELDS, { limit: 50, order: 'id desc' });
            if (seq === this.seq) {
                this.state.items = items;
                this.state.loaded = true;
            }
        } catch {
            // the list keeps its last known content; the user did not ask for this request
        }
    }

    async toggleCurrent() {
        const current = this.current;
        const target = this.target;
        if (this.state.busy || (!current && !target)) {
            return;
        }
        this.state.busy = true;
        try {
            if (current) {
                await this.orm.unlink('glass.bookmark', [current.id]);
            } else {
                await this.orm.create('glass.bookmark', [{ name: this.pageName || target.res_model, ...target }]);
            }
            await this.load();
        } finally {
            this.state.busy = false;
        }
    }

    async open(item) {
        // validated again by the server for the current user; only its answer is used to navigate
        const target = await this.orm.call('glass.bookmark', 'glass_target', [[item.id]]);
        const { request, options } = navigation(target);
        await this.actionService.doAction(request, options);
    }

    async remove(item) {
        if (this.state.busy) {
            return; // a double click would unlink a record that is already gone (MissingError dialog)
        }
        this.state.busy = true;
        try {
            await this.orm.unlink('glass.bookmark', [item.id]);
            await this.load();
        } finally {
            this.state.busy = false;
        }
    }

    onOpenChanged(isOpen) {
        if (isOpen && this.enabled) {
            this.load();
        }
    }
}

registry.category('systray').add('kakigori_theme.bookmarks', { Component: GlassBookmarks }, { sequence: 6 });
