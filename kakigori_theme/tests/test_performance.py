from __future__ import annotations

import ast
import json
import re
from pathlib import Path

from odoo.tests import tagged
from odoo.tests.common import BaseCase, HttpCase

from odoo.addons.kakigori_theme.models.res_company import (
    FONT_FAMILIES,
    FONT_PRELOAD,
    FONT_PRELOAD_URL,
    glass_font_preload,
)
from .common import skip_if_website

MODULE = Path(__file__).resolve().parents[1]
SRC = MODULE / 'static/src'
AI_SRC = MODULE.parent / 'kakigori_theme_ai/static/src'
BACKDROP = re.compile(r'(?m)^\s*backdrop-filter:\s*([^;]+);')
LAZY_BUNDLE = 'kakigori_theme.assets_lazy'
# modules that only the lazy bundle may define (module names as they appear in the compiled bundle)
LAZY_MODULES = (
    '@kakigori_theme/webclient/drawer/theme_drawer',
    '@kakigori_theme/webclient/drawer/options',
    '@kakigori_theme/webclient/dashboard/dashboard',
    '@kakigori_theme/webclient/dashboard/bar_chart',
    '@kakigori_theme/webclient/features/record_preview_panel',
    '@kakigori_theme/webclient/features/print_preview',
    '@kakigori_theme_ai/ai_tab',
    '@kakigori_theme_ai/result_dialog',
)
# the chrome (navigation, header, strip, control panel, statusbar, launcher, login card) may blur, data frames may not
CHROME_BACKDROP_FILES = {
    'webclient/shell/header.scss', 'webclient/shell/launcher.scss',
    'webclient/features/features.scss', 'scss/primary_variables.scss', 'login/login.scss',
}
DATA_FRAME_FILES = (
    'webclient/views/chatter.scss', 'webclient/views/misc.scss', 'webclient/views/settings.scss',
    'webclient/views/discuss.scss', 'webclient/dashboard/dashboard.scss', 'webclient/views/list.scss',
    'webclient/views/kanban.scss', 'webclient/views/calendar.scss', 'webclient/components/navigation.scss',
)


def strip_comments(text: str) -> str:
    return re.sub(r'(?m)//.*$', '', re.sub(r'/\*.*?\*/', '', text, flags=re.S))


def active_blur(path: Path) -> list[str]:
    """Unprefixed ``backdrop-filter`` values of a SCSS file that are not ``none``."""
    return [v.strip() for v in BACKDROP.findall(path.read_text()) if v.strip() not in ('none', 'none !important')]  # #358: the print reset


@tagged('post_install', '-at_install')
class TestGlassBlurScope(BaseCase):
    """BL-104 / BL-107: backdrop-filter only on chrome surfaces, once per surface, never on data frames."""

    def test_data_frames_do_not_blur(self):
        for name in DATA_FRAME_FILES:
            with self.subTest(file=name):
                self.assertEqual(active_blur(SRC / name), [])

    def test_blur_only_in_the_chrome_files(self):
        found = {str(p.relative_to(SRC)) for p in SRC.rglob('*.scss') if active_blur(p)}
        self.assertLessEqual(found, CHROME_BACKDROP_FILES)

    def test_record_preview_panel_is_a_flat_card(self):
        text = (SRC / 'webclient/features/preview_panels.scss').read_text()
        block = re.search(r'\.o_glass_record_preview\s*\{(.*?)\n    \}', text, re.S).group(1)
        self.assertNotIn('backdrop-filter', block)
        self.assertIn('background: var(--card)', block)

    def test_print_scrim_and_tiles_do_not_blur(self):
        """W17 (A2-2, FF-10): the print dialog scrim is flat (the launcher's is), and a Tiles systray button has no blur of its own."""
        self.assertEqual(active_blur(SRC / 'webclient/features/preview_panels.scss'), [])
        header = strip_comments((SRC / 'webclient/shell/header.scss').read_text())
        tiles = header.split(':root[data-glass-topbar="tiles"]', 1)[1].split(':root[data-glass-variant]', 1)[0]
        self.assertNotRegex(tiles, r'(?<!-webkit-)backdrop-filter:\s*var\(')
        # the bar and pill variants keep exactly the blur they had: navbar plain, one blur on the pill container
        pill = header.split(':root[data-glass-topbar="pill"]', 1)[1].split(':root[data-glass-topbar="tiles"]', 1)[0]
        self.assertEqual(len(re.findall(r'(?<!-webkit-)backdrop-filter\s*:\s*var\(--glass-bf\)', pill)), 1)

    def test_statusbar_blur_is_declared_once(self):
        """Core's sticky statusbar got a blur from the mixin (form.scss) and a copy (navigation.scss): one is enough."""
        self.assertIn('glass-surface', (SRC / 'webclient/views/form.scss').read_text().split('.o_form_statusbar', 1)[1][:200])
        self.assertNotIn('backdrop-filter', (SRC / 'webclient/components/navigation.scss').read_text())

    def test_launcher_veil_is_solid(self):
        text = (SRC / 'webclient/shell/launcher.scss').read_text()
        veil = strip_comments(text.split('&::before {', 1)[1].split('}', 1)[0])
        self.assertNotIn('backdrop-filter', veil)
        self.assertIn('color-mix(in oklch, var(--bg) 88%, transparent)', veil)
        # the search pill and the grid panel are chrome and keep their blur
        self.assertEqual(len(active_blur(SRC / 'webclient/shell/launcher.scss')), 2)

    def test_launcher_icons_load_lazily(self):
        xml = (SRC / 'webclient/shell/shell.xml').read_text()
        icons = re.findall(r'<img[^>]*launcherIcon\([^>]*>', xml)
        self.assertEqual(len(icons), 2)
        for tag in icons:
            self.assertIn('loading="lazy"', tag)
            self.assertIn('decoding="async"', tag)

    def test_login_art_has_no_blur_filter(self):
        """BL-106: the aurora blobs are soft gradients; a 100px filter on a full-height layer is not needed."""
        text = (SRC / 'login/login.scss').read_text()
        self.assertNotRegex(text, r'(?m)^\s*filter:\s*blur\(')
        self.assertIn('radial-gradient(circle closest-side', text)


