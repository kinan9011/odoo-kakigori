import { Component, onMounted, reactive, useEffect, useRef, useState, useSubEnv } from '@odoo/owl';

import { _t } from '@web/core/l10n/translation';
import { deserializeDate, deserializeDateTime } from '@web/core/l10n/dates';
import { useHotkey } from '@web/core/hotkeys/hotkey_hook';
import { getActiveHotkey } from '@web/core/hotkeys/hotkey_service';
import { evaluateBooleanExpr } from '@web/core/py_js/py';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { useService } from '@web/core/utils/hooks';
import { patch } from '@web/core/utils/patch';
import { ListController } from '@web/views/list/list_controller';
import { ListRenderer } from '@web/views/list/list_renderer';
import { formatMany2one, formatSelection } from '@web/views/fields/formatters';

import { useGlassFeatures } from './features';
import { isVisible, previewFields, previewSpecification, previewStatusField } from './preview_utils';

const IDENT = /[A-Za-z_][A-Za-z0-9_]*/g;

/** Plain text of a value for the summary; everything is rendered with t-esc by the template. */
export function formatPreviewValue(entry, value, data) {
    const { type, field } = entry;
    if (type === 'boolean') {
        return value ? _t('Yes') : _t('No');
    }
    if (value === false || value === null || value === undefined) {
        return '';
    }
    switch (type) {
        case 'many2one':
            return formatMany2one(value);
        case 'selection':
            return formatSelection(value, { selection: field.selection });
        case 'date':
        case 'datetime': {
            const parsed = type === 'date' ? deserializeDate(value) : deserializeDateTime(value);
            const formatter = registry.category('formatters').get(type, null);
            return formatter && parsed ? String(formatter(parsed)) : '';
        }
        default: {
            const formatter = registry.category('formatters').get(type, null);
            return String(formatter ? formatter(value, { field, data, digits: field.digits }) : value);
        }
    }
}

/**
 * Read-only summary of a list record in a side panel. It uses the form view of the model as the
 * current user receives it (`get_views` removes what the user may not see) and reads the values with
 * the standard `web_read` under that user's rights. No endpoint of its own.
 */
export class GlassRecordPreview extends Component {
    static template = 'muk_web_glass_theme.RecordPreview';
    static props = {
        resModel: String,
        resId: Number,
        formViewId: { type: [Number, Boolean], optional: true },
        context: { type: Object, optional: true },
        onClose: Function,
        onOpen: Function,
    };

    setup() {
        this.orm = useService('orm');
        this.viewService = useService('view');
        this.panelRef = useRef('panel');
        this.state = useState({ loading: true, error: '', title: '', status: '', rows: [] });
        this.token = 0;
        useHotkey('escape', () => this.props.onClose());
        onMounted(() => this.panelRef.el?.focus({ preventScroll: true }));
        useEffect(
            () => {
                this.load();
            },
            () => [this.props.resModel, this.props.resId],
        );
    }

    async load() {
        const token = ++this.token;
        const { resModel, resId } = this.props;
        const context = this.props.context || user.context;
        this.state.loading = true;
        this.state.error = '';
        try {
            const views = await this.viewService.loadViews({
                resModel,
                views: [[this.props.formViewId || false, 'form']],
                context,
            });
            const arch = views.views.form.arch;
            const entries = previewFields(arch, views.fields);
            const status = previewStatusField(arch, views.fields);
            const spec = previewSpecification(entries, status);
            // fields that only occur in `invisible` expressions are read as well (never shown)
            const expressions = entries.flatMap((entry) => entry.invisible).join(' ');
            for (const name of expressions.match(IDENT) || []) {
                const info = views.fields[name];
                if (info && !(name in spec) && !['one2many', 'many2many', 'binary', 'json', 'properties'].includes(info.type)) {
                    spec[name] = info.type === 'many2one' ? { fields: { display_name: {} } } : {};
                }
            }
            for (const entry of entries) {
                const currency = entry.type === 'monetary' && (entry.field.currency_field || 'currency_id');
                if (currency && views.fields[currency] && !(currency in spec)) {
                    spec[currency] = { fields: { display_name: {} } };
                }
            }
            const [record] = await this.orm.webRead(resModel, [resId], { specification: spec, context });
            if (token !== this.token) {
                return;
            }
            if (!record) {
                throw new Error(_t('This record is not available.'));
            }
            const evalContext = {
                ...Object.fromEntries(
                    Object.entries(record).map(([name, value]) => [name, value?.id ?? value]),
                ),
                context,
                uid: user.userId,
            };
            const evaluate = (expr) => evaluateBooleanExpr(expr, evalContext);
            this.state.title = record.display_name || '';
            this.state.status = status ? formatPreviewValue(status, record[status.name], record) : '';
            this.state.rows = entries
                .filter((entry) => isVisible(entry, evaluate))
                .map((entry) => ({
                    name: entry.name,
                    label: entry.label,
                    value: formatPreviewValue(entry, record[entry.name], record),
                }))
                .filter((row) => row.value !== '');
        } catch (error) {
            if (token !== this.token) {
                return;
            }
            this.state.rows = [];
            this.state.title = '';
            // the server's message (access denied, missing record) as plain text
            this.state.error = error?.data?.message || error?.message || _t('The preview could not be loaded.');
        } finally {
            if (token === this.token) {
                this.state.loading = false;
            }
        }
    }

    get label() {
        return _t('Record preview');
    }
}

// ----------------------------------------------------------------------
// List view: "Preview" pill in the open-form-view column, panel next to the list
// ----------------------------------------------------------------------

patch(ListController.prototype, {
    setup() {
        super.setup(...arguments);
        this.glassFeatures = useGlassFeatures();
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
        return GlassRecordPreview;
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

    glassTogglePreview(record) {
        this.glassPreview.resId = this.glassPreview.resId === record.resId ? null : record.resId;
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
