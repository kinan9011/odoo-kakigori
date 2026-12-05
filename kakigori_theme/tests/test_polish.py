from __future__ import annotations

import base64
import re
from pathlib import Path

from odoo.tests import tagged
from odoo.tests.common import HttpCase, TransactionCase

from odoo.addons.kakigori_theme.models.res_company import GLASS_FIELDS, GLASS_IMAGE_FIELDS
from .common import skip_if_website

MODULE = Path(__file__).parents[1]
AI_MODULE = MODULE.parent / 'kakigori_theme_ai'
SCSS = [*MODULE.glob('static/src/**/*.scss'), *AI_MODULE.glob('static/src/**/*.scss')]
# the words of the old copy (BL-076): British spellings, three names of one thing, the drawer name in Title Case
OLD_COPY = re.compile(r'\bColour\w*|\bSummaris\w*|Theme layout|Theme Settings|Menu position|\bGlass [A-Z]')


def strip_comments(text: str) -> str:
    return re.sub(r'(?m)//.*$', '', re.sub(r'/\*.*?\*/', '', text, flags=re.S))


def ui_strings(path: Path) -> list[str]:
    """The strings a person can read in a source file: `_t()` / `_()` arguments, `string=` / `help=` values, XML text and attributes."""
    text = path.read_text()
    if path.suffix == '.js':
        return [m[1] for m in re.findall(r"_t\(\s*(['\"`])(.*?)\1", text, flags=re.S)]
    if path.suffix == '.py':
        found = [m[1] for m in re.findall(r"(?:string|help)=(['\"])(.*?)\1", text)]
        return found + [m[1] for m in re.findall(r"\b_\(\s*(['\"])(.*?)\1", text)]
    text = re.sub(r'<!--.*?-->', '', text, flags=re.S)
    return re.findall(r'>([^<>]+)<', text) + re.findall(r'(?:string|help|title|placeholder|aria-label|label)="([^"]*)"', text)


@tagged('post_install', '-at_install')
class TestGlassPolishCopy(TransactionCase):
    """W14 (BL-076, BL-077): one vocabulary, US spelling, readable field labels with a help text."""

    def test_no_old_copy_in_any_ui_string(self):
        files = [
            p for root in (MODULE, AI_MODULE) for p in root.rglob('*')
            if p.suffix in ('.js', '.py', '.xml') and 'tests' not in p.parts and 'lib' not in p.parts and p.is_file()
        ]
        self.assertTrue(files)
        for path in files:
            for string in ui_strings(path):
                with self.subTest(path=path.relative_to(MODULE.parent).as_posix(), string=string[:40]):
                    self.assertIsNone(OLD_COPY.search(string), f'old copy in {path.name}: {string[:80]}')

    def test_field_labels_have_no_glass_prefix_and_every_option_has_help(self):
        fields = self.env['res.company'].fields_get(attributes=['string', 'help'])
        names = [*GLASS_FIELDS, *GLASS_IMAGE_FIELDS, 'glass_ai_top', 'glass_ai_search', 'glass_ai_chatter', 'glass_ai_discuss']
        checked = 0
        for name in names:
            if name not in fields:
                continue
            checked += 1
            with self.subTest(field=name):
                self.assertFalse(fields[name]['string'].startswith('Glass '), fields[name]['string'])
                self.assertIsNone(OLD_COPY.search(fields[name]['string']))
                self.assertTrue(fields[name].get('help'), f'{name} has no help')
        self.assertGreater(checked, 40)

    def test_login_background_label_does_not_collide_with_a_look(self):
        labels = dict(self.env['res.company']._fields['glass_login_bg'].selection)
        self.assertEqual(labels['aurora'], 'Soft blobs')
        self.assertEqual(dict(self.env['res.company']._fields['glass_variant'].selection)['aurora'], 'Aurora')


