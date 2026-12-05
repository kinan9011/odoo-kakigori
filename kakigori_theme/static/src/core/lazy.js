// W15 (BL-105): code the first paint does not need (theme drawer, dashboard, record / print preview panels, AI dialogs)
// lives in its own bundle and is fetched the first time it is used. Same mechanism as core's `web.assets_backend_lazy`
// (`/web/bundle/<name>`, `loadBundle`), but a bundle of our own so opening the drawer does not drag in core's graph / pivot.
// Component names are constants of the code (never data, URL or arch), the files are the same public static assets
// every user used to receive in the main bundle.
import { Component, onWillStart, xml } from '@odoo/owl';

import { loadBundle } from '@web/core/assets';
import { _t } from '@web/core/l10n/translation';
import { registry } from '@web/core/registry';
import { useService } from '@web/core/utils/hooks';

export const GLASS_LAZY_BUNDLE = 'kakigori_theme.assets_lazy';

/** Components of the lazy bundle register themselves here (same category as core's `LazyComponent`). */
export const lazyComponents = () => registry.category('lazy_components');

/** The lazy component `name`; fetches the bundle first unless it is already in (always the case in unit tests). */
export async function loadGlassLazy(name) {
    const category = lazyComponents();
    if (!category.contains(name)) {
        await loadBundle(GLASS_LAZY_BUNDLE);
    }
    return category.get(name);
}

/**
 * A component class that renders the lazy component `name` with its own props once the bundle is there. When the bundle
 * cannot be fetched the page stays empty and a notification says so (like the drawer and the previews), instead of
 * core's generic error dialog.
 */
export function glassLazy(name) {
    return class GlassLazy extends Component {
        static template = xml`<t t-if="Component" t-component="Component" t-props="props"/>`;
        static props = ['*'];

        setup() {
            const notification = useService('notification');
            onWillStart(async () => {
                try {
                    this.Component = await loadGlassLazy(name);
                } catch {
                    notification.add(_t('This page could not be loaded. Check the connection and reload.'), { type: 'warning' });
                }
            });
        }
    };
}
