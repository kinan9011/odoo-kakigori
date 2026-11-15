"""WCAG contrast of the Frost design tokens: OKLCH -> sRGB -> relative luminance.

Pure Python, no Odoo import: ``python3 muk_web_glass_theme/tests/contrast.py`` prints the full report
(every variant x mode x accent template, worst case per check). ``test_contrast.py`` asserts it.

Tokens are read from ``static/src/scss/primary_variables.scss`` (the single source), so a token change
that breaks AA fails the test without touching the checker. Translucent surfaces are composited over the
worst-case page backdrop (page background alone and under each of the three blobs at their opacity).
Blending is done in gamma sRGB; the browser blends ``color-mix(in oklch)`` slightly differently, which is
why the 12 % accent tint is checked with the strict 4.5 threshold (the difference stays below 0.1).
"""
from __future__ import annotations

import math
import re
import sys
from pathlib import Path

try:
    from ..contrast_math import ACC_SOFT_ALPHA, AA_TEXT, clamp_accent, contrast, hex_to_rgb, luminance, over, to_gamma, to_linear
except ImportError:  # run as a script: python3 muk_web_glass_theme/tests/contrast.py
    sys.path.insert(0, str(Path(__file__).parents[1]))
    from contrast_math import ACC_SOFT_ALPHA, AA_TEXT, clamp_accent, contrast, hex_to_rgb, luminance, over, to_gamma, to_linear

SCSS = (Path(__file__).parents[1] / 'static/src/scss/primary_variables.scss').read_text()
OKLCH = re.compile(r'oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:/\s*([\d.]+))?\s*\)')

VARIANTS = ('clear', 'aurora', 'graphite')
MODES = ('light', 'dark')
SURFACES = ('glass', 'glass-2', 'card', 'pop')
AA_UI = 3.0
# W12: colours an admin may pick as the dashboard colour (``glass_accent_custom_dash``); the client clamps each per mode.
CUSTOM_DASH_EDGES = ('#ffff00', '#ffffff', '#000000', '#808080', '#00ff00', '#101010', '#ffee00', '#2f5bd3', '#8fb0ff', '#ff00ff')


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


def accent_templates() -> list[tuple[str, int, float]]:
    block = re.search(r'\$glass-accent-templates:\s*\((.*?)\n\);', SCSS, re.S).group(1)
    return [(key, int(hue), float(chroma)) for key, hue, chroma in re.findall(r'"([a-z]+)":\s*\((\d+),\s*([\d.]+)\)', block)]


def tokens_of(variant: str, mode: str) -> dict:
    sets = _variant_sets()[variant]
    return {**_map('glass-tokens-common'), **_map(f'glass-tokens-{mode}'), **sets['all'], **sets[mode]}


def backdrops(tokens: dict):
    """Worst-case page backdrops: page bg alone and under each blob at its opacity."""
    bg, _ = parse(tokens['bg'])
    opacity = float(tokens['blob-o'])
    yield 'bg', bg
    for i in (1, 2, 3):
        chroma = '.14' if i == 1 else '.12'
        blob, _ = parse(f"oklch({tokens['b-l']} {chroma} {tokens[f'b{i}h']})")
        yield f'blob{i}', over(blob, opacity, bg)


def surface_under(tokens: dict, surface: str, backdrop):
    color, alpha = parse(tokens[surface])
    return over(color, alpha, backdrop)


def worst_accent_surfaces() -> dict:
    """Per mode, the composited surface an accent is hardest to read on (see ``contrast_math.ACC_WORST_SURFACE``):
    the darkest one in light mode, the lightest one in dark mode, over variants x backdrops x surfaces + solid fallback."""
    worst = {}
    for mode in MODES:
        surfaces = [
            surface_under(tokens_of(variant, mode), surface, backdrop)
            for variant in VARIANTS
            for _where, backdrop in backdrops(tokens_of(variant, mode))
            for surface in (*SURFACES, 'solid')
        ]
        worst[mode] = (min if mode == 'light' else max)(surfaces, key=luminance)
    return worst


def accent_rgb(tokens: dict, hue: int, chroma: float):
    return oklch_to_srgb(float(tokens['acc-l']), chroma, hue)


def accent_fg_rgb(mode: str):
    """``--acc-fg`` of the template accents (custom accents compute their own in ``glass_accent.js``)."""
    return (1.0, 1.0, 1.0) if mode == 'light' else parse('oklch(.16 .01 265)')[0]