@tagged('post_install', '-at_install')
class TestGlassPolishStyles(TransactionCase):
    """W14 (BL-080, BL-093): content surfaces are near opaque, no literal small radius, no style-attribute selector."""

    def test_no_literal_small_radius_and_no_style_attribute_selector(self):
        for path in SCSS:
            if path.name == 'primary_variables.scss':
                continue
            text = strip_comments(path.read_text())
            for value in re.findall(r'border-radius:\s*(\d+)px', text):
                with self.subTest(path=path.name, radius=value):
                    self.assertLessEqual(int(value), 2, f'literal radius {value}px in {path.name}: use --r-xs / --r-sm')
            with self.subTest(path=path.name, rule='pill'):
                self.assertNotRegex(text, r'border-radius:\s*999px')
            with self.subTest(path=path.name, rule='style'):
                self.assertNotIn('[style', text, f'style attribute selector in {path.name}')

    def test_content_surfaces_are_near_opaque_and_popovers_solid(self):
        text = (MODULE / 'static/src/scss/primary_variables.scss').read_text()
        cards = re.findall(r'"card": "oklch\(([^)]*)\)"', text)
        self.assertEqual(len(cards), 6, 'clear / aurora / graphite x light / dark')
        for value in cards:
            alpha = re.search(r'/\s*([.\d]+)$', value.strip())
            with self.subTest(card=value):
                self.assertTrue(alpha is None or float(alpha.group(1)) >= 0.94, f'--card alpha {alpha and alpha.group(1)}')
        for value in re.findall(r'"pop": "oklch\(([^)]*)\)"', text):
            with self.subTest(pop=value):
                self.assertNotIn('/', value, '--pop is opaque: nothing of the page shows through a popover')

    def test_form_label_column_keeps_its_width(self):
        """Regression (W14 review): a percentage width on the label cell collapsed it to a few pixels beside the chatter."""
        text = strip_comments((MODULE / 'static/src/webclient/views/form.scss').read_text())
        block = text[text.index('.o_td_label'):]
        block = block[:block.index('}')]
        self.assertRegex(block, r'width:\s*130px')
        self.assertNotRegex(block, r'width:[^;]*%')

    def test_new_radius_tokens_exist(self):
        text = (MODULE / 'static/src/scss/primary_variables.scss').read_text()
        self.assertIn('"r-xs": "4px"', text)
        self.assertIn('"r-pill": "999px"', text)


@tagged('post_install', '-at_install')
class TestGlassSettingsEntry(TransactionCase):
    """W14 (BL-078, decision D4): the Kakigori block has six searchable rows with deep links; MuK's block points at it."""

    def test_kakigori_block_rows_and_muk_pointer(self):
        arch = self.env['res.config.settings'].get_view(view_type='form')['arch']
        self.assertEqual(arch.count('title="Kakigori theme"'), 1)
        sections = re.findall(r'<widget[^>]*name="glass_theme_settings"[^>]*>', arch)
        found = {re.search(r'section="(\w+)"', w).group(1) for w in sections if 'section=' in w}
        self.assertLessEqual({'shell', 'features', 'colors', 'fonts', 'branding', 'login', 'pwa'}, found)
        self.assertLessEqual(found, {'shell', 'features', 'colors', 'fonts', 'branding', 'login', 'pwa', 'ai'})  # 'ai': the AI add-on's row
        for label in ('Look', 'Colors', 'Fonts', 'Branding', 'Login page', 'App install'):
            self.assertIn(f'string="{label}"', arch)
        # searchable by what the rows contain
        for word in ('font', 'login', 'accent', 'branding', 'icons'):
            self.assertRegex(arch, rf'(?i)help="[^"]*{word}')
        # the pointer sits in MuK's block, after its own rows
        muk = arch[arch.index('title="Backend Theme"'):]
        self.assertIn('glass_theme_pointer', muk)
        # the Kakigori block follows the Companies block
        self.assertLess(arch.index('companies_setting_container'), arch.index('glass_theme_settings_container'))

    def test_inert_muk_color_rows_are_hidden_and_the_live_rows_are_not(self):
        """kakigori#356: the four menu colors do nothing under Kakigori and are hidden; brand, primary, context colors, background
        image, logo and favicon still work and stay; the pointer stays the first row of MuK's block."""
        from lxml import etree
        root = etree.fromstring(self.env['res.config.settings'].get_view(view_type='form')['arch'])
        block = root.xpath("//block[@id='theme_settings']")[0]

        def hidden(field):
            node = block.xpath(f".//field[@name='{field}']")[0]
            chain = [node]
            while chain[-1] is not block:
                chain.append(chain[-1].getparent())
            return any((item.get('invisible') or '').lower() in ('1', 'true') for item in chain)

        for field in ('theme_color_appsmenu_text', 'theme_color_appbar_text', 'theme_color_appbar_active', 'theme_color_appbar_background'):
            with self.subTest(field=field):
                self.assertTrue(hidden(field), 'inert: nothing in the Kakigori look reads it')
        for field in ('color_brand_light', 'color_primary_light', 'color_info_light', 'color_success_light', 'color_warning_light',
                      'color_danger_light', 'theme_background_image', 'theme_favicon', 'appbar_image'):
            with self.subTest(field=field):
                self.assertFalse(hidden(field), 'still has an effect')
        self.assertEqual(block.xpath('./setting[1]/@id'), ['glass_theme_pointer'])
        self.assertEqual(len(block.xpath(".//setting[@id='glass_theme_pointer']/widget[@name='glass_theme_settings']")), 1)

    def test_muk_web_theme_is_untouched_by_the_pointer(self):
        view = self.env.ref('muk_web_theme.view_res_config_settings_colors_form')
        self.assertNotIn('glass', view.arch_db)


