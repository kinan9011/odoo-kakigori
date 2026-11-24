from __future__ import annotations

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, ValidationError

BOOKMARK_LIMIT = 50
BOOKMARK_NAME_MAX = 80
INT4_MAX = 2 ** 31 - 1  # res_id is an int4 column
BOOKMARK_VIEW_TYPES = [
    ('list', 'List'),
    ('kanban', 'Kanban'),
    ('form', 'Form'),
    ('calendar', 'Calendar'),
    ('pivot', 'Pivot'),
    ('graph', 'Graph'),
    ('activity', 'Activity'),
]


class GlassBookmark(models.Model):
    """A per-user shortcut to a list, a view or a record (header bookmarks of the Kakigori theme).

    A bookmark is a validated tuple ``(res_model, res_id, action_id, view_type)``: there is no URL
    field, so a bookmark can never point outside the web client. Only its owner can see or change it
    (global record rule + owner-only access), and the tuple is validated against the *current* user's
    access every time it is written or opened (``glass_target``).
    """

    _name = 'glass.bookmark'
    _description = 'Kakigori Bookmark'
    _order = 'id desc'

    user_id = fields.Many2one(
        comodel_name='res.users',
        string='User',
        required=True,
        default=lambda self: self.env.user,
        ondelete='cascade',
        index=True,
    )
    name = fields.Char(string='Name', required=True)
    res_model = fields.Char(string='Model', required=True)
    res_id = fields.Integer(string='Record ID', default=0)
    action_id = fields.Many2one(
        comodel_name='ir.actions.act_window',
        string='Action',
        ondelete='cascade',
    )
    view_type = fields.Selection(
        selection=BOOKMARK_VIEW_TYPES,
        string='View',
        required=True,
        default='list',
    )

    _glass_bookmark_unique = models.UniqueIndex(
        '(user_id, res_model, res_id, view_type, COALESCE(action_id, 0))',
        'This page is already bookmarked.',
    )

    # ----------------------------------------------------------
    # Constraints
    # ----------------------------------------------------------

    @api.constrains('name')
    def _check_glass_name(self) -> None:
        for bookmark in self:
            length = len((bookmark.name or '').strip())
            if not 1 <= length <= BOOKMARK_NAME_MAX or len(bookmark.name) > BOOKMARK_NAME_MAX:
                raise ValidationError(_('The bookmark name must have 1 to %s characters.', BOOKMARK_NAME_MAX))

    @api.constrains('user_id')
    def _check_glass_limit(self) -> None:
        # sudo: only a count of the bookmarks of the owner; nothing is returned
        counts = self.env['glass.bookmark'].sudo()._read_group(
            [('user_id', 'in', self.user_id.ids)], ['user_id'], ['__count'],
        )
        if any(count > BOOKMARK_LIMIT for _user, count in counts):
            raise ValidationError(_('You can keep at most %s bookmarks.', BOOKMARK_LIMIT))

    @api.constrains('res_model', 'res_id', 'action_id', 'view_type')
    def _check_glass_target(self) -> None:
        self._glass_check_target()

    @api.model
    def _glass_invalid_target(self) -> ValidationError:
        return ValidationError(_('This bookmark points to something that is not available.'))

    @api.model
    def _glass_check_res_id(self, vals: dict) -> None:
        """Refuse an out of range record id before the INSERT / UPDATE: an int4 overflow would reach the user as a raw database error."""
        if 'res_id' not in vals:
            return
        res_id = vals['res_id']
        if res_id is None or res_id is False:
            return  # no record: the ORM stores 0
        # the ORM converts with int(): a float (1e12) or a numeric string would pass an `isinstance(int)` guard and overflow
        if isinstance(res_id, bool):
            raise self._glass_invalid_target()
        try:
            number = int(res_id)
        except (TypeError, ValueError, OverflowError):
            raise self._glass_invalid_target() from None
        if (isinstance(res_id, float) and number != res_id) or not 0 <= number <= INT4_MAX:
            raise self._glass_invalid_target()

    def _glass_check_target(self) -> None:
        """Validate the tuple for the current user. Every failure gives the same generic message.

        The model must exist and be a regular model; the user must be allowed to read it (and the record,
        for a form); a given action must belong to the model, be visible for the user's groups and offer
        the view. The message never echoes record data, so it cannot be used to probe for records.
        """
        invalid = self._glass_invalid_target()
        # Constraint methods run in a sudo environment: validate against the access of the real user.
        env = self.env(su=False)
        for bookmark in self:
            model_name, res_id, view_type = bookmark.res_model, bookmark.res_id, bookmark.view_type
            if model_name not in env:
                raise invalid
            model = env[model_name]
            if model._abstract or model._transient:
                raise invalid
            if (view_type == 'form') != (res_id > 0):
                raise invalid
            try:
                if res_id:
                    record = model.browse(res_id)
                    if not record.exists():
                        raise invalid
                    record.check_access('read')
                else:
                    model.check_access('read')
            except AccessError:
                raise invalid from None
            action = bookmark.action_id
            if action:
                # core adds the form view to every action, so a record can be opened from any of them
                modes = (action.view_mode or '').split(',')
                if action.res_model != model_name or (view_type != 'form' and view_type not in modes):
                    raise invalid
                # sudo: the groups of an action are not readable by every user; only an intersection is tested
                groups = action.sudo().group_ids
                if groups and not groups & env.user.all_group_ids:
                    raise invalid

    # ----------------------------------------------------------
    # CRUD
    # ----------------------------------------------------------

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            self._glass_check_res_id(vals)
        # Refuse before the INSERT: otherwise the unique index would reveal the bookmarks of another user.
        if not self.env.su:
            if any(vals.get('user_id', self.env.uid) != self.env.uid for vals in vals_list):
                raise AccessError(_('A bookmark can only be created for yourself.'))
            # The owner is always explicit: a missing user_id would be filled from the context (``default_user_id``,
            # chosen by the caller of the RPC) and the INSERT would then run for another user.
            vals_list = [{**vals, 'user_id': self.env.uid} for vals in vals_list]
        return super().create(vals_list)

    def write(self, vals):
        self._glass_check_res_id(vals)
        if 'user_id' in vals and any(bookmark.user_id.id != vals['user_id'] for bookmark in self):
            raise AccessError(_('A bookmark cannot be handed over to another user.'))
        return super().write(vals)

    # ----------------------------------------------------------
    # Functions
    # ----------------------------------------------------------

    def glass_target(self) -> dict:
        """Return the tuple of this bookmark after validating it again for the current user.

        The client navigates only with this answer (``doAction``); nothing stored is ever used as a URL.
        """
        self.ensure_one()
        self._glass_check_target()
        return {
            'res_model': self.res_model,
            'res_id': self.res_id,
            'action_id': self.action_id.id or False,
            'view_type': self.view_type,
        }
