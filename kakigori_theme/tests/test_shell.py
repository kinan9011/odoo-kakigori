from __future__ import annotations

import ast
import re
from pathlib import Path

from odoo.exceptions import AccessError
from odoo.tests import tagged
from odoo.tests.common import HttpCase, TransactionCase, new_test_user
from odoo.tools import mute_logger

MODULE = Path(__file__).parents[1]
SHELL = MODULE / 'static/src/webclient/shell'
SHELL_FILES = sorted(p for p in SHELL.iterdir() if p.suffix in {'.js', '.xml', '.scss'})

# Rendering sinks that would turn a menu / company / user name into markup or code.
FORBIDDEN_SINKS = (
    r't-raw', r't-out', r'markup\(', r'innerHTML', r'outerHTML', r'insertAdjacentHTML',
    r'document\.write', r'\beval\(', r'new Function', r'dangerouslySetInnerHTML', r'xml`',
    r't-on-\w+="[^"]*javascript:',
)


@tagged('post_install', '-at_install')
class TestGlassShellSources(TransactionCase):
    """W3 adds client code only: no sink for names, no network, no new routes, no new models."""

    def test_shell_files_are_the_expected_set(self):
        self.assertEqual(
            {p.name for p in SHELL_FILES},
            {'utils.js', 'shell.js', 'patches.js', 'shell.xml', 'layout.scss', 'header.scss', 'launcher.scss'},
        )

    def test_no_html_sinks_for_names(self):
        for path in SHELL_FILES:
            text = path.read_text()
            for sink in FORBIDDEN_SINKS:
                with self.subTest(path=path.name, sink=sink):
                    self.assertIsNone(re.search(sink, text), f'{sink} found in {path.name}')

    def test_every_template_value_is_escaped_text(self):
        """Names go through t-esc; the only t-att values are numbers, booleans or allowlisted sources."""
        xml = (SHELL / 'shell.xml').read_text()
        self.assertGreater(xml.count('t-esc='), 15)
        for src in re.findall(r't-att-src="([^"]+)"', xml):
            with self.subTest(src=src):
                self.assertRegex(src, r'^(source|iconSrc(\(app\))?|glassIconSrc\(app\)|launcherIcon\((app|recent)\))$')
        for style in re.findall(r't-att-style="([^"]+)"', xml):
            with self.subTest(style=style):
                self.assertRegex(style, r"^'--glass-app-h:' \+ (hue|glassHue|launcherHue)\((app|recent)\)$")

    def test_no_external_urls_or_requests(self):
        for path in SHELL_FILES:
            text = path.read_text()
            with self.subTest(path=path.name):
                self.assertNotRegex(text, r'https?://')
                self.assertNotRegex(text, r'\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\b')
                self.assertNotRegex(text, r'@import|url\(')

    def test_only_existing_rpc_is_used(self):
        """Client RPCs of the shell: own `sidebar_type` write (orm) and core's presence route."""
        js = (SHELL / 'patches.js').read_text()
        self.assertEqual(re.findall(r"orm\.(\w+)\(", js), ['write'])
        self.assertIn("'res.users', [user.userId], { sidebar_type: next }", js)
        # the presence control calls core's existing route, and nothing else
        self.assertEqual(re.findall(r"\brpc\(\s*'([^']+)'", js), ['/mail/set_manual_im_status'])

    def test_module_defines_only_the_two_login_routes(self):
        """W6/W7: the login preview and the manifest are inherited routes; the only new paths are the public background picture and the four fixed PWA pictures."""
        self.assertEqual({p.name for p in (MODULE / 'controllers').glob('*.py')}, {'__init__.py', 'main.py'})
        paths = []
        for path in MODULE.rglob('*.py'):
            if 'tests' in path.parts:
                continue
            tree = ast.parse(path.read_text())
            for node in ast.walk(tree):
                if isinstance(node, ast.Call) and getattr(node.func, 'attr', None) == 'route':
                    paths.append((path.name, [a.value for a in node.args if isinstance(a, ast.Constant)]))
        self.assertEqual(
            sorted(paths),
            [
                ('main.py', []),  # inherited /web/login (W6)
                ('main.py', []),  # inherited /web/manifest.webmanifest (W7)
                ('main.py', ['/web/glass/login_background']),
                ('main.py', ['/web/glass/pwa/<string:slot>']),
            ],
        )

    def test_only_the_bookmark_model_is_new(self):
        """W8 adds exactly one model, ``glass.bookmark`` (owner-only, see test_bookmarks)."""
        models = self.env['ir.model.access'].search([('model_id.model', '=like', 'glass.%')]).model_id.mapped('model')
        # ``glass.ai.*`` belongs to the optional kakigori_theme_ai addon (audit log, system-only read)
        self.assertEqual([m for m in models if not m.startswith('glass.ai.')], ['glass.bookmark'])

    def test_important_budget(self):
        """Only Bootstrap utilities (`d-flex`, `rounded`) need !important."""
        count = sum(p.read_text().count('!important') for p in SHELL_FILES if p.suffix == '.scss')
        self.assertLessEqual(count, 6)

    def test_focus_ring_and_touch_targets_exist(self):
        scss = ''.join(p.read_text() for p in SHELL_FILES if p.suffix == '.scss')
        self.assertGreaterEqual(scss.count(':focus-visible'), 6)
        self.assertNotRegex(scss, r'outline:\s*(none|0)\s*!important')
        self.assertIn('min-height: 40px', scss)
        self.assertIn('prefers-reduced-motion', scss)

    def test_aria_roles_are_declared(self):
        xml = (SHELL / 'shell.xml').read_text()
        for needle in (
            '<nav ', '<attribute name="role">navigation</attribute>', 'role="radiogroup"',
            'role="radio"', 'role="search"', 'aria-current', 'aria-label', 'aria-pressed',
        ):
            with self.subTest(needle=needle):
                self.assertIn(needle, xml)

    def test_manifest_loads_shell_and_depends_on_reused_modules(self):
        manifest = ast.literal_eval((MODULE / '__manifest__.py').read_text())
        self.assertLessEqual({'mail', 'muk_web_theme', 'muk_web_appsbar'}, set(manifest['depends']))
        backend = manifest['assets']['web.assets_backend']
        for pattern in ('static/src/webclient/**/*.js', 'static/src/webclient/**/*.xml'):
            self.assertIn(f'kakigori_theme/{pattern}', backend)