@tagged('post_install', '-at_install')
class TestGlassLoginRefinement(HttpCase):
    """W14 (BL-086, BL-096, BL-097): a labelled error with an icon and aria wiring, a company title, honest labels."""

    def _error_page(self):
        html = self.url_open('/web/login').text
        token = re.search(r'name="csrf_token" value="([^"]+)"', html).group(1)
        return self.url_open('/web/login', data={'login': 'nobody@example.com', 'password': 'wrong', 'csrf_token': token}).text

    def test_error_has_an_icon_an_id_and_both_fields_point_at_it(self):
        html = self._error_page()
        error = re.search(r'<p[^>]*id="o_glass_login_error"[^>]*>(.*?)</p>', html, flags=re.S)
        self.assertIsNotNone(error, 'the error is the glass error')
        self.assertIn('role="alert"', error.group(0))
        self.assertIn('fa-exclamation-circle', error.group(1))
        self.assertEqual(html.count('aria-describedby="o_glass_login_error"'), 2)
        self.assertEqual(html.count('aria-invalid="true"'), 2)

    def test_a_clean_page_has_no_error_wiring_and_honest_labels(self):
        html = self.url_open('/web/login').text
        self.assertNotIn('o_glass_login_error', html)
        self.assertNotIn('aria-invalid', html)
        self.assertIn('Email or username', html)
        self.assertIn('data-glass-busy', html)
        self.assertRegex(html, r'data-glass-label="busy"[^>]*>Signing in…<')

    @skip_if_website
    def test_the_tab_title_names_the_company_or_the_brand(self):
        company = self.env.company
        company.write({'name': 'Acme <Polish> & Sons'})
        self.assertRegex(self.url_open('/web/login').text, r'<title>\s*Acme &lt;Polish&gt; &amp; Sons\s*</title>')
        admin = self.env.ref('base.user_admin')
        company.with_user(admin).glass_save_options({'glass_debrand': True, 'glass_brand_name': 'Frostbyte'})
        self.assertRegex(self.url_open('/web/login').text, r'<title>\s*Frostbyte\s*</title>')


@tagged('post_install', '-at_install')
class TestGlassSidebarLogoFlag(TransactionCase):
    """W14 (BL-089): the placeholder logo MuK seeds is flagged (one boolean) so staff do not see "Your logo" in the sidebar."""

    def _png(self, color):
        import io
        from PIL import Image
        out = io.BytesIO()
        Image.new('RGB', (32, 16), color).save(out, format='PNG')
        return base64.b64encode(out.getvalue())

    def test_flag_follows_the_picture(self):
        company = self.env['res.company'].create({'name': 'Flag Co'})
        self.assertFalse(company._glass_client_values()['has_default_sidebar_logo'], 'no picture is not the placeholder')
        company.appbar_image = self._png((200, 20, 20))
        self.assertFalse(company._glass_client_values()['has_default_sidebar_logo'], 'a real logo is shown to everyone')
        from odoo.tools import file_open
        with file_open('base/static/img/res_company_logo.png', 'rb') as file:
            company.appbar_image = base64.b64encode(file.read())
        self.assertTrue(company._glass_client_values()['has_default_sidebar_logo'])

    def test_only_a_boolean_is_exposed(self):
        company = self.env['res.company'].create({'name': 'Flag Co 2'})
        value = company._glass_client_values()['has_default_sidebar_logo']
        self.assertIsInstance(value, bool)
        self.assertNotIn('appbar_image', company._glass_client_values())

