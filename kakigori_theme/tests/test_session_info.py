from __future__ import annotations

import json
import re
from unittest.mock import MagicMock, patch

from odoo.tests import tagged
from odoo.tests.common import HttpCase, new_test_user

from odoo.addons.kakigori_theme.contrast_math import clamp_accent

RES_COMPANY = 'odoo.addons.kakigori_theme.models.res_company'
IR_HTTP = 'odoo.addons.kakigori_theme.models.ir_http'
GLASS_KEYS = {
    'variant', 'menu', 'topbar', 'tabs', 'buttons', 'checkbox', 'radio', 'field', 'popup_anim',
    'accent_template', 'accent_custom_light', 'accent_custom_dark', 'accent_custom_dash', 'font_size',
    'rec_preview', 'print_preview', 'line_search', 'bookmarks', 'lang_switch',
    # W6
    'brand_name', 'help_url', 'debrand', 'debrand_title', 'debrand_powered', 'debrand_email', 'debrand_menu',
    'debrand_errors', 'debrand_upgrade', 'debrand_db', 'login_design', 'login_bg', 'login_mode',
    'login_headline', 'login_subtext', 'login_logo', 'has_favicon', 'has_login_bg',
    # W7
    'font_family', 'pwa_name', 'pwa_short_name', 'pwa_theme_color', 'pwa_bg_color', 'pwa_start', 'pwa_display',
    'has_pwa_icon', 'has_pwa_icon_maskable', 'has_pwa_icon_ios', 'has_pwa_splash',
    # W14 (BL-089): one boolean, never the image
    'has_default_sidebar_logo',
}
SECRET_HINTS = ('key', 'token', 'secret', 'password', 'smtp', 'vat')


