from __future__ import annotations

import base64
import hashlib
import re

from odoo import api, fields, models, tools
from odoo.exceptions import AccessError, ValidationError
from odoo.http import request
from odoo.tools import file_open

from ..contrast_math import clamp_accent
from ..tools import (
    MAX_IMAGE_BYTES,
    PWA_IMAGE_RULES,
    CheckedImage,
    check_https_url,
    check_plain_text,
    check_pwa_image,
    glass_check_image,
    pwa_image_ok,
    sniff_image_format,
)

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

# W7: the 16 bundled families (key, CSS family name). Single source: the SCSS map ``$glass-font-families`` in
# ``primary_variables.scss`` is a copy (``tests/test_fonts.py`` asserts both are equal). The stored key only ever
# selects a precompiled ``[data-glass-font-family=...]`` rule: no database value is written into CSS.
FONT_FAMILIES = (
    ('geist', 'Geist'),
    ('inter', 'Inter'),
    ('plus_jakarta_sans', 'Plus Jakarta Sans'),
    ('manrope', 'Manrope'),
    ('dm_sans', 'DM Sans'),
    ('ibm_plex_sans', 'IBM Plex Sans'),
    ('outfit', 'Outfit'),
    ('figtree', 'Figtree'),
    ('work_sans', 'Work Sans'),
    ('rubik', 'Rubik'),
    ('source_sans_3', 'Source Sans 3'),
    ('nunito_sans', 'Nunito Sans'),
    ('lato', 'Lato'),
    ('open_sans', 'Open Sans'),
    ('noto_sans', 'Noto Sans'),
    ('onest', 'Onest'),
)

# W15 (BL-105): the one file the first paint of each family needs (its latin face, regular weight). The page head preloads
# it so the download starts with the CSS instead of after it; every other face is still fetched only when text uses it.
# A constant per key: the stored (validated) key selects a path, no database text reaches the URL.
# ``tests/test_performance.py`` asserts the keys equal ``FONT_FAMILIES`` and every path is a ``src`` of ``fonts.scss``.
FONT_PRELOAD_URL = '/kakigori_theme/static/fonts/'
FONT_PRELOAD = {
    'geist': 'geist/Geist-Regular.woff2',
    'inter': 'inter/inter-latin-wght-normal.woff2',
    'plus_jakarta_sans': 'plus_jakarta_sans/plus-jakarta-sans-latin-wght-normal.woff2',
    'manrope': 'manrope/manrope-latin-wght-normal.woff2',
    'dm_sans': 'dm_sans/dm-sans-latin-wght-normal.woff2',
    'ibm_plex_sans': 'ibm_plex_sans/ibm-plex-sans-latin-wght-normal.woff2',
    'outfit': 'outfit/outfit-latin-wght-normal.woff2',
    'figtree': 'figtree/figtree-latin-wght-normal.woff2',
    'work_sans': 'work_sans/work-sans-latin-wght-normal.woff2',
    'rubik': 'rubik/rubik-latin-wght-normal.woff2',
    'source_sans_3': 'source_sans_3/source-sans-3-latin-wght-normal.woff2',
    'nunito_sans': 'nunito_sans/nunito-sans-latin-wght-normal.woff2',
    'lato': 'lato/lato-latin-400-normal.woff2',
    'open_sans': 'open_sans/open-sans-latin-wght-normal.woff2',
    'noto_sans': 'noto_sans/noto-sans-latin-wght-normal.woff2',
    'onest': 'onest/onest-latin-wght-normal.woff2',
}


def glass_request_memo(key, compute):
    """Return ``compute()``, remembered under ``key`` for the current HTTP request only (computed every time without one).

    The store lives on the request object: it dies with the request and is never shared by workers, users or
    companies. ``key`` must hold everything the result depends on, so a change inside the request is a new key.
    """
    if not request:
        return compute()
    memo = getattr(request, '_glass_memo', None)
    if not isinstance(memo, dict):
        memo = request._glass_memo = {}
    if key not in memo:
        memo[key] = compute()
    return memo[key]


def glass_font_preload(key) -> str:
    """Same-origin URL of the latin regular font file of ``key`` (``FONT_PRELOAD``), the default family's for anything else."""
    path = FONT_PRELOAD.get(key) if isinstance(key, str) else None
    return FONT_PRELOAD_URL + (path or FONT_PRELOAD['geist'])


# W7: where the installed app opens. The value is a key; the URL is always one of these constants (never free text),
# all below the manifest scope ``/odoo``. ``module`` must be loaded, else the app opens on ``/odoo``.
PWA_START_URLS = {
    'home': ('/odoo', None),
    'discuss': ('/odoo/discuss', 'mail'),
    'calendar': ('/odoo/calendar', 'calendar'),
    'contacts': ('/odoo/contacts', 'contacts'),
}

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
    # W6: login page designer (design ``loginDesign`` / ``loginBg`` / ``loginMode``)
    'glass_login_design': (
        ('default', 'Odoo default'),
        ('split', 'Split'),
        ('card', 'Centered card'),
        ('picture', 'Full picture'),
        ('gradient', 'Gradient'),
        ('minimal', 'Minimal'),
        ('side', 'Side panel'),
    ),
    'glass_login_bg': (
        ('aurora', 'Soft blobs'),
        ('mesh', 'Mesh'),
        ('waves', 'Waves'),
        ('grid', 'Grid'),
        ('picture', 'My picture'),
    ),
    'glass_login_mode': (
        ('light', 'Light'),
        ('dark', 'Dark'),
        ('auto', 'Match device'),
    ),
    # W7
    'glass_font_family': FONT_FAMILIES,
    'glass_pwa_start': (
        ('home', 'Home'),
        ('discuss', 'Discuss'),
        ('calendar', 'Calendar'),
        ('contacts', 'Contacts'),
    ),
    # "With browser buttons" is ``minimal-ui``: ``browser`` would make the manifest not installable.
    'glass_pwa_display': (
        ('standalone', 'App window'),
        ('fullscreen', 'Full screen'),
        ('minimal-ui', 'With browser buttons'),
    ),
}

