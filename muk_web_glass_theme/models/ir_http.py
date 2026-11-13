from __future__ import annotations

import re

from odoo import api, models
from odoo.http import request

CIDS_SPLIT = re.compile(r'[-,]')
COMPANY_ID = re.compile(r'[0-9]{1,9}')  # ASCII digits only (str.isdigit accepts e.g. '²')


class IrHttp(models.AbstractModel):
    """Deliver the glass options to the client and honour the native dark mode cookie."""

    _inherit = 'ir.http'

    # ----------------------------------------------------------
    # Helper
    # ----------------------------------------------------------

    @api.model
    def _glass_active_company(self):
        """Return the active company: first ``cids`` cookie id the user may use, else the default."""
        user = self.env.user
        raw = request.cookies.get('cids', '') if request else ''
        first = CIDS_SPLIT.split(raw, 1)[0] if isinstance(raw, str) else ''
        if COMPANY_ID.fullmatch(first):
            company = user.company_ids.filtered(lambda c: c.id == int(first))
            if company:
                return company
        return user.company_id

    @api.model
    def _glass_html_data(self, html_data: dict | None = None) -> dict:
        """Return ``html_data`` plus the ``data-glass-*`` attributes of the active company.

        Attributes already set by another template are kept; all glass values are whitelisted.
        """
        return {**(html_data or {}), **self._glass_active_company()._glass_html_data()}

    # ----------------------------------------------------------
    # Functions
    # ----------------------------------------------------------

    def color_scheme(self) -> str:
        """Use Odoo's native color scheme cookie (set by core), exact literal match only."""
        if request and request.cookies.get('color_scheme') == 'dark':
            return 'dark'
        return super().color_scheme()

    def session_info(self) -> dict:
        """Add the validated glass options to each allowed company (internal users only)."""
        result = super().session_info()
        if self.env.user._is_internal():
            allowed = result['user_companies']['allowed_companies']
            for company in self.env.user.company_ids:
                if entry := allowed.get(company.id):
                    entry['glass'] = company._glass_client_values()
        return result
