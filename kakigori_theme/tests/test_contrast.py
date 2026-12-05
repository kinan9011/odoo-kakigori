from __future__ import annotations

import re
from pathlib import Path

from odoo.tests import tagged
from odoo.tests.common import BaseCase

from ..contrast_math import ACC_SOFT_ALPHA, clamp_accent, hex_to_rgb, pick_fg
from .contrast import (  # noqa: F401  (pure-Python checker, also runnable as a script)
    CUSTOM_DASH_EDGES, SCSS, VARIANTS, MODES, _map, _variant_sets, accent_templates, contrast, failures, informational, matrix,
    oklch_to_srgb, over, parse,
)

SRC = Path(__file__).parents[1] / 'static/src'


@tagged('post_install', '-at_install')
class TestGlassContrast(BaseCase):
    """Text on glass/card surfaces stays >= WCAG AA (4.5:1) in every variant and mode."""

    def _tokens(self, variant: str, mode: str) -> dict:
        sets = _variant_sets()[variant]
        return {**_map('glass-tokens-common'), **_map(f'glass-tokens-{mode}'), **sets['all'], **sets[mode]}

    def _backdrops(self, tokens: dict):
        """Worst-case page backdrops: page bg alone and under each blob at its opacity."""
        bg, _ = parse(tokens['bg'])
        opacity = float(tokens['blob-o'])
        yield 'bg', bg
        for i in (1, 2, 3):
            chroma = '.14' if i == 1 else '.12'
            blob, _ = parse(f"oklch({tokens['b-l']} {chroma} {tokens[f'b{i}h']})")
            yield f'blob{i}', over(blob, opacity, bg)

    def test_parsers_see_all_variants(self):
        self.assertEqual(set(_variant_sets()), {'clear', 'aurora', 'graphite'})
        self.assertIn('glass', _map('glass-tokens-light'))

    def test_text_contrast_on_glass_and_card(self):
        for variant in ('clear', 'aurora', 'graphite'):
            for mode in ('light', 'dark'):
                tokens = self._tokens(variant, mode)
                fg, _ = parse(tokens['fg'])
                muted, _ = parse(tokens['muted'])
                for where, backdrop in self._backdrops(tokens):
                    for surface in ('glass', 'glass-2', 'card', 'pop'):
                        color, alpha = parse(tokens[surface])
                        under = over(color, alpha, backdrop)
                        for label, text in (('fg', fg), ('muted', muted)):
                            with self.subTest(variant=variant, mode=mode, on=where, surface=surface, text=label):
                                self.assertGreaterEqual(contrast(text, under), 4.5)

    def test_text_contrast_on_solid_fallback(self):
        for variant in ('clear', 'aurora', 'graphite'):
            for mode in ('light', 'dark'):
                tokens = self._tokens(variant, mode)
                solid, _ = parse(tokens['solid'])
                for label in ('fg', 'muted'):
                    with self.subTest(variant=variant, mode=mode, text=label):
                        self.assertGreaterEqual(contrast(parse(tokens[label])[0], solid), 4.5)

    def test_accent_text_contrast_on_card(self):
        accents = re.findall(r'"([a-z]+)":\s*\((\d+),\s*([\d.]+)\)', re.search(
            r'\$glass-accent-templates:\s*\((.*?)\n\);', SCSS, re.S).group(1))
        for variant in ('clear', 'aurora', 'graphite'):
            for mode in ('light', 'dark'):
                tokens = self._tokens(variant, mode)
                for _where, backdrop in self._backdrops(tokens):
                    color, alpha = parse(tokens['card'])
                    under = over(color, alpha, backdrop)
                    for key, hue, chroma in accents:
                        acc = oklch_to_srgb(float(tokens['acc-l']), float(chroma), float(hue))
                        with self.subTest(variant=variant, mode=mode, accent=key):
                            self.assertGreaterEqual(contrast(acc, under), 4.5)


    # ------------------------------------------------------------------
    # W2 components
    # ------------------------------------------------------------------

    TAG_HUES = (27, 59, 90, 254, 337, 43, 189, 268, 358, 147, 296)

    def _card_under(self, tokens: dict, backdrop):
        color, alpha = parse(tokens['card'])
        return over(color, alpha, backdrop)

    def test_tag_hues_match_scss(self):
        match = re.search(r'\$glass-tag-hues:\s*\((.*?)\);', SCSS, re.S).group(1)
        self.assertEqual(tuple(int(h) for _i, h in re.findall(r'(\d+):\s*(\d+)', match)), self.TAG_HUES)

    def test_tag_text_contrast(self):
        """Hue tags: text oklch(--tl .13 H) over oklch(.7 .13 H / .16) over the card, all variants and modes."""
        for variant in ('clear', 'aurora', 'graphite'):
            for mode in ('light', 'dark'):
                tokens = self._tokens(variant, mode)
                for where, backdrop in self._backdrops(tokens):
                    card = self._card_under(tokens, backdrop)
                    for hue in self.TAG_HUES:
                        tint, _ = parse(f'oklch(.7 .13 {hue})')
                        under = over(tint, 0.16, card)
                        text, _ = parse(f"oklch({tokens['tl']} .13 {hue})")
                        with self.subTest(variant=variant, mode=mode, on=where, hue=hue):
                            self.assertGreaterEqual(contrast(text, under), 4.5)

    def test_status_pills_and_neutral_tag(self):
        """ok / warn / bad / acc text on their soft tint, hover/muted pill, over the card."""
        for variant in ('clear', 'aurora', 'graphite'):
            for mode in ('light', 'dark'):
                tokens = self._tokens(variant, mode)
                for where, backdrop in self._backdrops(tokens):
                    card = self._card_under(tokens, backdrop)
                    pairs = {name: (tokens[name], tokens[f'{name}-s']) for name in ('ok', 'warn', 'bad')}
                    pairs['muted'] = (tokens['muted'], tokens['hover'])
                    for name, (fg_token, bg_token) in pairs.items():
                        tint, alpha = parse(bg_token)
                        under = over(tint, alpha, card)
                        with self.subTest(variant=variant, mode=mode, on=where, pill=name):
                            self.assertGreaterEqual(contrast(parse(fg_token)[0], under), 4.5)

    def test_button_text_contrast(self):
        """Primary (--primary-fg on --primary), destructive/success/warning (--primary-fg on tone), accent."""
        accents = re.findall(r'"([a-z]+)":\s*\((\d+),\s*([\d.]+)\)', re.search(
            r'\$glass-accent-templates:\s*\((.*?)\n\);', SCSS, re.S).group(1))
        for variant in ('clear', 'aurora', 'graphite'):
            for mode in ('light', 'dark'):
                tokens = self._tokens(variant, mode)
                fg, _ = parse(tokens['primary-fg'])
                for bg_name in ('primary', 'bad', 'ok', 'warn'):
                    with self.subTest(variant=variant, mode=mode, button=bg_name):
                        self.assertGreaterEqual(contrast(fg, parse(tokens[bg_name])[0]), 4.5)
                # accent button / current statusbar stage / count badge: acc-fg on acc, template accents
                acc_fg = (1.0, 1.0, 1.0) if mode == 'light' else parse('oklch(.16 .01 265)')[0]
                for key, hue, chroma in accents:
                    acc = oklch_to_srgb(float(tokens['acc-l']), float(chroma), float(hue))
                    with self.subTest(variant=variant, mode=mode, accent_button=key):
                        self.assertGreaterEqual(contrast(acc_fg, acc), 4.5)

    # ------------------------------------------------------------------
    # W10: the full matrix
    # ------------------------------------------------------------------

    def test_full_accent_matrix(self):
        """2 modes x 3 variants x 16 accent templates x 4 backdrops x 4 surfaces (``tests/contrast.py``).

        accent text on glass / glass-2 / card / pop and on the 12 % accent tint, fg on the tint, hover and muted
        pills, ``--acc-fg`` on ``--acc``: 4.5:1; ``--acc`` as an indicator (focus ring, checkbox, tab underline): 3:1.
        """
        rows = list(matrix())
        self.assertGreater(len(rows), 6000)
        self.assertEqual(len({row[2] for row in rows if row[2]}), 16)
        self.assertEqual({(row[0], row[1]) for row in rows}, {(v, m) for v in VARIANTS for m in MODES})
        bad = failures()
        self.assertFalse(bad, '\n'.join(
            f'{v}/{m}/{a}: {c} on {w}: {r:.2f} < {mn}' for v, m, a, c, w, r, mn in bad[:20]))

    def test_matrix_catches_a_regression(self):
        """The checker is not vacuous: a pale accent must fail it."""
        pale = {**_map('glass-tokens-light'), 'acc-l': '.8'}
        acc = oklch_to_srgb(float(pale['acc-l']), 0.15, 160)
        card = parse('oklch(1 0 0)')[0]
        self.assertLess(contrast(acc, card), 4.5)

    def test_informational_border_table(self):
        self.assertEqual(len(informational().splitlines()), 2 + len(VARIANTS) * len(MODES))


    # ------------------------------------------------------------------
    # W13: non-text contrast (WCAG 1.4.11) is enforced, not informational
    # ------------------------------------------------------------------

    def test_control_edge_is_3_to_1_everywhere(self):
        """BL-046: unchecked checkbox / radio / switch-off track / filled and outlined fields, every variant x mode x surface."""
        rows = [row for row in matrix() if row[3].startswith('control edge')]
        self.assertEqual({(row[0], row[1]) for row in rows}, {(v, m) for v in VARIANTS for m in MODES})
        for surface in ('glass', 'glass-2', 'card', 'pop', 'solid', 'hover/glass', 'hover/card'):
            self.assertTrue(any(row[3] == f'control edge on {surface}' for row in rows), surface)
        bad = [row for row in rows if row[5] < 3.0]
        self.assertFalse(bad, '\n'.join(f'{v}/{m}: {c} on {w}: {r:.2f}' for v, m, _a, c, w, r, _mn in bad[:10]))

    def test_old_hairline_tokens_fail_the_non_text_bar(self):
        """The checker is not vacuous: the pre-W13 borders (--border-strong 1.4:1, --border 1.2:1) are below 3:1 on the card."""
        for variant in VARIANTS:
            for mode in MODES:
                tokens = self._tokens(variant, mode)
                card = self._card_under(tokens, next(self._backdrops(tokens))[1])
                for name in ('border-strong', 'border'):
                    color, alpha = parse(tokens[name])
                    with self.subTest(variant=variant, mode=mode, token=name):
                        self.assertLess(contrast(over(color, alpha, card), card), 3.0)

    def test_controls_use_the_control_edge_token(self):
        """Source scan: the control boundaries read --control-edge, not the decorative hairlines."""
        controls = (SRC / 'webclient/components/controls.scss').read_text()
        self.assertRegex(controls, r'\.form-check-input \{[^}]*?border: 1px solid var\(--control-edge\)')
        self.assertIn('background-color: var(--control-edge);', controls)  # switch-off track
        tokens = (SRC / 'webclient/tokens.scss').read_text()
        self.assertNotIn('--border-strong', tokens.split('// Fields', 1)[1].split('// Base font size', 1)[0])
        self.assertIn('"fld-bd": "1px solid var(--control-edge)"', SCSS)
        self.assertIn('"fld-bb": "1px solid var(--control-edge)"', SCSS)
        for mode in MODES:
            self.assertIn('control-edge', _map(f'glass-tokens-{mode}'))

    def test_login_pairs_light_and_dark(self):
        """BL-048: the login card (--glass-2 / solid fallback) text and alerts, light and dark, all variants."""
        for variant in VARIANTS:
            for mode in MODES:
                tokens = self._tokens(variant, mode)
                for where, backdrop in self._backdrops(tokens):
                    card = over(*parse(tokens['glass-2']), backdrop)
                    solid = parse(tokens['solid'])[0]
                    for surface_name, surface in (('glass-2', card), ('solid', solid)):
                        for label in ('fg', 'muted'):
                            with self.subTest(variant=variant, mode=mode, on=where, surface=surface_name, text=label):
                                self.assertGreaterEqual(contrast(parse(tokens[label])[0], surface), 4.5)
                        for name in ('ok', 'warn', 'bad'):
                            tint = over(*parse(tokens[f'{name}-s']), surface)
                            with self.subTest(variant=variant, mode=mode, on=where, surface=surface_name, alert=name):
                                self.assertGreaterEqual(contrast(parse(tokens[name])[0], tint), 4.5)

    def _accents(self, tokens: dict, mode: str):
        """Every template accent of the mode plus the clamped extreme custom colours an admin may pick."""
        for key, hue, chroma in accent_templates():
            yield key, oklch_to_srgb(float(tokens['acc-l']), chroma, hue)
        for edge in CUSTOM_DASH_EDGES:
            yield f'custom {edge}', hex_to_rgb(clamp_accent(edge, mode))

    def test_login_with_a_custom_accent_light_and_dark(self):
        """kakigori#324: the login page takes the clamped custom accent; text, tint and button text hold on its surfaces."""
        for variant in VARIANTS:
            for mode in MODES:
                tokens = self._tokens(variant, mode)
                for where, backdrop in self._backdrops(tokens):
                    surfaces = {
                        'bg': parse(tokens['bg'])[0],
                        'glass-2': over(*parse(tokens['glass-2']), backdrop),
                        'card': over(*parse(tokens['card']), backdrop),
                        'solid': parse(tokens['solid'])[0],
                    }
                    for name, surface in surfaces.items():
                        for key, acc in self._accents(tokens, mode):
                            with self.subTest(variant=variant, mode=mode, on=where, surface=name, accent=key):
                                self.assertGreaterEqual(contrast(acc, surface), 4.5)
                                self.assertGreaterEqual(contrast(acc, over(acc, ACC_SOFT_ALPHA, surface)), 4.5)
                for key, acc in self._accents(tokens, mode):
                    fg = hex_to_rgb(pick_fg(acc))
                    with self.subTest(variant=variant, mode=mode, accent=key, pair='acc-fg on acc'):
                        self.assertGreaterEqual(contrast(fg, acc), 4.5)

    def test_own_discuss_bubble_tint_keeps_text_readable(self):
        """kakigori#327: ink, muted text and accent links on the accent-tinted own bubble, over the card and the solid fallback."""
        bridge = (SRC / 'webclient/views/bridge.scss').read_text()
        mix = re.search(
            r'\.o-mail-Message-bubble\.o-green[^{]*\{[^}]*--o-message-bubble-bg:\s*color-mix\(in srgb,\s*var\(--acc\)\s*(\d+)%,\s*var\(--card\)\)',
            bridge,
        )
        self.assertTrue(mix, 'the own bubble has no accent tint over --card in bridge.scss')
        alpha = int(mix.group(1)) / 100
        self.assertTrue(0 < alpha <= ACC_SOFT_ALPHA, 'the bubble tint is stronger than the tested accent tint')
        for variant in VARIANTS:
            for mode in MODES:
                tokens = self._tokens(variant, mode)
                for where, backdrop in self._backdrops(tokens):
                    for surface_name, card in (('card', over(*parse(tokens['card']), backdrop)), ('solid', parse(tokens['solid'])[0])):
                        for key, acc in self._accents(tokens, mode):
                            bubble = over(acc, alpha, card)
                            for label, colour in (('fg', parse(tokens['fg'])[0]), ('muted', parse(tokens['muted'])[0]), ('accent', acc)):
                                with self.subTest(variant=variant, mode=mode, on=where, surface=surface_name, accent=key, text=label):
                                    self.assertGreaterEqual(contrast(colour, bubble), 4.5)

    def test_every_focus_ring_has_a_forced_colors_outline(self):
        """BL-045: a box-shadow ring is dropped in forced-colors mode, so each one is drawn through the mixin with its outline."""
        mixin = (SRC / 'scss/primary_variables.scss').read_text()
        self.assertRegex(mixin, r'@mixin glass-focus-ring\([^)]*\) \{\s*outline: 2px solid transparent;[^}]*box-shadow: var\(--focus-ring\);')
        for path in sorted(SRC.rglob('*.scss')):
            if path.name == 'primary_variables.scss':
                continue
            text = path.read_text()
            self.assertNotRegex(text, r'(?<![-\w])box-shadow:\s*var\(--focus-ring\)', f'{path.name}: use @include glass-focus-ring')
        forced = (SRC / 'scss/forced_colors.scss').read_text()
        self.assertIn('@media (forced-colors: active)', forced)
        for needle in ('Highlight', 'ButtonText', ':focus-visible', '.form-check-input'):
            self.assertIn(needle, forced)
        # W7 (#336): the MuK AI icon rule is the AI addon's, in its own forced-colors block
        ai_forced = (Path(__file__).parents[2] / 'kakigori_theme_ai/static/src/a11y.scss').read_text()
        self.assertIn('@media (forced-colors: active)', ai_forced)
        self.assertIn('mk_icon_ai', ai_forced)
        self.assertIn('ButtonText', ai_forced)

    def test_ad_hoc_focus_outlines_use_the_mixin(self):
        """#335: only the inset outline of list cells (BL-047) keeps its own accent outline; every other ring is the recipe."""
        found = {path.name for path in SRC.rglob('*.scss') if re.search(r'outline:\s*2px solid var\(--acc\)', path.read_text())}
        self.assertEqual(found, {'list.scss'})

    def test_forced_colors_glyph_is_built_by_the_function(self):
        """#335: the forced-colors check glyph comes from glass-glyph(), not a hand copy of the data: URI."""
        forced = (SRC / 'scss/forced_colors.scss').read_text()
        self.assertIn('glass-glyph($glass-check-path, $glass-glyph-light)', forced)
        self.assertNotIn('data:image/svg+xml', forced)

    def test_no_unused_keyframes(self):
        """#335: every keyframe of the theme is referenced by a stylesheet, a script or the options table."""
        sources = ''.join(path.read_text() for ext in ('*.scss', '*.js', '*.xml') for path in SRC.rglob(ext))
        for path in SRC.rglob('*.scss'):
            for name in re.findall(r'@keyframes\s+([\w-]+)', path.read_text()):
                with self.subTest(keyframes=name):
                    self.assertGreater(len(re.findall(r'(?<![\w-])' + re.escape(name) + r'(?![\w-])', sources)), 1, f'{name} is never used')

