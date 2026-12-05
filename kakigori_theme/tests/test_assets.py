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
                    self.assertRegex(url.strip('\'" '), r'^(data:image/svg\+xml,%3Csvg|/kakigori_theme/static/)', url)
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
        from odoo.addons.kakigori_theme.models.res_company import GLASS_FIELDS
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


@tagged('post_install', '-at_install')
class TestGlassScssCompiled(HttpCase):
    """W7 (#335 - #337): the SCSS refactors, checked on the compiled bundles (what the browser gets, not the source text)."""

    def _compile(self, name: str) -> str:
        bundle = self.env['ir.qweb']._get_asset_bundle(name, css=True, js=False, debug_assets=True)
        css = bundle.preprocess_css()
        self.assertFalse(bundle.css_errors, bundle.css_errors)
        return re.sub(r'\s+', ' ', css)

    def _declarations(self, css: str, selector: str) -> str:
        """All declarations of the compiled rules whose selector list contains ``selector`` (an exact entry)."""
        found = []
        for head, body in re.findall(r'([^{}]+)\{([^{}]*)\}', css):
            if selector in [part.strip() for part in head.split(',')]:
                found.append(body)
        self.assertTrue(found, f'{selector} is not in the compiled CSS')
        return ' '.join(found)

    def test_converted_focus_sites_draw_the_recipe(self):
        """#335: each former ad-hoc outline compiles to the recipe: transparent outline + --focus-ring, at the old offset."""
        backend = self._compile('web.assets_web')
        lazy = self._compile('kakigori_theme.assets_lazy')
        root = ':root[data-glass-variant] '
        sites = (  # (bundle, selector, outline-offset); the recipe's default offset is 2px
            (lazy, root + '.o_glass_dash_viewall:focus-visible', '2px'),
            (lazy, root + '.o_glass_dash_retry:focus-visible', '2px'),
            (lazy, root + '.o_glass_dash_range:focus-visible', '1px'),
            (lazy, root + '.o_glass_dash_row:focus-visible', '-2px'),
            (lazy, root + '.o_glass_record_preview .o_glass_pv_close:focus-visible', '2px'),
            (lazy, root + '.o_glass_print_dialog .o_glass_print_btn:focus-visible', '1px'),
            (backend, root + '.o_glass_preview_pill:focus-visible', '2px'),
            (backend, root + '.o_glass_line_search:focus-within', '1px'),
            (backend, root + '.o_glass_bm_row .o_glass_bm_remove:focus-visible', '2px'),
            (backend, root + '.o_glass_chatter_pos:focus-visible', '2px'),
        )
        for css, selector, offset in sites:
            with self.subTest(selector=selector):
                body = self._declarations(css, selector)
                self.assertIn('outline: 2px solid transparent', body)
                self.assertIn(f'outline-offset: {offset}', body)
                self.assertIn('box-shadow: var(--focus-ring)', body)
                self.assertNotIn('solid var(--acc)', body)

    def test_forced_colors_outline_and_glyph_are_in_both_bundles(self):
        """#335: the forced-colors focus outline and the check glyph survive in the backend and the login bundle."""
        glyph = (  # byte for byte what the hand-copied URI was
            '--form-check-bg-image: url(data:image/svg+xml,%3Csvg%20xmlns=%27http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%27%20viewBox=%270%200%2020%2020%27%3E'
            '%3Cpath%20fill=%27none%27%20stroke=%27%23fff%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%20stroke-width=%273%27'
            '%20d=%27m6%2010%203%203%206-6%27/%3E%3C/svg%3E);'
        )
        for name in ('web.assets_web', 'web.assets_frontend'):
            css = self._compile(name)
            with self.subTest(bundle=name):
                self.assertRegex(css, r'@media \(forced-colors: active\) ?\{ ?:root\[data-glass-variant\] :focus-visible ?\{ ?outline: 2px solid Highlight;')
                self.assertIn(glyph, css)

    def test_ai_rules_come_with_the_ai_addon_and_after_the_core_theme(self):
        """#336: the AI controls' touch / forced-colors rules are compiled iff kakigori_theme_ai is installed, after every core file."""
        backend = self._compile('web.assets_web')
        login = self._compile('web.assets_frontend')
        installed = bool(self.env['ir.module.module'].search_count([('name', '=', 'kakigori_theme_ai'), ('state', '=', 'installed')]))
        moved = ('.o_glass_ai_button, :root[data-glass-variant] .o_glass_ai_chip', '.mk_ai_systray_btn .mk_icon_ai{forced-color-adjust: none')
        for needle in moved:
            with self.subTest(needle=needle, ai_installed=installed):
                self.assertEqual(needle in backend, installed)
        self.assertNotIn('mk_icon_ai', login)  # the login page has no AI controls
        self.assertNotIn('o_glass_ai', login)
        if installed:
            core_last = backend.index('/kakigori_theme/static/src/webclient/views/settings.scss')
            moved_at = backend.index('/kakigori_theme_ai/static/src/a11y.scss')
            self.assertGreater(moved_at, core_last)
            self.assertLess(moved_at, backend.index('/kakigori_theme_ai/static/src/ai.scss'))

    def test_ai_forced_colors_declarations_have_their_values(self):
        """#336: in the AI addon's forced-colors block the chip / button border and the MuK AI icon carry system colours (ButtonText), not just any value."""
        if not self.env['ir.module.module'].search_count([('name', '=', 'kakigori_theme_ai'), ('state', '=', 'installed')]):
            self.skipTest('kakigori_theme_ai is not installed')
        css = self._compile('web.assets_web')
        own = css.split('/* /kakigori_theme_ai/static/src/a11y.scss */', 1)[1].split('/* /kakigori_theme_ai/static/src/ai.scss */', 1)[0]
        forced = own.split('@media (forced-colors: active)', 1)[1]
        root = ':root[data-glass-variant] '
        for selector, expected in (
            (root + '.o_glass_ai_chip', ('border: 1px solid ButtonText;',)),
            (root + '.o_glass_ai_button', ('border: 1px solid ButtonText;',)),
            (root + '.mk_ai_systray_btn .mk_icon_ai', ('forced-color-adjust: none;', 'background-color: ButtonText;')),
        ):
            body = ' ' + self._declarations(forced, selector)
            for declaration in expected:
                with self.subTest(selector=selector, declaration=declaration):
                    self.assertIn(' ' + declaration, body)

    # ---- #337: design tokens ----------------------------------------------------------------------------------------

    def _scss_sources(self) -> dict:
        roots = (MODULE / 'static/src', MODULE.parent / 'kakigori_theme_ai/static/src')
        return {str(p.relative_to(MODULE.parent)): p.read_text() for root in roots for p in sorted(root.rglob('*.scss'))}

    def test_radius_calcs_left_are_off_the_scale(self):
        """#337: a radius that sits on the scale uses its token; only the off-scale steps (-3, -5, -6px) stay hand written."""
        sources = self._scss_sources()
        left = set()
        for name, text in sources.items():
            if name.endswith('primary_variables.scss'):
                continue
            left |= set(re.findall(r'calc\(var\(--r\) ([-+] \d+px)\)', text))
        self.assertEqual(left, {'- 3px', '- 5px', '- 6px'})
        scale = sources['kakigori_theme/static/src/scss/primary_variables.scss']
        for token, calc in (('r-inner', '- 2px'), ('r-sm', '- 4px'), ('r-pop', '+ 2px'), ('r-lg', '+ 4px'), ('r-side', '+ 6px'), ('r-xl', '+ 8px')):
            self.assertIn(f'"{token}": "calc(var(--r) {calc})"', scale)

    def test_type_scale_keeps_the_text_size_factor(self):
        """#337: --fs-xs .. --fs-xl are calc(Npx * var(--fz)) (so the text size option scales them) and replace those sizes everywhere."""
        sources = self._scss_sources()
        scale = sources['kakigori_theme/static/src/scss/primary_variables.scss']
        for token, px in (('xs', 11), ('sm', 12), ('md', 13), ('lg', 14), ('xl', 16)):
            self.assertIn(f'"fs-{token}": "calc({px}px * var(--fz))"', scale)
        for name, text in sources.items():  # the AI addon's own ai.scss is not part of this pass
            if name.startswith('kakigori_theme/') and not name.endswith('primary_variables.scss'):
                with self.subTest(path=name):
                    self.assertNotRegex(text, r'font-size:\s*calc\((11|12|13|14|16)px \* var\(--fz\)\)')

    def test_token_loops_and_ring_are_defined_once(self):
        """#337: the accent template loop and the --focus-ring value are mixins used by the backend and the login page; no unused --dash."""
        sources = self._scss_sources()
        variables = sources['kakigori_theme/static/src/scss/primary_variables.scss']
        self.assertIn('@mixin glass-accent-template-tokens', variables)
        self.assertIn('@mixin glass-focus-ring-token', variables)
        self.assertNotIn('"dash": "var(--acc)"', variables)  # both modes set --dash, the common default was never in effect
        for name in ('kakigori_theme/static/src/webclient/tokens.scss', 'kakigori_theme/static/src/login/login.scss'):
            with self.subTest(path=name):
                self.assertIn('@include glass-accent-template-tokens;', sources[name])
                self.assertIn('@include glass-focus-ring-token;', sources[name])
        for name, text in sources.items():
            if not name.endswith('primary_variables.scss'):
                self.assertNotIn('in $glass-accent-templates', text, name)
                self.assertNotRegex(text, r'--focus-ring:', name)

    def test_width_queries_use_the_breakpoint_map(self):
        """#337: no raw px in a width media query; Bootstrap's own mixins (same md edge) are the other accepted form."""
        sources = self._scss_sources()
        variables = sources['kakigori_theme/static/src/scss/primary_variables.scss']
        for name in ('sm', 'md', 'dash-wide', 'nav', 'drawer-wide'):
            self.assertIn(f'"{name}": ', variables)
        for name, text in sources.items():
            with self.subTest(path=name):
                self.assertNotRegex(text, r'@media[^{]*\((min|max)-width:\s*[\d.]+px')

    def test_compiled_tokens_and_breakpoints(self):
        """#337 on the compiled bundles: the tokens exist in backend and login, the media queries compile to the map's edges."""
        backend = self._compile('web.assets_web')
        login = self._compile('web.assets_frontend')
        lazy = self._compile('kakigori_theme.assets_lazy')
        for name, css in (('backend', backend), ('login', login)):
            for declaration in (
                '--r-inner: calc(var(--r) - 2px)', '--r-xl: calc(var(--r) + 8px)', '--fs-xs: calc(11px * var(--fz))',
                '--fs-sm: calc(12px * var(--fz))', '--fs-md: calc(13px * var(--fz))', '--fs-lg: calc(14px * var(--fz))',
                '--fs-xl: calc(16px * var(--fz))', '--focus-ring: 0 0 0 2px var(--bg), 0 0 0 4px var(--acc)',
            ):
                with self.subTest(bundle=name, declaration=declaration):
                    self.assertIn(declaration, css)
            self.assertNotIn('--dash: var(--acc)', css)
        self.assertIn('--fz: calc(15 / 13)', backend)  # the factor the scale multiplies, set by the text size option
        login_own = login.split('/* /kakigori_theme/static/src/login/login.scss */', 1)[1].split('/* /kakigori_theme/static/src/scss/fallbacks.scss */', 1)[0]
        for query in ('@media (max-width: 575.98px), (pointer: coarse)', '@media (max-width: 767.98px)'):
            self.assertIn(query, login_own)
        self.assertNotIn('576px', login_own)
        self.assertIn('@media (max-width: 1099.98px)', backend)
        for query in ('@media (max-width: 575.98px)', '@media (max-width: 899.98px)', '@media (min-width: 900px)', '@media (min-width: 1280px)'):
            self.assertIn(query, lazy)


