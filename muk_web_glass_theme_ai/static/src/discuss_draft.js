import { useState } from '@odoo/owl';

import { _t } from '@web/core/l10n/translation';
import { useService } from '@web/core/utils/hooks';
import { registerComposerAction } from '@mail/core/common/composer_actions';

import { appendText, glassAiEnabled, glassAiReady, notifyAiError, notifyUnavailable } from './ai';

/**
 * Put `text` into the composer. A draft is only inserted (after what is already written): it is never
 * sent, the person reads it, edits it and sends it themselves.
 */
export function insertDraft(composer, textarea, text) {
    const next = appendText(composer.composerText, text);
    composer.composerText = next;
    if (textarea) {
        textarea.value = next;
        textarea.focus();
        textarea.setSelectionRange(next.length, next.length);
        textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
}

async function draftReply({ composer, owner }) {
    const thread = composer.targetThread;
    if (!thread || thread.model !== 'discuss.channel' || owner.glassAiState.busy) {
        return;
    }
    if (!glassAiReady()) {
        // switched on without a provider: the button is shown muted and says why (as the search chip and Summarize do)
        notifyUnavailable(owner.glassAiNotification, owner.glassAiAction, _t('AI reply draft'));
        return;
    }
    owner.glassAiState.busy = true;
    try {
        const answer = await owner.glassAiOrm.call('glass.ai', 'draft_reply', [thread.id]);
        if (typeof answer?.text !== 'string' || !answer.text) {
            throw new Error('unexpected answer');
        }
        insertDraft(composer, owner.ref?.el, answer.text);
        owner.glassAiNotification.add(_t('AI draft inserted. Read it and edit it before you send.'), {
            type: 'info',
        });
    } catch (error) {
        notifyAiError(owner.glassAiNotification, error, () => draftReply({ composer, owner }));
    } finally {
        owner.glassAiState.busy = false;
    }
}

registerComposerAction('glass-ai-draft', {
    // shown whenever the company switched it on (W17): without a provider it is muted and explains itself on click
    condition: ({ composer }) =>
        !composer.message && composer.targetThread?.model === 'discuss.channel' && glassAiEnabled('ai_discuss'),
    // the wand turns into a spinner while the model answers (the state is reactive: a plain owner flag never re-rendered)
    icon: ({ owner }) => (owner.glassAiState?.busy ? 'fa fa-spinner fa-spin' : 'fa fa-magic'),
    btnClass: () => (glassAiReady() ? '' : 'o_glass_ai_unavailable'),
    disabledCondition: ({ owner }) => Boolean(owner.glassAiState?.busy),
    name: _t('Draft a reply with AI'),
    setup: ({ owner }) => {
        owner.glassAiOrm = useService('orm');
        owner.glassAiNotification = useService('notification');
        owner.glassAiAction = useService('action');
        owner.glassAiState = useState({ busy: false });
    },
    onSelected: draftReply,
    sequenceQuick: 26,
});
