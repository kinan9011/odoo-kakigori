import { registry } from '@web/core/registry';

import { glassLazy } from '@muk_web_glass_theme/core/lazy';

// W15 (BL-105): the dashboard (component, chart, template, styles) is fetched when the menu entry is first opened;
// the client action only has to exist at first paint.
registry.category('actions').add('glass_dashboard', glassLazy('muk_web_glass_theme.Dashboard'));
