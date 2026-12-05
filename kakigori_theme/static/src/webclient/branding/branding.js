import { browser } from '@web/core/browser/browser';
import { Dialog } from '@web/core/dialog/dialog';
import {
    ErrorDialog,
    RPCErrorDialog,
    RedirectWarningDialog,
    SessionExpiredDialog,
    WarningDialog,
} from '@web/core/errors/error_dialogs';
import { _t } from '@web/core/l10n/translation';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { patch } from '@web/core/utils/patch';
import { ActionDialog } from '@web/webclient/actions/action_dialog';

import { isHttpsUrl } from '../shell/utils';

/**
 * Debranding (W6, cosmetic only): every hook reads the validated options the server delivers in
 * `session_info` (`user.activeCompany.glass`) at call time, so a Save in the drawer applies at once.
 * The brand name is plain text and only ever reaches `document.title` or OWL text nodes (t-esc).
 */

function glass() {
    return user.activeCompany?.glass || {};
}

/** Whether "Remove Odoo branding" is on AND the given sub-switch (`title`, `menu`, `errors`) is on. */
export function debrandOn(name) {
    const options = glass();
    return Boolean(options.debrand && options[`debrand_${name}`]);
}

/** The brand name, falling back to the company name. */
export function brandName() {
    return (glass().brand_name || '').trim() || user.activeCompany?.name || '';
}

/** `Odoo` -> brand name in a title (plain text; the replacement is never interpreted as a pattern). */
export function rebrand(text) {
    const brand = debrandOn('errors') ? brandName() : '';
    return brand && text ? String(text).replace(/\bOdoo\b/g, () => brand) : text;
}

// ----------------------------------------------------------------------
// Browser tab title: core falls back to "Odoo" (optionally "(3) Odoo")
// ----------------------------------------------------------------------

export const glassBrandingService = {
    start() {
        function syncTitle() {
            const brand = debrandOn('title') ? brandName() : '';
            const match = brand && /^(\(\d+\) )?Odoo$/.exec(document.title);
            const title = match && (match[1] || '') + brand;
            if (title && title !== document.title) { // writing the same text would re-queue the observer forever
                document.title = title; // text assignment: no markup
            }
        }
        new MutationObserver(syncTitle).observe(document.querySelector('title') || document.head, {
            childList: true,
            characterData: true,
            subtree: true,
        });
        syncTitle();
        return { syncTitle };
    },
};
registry.category('services').add('glass_branding', glassBrandingService);

// ----------------------------------------------------------------------
// User menu: Help (custom https link, or hidden), "My Odoo.com Account"
// ----------------------------------------------------------------------

const menuItems = registry.category('user_menuitems');

const supportFactory = menuItems.contains('support') ? menuItems.get('support') : null;
if (supportFactory) {
    menuItems.add(
        'support',
        (env) => {
            const item = supportFactory(env);
            const url = (glass().help_url || '').trim();
            if (url && isHttpsUrl(url)) {
                return {
                    ...item,
                    href: url,
                    callback: () => browser.open(url, '_blank', 'noopener'),
                };
            }
            if (debrandOn('menu')) {
                return { ...item, show: () => false };
            }
            return item;
        },
        { force: true },
    );
}

const accountFactory = menuItems.contains('odoo_account') ? menuItems.get('odoo_account') : null;
if (accountFactory) {
    menuItems.add(
        'odoo_account',
        (env) => ({ ...accountFactory(env), show: () => !debrandOn('menu') }),
        { force: true },
    );
}

// ----------------------------------------------------------------------
// Error / warning titles
// ----------------------------------------------------------------------

patch(ErrorDialog.prototype, {
    setup() {
        super.setup(...arguments);
        // off: core's own fallback (`title or constructor.title`) applies, nothing is set here
        if (debrandOn('errors')) {
            this.title = rebrand(this.title || this.constructor.title);
        }
    },
});

// A dialog opened without a title falls back to core's default "Odoo". `defaultProps` is read for every dialog (OWL
// `applyDefaultProps`), so a getter follows the saved options; ActionDialog copied the object when core loaded.
for (const component of [Dialog, ActionDialog]) {
    const coreTitle = component.defaultProps.title;
    Object.defineProperty(component.defaultProps, 'title', {
        enumerable: true,
        configurable: true,
        get: () => (debrandOn('errors') ? brandName() || coreTitle : coreTitle),
    });
}

patch(RPCErrorDialog.prototype, {
    inferTitle() {
        super.inferTitle(...arguments);
        this.title = rebrand(this.title);
    },
});

patch(WarningDialog.prototype, {
    inferTitle() {
        return rebrand(super.inferTitle(...arguments));
    },
});

patch(RedirectWarningDialog.prototype, {
    setup() {
        super.setup(...arguments);
        this.title = rebrand(this.title);
    },
});

patch(SessionExpiredDialog.prototype, {
    get sessionTitle() {
        return rebrand(_t('Odoo Session Expired'));
    },
    get sessionMessage() {
        return rebrand(_t('Your Odoo session expired. The current page is about to be refreshed.'));
    },
});
