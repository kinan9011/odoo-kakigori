import { useState } from '@odoo/owl';

import { _t } from '@web/core/l10n/translation';
import { RPCError } from '@web/core/network/rpc';
import { user } from '@web/core/user';

import { featureState } from '@muk_web_glass_theme/webclient/features/features';

export const AI_FLAGS = Object.freeze(['ai_top', 'ai_search', 'ai_chatter', 'ai_discuss']);
export const API_KEY = /^[\x21-\x7e]{1,512}$/;
export const MAX_SEARCH_TEXT = 500;

/**
 * Whether the company switched an AI touch point on (`session_info`, booleans only). A UI gate only: the server
 * checks the switch, the user and the rights again for every call.
 */
export function glassAiEnabled(flag) {
    return AI_FLAGS.includes(flag) && user.activeCompany?.glass?.[flag] === true;
}

/** Whether a provider with its credentials is configured (`ai_ready`, a boolean; the API key never reaches the client). */
export function glassAiReady() {
    return user.activeCompany?.glass?.ai_ready === true;
}

/** A touch point that works: switched on and a provider is ready. */
export function glassAiOn(flag) {
    return glassAiEnabled(flag) && glassAiReady();
}

/**
 * Component hook: `on(flag)` is `glassAiOn`; `on.enabled(flag)` and `on.ready()` are the two halves (BL-039: a switched-on
 * feature without a provider is shown as unavailable instead of being hidden). Re-renders the component when the drawer
 * saved new options.
 */
export function useGlassAi() {
    const state = useState(featureState); // the core drawer bumps it when new options were saved
    const on = (flag) => {
        void state.rev;
        return glassAiOn(flag);
    };
    on.enabled = (flag) => {
        void state.rev;
        return glassAiEnabled(flag);
    };
    on.ready = () => {
        void state.rev;
        return glassAiReady();
    };
    return on;
}

/** What a person sees when a switched-on feature has no provider (admins are told where to fix it). */
export function unavailableMessage() {
    return user.isSystem
        ? _t('AI is switched on, but no provider is set up yet. Choose a provider and add its key in the Frost theme settings (AI tab) or in MuK AI.')
        : _t('AI is not set up yet. Ask an administrator.');
}

/** Tell the person why the feature does nothing; administrators get a button to the provider setup. */
export function notifyUnavailable(notification, action, title) {
    const options = { type: 'warning', title };
    if (user.isSystem) {
        options.buttons = [
            {
                name: _t('Open MuK AI'),
                primary: true,
                onClick: () => action.doAction('muk_ai.action_muk_ai_provider'),
            },
        ];
    }
    notification.add(unavailableMessage(), options);
}

/** Add `text` after what is already written (a blank line between); nothing is ever sent. */
export function appendText(current, text) {
    const written = typeof current === 'string' ? current : '';
    return written.trim() ? `${written.replace(/\s+$/, '')}\n\n${text}` : text;
}

/** Text shown for a failed call: the server's own (generic) message, else a fixed text. Never an object. */
export function aiErrorMessage(error) {
    const text = error instanceof RPCError ? error.data?.message : '';
    return typeof text === 'string' && text ? text : _t('The assistant request failed. Try again later.');
}
