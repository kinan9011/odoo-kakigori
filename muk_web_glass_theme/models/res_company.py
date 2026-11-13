from __future__ import annotations

from odoo import _, api, fields, models
from odoo.exceptions import AccessError, ValidationError

# (key, label, hue, chroma). Single source for the accent templates:
# the SCSS map ``$glass-accent-templates`` in ``primary_variables.scss`` is a
# copy and ``tests/test_glass_options.py`` asserts both are equal.
ACCENT_TEMPLATES = (
    ('ocean', 'Ocean', 255, 0.17),
    ('emerald', 'Emerald', 160, 0.15),
    ('royal', 'Royal', 292, 0.18),
    ('sunset', 'Sunset', 45, 0.17),
    ('graphite', 'Graphite', 265, 0.025),
    ('teal', 'Teal', 190, 0.12),
    ('rose', 'Rose', 5, 0.18),
    ('indigo', 'Indigo', 275, 0.17),
    ('amber', 'Amber', 75, 0.15),
    ('plum', 'Plum', 320, 0.16),
    ('sky', 'Sky', 225, 0.13),
    ('forest', 'Forest', 145, 0.13),
    ('crimson', 'Crimson', 20, 0.19),
    ('olive', 'Olive', 120, 0.12),
    ('mocha', 'Mocha', 50, 0.07),
    ('midnight', 'Midnight', 255, 0.06),
)

GLASS_SELECTIONS = {
    'glass_variant': (
        ('clear', 'Clear'),
        ('aurora', 'Aurora'),
        ('graphite', 'Graphite'),
    ),
    'glass_menu': (
        ('sidebar', 'Sidebar'),
        ('iconbar', 'Icon bar'),
        ('top', 'Top menu'),
    ),
    'glass_topbar': (
        ('pill', 'Pill'),
        ('bar', 'Bar'),
        ('tiles', 'Tiles'),
    ),
    'glass_tabs': (
        ('underline', 'Underline'),
        ('pills', 'Pills'),
        ('boxed', 'Boxed'),
        ('segmented', 'Segmented'),
    ),
    'glass_buttons': (
        ('rounded', 'Rounded'),
        ('pill', 'Pill'),
        ('square', 'Square'),
        ('soft', 'Soft'),
    ),
    'glass_checkbox': (
        ('square', 'Square'),
        ('rounded', 'Rounded'),
        ('circle', 'Circle'),
        ('switch', 'Switch'),
    ),
    'glass_radio': (
        ('dot', 'Dot'),
        ('ring', 'Ring'),
        ('filled', 'Filled'),
        ('segmented', 'Segmented'),
    ),
    'glass_field': (
        ('filled', 'Filled'),
        ('outlined', 'Outlined'),
        ('underline', 'Underline'),
    ),
    'glass_popup_anim': (
        ('none', 'None'),
        ('fade', 'Fade'),
        ('zoom', 'Zoom'),
        ('slide-up', 'Slide up'),
        ('slide-right', 'Slide right'),
    ),
    'glass_accent_template': tuple((key, label) for key, label, _h, _c in ACCENT_TEMPLATES),
}

GLASS_BOOLEANS = (
    'glass_rec_preview',
    'glass_print_preview',
    'glass_line_search',
    'glass_bookmarks',
    'glass_lang_switch',
)

GLASS_HEX_FIELDS = (
    'glass_accent_custom_light',
    'glass_accent_custom_dark',
)

GLASS_FONT_SIZE_RANGE = (12, 16)

# Design ``DEF`` / ``PRESETS.clear``.
GLASS_DEFAULTS = {
    'glass_variant': 'clear',
    'glass_menu': 'sidebar',
    'glass_topbar': 'bar',
    'glass_tabs': 'underline',
    'glass_buttons': 'rounded',
    'glass_checkbox': 'square',
    'glass_radio': 'dot',
    'glass_field': 'filled',
    'glass_popup_anim': 'fade',
    'glass_accent_template': 'ocean',
    'glass_accent_custom_light': False,
    'glass_accent_custom_dark': False,
    'glass_font_size': 13,
    'glass_rec_preview': True,
    'glass_print_preview': True,
    'glass_line_search': True,
    'glass_bookmarks': True,
    'glass_lang_switch': True,
}

