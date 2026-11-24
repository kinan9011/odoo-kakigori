import { reactive, useState, useSubEnv } from '@odoo/owl';

import { useDebounced } from '@web/core/utils/timing';
import { patch } from '@web/core/utils/patch';
import { ListRenderer } from '@web/views/list/list_renderer';
import { X2ManyField } from '@web/views/fields/x2many/x2many_field';

import { useGlassFeatures } from './features';
import { lineMatches } from './preview_utils';

export const LINE_SEARCH_DELAY = 150;

/**
 * Line search: a text box above the lines of a one2many that hides the rows whose visible cells do
 * not contain every word. It only toggles a CSS class on rows already in memory (the current page of
 * the field); it never reads from the server and never changes a record.
 */
patch(X2ManyField.prototype, {
    setup() {
        super.setup(...arguments);
        this.glassFeatures = useGlassFeatures();
        const search = reactive({ query: '' });
        this.glassLines = useState(search);
        useSubEnv({ glassLines: search });
        this.glassApplyQuery = useDebounced((query) => {
            search.query = query;
        }, LINE_SEARCH_DELAY);
    },

    get glassLineSearchShown() {
        return Boolean(
            this.glassFeatures('line_search') &&
                this.props.viewMode === 'list' &&
                !this.isMany2Many &&
                (this.list?.count || this.glassLines.query),
        );
    },

    onGlassLineInput(ev) {
        this.glassApplyQuery(ev.target.value);
    },

    onGlassLineKeydown(ev) {
        // Escape clears the box instead of reaching the form (discard / close)
        if (ev.key === 'Escape' && ev.target.value) {
            ev.stopPropagation();
            ev.target.value = '';
            this.glassApplyQuery.cancel();
            this.glassLines.query = '';
        }
    },
});

patch(ListRenderer.prototype, {
    setup() {
        super.setup(...arguments);
        this.glassLines = this.env.glassLines ? useState(this.env.glassLines) : null;
        this.glassFeatures = useGlassFeatures();
    },

    getRowClass(record) {
        const classes = super.getRowClass(...arguments);
        return this.glassLineHidden(record) ? `${classes} d-none` : classes;
    },

    /** Rows being edited and new rows stay visible, so a line is never lost from sight while typing. */
    glassLineHidden(record) {
        const query = this.glassLines?.query;
        // a switched-off feature never leaves rows hidden (the box is gone, so nothing could clear the query)
        if (!query || !this.isX2Many || !this.glassFeatures('line_search') || record.isInEdition || !record.resId) {
            return false;
        }
        const texts = this.getColumns(record)
            .filter((column) => column.type === 'field')
            .map((column) => this.getFormattedValue(column, record));
        return !lineMatches(texts, query);
    },
});
