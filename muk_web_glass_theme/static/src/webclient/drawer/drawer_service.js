import { Component } from '@odoo/owl';

import { _t } from '@web/core/l10n/translation';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { useService } from '@web/core/utils/hooks';
import { standardWidgetProps } from '@web/views/widgets/standard_widget_props';

import { glassLazy, loadGlassLazy } from '@muk_web_glass_theme/core/lazy';

// The drawer itself (theme_drawer.js, options.js, its template and styles) is a lazy component (W15, BL-105):
// the first paint only needs the entry points below.
const LazyThemeDrawer = glassLazy('muk_web_glass_theme.ThemeDrawer');

// ----------------------------------------------------------------------
// Service: one drawer at most, administrators only
// ----------------------------------------------------------------------

export const glassThemeDrawerService = {
    dependencies: ['overlay', 'notification'],
    start(env, { overlay, notification }) {
        let remove = null;
        let loading = false;
        let abort = false; // close() while the bundle is still coming: the drawer must not appear afterwards

        function close() {
            abort = loading;
            const current = remove;
            remove = null;
            current?.();
        }

        return {
            get isOpen() {
                return remove !== null;
            },
            /** No-op for anyone but a system administrator (the server refuses the save as well). */
            open(options = {}) {
                if (!user.isSystem || remove || loading) {
                    return false;
                }
                // W17 (FF-5): the opener is read at the click, before the (possibly slow) fetch lets the focus wander; a failed
                // fetch says so instead of leaving a dead button and a stack trace
                const opener = document.activeElement;
                const section = typeof options.section === 'string' ? options.section : undefined;
                loading = true;
                abort = false;
                loadGlassLazy('muk_web_glass_theme.ThemeDrawer').then(
                    () => {
                        loading = false;
                        if (abort) {
                            abort = false;
                            return;
                        }
                        // `section` only selects a panel: the drawer resolves it against the frozen list of section ids (resolveSection)
                        remove = overlay.add(LazyThemeDrawer, { close, section, opener }, { onRemove: () => (remove = null) });
                    },
                    () => {
                        loading = false;
                        notification.add(_t('The theme settings could not be loaded. Check the connection and try again.'), { type: 'warning' });
                    }
                );
                return true;
            },
            close,
        };
    },
};
registry.category('services').add('glass_theme_drawer', glassThemeDrawerService);

// ----------------------------------------------------------------------
// Entry points
// ----------------------------------------------------------------------

export class GlassThemeButton extends Component {
    static template = 'muk_web_glass_theme.ThemeButton';
    static props = {};

    setup() {
        this.drawer = useService('glass_theme_drawer');
    }

    get label() {
        return _t('Theme settings');
    }

    onClick() {
        this.drawer.open();
    }
}

// the systray entry is the Appearance menu (patches.js), which lists this button for administrators

registry.category('user_menuitems').add(
    'glass_theme_settings',
    (env) => ({
        type: 'item',
        id: 'glass_theme_settings',
        description: _t('Theme settings'),
        hide: !user.isSystem,
        callback: () => env.services.glass_theme_drawer.open(),
        sequence: 55,
    }),
    { sequence: 55 },
);

/**
 * One row of the "Frost theme" block of the Settings app (admins only; the block itself carries `groups`). The button
 * opens the drawer on the section named by the `section` attribute of the arch; `resolveSection` checks it against the
 * frozen list of section ids, so nothing else can be reached through the arch.
 */
export class GlassThemeSettings extends Component {
    static template = 'muk_web_glass_theme.ThemeSettings';
    static props = { ...standardWidgetProps, section: { type: String, optional: true }, label: { type: String, optional: true } };

    setup() {
        this.drawer = useService('glass_theme_drawer');
    }

    get label() {
        return this.props.label || _t('Open theme settings');
    }

    onOpen() {
        this.drawer.open({ section: this.props.section });
    }
}

registry.category('view_widgets').add('glass_theme_settings', {
    component: GlassThemeSettings,
    extractProps: ({ attrs }) => ({ section: attrs.section, label: attrs.label }),
});
