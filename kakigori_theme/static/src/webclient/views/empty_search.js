import { _t } from '@web/core/l10n/translation';
import { patch } from '@web/core/utils/patch';
import { ActionHelper } from '@web/views/action_helper';

/**
 * A search that matched nothing (BL-103). Core shows the action's "create the first record" help, which answers a different
 * question. When the person changed the search bar (filters other than the action's own default ones), the empty state
 * names it and offers to clear it; an action that merely opens with its default filter keeps the first-use help. The facet
 * texts are plain strings shown through `t-esc`; the button only calls `clearQuery` of the search model of the view.
 */
export function filterFacetNames(facets) {
    return (Array.isArray(facets) ? facets : [])
        .filter((facet) => facet && facet.type !== 'groupBy' && Array.isArray(facet.values))
        .map((facet) => facet.values.filter((value) => typeof value === 'string').join(` ${facet.separator || _t('or')} `))
        .filter(Boolean);
}

const GROUP_BY_TYPES = ['groupBy', 'dateGroupBy'];

/**
 * Whether the active filters differ from the ones the action opened with (its default favorite, else its default filters).
 * shortcut: compares search items, so a changed value of a default field facet or period of a default date filter counts as
 * unchanged; upgrade when a real case needs it.
 */
export function searchChanged(searchModel) {
    const items = searchModel?.searchItems;
    if (!items || !Array.isArray(searchModel.query)) {
        return false;
    }
    const isFilter = (id) => items[id] && !GROUP_BY_TYPES.includes(items[id].type);
    const defaults = Object.keys(items).filter((id) => items[id].isDefault && isFilter(id));
    const favorite = defaults.filter((id) => items[id].type === 'favorite');
    const expected = new Set((favorite.length ? favorite : defaults.filter((id) => items[id].type !== 'favorite')).map(Number));
    const active = new Set(searchModel.query.map((entry) => entry.searchItemId).filter(isFilter));
    return active.size !== expected.size || [...active].some((id) => !expected.has(id));
}

patch(ActionHelper.prototype, {
    get glassFilters() {
        return filterFacetNames(this.env.searchModel?.facets);
    },

    get glassNoMatch() {
        return this.glassFilters.length > 0 && !this.props.showRibbon && searchChanged(this.env.searchModel);
    },

    get glassNoMatchText() {
        return _t('Nothing matches %s.', this.glassFilters.join(', '));
    },

    glassClearFilters() {
        this.env.searchModel?.clearQuery();
    },
});
