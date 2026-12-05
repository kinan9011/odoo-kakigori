from __future__ import annotations

import base64
import io
import re
from pathlib import Path

import polib
from PIL import Image

from odoo.exceptions import AccessError, ValidationError
from odoo.tests import tagged
from odoo.tests.common import TransactionCase, new_test_user

from odoo.addons.kakigori_theme import tools
from odoo.addons.kakigori_theme.models.res_company import GLASS_DEFAULTS

MODULE = Path(__file__).parents[1]
PLACEHOLDER = re.compile(r'%\(\w+\)[sd]|%[sd]|%%|\{\w+\}')
CTX = {'no_reset_password': True, 'mail_notrack': True, 'mail_create_nosubscribe': True}


def read(path: Path) -> polib.POFile:
    return polib.pofile(str(path))


def png(size: int) -> str:
    out = io.BytesIO()
    Image.new('RGB', (size, size), (30, 90, 200)).save(out, 'PNG')
    return base64.b64encode(out.getvalue()).decode()


# Language code (the file name) -> (Odoo language, Plural-Forms). A new i18n/<code>.po joins this list, or the tests fail.
LANGUAGES = {
    'de': ('de_DE', 'nplurals=2; plural=(n != 1);'),
    'fr': ('fr_FR', 'nplurals=2; plural=(n > 1);'),
    'es': ('es_ES', 'nplurals=2; plural=(n != 1);'),
    'nl': ('nl_NL', 'nplurals=2; plural=(n != 1);'),
    'it': ('it_IT', 'nplurals=2; plural=(n != 1);'),
    'pt_BR': ('pt_BR', 'nplurals=2; plural=(n > 1);'),
    'ar': ('ar_001', 'nplurals=6; plural=n==0 ? 0 : n==1 ? 1 : n==2 ? 2 : n%100>=3 && n%100<=10 ? 3 : n%100>=11 ? 4 : 5;'),
}
# Control, non-breaking, tatweel and bidi characters: invisible in an editor, so a file must never carry them.
HIDDEN_CHARS = re.compile(r'[\x00-\x08\x0b-\x1f\xa0\u202f\u0640\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]')


def check_catalogs(test, folder: Path, module: str):
    """Every i18n/*.po of an addon is a listed language, every listed language has a file, each one passes check_catalog."""
    test.assertEqual({path.stem for path in folder.glob('*.po')}, set(LANGUAGES), f'{module}: i18n/*.po and LANGUAGES differ')
    checked = []
    for lang in LANGUAGES:
        with test.subTest(module=module, lang=lang):
            check_catalog(test, folder / f'{module}.pot', folder / f'{lang}.po', module)
            checked.append(lang)
    return checked


def check_catalog(test, pot_path: Path, po_path: Path, module: str):
    """Shared by both addons: the template is complete and each translation is a safe, finished one."""
    pot, po = read(pot_path), read(po_path)
    lang = po_path.stem
    test.assertIn(lang, LANGUAGES, f'{po_path.name} is not in LANGUAGES')
    test.assertEqual(po.metadata.get('Language'), lang)
    test.assertEqual(po.metadata.get('Plural-Forms'), LANGUAGES[lang][1])
    test.assertIn('charset=UTF-8', po.metadata.get('Content-Type', ''))
    template = {entry.msgid for entry in pot}
    translated = {entry.msgid: entry for entry in po}
    test.assertEqual(template, set(translated), f'{lang}.po and the template list the same terms')
    test.assertEqual(len(po), len(pot), 'a term appears twice')
    test.assertEqual(po.percent_translated(), 100)
    for entry in po:
        with test.subTest(term=entry.msgid[:60]):
            test.assertNotIn('fuzzy', entry.flags)
            test.assertTrue(entry.msgstr.strip(), 'untranslated')
            test.assertEqual(sorted(PLACEHOLDER.findall(entry.msgid)), sorted(PLACEHOLDER.findall(entry.msgstr)), 'placeholders differ')
            test.assertEqual(entry.msgid.startswith(' '), entry.msgstr.startswith(' '))
            test.assertEqual(entry.msgid.endswith(' '), entry.msgstr.endswith(' '))
            for char in '<>':
                if char not in entry.msgid:
                    test.assertNotIn(char, entry.msgstr, 'a translation must not add markup')
            test.assertFalse(HIDDEN_CHARS.search(entry.msgstr), 'control, bidi or non-breaking character')
            test.assertIn(f'module: {module}', entry.comment)
    return pot, po


