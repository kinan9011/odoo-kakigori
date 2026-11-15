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

/** Causes the server names (`GlassAiError`): anything else counts as a plain failure. */
export const AI_KINDS = Object.freeze(['off', 'unavailable', 'rate', 'budget', 'failed']);

export function aiKindTitle(kind) {
    return {
        off: _t('This AI feature is turned off'),
        unavailable: _t('AI is not set up'),
        rate: _t('Too many requests'),
        budget: _t('AI budget used up'),
        failed: _t('The assistant could not answer'),
    }[kind];
}

export const AI_KIND_ICONS = Object.freeze({
    off: 'fa-ban',
    unavailable: 'fa-plug',
    rate: 'fa-clock-o',
    budget: 'fa-credit-card',
    failed: 'fa-exclamation-triangle',
});

/**
 * The state of a failed call (BL-090): its cause class, a title, the (fixed) text and, for the rate limit, the seconds to
 * wait. Only the whitelisted `glass_ai_kind` and a number clamped to 0..60 are read from the answer; the text is the
 * server's own generic sentence (see `aiErrorMessage`), shown as text.
 */
export function aiErrorState(error) {
    const context = error instanceof RPCError && error.data?.context ? error.data.context : {};
    const kind = AI_KINDS.includes(context.glass_ai_kind) ? context.glass_ai_kind : 'failed';
    const seconds = Number(context.glass_ai_retry_after);
    const retryAfter = kind === 'rate' && Number.isFinite(seconds) ? Math.min(Math.max(Math.floor(seconds), 0), 60) : 0;
    const text =
        kind === 'rate' && retryAfter
            ? _t('Too many assistant requests. Try again in %s seconds.', retryAfter)
            : aiErrorMessage(error);
    return { kind, title: aiKindTitle(kind), icon: AI_KIND_ICONS[kind], text, retryAfter, canRetry: kind === 'rate' || kind === 'failed' };
}

/** Warning toast of a failed call: the cause as its title and, when waiting or asking again can help, a Retry button. */
export function notifyAiError(notification, error, retry) {
    const state = aiErrorState(error);
    // the body of a rate limit already starts with "Too many assistant requests": its title says something else, not the same words
    const options = { type: 'warning', title: state.kind === 'rate' ? _t('Please wait') : state.title };
    if (state.canRetry && retry) {
        options.buttons = [{ name: _t('Retry'), primary: true, onClick: retry }];
    }
    notification.add(state.text, options);
}

/**
 * Server errors whose message is written for people: our own typed errors, Odoo's UserError / ValidationError and the domain
 * validator's. Anything else (a database or Python error that reached the RPC layer) is never shown, whatever it says (W17).
 */
const PERSON_FACING = /^odoo\.exceptions\.(UserError|ValidationError)$|\.(GlassAiError|DomainError)$/;

/** Text shown for a failed call: the server's own message when it is written for people, else a fixed text. Never an object. */
export function aiErrorMessage(error) {
    const data = error instanceof RPCError ? error.data : null;
    const typed = AI_KINDS.includes(data?.context?.glass_ai_kind);
    const named = typeof data?.name === 'string' && PERSON_FACING.test(data.name);
    const text = typed || named ? data.message : '';
    return typeof text === 'string' && text ? text : _t('The assistant request failed. Try again later.');
}
