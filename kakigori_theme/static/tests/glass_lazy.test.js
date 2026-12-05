import { Component, xml } from '@odoo/owl';
import { expect, test } from '@odoo/hoot';
import { animationFrame } from '@odoo/hoot-mock';

import { assets } from '@web/core/assets';
import { registry } from '@web/core/registry';
import { mockService, mountWithCleanup, patchWithCleanup } from '@web/../tests/web_test_helpers';

import { defineMailModels } from '@mail/../tests/mail_test_helpers';

import { GLASS_LAZY_BUNDLE, glassLazy, loadGlassLazy } from '@kakigori_theme/core/lazy';
import { GlassDashboard } from '@kakigori_theme/webclient/dashboard/dashboard';
import { ThemeDrawer } from '@kakigori_theme/webclient/drawer/theme_drawer';

defineMailModels();

// W15 (BL-105): the drawer, dashboard, previews and AI dialogs are fetched on first use.

test.tags('kakigori_theme');
test('a component that is already registered is used without fetching the bundle', async () => {
    const calls = [];
    patchWithCleanup(assets, { loadBundle: (name) => calls.push(name) });
    expect(await loadGlassLazy('kakigori_theme.ThemeDrawer')).toBe(ThemeDrawer);
    expect(calls).toEqual([]);
});

test.tags('kakigori_theme');
test('an unknown name fetches the glass bundle once, then resolves from the registry', async () => {
    class Late extends Component {
        static template = xml`<p class="o_glass_late">late <t t-esc="props.who"/></p>`;
        static props = ['*'];
    }
    const calls = [];
    patchWithCleanup(assets, {
        loadBundle: async (name) => {
            calls.push(name);
            registry.category('lazy_components').add('kakigori_theme.Late', Late);
        },
    });
    const Lazy = glassLazy('kakigori_theme.Late');
    await mountWithCleanup(Lazy, { props: { who: 'bundle' } });
    await animationFrame();
    expect('.o_glass_late').toHaveText('late bundle');
    expect(await loadGlassLazy('kakigori_theme.Late')).toBe(Late);
    expect(calls).toEqual([GLASS_LAZY_BUNDLE]);
    expect(GLASS_LAZY_BUNDLE).toBe('kakigori_theme.assets_lazy');
});

test.tags('kakigori_theme');
test('a bundle that cannot be fetched leaves the page empty and says so, without an error dialog', async () => {
    const notices = [];
    mockService('notification', { add: (message, options) => notices.push([message, options.type]) });
    patchWithCleanup(assets, {
        loadBundle: async () => {
            throw new Error('network down');
        },
    });
    const Lazy = glassLazy('kakigori_theme.Missing');
    await mountWithCleanup(Lazy, { props: {} });
    await animationFrame();
    expect(notices).toEqual([['This page could not be loaded. Check the connection and reload.', 'warning']]);
    expect('.o_dialog').toHaveCount(0);
});

test.tags('kakigori_theme');
test('the lazy parts register themselves; the first paint only knows the lazy entry points', () => {
    const lazy = registry.category('lazy_components');
    expect(lazy.get('kakigori_theme.Dashboard')).toBe(GlassDashboard);
    expect(lazy.get('kakigori_theme.ThemeDrawer')).toBe(ThemeDrawer);
    for (const name of ['kakigori_theme.RecordPreview', 'kakigori_theme.PrintPreview']) {
        expect(lazy.contains(name)).toBe(true);
    }
    // the client action is a loader, not the dashboard itself
    const action = registry.category('actions').get('glass_dashboard');
    expect(action).not.toBe(GlassDashboard);
    expect(action.prototype instanceof Component).toBe(true);
});
