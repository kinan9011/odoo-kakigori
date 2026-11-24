from __future__ import annotations

import logging
import re

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, ValidationError

_logger = logging.getLogger(__name__)

AI_TOGGLES = ('glass_ai_top', 'glass_ai_search', 'glass_ai_chatter', 'glass_ai_discuss')
AI_DEFAULTS = {'glass_ai_top': True, 'glass_ai_search': True, 'glass_ai_chatter': False, 'glass_ai_discuss': False}
# Keys of the AI tab: the four switches, the provider (a muk_ai provider id) and the write-only API key.
AI_SAVE_KEYS = (*AI_TOGGLES, 'glass_ai_provider_id', 'glass_ai_api_key')
API_KEY = re.compile(r'[\x21-\x7e]{1,512}')  # printable ASCII without white space


class ResCompany(models.Model):
    """The AI switches of the Kakigori theme; provider and key live in (and stay in) MuK AI."""

    _inherit = 'res.company'

    glass_ai_top = fields.Boolean(default=AI_DEFAULTS['glass_ai_top'], string='AI button in the top bar', help='Adds an AI button to the top bar. Hidden while MuK AI shows its own button.', groups='base.group_system')
    glass_ai_search = fields.Boolean(default=AI_DEFAULTS['glass_ai_search'], string='AI in the search bar', help='Lets people describe a filter in plain words.', groups='base.group_system')
    glass_ai_chatter = fields.Boolean(default=AI_DEFAULTS['glass_ai_chatter'], string='Summarize in the chatter', help='Adds a Summarize button to the chatter. It sends the record messages to the AI provider.', groups='base.group_system')
    glass_ai_discuss = fields.Boolean(default=AI_DEFAULTS['glass_ai_discuss'], string='Draft replies in Discuss', help='Adds a button to Discuss that suggests a reply the person can edit before sending.', groups='base.group_system')

    # ----------------------------------------------------------
    # Helper
    # ----------------------------------------------------------

    def _glass_ai_ready(self) -> bool:
        """Whether an assistant provider with its credentials is configured (no secret leaves this method)."""
        self.ensure_one()
        try:
            with self.env.cr.savepoint():  # a failed statement must not leave the request transaction aborted
                provider = self.env['muk_ai.provider'].with_company(self)._get_default()
                return bool(provider) and provider._can_serve()
        except Exception:  # noqa: BLE001 - an optional addon must never stop ``session_info`` (the web client boot)
            _logger.warning('Kakigori AI: readiness of company %s could not be determined', self.id)
            return False

    @api.model
    def _glass_ai_check(self, values: dict) -> dict:
        """Return the storable values of the AI tab or raise ``ValidationError`` (strict types, nothing echoed)."""
        clean = {}
        for name in AI_TOGGLES:
            if name in values:
                if type(values[name]) is not bool:
                    raise ValidationError(_('Invalid value for %s.', self._fields[name].string))
                clean[name] = values[name]
        if 'glass_ai_provider_id' in values:
            provider_id = values['glass_ai_provider_id']
            provider = self.env['muk_ai.provider'].browse(provider_id).exists() if type(provider_id) is int else None
            if not provider or not provider.active or not provider.serves_chat:
                raise ValidationError(_('Choose one of the available providers.'))
            clean['glass_ai_provider_id'] = provider.id
        key = values.get('glass_ai_api_key')
        if 'glass_ai_api_key' in values and key is not None:
            if key is False or key == '':  # an explicit empty value removes the stored key
                clean['glass_ai_api_key'] = False
            elif type(key) is not str or not API_KEY.fullmatch(key):
                raise ValidationError(_('The API key is not valid.'))
            else:
                clean['glass_ai_api_key'] = key
        return clean

    # ----------------------------------------------------------
    # Functions
    # ----------------------------------------------------------

    def glass_save_options(self, vals: dict) -> dict:
        """Extend the drawer save with the AI tab (system administrators of the company only).

        The AI keys are validated first and written last, so one bad value rejects the whole call. The
        provider choice and the API key are stored in MuK AI (``default_ai_provider_id`` of the company and
        the system-only ``api_key`` of the provider): there is no second place that keeps a key, and it is
        never read back or returned.
        """
        self.ensure_one()
        if not isinstance(vals, dict) or not any(isinstance(key, str) and key in AI_SAVE_KEYS for key in vals):
            return super().glass_save_options(vals)
        if not self.env.user._is_system():
            raise AccessError(_('Only administrators can change the theme settings.'))
        if self not in self.env.user.company_ids:
            raise AccessError(_('You can only change the theme of your own companies.'))
        ai = {key: value for key, value in vals.items() if isinstance(key, str) and key in AI_SAVE_KEYS}
        rest = {key: value for key, value in vals.items() if key not in ai}
        clean = self._glass_ai_check(ai)
        provider = self.env['muk_ai.provider']
        if 'glass_ai_provider_id' in clean:
            provider = provider.browse(clean['glass_ai_provider_id'])
        elif 'glass_ai_api_key' in clean:
            provider = provider._get_default()
        if 'glass_ai_api_key' in clean and not provider:
            raise ValidationError(_('Choose a provider before entering an API key.'))
        super().glass_save_options(rest)
        toggles = {name: value for name, value in clean.items() if name in AI_TOGGLES}
        if toggles:
            self.write(toggles)
        if 'glass_ai_provider_id' in clean:
            self.write({'default_ai_provider_id': provider.id})
        if 'glass_ai_api_key' in clean:
            provider.write({'api_key': clean['glass_ai_api_key']})  # no sudo: the caller is system
        return self._glass_client_values()

    @api.model
    def glass_ai_settings(self) -> dict:
        """Provider list of the AI tab (system administrators only): labels and booleans, never a key or an URL."""
        if not self.env.user._is_system():
            raise AccessError(_('Only administrators can change the theme settings.'))
        providers = self.env['muk_ai.provider'].search([('serves_chat', '=', True)])
        current = self.env['muk_ai.provider']._get_default()
        return {
            'provider_id': current.id or False,
            'providers': [
                {'id': provider.id, 'label': provider.display_name, 'has_key': bool(provider.api_key), 'ready': provider._can_serve()}
                for provider in providers
            ],
        }

    def _glass_client_values(self) -> dict:
        """Add the AI switches and ``ai_ready`` (a boolean) to the options delivered with ``session_info``."""
        values = super()._glass_client_values()
        company = self.sudo()  # sudo: four boolean switches of a company the caller may use (system-only fields)
        for name in AI_TOGGLES:
            values[name.removeprefix('glass_')] = bool(company[name])
        values['ai_ready'] = self._glass_ai_ready()
        return values
