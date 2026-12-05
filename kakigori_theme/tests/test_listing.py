from __future__ import annotations

import re
import struct
from html.parser import HTMLParser
from pathlib import Path

from odoo.tests import tagged
from odoo.tests.common import TransactionCase
from odoo.modules.module import get_manifest

MODULE = Path(__file__).parents[1]
AI_MODULE = MODULE.parent / 'kakigori_theme_ai'
THEME_PARENT_ICON = MODULE.parent / 'muk_web_theme' / 'static' / 'description' / 'icon.png'
INTERNAL = re.compile(r'\bW\d{1,2}\b|\bBL-\d{3}\b|\.planning|project notes|decision D\d')
INDEXES = {'theme': MODULE / 'static/description/index.html', 'ai': AI_MODULE / 'static/description/index.html'}


def image_size(path: Path) -> tuple[int, int]:
    """Width and height from the file header (PNG and WEBP), no imaging library needed."""
    data = path.read_bytes()[:64]
    if data[:8] == b'\x89PNG\r\n\x1a\n':
        return struct.unpack('>II', data[16:24])
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        if data[12:16] == b'VP8 ':
            w, h = struct.unpack('<HH', data[26:30])
            return w & 0x3FFF, h & 0x3FFF
        if data[12:16] == b'VP8L':
            bits = struct.unpack('<I', data[21:25])[0]
            return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
        if data[12:16] == b'VP8X':
            return (int.from_bytes(data[24:27], 'little') + 1, int.from_bytes(data[27:30], 'little') + 1)
    raise AssertionError(f'unsupported image: {path.name}')


class Page(HTMLParser):
    """The facts of a store page: tags, images (src + alt), links, inline styles and the text."""

    def __init__(self, text: str):
        super().__init__()
        self.tags, self.images, self.links, self.sections, self.text = [], [], [], [], []
        self.attrs = []
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.tags.append(tag)
        self.attrs.extend(a.items())
        if tag == 'img':
            self.images.append((a.get('src', ''), a.get('alt', '')))
            self.sections[-1]['images'] += 1 if self.sections else 0
        if tag == 'a':
            self.links.append(a.get('href', ''))
        if tag == 'section':
            self.sections.append({'title': '', 'images': 0})
        if tag == 'h3' and self.sections:
            self._title = True

    def handle_data(self, data):
        self.text.append(data)
        if getattr(self, '_title', False) and self.sections:
            self.sections[-1]['title'] += data
            self._title = False


def page(key: str) -> Page:
    return Page(INDEXES[key].read_text())


