import { Component, useEffect, useState } from '@odoo/owl';

import { browser } from '@web/core/browser/browser';
import { Dropdown } from '@web/core/dropdown/dropdown';
import { DropdownItem } from '@web/core/dropdown/dropdown_item';
import { _t } from '@web/core/l10n/translation';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { useService } from '@web/core/utils/hooks';

import { useGlassFeatures } from './features';

/** `en_US` -> `EN` (the badge of the design). Plain text. */
export function langBadge(code) {
    return String(code || '').split('_')[0].slice(0, 3).toUpperCase();
}

/**
 * Language switcher: lists the active languages (`res.lang.get_installed`) and writes the user's own
 * `lang` (a self-writeable field the server validates against the active languages), then reloads so
 * every label and format follows. No endpoint of its own.
 */
export class GlassLangSwitch extends Component {
    static template = 'muk_web_glass_theme.LangSwitch';
    static components = { Dropdown, DropdownItem };
    static props = {};

    setup() {
        this.orm = useService('orm');
        this.on = useGlassFeatures();
        this.state = useState({ langs: [], loaded: false, busy: false });
        useEffect(
            () => {
                if (this.on('lang_switch') && !this.state.loaded) {
                    this.load();
                }
            },
            () => [this.on('lang_switch')],
        );
    }

    get currentCode() {
        return user.context.lang;
    }

    get visible() {
        return this.on('lang_switch') && this.state.langs.length > 1;
    }

    /** The visible badge ("EN") is part of the name (label in name), then what the control is. */
    get accessibleName() {
        return `${this.badge}, ${this.label}`;
    }

    get label() {
        return _t('Language');
    }

    get badge() {
        return langBadge(this.currentCode);
    }

    /** Background load: a failure shows no dialog and leaves `loaded` false, so the switcher stays hidden. */
    async load() {
        try {
            const langs = await this.orm.call('res.lang', 'get_installed', []);
            this.state.langs = langs.map(([code, name]) => ({ code, name }));
            this.state.loaded = true;
        } catch {
            // not user-initiated: the switcher simply does not appear
        }
    }

    async select(lang) {
        if (this.state.busy || lang.code === this.currentCode) {
            return;
        }
        this.state.busy = true;
        try {
            await this.orm.write('res.users', [user.userId], { lang: lang.code });
        } catch (error) {
            this.state.busy = false;
            throw error;
        }
        browser.location.reload();
    }
}

registry.category('systray').add('muk_web_glass_theme.lang', { Component: GlassLangSwitch }, { sequence: 7 });
