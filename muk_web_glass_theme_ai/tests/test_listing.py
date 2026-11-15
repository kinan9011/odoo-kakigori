from __future__ import annotations

import re
from pathlib import Path

from odoo.exceptions import UserError
from odoo.tests import tagged
from odoo.tests.common import TransactionCase

from odoo.addons.muk_web_glass_theme.tests.test_i18n import check_catalog
from odoo.addons.muk_web_glass_theme_ai.tools import DomainError, validate_domain

MODULE = Path(__file__).parents[1]


@tagged('post_install', '-at_install')
class TestGlassAIListing(TransactionCase):
    """Apps store release of the AI add-on (BL-109, BL-110, BL-124): requirements first, translated, honest."""

    def test_german_file_is_complete_and_safe(self):
        pot, po = check_catalog(self, MODULE / 'i18n/muk_web_glass_theme_ai.pot', MODULE / 'i18n/de.po', 'muk_web_glass_theme_ai')
        self.assertGreaterEqual(len(pot), 100)
        for term in ('The assistant could not build a filter for this request.', 'AI-generated', 'Summarize', 'Retry in %s s'):
            self.assertIn(term, {e.msgid for e in pot})

    @staticmethod
    def _text_in(error, lang: str) -> str:
        context = {'lang': lang}  # the lazy term looks for a local named `context` first, as a request would
        return str(error)

    def test_filter_error_is_translated(self):
        """BL-124: the generic validator message is a translatable term and follows the language of the caller."""
        self.env['res.lang']._activate_lang('de_DE')
        self.env['ir.module.module']._load_module_terms(['muk_web_glass_theme_ai'], ['de_DE'], overwrite=True)
        with self.assertRaises(DomainError) as caught:
            validate_domain(self.env, 'res.partner', 'not a domain')
        self.assertIsInstance(caught.exception, UserError)
        self.assertEqual(self._text_in(caught.exception, 'en_US'), 'The assistant could not build a filter for this request.')
        self.assertEqual(self._text_in(caught.exception, 'de_DE'), 'Der Assistent konnte für diese Anfrage keinen Filter erstellen.')

    def test_listing_assets_and_manifest(self):
        root = MODULE / 'static/description'
        for name in ('banner.png', 'theme_screenshot.png', 'icon.png'):
            self.assertTrue((root / name).is_file(), name)
        self.assertNotEqual((root / 'icon.png').read_bytes(), (MODULE.parent / 'muk_web_glass_theme/static/description/icon.png').read_bytes())
        self.assertGreaterEqual(len(list(root.glob('screenshot_*.webp'))), 4)
        self.assertFalse(list(root.glob('*.svg')))

    def test_page_names_the_requirements_before_any_feature(self):
        text = (MODULE / 'static/description/index.html').read_text()
        self.assertLess(text.index('Requirements'), text.index('What it adds'))
        for needle in ('MuK AI Assistant', 'API key', 'third party', 'Odoo 19.0'):
            self.assertIn(needle, text)
        self.assertEqual(len(re.findall(r'<img ', text)), len(re.findall(r'<img [^>]*alt="[^"]{12,}"', text)))
        self.assertNotRegex(text, r'https?://|<script|<style')