@tagged('post_install', '-at_install')
class TestGlassSessionInfo(HttpCase):
    """Cover the glass options delivery: session info, <html> attributes, dark bundle choice."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.company_a = cls.env.company
        cls.company_b = cls.env['res.company'].create({'name': 'Glass Co B'})
        cls.company_c = cls.env['res.company'].create({'name': 'Glass Co C (not allowed)'})
        cls.company_b.write({
            'glass_variant': 'aurora', 'glass_accent_template': 'rose', 'glass_font_size': 15,
            'glass_accent_custom_light': '#123456', 'glass_bookmarks': False,
        })
        cls.company_c.write({'glass_variant': 'graphite'})
        cls.user = new_test_user(
            cls.env, login='glass_session', password='glass_session', groups='base.group_user',
            company_id=cls.company_a.id,
            company_ids=[(6, 0, [cls.company_a.id, cls.company_b.id])],
        )
        cls.portal = new_test_user(
            cls.env, login='glass_portal', password='glass_portal', groups='base.group_portal',
        )
        for user in (cls.user, cls.portal):
            cls.env['res.users.settings']._find_or_create_for_user(user)

    # ----------------------------------------------------------
    # Helper
    # ----------------------------------------------------------

    def _session(self, login: str = 'glass_session') -> dict:
        self.authenticate(login, login)
        return self.make_jsonrpc_request('/web/session/get_session_info', {}, timeout=120)

    def _webclient(self, cookies: dict | None = None) -> str:
        self.authenticate('glass_session', 'glass_session')
        for name, value in (cookies or {}).items():
            self.opener.cookies.set(name, value)
        response = self.url_open('/odoo')
        self.assertEqual(response.status_code, 200)
        return response.text

    def _html_tag(self, html: str) -> str:
        return re.search(r'<html[^>]*>', html).group(0)

    # ----------------------------------------------------------
    # session_info
    # ----------------------------------------------------------

    def test_session_info_shape_per_company(self):
        allowed = self._session()['user_companies']['allowed_companies']
        self.assertEqual({int(k) for k in allowed}, {self.company_a.id, self.company_b.id})
        glass_a, glass_b = (allowed[str(c.id)]['glass'] for c in (self.company_a, self.company_b))
        for glass in (glass_a, glass_b):
            # ``ai_*``: the optional W9 addon (kakigori_theme_ai) adds booleans, covered by its own tests
            self.assertEqual({k for k in glass if not k.startswith('ai_')}, GLASS_KEYS)
            self.assertFalse([k for k in glass if any(h in k for h in SECRET_HINTS)])
        self.assertEqual(glass_a['variant'], 'clear')
        self.assertEqual(glass_a['font_size'], 13)
        self.assertEqual(glass_a['accent_custom_light'], '')
        self.assertTrue(glass_a['bookmarks'])
        self.assertEqual(glass_b['variant'], 'aurora')
        self.assertEqual(glass_b['accent_template'], 'rose')
        self.assertEqual(glass_b['font_size'], 15)
        self.assertEqual(glass_b['accent_custom_light'], '#123456')
        self.assertFalse(glass_b['bookmarks'])

    def test_session_info_does_not_leak_other_companies(self):
        info = self._session()
        self.assertNotIn(str(self.company_c.id), info['user_companies']['allowed_companies'])
        self.assertNotIn('graphite', str(info['user_companies']))

    def test_portal_user_gets_no_glass_options(self):
        info = self._session('glass_portal')
        allowed = (info.get('user_companies') or {}).get('allowed_companies', {})
        self.assertFalse([c for c in allowed.values() if 'glass' in c])

    def test_archived_company_does_not_break_session_info(self):
        self.company_b.active = False
        allowed = self._session()['user_companies']['allowed_companies']
        self.assertNotIn(str(self.company_b.id), allowed)
        self.assertIn('glass', allowed[str(self.company_a.id)])

    # ----------------------------------------------------------
    # <html> attributes
    # ----------------------------------------------------------

    def test_html_attributes_default_company(self):
        tag = self._html_tag(self._webclient())
        self.assertIn('data-glass-variant="clear"', tag)
        self.assertIn('data-glass-accent="ocean"', tag)
        self.assertIn('data-glass-font-size="13"', tag)
        self.assertIn('data-glass-popup-anim="fade"', tag)
        self.assertNotIn('#', tag.replace('&#', ''))

    def test_html_attributes_follow_the_cids_cookie(self):
        tag = self._html_tag(self._webclient({'cids': f'{self.company_b.id}-{self.company_a.id}'}))
        self.assertIn('data-glass-variant="aurora"', tag)
        self.assertIn('data-glass-accent="rose"', tag)
        self.assertIn('data-glass-font-size="15"', tag)

    def test_foreign_or_unknown_cids_fall_back_to_the_default_company(self):
        for value in (str(self.company_c.id), '999999999'):
            with self.subTest(cids=value):
                tag = self._html_tag(self._webclient({'cids': value}))
                self.assertIn('data-glass-variant="clear"', tag)
                self.assertNotIn('graphite', tag)

    def test_garbage_cids_never_select_a_company(self):
        # Odoo core (mail) rejects non-numeric cookies before rendering, so test the resolver directly.
        ir_http = self.env['ir.http'].with_user(self.user)
        for value in (
            str(self.company_c.id), '999999999', 'abc', '-', '', ',', '1;2', '<b>', '9' * 30,
            f'{self.company_c.id}-{self.company_b.id}', '-5', '0x2', '١٢', '²', '①', '٣',
        ):
            with self.subTest(cids=value), patch(
                'odoo.addons.kakigori_theme.models.ir_http.request',
                MagicMock(cookies={'cids': value}),
            ):
                self.assertEqual(ir_http._glass_active_company(), self.company_a)
        with patch(
            'odoo.addons.kakigori_theme.models.ir_http.request',
            MagicMock(cookies={'cids': f'{self.company_b.id},{self.company_a.id}'}),
        ):
            self.assertEqual(ir_http._glass_active_company(), self.company_b)

    def test_glass_html_data_keeps_attributes_set_by_others(self):
        data = self.env['ir.http'].with_user(self.user)._glass_html_data({'lang': 'en', 'data-glass-variant': 'evil'})
        self.assertEqual(data['lang'], 'en')
        self.assertEqual(data['data-glass-variant'], 'clear')  # glass values always win

    # ----------------------------------------------------------
    # Native dark mode
    # ----------------------------------------------------------

    def test_color_scheme_cookie_selects_the_dark_bundle(self):
        self.assertNotIn('assets_web_dark', self._webclient())
        self.assertIn('assets_web_dark', self._webclient({'color_scheme': 'dark'}))

    def test_other_color_scheme_values_stay_light(self):
        for value in ('light', 'DARK', '<script>', 'darker', '1'):
            with self.subTest(value=value):
                self.assertNotIn('assets_web_dark', self._webclient({'color_scheme': value}))

    # ----------------------------------------------------------
    # One cleaner run per request (#330)
    # ----------------------------------------------------------

    def _head_bits(self, html: str) -> dict:
        """Everything the backend head takes from the glass options, plus the options of ``session_info``."""
        info = json.loads(re.search(r'odoo\.__session_info__ = (\{.*?\});\n', html, re.S).group(1))
        return {
            'html': self._html_tag(html),
            'title': re.search(r'<title>.*?</title>', html, re.S).group(0),
            'theme_color': re.search(r'<meta name="theme-color"[^>]*>', html).group(0),
            'apple': re.search(r'<link rel="apple-touch-icon"[^>]*>', html).group(0),
            'preload': re.search(r'<link rel="preload" as="font"[^>]*>', html).group(0),
            'glass': {cid: c['glass'] for cid, c in info['user_companies']['allowed_companies'].items()},
        }

    def test_one_render_runs_the_cleaner_once_and_changes_nothing(self):
        self.company_a.write({'glass_accent_custom_light': '#aabbcc', 'glass_accent_custom_dark': '#334455'})
        clamps = []

        def spy(value, mode):
            clamps.append(value)
            return clamp_accent(value, mode)

        with patch(f'{RES_COMPANY}.clamp_accent', spy):
            memoized = self._head_bits(self._webclient())
        self.assertEqual(clamps.count('#aabbcc'), 1, 'the accent clamp runs once per company for one page render')
        self.assertEqual(clamps.count('#334455'), 1)
        with patch(f'{RES_COMPANY}.glass_request_memo', lambda key, compute: compute()):
            plain = self._head_bits(self._webclient())
        self.assertEqual(memoized, plain)
        self.assertIn('data-glass-variant="clear"', memoized['html'])

    def test_memo_follows_the_options_and_the_company_inside_one_request(self):
        request = MagicMock(cookies={'cids': str(self.company_a.id)})
        ir_http = self.env['ir.http'].with_user(self.user)
        with patch(f'{IR_HTTP}.request', request), patch(f'{RES_COMPANY}.request', request):
            self.assertEqual(ir_http._glass_html_data()['data-glass-variant'], 'clear')
            self.company_a.write({'glass_variant': 'graphite'})  # a write between two renders of the same request
            self.assertEqual(ir_http._glass_html_data()['data-glass-variant'], 'graphite')
            self.assertEqual(self.company_a._glass_client_values()['variant'], 'graphite')
            request.cookies = {'cids': f'{self.company_b.id},{self.company_a.id}'}  # another active company
            self.assertEqual(ir_http._glass_html_data()['data-glass-variant'], 'aurora')
            self.assertEqual(ir_http._glass_font_preload(), ir_http._glass_active_company()._glass_font_preload())
            request.cookies = {'cids': str(self.company_a.id)}
            self.company_a.write({'glass_variant': 'clear'})
            self.assertEqual(ir_http._glass_html_data()['data-glass-variant'], 'clear')

    def test_every_kind_of_option_is_a_new_state_inside_one_request(self):
        changes = {  # one option of each validated kind: selection, size, colour, switch, text, link, PWA colour
            'glass_variant': 'graphite', 'glass_font_size': 15, 'glass_accent_custom_light': '#aabbcc', 'glass_debrand': True,
            'glass_brand_name': 'Memo Brand', 'glass_help_url': 'https://example.com/help', 'glass_pwa_theme_color': '#123456',
        }
        with patch(f'{RES_COMPANY}.request', MagicMock()):
            before = self.company_a._glass_clean()
            for name, value in changes.items():
                with self.subTest(option=name):
                    self.company_a.write({name: value})
                    after = self.company_a._glass_clean()
                    self.assertNotEqual(after[name], before[name])
                    self.assertEqual(after[name], self.company_a._glass_clean_uncached()[name])
                    before = after

    def test_memo_is_scoped_to_one_request(self):
        self.company_a.write({'glass_accent_custom_light': '#aabbcc'})
        clamps = []

        def spy(value, mode):
            clamps.append(value)
            return clamp_accent(value, mode)

        with patch(f'{RES_COMPANY}.clamp_accent', spy):
            for request in (MagicMock(), MagicMock(), None):  # two requests, then none (cron, shell)
                with patch(f'{RES_COMPANY}.request', request):
                    self.company_a._glass_clean()
                    self.company_a._glass_clean()
            self.assertEqual(clamps.count('#aabbcc'), 4, 'one run per request, one per call without a request')
