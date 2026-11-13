from __future__ import annotations

import base64
import hashlib

from odoo import http
from odoo.addons.mail.controllers.webmanifest import WebManifest
from odoo.addons.web.controllers.home import Home
from odoo.http import request
from odoo.tools import config

from ..tools import PWA_IMAGE_RULES, image_mimetype


def glass_image_response(data: bytes):
    """Response for a stored, validated picture: mimetype from the magic bytes, ``nosniff``, locked CSP, ETag.

    Returns ``None`` when ``data`` is not a PNG / JPEG (nothing else is ever served by these routes).
    """
    mimetype = image_mimetype(data)
    if not mimetype:
        return None
    response = request.make_response(data, headers=[
        ('Content-Type', mimetype),
        ('X-Content-Type-Options', 'nosniff'),
        ('Content-Security-Policy', "default-src 'none'"),
        ('Cache-Control', 'no-cache'),  # always revalidate: a removed / replaced picture is never served stale
    ])
    response.set_etag(hashlib.sha1(data).hexdigest())
    return response.make_conditional(request.httprequest)


class GlassHome(Home):
    """Login page preview for administrators."""

    @http.route()
    def web_login(self, redirect=None, **kw):
        """Render the login page with the *saved* settings for a signed-in administrator.

        ``/web/login?glass_preview=1``: only the presence of the parameter is read; no preview value is
        ever taken from the URL, so nothing can be reflected. Everyone else (anonymous, internal user,
        POST) gets the core behaviour untouched.
        """
        if (
            kw.get('glass_preview')
            and request.httprequest.method == 'GET'
            and request.session.uid
            and request.db
        ):
            request.update_env(user=request.session.uid)
            user = request.env.user
            if user._is_system():
                login = user.login
                # render as the public user: the preview then shows the company whose settings anonymous
                # visitors get (the admin's active company may be another one)
                request.update_env(user=request.env.ref('base.public_user').id)
                values = {
                    'glass_preview': True,
                    'login': login,
                    'databases': None,
                    'disable_database_manager': not config['list_db'],
                }
                response = request.render('web.login', values)
                response.headers['Cache-Control'] = 'no-store'
                response.headers['X-Frame-Options'] = 'SAMEORIGIN'
                response.headers['Content-Security-Policy'] = "frame-ancestors 'self'"
                return response
        return super().web_login(redirect=redirect, **kw)


class GlassLoginController(http.Controller):

    @http.route('/web/glass/login_background', type='http', auth='public', methods=['GET'], sitemap=False, readonly=True)
    def login_background(self, **_kw):
        """Serve the login background picture of the current company, only while it is the chosen background.

        No id parameter: it cannot be used to enumerate companies. The attachment itself stays private;
        the stored bytes (validated and re-encoded on upload) are read through ``sudo`` on this one
        field and returned with a mimetype derived from the magic bytes, ``nosniff`` and a locked CSP.
        """
        company = request.env.company.sudo().with_context(bin_size=False)  # sudo: one picture shown publicly by design
        if company.glass_login_bg != 'picture' or not company.glass_login_bg_image:
            raise request.not_found()
        response = glass_image_response(base64.b64decode(company.glass_login_bg_image))
        if response is None:
            raise request.not_found()
        return response


class GlassWebManifest(WebManifest):
    """Brand the core web app manifest (``/web/manifest.webmanifest``) with the company PWA options."""

    @http.route()
    def webmanifest(self):
        response = super().webmanifest()
        response.headers['X-Content-Type-Options'] = 'nosniff'
        return response

    def _get_webmanifest(self):
        """Overlay validated company values on the core manifest. The result is serialized by core with
        ``json.dumps`` (never string concatenation); scope, shortcuts and the service worker stay core's."""
        manifest = super()._get_webmanifest()
        values = request.env['ir.http']._glass_active_company()._glass_pwa_values()
        if values['name']:
            manifest['name'] = values['name']
        if values['short_name']:
            manifest['short_name'] = values['short_name']
        manifest.update({
            'start_url': values['start_url'],
            'display': values['display'],
            'theme_color': values['theme_color'],
            'background_color': values['bg_color'],
        })
        icons = []
        pictures = values['pictures']
        # ``type`` is required by Chrome for installability; both manifest icons are stored as PNG (tools.PWA_IMAGE_RULES)
        if 'icon' in pictures:  # replaces the core 192 / 512 entries: one matching 512 x 512 picture
            icons.append({'src': pictures['icon'], 'sizes': '512x512', 'type': 'image/png', 'purpose': 'any'})
        if 'icon_maskable' in pictures:
            icons.append({'src': pictures['icon_maskable'], 'sizes': '512x512', 'type': 'image/png', 'purpose': 'maskable'})
        if icons:
            manifest['icons'] = icons if 'icon' in pictures else [*manifest['icons'], *icons]
        return manifest

    @http.route('/web/glass/pwa/<string:slot>', type='http', auth='public', methods=['GET'], sitemap=False, readonly=True)
    def glass_pwa_picture(self, slot, **_kw):
        """Serve one PWA picture of the current company. The slot is one of four fixed names (no record id,
        so nothing can be enumerated); the field is system-only, so it is read through ``sudo`` on that single
        field: app icons are public by nature (the browser fetches them without admin rights)."""
        if slot not in PWA_IMAGE_RULES:
            raise request.not_found()
        company = request.env['ir.http']._glass_active_company().sudo().with_context(bin_size=False)
        value = company[f'glass_pwa_{slot}']
        response = glass_image_response(base64.b64decode(value)) if value else None
        if response is None:
            raise request.not_found()
        return response