@tagged('post_install', '-at_install')
class TestGlassListing(TransactionCase):
    """Apps store release (BL-108, BL-111..BL-118): assets, store page, manifest copy. Nothing here needs a browser."""

    def test_manifest_images_exist_with_store_sizes(self):
        for module in ('kakigori_theme', 'kakigori_theme_ai'):
            manifest = get_manifest(module)
            self.assertEqual(manifest['images'], ['static/description/banner.png', 'static/description/theme_screenshot.png'], module)
            root = MODULE.parent / module / 'static/description'
            self.assertEqual(image_size(root / 'banner.png'), (880, 440), module)
            self.assertEqual(image_size(root / 'theme_screenshot.png'), (506, 614), module)
            self.assertEqual(image_size(root / 'icon.png'), (512, 512), module)

    def test_icons_are_their_own_and_differ(self):
        """BL-111: neither icon is the parent theme's clip art, and the two addons do not share one."""
        theme = (MODULE / 'static/description/icon.png').read_bytes()
        ai = (AI_MODULE / 'static/description/icon.png').read_bytes()
        self.assertNotEqual(theme, ai)
        if THEME_PARENT_ICON.exists():
            parent = THEME_PARENT_ICON.read_bytes()
            self.assertNotEqual(theme, parent)
            self.assertNotEqual(ai, parent)

    def test_store_icon_is_the_k_mark_and_the_page_says_so(self):
        """kakigori#343: the brand mark is a K (the old F is gone from the icon and its alt text); same size, RGBA."""
        alt = dict(page('theme').images)['icon.png']
        self.assertRegex(alt, r'white K\b')
        self.assertNotRegex(alt, r'white F\b')
        icon = (MODULE / 'static/description/icon.png').read_bytes()
        self.assertEqual(icon[25], 6, 'PNG colour type RGBA')

    def test_no_svg_in_the_listing_folders(self):
        for root in (MODULE, AI_MODULE):
            self.assertEqual(list((root / 'static/description').glob('*.svg')), [])

    def test_store_pages_are_store_safe(self):
        """No script, style element, frame or external address; every image exists and has a text alternative (BL-113, BL-115)."""
        for key, path in INDEXES.items():
            with self.subTest(page=key):
                text = path.read_text()
                facts = page(key)
                self.assertFalse({'script', 'style', 'iframe', 'link', 'object', 'embed', 'form'} & set(facts.tags))
                self.assertIsNone(re.search(r'https?://|(?<![\w.])//|javascript:|(?<!\w)data:', text), 'external or active address')
                self.assertNotIn('text-justify', text)
                self.assertEqual(facts.links, [], 'no links until the publisher details are confirmed')
                for name, value in facts.attrs:
                    self.assertFalse(name.startswith('on'), f'inline handler {name}')
                    if name in ('src', 'href'):
                        self.assertFalse(value.startswith(('/', 'http')), value)
                for src, alt in facts.images:
                    self.assertTrue((path.parent / src).is_file(), f'{src} is missing')
                    self.assertGreaterEqual(len(alt.strip()), 12, f'alt text of {src}')
                    self.assertLess((path.parent / src).stat().st_size, 400_000, src)
                    if src.endswith(('.webp', '.png')) and not src.startswith(('icon', 'banner', 'theme_screenshot')):
                        self.assertGreaterEqual(image_size(path.parent / src)[0], 700, src)

    def test_all_screenshots_of_the_folder_are_used_and_vice_versa(self):
        for key, path in INDEXES.items():
            used = {src for src, _alt in page(key).images}
            files = {f.name for f in path.parent.glob('screenshot_*.webp')}
            self.assertTrue(files <= used, f'{key}: unused {sorted(files - used)}')

    def test_theme_page_content(self):
        text = ' '.join(page('theme').text)
        facts = page('theme')
        self.assertGreaterEqual(len([s for s, _ in facts.images if s.startswith('screenshot_')]), 20)
        for needle in ('Requirements and compatibility', 'Languages: en, de, fr, es, nl, it, pt_BR, ar (', 'Support', 'Optional: Kakigori Glass Theme AI',
                       'Community', 'list_db = False', 'off by default', 'Odoo 19.0', '3 variants', '16 accent', '16 bundled fonts'):
            self.assertIn(needle, text)
        self.assertIn('needs MuK AI Assistant', text)
        self.assertNotIn('Every feature can be switched on or off', text, 'BL-116: only the five extras have a switch')
        self.assertIn('five extras', text)
        sections = [s for s in facts.sections if s['title'] and s['title'] not in ('At a glance',)]
        without = [s['title'] for s in sections if not s['images'] and s['title'] not in (
            'Requirements and compatibility', 'Security and licenses', 'Support', 'Accessibility and performance')]
        self.assertEqual(without, [], 'every feature section has an image')

    def test_ai_page_states_requirements_first(self):
        text = INDEXES['ai'].read_text()
        flat = ' '.join(page('ai').text)
        self.assertGreaterEqual(len([s for s, _ in page('ai').images if s.startswith('screenshot_')]), 4)
        self.assertLess(text.index('Requirements'), text.index('What it adds'))
        self.assertLess(text.index('Requirements'), text.index('screenshot_search.webp'))
        for needle in ('MuK AI Assistant', 'Odoo 19.0', 'API key', 'third party', 'paid', 'Optional', 'Kakigori Glass Theme'):
            self.assertIn(needle, flat)

    def test_badge_contrast(self):
        """BL-115: the grey-blue badge keeps 4.5:1 with white text."""
        for key, path in INDEXES.items():
            for colour in set(re.findall(r'background-color:\s*(#[0-9a-fA-F]{6})', path.read_text())):
                channels = [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]
                lin = [c / 12.92 if c <= .03928 else ((c + .055) / 1.055) ** 2.4 for c in channels]
                luminance = .2126 * lin[0] + .7152 * lin[1] + .0722 * lin[2]
                self.assertGreaterEqual(1.05 / (luminance + .05), 4.5, f'{key} {colour}')

    def test_manifest_copy(self):
        """BL-117: benefit-led summaries, no jargon, no disclaimer wording."""
        theme, ai = get_manifest('kakigori_theme'), get_manifest('kakigori_theme_ai')
        self.assertIn('16 accents', theme['summary'])
        self.assertIn('Odoo 19', theme['summary'])
        self.assertNotIn('adds no security features', theme['description'])
        self.assertIn('does not change access rights', theme['description'])
        self.assertNotIn('touch points', ai['summary'] + ai['description'])
        self.assertIn('MuK AI Assistant', ai['summary'])
        self.assertIn('third-party', ai['description'])
        self.assertEqual(theme['version'], '19.0.1.1.0')
        self.assertEqual(ai['version'], '19.0.1.1.0')

    def test_publisher_fields_are_untouched(self):
        """Publisher fields name this project's author, not MuK IT (MuK stays credited as the dependency in the docs)."""
        for module in ('kakigori_theme', 'kakigori_theme_ai'):
            manifest = get_manifest(module)
            self.assertEqual(manifest['author'], 'kinan9011')
            self.assertEqual(manifest['website'], 'https://github.com/kinan9011/odoo-kakigori')
            self.assertEqual(manifest['contributors'], ['kinan9011'])
            self.assertEqual(manifest['live_test_url'], '')
            for key in ('maintainer', 'support'):
                self.assertNotIn(key, manifest)

    def test_pillow_is_intentionally_not_declared(self):
        """BL-122: Pillow ships with Odoo; declaring `PIL` would be checked as a distribution name."""
        self.assertFalse(get_manifest('kakigori_theme').get('external_dependencies'))

    def test_shipped_docs_have_no_internal_references(self):
        """BL-119, BL-121: no wave code, backlog id, planning path or "project notes" in what a customer reads."""
        files = [
            *MODULE.glob('README.md'), *MODULE.glob('THIRD-PARTY.md'), *MODULE.glob('static/fonts/THIRD-PARTY.md'),
            *MODULE.glob('doc/*.rst'), *AI_MODULE.glob('README.md'), *AI_MODULE.glob('doc/*.rst'),
            *MODULE.glob('__manifest__.py'), *AI_MODULE.glob('__manifest__.py'),
            *MODULE.glob('**/*.xml'), *AI_MODULE.glob('**/*.xml'), *INDEXES.values(),
        ]
        for path in files:
            with self.subTest(file=str(path.relative_to(MODULE.parent))):
                found = INTERNAL.search(path.read_text())
                self.assertIsNone(found, found and path.read_text()[max(found.start() - 40, 0):found.end() + 40])

    def test_readme_is_a_user_guide(self):
        """BL-119, BL-126, BL-128: short, with limitations, the deployment note and the dashboard prerequisite."""
        readme = (MODULE / 'README.md').read_text()
        self.assertLessEqual(len(readme.splitlines()), 120)
        for needle in ('## Limitations', 'limit_req', '/web/glass/', 'rate row', '3 variants', '16 accent templates',
                       '16 bundled fonts', '5 productivity switches', 'Security', 'Performance', 'doc/developer.rst',
                       'Chrome', 'tests across'):
            self.assertIn(needle, readme)
        self.assertTrue((MODULE / 'doc/developer.rst').is_file())
        self.assertIn('max_tokens', (AI_MODULE / 'README.md').read_text())
        self.assertIn('no third-party', (AI_MODULE / 'README.md').read_text())
        self.assertLessEqual(len((AI_MODULE / 'README.md').read_text().splitlines()), 120)

    def test_rst_docs_have_numbered_steps_and_compatibility(self):
        """BL-120, BL-123."""
        for root, title in ((MODULE, 'Kakigori Glass Theme'), (AI_MODULE, 'Kakigori Glass Theme AI')):
            index = (root / 'doc/index.rst').read_text()
            self.assertNotRegex(index, r'you need to:\n\n(?!1\.)')
            self.assertIn('1. ', index)
            self.assertIn('4. Search for', index)
            self.assertIn('Languages: en, de, fr, es, nl, it, pt_BR, ar (', index)
            self.assertNotIn('the design is adjusted accordingly', index)
            changelog = (root / 'doc/changelog.rst').read_text()
            self.assertNotIn('Unreleased', changelog)
            self.assertIn('Compatibility: Odoo 19.0 Community', changelog)
            self.assertIn('`1.1.0`', changelog)
        self.assertIn('keep the AI switches they already store', ' '.join((AI_MODULE / 'doc/changelog.rst').read_text().split()))

    def test_third_party_notices(self):
        """BL-121: the Geist version is named, a notice sits next to LICENSE and Lato keeps its package sentence."""
        fonts = (MODULE / 'static/fonts/THIRD-PARTY.md').read_text()
        self.assertIn('geist@1.9.2', fonts)
        self.assertIn('distributed by the npm packages', fonts)
        self.assertTrue((MODULE / 'THIRD-PARTY.md').is_file())
        self.assertIn('static/fonts/THIRD-PARTY.md', (MODULE / 'THIRD-PARTY.md').read_text())
        self.assertTrue((MODULE / 'LICENSE').is_file())

    def test_no_stylesheet_rule_is_nested_inside_another_root_rule(self):
        """A `:root[...]` block written inside another `:root` rule compiles to `:root :root` and never matches.

        The top menu layout lived in such a block, so its rules were dead and the sidebar stayed visible.
        """
        offenders = []
        for path in [*MODULE.glob('static/src/**/*.scss'), *AI_MODULE.glob('static/src/**/*.scss')]:
            text = re.sub(r'//[^\n]*', '', re.sub(r'/\*.*?\*/', '', path.read_text(), flags=re.S))
            text = re.sub(r'#\{[^}]*\}', 'X', text)
            stack = []
            for match in re.finditer(r'([^{};]*)\{|\}', text):
                if match.group(0) == '}':
                    stack and stack.pop()
                    continue
                selector = match.group(1).strip()
                is_root = selector.startswith(':root') or ', :root' in selector
                if is_root and any(s.startswith(':root') and not s.startswith('@') for s in stack):
                    offenders.append(f'{path.name}: {selector[:60]}')
                stack.append(selector)
        self.assertEqual(offenders, [])

    def test_top_menu_rules_are_scoped_to_the_variant_root(self):
        """The corrected selector is `&[data-glass-menu="top"]` inside the variant block (compiled: one `:root[...][...]`)."""
        layout = (MODULE / 'static/src/webclient/shell/layout.scss').read_text()
        self.assertIn('&[data-glass-menu="top"] {', layout)
        self.assertNotIn('\n    :root[data-glass-menu="top"] {', layout)

    def test_no_template_attribute_renders_the_word_null(self):
        """OWL writes `null` into the attribute (aria-disabled="null" failed Lighthouse's aria-valid-attr-value): use `false`."""
        offenders = []
        for path in [*MODULE.glob('static/src/**/*.xml'), *AI_MODULE.glob('static/src/**/*.xml')]:
            for number, line in enumerate(path.read_text().splitlines(), 1):
                if re.search(r't-att-[\w.-]+="[^"]*(\?\s*null\s*:|:\s*null\s*")', line):
                    offenders.append(f'{path.name}:{number}')
        self.assertEqual(offenders, [])
