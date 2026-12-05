from __future__ import annotations

import re
from pathlib import Path

from odoo.tests import tagged
from odoo.tests.common import HttpCase, TransactionCase
from .common import skip_if_website

MODULE = Path(__file__).parents[1]
VIEWS = MODULE / 'static/src/webclient/views'
LOGIN = MODULE / 'static/src/login/login.scss'
VIEW_FILES = {
    'bridge.scss', 'calendar.scss', 'chatter.scss', 'control_panel.scss', 'discuss.scss',
    'form.scss', 'kanban.scss', 'list.scss', 'misc.scss', 'settings.scss',
    'chatter_position.js', 'chatter_position.xml',  # W12 (BL-041): the one component of this folder
    'form_errors.js',  # W14 (BL-084): the text of the invalid-fields toast
    'empty_search.js', 'empty_search.xml',  # W14 (BL-103): the empty state of a search that matched nothing
    'dialogs.js', 'dialogs.xml',  # W17: the confirm button of a destructive confirmation is the danger button
}
# Blurred chrome surfaces per file (the performance budget: never on repeated rows / cards / messages).
BLUR_LAYERS = {
    # W15 (BL-104): the chatter aside, Discuss sidebar, search panel and settings tab are data frames now (flat --card)
    'bridge.scss': 0, 'calendar.scss': 0, 'chatter.scss': 0, 'control_panel.scss': 1, 'discuss.scss': 0,
    'form.scss': 1, 'kanban.scss': 0, 'list.scss': 0, 'misc.scss': 0, 'settings.scss': 0,
}
# CSS that could read or exfiltrate record data, load code or leave the origin.
FORBIDDEN = (r'attr\(', r'url\(', r'https?:', r'@import', r'expression\(', r'behavior\s*:', r'javascript:', r'-moz-binding')


def strip_comments(text: str) -> str:
    return re.sub(r'(?m)//.*$', '', re.sub(r'/\*.*?\*/', '', text, flags=re.S))


@tagged('post_install', '-at_install')
class TestGlassViewSources(TransactionCase):
    """W4 is CSS only: no data reads, no external references, a small blur and !important budget."""

    def test_view_file_set_is_pinned(self):
        self.assertEqual({p.name for p in VIEWS.iterdir()}, VIEW_FILES)
        self.assertNotRegex((VIEWS / 'chatter_position.js').read_text(), r'localStorage|innerHTML|fetch\(|https?://')

    def test_no_data_leaks_or_external_references(self):
        for path in [*VIEWS.glob('*.scss'), LOGIN]:
            text = strip_comments(path.read_text())
            for pattern in FORBIDDEN:
                with self.subTest(path=path.name, pattern=pattern):
                    self.assertIsNone(re.search(pattern, text), f'{pattern} found in {path.name}')

    def test_no_new_dom_attributes(self):
        """Views only use the existing option attributes; no attribute selector can match record content."""
        for path in [*VIEWS.glob('*.scss'), LOGIN]:
            text = strip_comments(path.read_text())
            for attr in re.findall(r'\[([a-zA-Z_:-]+)[~|^$*]?=', text):
                with self.subTest(path=path.name, attr=attr):
                    # W14 adds state attributes that are plain ARIA (set by the page's own templates, never by record data)
                    self.assertTrue(
                        attr.startswith('data-glass-') or attr in ('aria-busy', 'aria-invalid'),
                        f'attribute selector [{attr}] in {path.name}',
                    )

    def test_blur_layers_are_chrome_only(self):
        for path in VIEWS.glob('*.scss'):
            text = strip_comments(path.read_text())
            layers = len(re.findall(r'(?<!-webkit-)backdrop-filter\s*:', text)) + text.count('@include glass-surface')
            with self.subTest(path=path.name):
                self.assertEqual(layers, BLUR_LAYERS[path.name])
        # repeated items never blur, whatever the file
        for path in VIEWS.glob('*.scss'):
            text = strip_comments(path.read_text())
            for block in re.findall(r'([^{}]*)\{([^{}]*)\}', text):
                selector, body = block
                if re.search(r'o_data_row|o_kanban_record|o_kanban_group\b|o-mail-Message\b|o_setting_box|o-mail-Activity\b', selector) \
                        and 'backdrop-filter' in body:
                    self.fail(f'repeated item blurs in {path.name}: {selector.strip()}')

    def test_important_budget(self):
        count = sum(
            strip_comments(p.read_text()).count('!important') for p in [*VIEWS.glob('*.scss'), LOGIN]
        )
        # Bootstrap / mail / core utilities carry !important (and one inline style): every use is commented in the SCSS.
        # W12 (BL-038): +4 in chatter.scss, each against a core utility (.overflow-x-auto, .my-2, .me-1, .pe-2).
        # W13 (BL-048, BL-051): +3 in login.scss, each against a Bootstrap utility (.text-muted, .border-top, .border-end).
        # W17: +4, each against an !important utility and commented in the SCSS: the lead ribbon (.bg-success, 2) and the chatter
        # header tools (`.text-action`: colour and hover, 2).
        self.assertLessEqual(count, 32, count)

    def test_focus_is_never_removed(self):
        for path in VIEWS.glob('*.scss'):
            text = strip_comments(path.read_text())
            with self.subTest(path=path.name):
                self.assertNotRegex(text, r'outline\s*:\s*(none|0)')
                self.assertNotRegex(text, r'display\s*:\s*none')  # nothing is hidden: danger / required cues stay

    def test_dangerous_state_cues_are_tinted_not_hidden(self):
        bridge = (VIEWS / 'bridge.scss').read_text()
        self.assertIn('.o_field_invalid', bridge)
        self.assertIn('var(--bad)', bridge)

    def test_no_color_literals_in_views(self):
        """Colors come from tokens so light / dark / variants / accents all apply."""
        for path in VIEWS.glob('*.scss'):
            text = strip_comments(path.read_text())
            with self.subTest(path=path.name):
                self.assertNotRegex(text, r'#[0-9a-fA-F]{3,8}\b')
                self.assertNotRegex(text, r'\brgba?\(')


