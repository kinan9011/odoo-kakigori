from __future__ import annotations

from odoo.api import Environment

from . import controllers
from . import models


def _uninstall_cleanup(env: Environment) -> None:
    """Remove data created by this module: the login background pictures (attachments of ``glass_login_bg_image``)."""
    env['ir.attachment'].sudo().search(
        [('res_model', '=', 'res.company'), ('res_field', '=', 'glass_login_bg_image')]
    ).unlink()
