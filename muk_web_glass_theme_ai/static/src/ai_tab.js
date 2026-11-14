import { Component, onWillStart, useState } from '@odoo/owl';

import { _t } from '@web/core/l10n/translation';
import { registry } from '@web/core/registry';
import { useService } from '@web/core/utils/hooks';

import { AI_FLAGS, API_KEY } from './ai';

/** The four switches of the tab (design: aiTop, aiSearch, aiChatter, aiDiscuss). */
export function aiRows() {
    return [
        ['ai_top', _t('AI button in the top bar'), _t('Opens the AI assistant from anywhere. Hidden while MuK AI shows its own button.')],
        ['ai_search', _t('AI in the search bar'), _t('Describe a filter in plain words; AI builds the domain.')],
        ['ai_chatter', _t('Summarise in the chatter'), _t('Summarise sends the record messages to the AI provider. Off by default.')],
        ['ai_discuss', _t('Draft replies in Discuss'), _t('Suggests a reply you can edit before sending.')],
    ];
}

/** A key the field may hold: printable ASCII, no spaces, 512 characters at most (the server checks it again). */
export function keyInvalid(value) {
    return typeof value === 'string' && value !== '' && !API_KEY.test(value);
}

/**
 * AI tab of the theme drawer (registered in `glass_drawer_tabs`, system administrators only because the
 * drawer is). The provider list comes from MuK AI; the key is write-only: the field starts empty, the
 * server never sends a key (only "a key is stored") and the field is only sent when something was typed. The
 * pending value (`values.ai_api_key`) lives in the drawer: a string = new key, `false` = remove the stored key.
 */
export class GlassAiTab extends Component {
    static template = 'muk_web_glass_theme_ai.Tab';
    static props = { values: Object, company: { type: Object, optional: true } };

    setup() {
        this.orm = useService('orm');
        this.rows = aiRows();
        this.state = useState({ providers: [], selected: false, loaded: false, failed: false });
        onWillStart(async () => {
            try {
                const settings = await this.orm.call('res.company', 'glass_ai_settings', []);
                this.state.providers = Array.isArray(settings?.providers) ? settings.providers : [];
                this.state.selected = this.props.values.ai_provider_id ?? settings?.provider_id ?? false;
            } catch {
                this.state.failed = true;
            }
            this.state.loaded = true;
        });
    }

    /** Switched on but nothing works yet: no provider is ready (BL-039). `ai_ready` is the saved state of the company. */
    get inactive() {
        const glass = this.props.company?.glass;
        return glass?.ai_ready !== true && AI_FLAGS.some((flag) => this.props.values[flag] === true);
    }

    get selectedProvider() {
        return this.state.providers.find((provider) => provider.id === this.state.selected);
    }

    get invalid() {
        return keyInvalid(this.props.values.ai_api_key);
    }

    get keyValue() {
        const key = this.props.values.ai_api_key;
        return typeof key === 'string' ? key : '';
    }

    get removing() {
        return this.props.values.ai_api_key === false;
    }

    get status() {
        if (this.removing) {
            return _t('The stored key will be removed when you save.');
        }
        if (this.props.values.ai_api_key) {
            return _t('A new key will be stored when you save.');
        }
        if (!this.selectedProvider) {
            return _t('Choose a provider.');
        }
        if (this.selectedProvider.has_key) {
            return _t('A key is stored.');
        }
        return this.selectedProvider.ready ? _t('No key needed.') : _t('No key stored yet.');
    }

    isOn(flag) {
        return this.props.values[flag] === true;
    }

    onToggle(flag, ev) {
        if (AI_FLAGS.includes(flag)) {
            this.props.values[flag] = ev.target.checked;
        }
    }

    pick(id) {
        this.state.selected = id;
        this.props.values.ai_provider_id = id;
    }

    removeKey() {
        this.props.values.ai_api_key = false;
    }

    keepKey() {
        this.props.values.ai_api_key = null;
    }

    onKey(ev) {
        const value = ev.target.value.trim();
        this.props.values.ai_api_key = value === '' ? null : value;
    }
}

registry.category('glass_drawer_tabs').add(
    'ai',
    {
        label: _t('AI'),
        span: 4,
        component: GlassAiTab,
        keys: [...AI_FLAGS, 'ai_provider_id', 'ai_api_key'],
        valid: (values) => !keyInvalid(values.ai_api_key),
    },
    { sequence: 50 }
);
