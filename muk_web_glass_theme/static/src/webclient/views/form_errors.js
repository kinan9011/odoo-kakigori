import { _t } from '@web/core/l10n/translation';
import { patch } from '@web/core/utils/patch';
import { Record } from '@web/model/relational_model/record';

/** At most this many field names are listed in the toast; the rest is counted. */
export const MAX_LISTED_FIELDS = 3;

/**
 * Text of the "invalid fields" toast (BL-084): the labels of the fields that are missing or invalid, as the form shows them,
 * instead of core's "Missing required fields". Pure so it can be tested: `labels` are plain strings (the toast escapes them).
 */
export function invalidFieldsMessage(labels) {
    const names = labels.filter((label) => typeof label === 'string' && label);
    if (!names.length) {
        return _t('Missing required fields');
    }
    const shown = names.slice(0, MAX_LISTED_FIELDS).join(', ');
    return names.length > MAX_LISTED_FIELDS
        ? _t('Check these fields: %s and %s more', shown, names.length - MAX_LISTED_FIELDS)
        : _t('Check these fields: %s', shown);
}

patch(Record.prototype, {
    _displayInvalidFieldNotification() {
        const labels = [...this._invalidFields].map((name) => this.fields?.[name]?.string || this.activeFields?.[name]?.string || name);
        return this.model.notification.add(invalidFieldsMessage(labels), { type: 'danger' });
    },
});
