from __future__ import annotations

import re
from pathlib import Path

from odoo.exceptions import UserError
from odoo.tests import tagged
from odoo.tests.common import TransactionCase

from odoo.addons.kakigori_theme.tests.test_i18n import LANGUAGES, check_catalog, check_catalogs, read
from odoo.addons.kakigori_theme_ai.tools import DomainError, validate_domain

MODULE = Path(__file__).parents[1]
LANGUAGE_LIST = 'Languages: en, de, fr, es, nl, it, pt_BR, ar ('


@tagged('post_install', '-at_install')
class TestGlassAIListing(TransactionCase):
    """Apps store release of the AI add-on (BL-109, BL-110, BL-124): requirements first, translated, honest."""

    def test_german_file_is_complete_and_safe(self):
        pot, po = check_catalog(self, MODULE / 'i18n/kakigori_theme_ai.pot', MODULE / 'i18n/de.po', 'kakigori_theme_ai')
        self.assertGreaterEqual(len(pot), 100)
        for term in ('The assistant could not build a filter for this request.', 'AI-generated', 'Summarize', 'Retry in %s s'):
            self.assertIn(term, {e.msgid for e in pot})

    def test_every_catalog_is_complete_and_safe(self):
        """kakigori#347: every language of the list has a finished file for this addon, and no file is left out."""
        self.assertCountEqual(check_catalogs(self, MODULE / 'i18n', 'kakigori_theme_ai'), LANGUAGES)

    @staticmethod
    def _text_in(error, lang: str) -> str:
        context = {'lang': lang}  # the lazy term looks for a local named `context` first, as a request would
        return str(error)

    def test_filter_error_is_translated(self):
        """BL-124: the generic validator message is a translatable term and follows the language of the caller."""
        self.env['res.lang']._activate_lang('de_DE')
        self.env['ir.module.module']._load_module_terms(['kakigori_theme_ai'], ['de_DE'], overwrite=True)
        with self.assertRaises(DomainError) as caught:
            validate_domain(self.env, 'res.partner', 'not a domain')
        self.assertIsInstance(caught.exception, UserError)
        self.assertEqual(self._text_in(caught.exception, 'en_US'), 'The assistant could not build a filter for this request.')
        self.assertEqual(self._text_in(caught.exception, 'de_DE'), 'Der Assistent konnte für diese Anfrage keinen Filter erstellen.')

    def test_filter_error_is_translated_in_the_new_languages(self):
        """kakigori#347: fr, es, nl, it, pt_BR and ar reach the Python message like German does."""
        term = 'The assistant could not build a filter for this request.'
        with self.assertRaises(DomainError) as caught:
            validate_domain(self.env, 'res.partner', 'not a domain')
        for lang in ('fr', 'es', 'nl', 'it', 'pt_BR', 'ar'):
            code = LANGUAGES[lang][0]
            with self.subTest(lang=lang):
                self.env['res.lang']._activate_lang(code)
                self.env['ir.module.module']._load_module_terms(['kakigori_theme_ai'], [code], overwrite=True)
                expected = {entry.msgid: entry.msgstr for entry in read(MODULE / f'i18n/{lang}.po')}[term]
                self.assertNotEqual(expected, term)
                self.assertEqual(self._text_in(caught.exception, code), expected)

    def test_readme_lists_every_language(self):
        """kakigori#347: the README names the same languages as the store page (the parenthesis ends the list)."""
        self.assertIn(LANGUAGE_LIST, (MODULE / 'README.md').read_text())

    def test_listing_assets_and_manifest(self):
        root = MODULE / 'static/description'
        for name in ('banner.png', 'theme_screenshot.png', 'icon.png'):
            self.assertTrue((root / name).is_file(), name)
        self.assertNotEqual((root / 'icon.png').read_bytes(), (MODULE.parent / 'kakigori_theme/static/description/icon.png').read_bytes())
        self.assertGreaterEqual(len(list(root.glob('screenshot_*.webp'))), 4)
        self.assertFalse(list(root.glob('*.svg')))

    def test_page_names_the_requirements_before_any_feature(self):
        text = (MODULE / 'static/description/index.html').read_text()
        self.assertLess(text.index('Requirements'), text.index('What it adds'))
        for needle in ('MuK AI Assistant', 'API key', 'third party', 'Odoo 19.0'):
            self.assertIn(needle, text)
        self.assertIn(LANGUAGE_LIST, text)
        self.assertEqual(len(re.findall(r'<img ', text)), len(re.findall(r'<img [^>]*alt="[^"]{12,}"', text)))
        self.assertNotRegex(text, r'https?://|<script|<style')
