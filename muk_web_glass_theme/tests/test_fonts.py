from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

from odoo.exceptions import AccessError, ValidationError
from odoo.tests import tagged
from odoo.tests.common import TransactionCase, new_test_user

from odoo.addons.muk_web_glass_theme.models.res_company import (
    FONT_FAMILIES,
    GLASS_DEFAULTS,
    GLASS_SELECTIONS,
)

MODULE = Path(__file__).resolve().parents[1]
FONTS = MODULE / 'static/fonts'
BUDGET = 4 * 1024 * 1024


def faces(scss: str):
    """(family, src, unicode-range or None) of every @font-face of ``fonts.scss``."""
    for block in re.findall(r'@font-face\s*\{(.*?)\}', scss, re.S):
        yield (
            re.search(r"font-family:\s*'([^']+)'", block).group(1),
            re.findall(r"url\('([^']+)'\)", block),
            (re.search(r'unicode-range:\s*([^;]+);', block) or [None, None])[1],
        )


@tagged('post_install', '-at_install')
class TestBundledFonts(TransactionCase):
    """Sixteen families, all served from this addon: files, checksums, licenses, size budget, no remote loader."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.env.company
        cls.admin = cls.env.ref('base.user_admin')
        cls.manifest = json.loads((FONTS / 'MANIFEST.json').read_text())
        cls.scss = (MODULE / 'static/src/scss/fonts.scss').read_text()

    def test_scss_map_equals_the_whitelist(self):
        block = (MODULE / 'static/src/scss/primary_variables.scss').read_text().split('$glass-font-families:', 1)[1].split(');', 1)[0]
        self.assertEqual(re.findall(r'"(\w+)": "([^"]+)"', block), list(FONT_FAMILIES))

    def test_whitelist_is_sixteen_families_with_default(self):
        keys = [key for key, _name in FONT_FAMILIES]
        self.assertEqual(len(keys), 16)
        self.assertEqual(len(set(keys)), 16)
        self.assertEqual(GLASS_SELECTIONS['glass_font_family'], FONT_FAMILIES)
        self.assertEqual(GLASS_DEFAULTS['glass_font_family'], 'geist')
        self.assertEqual(set(self.manifest['families']), set(keys))

    def test_every_family_has_files_license_and_checksums(self):
        for key, name in FONT_FAMILIES:
            info = self.manifest['families'][key]
            with self.subTest(family=key):
                self.assertEqual(info['family'], name)
                self.assertEqual(info['license'], 'OFL-1.1')
                folder = FONTS / key
                self.assertTrue(info['files'])
                self.assertEqual({p.name for p in folder.glob('*.woff2')}, set(info['files']), 'no unlisted font file')
                licenses = list(folder.glob('LICENSE*'))
                self.assertTrue(licenses, 'license file per family')
                self.assertIn('SIL Open Font License', licenses[0].read_text().replace('SIL OPEN FONT LICENSE', 'SIL Open Font License'))
                self.assertEqual(licenses[0].name, info['license_file'])
                for file, meta in info['files'].items():
                    data = (folder / file).read_bytes()
                    self.assertEqual(data[:4], b'wOF2', file)
                    self.assertEqual(hashlib.sha256(data).hexdigest(), meta['sha256'], file)
                    self.assertEqual(len(data), meta['bytes'], file)

    def test_size_budget(self):
        total = sum(p.stat().st_size for p in FONTS.rglob('*.woff2'))
        self.assertEqual(total, self.manifest['total_bytes'])
        self.assertLessEqual(total, BUDGET)
        self.assertEqual(self.manifest['budget_bytes'], BUDGET)

    def test_font_faces_are_local_and_lazy(self):
        found = list(faces(self.scss))
        self.assertTrue(found)
        names = {name for name, _src, _range in found}
        self.assertTrue({name for _key, name in FONT_FAMILIES} <= names)
        for family, sources, _range in found:
            with self.subTest(family=family):
                self.assertEqual(len(sources), 1)
                self.assertRegex(sources[0], r'^/muk_web_glass_theme/static/fonts/[a-z0-9_]+/[A-Za-z0-9._-]+\.woff2$')
                self.assertTrue((MODULE / sources[0].removeprefix('/muk_web_glass_theme/')).is_file())
        self.assertNotRegex(re.sub(r'^//.*$', '', self.scss, flags=re.M), r'https?:|//|@import')
        # every font file on disk is referenced (nothing shipped unused)
        referenced = {Path(src[0]).name for _f, src, _r in found}
        self.assertEqual({p.name for p in FONTS.rglob('*.woff2')}, referenced)

    def test_variable_families_declare_a_weight_range_and_subsets(self):
        for _key, name in FONT_FAMILIES:
            with self.subTest(family=name):
                entries = [r for family, _s, r in faces(self.scss) if family == name]
                self.assertTrue(entries)
                if name not in ('Geist', 'Lato'):
                    self.assertEqual(len(entries), 2, 'latin + latin-ext only')
                    self.assertTrue(all(entries), 'unicode-range keeps the faces lazy')

    def test_family_rules_are_generated_from_the_constant_map(self):
        scss = (MODULE / 'static/src/scss/font_families.scss').read_text()
        self.assertIn('@each $key, $family in $glass-font-families', scss)
        self.assertNotRegex(scss, r'url\(|https?:')

    # ---- value path ---------------------------------------------------

    def test_family_in_html_data(self):
        self.company.sudo().glass_font_family = 'inter'
        self.assertEqual(self.company._glass_html_data()['data-glass-font-family'], 'inter')
        self.assertEqual(self.company._glass_login_values()['font_family'], 'inter')

    def test_free_text_family_is_rejected(self):
        for value in ('Instrument Sans', "x'; } body { background: url(//evil)", 'INTER', 'inter ', '', None, 5, ['inter']):
            with self.subTest(value=value):
                with self.assertRaises(ValidationError):
                    self.company.with_user(self.admin).glass_save_options({'glass_font_family': value})
                if isinstance(value, str) and value:
                    try:
                        with self.env.cr.savepoint():  # a refused write must not leave its value behind
                            self.company.sudo().write({'glass_font_family': value})
                    except (ValidationError, ValueError):
                        pass
                    else:
                        self.fail('the ORM stored a font family outside the whitelist')
                self.env.invalidate_all()
        self.assertEqual(self.company.sudo().glass_font_family, 'geist')

    def test_every_family_saves(self):
        for key, _name in FONT_FAMILIES:
            with self.subTest(family=key):
                saved = self.company.with_user(self.admin).glass_save_options({'glass_font_family': key})
                self.assertEqual(saved['font_family'], key)

    def test_forged_database_value_falls_back(self):
        self.env.cr.execute('UPDATE res_company SET glass_font_family = %s WHERE id = %s', ("'}</style><script>", self.company.id))
        self.env.invalidate_all()
        self.assertEqual(self.company._glass_html_data()['data-glass-font-family'], 'geist')
        self.assertEqual(self.company._glass_client_values()['font_family'], 'geist')

    def test_non_admin_cannot_change_the_family(self):
        employee = new_test_user(self.env, login='glass_font_employee', groups='base.group_user')
        with self.assertRaises(AccessError):
            self.company.with_user(employee).glass_save_options({'glass_font_family': 'lato'})
        with self.assertRaises(AccessError):
            self.company.with_user(employee).write({'glass_font_family': 'lato'})