# Design ``PRESETS``: the option bundle a variant selects (used by the W5 settings UI).
GLASS_PRESETS = {
    'clear': {
        'glass_menu': 'sidebar',
        'glass_topbar': 'bar',
        'glass_tabs': 'underline',
        'glass_buttons': 'rounded',
        'glass_checkbox': 'square',
        'glass_radio': 'dot',
        'glass_field': 'filled',
        'glass_accent_template': 'ocean',
    },
    'aurora': {
        'glass_menu': 'iconbar',
        'glass_topbar': 'pill',
        'glass_tabs': 'pills',
        'glass_buttons': 'pill',
        'glass_checkbox': 'circle',
        'glass_radio': 'ring',
        'glass_field': 'outlined',
        'glass_accent_template': 'royal',
    },
    'graphite': {
        'glass_menu': 'top',
        'glass_topbar': 'tiles',
        'glass_tabs': 'boxed',
        'glass_buttons': 'square',
        'glass_checkbox': 'rounded',
        'glass_radio': 'filled',
        'glass_field': 'underline',
        'glass_accent_template': 'emerald',
    },
}

GLASS_FIELDS = (
    *GLASS_SELECTIONS,
    *GLASS_HEX_FIELDS,
    'glass_font_size',
    *GLASS_BOOLEANS,
)


