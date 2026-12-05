from __future__ import annotations

import re
from pathlib import Path

from odoo.tests import tagged
from odoo.tests.common import BaseCase, HttpCase

MODULE = Path(__file__).parents[1]
SRC = MODULE / 'static/src'
BACKDROP = re.compile(r'(?m)^\s*(?:-webkit-)?backdrop-filter:\s*([^;]+);')
ALLOWED_BACKDROP = re.compile(r'^(none( !important)?|var\(--(glass-bf|scrim-bf|lg-card-bf)\))$')  # #358: the print reset is `none !important`


@tagged('post_install', '-at_install')
class TestGlassFrontendSources(BaseCase):
    """Structure rules of the SCSS sources (W11): tokens only, scoped rules, a form that keeps two columns."""

    def test_backdrop_filter_only_through_tokens(self):
        """Reduced transparency and ``.glass-no-blur`` switch the tokens to ``none``: no literal blur may bypass them."""
        for path in sorted(SRC.rglob('*.scss')):
            for value in BACKDROP.findall(path.read_text()):
                with self.subTest(path=str(path.relative_to(SRC)), value=value):
                    self.assertRegex(value.strip(), ALLOWED_BACKDROP)

    def test_solid_fallbacks_reset_every_blur_token(self):
        text = (SRC / 'scss/fallbacks.scss').read_text()
        for token in ('--glass-bf: none', '--scrim-bf: none', '--blur: 0px'):
            self.assertIn(token, text)
        tokens = (SRC / 'scss/primary_variables.scss').read_text()
        self.assertIn('"scrim-bf": "blur(6px)"', tokens)
        self.assertIn('"scrim": "oklch(', tokens)

    def test_header_and_layout_rules_are_scoped(self):
        """Without the glass attributes on <html> ``var(--pop)`` is empty: every top-level rule sits under ``:root``."""
        for name in ('shell/header.scss', 'shell/layout.scss'):
            lines = (SRC / 'webclient' / name).read_text().split('\n')
            for number, line in enumerate(lines, 1):
                if re.match(r'^[^\s}/@]', line):
                    with self.subTest(file=name, line=number):
                        self.assertTrue(line.startswith(':root'), f'{name}:{number} {line}')
        layout = (SRC / 'webclient/shell/layout.scss').read_text()
        self.assertNotRegex(layout, r'(?m)^    \.o_app_menu_sidebar')

    def test_form_group_gutter_is_not_a_flex_gap(self):
        """A flex ``column-gap`` pushes the second ``col-lg-6`` below the first: the gutter is Bootstrap's."""
        text = (SRC / 'webclient/views/form.scss').read_text()
        self.assertNotRegex(text, r'\.o_group\s*\{\s*column-gap')
        self.assertRegex(text, r'\.o_group\.row\s*\{\s*--bs-gutter-x:\s*40px')

    def test_dashboard_ranges_never_wrap(self):
        text = (SRC / 'webclient/dashboard/dashboard.scss').read_text()
        block = re.search(r'\.o_glass_dash_range\s*\{(.*?)\n    \}', text, re.S).group(1)
        self.assertIn('white-space: nowrap', block)
        self.assertIn('flex: 0 0 auto', block)
        self.assertIn('overflow-x: auto', re.search(r'\.o_glass_dash_ranges\s*\{(.*?)\n    \}', text, re.S).group(1))

    def test_no_assertion_free_tests(self):
        """Every JS and Python test of both glass addons asserts something (the HOOT runners report through the browser)."""
        for root in (MODULE, MODULE.parent / 'kakigori_theme_ai'):
            for path in sorted(root.glob('static/tests/*.test.js')):
                for block in re.split(r'\ntest\(', path.read_text())[1:]:
                    body = re.split(r'\n(?=test\.tags|// ---)', block)[0]
                    with self.subTest(file=path.name, test=body[:60]):
                        self.assertIn('expect(', body)
            for path in sorted(root.glob('tests/test_*.py')):
                if path.name == 'test_js.py':
                    continue
                parts = re.split(r'\n    def (test_\w+)', path.read_text())
                for name, body in zip(parts[1::2], parts[2::2]):
                    body = re.split(r'\n    (?:def |@)', body)[0]
                    with self.subTest(file=path.name, test=name):
                        self.assertRegex(body, r'self\.(assert|fail|_assert|_check)|subTest')


@tagged('post_install', '-at_install')
class TestGlassLoginFallbacks(HttpCase):
    """The login bundle carries the same solid fallbacks as the backend (reduced transparency, no blur, no support)."""

    def test_login_css_has_the_solid_fallbacks_after_the_token_rules(self):
        html = self.url_open('/web/login').text
        hrefs = [h for h in re.findall(r'href="([^"]+\.css[^"]*)"', html) if 'assets_frontend' in h]
        self.assertTrue(hrefs, 'no frontend CSS bundle linked')
        css = ''.join(re.sub(r'\s+', '', self.url_open(href).text) for href in hrefs)
        for needle in ('@media(prefers-reduced-transparency:reduce)', '@supportsnot', '--glass-bf:none', '--scrim-bf:none', '.glass-no-blur'):
            self.assertIn(needle, css)
        self.assertGreater(css.find('@media(prefers-reduced-transparency:reduce)'), css.rfind('[data-glass-login-mode="dark"]'))
