import { useState } from '@odoo/owl';

import { ConfirmationDialog } from '@web/core/confirmation_dialog/confirmation_dialog';
import { _t } from '@web/core/l10n/translation';
import { user } from '@web/core/user';
import { patch } from '@web/core/utils/patch';
import { useService } from '@web/core/utils/hooks';
import { Chatter } from '@mail/chatter/web_portal/chatter';

import { loadGlassLazy } from '@muk_web_glass_theme/core/lazy';
import { appendText, notifyUnavailable, useGlassAi } from './ai';
import { noticeSeen, rememberNotice, SUMMARY_CHARS, SUMMARY_MESSAGES } from './privacy';

/**
 * "Summarize" of the chatter: the server summarises the messages the user can read; shown escaped, labelled AI. The
 * first use per person opens a notice (what leaves the instance, how much) and sends nothing until it is confirmed.
 */
patch(Chatter.prototype, {
    setup() {
        super.setup(...arguments);
        this.glassAiOn = useGlassAi();
        this.glassAiState = useState({ busy: false });
        this.glassAiOrm = useService('orm');
        this.glassAiDialog = useService('dialog');
        this.glassAiNotification = useService('notification');
        this.glassAiAction = useService('action');
    },

    /** Shown while the company switch is on, also without a provider (then as "unavailable", see `glassAiSummarizeReady`). */
    get glassAiSummarizeVisible() {
        const thread = this.state.thread;
        return (
            this.glassAiOn.enabled('ai_chatter') &&
            Boolean(thread?.model) &&
            Number.isInteger(thread?.id) &&
            thread.id > 0
        );
    },

    get glassAiSummarizeReady() {
        return this.glassAiOn.ready();
    },

    get glassAiSummarizeTitle() {
        return this.glassAiSummarizeReady
            ? _t('Summarize with AI: sends the recent messages of this record to the AI provider')
            : _t('AI is not set up yet. Ask an administrator.');
    },

    async glassAiSummarize() {
        if (this.glassAiState.busy || this.glassAiNoticeOpen || !this.glassAiSummarizeVisible) {
            return;
        }
        if (!this.glassAiSummarizeReady) {
            notifyUnavailable(this.glassAiNotification, this.glassAiAction, _t('AI summary'));
            return;
        }
        if (noticeSeen(user.userId)) {
            this.glassAiOpenResult();
            return;
        }
        this.glassAiNoticeOpen = true; // one notice at a time: a second click must not stack a second dialog
        this.glassAiDialog.add(
            ConfirmationDialog,
            {
                title: _t('Send the messages to the AI provider?'),
                body: _t(
                    'Summarize sends up to the last %(messages)s messages (%(chars)s characters) of this record that you can read to the AI provider your administrator set up. The theme stores nothing, and the call is logged without its content.',
                    { messages: SUMMARY_MESSAGES, chars: SUMMARY_CHARS.toLocaleString('en-US') }
                ),
                confirmLabel: _t('Summarize'),
                confirm: () => {
                    rememberNotice(user.userId);
                    this.glassAiOpenResult();
                },
                cancelLabel: _t('Cancel'),
                cancel: () => {},
            },
            { onClose: () => (this.glassAiNoticeOpen = false) }
        );
    },

    /** The thread is fixed at the click: switching record while the dialog is open cannot summarise another one. */
    async glassAiOpenResult() {
        const thread = this.state.thread;
        const { model, id } = thread;
        this.glassAiState.busy = true;
        let GlassAiResult;
        try {
            // the dialog is a lazy component (W15, BL-105): its code is fetched the first time a summary is opened
            GlassAiResult = await loadGlassLazy('muk_web_glass_theme_ai.Result');
        } catch {
            this.glassAiState.busy = false;
            this.glassAiNotification.add(_t('The summary could not be loaded. Check the connection and try again.'), { type: 'warning' });
            return;
        }
        this.glassAiDialog.add(
            GlassAiResult,
            {
                title: _t('Summary'),
                scope: _t('Summary of up to the last %s messages you can read.', SUMMARY_MESSAGES),
                run: async () => {
                    const answer = await this.glassAiOrm.call('glass.ai', 'summarise', [model, id]);
                    return answer?.text;
                },
                onInsertNote: (text) => this.glassAiInsertNote(thread, text),
            },
            { onClose: () => (this.glassAiState.busy = false) }
        );
    },

    /** Open the internal note composer with the text in it. Never posts: the person edits and sends it themselves. */
    glassAiInsertNote(thread, text) {
        if (this.state.thread !== thread) {
            // the chatter moved to another record while the dialog was open: the text belongs to the first one
            this.glassAiNotification.add(_t('The summary belongs to another record. Open that record to add it as a note.'), {
                type: 'warning',
            });
            return;
        }
        if ('notifyInternalFollowers' in this.state) {
            this.state.notifyInternalFollowers = false; // muk_web_chatter (when installed): a plain log note
        }
        this.toggleComposer('note', { force: true });
        const composer = thread.composer;
        composer.composerText = appendText(composer.composerText, text);
    },
});
