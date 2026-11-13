from __future__ import annotations

import math
import re
from pathlib import Path

from odoo.tests import tagged
from odoo.tests.common import BaseCase

SCSS = (Path(__file__).parents[1] / 'static/src/scss/primary_variables.scss').read_text()
OKLCH = re.compile(r'oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:/\s*([\d.]+))?\s*\)')


def _pairs(block: str) -> dict:
    return dict(re.findall(r'"([\w-]+)":\s*"([^"]*)"', block))


def _map(name: str) -> dict:
    return _pairs(re.search(rf'\${name}:\s*\((.*?)\n\);', SCSS, re.S).group(1))


def _variant_sets() -> dict:
    out = {}
    for m in re.finditer(
        r'"(clear|aurora|graphite)":\s*\(\s*"all":\s*\((.*?)\),\s*"light":\s*\((.*?)\),\s*"dark":\s*\((.*?)\),\s*\),',
        SCSS, re.S,
    ):
        out[m.group(1)] = {'all': _pairs(m.group(2)), 'light': _pairs(m.group(3)), 'dark': _pairs(m.group(4))}
    return out


def to_gamma(v: float) -> float:
    return 12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055


def to_linear(v: float) -> float:
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def oklch_to_srgb(l: float, c: float, h: float) -> tuple[float, float, float]:
    a, b = c * math.cos(math.radians(h)), c * math.sin(math.radians(h))
    l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
    m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
    s_ = (l - 0.0894841775 * a - 1.2914855480 * b) ** 3
    lin = (
        4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
        -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
        -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_,
    )
    return tuple(to_gamma(min(1.0, max(0.0, v))) for v in lin)  # gamma sRGB, gamut clipped


def parse(value: str) -> tuple[tuple[float, float, float], float]:
    """Return (gamma-encoded sRGB, alpha) of an ``oklch(...)`` token."""
    l, c, h, a = OKLCH.fullmatch(value.strip()).groups()
    return oklch_to_srgb(float(l), float(c), float(h)), float(a) if a else 1.0


def over(top, alpha, bottom):
    return tuple(t * alpha + b * (1 - alpha) for t, b in zip(top, bottom))


def luminance(rgb) -> float:
    r, g, b = (to_linear(v) for v in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(fg, bg) -> float:
    hi, lo = sorted((luminance(fg), luminance(bg)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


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