def matrix():
    """Yield ``(variant, mode, accent, check, backdrop, ratio, minimum)`` for every token pair of the matrix.

    Accent-independent checks use ``accent=None``. The full table is variants x modes x 16 accent templates
    x 4 backdrops x 4 surfaces.
    """
    for variant in VARIANTS:
        for mode in MODES:
            tokens = tokens_of(variant, mode)
            fg, muted = parse(tokens['fg'])[0], parse(tokens['muted'])[0]
            ctl_edge = parse(tokens['control-edge'])[0]
            solid = parse(tokens['solid'])[0]
            # the solid fallback (reduced transparency, no backdrop-filter): every surface is --solid
            yield variant, mode, None, 'control edge on solid', 'solid', contrast(ctl_edge, solid), AA_UI
            yield variant, mode, None, 'fg on solid', 'solid', contrast(fg, solid), AA_TEXT
            yield variant, mode, None, 'muted on solid', 'solid', contrast(muted, solid), AA_TEXT
            for where, backdrop in backdrops(tokens):
                for surface in SURFACES:
                    under = surface_under(tokens, surface, backdrop)
                    hover, hover_alpha = parse(tokens['hover'])
                    hovered = over(hover, hover_alpha, under)
                    # W13 (BL-046, WCAG 1.4.11): ``--control-edge`` bounds unchecked checkboxes / radios, the switch-off track,
                    # filled and outlined fields and the unrated star: it must read against the surface and against the field fill
                    yield variant, mode, None, f'control edge on {surface}', where, contrast(ctl_edge, under), AA_UI
                    yield variant, mode, None, f'control edge on hover/{surface}', where, contrast(ctl_edge, hovered), AA_UI
                    yield variant, mode, None, f'fg on {surface}', where, contrast(fg, under), AA_TEXT
                    yield variant, mode, None, f'muted on {surface}', where, contrast(muted, under), AA_TEXT
                    yield variant, mode, None, f'fg on hover/{surface}', where, contrast(fg, hovered), AA_TEXT
                    yield variant, mode, None, f'muted on hover/{surface}', where, contrast(muted, hovered), AA_TEXT
                    for key, hue, chroma in accent_templates():
                        acc = accent_rgb(tokens, hue, chroma)
                        soft = over(acc, ACC_SOFT_ALPHA, under)
                        yield variant, mode, key, f'acc text on {surface}', where, contrast(acc, under), AA_TEXT
                        yield variant, mode, key, f'acc text on acc-soft/{surface}', where, contrast(acc, soft), AA_TEXT
                        # W17 (A2-8): the AI chip rests on --hover with accent text (and any accent link on a hovered row)
                        yield variant, mode, key, f'acc text on hover/{surface}', where, contrast(acc, hovered), AA_TEXT
                        yield variant, mode, key, f'fg on acc-soft/{surface}', where, contrast(fg, soft), AA_TEXT
                        # focus ring / checkbox / tab underline / switch: --acc against the surface it sits on (1.4.11)
                        # W13 facet chip: the accent on a 12 % accent tint over the solid surface (control panel, light and dark)
                        chip = over(acc, ACC_SOFT_ALPHA, parse(tokens['solid'])[0])
                        yield variant, mode, key, 'acc text on facet chip', 'solid', contrast(acc, chip), AA_TEXT
                        yield variant, mode, key, f'acc indicator on {surface}', where, contrast(acc, under), AA_UI
                        # W12 ``--dash`` (= --acc until a dashboard colour is set): the eyebrow and the last-bar label are
                        # text, the last bar is a graphic (1.4.11)
                        yield variant, mode, key, f'dash text on {surface}', where, contrast(acc, under), AA_TEXT
                        yield variant, mode, key, f'dash fill on {surface}', where, contrast(acc, under), AA_UI
                    for edge in CUSTOM_DASH_EDGES:
                        dash = hex_to_rgb(clamp_accent(edge, mode))
                        yield variant, mode, None, f'custom dash text on {surface}', f'{where}/{edge}', contrast(dash, under), AA_TEXT
            for key, hue, chroma in accent_templates():
                acc = accent_rgb(tokens, hue, chroma)
                yield variant, mode, key, 'acc-fg on acc', 'any', contrast(accent_fg_rgb(mode), acc), AA_TEXT


def failures() -> list[tuple]:
    return [row for row in matrix() if row[5] < row[6]]


def report() -> str:
    """Worst ratio per (variant, mode, check) over accents, backdrops and surfaces, plus the failures."""
    worst: dict[tuple, tuple] = {}
    count = 0
    for variant, mode, accent, check, where, ratio, minimum in matrix():
        count += 1
        name = re.sub(r'/(glass-2|glass|card|pop)$| on (glass-2|glass|card|pop)$', '', check)
        key = (variant, mode, name, minimum)
        if key not in worst or ratio < worst[key][0]:
            worst[key] = (ratio, accent, where, check)
    lines = [f'{count} token pairs checked', '', '| variant | mode | check | min ratio | where (accent / backdrop / surface) | required |', '|---|---|---|---|---|---|']
    for (variant, mode, name, minimum), (ratio, accent, where, check) in sorted(worst.items()):
        flag = '' if ratio >= minimum else ' FAIL'
        lines.append(f'| {variant} | {mode} | {name} | {ratio:.2f}{flag} | {accent or "-"} / {where} / {check} | {minimum} |')
    bad = failures()
    lines += ['', f'failures: {len(bad)}']
    lines += [f'- {v}/{m}/{a or "-"}: {c} on {w}: {r:.2f} < {mn}' for v, m, a, c, w, r, mn in bad[:40]]
    return '\n'.join(lines)


def informational() -> str:
    """Not enforced: the hairline borders of cards and fields (1.4.11 asks 3:1 only where the boundary is the sole cue)."""
    lines = ['| variant | mode | --border-strong vs card | --border vs card |', '|---|---|---|---|']
    for variant in VARIANTS:
        for mode in MODES:
            tokens = tokens_of(variant, mode)
            bg = next(backdrops(tokens))[1]
            card = surface_under(tokens, 'card', bg)
            row = []
            for name in ('border-strong', 'border'):
                color, alpha = parse(tokens[name])
                row.append(f'{contrast(over(color, alpha, card), card):.2f}')
            lines.append(f'| {variant} | {mode} | {row[0]} | {row[1]} |')
    return '\n'.join(lines)


if __name__ == '__main__':
    print(report())
    print()
    print(informational())
