from __future__ import annotations

from odoo import fields, models


class ResConfigSettings(models.TransientModel):
    """Expose the company-scoped glass theme options in the settings (UI comes in W5)."""

    _inherit = 'res.config.settings'

    glass_variant = fields.Selection(
        related='company_id.glass_variant',
        readonly=False,
        groups='base.group_system',
    )

    glass_menu = fields.Selection(
        related='company_id.glass_menu',
        readonly=False,
        groups='base.group_system',
    )

    glass_topbar = fields.Selection(
        related='company_id.glass_topbar',
        readonly=False,
        groups='base.group_system',
    )

    glass_tabs = fields.Selection(
        related='company_id.glass_tabs',
        readonly=False,
        groups='base.group_system',
    )

    glass_buttons = fields.Selection(
        related='company_id.glass_buttons',
        readonly=False,
        groups='base.group_system',
    )

    glass_checkbox = fields.Selection(
        related='company_id.glass_checkbox',
        readonly=False,
        groups='base.group_system',
    )

    glass_radio = fields.Selection(
        related='company_id.glass_radio',
        readonly=False,
        groups='base.group_system',
    )

    glass_field = fields.Selection(
        related='company_id.glass_field',
        readonly=False,
        groups='base.group_system',
    )

    glass_popup_anim = fields.Selection(
        related='company_id.glass_popup_anim',
        readonly=False,
        groups='base.group_system',
    )

    glass_accent_template = fields.Selection(
        related='company_id.glass_accent_template',
        readonly=False,
        groups='base.group_system',
    )

    glass_accent_custom_light = fields.Char(
        related='company_id.glass_accent_custom_light',
        readonly=False,
        groups='base.group_system',
    )

    glass_accent_custom_dark = fields.Char(
        related='company_id.glass_accent_custom_dark',
        readonly=False,
        groups='base.group_system',
    )

    glass_accent_custom_dash = fields.Char(
        related='company_id.glass_accent_custom_dash',
        readonly=False,
        groups='base.group_system',
    )

    glass_font_size = fields.Integer(
        related='company_id.glass_font_size',
        readonly=False,
        groups='base.group_system',
    )

    glass_rec_preview = fields.Boolean(
        related='company_id.glass_rec_preview',
        readonly=False,
        groups='base.group_system',
    )

    glass_print_preview = fields.Boolean(
        related='company_id.glass_print_preview',
        readonly=False,
        groups='base.group_system',
    )

    glass_line_search = fields.Boolean(
        related='company_id.glass_line_search',
        readonly=False,
        groups='base.group_system',
    )

    glass_bookmarks = fields.Boolean(
        related='company_id.glass_bookmarks',
        readonly=False,
        groups='base.group_system',
    )

    glass_lang_switch = fields.Boolean(
        related='company_id.glass_lang_switch',
        readonly=False,
        groups='base.group_system',
    )
