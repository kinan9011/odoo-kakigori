from __future__ import annotations

import re
from pathlib import Path

from odoo.tests import tagged
from odoo.tests.common import HttpCase

MODULE = Path(__file__).parents[1]
FONTS = MODULE / 'static/fonts/geist'


@tagged('post_install', '-at_install')
class TestGlassAssets(HttpCase):
    """The token layer compiles in the light and in the dark bundle and loads nothing external."""

    def _css(self, cookies: dict | None = None) -> str:
        self.authenticate('admin', 'admin')
        for name, value in (cookies or {}).items():
            self.opener.cookies.set(name, value)
        html = self.url_open('/odoo').text
        hrefs = [h for h in re.findall(r'href="([^"]+\.css[^"]*)"', html) if 'assets_web' in h]
        self.assertTrue(hrefs, 'no web CSS bundle linked')
        css = ''
        for href in hrefs:
            response = self.url_open(href)
            self.assertEqual(response.status_code, 200)
            css += response.text
        return re.sub(r'\s+', '', css)

    def _assert_common(self, css: str) -> None:
        for needle in (
            ':root[data-glass-variant]',
            '[data-glass-variant="aurora"]',
            '[data-glass-variant="graphite"]',
            '[data-glass-accent="ocean"]{--acc-h:255',
            '[data-glass-accent="midnight"]',
            '[data-glass-buttons="pill"]{--btn-r:999px',
            '[data-glass-field="underline"]',
            '[data-glass-font-size="12"]',
            '[data-glass-font-size="16"]',
            '[data-glass-popup-anim="slide-right"]',
            '@font-face',
            'font-display:swap',
            '@media(prefers-reduced-motion:reduce)',
            '@media(prefers-reduced-transparency:reduce)',
            '@supportsnot',
            '--glass-bf:none',
            '.glass-no-blur',
            '@keyframesglass-fade',
            'radial-gradient',
            'body.o_web_client::before',
            '--glass-font:',
            # W2 components
            '.btn-primary{--btn-color:var(--glass-btn-fg)',
            '[data-glass-checkbox="circle"]{--cb-r:50%',
            '[data-glass-radio="segmented"].o_field_radio[role="radiogroup"]',
            '[data-glass-tabs="pills"].nav-tabs',
            '.o_tag.o_tag_color_4',
            '.o_field_statusbar>.o_statusbar_status>.o_arrow_button.o_arrow_button:not(.d-none)',
            '.dropdown-menu{--dropdown-bg:var(--pop)',
            'animation:var(--glass-popup-anim)',
            'font-variant-numeric:tabular-nums',
            'font-size:calc(var(--glass-font-size,13px)/.875)',
            ':focus-visible',
        ):
            self.assertIn(needle, css)
        self.assertNotRegex(css, r'url\(\s*[\'"]?(?:https?:)?//')
        self.assertNotIn('@importurl', css)
        self.assertNotRegex(css, r'@import[\'"]?https?:')

    def test_light_bundle_compiles(self):
        css = self._css()
        self._assert_common(css)
        self.assertIn('--bg:oklch(.972', css.replace('0.972', '.972'))
        self.assertNotIn('--fg:oklch(.96', css.replace('0.96', '.96'))

    def test_dark_bundle_compiles_and_comes_after_light_tokens(self):
        css = self._css({'color_scheme': 'dark'})
        self._assert_common(css)
        light = css.find('--bg:oklch(.972') if '--bg:oklch(.972' in css else css.find('--bg:oklch(0.972')
        dark = css.find('--bg:oklch(.16') if '--bg:oklch(.16' in css else css.find('--bg:oklch(0.16')
        self.assertGreater(light, -1)
        self.assertGreater(dark, light, 'dark tokens must follow the light tokens')

    def test_no_external_references_in_sources(self):
        for path in (MODULE / 'static/src').rglob('*'):
            if path.suffix in {'.scss', '.js', '.xml', '.css'}:
                text = path.read_text()
                with self.subTest(path=path.name):
                    self.assertNotRegex(text, r'https?://|@import\s+url')
        self.assertNotRegex((MODULE / 'templates/webclient.xml').read_text(), r'https?://')

    def test_component_sources_are_safe(self):
        """W2 is static SCSS: no external urls, only static glyph data: URIs, a small !important budget."""
        files = sorted((MODULE / 'static/src/webclient/components').glob('*.scss'))
        self.assertEqual(
            {f.name for f in files}, {'controls.scss', 'indicators.scss', 'navigation.scss', 'overlays.scss', 'type.scss'})
        important = 0
        for path in files + [MODULE / 'static/src/scss/primary_variables.scss', MODULE / 'static/src/webclient/tokens.scss']:
            text = path.read_text()
            with self.subTest(path=path.name):
                for url in re.findall(r'url\(([^)]*)\)', text):
                    self.assertRegex(url.strip('\'" '), r'^(data:image/svg\+xml,%3Csvg|/muk_web_glass_theme/static/)', url)
                self.assertNotRegex(text, r'https?:|//\s*cdn|@import')
                if path in files:  # components never blur by themselves: none, or the --glass-bf token
                    for value in re.findall(r'(?m)^\s*(?:-webkit-)?backdrop-filter:\s*([^;]+);', text):
                        self.assertRegex(value.strip(), r'^(none|var\()', value)
            important += text.count('!important')
        # Bootstrap utilities (.text-bg-*, .bg-*, .rounded-*) are !important; every use is documented in the SCSS.
        self.assertLessEqual(important, 40)
        # a11y: focus stays visible for every control family
        for name, needle in (
            ('controls.scss', ':focus-visible'), ('navigation.scss', ':focus-visible'),
            ('overlays.scss', ':focus-visible'), ('indicators.scss', ':focus-visible'),
        ):
            self.assertIn(needle, (MODULE / 'static/src/webclient/components' / name).read_text(), name)
        controls = (MODULE / 'static/src/webclient/components/controls.scss').read_text()
        self.assertNotRegex(controls, r'outline:\s*(none|0)\s*!important')
        self.assertNotRegex(controls, r'display:\s*none')  # radio segmented hides via opacity, never display:none

    def test_no_new_option_attributes(self):
        """Selectors only use the data-glass-* attributes W1 delivers."""
        from odoo.addons.muk_web_glass_theme.models.res_company import GLASS_FIELDS
        allowed = {f.removeprefix('glass_').replace('_', '-') for f in GLASS_FIELDS} | {'accent'}
        for path in (MODULE / 'static/src').rglob('*.scss'):
            for attr in re.findall(r'data-glass-([a-z-]+)', path.read_text()):
                with self.subTest(path=path.name, attr=attr):
                    self.assertIn(attr, allowed)

    def test_fonts_and_license_are_bundled(self):
        names = {
            'Geist-Regular.woff2', 'Geist-Medium.woff2', 'Geist-SemiBold.woff2', 'Geist-Bold.woff2',
            'GeistMono-Regular.woff2', 'GeistMono-Medium.woff2',
        }
        self.assertEqual({p.name for p in FONTS.glob('*.woff2')}, names)
        for name in names:
            self.assertEqual((FONTS / name).read_bytes()[:4], b'wOF2', name)
        self.assertIn('SIL OPEN FONT LICENSE', (FONTS / 'LICENSE-OFL.txt').read_text())
        scss = (MODULE / 'static/src/scss/fonts.scss').read_text()  # moved out of glass.scss in W4 (shared with the login bundle)
        self.assertEqual(sorted(re.findall(r'geist/([\w-]+\.woff2)', scss)), sorted(names))
