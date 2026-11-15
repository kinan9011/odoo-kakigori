import { registry } from '@web/core/registry';

import { loadGlassLazy } from '@muk_web_glass_theme/core/lazy';
import { glassFeature } from './features';

const REPORT_NAME = /^[A-Za-z0-9_.\-]+$/;

/**
 * Report action handler (consulted by the action service before it downloads the PDF): with the
 * feature on, a PDF report opens the preview. Anything unexpected falls through to core behaviour.
 * The preview dialog itself (print_preview.js, template, styles) is fetched on first use (W15, BL-105); the
 * action service awaits the handler, so the dialog opens once its code is in (and core takes over if it cannot load).
 */
export function glassPrintHandler(action, options, env) {
    if (
        !glassFeature('print_preview') ||
        action.report_type !== 'qweb-pdf' ||
        typeof action.report_name !== 'string' ||
        !REPORT_NAME.test(action.report_name) ||
        env.isSmall
    ) {
        return false;
    }
    return loadGlassLazy('muk_web_glass_theme.PrintPreview').then(
        (PrintPreview) => {
            env.services.dialog.add(PrintPreview, { action });
            return true;
        },
        // the bundle could not be fetched: leave the report to core (a plain PDF download) instead of failing the action
        () => false
    );
}

registry.category('ir.actions.report handlers').add('glass_print_preview', glassPrintHandler);
