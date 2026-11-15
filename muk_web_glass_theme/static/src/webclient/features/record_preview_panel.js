import { Component, onMounted, useEffect, useRef, useState } from '@odoo/owl';

import { _t } from '@web/core/l10n/translation';
import { deserializeDate, deserializeDateTime } from '@web/core/l10n/dates';
import { useHotkey } from '@web/core/hotkeys/hotkey_hook';
import { evaluateBooleanExpr } from '@web/core/py_js/py';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { useService } from '@web/core/utils/hooks';
import { formatMany2one, formatSelection } from '@web/views/fields/formatters';

import { isVisible, previewFields, previewSpecification, previewStatusField } from './preview_utils';

// W15 (BL-105): the side panel is a lazy component (the pill and the list patches stay in record_preview.js).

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

registry.category('lazy_components').add('muk_web_glass_theme.RecordPreview', GlassRecordPreview);
