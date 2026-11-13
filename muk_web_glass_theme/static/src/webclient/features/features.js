import { reactive, useState } from '@odoo/owl';

import { user } from '@web/core/user';

/**
 * Feature gate of the W8 extras (record preview, print preview, line search, bookmarks, language
 * switcher). The switches are the company options of the Style tab; they reach the client in
 * `session_info` (`user.activeCompany.glass`). This is a UI gate only: every action behind a feature
 * is still checked by the server for the current user.
 */

export const FEATURES = Object.freeze([
    'rec_preview',
    'print_preview',
    'line_search',
    'bookmarks',
    'lang_switch',
]);

/** Bumped when the drawer adopts new options, so gated components render again without a reload. */
export const featureState = reactive({ rev: 0 });

export function glassFeature(name) {
    return FEATURES.includes(name) && Boolean(user.activeCompany?.glass?.[name]);
}

export function bumpFeatures() {
    featureState.rev++;
}

/** Component hook: returns `on(name)`; reading it subscribes the component to `bumpFeatures`. */
export function useGlassFeatures() {
    const state = useState(featureState);
    return (name) => {
        void state.rev;
        return glassFeature(name);
    };
}