@tagged('post_install', '-at_install')
class TestGlassShellAssets(HttpCase):
    """The shell SCSS compiles in the light and the dark bundle."""

    NEEDLES = (
        '[data-glass-menu="iconbar"]',
        '[data-glass-menu="top"]',
        '[data-glass-topbar="tiles"]',
        '[data-glass-topbar="pill"]',
        '.o_glass_menu_panel',
        '.o_glass_app_strip',
        '.o_glass_launcher_grid',
        '.o_glass_launcher_search',
        '.mk_app_menu.dropdown-menu',
        '--glass-app-h',
        '.o_glass_presence_opt',
        '.o-mail-MessagingMenu',
        '.o_glass_search_btn',
        '.o_glass_sidebar_toggle',
        '--mk-sidebar-width:232px',
        '--mk-sidebar-width:62px',
        '.o-dropdown--menu:has(.o_glass_user_card)',
        'max-height:min(560px,calc(100vh-80px))',
    )

    def _css(self, cookies: dict | None = None) -> str:
        self.authenticate('admin', 'admin')
        for name, value in (cookies or {}).items():
            self.opener.cookies.set(name, value)
        html = self.url_open('/odoo').text
        hrefs = [h for h in re.findall(r'href="([^"]+\.css[^"]*)"', html) if 'assets_web' in h]
        css = ''.join(self.url_open(href).text for href in hrefs)
        return re.sub(r'\s+', '', css)

    def test_shell_css_in_light_and_dark_bundles(self):
        for cookies in ({}, {'color_scheme': 'dark'}):
            css = self._css(cookies)
            for needle in self.NEEDLES:
                with self.subTest(cookies=cookies, needle=needle):
                    self.assertIn(needle, css)
            self.assertNotRegex(css, r'url\(\s*[\'"]?(?:https?:)?//')

    def test_every_layout_is_keyed_on_the_attribute_the_drawer_writes(self):
        """kakigori#360: the drawer sets `data-glass-menu`; the compiled shell CSS of both bundles is keyed on that same attribute, and a
        layout switch never shows the component of the old layout (the strip outside `top`, the panel outside `iconbar`)."""
        guard = (r':root\[data-glass-menu\]:not\(\[data-glass-menu="top"\]\)\.o_glass_app_strip,'
                 r':root\[data-glass-menu\]:not\(\[data-glass-menu="iconbar"\]\)\.o_glass_menu_panel\{display:none;?\}')
        for cookies in ({}, {'color_scheme': 'dark'}):
            css = self._css(cookies)
            for layout in ('sidebar', 'iconbar', 'top'):
                with self.subTest(cookies=cookies, layout=layout):
                    self.assertIn(f'[data-glass-menu="{layout}"]', css)
            with self.subTest(cookies=cookies, rule='guard'):
                self.assertRegex(css, guard)
        options = (MODULE / 'static/src/webclient/drawer/options.js').read_text()
        self.assertIn("menu: 'glassMenu'", options)  # option key -> `<html data-glass-menu>`, written on every preview and after Save
        self.assertIn('shellState.menuLayout = values.menu', options)

    def test_readme_and_developer_notes_say_the_layout_is_live(self):
        """kakigori#360: no "reload is needed" any more; the other open sessions are told the truth (their next page load)."""
        readme = (MODULE / 'README.md').read_text()
        notes = (MODULE / 'doc/developer.rst').read_text()
        self.assertNotRegex(readme, r'(?i)reload is needed')
        self.assertNotRegex(readme, r'(?i)read when the web client starts')
        for text in (readme, ' '.join(notes.split())):
            self.assertRegex(text, r'(?is)menu layout.{0,200}(at once|live).{0,700}next page load')

    def test_page_carries_only_whitelisted_layout_attributes(self):
        self.authenticate('admin', 'admin')
        html = self.url_open('/odoo').text
        self.assertRegex(html, r'data-glass-menu="(sidebar|iconbar|top)"')
        self.assertRegex(html, r'data-glass-topbar="(pill|bar|tiles)"')


