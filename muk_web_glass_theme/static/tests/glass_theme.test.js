import { describe, expect, test } from '@odoo/hoot';

import { registry } from '@web/core/registry';

import '@muk_web_glass_theme/webclient/branding/branding';
import '@muk_web_glass_theme/webclient/dashboard/dashboard';
import '@muk_web_glass_theme/webclient/features/bookmarks';
import '@muk_web_glass_theme/webclient/features/lang_switch';
import '@muk_web_glass_theme/webclient/shell/patches';

describe.current.tags('desktop');

test.tags('muk_web_glass_theme');
test('the glass service, systray entries, user menu items and dashboard action are registered', () => {
    expect(registry.category('services').contains('glass_branding')).toBe(true);
    for (const key of ['search', 'appearance', 'bookmarks', 'lang']) {
        expect(registry.category('systray').contains(`muk_web_glass_theme.${key}`)).toBe(true);
    }
    expect(registry.category('user_menuitems').contains('glass_user_card')).toBe(true);
    expect(registry.category('actions').contains('glass_dashboard')).toBe(true);
});