@tagged('post_install', '-at_install')
class TestGlassFontPreload(HttpCase):
    """BL-105: the page head preloads the one font file the first paint of the active family needs."""

    def test_table_matches_the_families_and_the_files(self):
        self.assertEqual(set(FONT_PRELOAD), {key for key, _name in FONT_FAMILIES})
        scss = (SRC / 'scss/fonts.scss').read_text()
        for key, path in FONT_PRELOAD.items():
            with self.subTest(key=key):
                self.assertTrue((MODULE / 'static/fonts' / path).is_file())
                self.assertIn(f'/kakigori_theme/static/fonts/{path}', scss)
                block = next(b for b in re.findall(r'@font-face\s*\{(.*?)\}', scss, re.S) if path in b)
                self.assertRegex(block, r'font-weight:\s*(400|\d+ \d+);')
                ranges = re.search(r'unicode-range:\s*([^;]+);', block)
                self.assertTrue(not ranges or 'U+0000-00FF' in ranges.group(1), 'the latin face, not latin-ext')
                self.assertIn('font-display: swap', block)

    def test_preload_is_never_an_extra_subset_or_italic(self):
        """#357: the subsets and italics added later are lazy; the head preloads the latin normal file of the family only."""
        scss = (SRC / 'scss/fonts.scss').read_text()
        for key, path in FONT_PRELOAD.items():
            with self.subTest(key=key):
                self.assertNotRegex(path.rsplit('/', 1)[-1], r'italic|cyrillic|greek|vietnamese|latin-ext')
                block = next(b for b in re.findall(r'@font-face\s*\{(.*?)\}', scss, re.S) if path in b)
                self.assertIn('font-style: normal', block)
                ranges = re.search(r'unicode-range:\s*([^;]+);', block)
                self.assertTrue(not ranges or ranges.group(1).startswith('U+0000-00FF'), 'the latin range')

    def test_unknown_keys_fall_back_to_the_default_family(self):
        default = FONT_PRELOAD_URL + FONT_PRELOAD['geist']
        for bad in (None, '', 'comic_sans', '../../etc/passwd', 'inter"><script>', 7, ['inter'], {'inter': 1}):
            with self.subTest(key=bad):
                self.assertEqual(glass_font_preload(bad), default)
        self.assertEqual(glass_font_preload('inter'), FONT_PRELOAD_URL + FONT_PRELOAD['inter'])

    @staticmethod
    def _preloads(html: str) -> list[str]:
        # core preloads FontAwesome on the login page as well: only this addon's files count
        return [t for t in re.findall(r'<link[^>]*rel="preload"[^>]*as="font"[^>]*>', html) if '/kakigori_theme/' in t]

    def test_backend_head_preloads_the_active_family(self):
        self.authenticate('admin', 'admin')
        for key in ('geist', 'inter', 'lato'):
            self.env.company.glass_font_family = key
            self.env.flush_all()
            tags = self._preloads(self.url_open('/odoo').text)
            self.assertEqual(len(tags), 1, tags)
            self.assertIn(f'href="{FONT_PRELOAD_URL}{FONT_PRELOAD[key]}"', tags[0])
            self.assertIn('crossorigin="anonymous"', tags[0])
            self.assertIn('type="font/woff2"', tags[0])
            self.assertNotRegex(tags[0], r'href="(?:https?:)?//')
            self.assertEqual(self.url_open(re.search(r'href="([^"]+)"', tags[0]).group(1)).status_code, 200)

    @skip_if_website
    def test_login_head_preloads_the_chosen_family_for_the_public(self):
        self.env.company.glass_font_family = 'manrope'
        self.env.flush_all()
        html = self.url_open('/web/login').text
        tags = self._preloads(html)
        self.assertEqual(len(tags), 1, tags)
        self.assertIn(f'href="{FONT_PRELOAD_URL}{FONT_PRELOAD["manrope"]}"', tags[0])
        self.assertIn('data-glass-font-family="manrope"', html)


