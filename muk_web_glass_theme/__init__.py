from __future__ import annotations

from odoo.api import Environment

from . import controllers
from . import models
from .tools import PWA_IMAGE_RULES


def _uninstall_cleanup(env: Environment) -> None:
    """Remove data created by this module: the login background and PWA pictures (attachments of the binary fields)."""
    fields = ['glass_login_bg_image', *(f'glass_pwa_{slot}' for slot in PWA_IMAGE_RULES)]
    env['ir.attachment'].sudo().search(
        [('res_model', '=', 'res.company'), ('res_field', 'in', fields)]
    ).unlink()
