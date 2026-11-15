import { Component, xml } from '@odoo/owl';
import { expect, test } from '@odoo/hoot';
import { animationFrame } from '@odoo/hoot-mock';

import { assets } from '@web/core/assets';
import { registry } from '@web/core/registry';
import { mountWithCleanup, patchWithCleanup } from '@web/../tests/web_test_helpers';

import { defineMailModels } from '@mail/../tests/mail_test_helpers';

import { GLASS_LAZY_BUNDLE, glassLazy, loadGlassLazy } from '@muk_web_glass_theme/core/lazy';
import { GlassDashboard } from '@muk_web_glass_theme/webclient/dashboard/dashboard';
import { ThemeDrawer } from '@muk_web_glass_theme/webclient/drawer/theme_drawer';

defineMailModels();

// W15 (BL-105): the drawer, dashboard, previews and AI dialogs are fetched on first use.

test.tags('muk_web_glass_theme');
test('a component that is already registered is used without fetching the bundle', async () => {
    const calls = [];
    patchWithCleanup(assets, { loadBundle: (name) => calls.push(name) });
    expect(await loadGlassLazy('muk_web_glass_theme.ThemeDrawer')).toBe(ThemeDrawer);
    expect(calls).toEqual([]);
});

test.tags('muk_web_glass_theme');
test('an unknown name fetches the glass bundle once, then resolves from the registry', async () => {
    class Late extends Component {
        static template = xml`<p class="o_glass_late">late <t t-esc="props.who"/></p>`;
        static props = ['*'];
    }
    const calls = [];
    patchWithCleanup(assets, {
        loadBundle: async (name) => {
            calls.push(name);
            registry.category('lazy_components').add('muk_web_glass_theme.Late', Late);
        },
    });
    const Lazy = glassLazy('muk_web_glass_theme.Late');
    await mountWithCleanup(Lazy, { props: { who: 'bundle' } });
    await animationFrame();
    expect('.o_glass_late').toHaveText('late bundle');
    expect(await loadGlassLazy('muk_web_glass_theme.Late')).toBe(Late);
    expect(calls).toEqual([GLASS_LAZY_BUNDLE]);
    expect(GLASS_LAZY_BUNDLE).toBe('muk_web_glass_theme.assets_lazy');
});

test.tags('muk_web_glass_theme');
test('the lazy parts register themselves; the first paint only knows the lazy entry points', () => {
    const lazy = registry.category('lazy_components');
    expect(lazy.get('muk_web_glass_theme.Dashboard')).toBe(GlassDashboard);
    expect(lazy.get('muk_web_glass_theme.ThemeDrawer')).toBe(ThemeDrawer);
    for (const name of ['muk_web_glass_theme.RecordPreview', 'muk_web_glass_theme.PrintPreview']) {
        expect(lazy.contains(name)).toBe(true);
    }
    // the client action is a loader, not the dashboard itself
    const action = registry.category('actions').get('glass_dashboard');
    expect(action).not.toBe(GlassDashboard);
    expect(action.prototype instanceof Component).toBe(true);
});
