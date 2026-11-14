import { useState } from '@odoo/owl';

import { _t } from '@web/core/l10n/translation';
import { patch } from '@web/core/utils/patch';
import { useService } from '@web/core/utils/hooks';
import { Chatter } from '@mail/chatter/web_portal/chatter';

import { aiErrorMessage, useGlassAi } from './ai';
import { GlassAiResult } from './result_dialog';

/** "Summarise" of the chatter: the server summarises the messages the user can read; shown escaped, labelled AI. */
patch(Chatter.prototype, {
    setup() {
        super.setup(...arguments);
        this.glassAiOn = useGlassAi();
        this.glassAiState = useState({ busy: false });
        this.glassAiOrm = useService('orm');
        this.glassAiDialog = useService('dialog');
        this.glassAiNotification = useService('notification');
    },

    get glassAiSummariseVisible() {
        const thread = this.state.thread;
        return this.glassAiOn('ai_chatter') && Boolean(thread?.model) && Number.isInteger(thread?.id) && thread.id > 0;
    },

    async glassAiSummarise() {
        const thread = this.state.thread;
        if (this.glassAiState.busy || !this.glassAiSummariseVisible) {
            return;
        }
        this.glassAiState.busy = true;
        try {
            const answer = await this.glassAiOrm.call('glass.ai', 'summarise', [thread.model, thread.id]);
            if (typeof answer?.text !== 'string' || !answer.text) {
                throw new Error('unexpected answer');
            }
            this.glassAiDialog.add(GlassAiResult, { title: _t('Summary'), text: answer.text });
        } catch (error) {
            this.glassAiNotification.add(aiErrorMessage(error), { type: 'warning', title: _t('AI summary') });
        } finally {
            this.glassAiState.busy = false;
        }
    },
});
