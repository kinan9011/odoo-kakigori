import { Component } from '@odoo/owl';

import { _t } from '@web/core/l10n/translation';
import { registry } from '@web/core/registry';
import { useService } from '@web/core/utils/hooks';

import { useGlassAi } from './ai';

/** AI button of the top bar: opens the MuK AI chat (the assistant, provider and key live in MuK AI). */
export class GlassAiButton extends Component {
    static template = 'muk_web_glass_theme_ai.Button';
    static props = {};

    setup() {
        this.action = useService('action');
        this.on = useGlassAi();
    }

    get visible() {
        return this.on('ai_top');
    }

    get label() {
        return _t('AI assistant');
    }

    open() {
        this.action.doAction('muk_ai.action_ai_chat');
    }
}

registry.category('systray').add('muk_web_glass_theme_ai.button', { Component: GlassAiButton }, { sequence: 5 });