@tagged('post_install', '-at_install')
class TestGlassI18n(TransactionCase):
    """Apps store release (BL-110, BL-124, decision D3): a template, a reviewed German file, translatable corners."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.env['res.lang']._activate_lang('de_DE')
        cls.env['ir.module.module']._load_module_terms(['kakigori_theme'], ['de_DE'], overwrite=True)
        cls.po = read(MODULE / 'i18n/de.po')
        cls.de = {entry.msgid: entry.msgstr for entry in cls.po}
        cls.company = cls.env.company

    def test_template_covers_python_xml_and_javascript_terms(self):
        pot = read(MODULE / 'i18n/kakigori_theme.pot')
        by_id = {e.msgid: e for e in pot}
        self.assertGreaterEqual(len(pot), 400)
        for term in ('Android icon', 'Android adaptive icon', 'iPhone and iPad icon', 'iPhone start screen',  # BL-124: slot labels
                     'Show password', 'Skip to content', 'Dark mode', 'Look', 'Features', 'Identity', 'Clear filters',
                     'Kakigori overview', 'Nothing due: you are all caught up.', 'No activity yet', 'Hide password', 'Signing in…', 'Check these fields: %s', 'Unfollow', 'Reset your password',
                     'Email or username'):
            self.assertIn(term, by_id, term)
        places = ' '.join(f'{path}' for entry in pot for path, _line in entry.occurrences)
        self.assertIn('static/src/', places)
        self.assertIn('.js', places)
        self.assertIn('.xml', places)
        self.assertIn('model:ir.model.fields', places)
        self.assertIn('model_terms:ir.ui.view', places)

    def test_code_expressions_in_owl_templates_are_not_extracted(self):
        """kakigori#318: `sessionTitle` is a getter of the component, it must never reach the translators."""
        from odoo.tools.translate import babel_extract_qweb
        with open(MODULE / 'static/src/webclient/branding/branding.xml', 'rb') as handle:
            terms = {term for _line, _func, term, _comments in babel_extract_qweb(handle, [], [], {})}
        self.assertNotIn('sessionTitle', terms)
        for catalog in ('kakigori_theme.pot', 'de.po'):
            self.assertNotIn('sessionTitle', {entry.msgid for entry in read(MODULE / 'i18n' / catalog)}, catalog)

    def test_german_file_is_complete_and_safe(self):
        pot, po = check_catalog(self, MODULE / 'i18n/kakigori_theme.pot', MODULE / 'i18n/de.po', 'kakigori_theme')
        self.assertGreaterEqual(len(po), 400)
        self.assertEqual(len(po), len(pot))

    def test_every_catalog_is_complete_and_safe(self):
        """kakigori#347: every language of the list passes the same checks in both addons, and no file is left out."""
        self.assertCountEqual(check_catalogs(self, MODULE / 'i18n', 'kakigori_theme'), LANGUAGES)
        self.assertCountEqual(check_catalogs(self, MODULE.parent / 'kakigori_theme_ai/i18n', 'kakigori_theme_ai'), LANGUAGES)

    def test_plural_forms_are_valid_and_use_every_form(self):
        """kakigori#347: each Plural-Forms rule compiles and gives every form of nplurals (the Arabic rule has six)."""
        import gettext
        for lang, (_odoo_lang, header) in LANGUAGES.items():
            with self.subTest(lang=lang):
                count, expression = re.fullmatch(r'nplurals=(\d+); plural=(.+);', header).groups()
                rule = gettext.c2py(expression)
                self.assertEqual({rule(n) for n in range(1001)}, set(range(int(count))))

    def test_new_languages_reach_labels_messages_and_login_texts(self):
        """kakigori#347: fr, es, nl, it, pt_BR and ar load like German: a field label, a Python message and a template term."""
        for lang in ('fr', 'es', 'nl', 'it', 'pt_BR', 'ar'):
            code = LANGUAGES[lang][0]
            with self.subTest(lang=lang):
                self.env['res.lang']._activate_lang(code)
                self.env['ir.module.module']._load_module_terms(['kakigori_theme'], [code], overwrite=True)
                catalog = {entry.msgid: entry.msgstr for entry in read(MODULE / f'i18n/{lang}.po')}
                label = self.env['res.company'].with_context(lang=code).fields_get(['glass_menu'])['glass_menu']['string']
                self.assertEqual(label, catalog['Menu layout'])
                self.assertNotEqual(label, 'Menu layout')
                env_lang = self.env(context={**self.env.context, 'lang': code})
                size = 'The image is too large (maximum %s MB).'
                self.assertEqual(env_lang._(size, 2), catalog[size] % 2)
                self.assertNotEqual(env_lang._(size, 2), size % 2)
                arch = self.env.ref('kakigori_theme.login_password_toggle').with_context(lang=code).arch
                self.assertIn(catalog['Show password'], arch)
                self.assertIn(catalog['Hide password'], arch)

    def test_german_terms_reach_labels_and_messages(self):
        fields = self.env['res.company'].with_context(lang='de_DE').fields_get(['glass_menu'])
        self.assertEqual(fields['glass_menu']['string'], 'Menülayout')
        self.assertNotEqual(fields['glass_menu']['string'], 'Menu layout')
        env_de = self.env(context={**self.env.context, 'lang': 'de_DE'})
        self.assertEqual(env_de._('The image is too large (maximum %s MB).', 2), 'Das Bild ist zu groß (maximal 2 MB).')
        # BL-124: the label of a PWA slot is a literal the extractor sees and the runtime translates
        with self.assertRaises(ValidationError) as caught:
            tools.check_pwa_image(env_de, png(100), 'icon')
        self.assertIn('Android-Symbol', str(caught.exception))
        self.assertIn('Pixel', str(caught.exception))
        for slot, english in (('icon', 'Android icon'), ('icon_maskable', 'Android adaptive icon'),
                              ('icon_ios', 'iPhone and iPad icon'), ('splash', 'iPhone start screen')):
            self.assertEqual(tools._pwa_slot_label(self.env, slot), english)
            self.assertEqual(tools._pwa_slot_label(env_de, slot), self.de[english])

    def test_pwa_slot_rules_hold_no_label_and_every_slot_has_a_translated_one(self):
        """kakigori#334: the slot name lives in ``_pwa_slot_label`` only (literals the extractor sees), not twice."""
        for slot, rule in tools.PWA_IMAGE_RULES.items():
            with self.subTest(slot=slot):
                self.assertEqual(set(rule), {'formats', 'stored', 'size'})
                self.assertIn(tools._pwa_slot_label(self.env, slot), self.de)

    def test_python_files_translate_through_the_env_and_keep_their_terms(self):
        """kakigori#334: one convention (``self.env._``, the language of the env in hand) and the same extracted terms."""
        from babel.messages.extract import extract
        template = {entry.msgid for entry in read(MODULE / 'i18n/kakigori_theme.pot')}
        for path in (MODULE / 'tools.py', MODULE / 'models/res_company.py'):
            with self.subTest(file=path.name):
                self.assertIsNone(re.search(r'(?<![\w.])_\(', path.read_text()), 'bare _( found')
                with open(path, 'rb') as handle:
                    terms = {message[1] if isinstance(message[1], str) else message[1][0]
                             for message in extract('python', handle, keywords={'_': None, '_lt': None})}
                self.assertGreaterEqual(len(terms), 10)
                self.assertLessEqual(terms, template)

    def test_validation_errors_use_translated_field_labels(self):
        """kakigori#311: the field label inside an error comes from the user's language, not the English source."""
        company = self.company.sudo().with_context(lang='de_DE')
        cases = (
            ('too long', lambda: company.write({'glass_brand_name': 'x' * 41}), 'Markenname', 'Brand name'),
            ('selection', lambda: company._glass_check_value('glass_menu', 'bogus'), 'Menülayout', 'Menu layout'),
            ('picture', lambda: company._glass_check_pictures(['glass_login_bg_image']),
             'Bild für den Anmeldehintergrund', 'Login background picture'),
        )
        self.env['ir.attachment'].sudo().create({  # a picture stored behind the pipeline's back (SVG)
            'name': 'bg', 'res_model': 'res.company', 'res_id': company.id, 'res_field': 'glass_login_bg_image',
            'raw': b'<svg xmlns="http://www.w3.org/2000/svg"/>',
        })
        for label, run, german, english in cases:
            with self.subTest(label):
                with self.assertRaises(ValidationError) as caught:
                    run()
                self.assertIn(german, str(caught.exception))
                self.assertNotIn(english, str(caught.exception))

    def test_login_texts_translate_per_language(self):
        """BL-124: one login page can show a headline per language (the fields are translatable now)."""
        company = self.env['res.company'].create({'name': 'Kakigori i18n'})
        company.glass_login_headline = 'Sign in'
        company.glass_login_subtext = 'Welcome to the portal.'
        company.update_field_translations('glass_login_headline', {'de_DE': 'Anmelden'})
        company.update_field_translations('glass_login_subtext', {'de_DE': 'Willkommen im Portal.'})
        en = company.with_context(lang='en_US')._glass_login_values()
        de = company.with_context(lang='de_DE')._glass_login_values()
        self.assertEqual((en['headline'], en['subtext']), ('Sign in', 'Welcome to the portal.'))
        self.assertEqual((de['headline'], de['subtext']), ('Anmelden', 'Willkommen im Portal.'))
        self.assertTrue(self.env['res.company']._fields['glass_login_headline'].translate)
        self.assertTrue(self.env['res.company']._fields['glass_login_subtext'].translate)

    def test_translated_login_text_is_still_validated_when_shown(self):
        """Negative: a translation written through the translation dialog skips the constraint, so the public page re-checks it."""
        company = self.env['res.company'].create({'name': 'Kakigori i18n bad'})
        company.glass_login_headline = 'Sign in'
        for bad in ('x' * 121, 'Anmelden\x07'):
            with self.subTest(bad=bad[:10]):
                company.update_field_translations('glass_login_headline', {'de_DE': bad})
                shown = company.with_context(lang='de_DE')._glass_login_values()['headline']
                self.assertEqual(shown, GLASS_DEFAULTS['glass_login_headline'])
        company.update_field_translations('glass_login_headline', {'de_DE': '<b>fett</b>'})
        self.assertEqual(company.with_context(lang='de_DE')._glass_login_values()['headline'], '<b>fett</b>', 'plain text, shown escaped by the template')

    def test_only_administrators_translate_the_login_text(self):
        user = new_test_user(self.env, login='glass_i18n_user', groups='base.group_user', context=CTX)
        with self.assertRaises(AccessError):
            self.env.company.with_user(user).update_field_translations('glass_login_headline', {'de_DE': 'Hallo'})

    def test_login_template_prints_the_values_escaped(self):
        source = (MODULE / 'templates/login.xml').read_text()
        self.assertNotRegex(source, r't-raw|t-out="[^"]*(headline|subtext)[^"]*"\s+t-options')
        for name in ('headline', 'subtext'):
            self.assertRegex(source, rf't-(esc|out)="[^"]*{name}')

    def test_debranded_footer_is_translated_and_core_terms_are_kept(self):
        """B-1: while the footer is debranded the module owns "Unfollow" (translated); core's "Powered by" is never replaced."""
        self.assertEqual(self.de['Unfollow'], 'Nicht mehr folgen')
        for xmlid in ('kakigori_theme.mail_notification_layout', 'kakigori_theme.mail_notification_light'):
            view = self.env.ref(xmlid)
            self.assertNotIn('Powered by', view.arch_db, 'core owns that term')
            self.assertIn('Nicht mehr folgen', view.with_context(lang='de_DE').arch)
            self.assertIn('Unfollow', view.with_context(lang='en_US').arch)

    def test_login_toggle_and_busy_texts_are_translated(self):
        """W17 (FB-2): the hide label and the busy label used to sit in custom data-* attributes, which Odoo never translates."""
        for term in ('Show password', 'Hide password', 'Signing in…'):
            self.assertIn(term, self.de, term)
        toggle = self.env.ref('kakigori_theme.login_password_toggle')
        refine = self.env.ref('kakigori_theme.login_refine')
        arch = toggle.with_context(lang='de_DE').arch
        self.assertIn(self.de['Hide password'], arch)
        self.assertIn(self.de['Show password'], arch)
        self.assertIn(self.de['Signing in…'], refine.with_context(lang='de_DE').arch)
        self.assertIn('Hide password', toggle.with_context(lang='en_US').arch)

    def test_the_drawer_saves_the_default_text_whatever_the_language_of_the_admin(self):
        """A German administrator typing a headline must not leave English visitors on the old one."""
        company = self.env['res.company'].create({'name': 'Kakigori i18n save'})
        admin = new_test_user(self.env, login='glass_i18n_admin', groups='base.group_system,base.group_user', context=CTX)
        admin.company_ids |= company
        admin.lang = 'de_DE'
        company.with_user(admin).glass_save_options({'glass_login_headline': 'Willkommen bei uns', 'glass_login_subtext': 'Bitte anmelden.'})
        for lang in ('en_US', 'de_DE'):
            with self.subTest(lang=lang):
                values = company.with_context(lang=lang)._glass_login_values()
                self.assertEqual((values['headline'], values['subtext']), ('Willkommen bei uns', 'Bitte anmelden.'))
        self.assertEqual(company.with_context(lang='en_US').glass_login_headline, 'Willkommen bei uns')
