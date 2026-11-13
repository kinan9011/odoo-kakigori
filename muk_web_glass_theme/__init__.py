from __future__ import annotations

from odoo.api import Environment

from . import models


def _uninstall_cleanup(env: Environment) -> None:
    """Remove data created by this module (nothing yet; filled by later waves)."""
