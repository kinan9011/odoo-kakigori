import { _t } from '@web/core/l10n/translation';
import { registry } from '@web/core/registry';

import { glassLazy } from '@muk_web_glass_theme/core/lazy';

// W15 (BL-105): the dashboard (component, chart, template, styles) is fetched when the menu entry is first opened;
// the client action only has to exist at first paint.
const GlassDashboardAction = glassLazy('muk_web_glass_theme.Dashboard');
// the breadcrumb of a restored stack (reload, history) takes the name from the registered class, not from the action record
GlassDashboardAction.displayName = _t('Frost overview');
registry.category('actions').add('glass_dashboard', GlassDashboardAction);
