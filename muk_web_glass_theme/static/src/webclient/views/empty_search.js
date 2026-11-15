import { _t } from '@web/core/l10n/translation';
import { patch } from '@web/core/utils/patch';
import { ActionHelper } from '@web/views/action_helper';

/**
 * A search that matched nothing (BL-103). Core shows the action's "create the first record" help, which answers a different
 * question. When the search bar holds a filter, the empty state names it and offers to clear it. The facet texts are plain
 * strings shown through `t-esc`; the button only calls `clearQuery` of the search model of the view.
 */
export function filterFacetNames(facets) {
    return (Array.isArray(facets) ? facets : [])
        .filter((facet) => facet && facet.type !== 'groupBy' && Array.isArray(facet.values))
        .map((facet) => facet.values.filter((value) => typeof value === 'string').join(' or '))
        .filter(Boolean);
}

patch(ActionHelper.prototype, {
    get glassFilters() {
        return filterFacetNames(this.env.searchModel?.facets);
    },

    get glassNoMatch() {
        return this.glassFilters.length > 0 && !this.props.showRibbon;
    },

    get glassNoMatchText() {
        return _t('Nothing matches %s.', this.glassFilters.join(', '));
    },

    glassClearFilters() {
        this.env.searchModel?.clearQuery();
    },
});
