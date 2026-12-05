import { reactive, useEffect, useState, useSubEnv } from '@odoo/owl';

import { getActiveHotkey } from '@web/core/hotkeys/hotkey_service';
import { _t } from '@web/core/l10n/translation';
import { patch } from '@web/core/utils/patch';
import { useService } from '@web/core/utils/hooks';
import { ListController } from '@web/views/list/list_controller';
import { ListRenderer } from '@web/views/list/list_renderer';

import { glassLazy, loadGlassLazy } from '@kakigori_theme/core/lazy';
import { useGlassFeatures } from './features';

// the side panel (record_preview_panel.js, its template and styles) is fetched when a preview is first opened
const LazyRecordPreview = glassLazy('kakigori_theme.RecordPreview');

// ----------------------------------------------------------------------
// List view: "Preview" pill in the open-form-view column, panel next to the list
// ----------------------------------------------------------------------

patch(ListController.prototype, {
    setup() {
        super.setup(...arguments);
        this.glassFeatures = useGlassFeatures();
        this.glassPreviewNotification = useService('notification');
        // one reactive holder per list; the renderer subscribes to it through the sub environment
        const preview = reactive({
            resId: null,
            available: () => this.glassPreviewAvailable,
            toggle: (record) => this.glassTogglePreview(record),
        });
        this.glassPreview = useState(preview);
        useSubEnv({ glassPreview: preview });
        // W13 (BL-069): the panel can also unmount without the pill (the record left the list: reload, filter, group).
        // Focus would drop to <body>, so it moves to the list container instead.
        let wasOpen = false;
        useEffect(
            (open) => {
                if (wasOpen && !open && !this.glassPillClosed) {
                    const list = this.rootRef.el?.querySelector('.o_list_renderer');
                    if (list) {
                        list.tabIndex = -1;
                        list.focus({ preventScroll: true });
                    }
                }
                this.glassPillClosed = false;
                wasOpen = open;
            },
            () => [this.glassPreviewOpen],
        );
    },

    /**
     * Resolved through the prototype, not `static components`: controllers such as the sales list
     * copy `ListController.components` when they are defined, so a patch of the static would not reach them.
     */
    get glassPreviewComponent() {
        return LazyRecordPreview;
    },

    /** `[id, 'form']` entry of the action's views, or undefined when the model has no form view. */
    get glassFormView() {
        return (this.env.config?.views || []).find(([, type]) => type === 'form');
    },

    get glassPreviewAvailable() {
        return Boolean(
            this.glassFeatures('rec_preview') &&
                !this.env.inDialog &&
                !this.env.isSmall &&
                this.glassFormView,
        );
    },

    get glassPreviewOpen() {
        const resId = this.glassPreview.resId;
        return Boolean(
            resId &&
                this.glassPreviewAvailable &&
                this.model.root.records?.some((record) => record.resId === resId),
        );
    },

    async glassTogglePreview(record) {
        // a second click on the pill whose bundle is still loading is a close: `resId` is not set yet, so the pending load is cancelled
        if (this.glassPreview.resId === record.resId || this.glassPreviewLoading === record.resId) {
            this.glassPreviewLoading = null;
            this.glassPreview.resId = null;
            return;
        }
        // W17 (FF-3): load the panel first. A bundle that fails to load inside the mounted list left `resId` set, so every
        // later render of the list mounted the failing panel again. Now nothing changes until the code is there.
        this.glassPreviewLoading = record.resId; // not reactive: nothing renders from it
        try {
            await loadGlassLazy('kakigori_theme.RecordPreview');
        } catch {
            if (this.glassPreviewLoading === record.resId) {
                this.glassPreviewLoading = null;
                this.glassPreviewNotification.add(_t('The preview could not be loaded. Check the connection and try again.'), { type: 'warning' });
            }
            return;
        }
        if (this.glassPreviewLoading !== record.resId) {
            return; // closed, or another row was asked, while the bundle loaded
        }
        this.glassPreviewLoading = null;
        this.glassPreview.resId = record.resId;
    },

    glassClosePreview() {
        const resId = this.glassPreview.resId;
        this.glassPreview.resId = null;
        this.glassPillClosed = Boolean(resId); // only when a panel was open: the effect that resets the flag runs on that change
        // hand the focus back to the pill that opened the panel
        this.rootRef.el?.querySelector(`.o_glass_preview_pill[data-res-id="${resId}"]`)?.focus();
    },

    glassOpenPreviewed() {
        const record = this.model.root.records.find((rec) => rec.resId === this.glassPreview.resId);
        if (record) {
            this.openRecord(record, { force: true });
        }
    },
});

patch(ListRenderer.prototype, {
    setup() {
        super.setup(...arguments);
        this.glassFeatures = useGlassFeatures();
        this.glassPreview = this.env.glassPreview ? useState(this.env.glassPreview) : null;
    },

    /** The pill replaces the "View" button of the optional column; never in x2many lines or dialogs. */
    get glassPreviewPill() {
        return Boolean(
            this.glassPreview &&
                !this.isX2Many &&
                !this.props.hasOpenFormViewButton &&
                !this.debugOpenView && // keep core's debug "open in form view" column
                this.glassFeatures('rec_preview') &&
                this.glassPreview.available(),
        );
    },

    get hasOpenFormViewColumn() {
        return super.hasOpenFormViewColumn || this.glassPreviewPill;
    },

    glassPreviewIsOpen(record) {
        return Boolean(record.resId) && this.glassPreview?.resId === record.resId;
    },

    glassOnPreview(record) {
        this.glassPreview?.toggle(record);
    },

    /** Keyboard path of the pill (it is not a tab stop): Shift+Enter on any cell of a row toggles its preview. */
    onCellKeydown(ev, group = null, record = null) {
        if (record?.resId && this.glassPreviewPill && !this.editedRecord && getActiveHotkey(ev) === 'shift+enter') {
            ev.preventDefault();
            ev.stopPropagation();
            this.glassOnPreview(record);
            return;
        }
        return super.onCellKeydown(...arguments);
    },
});
