import { useState } from '@odoo/owl';

import { browser } from '@web/core/browser/browser';
import { _t } from '@web/core/l10n/translation';
import { user } from '@web/core/user';
import { patch } from '@web/core/utils/patch';
import { SIZES } from '@web/core/ui/ui_service';
import { useService } from '@web/core/utils/hooks';
import { session } from '@web/session';
import { resetViewCompilerCache } from '@web/views/view_compiler';
import { Chatter } from '@mail/chatter/web_portal/chatter';

export const CHATTER_POSITIONS = Object.freeze(['side', 'bottom']);

/**
 * Chatter position toggle (BL-041). UI only: the preference is `chatter_position` of `muk_web_chatter` (a Selection the
 * user may write on their own record, `SELF_WRITEABLE_FIELDS`). The button exists only when that module is installed
 * (the session carries the value) and writes nothing but that one field of the user's own record. `muk_web_chatter`
 * lays the chatter out when the form is compiled, and core caches compiled forms per arch, so after the write the
 * session value is updated, the compiler cache is cleared and the current view is restored (core `soft_reload`).
 * Core lays the chatter beside the sheet only from the XXL breakpoint (mail `mailLayout`), below it the chatter is under
 * the form whatever the preference says: the button is hidden there (W17), it could only report a change nobody sees.
 */
patch(Chatter.prototype, {
    setup() {
        super.setup(...arguments);
        this.glassPosState = useState({ busy: false });
        this.glassPosOrm = useService('orm');
        this.glassPosAction = useService('action');
        this.glassPosNotification = useService('notification');
        this.glassPosUi = useState(useService('ui'));
    },

    /** Only in a form chatter (beside or below the sheet), on a desktop layout, and only with `muk_web_chatter`. */
    get glassChatterPositionVisible() {
        return (
            CHATTER_POSITIONS.includes(session.chatter_position) &&
            !this.env.isSmall &&
            this.glassPosUi.size >= SIZES.XXL &&
            Boolean(this.props.isChatterAside || this.props.isInFormSheetBg)
        );
    },

    get glassChatterPositionNext() {
        return session.chatter_position === 'bottom' ? 'side' : 'bottom';
    },

    get glassChatterPositionLabel() {
        return session.chatter_position === 'bottom'
            ? _t('Show the chatter beside the form')
            : _t('Show the chatter below the form');
    },

    get glassChatterPositionIcon() {
        return session.chatter_position === 'bottom' ? 'fa-columns' : 'fa-window-maximize';
    },

    async glassToggleChatterPosition() {
        if (this.glassPosState.busy || !this.glassChatterPositionVisible || !Number.isInteger(user.userId)) {
            return;
        }
        const next = this.glassChatterPositionNext;
        this.glassPosState.busy = true;
        try {
            await this.glassPosOrm.write('res.users', [user.userId], { chatter_position: next });
        } catch {
            this.glassPosState.busy = false;
            this.glassPosNotification.add(_t('The chatter position could not be saved.'), { type: 'warning' });
            return;
        }
        // saved: from here on the preference is the new one, whatever the reload does
        session.chatter_position = next;
        resetViewCompilerCache();
        try {
            await this.glassPosAction.doAction('soft_reload');
            // the form (and this button) is a new component now: the keyboard user gets the focus back on the new button
            // (core's form focuses its own root while it loads, so this waits for a frame)
            browser.requestAnimationFrame(() => document.querySelector('.o_glass_chatter_pos')?.focus());
            this.glassPosNotification.add(
                next === 'bottom' ? _t('Chatter moved below the form.') : _t('Chatter moved beside the form.'),
                { type: 'success' }
            );
        } catch {
            this.glassPosNotification.add(_t('Saved. Reload the page to apply the new chatter position.'), { type: 'info' });
        } finally {
            this.glassPosState.busy = false;
        }
    },
});
