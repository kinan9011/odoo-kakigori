import { useState } from '@odoo/owl';

import { Domain } from '@web/core/domain';
import { _t } from '@web/core/l10n/translation';
import { patch } from '@web/core/utils/patch';
import { useService } from '@web/core/utils/hooks';
import { SearchBar } from '@web/search/search_bar/search_bar';

import { MAX_SEARCH_TEXT, aiErrorMessage, notifyUnavailable, useGlassAi } from './ai';

/**
 * Plain-language search: the text of the search box goes to the server, which asks the model for a domain
 * and validates it (allowed operators, fields the user may read, size limits) before returning it. The
 * client only applies the validated domain as an ordinary filter, so the list is still searched under the
 * user's own record rules.
 */
patch(SearchBar.prototype, {
    setup() {
        super.setup(...arguments);
        this.glassAiOn = useGlassAi();
        this.glassAiState = useState({ busy: false });
        this.glassAiOrm = useService('orm');
        this.glassAiNotification = useService('notification');
        this.glassAiAction = useService('action');
    },

    /** Shown while the company switch is on; without a provider it is muted and explains itself (BL-039). */
    get glassAiVisible() {
        return this.glassAiOn.enabled('ai_search');
    },

    get glassAiReady() {
        return this.glassAiOn.ready();
    },

    get glassAiTitle() {
        return this.glassAiReady ? _t('Describe a filter in plain words') : _t('AI is not set up yet. Ask an administrator.');
    },

    get glassAiDisabled() {
        const text = (this.state.query || '').trim();
        return this.glassAiState.busy || (this.glassAiReady && (!text || text.length > MAX_SEARCH_TEXT));
    },

    async glassAiSearch() {
        if (!this.glassAiReady) {
            notifyUnavailable(this.glassAiNotification, this.glassAiAction, _t('AI search'));
            return;
        }
        const text = (this.state.query || '').trim();
        const resModel = this.env.searchModel?.resModel;
        if (this.glassAiDisabled || typeof resModel !== 'string') {
            return;
        }
        this.glassAiState.busy = true;
        try {
            const answer = await this.glassAiOrm.call('glass.ai', 'search_domain', [resModel, text]);
            if (!Array.isArray(answer?.domain) || !answer.domain.length || typeof answer.description !== 'string') {
                throw new Error('unexpected answer');
            }
            this.env.searchModel.createNewFilters([
                { description: answer.description, domain: new Domain(answer.domain).toString() },
            ]);
            this.resetState();
        } catch (error) {
            this.glassAiNotification.add(aiErrorMessage(error), { type: 'warning', title: _t('AI search') });
        } finally {
            this.glassAiState.busy = false;
        }
    },
});
