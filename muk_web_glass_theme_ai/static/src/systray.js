import { Component } from '@odoo/owl';

import { _t } from '@web/core/l10n/translation';
import { registry } from '@web/core/registry';
import { useService } from '@web/core/utils/hooks';

import { useGlassAi } from './ai';

/** The systray entry of MuK AI itself (muk_ai): when it is there, ours would be a second, unlabeled AI icon (BL-040). */
export const MUK_AI_SYSTRAY = 'muk_ai.Systray';

/**
 * AI button of the top bar: opens the MuK AI chat (the assistant, provider and key live in MuK AI). It hides itself
 * while MuK AI shows its own button; `glass_ai_top` stays the manual switch (off = never shown).
 */
export class GlassAiButton extends Component {
    static template = 'muk_web_glass_theme_ai.Button';
    static props = {};

    setup() {
        this.action = useService('action');
        this.on = useGlassAi();
    }

    get visible() {
        return this.on('ai_top') && !registry.category('systray').contains(MUK_AI_SYSTRAY);
    }

    get label() {
        return _t('AI assistant');
    }

    open() {
        this.action.doAction('muk_ai.action_ai_chat');
    }
}

registry.category('systray').add('muk_web_glass_theme_ai.button', { Component: GlassAiButton }, { sequence: 5 });
