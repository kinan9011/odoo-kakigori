from __future__ import annotations

import re
from pathlib import Path

from odoo.tests import tagged
from odoo.tests.common import BaseCase, HttpCase, new_test_user
from .common import skip_if_website

SRC = Path(__file__).parents[1] / 'static/src'
AI_SRC = Path(__file__).parents[2] / 'kakigori_theme_ai/static/src'
TEMPLATES = Path(__file__).parents[1] / 'templates'


@tagged('post_install', '-at_install')
class TestGlassA11yDocument(HttpCase):
    """W13: ``<html lang>`` (BL-058), pinch zoom (BL-059) and the login markup (BL-049, BL-050)."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.user = new_test_user(cls.env, login='glass_a11y', password='glass_a11y', groups='base.group_user')
        cls.env['res.users.settings']._find_or_create_for_user(cls.user)

    def _html_tag(self, html: str) -> str:
        return re.search(r'<html[^>]*>', html).group(0)

    def _webclient(self) -> str:
        self.authenticate('glass_a11y', 'glass_a11y')
        response = self.url_open('/odoo')
        self.assertEqual(response.status_code, 200)
        return response.text

    # ---- BL-058 ----------------------------------------------------------

    def test_backend_html_has_a_lang(self):
        tag = self._html_tag(self._webclient())
        self.assertRegex(tag, r'\slang="en-US"')
        self.assertIn('data-glass-variant=', tag)  # the glass attributes are still there

    def test_login_html_has_a_lang(self):
        tag = self._html_tag(self.url_open('/web/login').text)
        self.assertRegex(tag, r'\slang="[a-z]{2,3}(-[A-Za-z0-9]{2,4})?"')

    def test_lang_codes_become_valid_tags(self):
        """sr@latin and es_419 style Odoo codes are turned into BCP 47; the language of the request reaches the attribute."""
        ir_http = self.env['ir.http']
        for code, expected in (
            ('en_US', 'en-US'), ('de_DE', 'de-DE'), ('pt_BR', 'pt-BR'), ('es_419', 'es-419'), ('sr@latin', 'sr'),
            ('zh_CN', 'zh-CN'), ('fr', 'fr'), ('sr@Cyrl', 'sr'),
        ):
            with self.subTest(code=code):
                self.assertEqual(ir_http._glass_lang_tag(code), expected)
        self.assertEqual(ir_http.with_context(lang='en_US')._glass_lang_data()['lang'], 'en-US')

    def test_malicious_lang_is_omitted(self):
        """Negative: a value that is not a language tag never becomes an attribute (it would be escaped as well)."""
        ir_http = self.env['ir.http']
        for code in ('en_US" onload="alert(1)', '"><script>', 'EN_us', 'e', 'en_US_evil_x', 'x' * 40, '<b>', 'en US', '', None, 5, ['en']):
            with self.subTest(code=code):
                self.assertIsNone(ir_http._glass_lang_tag(code))
        for code in ('"><script>', 'xx_XX', 'en_US" onload="x'):  # the ORM refuses codes of languages that are not installed
            with self.subTest(env=code):
                self.assertNotIn('lang', ir_http.with_context(lang=code)._glass_lang_data())

    def test_a_lang_set_by_another_template_is_kept(self):
        self.assertEqual(self.env['ir.http']._glass_lang_data({'lang': 'xx', 'style': 'a'}), {'lang': 'xx', 'style': 'a'})

    # ---- BL-059 ----------------------------------------------------------

    def test_viewport_allows_pinch_zoom(self):
        html = self._webclient()
        viewport = re.search(r'<meta name="viewport" content="([^"]*)"', html).group(1)
        self.assertEqual(viewport, 'width=device-width, initial-scale=1')
        self.assertNotIn('user-scalable', html)

    # ---- BL-049 / BL-050 ---------------------------------------------------

    def test_login_reset_password_has_no_tabindex(self):
        """DOM order is the tab order: no positive tabindex anywhere on the login card."""
        html = self.url_open('/web/login').text
        card = html[html.index('oe_login_form'):]
        self.assertNotRegex(card, r'tabindex="[1-9]')

    @skip_if_website
    def test_login_has_the_skip_link_target(self):
        html = self.url_open('/web/login').text
        self.assertRegex(html, r'<div[^>]*\bid="wrap"[^>]*class="container|<div[^>]*class="container[^"]*"[^>]*\bid="wrap"')

    def test_login_password_toggle_is_named_and_pressed(self):
        html = self.url_open('/web/login').text
        button = re.search(r'<button[^>]*o_show_password[^>]*>', html).group(0)
        self.assertIn('aria-label="Show password"', button)
        self.assertIn('aria-pressed="false"', button)
        # W17 (FB-2): the two states are translatable text nodes (custom data-* attributes are never translated)
        self.assertRegex(html, r'data-glass-label="show"[^>]*>Show password<')
        self.assertRegex(html, r'data-glass-label="hide"[^>]*>Hide password<')
        self.assertNotIn('data-glass-show', html)
        self.assertNotIn('data-glass-hide', html)


class TestGlassA11ySources(BaseCase):
    """Source scans of the W13 markup and scripts (browser behaviour is covered by the HOOT suite and the live matrix)."""

    def test_login_script_builds_no_markup_and_makes_no_request(self):
        text = (SRC / 'login/login_a11y.js').read_text()
        for forbidden in ('innerHTML', 'outerHTML', 'insertAdjacentHTML', 'fetch(', 'XMLHttpRequest', 'rpc(', 'eval(', 'document.write'):
            self.assertNotIn(forbidden, text)
        self.assertIn('data-glass-label', text)
        self.assertNotIn('dataset.glassHide', text)

    def test_login_assets_load_the_script_and_forced_colors_in_both_bundles(self):
        manifest = (Path(__file__).parents[1] / '__manifest__.py').read_text()
        frontend = manifest.split("'web.assets_frontend': [", 1)[1].split(']', 1)[0]
        backend = manifest.split("'web.assets_backend': [", 1)[1].split(']', 1)[0]
        self.assertIn('static/src/login/login_a11y.js', frontend)
        self.assertIn('static/src/scss/forced_colors.scss', frontend)
        self.assertIn('static/src/scss/forced_colors.scss', backend)
        self.assertIn("'auth_signup'", manifest)

    def test_no_menu_roles_in_glass_templates(self):
        """BL-066: the glass navigation is a list of links / buttons, not an ARIA menu without the menu keyboard model."""
        xml = (SRC / 'webclient/shell/shell.xml').read_text()
        for role in ('role="menu"', 'role="menubar"', 'role="menuitem"'):
            self.assertNotIn(role, xml)
        self.assertIn('remove="menuitem"', xml)  # the muk sidebar links lose the role core gives them

    def test_toggles_flip_state_or_name_never_both(self):
        """BL-067: the sidebar toggle keeps its changing name and no state attribute; the dark toggle keeps a stable name."""
        xml = (SRC / 'webclient/shell/shell.xml').read_text()
        sidebar = re.search(r'<button type="button" class="o_glass_sidebar_toggle".*?>', xml, re.S).group(0)
        self.assertNotIn('aria-expanded', sidebar)
        self.assertNotIn('aria-label', sidebar)
        dark = re.search(r'<t t-name="kakigori_theme.DarkToggle">.*?</t>', xml, re.S).group(0)
        self.assertIn('aria-pressed', dark)
        js = (SRC / 'webclient/shell/patches.js').read_text()
        self.assertIn("return _t('Dark mode');", js)

    def test_drawer_is_modal_and_tabs_control_one_panel(self):
        xml = (SRC / 'webclient/drawer/theme_drawer.xml').read_text()
        self.assertIn('aria-modal="true"', xml)
        self.assertNotIn('isModal', xml)
        self.assertIn("t-att-aria-controls=\"state.tab === tab.id ? 'o_glass_panel_' + tab.id : false\"", xml)

    def test_chart_has_a_data_table_and_is_hidden_from_assistive_tech(self):
        xml = (SRC / 'webclient/dashboard/dashboard.xml').read_text()
        chart = xml.split('kakigori_theme.BarChart', 1)[1].split('kakigori_theme.DashboardKpi', 1)[0]
        self.assertIn('aria-hidden="true"', chart)
        self.assertNotIn('role="img"', chart)
        self.assertIn('<table class="o_glass_chart_table visually-hidden">', chart)
        self.assertIn('<main class="o_glass_dashboard"', xml)

    def test_touch_target_block_is_44px(self):
        scss = (SRC / 'webclient/a11y/a11y.scss').read_text()
        block = scss.split('@media (pointer: coarse), (max-width: #{glass-bp-max("md")}) {', 1)[1]
        self.assertIn('min-height: 44px;', block)
        self.assertIn('min-width: 44px;', block)
        self.assertIn('unquote("max(16px, 1em)")', block)
        for selector in ('.o_glass_dash_range', '.o_glass_drawer_close', '.o_main_navbar .o_menu_toggle', '.o_control_panel .btn'):
            self.assertIn(selector, block)
        # W7 (#336): the AI chip's touch floor lives in the AI addon, which the core theme does not name
        ai_block = (AI_SRC / 'a11y.scss').read_text().split('@media (pointer: coarse), (max-width: #{glass-bp-max("md")}) {', 1)[1]
        self.assertIn('.o_glass_ai_chip', ai_block)
        self.assertIn('min-height: 44px !important;', ai_block)

    def test_touch_floor_reaches_every_primary_control_family(self):
        """W17 (A2-1): status bar actions, shell panel / strip / presence items, launcher recents and kanban header buttons."""
        scss = (SRC / 'webclient/a11y/a11y.scss').read_text()
        block = scss.split('@media (pointer: coarse), (max-width: #{glass-bp-max("md")}) {', 1)[1]
        floor = block.split('min-height: 44px !important;', 1)[0]
        for selector in (
            '.o_form_statusbar .o_statusbar_buttons .btn', '.o_glass_panel_item', '.o_glass_strip_item',
            '.o_glass_presence_opt', '.o_glass_recent_app > a', '.o_kanban_header .o_kanban_config .btn',
        ):
            with self.subTest(selector=selector):
                self.assertIn(selector, floor)

    def test_shell_floors_win_by_specificity_not_important(self):
        """W7 (#336): the shell / navbar floors outrank header.scss and layout.scss with `body.o_web_client`, only core-fighting floors keep !important."""
        scss = (SRC / 'webclient/a11y/a11y.scss').read_text()
        block = scss.split('@media (pointer: coarse), (max-width: #{glass-bp-max("md")}) {', 1)[1]
        shell = block.split('body.o_web_client {', 1)[1].split('}', 1)[0]
        self.assertNotIn('!important', shell)
        for selector in ('.o_main_navbar .o_menu_toggle', '.o_glass_sidebar_toggle', '.o_glass_search_btn', '.o_glass_panel_item'):
            self.assertIn(selector, shell)
        important = block.split('min-height: 44px !important;', 1)[0].split('}', 1)[1]
        for selector in ('.o_control_panel .btn:not(.o_searchview_facet_label)', '.o_cp_searchview .o_searchview'):
            self.assertIn(selector, important)
        for selector in ('.o_main_navbar', '.o_glass_sidebar_toggle'):
            self.assertNotIn(selector, important)

    def test_core_scss_names_no_class_of_another_addon(self):
        """W7 (#336): the core theme knows nothing about the AI addon or MuK AI: their classes are styled in kakigori_theme_ai."""
        prefixes = ('o_glass_ai', 'mk_ai', 'mk_icon_ai')
        for path in sorted(SRC.rglob('*')):
            if path.suffix in ('.scss', '.css'):
                text = path.read_text()
                for prefix in prefixes:
                    with self.subTest(path=str(path.relative_to(SRC)), prefix=prefix):
                        self.assertNotIn(prefix, text)
        ai = (AI_SRC / 'a11y.scss').read_text()
        for needle in ('.o_glass_ai_button', '.o_glass_ai_chip', '.o_glass_ai_summarise', '.mk_ai_systray_btn .mk_icon_ai', 'ButtonText',
                       '@media (forced-colors: active)', '.o-mail-Chatter-topbar .o_glass_ai_summarise.text-action'):
            with self.subTest(needle=needle):
                self.assertIn(needle, ai)

    def test_a11y_inherits_are_attribute_only_with_constant_strings(self):
        xml = re.sub(r'<!--.*?-->', '', (SRC / 'webclient/a11y/a11y.xml').read_text(), flags=re.S)
        self.assertNotIn('t-raw', xml)
        self.assertNotIn('t-out', xml)
        self.assertNotIn('markup(', xml)
        js = (SRC / 'webclient/a11y/a11y.js').read_text()
        for forbidden in ('innerHTML', 'outerHTML', 'insertAdjacentHTML', 'eval(', 'fetch('):
            self.assertNotIn(forbidden, js)

    def test_field_and_list_cell_focus_use_the_shared_ring(self):
        """BL-047: fields draw --focus-ring on :focus-visible (accent border on every focus); list cells an accent outline."""
        controls = (SRC / 'webclient/components/controls.scss').read_text()
        self.assertRegex(controls, r'&:focus-visible \{\s*@include glass-focus-ring\(1px\);')
        self.assertNotIn('box-shadow: 0 0 0 3px var(--acc-soft)', controls)  # the old 12 % halo recipe
        listing = (SRC / 'webclient/views/list.scss').read_text()
        self.assertIn('.o_keyboard_navigation td:has(:focus-visible)', listing)
        self.assertRegex(listing, r'outline: 2px solid var\(--acc\);\s*outline-offset: -2px;')

    def test_login_dark_seams_and_touch_rules(self):
        """BL-048 / BL-051: stock Bootstrap colours are remapped on the card, touch gets 48px fields with 16px text."""
        scss = (SRC / 'login/login.scss').read_text()
        for needle in ('.card-body .text-muted', '.list-group-item', '.alert-danger', 'var(--bad-s)', '@media (max-width: #{glass-bp-max("sm")}), (pointer: coarse)',
                       'min-height: 48px;', 'font-size: 16px;', 'min-height: 44px;', '@include glass-focus-ring'):
            with self.subTest(needle=needle):
                self.assertIn(needle, scss)

    def test_mail_and_facet_contrast_overrides_use_tokens(self):
        """BL-052 / BL-053 / BL-057: link, muted-with-opacity, composer send, facet chip and star edge come from the tokens."""
        scss = (SRC / 'webclient/a11y/a11y.scss').read_text()
        for needle in ('--link-color: var(--acc);', '.o-mail-DateSection span', '.o-mail-Composer-send:not(:disabled)',
                       'background-color: var(--acc-soft) !important', 'color: var(--control-edge);', '.o_stat_value *'):
            with self.subTest(needle=needle):
                self.assertIn(needle, scss)
        self.assertNotRegex(re.sub(r'//.*', '', scss), r'#[0-9a-fA-F]{3,8}\b|rgba?\(')

    def test_a11y_script_repairs_only_with_constant_labels(self):
        """BL-062: every label the observer sets is a _t() constant; it never reads page text into an attribute."""
        js = (SRC / 'webclient/a11y/a11y.js').read_text()
        labels = re.findall(r"setAttribute\('aria-label', ([^)]*\))\)", js)
        self.assertGreaterEqual(len(labels), 8)
        for label in labels:
            self.assertRegex(label, r"^(_t\('[^']+'\)|input\.closest\('thead'\) \? _t\('[^']+'\) : _t\('[^']+'\)|name)$")
        self.assertIn("registry.category('services').add('glass_a11y'", js)
        self.assertIn('requestAnimationFrame', js)  # one repair per frame, not per mutation
