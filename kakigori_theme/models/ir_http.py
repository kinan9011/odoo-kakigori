from __future__ import annotations

import re

from odoo import api, models
from odoo.exceptions import UserError
from odoo.http import request

from ..contrast_math import hex_to_rgb, pick_fg
from .res_company import GLASS_DEFAULTS, glass_font_preload

CIDS_SPLIT = re.compile(r'[-,]')
COMPANY_ID = re.compile(r'[0-9]{1,9}')  # ASCII digits only (str.isdigit accepts e.g. '²')
# W13 (BL-058): BCP 47 subset for <html lang>: language plus an optional region or script (en-US, pt-BR, es-419, sr-Latn)
HTML_LANG = re.compile(r'[a-z]{2,3}(?:-(?:[A-Z][A-Za-z]{1,3}|[0-9]{3}))?')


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
        return {**self._glass_lang_data(html_data), **self._glass_active_company()._glass_html_data()}

    @staticmethod
    def _glass_lang_tag(code) -> str | None:
        """Turn an Odoo language code (``de_DE``, ``sr@latin``) into a BCP 47 tag, or ``None`` when it is not one (``HTML_LANG``)."""
        tag = (code if isinstance(code, str) else '').split('@')[0].replace('_', '-')
        return tag if HTML_LANG.fullmatch(tag) else None

    @api.model
    def _glass_lang_data(self, html_data: dict | None = None) -> dict:
        """Return ``html_data`` with ``lang`` of the request language unless another template already set one (BL-058).

        Only a tag that matches ``HTML_LANG`` can reach the attribute (QWeb escapes it as well); a language code the ORM
        refuses (``env.lang`` raises for a language that is not installed) leaves the attribute out instead of failing the page.
        """
        data = dict(html_data or {})
        if not data.get('lang'):
            try:
                tag = self._glass_lang_tag(self.env.lang)
            except UserError:
                tag = None
            if tag:
                data['lang'] = tag
        return data

    @api.model
    def _glass_login_company(self):
        """Return the company whose look the public login page uses (same one muk_web_theme uses for the favicon)."""
        return request.env.company if request and request.env else self.env.company

    @api.model
    def _glass_login_values(self) -> dict:
        """Return the validated primitives of the login designer (never a record, see ``_glass_login_values``)."""
        return self._glass_login_company()._glass_login_values()

    @api.model
    def _glass_login_html_data(self, values: dict, html_data: dict | None = None) -> dict:
        """Return ``html_data`` plus the whitelisted ``data-glass-*`` attributes of the login page.

        ``values`` is the result of ``_glass_login_values`` (computed once per render by the template). The custom accent
        becomes two custom properties per mode in the ``style`` (the colour was clamped and is matched again here, its
        text colour is computed): the backend sets the same ones from the client (``glass_accent.js``).
        """
        data = {
            **self._glass_lang_data(html_data),
            'data-glass-variant': values['variant'],
            'data-glass-accent': values['accent'],
            'data-glass-font-family': values['font_family'],
            'data-glass-login-design': values['design'],
            'data-glass-login-bg': values['bg'],
            'data-glass-login-mode': values['mode'],
        }
        if values['font_size'] != str(GLASS_DEFAULTS['glass_font_size']):
            data['data-glass-font-size'] = values['font_size']
        for mode in ('light', 'dark'):
            accent = values[f'accent_{mode}']
            if self.env['res.company']._glass_is_hex(accent):
                data['style'] = (
                    f"{data.get('style', '')} --glass-acc-{mode}: {accent}; "
                    f"--glass-acc-fg-{mode}: {pick_fg(hex_to_rgb(accent))};"
                ).strip()
        return data

    @api.model
    def _glass_font_preload(self, key=None) -> str:
        """Return the font file the page head preloads: the family ``key`` (login page), else the active company's."""
        if key is None:
            return self._glass_active_company()._glass_font_preload()
        return glass_font_preload(key)

    @api.model
    def _glass_brand_title(self):
        """Return the brand name for the backend ``<title>`` when "Remove Odoo branding" covers it, else ``False``."""
        company = self._glass_active_company()
        return company._glass_brand() if company._glass_debrand_on('title') else False

    @api.model
    def _glass_pwa_head(self) -> dict:
        """Return the validated values of the backend ``<head>`` PWA tags (colors, same-origin picture URLs)."""
        values = self._glass_active_company()._glass_pwa_values()
        return {
            'theme_color': values['theme_color'],
            'apple_icon': values['pictures'].get('icon_ios'),
            'splash': values['pictures'].get('splash'),
        }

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
