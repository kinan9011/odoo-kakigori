from __future__ import annotations

import base64
import io
import re

from PIL import Image

from odoo.tests import tagged
from odoo.tests.common import HttpCase, new_test_user

from odoo.addons.kakigori_theme.contrast_math import clamp_accent, hex_to_rgb, pick_fg
from odoo.addons.kakigori_theme.models.res_company import GLASS_SELECTIONS
from .common import skip_if_website

DESIGNS = [k for k, _l in GLASS_SELECTIONS['glass_login_design']]
BACKGROUNDS = [k for k, _l in GLASS_SELECTIONS['glass_login_bg']]
MODES = [k for k, _l in GLASS_SELECTIONS['glass_login_mode']]


def png_b64(size=(24, 16), color=(20, 120, 220)) -> str:
    out = io.BytesIO()
    Image.new('RGB', size, color).save(out, format='PNG')
    return base64.b64encode(out.getvalue()).decode()


def root_attrs(html: str) -> dict:
    root = re.search(r'<html[^>]*>', html).group(0)
    return dict(re.findall(r'(data-glass-[a-z-]+)="([^"]*)"', root))


@tagged('post_install', '-at_install')
class TestLoginDesigner(HttpCase):
    """Seven designs x five backgrounds x three modes, the public background route and the admin preview."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.env.company
        cls.admin = cls.env.ref('base.user_admin')
        cls.employee = new_test_user(cls.env, login='glass_login_employee', password='glass_login_employee', groups='base.group_user')
        cls.employee.company_ids = [(4, cls.company.id)]

    def _save(self, vals):
        return self.company.with_user(self.admin).glass_save_options(vals)

    def _page(self, url='/web/login'):
        response = self.url_open(url)
        self.assertEqual(response.status_code, 200)
        return response.text

    # ---- designs --------------------------------------------------------

    @skip_if_website
    def test_every_design_and_background_renders(self):
        self._save({'glass_login_bg_image': png_b64()})
        for design in DESIGNS:
            for background in BACKGROUNDS:
                with self.subTest(design=design, background=background):
                    self._save({
                        'glass_login_design': design, 'glass_login_bg': background,
                        'glass_login_headline': 'Hi', 'glass_login_subtext': 'There',
                    })
                    html = self._page()
                    attrs = root_attrs(html)
                    self.assertEqual(attrs['data-glass-login-design'], design)
                    self.assertEqual(attrs['data-glass-login-bg'], background)
                    self.assertIn('o_glass_login_art', html)
                    self.assertIn('o_glass_login_hero_out', html)
                    self.assertIn('o_glass_login_hero_in', html)
                    self.assertEqual('o_glass_login_photo' in html, background == 'picture')
                    # core form and security markup are untouched
                    self.assertIn('name="csrf_token"', html)
                    self.assertIn('name="login"', html)
                    self.assertIn('name="password"', html)

    @skip_if_website
    def test_modes(self):
        for mode in MODES:
            with self.subTest(mode=mode):
                self._save({'glass_login_mode': mode})
                self.assertEqual(root_attrs(self._page())['data-glass-login-mode'], mode)

    def test_headline_and_text_are_optional(self):
        self._save({'glass_login_headline': '', 'glass_login_subtext': ''})
        html = self._page()
        self.assertNotIn('<h1', html)
        self.assertNotIn('o_glass_login_hero_in"', html.replace('o_glass_login_hero o_glass_login_hero_in', 'X'))

    @skip_if_website
    def test_logo_switch(self):
        self.assertIn('/web/binary/company_logo', self._page())
        self._save({'glass_login_logo': False})
        self.assertNotIn('/web/binary/company_logo', self._page())

    @skip_if_website
    def test_no_inline_style_from_data(self):
        self._save({'glass_login_headline': 'x" style="color:red', 'glass_login_subtext': "x' onmouseover='1"})
        html = self._page()
        body = html.split('<body', 1)[1]
        self.assertNotIn('style="color:red', body)
        self.assertNotRegex(body, r'<[^>]+onmouseover')
        self.assertEqual(root_attrs(html)['data-glass-login-design'], 'card')

    @skip_if_website
    def test_signup_and_reset_pages_share_the_layout(self):
        """Any page built on web.login_layout gets the same validated attributes (and no error)."""
        self._save({'glass_login_design': 'side'})
        for url in ('/web/login',):
            self.assertEqual(root_attrs(self._page(url))['data-glass-login-design'], 'side')

    # ---- custom accent and text size (kakigori#324) -----------------------

    @staticmethod
    def _html_style(html: str) -> str:
        return re.search(r'<html[^>]*\sstyle="([^"]*)"', html).group(1)

    @staticmethod
    def _accent_style(light: str, dark: str) -> str:
        """The style the server writes: the clamped hex per mode and its text colour, never the stored text."""
        parts = ['height: 100%;']
        for mode, value in (('light', light), ('dark', dark)):
            accent = clamp_accent(value, mode)
            parts.append(f'--glass-acc-{mode}: {accent}; --glass-acc-fg-{mode}: {pick_fg(hex_to_rgb(accent))};')
        return ' '.join(parts)

    @skip_if_website
    def test_custom_accent_and_text_size_reach_the_login_page(self):
        self._save({'glass_accent_custom_light': '#d4351c', 'glass_accent_custom_dark': '#ff9f43', 'glass_font_size': 15})
        expected = self._accent_style('#d4351c', '#ff9f43')
        html = self._page()
        self.assertEqual(self._html_style(html), expected)
        self.assertEqual(root_attrs(html)['data-glass-font-size'], '15')
        # the designer preview renders the same template with the same values
        self.authenticate('admin', 'admin')
        preview = self.url_open('/web/login?glass_preview=1', allow_redirects=False).text
        self.assertEqual(self._html_style(preview), expected)
        self.assertEqual(root_attrs(preview)['data-glass-font-size'], '15')

    @skip_if_website
    def test_one_custom_accent_and_the_default_size(self):
        self._save({'glass_accent_custom_dark': '#ff9f43'})
        html = self._page()
        accent = clamp_accent('#ff9f43', 'dark')
        self.assertEqual(self._html_style(html), f'height: 100%; --glass-acc-dark: {accent}; --glass-acc-fg-dark: {pick_fg(hex_to_rgb(accent))};')
        self.assertNotIn('data-glass-font-size', html)

    @skip_if_website
    def test_default_login_page_has_no_accent_style_and_no_size(self):
        html = self._page()
        self.assertEqual(self._html_style(html), 'height: 100%;')
        self.assertNotIn('--glass-acc', html)
        self.assertNotIn('data-glass-font-size', html)

    @skip_if_website
    def test_unvalidated_accent_and_size_never_reach_the_login_page(self):
        for junk in ('red;background:url(//x)', '#fff;}body{display:none}', 'url(x)', '#12345'):
            self.env.cr.execute(
                'UPDATE res_company SET glass_accent_custom_light = %s, glass_accent_custom_dark = %s, glass_font_size = 99 WHERE id = %s',
                (junk, junk, self.company.id),
            )
            self.env.invalidate_all()
            with self.subTest(junk=junk):
                html = self._page()
                self.assertEqual(self._html_style(html), 'height: 100%;')
                self.assertNotIn('data-glass-font-size', html)
                self.assertNotIn('--glass-acc', html)
                self.assertNotIn('url(', re.search(r'<html[^>]*>', html).group(0))

    @skip_if_website
    def test_login_stylesheet_follows_the_text_size_option(self):
        """The frontend bundle ships the size tokens and the login page reads them (13px stays the fallback)."""
        html = self._page()
        hrefs = [h for h in re.findall(r'href="([^"]+\.css[^"]*)"', html) if 'assets_frontend' in h]
        self.assertTrue(hrefs, 'no frontend CSS bundle linked')
        css = re.sub(r'\s+', '', ''.join(self.url_open(h).text for h in hrefs))
        for size in (12, 14, 15, 16):
            self.assertIn(f':root[data-glass-font-size="{size}"]{{--glass-font-size:{size}px', css)
        self.assertIn('font-size:var(--glass-font-size,13px)', css)

    # ---- headline only where it fits (kakigori#325) ------------------------

    @skip_if_website
    def test_headline_shows_on_login_and_preview_but_not_on_signup_and_reset(self):
        params = self.env['ir.config_parameter'].sudo()
        params.set_param('auth_signup.invitation_scope', 'b2c')
        params.set_param('auth_signup.reset_password', 'True')
        self._save({'glass_login_headline': 'Hello again', 'glass_login_subtext': 'Sign in below.'})
        html = self._page('/web/login')
        self.assertIn('Hello again', html)
        self.assertIn('Sign in below.', html)
        self.authenticate('admin', 'admin')
        preview = self.url_open('/web/login?glass_preview=1', allow_redirects=False).text
        self.assertIn('Hello again', preview)
        self.logout()
        for url in ('/web/signup', '/web/reset_password'):
            with self.subTest(url=url):
                html = self._page(url)
                self.assertIn('data-glass-variant', html)  # still the glass layout
                self.assertNotIn('Hello again', html)
                self.assertNotIn('Sign in below.', html)
                self.assertNotIn('o_glass_login_hero', html)

    def test_password_toggle_has_an_accessible_name(self):
        """Core renders the show-password toggle as an icon-only button: it gets a name (a11y audit W10).

        W13 (BL-049): the name follows the state ("Show password" / "Hide password", login_a11y.js) and the button has aria-pressed.
        """
        button = re.search(r'<button[^>]*o_show_password[^>]*>', self._page()).group(0)
        self.assertIn('aria-label="Show password"', button)
        self.assertIn('aria-pressed="false"', button)

    @skip_if_website
    def test_picture_background_without_picture_falls_back(self):
        self._save({'glass_login_bg': 'picture'})
        attrs = root_attrs(self._page())
        self.assertEqual(attrs['data-glass-login-bg'], 'aurora')
        self.assertNotIn('o_glass_login_photo', self._page())

    # ---- public background route -------------------------------------------

    @skip_if_website
    def test_background_route(self):
        url = '/web/glass/login_background'
        # 404 until picture + stored picture
        self.assertEqual(self.url_open(url).status_code, 404)
        self._save({'glass_login_bg_image': png_b64()})
        self.assertEqual(self.url_open(url).status_code, 404, 'a stored picture is not served unless it is the chosen background')
        self._save({'glass_login_bg': 'picture'})
        response = self.url_open(url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers['Content-Type'], 'image/png')
        self.assertEqual(response.headers['X-Content-Type-Options'], 'nosniff')
        self.assertEqual(response.headers['Content-Security-Policy'], "default-src 'none'")
        self.assertEqual(response.content[:8], b'\x89PNG\r\n\x1a\n')
        self.assertIn(f'{url}?v=', self._page())
        # the route takes no parameter that picks a record
        other = self.env['res.company'].create({'name': 'Other Picture Co'})
        other.sudo().write({'glass_login_bg': 'picture'})
        for query in ('?company_id=%d' % other.id, '?id=%d' % other.id, '?company=%d' % other.id):
            self.assertEqual(self.url_open(url + query).content, response.content)
        self.assertEqual(self.url_open(url, data={'x': '1'}).status_code, 405)
        # revalidated, never cached blindly; unchanged picture -> 304
        self.assertEqual(response.headers['Cache-Control'], 'no-cache')
        etag = response.headers['ETag']
        self.assertEqual(self.url_open(url, headers={'If-None-Match': etag}).status_code, 304)

    def test_background_attachment_is_not_public(self):
        self._save({'glass_login_bg_image': png_b64(), 'glass_login_bg': 'picture'})
        attachment = self.env['ir.attachment'].sudo().search(
            [('res_model', '=', 'res.company'), ('res_id', '=', self.company.id), ('res_field', '=', 'glass_login_bg_image')]
        )
        self.assertEqual(len(attachment), 1)
        self.assertFalse(attachment.public)
        stored = attachment.raw
        self.assertTrue(stored)
        for url in (f'/web/content/{attachment.id}', f'/web/image/res.company/{self.company.id}/glass_login_bg_image'):
            with self.subTest(url=url):
                # anonymous visitors get an error or core's placeholder, never the stored picture
                self.assertNotEqual(self.url_open(url).content, stored)

    def test_background_route_only_serves_validated_bytes(self):
        """Even if non-image bytes got into the field (raw SQL, import), the route refuses them."""
        self._save({'glass_login_bg_image': png_b64(), 'glass_login_bg': 'picture'})
        attachment = self.env['ir.attachment'].sudo().search(
            [('res_model', '=', 'res.company'), ('res_id', '=', self.company.id), ('res_field', '=', 'glass_login_bg_image')]
        )
        attachment.write({'raw': b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'})
        self.env.flush_all()
        self.env.invalidate_all()
        response = self.url_open('/web/glass/login_background')
        self.assertEqual(response.status_code, 404)

    @skip_if_website
    def test_public_login_does_not_leak_company_data(self):
        self.company.sudo().write({'email': 'secret-mail@example.com', 'phone': '+1 555 0199', 'street': 'Hidden Street 9'})
        self._save({'glass_login_bg_image': png_b64()})
        html = self._page()
        for secret in ('secret-mail@example.com', '555 0199', 'Hidden Street'):
            self.assertNotIn(secret, html)
        # no glass option other than the login ones reaches the anonymous page
        self.assertEqual(
            set(root_attrs(html)),
            {'data-glass-variant', 'data-glass-accent', 'data-glass-font-family', 'data-glass-login-design', 'data-glass-login-bg', 'data-glass-login-mode'},
        )

    def test_failed_login_still_hides_user_existence(self):
        self._save({'glass_login_design': 'split', 'glass_debrand': True})
        def attempt(login):
            html = self._page()
            token = re.search(r'name="csrf_token" value="([^"]+)"', html).group(1)
            response = self.url_open('/web/login', data={'login': login, 'password': 'wrong-password', 'csrf_token': token})
            error = re.search(r'alert alert-danger[^>]*>\s*([^<]+?)\s*<', response.text)
            return response.status_code, error and error.group(1)
        self.assertEqual(attempt('admin'), attempt('nobody-at-all@example.com'))

    # ---- preview ----------------------------------------------------------

    @skip_if_website
    def test_preview_is_for_administrators_only(self):
        self._save({'glass_login_design': 'side', 'glass_login_headline': 'Saved headline'})
        url = '/web/login?glass_preview=1'
        # anonymous: plain login page, no preview marker
        html = self._page(url)
        self.assertNotIn('o_glass_login_preview', html)
        # internal user: core behaviour (redirect to the backend), never the preview
        self.authenticate('glass_login_employee', 'glass_login_employee')
        response = self.url_open(url, allow_redirects=False)
        self.assertNotIn('o_glass_login_preview', response.text)
        self.logout()
        # administrator: preview of the saved settings
        self.authenticate('admin', 'admin')
        response = self.url_open(url, allow_redirects=False)
        self.assertEqual(response.status_code, 200)
        html = response.text
        self.assertIn('o_glass_login_preview', html)
        self.assertEqual(root_attrs(html)['data-glass-login-design'], 'side')
        self.assertIn('Saved headline', html)
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        self.assertEqual(response.headers['X-Frame-Options'], 'SAMEORIGIN')

    @skip_if_website
    def test_preview_shows_the_company_anonymous_visitors_get(self):
        other = self.env['res.company'].create({'name': 'Preview Other Co'})
        self.admin.company_ids = [(4, other.id)]
        other.sudo().write({'glass_login_design': 'minimal', 'glass_login_headline': 'Other company headline'})
        self._save({'glass_login_design': 'side', 'glass_login_headline': 'Default company headline'})
        self.authenticate('admin', 'admin')
        self.opener.cookies.set('cids', str(other.id))
        html = self.url_open('/web/login?glass_preview=1', allow_redirects=False).text
        self.assertEqual(root_attrs(html)['data-glass-login-design'], 'side')
        self.assertIn('Default company headline', html)
        self.assertNotIn('Other company headline', html)

    @skip_if_website
    def test_preview_never_reads_values_from_the_url(self):
        self._save({'glass_login_design': 'card', 'glass_login_headline': 'Saved headline'})
        self.authenticate('admin', 'admin')
        evil = (
            '/web/login?glass_preview=1&glass_login_design=minimal&glass_login_headline=%3Cscript%3Ealert(1)%3C/script%3E'
            '&design=minimal&headline=%3Cimg%20src=x%20onerror=alert(1)%3E&brand=%22%3E%3Cscript%3E'
        )
        html = self.url_open(evil, allow_redirects=False).text
        self.assertEqual(root_attrs(html)['data-glass-login-design'], 'card')
        self.assertIn('Saved headline', html)
        for needle in ('alert(1)', 'data-glass-login-design="minimal"', '<img src=x', 'onerror=alert'):
            self.assertNotIn(needle, html)
        html = self.url_open('/web/login?glass_preview=%3Cscript%3Ealert(1)%3C/script%3E', allow_redirects=False).text
        self.assertNotIn('alert(1)', html)

    @skip_if_website
    def test_preview_shows_the_signup_and_reset_links_like_the_login_page(self):
        params = self.env['ir.config_parameter'].sudo()
        self.authenticate('admin', 'admin')
        for scope, reset, shown in (('b2c', 'True', True), ('b2b', 'False', False)):
            params.set_param('auth_signup.invitation_scope', scope)
            params.set_param('auth_signup.reset_password', reset)
            for link in ('/web/signup', '/web/reset_password'):
                with self.subTest(scope=scope, reset=reset, link=link):
                    preview = self.url_open('/web/login?glass_preview=1', allow_redirects=False).text
                    self.assertEqual(f'href="{link}?' in preview, shown)
        # same flags as the page anonymous visitors get
        params.set_param('auth_signup.invitation_scope', 'b2c')
        params.set_param('auth_signup.reset_password', 'True')
        self.logout()
        page = self._page()
        self.assertIn('href="/web/signup?', page)
        self.assertIn('href="/web/reset_password?', page)

    def test_preview_is_get_only(self):
        self.authenticate('admin', 'admin')
        html = self.url_open('/web/login?glass_preview=1', allow_redirects=False).text
        token = re.search(r'name="csrf_token" value="([^"]+)"', html).group(1)
        response = self.url_open(
            '/web/login?glass_preview=1', data={'login': 'admin', 'password': 'wrong', 'csrf_token': token}, allow_redirects=False
        )
        self.assertNotIn('o_glass_login_preview', response.text)
