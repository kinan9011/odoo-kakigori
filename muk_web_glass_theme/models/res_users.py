from __future__ import annotations

from odoo import _, api, models
from odoo.exceptions import ValidationError


class ResUsers(models.Model):
    """Core only offers active languages in the form, but does not reject other codes on write."""

    _inherit = 'res.users'

    @api.constrains('lang')
    def _check_glass_lang_active(self) -> None:
        """A user who sets their own ``lang`` (the language switcher) must pick an active language.

        Only self-writes are checked (constraint methods run in a sudo environment, ``env.uid`` is still the
        caller): imports, signup or administrators writing other users keep the core behaviour.
        """
        for user in self.filtered(lambda u: u.lang and u.id == self.env.uid):
            # sudo: portal / public users cannot read res.lang; only a count of one active language is used
            if not self.env['res.lang'].sudo().search_count([('code', '=', user.lang)]):
                raise ValidationError(_('The language %s is not available.', user.lang))