@tagged('post_install', '-at_install')
class TestGlassViewBundles(HttpCase):
    """The compiled backend bundles (light and dark) carry the view layer."""

    def _css(self, cookies: dict | None = None) -> str:
        self.authenticate('admin', 'admin')
        for name, value in (cookies or {}).items():
            self.opener.cookies.set(name, value)
        html = self.url_open('/odoo').text
        hrefs = [h for h in re.findall(r'href="([^"]+\.css[^"]*)"', html) if 'assets_web' in h]
        self.assertTrue(hrefs)
        css = ''.join(self.url_open(h).text for h in hrefs)
        return re.sub(r'\s+', '', css)

    NEEDLES = (
        '--bs-body-color:var(--fg)',
        '--bs-border-color:var(--border-strong)',
        '--mail-Composer-bg:var(--solid)',
        '.o_data_row{height:40px',
        '--KanbanGroup-width:300px',
        'padding:28px32px',
        '.o-mail-Form-chatter.o-aside:not(.o-isInFormSheetBg)',
        '.o-mail-Form-chatter.o-isInFormSheetBg',
        '--settings__tab-bg:transparent',
        '.o_calendar_container{',
        '--fc-now-indicator-color:var(--bad)',
        '.o_search_panel{',
        'font-family:var(--glass-font-mono)',
    )

    def _assert_needles(self, css):
        for needle in self.NEEDLES:
            with self.subTest(needle=needle):
                self.assertIn(needle, css)
        self.assertNotRegex(css, r'url\(\s*[\'"]?(?:https?:)?//')

    def test_light_bundle_has_view_layer(self):
        self._assert_needles(self._css())

    def test_dark_bundle_has_view_layer(self):
        self._assert_needles(self._css({'color_scheme': 'dark'}))


@tagged('post_install', '-at_install')
class TestGlassLogin(HttpCase):
    """Login base card: a literal attribute, a scoped frontend stylesheet, core behaviour untouched."""

    def _login_page(self):
        response = self.url_open('/web/login')
        self.assertEqual(response.status_code, 200)
        return response.text

    @skip_if_website
    def test_login_template_reads_only_validated_values(self):
        html = self._login_page()
        root = re.search(r'<html[^>]*>', html).group(0)
        attrs = dict(re.findall(r'(data-glass-[a-z-]+)="([^"]*)"', root))
        self.assertEqual(
            attrs,
            {
                'data-glass-variant': 'clear',
                'data-glass-accent': 'ocean',
                'data-glass-font-family': 'geist',
                'data-glass-login-design': 'card',
                'data-glass-login-bg': 'aurora',
                'data-glass-login-mode': 'light',
            },
        )
        view = self.env.ref('kakigori_theme.login_layout')
        self.assertEqual(view.inherit_id.key, 'web.login_layout')
        for forbidden in ('t-raw', 't-html', 'sudo', 'markup', 'Markup', 'safe'):
            self.assertNotIn(forbidden, view.arch_db, forbidden)

    def test_login_layout_extensions_survive_website_replace(self):
        """`website.login_layout` (priority 20) replaces the whole `t-call` of `web.login_layout`: an extension applied
        after it, that targets the replaced markup, fails view validation on a database with `website`."""
        views = self.env['ir.ui.view'].search(
            [('inherit_id.key', '=', 'web.login_layout'), ('key', '=like', 'kakigori_theme.%')]
        )
        self.assertTrue(views)
        self.assertFalse(views.filtered(lambda view: view.priority > 20), views.mapped('key'))

    @skip_if_website
    def test_login_stylesheet_is_scoped_and_local(self):
        html = self._login_page()
        hrefs = [h for h in re.findall(r'href="([^"]+\.css[^"]*)"', html) if 'assets_frontend' in h]
        self.assertTrue(hrefs, 'no frontend CSS bundle linked on the login page')
        css = re.sub(r'\s+', '', ''.join(self.url_open(h).text for h in hrefs))
        for needle in (
            ':root[data-glass-variant].o_database_list',
            'max-width:100%!important',
            '@font-face',
        ):
            self.assertIn(needle, css)
        self.assertNotRegex(css, r'url\(\s*[\'"]?(?:https?:)?//')
        # website / portal pages never get the attribute: every glass rule is scoped to it
        self.assertNotIn('body.o_web_client::before', css)

    def test_failed_login_does_not_reveal_user_existence(self):
        def attempt(login):
            html = self._login_page()
            token = re.search(r'name="csrf_token" value="([^"]+)"', html).group(1)
            response = self.url_open('/web/login', data={'login': login, 'password': 'wrong-password', 'csrf_token': token})
            error = re.search(r'alert alert-danger[^>]*>\s*([^<]+?)\s*<', response.text)
            return response.status_code, error and error.group(1)

        known = attempt('admin')
        unknown = attempt('nobody-does-not-exist@example.com')
        self.assertEqual(known, unknown)
        self.assertIsNotNone(known[1])