def _specificity(selector: str) -> tuple[int, int]:
    """(ids, classes + attributes + pseudo-classes) of one compound selector; elements and pseudo-elements do not matter here."""
    bare = re.sub(r'\[[^\]]*\]', '[]', selector)
    pseudo_elements = len(re.findall(r'::[\w-]+', bare))
    return (
        len(re.findall(r'#[\w-]+', bare)),
        len(re.findall(r'\.[\w-]+|\[\]|:[\w-]+', bare)) - pseudo_elements,
    )


def _split_media(css: str, prefix: str) -> tuple[list[str], str]:
    """The bodies of every ``prefix { ... }`` group of ``css`` (braces matched) and what is left outside them."""
    groups, rest, i = [], '', 0
    while (start := css.find(prefix, i)) >= 0:
        rest += css[i:start]
        depth, end = 0, css.index('{', start)
        while True:
            depth += (css[end] == '{') - (css[end] == '}')
            end += 1
            if not depth:
                break
        groups.append(css[css.index('{', start) + 1:end - 1])
        i = end
    return groups, rest + css[i:]


@tagged('post_install', '-at_install')
class TestGlassPrintStyles(HttpCase):
    """#358: one ``@media print`` block flattens the glass chrome of a plain browser print, light and dark."""

    def _compile(self, name: str) -> str:
        bundle = self.env['ir.qweb']._get_asset_bundle(name, css=True, js=False, debug_assets=True)
        css = bundle.preprocess_css()
        self.assertFalse(bundle.css_errors, bundle.css_errors)
        return re.sub(r'\s+', ' ', css)

    def test_print_block_flattens_both_bundles(self):
        sheet = (MODULE / 'static/src/webclient/glass.scss').read_text()
        self.assertIn('body.o_web_client::before {', sheet, 'the blob layer the print block hides')
        for name in ('web.assets_web', 'web.assets_web_dark'):
            with self.subTest(bundle=name):
                css = self._compile(name)
                groups, _outside = _split_media(css, '@media print')
                ours = [g for g in groups if 'data-glass-variant' in g]  # core and Bootstrap have print groups of their own
                self.assertEqual(len(ours), 1, 'one @media print group of the glass theme')
                block = ours[0]
                for declaration in (
                    'box-shadow: none !important', 'text-shadow: none !important',
                    'backdrop-filter: none !important', '-webkit-backdrop-filter: none !important',
                    '--glass-bf: none', '--blob-o: 0', '--glass: var(--solid)', '--card: var(--solid)', '--pop: var(--solid)',
                ):
                    self.assertIn(declaration, block)
                self.assertRegex(block, r':root\[data-glass-variant\] body\.o_web_client::before ?\{ ?display: none')
                # same specificity as the variants' translucent --glass: the solid surfaces must come after them
                self.assertGreater(block.rindex('--glass: var(--solid)'), block.rindex('--glass: oklch('))
                self.assertRegex(block, r'\*::before, :root\[data-glass-variant\] \*::after ?\{')

    def test_print_tokens_win_over_the_dark_tokens(self):
        """The cascade the dark-mode print relies on: higher specificity than every glass token rule, not source order."""
        light_fg, dark_fg = 'oklch(.22 .012 265)', 'oklch(.96 .004 265)'
        for name in ('web.assets_web', 'web.assets_web_dark'):
            with self.subTest(bundle=name):
                groups, outside = _split_media(self._compile(name), '@media print')
                for at_rule in ('@media', '@supports'):  # the solid fallbacks live in their own conditions and say so with .glass-no-blur
                    outside = _split_media(outside, at_rule)[1]
                outside = re.sub(r'/\*.*?\*/', '', outside)  # the per-file markers of the debug bundle
                block = next(g for g in groups if 'data-glass-variant' in g)
                printed = {head.strip(): body for head, body in re.findall(r'([^{}]+)\{([^{}]*)\}', block) if f'--fg: {light_fg}' in body}
                self.assertTrue(printed, 'the print block re-points --fg to the light palette')
                self.assertIn(':root:root[data-glass-variant]', printed)
                print_spec = min(_specificity(s) for head in printed for s in head.split(','))
                tokens = [
                    (head.strip(), body) for head, body in re.findall(r'([^{}]+)\{([^{}]*)\}', outside)
                    if 'data-glass-variant' in head and 'glass-no-blur' not in head and re.search(r'--(fg|bg|glass|card|pop|blob-o):', body)
                ]
                self.assertTrue(tokens)
                if name.endswith('_dark'):
                    self.assertTrue(any(f'--fg: {dark_fg}' in body for _head, body in tokens), 'the dark token rule is in the bundle')
                for head, _body in tokens:
                    for selector in head.split(','):
                        self.assertLess(_specificity(selector), print_spec, f'{selector.strip()} must lose to the print tokens')

    def test_print_block_source_keeps_important_inside_and_the_dialog_alone(self):
        source = (MODULE / 'static/src/webclient/print.scss').read_text()
        code = re.sub(r'//[^\n]*', '', source)
        self.assertEqual(len(re.findall(r'@media print\s*\{', code)), 1)
        inside, outside = _split_media(code, '@media print')
        self.assertIn('!important', inside[0])
        self.assertNotIn('!important', outside)
        self.assertNotIn('o_glass_print', code, 'the record print preview dialog is not restyled by the print block')
        lazy = self._compile('kakigori_theme.assets_lazy')
        self.assertFalse([g for g in _split_media(lazy, '@media print')[0] if 'data-glass-variant' in g], 'the lazy bundle (print dialog) has no print rules')
