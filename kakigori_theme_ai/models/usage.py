from __future__ import annotations

from odoo import api, models


class MukAIUsage(models.Model):
    """Tell the Kakigori bridge whether any MuK AI budget applies (so that an unpriced model can be refused)."""

    _inherit = 'muk_ai.usage'

    @api.model
    def _glass_budget_is_set(self) -> bool:
        """Whether a monthly budget of the calling user or of all users is configured (the same sources as ``_budget_message``)."""
        user = self.env.user
        if user.ai_monthly_budget > 0:
            return True
        params = self.env['ir.config_parameter'].sudo()  # sudo: read two numeric muk_ai budget parameters, as muk_ai itself does
        for name in ('muk_ai.user_monthly_budget', 'muk_ai.monthly_budget'):
            try:
                if float(params.get_param(name) or 0) > 0:
                    return True
            except ValueError:
                continue
        return False
