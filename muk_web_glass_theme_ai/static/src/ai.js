import { useState } from '@odoo/owl';

import { _t } from '@web/core/l10n/translation';
import { RPCError } from '@web/core/network/rpc';
import { user } from '@web/core/user';

import { featureState } from '@muk_web_glass_theme/webclient/features/features';

export const AI_FLAGS = Object.freeze(['ai_top', 'ai_search', 'ai_chatter', 'ai_discuss']);
export const API_KEY = /^[\x21-\x7e]{1,512}$/;
export const MAX_SEARCH_TEXT = 500;

/**
 * Whether an AI touch point is on: the company switch (`session_info`, booleans only) and a configured
 * provider (`ai_ready`). This is a UI gate only: the server checks the switch, the user and the rights
 * again for every call, and the API key never reaches the client.
 */
export function glassAiOn(flag) {
    const glass = user.activeCompany?.glass;
    return AI_FLAGS.includes(flag) && glass?.ai_ready === true && glass[flag] === true;
}

/** Component hook: `on(flag)` re-renders the component when the drawer saved new options. */
export function useGlassAi() {
    const state = useState(featureState); // the core drawer bumps it when new options were saved
    return (flag) => {
        void state.rev;
        return glassAiOn(flag);
    };
}

/** Text shown for a failed call: the server's own (generic) message, else a fixed text. Never an object. */
export function aiErrorMessage(error) {
    const text = error instanceof RPCError ? error.data?.message : '';
    return typeof text === 'string' && text ? text : _t('The assistant request failed. Try again later.');
}