@tagged('post_install', '-at_install')
class TestGlassLazyBundle(HttpCase):
    """BL-105: the drawer, dashboard, previews and AI dialogs are not in the first-paint bundles."""

    @staticmethod
    def _defines(js: str, name: str) -> bool:
        """The bundle defines the module ``name`` (quotes are single in readable bundles, double once minified)."""
        return re.search(r'define\(\s*[\'"]' + re.escape(name) + r'[\'"]', js) is not None

    def _main_assets(self) -> tuple[str, str]:
        self.authenticate('admin', 'admin')
        html = self.url_open('/odoo').text
        js = css = ''
        for href in re.findall(r'(?:src|href)="(/web/assets/[^"]+\.(?:js|css))"', html):
            if 'assets_web_print' in href:
                continue
            body = self.url_open(href).text
            if href.endswith('.js'):
                js += body
            else:
                css += body
        self.assertTrue(js and css)
        return js, re.sub(r'\s+', '', css)

    def _lazy_assets(self) -> tuple[str, str]:
        response = self.url_open(f'/web/bundle/{LAZY_BUNDLE}')
        self.assertEqual(response.status_code, 200)
        files = response.json()
        self.assertTrue(files)
        js = css = ''
        for entry in files:
            self.assertTrue(entry['src'].startswith('/web/assets/'), entry)  # same origin only
            body = self.url_open(entry['src']).text
            if entry['type'] == 'script':
                js += body
            else:
                css += body
        return js, re.sub(r'\s+', '', css)

    def test_first_paint_bundle_has_the_entry_points_only(self):
        js, css = self._main_assets()
        for name in ('@kakigori_theme/core/lazy', '@kakigori_theme/webclient/drawer/drawer_service',
                     '@kakigori_theme/webclient/dashboard/dashboard_action',
                     '@kakigori_theme/webclient/features/print_handler',
                     '@kakigori_theme/webclient/features/record_preview'):
            with self.subTest(main=name):
                self.assertTrue(self._defines(js, name), name)
        for name in LAZY_MODULES:
            with self.subTest(lazy=name):
                self.assertFalse(self._defines(js, name), name)
        for selector in ('.o_glass_drawer_save', '.o_glass_dash_hero', '.o_glass_pv_open', '.o_glass_print_dialog'):
            with self.subTest(css=selector):
                self.assertNotIn(selector, css)
        # the pill of the list row and the chrome stay in the first-paint CSS
        self.assertIn('.o_glass_preview_pill', css)
        self.assertIn('.o_glass_menu_panel', css)

    def test_lazy_bundle_holds_the_moved_code_and_styles(self):
        js, css = self._lazy_assets()
        for name in LAZY_MODULES:
            with self.subTest(lazy=name):
                self.assertTrue(self._defines(js, name), name)
        self.assertIn('lazy_components', js)
        for selector in ('.o_glass_drawer_save', '.o_glass_dash_hero', '.o_glass_pv_open', '.o_glass_print_dialog'):
            with self.subTest(css=selector):
                self.assertIn(selector, css)
        self.assertNotRegex(css, r'url\(\s*[\'"]?(?:https?:)?//')

    def test_lazy_bundle_is_the_same_public_surface_as_the_main_bundle(self):
        """The route is core's; the files are static assets with no data in them, whoever asks."""
        self.authenticate(None, None)
        response = self.url_open(f'/web/bundle/{LAZY_BUNDLE}')
        self.assertEqual(response.status_code, 200)
        for entry in response.json():
            self.assertEqual(self.url_open(entry['src']).status_code, 200)

    def test_manifests_keep_the_two_lists_in_step(self):
        """Every file of the lazy bundle is removed from the main bundle (and the other way round)."""
        manifest = ast.literal_eval((MODULE / '__manifest__.py').read_text())
        assets = manifest['assets']
        lazy_files = [p for p in assets[LAZY_BUNDLE] if isinstance(p, str) and p.startswith('kakigori_theme/')]
        removed = [p[1].replace('*', '') for p in assets['web.assets_backend'] if isinstance(p, tuple) and p[0] == 'remove']
        for path in lazy_files:
            with self.subTest(path=path):
                self.assertTrue(any(path.startswith(r) or path == r for r in removed), path)
        for path in lazy_files:
            if path.endswith(('.js', '.xml')):
                self.assertIn(path, assets['web.assets_unit_tests'], 'unit tests need the lazy code too')
        self.assertEqual(json.dumps(sorted(set(lazy_files))), json.dumps(sorted(lazy_files)), 'no duplicates')
