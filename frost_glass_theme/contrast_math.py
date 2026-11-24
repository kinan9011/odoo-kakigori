"""WCAG colour maths shared by the server (custom accent clamp) and ``tests/contrast.py``.

Pure Python without any Odoo import, so the contrast report can still run as a plain script.
Colours are gamma-encoded sRGB triples in 0..1 unless a function says otherwise.
"""
from __future__ import annotations

import re

AA_TEXT = 4.5
ACC_SOFT_ALPHA = 0.12  # --acc-soft = color-mix(in oklch, var(--acc) 12%, transparent)
# What a custom accent must reach on the worst surface: AA plus a margin, because the 12 % tint blends the accent
# itself into the surface and the surface where that is worst is not exactly the darkest / lightest one.
ACC_MIN_CONTRAST = 4.6

# Worst surface an accent has to be readable on, per mode. Accent text is darkest-allowed on the lightest-allowed
# surface and vice versa, so (with the margin above) one colour per mode stands for the whole matrix: the darkest (light mode) / lightest (dark mode) ``surface_under`` over variants x backdrops x
# surfaces (glass, glass-2, card, pop, solid fallback). ``tests/test_hardening.py`` recomputes both from
# ``primary_variables.scss`` and fails when the tokens drift. The same numbers live in ``core/glass_accent.js``.
ACC_WORST_SURFACE = {
    'light': (0.889832, 0.847688, 0.999260),
    'dark': (0.049783, 0.248835, 0.251372),
}

_HEX = re.compile(r'#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})')


def to_gamma(v: float) -> float:
    return 12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055


def to_linear(v: float) -> float:
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def over(top, alpha, bottom):
    return tuple(t * alpha + b * (1 - alpha) for t, b in zip(top, bottom))


def luminance(rgb) -> float:
    r, g, b = (to_linear(v) for v in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(fg, bg) -> float:
    hi, lo = sorted((luminance(fg), luminance(bg)), reverse=True)
    return (hi + 0.05) / (lo + 0.05)


def hex_to_rgb(value: str) -> tuple[float, float, float]:
    """Parse a validated ``#rgb`` / ``#rrggbb`` colour."""
    if not isinstance(value, str) or not _HEX.fullmatch(value):
        raise ValueError('not a hex colour')
    digits = value[1:]
    if len(digits) == 3:
        digits = ''.join(c + c for c in digits)
    return tuple(int(digits[i:i + 2], 16) / 255 for i in (0, 2, 4))


def rgb_to_hex(rgb) -> str:
    return '#%02x%02x%02x' % tuple(round(min(1.0, max(0.0, v)) * 255) for v in rgb)


def pick_fg(rgb) -> str:
    """Text colour on an accent-filled element: pure black or white, whichever measures better (>= 4.58:1)."""
    lum = luminance(rgb)
    return '#000' if (lum + 0.05) / 0.05 >= 1.05 / (lum + 0.05) else '#fff'


def accent_ok(value: str, mode: str) -> bool:
    """Whether a custom accent is readable as text (and as text on its 12 % tint) on the worst surface of ``mode``.

    The text on an accent-filled element is always black or white (``pick_fg``), so it needs no check of its own.
    """
    acc = hex_to_rgb(value)
    under = ACC_WORST_SURFACE[mode]
    return contrast(acc, under) >= ACC_MIN_CONTRAST and contrast(acc, over(acc, ACC_SOFT_ALPHA, under)) >= ACC_MIN_CONTRAST


def clamp_accent(value: str, mode: str) -> str:
    """Return ``value`` when ``accent_ok``, else the closest readable colour with the same hue.

    Light mode scales the linear-light RGB toward black, dark mode mixes it toward white; black / white always pass,
    so the bisection terminates with a colour that passes.
    """
    if accent_ok(value, mode):
        return value
    linear = [to_linear(v) for v in hex_to_rgb(value)]

    def shifted(t: float) -> str:
        if mode == 'light':
            return rgb_to_hex(to_gamma(v * (1 - t)) for v in linear)
        return rgb_to_hex(to_gamma(v + (1 - v) * t) for v in linear)

    low, high = 0.0, 1.0  # t = 0 is the failing input, t = 1 is black / white
    for _step in range(24):
        middle = (low + high) / 2
        if accent_ok(shifted(middle), mode):
            high = middle
        else:
            low = middle
    return shifted(high)