# The seven "Remove from" switches of the Branding tab; each one only applies while the master
# ``glass_debrand`` switch is on (design: ``removeOdoo && rmXxx``).
DEBRAND_TOGGLES = ('title', 'powered', 'email', 'menu', 'errors', 'upgrade', 'db')

GLASS_BOOLEANS = (
    'glass_rec_preview',
    'glass_print_preview',
    'glass_line_search',
    'glass_bookmarks',
    'glass_lang_switch',
    'glass_debrand',
    *(f'glass_debrand_{name}' for name in DEBRAND_TOGGLES),
    'glass_login_logo',
)

# Plain text options and their maximum length (W6). Rendered only as escaped text.
GLASS_TEXT_FIELDS = {
    'glass_brand_name': 40,
    'glass_login_headline': 120,
    'glass_login_subtext': 240,
    'glass_pwa_name': 60,
    'glass_pwa_short_name': 12,
}

# https-only URL options (W6).
GLASS_URL_FIELDS = ('glass_help_url',)

# Upload keys of the drawer -> the binary field that stores them. ``favicon`` is the muk_web_theme field.
GLASS_IMAGE_FIELDS = {
    'glass_favicon': 'favicon',
    'glass_login_bg_image': 'glass_login_bg_image',
    **{f'glass_pwa_{slot}': f'glass_pwa_{slot}' for slot in PWA_IMAGE_RULES},
}

# W7: validated ``#rrggbb`` colors of the manifest / ``theme-color`` meta (shorthand is not accepted).
GLASS_PWA_COLOR_FIELDS = ('glass_pwa_theme_color', 'glass_pwa_bg_color')
PWA_COLOR_REGEX = re.compile(r'#[0-9a-fA-F]{6}')

GLASS_HEX_FIELDS = (
    'glass_accent_custom_light',
    'glass_accent_custom_dark',
    # W12 (design ``cDash``): one color of the dashboard (eyebrow, last bar). Not clamped here (one value serves both
    # modes); the client clamps it per mode with the accent maths (``glass_accent.js``).
    'glass_accent_custom_dash',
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
    'glass_accent_custom_dash': False,
    'glass_font_size': 13,
    'glass_rec_preview': True,
    'glass_print_preview': True,
    'glass_line_search': True,
    'glass_bookmarks': True,
    'glass_lang_switch': True,
    'glass_brand_name': 'Kakigori',
    'glass_help_url': '',
    'glass_debrand': False,
    **{f'glass_debrand_{name}': True for name in DEBRAND_TOGGLES},
    'glass_login_design': 'card',
    'glass_login_bg': 'aurora',
    'glass_login_mode': 'light',
    'glass_login_headline': 'Welcome back',
    'glass_login_subtext': 'Sign in to continue.',
    'glass_login_logo': True,
    'glass_font_family': 'geist',
    'glass_pwa_name': '',
    'glass_pwa_short_name': '',
    'glass_pwa_theme_color': '#2f5bd3',
    'glass_pwa_bg_color': '#ffffff',
    'glass_pwa_start': 'home',
    'glass_pwa_display': 'standalone',
}

# Design ``PRESETS``: the option bundle a variant selects. ``PRESETS`` in ``drawer/options.js`` is a copy;
# ``tests/test_save_options.py`` asserts both are equal.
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

# Stored, non-binary options (validated by the constraint, delivered by ``_glass_clean``).
GLASS_FIELDS = (
    *GLASS_SELECTIONS,
    *GLASS_HEX_FIELDS,
    *GLASS_PWA_COLOR_FIELDS,
    'glass_font_size',
    *GLASS_BOOLEANS,
    *GLASS_TEXT_FIELDS,
    *GLASS_URL_FIELDS,
)

# Everything ``glass_save_options`` accepts.
GLASS_SAVE_KEYS = (*GLASS_FIELDS, *GLASS_IMAGE_FIELDS)