class ResCompany(models.Model):
    """Company-scoped options of the Frost glass theme (single source of truth)."""

    _inherit = 'res.company'

    # ----------------------------------------------------------
    # Fields
    # ----------------------------------------------------------

    glass_variant = fields.Selection(
        selection=GLASS_SELECTIONS['glass_variant'],
        string='Glass Variant',
        default=GLASS_DEFAULTS['glass_variant'],
        required=True,
        groups='base.group_system',
    )

    glass_menu = fields.Selection(
        selection=GLASS_SELECTIONS['glass_menu'],
        string='Glass Menu',
        default=GLASS_DEFAULTS['glass_menu'],
        required=True,
        groups='base.group_system',
    )

    glass_topbar = fields.Selection(
        selection=GLASS_SELECTIONS['glass_topbar'],
        string='Glass Top Bar',
        default=GLASS_DEFAULTS['glass_topbar'],
        required=True,
        groups='base.group_system',
    )

    glass_tabs = fields.Selection(
        selection=GLASS_SELECTIONS['glass_tabs'],
        string='Glass Tabs',
        default=GLASS_DEFAULTS['glass_tabs'],
        required=True,
        groups='base.group_system',
    )

    glass_buttons = fields.Selection(
        selection=GLASS_SELECTIONS['glass_buttons'],
        string='Glass Buttons',
        default=GLASS_DEFAULTS['glass_buttons'],
        required=True,
        groups='base.group_system',
    )

    glass_checkbox = fields.Selection(
        selection=GLASS_SELECTIONS['glass_checkbox'],
        string='Glass Checkboxes',
        default=GLASS_DEFAULTS['glass_checkbox'],
        required=True,
        groups='base.group_system',
    )

    glass_radio = fields.Selection(
        selection=GLASS_SELECTIONS['glass_radio'],
        string='Glass Radio Buttons',
        default=GLASS_DEFAULTS['glass_radio'],
        required=True,
        groups='base.group_system',
    )

    glass_field = fields.Selection(
        selection=GLASS_SELECTIONS['glass_field'],
        string='Glass Fields',
        default=GLASS_DEFAULTS['glass_field'],
        required=True,
        groups='base.group_system',
    )

    glass_popup_anim = fields.Selection(
        selection=GLASS_SELECTIONS['glass_popup_anim'],
        string='Glass Popup Animation',
        default=GLASS_DEFAULTS['glass_popup_anim'],
        required=True,
        groups='base.group_system',
    )

    glass_accent_template = fields.Selection(
        selection=GLASS_SELECTIONS['glass_accent_template'],
        string='Glass Accent Template',
        default=GLASS_DEFAULTS['glass_accent_template'],
        required=True,
        groups='base.group_system',
    )

    glass_accent_custom_light = fields.Char(
        string='Glass Custom Accent (Light)',
        help='Hex color (#rgb or #rrggbb). Empty uses the accent template.',
        groups='base.group_system',
    )

    glass_accent_custom_dark = fields.Char(
        string='Glass Custom Accent (Dark)',
        help='Hex color (#rgb or #rrggbb). Empty uses the accent template.',
        groups='base.group_system',
    )

    glass_font_size = fields.Integer(
        string='Glass Font Size',
        default=GLASS_DEFAULTS['glass_font_size'],
        help='Base font size in px (12 to 16).',
        groups='base.group_system',
    )

    glass_rec_preview = fields.Boolean(
        string='Glass Record Preview',
        default=GLASS_DEFAULTS['glass_rec_preview'],
        groups='base.group_system',
    )

    glass_print_preview = fields.Boolean(
        string='Glass Print Preview',
        default=GLASS_DEFAULTS['glass_print_preview'],
        groups='base.group_system',
    )

    glass_line_search = fields.Boolean(
        string='Glass Line Search',
        default=GLASS_DEFAULTS['glass_line_search'],
        groups='base.group_system',
    )

    glass_bookmarks = fields.Boolean(
        string='Glass Bookmarks',
        default=GLASS_DEFAULTS['glass_bookmarks'],
        groups='base.group_system',
    )

    glass_lang_switch = fields.Boolean(
        string='Glass Language Switch',
        default=GLASS_DEFAULTS['glass_lang_switch'],
        groups='base.group_system',
    )

    # ----------------------------------------------------------
    # Validation
    # ----------------------------------------------------------

    @api.model
    def _glass_is_hex(self, value) -> bool:
        """Return whether ``value`` is an allowed color (grammar of the W0 validator)."""
        regex = self.env['muk_web_colors.color_assets_editor'].COLOR_REGEX
        return isinstance(value, str) and bool(regex.fullmatch(value))

    @api.constrains(*GLASS_FIELDS)
    def _check_glass_options(self) -> None:
        # sudo: the fields are system-only, but validation must also run for the
        # defaults of a company created by a non-system user (e.g. Access Rights).
        for company in self.sudo():
            for name, selection in GLASS_SELECTIONS.items():
                if company[name] not in {key for key, _label in selection}:
                    raise ValidationError(
                        _('Invalid value for %s.', company._fields[name].string)
                    )
            low, high = GLASS_FONT_SIZE_RANGE
            if not low <= company.glass_font_size <= high:
                raise ValidationError(
                    _('The glass font size must be between %s and %s.', low, high)
                )
            for name in GLASS_HEX_FIELDS:
                value = company[name]
                if value and not self._glass_is_hex(value):
                    raise ValidationError(
                        _(
                            '%s must be a hex color such as #2f5bd3.',
                            company._fields[name].string,
                        )
                    )

    # ----------------------------------------------------------
    # Save (theme settings drawer)
    # ----------------------------------------------------------

    @api.model
    def _glass_check_value(self, name: str, value):
        """Return the storable value of option ``name`` or raise ``ValidationError``.

        Strict about the JSON type (``True`` is not a font size, ``'14'`` is not an int, ``1`` is
        not a boolean); the error never echoes the submitted value.
        """
        label = self._fields[name].string
        invalid = ValidationError(_('Invalid value for %s.', label))
        if name in GLASS_SELECTIONS:
            if not isinstance(value, str) or value not in {k for k, _l in GLASS_SELECTIONS[name]}:
                raise invalid
            return value
        if name in GLASS_BOOLEANS:
            if type(value) is not bool:
                raise invalid
            return value
        if name == 'glass_font_size':
            low, high = GLASS_FONT_SIZE_RANGE
            if type(value) is not int or not low <= value <= high:
                raise ValidationError(
                    _('The glass font size must be between %s and %s.', low, high)
                )
            return value
        if name in GLASS_HEX_FIELDS:
            if value is False or value is None or value == '':
                return False  # clears the custom accent: the template applies
            if not self._glass_is_hex(value):
                raise ValidationError(
                    _('%s must be a hex color such as #2f5bd3.', label)
                )
            return value
        raise invalid  # pragma: no cover - GLASS_FIELDS is covered above

    def glass_save_options(self, vals: dict) -> dict:
        """Single mutation endpoint of the theme settings drawer (system administrators only).

        Every key is whitelisted (``GLASS_FIELDS``) and type checked *before* anything is written, so
        one bad value rejects the whole call and nothing is stored. Returns the validated options as
        delivered in ``session_info`` so the client can adopt them without another round trip.
        """
        self.ensure_one()
        if not self.env.user._is_system():
            raise AccessError(_('Only administrators can change the theme settings.'))
        if self not in self.env.user.company_ids:
            raise AccessError(_('You can only change the theme of your own companies.'))
        if not isinstance(vals, dict):
            raise ValidationError(_('The theme settings must be a dictionary.'))
        if any(not isinstance(key, str) or key not in GLASS_FIELDS for key in vals):
            raise ValidationError(_('Unknown theme option.'))
        clean = {name: self._glass_check_value(name, value) for name, value in vals.items()}
        if clean:
            self.write(clean)  # no sudo: the caller is system; field constraints re-validate
        return self._glass_client_values()

    # ----------------------------------------------------------
    # Helper
    # ----------------------------------------------------------

    def _glass_clean(self) -> dict:
        """Return the options of this company, each re-validated.

        Values that do not pass validation (e.g. written with raw SQL) are replaced
        by the default, so nothing unvalidated reaches the HTML or the client.
        """
        self.ensure_one()
        company = self.sudo()  # system-only fields, non-secret values of a company the caller may use
        values = {}
        for name, selection in GLASS_SELECTIONS.items():
            value = company[name]
            keys = {key for key, _label in selection}
            values[name] = value if value in keys else GLASS_DEFAULTS[name]
        size = company.glass_font_size
        low, high = GLASS_FONT_SIZE_RANGE
        values['glass_font_size'] = (
            size if isinstance(size, int) and low <= size <= high
            else GLASS_DEFAULTS['glass_font_size']
        )
        for name in GLASS_HEX_FIELDS:
            values[name] = company[name] if self._glass_is_hex(company[name]) else ''
        for name in GLASS_BOOLEANS:
            values[name] = bool(company[name])
        return values

    def _glass_client_values(self) -> dict:
        """Return the validated options as exposed in ``session_info`` (no ``glass_`` prefix)."""
        return {name[len('glass_'):]: value for name, value in self._glass_clean().items()}

    def _glass_html_data(self) -> dict:
        """Return the ``data-glass-*`` attributes of the ``<html>`` element."""
        values = self._glass_clean()
        return {
            'data-glass-variant': values['glass_variant'],
            'data-glass-menu': values['glass_menu'],
            'data-glass-topbar': values['glass_topbar'],
            'data-glass-tabs': values['glass_tabs'],
            'data-glass-buttons': values['glass_buttons'],
            'data-glass-checkbox': values['glass_checkbox'],
            'data-glass-radio': values['glass_radio'],
            'data-glass-field': values['glass_field'],
            'data-glass-popup-anim': values['glass_popup_anim'],
            'data-glass-accent': values['glass_accent_template'],
            'data-glass-font-size': str(values['glass_font_size']),
        }
