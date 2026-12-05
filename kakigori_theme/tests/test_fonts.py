from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

from odoo.exceptions import AccessError, ValidationError
from odoo.tests import tagged
from odoo.tests.common import TransactionCase, new_test_user

from odoo.addons.kakigori_theme.models.res_company import (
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


def face_blocks(scss: str):
    """Every @font-face of ``fonts.scss`` as a dict of its declarations (``src`` is the url)."""
    for block in re.findall(r'@font-face\s*\{(.*?)\}', scss, re.S):
        decls = dict(re.findall(r'([\w-]+):\s*([^;]+);', block))
        decls['src'] = re.search(r"url\('([^']+)'\)", block).group(1)
        decls['family'] = decls['font-family'].strip("'")
        yield decls


# #357: the four families that also ship cyrillic / greek / vietnamese and italics: (file prefix, normal subsets, italic subsets).
# Rubik's package has no greek and no vietnamese subset. Every other family stays latin + latin-ext, normal only.
EXTENDED = {
    'noto_sans': ('noto-sans', ('cyrillic', 'cyrillic-ext', 'greek', 'vietnamese'), ('latin', 'latin-ext', 'cyrillic', 'cyrillic-ext', 'greek', 'vietnamese')),
    'open_sans': ('open-sans', ('cyrillic', 'cyrillic-ext', 'greek', 'vietnamese'), ('latin', 'latin-ext', 'cyrillic', 'cyrillic-ext', 'greek', 'vietnamese')),
    'ibm_plex_sans': ('ibm-plex-sans', ('cyrillic', 'cyrillic-ext', 'greek', 'vietnamese'), ('latin', 'latin-ext', 'cyrillic', 'cyrillic-ext', 'greek', 'vietnamese')),
    'rubik': ('rubik', ('cyrillic', 'cyrillic-ext'), ('latin', 'latin-ext', 'cyrillic', 'cyrillic-ext')),
}
# one codepoint range that identifies each subset (copied from the package CSS)
SUBSET_RANGE = {'cyrillic': 'U+0400-045F', 'cyrillic-ext': 'U+0460-052F', 'greek': 'U+0370-0377', 'vietnamese': 'U+1EA0-1EF9', 'latin': 'U+0000-00FF', 'latin-ext': 'U+0100-02BA'}


def extended_files(key: str) -> set[str]:
    prefix, normal, italic = EXTENDED[key]
    base = {f'{prefix}-latin-wght-normal.woff2', f'{prefix}-latin-ext-wght-normal.woff2'}
    return base | {f'{prefix}-{s}-wght-normal.woff2' for s in normal} | {f'{prefix}-{s}-wght-italic.woff2' for s in italic}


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
                self.assertRegex(sources[0], r'^/kakigori_theme/static/fonts/[a-z0-9_]+/[A-Za-z0-9._-]+\.woff2$')
                self.assertTrue((MODULE / sources[0].removeprefix('/kakigori_theme/')).is_file())
        self.assertNotRegex(re.sub(r'^//.*$', '', self.scss, flags=re.M), r'https?:|//|@import')
        # every font file on disk is referenced (nothing shipped unused)
        referenced = {Path(src[0]).name for _f, src, _r in found}
        self.assertEqual({p.name for p in FONTS.rglob('*.woff2')}, referenced)

    def test_variable_families_declare_a_weight_range_and_subsets(self):
        for _key, name in FONT_FAMILIES:
            with self.subTest(family=name):
                entries = [r for family, _s, r in faces(self.scss) if family == name]
                self.assertTrue(entries)
                key = next(k for k, n in FONT_FAMILIES if n == name)
                if key in EXTENDED:
                    self.assertEqual(len(entries), len(extended_files(key)))
                    self.assertTrue(all(entries), 'unicode-range keeps the faces lazy')
                elif name not in ('Geist', 'Lato'):
                    self.assertEqual(len(entries), 2, 'latin + latin-ext only')
                    self.assertTrue(all(entries), 'unicode-range keeps the faces lazy')

    def test_four_families_ship_cyrillic_greek_vietnamese_and_italics(self):
        """#357: exact file sets, one lazy face per file with the package's range, italics declared as italic."""
        blocks = list(face_blocks(self.scss))
        for key, (prefix, _normal, _italic) in EXTENDED.items():
            expected = extended_files(key)
            info = self.manifest['families'][key]
            with self.subTest(family=key):
                self.assertEqual(set(info['files']), expected)
                self.assertEqual({p.name for p in (FONTS / key).glob('*.woff2')}, expected)
                mine = {Path(b['src']).name: b for b in blocks if b['family'] == info['family']}
                self.assertEqual(set(mine), expected)
                weights = {b['font-weight'] for b in mine.values()}
                self.assertEqual(len(weights), 1, 'one weight axis for normal and italic')
                for name, block in mine.items():
                    subset = re.search(rf'{prefix}-([a-z-]+?)-wght-(normal|italic)\.woff2', name)
                    self.assertEqual(block['font-style'], subset.group(2), name)
                    self.assertEqual(block['font-display'], 'swap', name)
                    self.assertIn(SUBSET_RANGE[subset.group(1)], block['unicode-range'], name)
        for key, _name in FONT_FAMILIES:
            if key not in EXTENDED:
                with self.subTest(family=key):
                    self.assertFalse([n for n in self.manifest['families'][key]['files'] if re.search(r'italic|cyrillic|greek|vietnamese', n)])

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
