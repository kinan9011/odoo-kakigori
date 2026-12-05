from __future__ import annotations

import functools

WEBSITE_SKIP_REASON = "website replaces web.login_layout and adds its own frontend assets: the kakigori login page is not rendered"


def skip_if_website(func):
    """Skip a test that needs the kakigori login layout when `website` is installed in the database."""

    @functools.wraps(func)
    def wrapper(self, *args, **kwargs):
        if self.env['ir.module.module'].sudo().search_count([('name', '=', 'website'), ('state', '=', 'installed')]):
            self.skipTest(WEBSITE_SKIP_REASON)
        return func(self, *args, **kwargs)

    return wrapper