@tagged('post_install', '-at_install')
class TestGlassShellAccess(TransactionCase):
    """The shell's only write is the user's own sidebar type; layout options stay system-only and whitelisted."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.user = new_test_user(cls.env, login='glass_w3_user', groups='base.group_user')
        cls.other = new_test_user(cls.env, login='glass_w3_other', groups='base.group_user')

    def test_user_writes_own_sidebar_type(self):
        self.user.with_user(self.user).write({'sidebar_type': 'small'})
        self.assertEqual(self.user.sidebar_type, 'small')
        self.user.with_user(self.user).write({'sidebar_type': 'large'})
        self.assertEqual(self.user.sidebar_type, 'large')

    @mute_logger('odoo.models')
    def test_user_cannot_write_other_users_sidebar_type(self):
        with self.assertRaises(AccessError):
            self.other.with_user(self.user).write({'sidebar_type': 'invisible'})

    @mute_logger('odoo.models')
    def test_user_cannot_write_privilege_fields_next_to_sidebar_type(self):
        for values in ({'login': 'x_glass'}, {'group_ids': [(5, 0, 0)]}, {'company_ids': [(6, 0, [1])]}):
            with self.subTest(values=values), self.assertRaises(AccessError):
                self.user.with_user(self.user).write({'sidebar_type': 'small', **values})

    @mute_logger('odoo.models')
    def test_user_cannot_change_the_menu_layout(self):
        company = self.env.company
        for field, value in (('glass_menu', 'top'), ('glass_topbar', 'tiles')):
            with self.subTest(field=field), self.assertRaises(AccessError):
                company.with_user(self.user).write({field: value})
            with self.subTest(field=field, op='read'), self.assertRaises(AccessError):
                company.with_user(self.user).read([field])

    def test_unvalidated_layout_values_never_reach_the_html(self):
        """A value written with raw SQL (bypassing the constraint) falls back to the defaults."""
        company = self.env.company
        company.flush_recordset()
        self.env.cr.execute(
            'UPDATE res_company SET glass_menu = %s, glass_topbar = %s WHERE id = %s',
            ('x"><script>alert(1)</script>', 'javascript:1', company.id),
        )
        company.invalidate_recordset()
        data = company._glass_html_data()
        self.assertEqual(data['data-glass-menu'], 'sidebar')
        self.assertEqual(data['data-glass-topbar'], 'bar')
        client = company._glass_client_values()
        self.assertEqual((client['menu'], client['topbar']), ('sidebar', 'bar'))
