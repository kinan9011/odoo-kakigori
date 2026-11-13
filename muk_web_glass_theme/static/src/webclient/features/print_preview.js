import { Component, useRef, useState } from '@odoo/owl';

import { Dialog } from '@web/core/dialog/dialog';
import { _t } from '@web/core/l10n/translation';
import { rpc } from '@web/core/network/rpc';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { useService } from '@web/core/utils/hooks';
import { downloadReport, getReportUrl } from '@web/webclient/actions/reports/utils';

import { glassFeature } from './features';

export const ZOOM_MIN = 80;
export const ZOOM_MAX = 130;
export const ZOOM_STEP = 10;

// Only these capabilities are granted to the report page: it may be printed, and nothing else
// (no scripts, forms, popups, top navigation, downloads, pointer lock). `allow-same-origin` lets the
// parent call print() and add the core body classes; without `allow-scripts` the report cannot run code.
// Keep in sync with the literal `sandbox` attribute of the template (a test compares both).
export const PRINT_SANDBOX = 'allow-same-origin allow-modals';

const REPORT_NAME = /^[A-Za-z0-9_.\-]+$/;
const MODEL_NAME = /^[A-Za-z0-9_.]+$/;

export function clampZoom(value) {
    return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(Number(value) || 100)));
}

/** The "compose and send" action of core mail for the records the report was started on, or false. */
export function emailAction(action) {
    const context = action.context || {};
    const model = context.active_model;
    const ids = context.active_ids;
    if (
        typeof model !== 'string' ||
        !MODEL_NAME.test(model) ||
        !Array.isArray(ids) ||
        !ids.length ||
        !ids.every((id) => Number.isInteger(id) && id > 0)
    ) {
        return false;
    }
    return {
        type: 'ir.actions.act_window',
        res_model: 'mail.compose.message',
        views: [[false, 'form']],
        target: 'new',
        context: {
            default_model: model,
            default_res_ids: ids,
            default_composition_mode: ids.length > 1 ? 'mass_mail' : 'comment',
        },
    };
}

/**
 * Print preview: the HTML version of a PDF report in a sandboxed frame, with zoom, Email, Download
 * (core `/report/download`) and Print. Rendering, report access rights and the PDF are the core
 * routes; this component adds no rendering code and no endpoint.
 */
export class GlassPrintPreview extends Component {
    static template = 'muk_web_glass_theme.PrintPreview';
    static components = { Dialog };
    static props = {
        action: Object,
        close: Function,
    };

    setup() {
        this.actionService = useService('action');
        this.notification = useService('notification');
        this.ui = useService('ui');
        this.frameRef = useRef('frame');
        this.state = useState({ zoom: 100, loaded: false, busy: false });
    }

    get title() {
        return this.props.action.display_name || this.props.action.name || _t('Print preview');
    }

    get reportUrl() {
        return getReportUrl(this.props.action, 'html', user.context);
    }

    get zoomPercent() {
        return `${this.state.zoom}%`;
    }

    get zoomStyle() {
        return `--glass-print-zoom: ${this.state.zoom / 100}`;
    }

    get canZoomOut() {
        return this.state.zoom > ZOOM_MIN;
    }

    get canZoomIn() {
        return this.state.zoom < ZOOM_MAX;
    }

    get email() {
        return emailAction(this.props.action);
    }

    zoom(delta) {
        this.state.zoom = clampZoom(this.state.zoom + delta);
    }

    onLoad(ev) {
        this.state.loaded = true;
        const body = ev.target.contentDocument?.body;
        body?.classList.add('o_in_iframe', 'container-fluid');
        body?.classList.remove('container');
    }

    print() {
        this.frameRef.el?.contentWindow?.print();
    }

    async download() {
        if (this.state.busy) {
            return;
        }
        this.state.busy = true;
        this.ui.block();
        try {
            const context = { ...user.context, ...(this.props.action.context || {}) };
            const { success, message } = await downloadReport(rpc, this.props.action, 'pdf', context);
            if (message) {
                this.notification.add(message, { sticky: true, title: _t('Report') });
            }
            if (!success) {
                return;
            }
        } finally {
            this.ui.unblock();
            this.state.busy = false;
        }
    }

    sendEmail() {
        const email = this.email;
        if (email) {
            this.props.close();
            this.actionService.doAction(email);
        }
    }
}

/**
 * Report action handler (consulted by the action service before it downloads the PDF): with the
 * feature on, a PDF report opens the preview. Anything unexpected falls through to core behaviour.
 */
export function glassPrintHandler(action, options, env) {
    if (
        !glassFeature('print_preview') ||
        action.report_type !== 'qweb-pdf' ||
        typeof action.report_name !== 'string' ||
        !REPORT_NAME.test(action.report_name) ||
        env.isSmall
    ) {
        return false;
    }
    env.services.dialog.add(GlassPrintPreview, { action });
    return true;
}

registry.category('ir.actions.report handlers').add('glass_print_preview', glassPrintHandler);
