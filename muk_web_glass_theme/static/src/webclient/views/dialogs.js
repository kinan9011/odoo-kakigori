import { _t } from '@web/core/l10n/translation';
import { patch } from '@web/core/utils/patch';
import { ConfirmationDialog } from '@web/core/confirmation_dialog/confirmation_dialog';

/**
 * Severity of a confirmation (W17). Core's delete confirmation passes no `confirmClass`, so "Delete" looked like any other
 * "OK". A dialog whose confirm button is the term core uses for deleting (same msgid, so the same text in every language) or
 * that asks for `btn-danger` gets the danger button.
 */
patch(ConfirmationDialog.prototype, {
    get glassConfirmClass() {
        const destructive = this.props.confirmClass === 'btn-danger' || this.props.confirmLabel === _t('Delete');
        return destructive ? 'btn-danger' : this.props.confirmClass;
    },
});
