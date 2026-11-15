import { _t } from '@web/core/l10n/translation';
import { useService } from '@web/core/utils/hooks';
import { registerComposerAction } from '@mail/core/common/composer_actions';

import { appendText, glassAiOn, notifyAiError } from './ai';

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
    if (!thread || thread.model !== 'discuss.channel' || owner.glassAiBusy) {
        return;
    }
    owner.glassAiBusy = true;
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
        owner.glassAiBusy = false;
    }
}

registerComposerAction('glass-ai-draft', {
    condition: ({ composer }) =>
        !composer.message && composer.targetThread?.model === 'discuss.channel' && glassAiOn('ai_discuss'),
    icon: 'fa fa-magic',
    name: _t('Draft a reply with AI'),
    setup: ({ owner }) => {
        owner.glassAiOrm = useService('orm');
        owner.glassAiNotification = useService('notification');
    },
    onSelected: draftReply,
    sequenceQuick: 26,
});