class ResCompany(models.Model):
    """Company-scoped options of the Kakigori glass theme (single source of truth)."""

    _inherit = 'res.company'

    # ----------------------------------------------------------
    # Fields
    # ----------------------------------------------------------

    glass_variant = fields.Selection(
        selection=GLASS_SELECTIONS['glass_variant'],
        string='Look',
        help='Overall look: Clear, Aurora or Graphite. Selecting one applies its preset of shell and control styles.',
        default=GLASS_DEFAULTS['glass_variant'],
        required=True,
        groups='base.group_system',
    )

    glass_menu = fields.Selection(
        selection=GLASS_SELECTIONS['glass_menu'],
        string='Menu layout',
        help='Where the app menu lives: sidebar, icon bar with panel, or top menu.',
        default=GLASS_DEFAULTS['glass_menu'],
        required=True,
        groups='base.group_system',
    )

    glass_topbar = fields.Selection(
        selection=GLASS_SELECTIONS['glass_topbar'],
        string='Top bar style',
        help='Style of the top bar: glass pill, one bar, or tiles.',
        default=GLASS_DEFAULTS['glass_topbar'],
        required=True,
        groups='base.group_system',
    )

    glass_tabs = fields.Selection(
        selection=GLASS_SELECTIONS['glass_tabs'],
        string='Tabs style',
        help='Style of form and settings tabs.',
        default=GLASS_DEFAULTS['glass_tabs'],
        required=True,
        groups='base.group_system',
    )

    glass_buttons = fields.Selection(
        selection=GLASS_SELECTIONS['glass_buttons'],
        string='Button shape',
        help='Corner shape of buttons.',
        default=GLASS_DEFAULTS['glass_buttons'],
        required=True,
        groups='base.group_system',
    )

    glass_checkbox = fields.Selection(
        selection=GLASS_SELECTIONS['glass_checkbox'],
        string='Checkbox style',
        help='Shape of checkboxes.',
        default=GLASS_DEFAULTS['glass_checkbox'],
        required=True,
        groups='base.group_system',
    )

    glass_radio = fields.Selection(
        selection=GLASS_SELECTIONS['glass_radio'],
        string='Radio button style',
        help='Shape of radio buttons.',
        default=GLASS_DEFAULTS['glass_radio'],
        required=True,
        groups='base.group_system',
    )

    glass_field = fields.Selection(
        selection=GLASS_SELECTIONS['glass_field'],
        string='Field style',
        help='Look of input fields: filled, outlined or underline.',
        default=GLASS_DEFAULTS['glass_field'],
        required=True,
        groups='base.group_system',
    )

    glass_popup_anim = fields.Selection(
        selection=GLASS_SELECTIONS['glass_popup_anim'],
        string='Popup animation',
        help='Animation of menus and dialogs. Ignored when the user asks for reduced motion.',
        default=GLASS_DEFAULTS['glass_popup_anim'],
        required=True,
        groups='base.group_system',
    )

    glass_accent_template = fields.Selection(
        selection=GLASS_SELECTIONS['glass_accent_template'],
        string='Accent color template',
        help='One of 16 accent colors. A custom accent overrides it.',
        default=GLASS_DEFAULTS['glass_accent_template'],
        required=True,
        groups='base.group_system',
    )

    glass_accent_custom_light = fields.Char(
        string='Custom accent (light mode)',
        help='Hex color (#rgb or #rrggbb). Empty uses the accent template.',
        groups='base.group_system',
    )

    glass_accent_custom_dark = fields.Char(
        string='Custom accent (dark mode)',
        help='Hex color (#rgb or #rrggbb). Empty uses the accent template.',
        groups='base.group_system',
    )

    glass_accent_custom_dash = fields.Char(
        string='Dashboard color',
        help='Hex color (#rgb or #rrggbb) of the dashboard. Empty follows the accent.',
        groups='base.group_system',
    )

    glass_font_size = fields.Integer(
        string='Text size',
        default=GLASS_DEFAULTS['glass_font_size'],
        help='Base font size in px (12 to 16).',
        groups='base.group_system',
    )

    glass_rec_preview = fields.Boolean(
        string='Record preview',
        help='Adds a Preview button to each list row that opens the record beside the list.',
        default=GLASS_DEFAULTS['glass_rec_preview'],
        groups='base.group_system',
    )

    glass_print_preview = fields.Boolean(
        string='Print preview',
        help='Printing opens a preview with letterhead, text size, print, download and email.',
        default=GLASS_DEFAULTS['glass_print_preview'],
        groups='base.group_system',
    )

    glass_line_search = fields.Boolean(
        string='Line search',
        help='Adds a search box above form lines (order lines, invoice lines).',
        default=GLASS_DEFAULTS['glass_line_search'],
        groups='base.group_system',
    )

    glass_bookmarks = fields.Boolean(
        string='Bookmarks',
        help='Adds bookmarks to the top bar so users can save and reopen menus, lists and records.',
        default=GLASS_DEFAULTS['glass_bookmarks'],
        groups='base.group_system',
    )

    glass_lang_switch = fields.Boolean(
        string='Language switcher',
        help='Shows a language switcher in the top bar when more than one language is installed.',
        default=GLASS_DEFAULTS['glass_lang_switch'],
        groups='base.group_system',
    )

    # ----------------------------------------------------------
    # W6: branding
    # ----------------------------------------------------------

    glass_brand_name = fields.Char(
        string='Brand name',
        default=GLASS_DEFAULTS['glass_brand_name'],
        help='Plain text, at most 40 characters. Replaces "Odoo" where debranding is on.',
        groups='base.group_system',
    )

    glass_help_url = fields.Char(
        string='Help link',
        help='https:// address the Help entry of the user menu points to. Empty keeps the default link, or hides it while "Remove Odoo branding" covers the user menu.',
        groups='base.group_system',
    )

    glass_debrand = fields.Boolean(
        string='Remove Odoo branding',
        help='Master switch: the "Remove from" options below only apply while it is on. Cosmetic only, it hides nothing security relevant.',
        default=GLASS_DEFAULTS['glass_debrand'],
        groups='base.group_system',
    )

    glass_debrand_title = fields.Boolean(
        string='Remove Odoo from the tab title',
        help='Replaces "Odoo" in the browser tab title and icon with the brand name.',
        default=GLASS_DEFAULTS['glass_debrand_title'],
        groups='base.group_system',
    )

    glass_debrand_powered = fields.Boolean(
        string='Remove "Powered by Odoo"',
        help='Hides "Powered by Odoo" on the login, portal and website pages.',
        default=GLASS_DEFAULTS['glass_debrand_powered'],
        groups='base.group_system',
    )

    glass_debrand_email = fields.Boolean(
        string='Remove "Powered by Odoo" in emails',
        help='Hides "Powered by Odoo" in the footer of outgoing emails.',
        default=GLASS_DEFAULTS['glass_debrand_email'],
        groups='base.group_system',
    )

    glass_debrand_menu = fields.Boolean(
        string='Remove Odoo links from menus',
        help='Hides Odoo links (documentation, support, account) in the user menu and apps.',
        default=GLASS_DEFAULTS['glass_debrand_menu'],
        groups='base.group_system',
    )

    glass_debrand_errors = fields.Boolean(
        string='Remove Odoo from error titles',
        help='Replaces "Odoo" in error and warning dialog titles with the brand name.',
        default=GLASS_DEFAULTS['glass_debrand_errors'],
        groups='base.group_system',
    )

    glass_debrand_upgrade = fields.Boolean(
        string='Remove upgrade prompts',
        help='Hides Enterprise upgrade prompts.',
        default=GLASS_DEFAULTS['glass_debrand_upgrade'],
        groups='base.group_system',
    )

    glass_debrand_db = fields.Boolean(
        string='Hide "Manage databases"',
        help='Hides the "Manage Databases" link on the login page. Set list_db = False in the server configuration to really disable the database manager.',
        default=GLASS_DEFAULTS['glass_debrand_db'],
        groups='base.group_system',
    )

    # ----------------------------------------------------------
    # W6: login page designer
    # ----------------------------------------------------------

    glass_login_design = fields.Selection(
        selection=GLASS_SELECTIONS['glass_login_design'],
        string='Login design',
        help='Layout of the login, sign-up and password reset pages of the default company.',
        default=GLASS_DEFAULTS['glass_login_design'],
        required=True,
        groups='base.group_system',
    )

    glass_login_bg = fields.Selection(
        selection=GLASS_SELECTIONS['glass_login_bg'],
        string='Login background',
        help='Background art of the login page. "My picture" needs an uploaded picture, otherwise soft blobs are shown.',
        default=GLASS_DEFAULTS['glass_login_bg'],
        required=True,
        groups='base.group_system',
    )

    glass_login_mode = fields.Selection(
        selection=GLASS_SELECTIONS['glass_login_mode'],
        string='Login color mode',
        help='Light, dark, or follow the visitor\'s device.',
        default=GLASS_DEFAULTS['glass_login_mode'],
        required=True,
        groups='base.group_system',
    )

    glass_login_headline = fields.Char(
        string='Login headline',
        help='Plain text, at most 120 characters. Shown above the login form.',
        default=GLASS_DEFAULTS['glass_login_headline'],
        translate=True,
        groups='base.group_system',
    )

    glass_login_subtext = fields.Char(
        string='Login text',
        help='Plain text, at most 240 characters. Shown under the headline.',
        default=GLASS_DEFAULTS['glass_login_subtext'],
        translate=True,
        groups='base.group_system',
    )

    glass_login_logo = fields.Boolean(
        string='Show the company logo on the login page',
        help='Shows the company logo above the login form.',
        default=GLASS_DEFAULTS['glass_login_logo'],
        groups='base.group_system',
    )

    glass_login_bg_image = fields.Binary(
        string='Login background picture',
        attachment=True,
        help='Validated and re-encoded PNG or JPEG (see tools.glass_check_image). Never SVG.',
        groups='base.group_system',
    )

    # ----------------------------------------------------------
    # W7: fonts
    # ----------------------------------------------------------

    glass_font_family = fields.Selection(
        selection=GLASS_SELECTIONS['glass_font_family'],
        string='Font family',
        help='One of the 16 bundled font families. Nothing is loaded from other websites.',
        default=GLASS_DEFAULTS['glass_font_family'],
        required=True,
        groups='base.group_system',
    )

    # ----------------------------------------------------------
    # W7: progressive web app
    # ----------------------------------------------------------

    glass_pwa_name = fields.Char(
        string='App name',
        help='Plain text, at most 60 characters. Empty keeps the Odoo web app name.',
        groups='base.group_system',
    )

    glass_pwa_short_name = fields.Char(
        string='App short name',
        help='Name under the home screen icon, at most 12 characters.',
        groups='base.group_system',
    )

    glass_pwa_theme_color = fields.Char(
        string='App top bar color',
        default=GLASS_DEFAULTS['glass_pwa_theme_color'],
        help='#rrggbb',
        groups='base.group_system',
    )

    glass_pwa_bg_color = fields.Char(
        string='App start screen color',
        default=GLASS_DEFAULTS['glass_pwa_bg_color'],
        help='#rrggbb',
        groups='base.group_system',
    )

    glass_pwa_start = fields.Selection(
        selection=GLASS_SELECTIONS['glass_pwa_start'],
        string='App opens on',
        help='Screen the installed app opens on. Falls back to Home when its app is not installed.',
        default=GLASS_DEFAULTS['glass_pwa_start'],
        required=True,
        groups='base.group_system',
    )

    glass_pwa_display = fields.Selection(
        selection=GLASS_SELECTIONS['glass_pwa_display'],
        string='App window',
        help='How the installed app is shown: app window, full screen, or with browser buttons.',
        default=GLASS_DEFAULTS['glass_pwa_display'],
        required=True,
        groups='base.group_system',
    )

    glass_pwa_icon = fields.Binary(
        string='Android icon',
        attachment=True,
        help='Square 512 x 512 picture (PNG, JPEG or WEBP, re-encoded). Never SVG.',
        groups='base.group_system',
    )

    glass_pwa_icon_maskable = fields.Binary(
        string='Android adaptive icon',
        attachment=True,
        help='512 x 512 PNG with the logo inside the middle 80%.',
        groups='base.group_system',
    )

    glass_pwa_icon_ios = fields.Binary(
        string='iPhone and iPad icon',
        attachment=True,
        help='Square picture, 180 x 180 up to 1024 x 1024.',
        groups='base.group_system',
    )

    glass_pwa_splash = fields.Binary(
        string='iPhone start screen',
        attachment=True,
        help='Portrait 1170 x 2532 picture.',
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

    @staticmethod
    def _glass_accent(name: str, value: str) -> str:
        """Return the custom accent ``value`` of option ``name`` (``..._light`` / ``..._dark``), made readable.

        A colour below AA on the worst surface of its mode is darkened (light) or lightened (dark) with the same hue;
        a readable one is returned unchanged (``contrast_math.clamp_accent``). The dashboard colour is one value for both
        modes: it is returned as is and clamped per mode at the client.
        """
        mode = name.rsplit('_', 1)[1]
        return clamp_accent(value, mode) if mode in ('light', 'dark') else value

    def _glass_label(self, name: str) -> str:
        """Field label in the user's language: ``Field.string`` is the untranslated source text."""
        return self._fields[name]._description_string(self.env)

    @api.model
    def _glass_text_error(self, name: str, value):
        """Return the ``ValidationError`` of a text / URL option value, or ``None`` when it is valid."""
        label = self._glass_label(name)
        try:
            if name in GLASS_TEXT_FIELDS:
                check_plain_text(self.env, value or '', GLASS_TEXT_FIELDS[name], label)
            elif value:
                check_https_url(self.env, value, label)
        except ValidationError as error:
            return error
        return None

    @api.constrains(*GLASS_FIELDS)
    def _check_glass_options(self) -> None:
        # sudo: the fields are system-only, but validation must also run for the
        # defaults of a company created by a non-system user (e.g. Access Rights).
        for company in self.sudo():
            for name, selection in GLASS_SELECTIONS.items():
                if company[name] not in {key for key, _label in selection}:
                    raise ValidationError(
                        self.env._('Invalid value for %s.', company._glass_label(name))
                    )
            low, high = GLASS_FONT_SIZE_RANGE
            if not low <= company.glass_font_size <= high:
                raise ValidationError(
                    self.env._('The glass font size must be between %s and %s.', low, high)
                )
            for name in GLASS_HEX_FIELDS:
                value = company[name]
                if value and not self._glass_is_hex(value):
                    raise ValidationError(
                        self.env._(
                            '%s must be a hex color such as #2f5bd3.',
                            company._glass_label(name),
                        )
                    )
            for name in GLASS_PWA_COLOR_FIELDS:
                if not self._glass_is_pwa_color(company[name]):
                    raise ValidationError(
                        self.env._('%s must be a hex color such as #2f5bd3.', company._glass_label(name))
                    )
            for name in (*GLASS_TEXT_FIELDS, *GLASS_URL_FIELDS):
                if error := self._glass_text_error(name, company[name]):
                    raise error

    @api.model
    def _glass_is_pwa_color(self, value) -> bool:
        """Return whether ``value`` is exactly ``#rrggbb`` (no shorthand, no functions, no names)."""
        return isinstance(value, str) and bool(PWA_COLOR_REGEX.fullmatch(value))

    @api.model
    def _glass_picture_names(self) -> list[str]:
        return ['glass_login_bg_image', *(f'glass_pwa_{slot}' for slot in PWA_IMAGE_RULES)]

    def _glass_picture_attachments(self, names):
        """Return the attachments that store the picture fields ``names`` of these companies, without reading content.

        sudo: the picture fields are system-only. Callers use the SHA-1 ``checksum`` (cache key, ETag) and the
        ``file_size`` (size cap) and, in the two public picture routes, the bytes of pictures that are public by design.
        """
        return self.env['ir.attachment'].sudo().search_fetch(
            [('res_model', '=', 'res.company'), ('res_id', 'in', self.ids), ('res_field', 'in', list(names))],
            ['res_field', 'res_id', 'checksum', 'file_size'],
        )

    def _glass_picture_versions(self, names) -> dict:
        """Return ``{field: checksum[:12]}`` of the stored pictures among ``names``: the cache key of the public URLs.

        The key changes only when the picture bytes change and carries no time (the company ``write_date`` would
        disclose when an administrator last touched the company).
        """
        self.ensure_one()
        return {
            attachment.res_field: attachment.checksum[:12]
            for attachment in self._glass_picture_attachments(names)
            if attachment.checksum
        }

    @api.constrains('glass_login_bg_image', *(f'glass_pwa_{slot}' for slot in PWA_IMAGE_RULES))
    def _check_glass_images(self) -> None:
        """Whatever the write path (drawer, settings form, import, RPC, SQL), stored pictures are raster only and capped."""
        self._glass_check_pictures(self._glass_picture_names())

    @api.constrains('favicon')
    def _check_glass_favicon(self) -> None:
        """The favicon is core's field: checked only when it is written, so a favicon stored before this module
        (an SVG, or larger than the cap) never blocks saving the login background or the PWA pictures."""
        self._glass_check_pictures(['favicon'])

    def _glass_check_pictures(self, names: list[str]) -> None:
        sizes = {
            (attachment.res_id, attachment.res_field): attachment.file_size
            for attachment in self._glass_picture_attachments(names)
        }
        for company in self.sudo().with_context(bin_size=False):
            # the size is known without reading the content: refuse before anything is decoded
            for name in names:
                if sizes.get((company.id, name), 0) > MAX_IMAGE_BYTES:
                    raise ValidationError(
                        self.env._('%(name)s is too large (maximum %(size)s MB).', name=company._glass_label(name), size=MAX_IMAGE_BYTES // (1024 * 1024))
                    )
            for name, allowed, formats in (
                ('glass_login_bg_image', {'PNG', 'JPEG'}, self.env._('PNG, JPEG or WEBP')),
                ('favicon', {'PNG', 'JPEG', 'WEBP', 'ICO', 'GIF'}, self.env._('PNG, JPEG, WEBP, ICO or GIF')),
            ):
                value = name in names and company[name]
                if not value:
                    continue
                try:
                    head = base64.b64decode(bytes(value)[:64])
                except (ValueError, TypeError):
                    head = b''
                kind = sniff_image_format(head)
                if kind is None and head.startswith(b'\x00\x00\x01\x00'):
                    kind = 'ICO'
                if kind is None and head[:6] in (b'GIF87a', b'GIF89a'):
                    kind = 'GIF'
                if kind not in allowed:
                    raise ValidationError(
                        self.env._('%(name)s must be a %(formats)s picture (SVG is not allowed).', name=company._glass_label(name), formats=formats)
                    )
            for slot in PWA_IMAGE_RULES:
                value = f'glass_pwa_{slot}' in names and company[f'glass_pwa_{slot}']
                if not value:
                    continue
                try:
                    data = base64.b64decode(bytes(value))
                except (ValueError, TypeError):
                    data = b''
                if not pwa_image_ok(data, slot):
                    raise ValidationError(
                        self.env._('%s is not a valid picture for this slot (PNG or JPEG of the required size).', company._glass_label(f'glass_pwa_{slot}'))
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
        if name.startswith('glass_pwa_') and name.removeprefix('glass_pwa_') in PWA_IMAGE_RULES:
            return check_pwa_image(self.env, value, name.removeprefix('glass_pwa_'))
        if name in GLASS_IMAGE_FIELDS:
            return glass_check_image(self.env, value)
        label = self._glass_label(name)
        invalid = ValidationError(self.env._('Invalid value for %s.', label))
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
                    self.env._('The glass font size must be between %s and %s.', low, high)
                )
            return value
        if name in GLASS_HEX_FIELDS:
            if value is False or value is None or value == '':
                return False  # clears the custom accent: the template applies
            if not self._glass_is_hex(value):
                raise ValidationError(
                    self.env._('%s must be a hex color such as #2f5bd3.', label)
                )
            return self._glass_accent(name, value)
        if name in GLASS_PWA_COLOR_FIELDS:
            if not self._glass_is_pwa_color(value):
                raise ValidationError(self.env._('%s must be a hex color such as #2f5bd3.', label))
            return value
        if name in GLASS_TEXT_FIELDS:
            if value is False or value is None:
                value = ''
            return check_plain_text(self.env, value, GLASS_TEXT_FIELDS[name], label)
        if name in GLASS_URL_FIELDS:
            if value is False or value is None or (isinstance(value, str) and not value.strip()):
                return ''
            return check_https_url(self.env, value, label)
        raise invalid  # pragma: no cover - GLASS_SAVE_KEYS is covered above

    @api.model
    def _glass_checked_pictures(self, vals: dict) -> dict:
        """Return ``vals`` with every glass picture run through the upload pipeline, whatever the write path.

        The drawer already ran it (``CheckedImage`` values pass untouched); a plain ``write`` / ``create``, an import
        or an RPC gets the same byte cap, dimension cap, decode and re-encode. Only administrators reach these fields:
        for anyone else the ORM refuses the field afterwards, so no decoding is spent on their input.
        """
        if not self.env.is_system():
            return vals
        checked = dict(vals)
        for slot in PWA_IMAGE_RULES:
            name = f'glass_pwa_{slot}'
            if name in vals and not isinstance(vals[name], CheckedImage):
                checked[name] = check_pwa_image(self.env, vals[name], slot)
        if 'glass_login_bg_image' in vals and not isinstance(vals['glass_login_bg_image'], CheckedImage):
            checked['glass_login_bg_image'] = glass_check_image(self.env, vals['glass_login_bg_image'])
        favicon = vals.get('favicon')
        if favicon and not isinstance(favicon, CheckedImage) and len(favicon) > (MAX_IMAGE_BYTES * 4) // 3 + 8:
            # core formats (ICO, GIF) cannot go through the raster pipeline: only the size is capped here
            raise ValidationError(self.env._('The image is too large (maximum %s MB).', MAX_IMAGE_BYTES // (1024 * 1024)))
        return checked

    @api.model_create_multi
    def create(self, vals_list):
        vals_list = [self._glass_checked_pictures(vals) for vals in vals_list]
        # Core downsizes stored pictures above 1920 px (``base.image_autoresize_max_px``): that would turn the exact
        # 1170 x 2532 start screen into 887 x 1920 and fail the slot rule. The pictures are already validated and
        # re-encoded above (or rejected by ``_check_glass_images``), so core's resize is skipped for them.
        if any(f'glass_pwa_{slot}' in vals for vals in vals_list for slot in PWA_IMAGE_RULES):
            self = self.with_context(image_no_postprocess=True)
        return super().create(vals_list)

    def write(self, vals):
        vals = self._glass_checked_pictures(vals)
        # same reason as in ``create``
        if any(f'glass_pwa_{slot}' in vals for slot in PWA_IMAGE_RULES):
            self = self.with_context(image_no_postprocess=True)
        return super().write(vals)

    def glass_save_options(self, vals: dict) -> dict:
        """Single mutation endpoint of the theme settings drawer (system administrators only).

        Every key is whitelisted (``GLASS_SAVE_KEYS``) and type checked *before* anything is written, so
        one bad value rejects the whole call and nothing is stored. Upload keys are validated and
        re-encoded by ``tools.glass_check_image`` and stored in their binary field (``favicon`` is the
        muk_web_theme field). Returns the validated options as delivered in ``session_info`` so the
        client can adopt them without another round trip.
        """
        self.ensure_one()
        if not self.env.user._is_system():
            raise AccessError(self.env._('Only administrators can change the theme settings.'))
        if self not in self.env.user.company_ids:
            raise AccessError(self.env._('You can only change the theme of your own companies.'))
        if not isinstance(vals, dict):
            raise ValidationError(self.env._('The theme settings must be a dictionary.'))
        if any(not isinstance(key, str) or key not in GLASS_SAVE_KEYS for key in vals):
            raise ValidationError(self.env._('Unknown theme option.'))
        clean = {
            GLASS_IMAGE_FIELDS.get(name, name): self._glass_check_value(name, value)
            for name, value in vals.items()
        }
        # The two login texts are translatable. The drawer edits the default text, the one every visitor sees until a
        # translation exists: writing it in the admin's own language would leave English visitors on the old text.
        texts = {name: clean.pop(name) for name in ('glass_login_headline', 'glass_login_subtext') if name in clean}
        if clean:
            self.write(clean)  # no sudo: the caller is system; field constraints re-validate
        if texts:
            self.with_context(lang='en_US').write(texts)
        return self._glass_client_values()

    # ----------------------------------------------------------
    # Helper
    # ----------------------------------------------------------

    def _glass_clean(self) -> dict:
        """Return the options of this company, each re-validated (once per request and stored state, see ``glass_request_memo``).

        The result is a function of the stored values alone, so they are the key: a write, another company or a
        reloaded record inside the same request is never answered from the memo.
        """
        self.ensure_one()
        company = self.sudo()
        key = ('clean', self.id, tuple(company[name] for name in GLASS_FIELDS))
        return dict(glass_request_memo(key, self._glass_clean_uncached))

    def _glass_clean_uncached(self) -> dict:
        """Compute the options of this company, each re-validated.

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
            values[name] = self._glass_accent(name, company[name]) if self._glass_is_hex(company[name]) else ''
        for name in GLASS_PWA_COLOR_FIELDS:
            values[name] = company[name] if self._glass_is_pwa_color(company[name]) else GLASS_DEFAULTS[name]
        for name in GLASS_BOOLEANS:
            values[name] = bool(company[name])
        for name in (*GLASS_TEXT_FIELDS, *GLASS_URL_FIELDS):
            value = company[name] or ''
            if self._glass_text_error(name, value):
                value = GLASS_DEFAULTS[name]
            values[name] = value.strip()
        return values

    def _glass_client_values(self) -> dict:
        """Return the validated options as exposed in ``session_info`` (no ``glass_`` prefix).

        Binary options are never sent, only ``has_favicon`` / ``has_login_bg`` flags.
        """
        values = {name[len('glass_'):]: value for name, value in self._glass_clean().items()}
        company = self.sudo().with_context(bin_size=True)  # sudo: only two booleans are derived
        values['has_favicon'] = bool(company.favicon)
        values['has_login_bg'] = bool(company.glass_login_bg_image)
        for slot in PWA_IMAGE_RULES:
            values[f'has_pwa_{slot}'] = bool(company[f'glass_pwa_{slot}'])
        values['has_default_sidebar_logo'] = self._glass_sidebar_logo_is_default()
        return values

    @tools.ormcache()
    def _glass_default_logo_checksum(self) -> str:
        """SHA-1 of Odoo's placeholder logo (the picture MuK's appsbar copies into the main company on install)."""
        with file_open('base/static/img/res_company_logo.png', 'rb') as file:
            return hashlib.sha1(file.read()).hexdigest()

    def _glass_sidebar_logo_is_default(self) -> bool:
        """Whether the sidebar footer picture is still Odoo's \"Your logo\" placeholder (BL-089): one boolean, no image bytes."""
        # sudo: the checksum of this company's own appbar picture attachment (a hash, never the image), compared to a constant
        attachment = self.env['ir.attachment'].sudo().search(
            [('res_model', '=', 'res.company'), ('res_id', '=', self.id), ('res_field', '=', 'appbar_image')], limit=1,
        )
        return bool(attachment) and attachment.checksum == self._glass_default_logo_checksum()

    def _glass_html_data(self) -> dict:
        """Return the ``data-glass-*`` attributes of the ``<html>`` element."""
        values = self._glass_clean()
        data = {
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
            'data-glass-font-family': values['glass_font_family'],
        }
        if values['glass_debrand'] and values['glass_debrand_upgrade']:
            data['data-glass-debrand-upgrade'] = '1'
        return data

    def _glass_font_preload(self) -> str:
        """URL of the font file to preload for the active font family (BL-105); the default family's for an unknown key."""
        return glass_font_preload(self._glass_clean()['glass_font_family'])

    # ----------------------------------------------------------
    # Branding (W6)
    # ----------------------------------------------------------

    def _glass_debrand_on(self, name: str) -> bool:
        """Return whether debranding ``name`` (one of ``DEBRAND_TOGGLES``) is effective for this company.

        Used by templates (login, brand promotion, mail layouts) rendered for any user, so it reads
        through ``sudo``: scope is exactly the two boolean fields ``glass_debrand`` and
        ``glass_debrand_<name>``; nothing but a boolean is returned.
        """
        if name not in DEBRAND_TOGGLES or len(self) != 1:
            return False
        company = self.sudo()
        return bool(company.glass_debrand and company[f'glass_debrand_{name}'])

    def _glass_brand(self) -> str:
        """Return the validated brand name, falling back to the company name (plain text)."""
        self.ensure_one()
        return self._glass_clean()['glass_brand_name'] or self.sudo().name or ''

    def _glass_login_values(self) -> dict:
        """Return what the public login page needs, as validated primitives (never a record).

        Only enum members, booleans, plain text, validated colours and one same-origin URL: no email, phone, address or
        other company data. A picture background without a stored picture falls back to aurora.
        """
        self.ensure_one()
        clean = self._glass_clean()
        company = self.sudo()  # sudo: reads the company name only
        background = clean['glass_login_bg']
        version = self._glass_picture_versions(['glass_login_bg_image']).get('glass_login_bg_image')
        if background == 'picture' and not version:
            background = 'aurora'
        brand = self._glass_brand()
        return {
            'variant': clean['glass_variant'],
            'accent': clean['glass_accent_template'],
            'font_family': clean['glass_font_family'],
            'font_size': str(clean['glass_font_size']),
            # clamped per mode like the backend, '' when no custom colour is set
            'accent_light': clean['glass_accent_custom_light'],
            'accent_dark': clean['glass_accent_custom_dark'],
            'design': clean['glass_login_design'],
            'bg': background,
            'mode': clean['glass_login_mode'],
            'headline': clean['glass_login_headline'],
            'subtext': clean['glass_login_subtext'],
            'logo': clean['glass_login_logo'],
            'brand': brand,
            'brand_shown': clean['glass_debrand'],
            'bg_image': f'/web/glass/login_background?v={version}' if background == 'picture' else False,
            'show_powered': not self._glass_debrand_on('powered'),
            'show_db': not self._glass_debrand_on('db'),
            # BL-096: the tab title names the company (the brand while Odoo's name is removed), not "Odoo" for everyone
            'title': brand if self._glass_debrand_on('title') else (company.name or False),
        }

    # ----------------------------------------------------------
    # Progressive web app (W7)
    # ----------------------------------------------------------

    def _glass_pwa_start_url(self, key: str) -> str:
        """Return the app start URL of selection ``key``: a constant below ``/odoo``, never free text.

        Unknown keys and targets whose module is not loaded fall back to ``/odoo``.
        """
        url, module = PWA_START_URLS.get(key, PWA_START_URLS['home'])
        if module and module not in self.env.registry._init_modules:
            return PWA_START_URLS['home'][0]
        return url

    def _glass_pwa_values(self) -> dict:
        """Return what the public manifest and the HTML head need, as validated primitives (never a record).

        Names are plain text (emitted only through ``json.dumps`` / escaped attributes), colors are
        ``#rrggbb``, the start URL one of ``PWA_START_URLS``. Pictures are exposed as ``{slot: version}``
        for the same-origin route ``/web/glass/pwa/<slot>``; no bytes. Read through ``sudo``: the scope is
        this company's PWA options, which the manifest of a public page must show by design.
        """
        self.ensure_one()
        clean = self._glass_clean()
        versions = self._glass_picture_versions([f'glass_pwa_{slot}' for slot in PWA_IMAGE_RULES])
        pictures = {
            slot: f'/web/glass/pwa/{slot}?v={versions[f"glass_pwa_{slot}"]}'
            for slot in PWA_IMAGE_RULES
            if f'glass_pwa_{slot}' in versions
        }
        return {
            'name': clean['glass_pwa_name'],
            'short_name': clean['glass_pwa_short_name'],
            'theme_color': clean['glass_pwa_theme_color'],
            'bg_color': clean['glass_pwa_bg_color'],
            'display': clean['glass_pwa_display'],
            'start_url': self._glass_pwa_start_url(clean['glass_pwa_start']),
            'pictures': pictures,
        }
