from __future__ import annotations

import base64
import binascii
import io
import re
from urllib.parse import urlsplit

from PIL import Image, ImageCms, features

# Odoo only preloads the common Pillow plugins: register the WEBP reader explicitly (without it WEBP
# uploads would be rejected as unknown files).
from PIL import WebPImagePlugin  # noqa: F401

from odoo.exceptions import ValidationError
from odoo.tools.image import image_apply_opt, image_fix_orientation

# Shared by W6 (favicon, login background) and W7 (PWA icons).
MAX_IMAGE_BYTES = 2 * 1024 * 1024
MAX_IMAGE_SIDE = 4096
MAX_URL_LENGTH = 2048

PNG_MAGIC = b'\x89PNG\r\n\x1a\n'
JPEG_MAGIC = b'\xff\xd8\xff'

# Colour management needs LittleCMS; without it only the profile is dropped (pixels are kept as they are).
HAS_CMS = features.check('littlecms2')

CONTROL_CHARS = re.compile(r'[\x00-\x1f\x7f-\x9f\u2028\u2029]')
URL_FORBIDDEN = re.compile(r'[\s\x00-\x1f\x7f<>"\'\\`]')


class CheckedImage(bytes):
    """Base64 bytes that already went through the upload pipeline (``glass_check_image`` / ``check_pwa_image``).

    ``ResCompany`` re-validates every picture it is given and leaves only values of this type alone, so one upload is
    processed once (a second lossy JPEG re-encode would degrade it). A JSON client can never send this type.
    """


def _is_complete(data: bytes, fmt: str) -> bool:
    """Whether the file ends where its format says it does.

    Core sets ``ImageFile.LOAD_TRUNCATED_IMAGES = True`` for the whole process, so Pillow decodes a cut-off file
    without complaint: completeness is checked on the container instead (PNG chunk walk to ``IEND``, JPEG end-of-image
    marker, WEBP RIFF size). Bytes after the end are allowed here: the re-encode drops them.
    """
    if fmt == 'PNG':
        pos = len(PNG_MAGIC)
        while pos + 12 <= len(data):
            kind = data[pos + 4:pos + 8]
            pos += 12 + int.from_bytes(data[pos:pos + 4], 'big')
            if kind == b'IEND':
                return pos <= len(data)
        return False
    if fmt == 'JPEG':
        return _jpeg_reaches_end(data)
    return len(data) >= int.from_bytes(data[4:8], 'little') + 8


def _jpeg_reaches_end(data: bytes) -> bool:
    """Whether the first picture of ``data`` ends with its end-of-image marker.

    Walks the markers instead of searching for ``FFD9``: the EXIF thumbnail of a phone photo has its own end marker
    inside a length-prefixed segment, which is skipped here. Entropy-coded bytes (``FF00`` stuffing, restart markers)
    are scanned with ``find``. Every step moves forward and every length is bounds-checked: malformed means ``False``.
    """
    end = len(data)
    pos = 2  # after the start-of-image marker
    while True:
        prefix = data.find(b'\xff', pos)
        if prefix < 0:
            return False
        pos = prefix + 1
        while pos < end and data[pos] == 0xFF:  # fill bytes
            pos += 1
        if pos >= end:
            return False
        marker = data[pos]
        pos += 1
        if marker == 0xD9:
            return True
        if marker in (0x00, 0x01, 0xD8) or 0xD0 <= marker <= 0xD7:  # stuffing, TEM, SOI, RSTn: no length
            continue
        if pos + 2 > end:
            return False
        length = int.from_bytes(data[pos:pos + 2], 'big')
        if length < 2 or pos + length > end:
            return False
        pos += length


def sniff_image_format(data: bytes) -> str | None:
    """Return ``PNG`` / ``JPEG`` / ``WEBP`` from the leading bytes only, else ``None``.

    The extension, the declared mimetype and the file name are never consulted: SVG, HTML, GIF, ICO and
    anything else is ``None``.
    """
    if data.startswith(PNG_MAGIC):
        return 'PNG'
    if data.startswith(JPEG_MAGIC):
        return 'JPEG'
    if len(data) >= 12 and data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        return 'WEBP'
    return None


def _to_srgb(image):
    """Return ``image`` in sRGB pixels with no colour profile left.

    A profile is applied before it is dropped (Display-P3 and CMYK photos keep their look); without LittleCMS, or with
    a profile it cannot use, the pixels stay as they are and CMYK gets core's plain RGB conversion.
    """
    profile = image.info.get('icc_profile')
    if profile and HAS_CMS and image.mode in ('RGB', 'RGBA', 'CMYK'):
        try:
            image = ImageCms.profileToProfile(
                image,
                ImageCms.ImageCmsProfile(io.BytesIO(profile)),
                ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')),
                outputMode='RGBA' if image.mode == 'RGBA' else 'RGB',
            )
        except (ImageCms.PyCMSError, OSError, ValueError):
            pass
    if image.mode == 'CMYK':
        image = image.convert('RGB')
    image.info.pop('icc_profile', None)
    return image


def glass_check_image(env, value, max_bytes: int = MAX_IMAGE_BYTES, max_side: int = MAX_IMAGE_SIDE, output_format=None):
    """Validate an uploaded image (base64 text) and return the *re-encoded* base64 bytes.

    ``env`` only provides translations. Falsy ``value`` means "remove" and returns ``False``. Every failure is a value-free ``ValidationError``.
    ``output_format`` forces ``PNG`` or ``JPEG``; by default JPEG stays JPEG and everything else becomes PNG.
    Pipeline: strict base64 -> byte cap -> magic-byte allowlist (png/jpeg/webp, never SVG) -> header
    dimension cap (before pixels are decoded) -> full decode (truncated files fail) -> orientation and sRGB ->
    one re-encode through ``odoo.tools.image`` so appended or polyglot payloads and metadata do not survive.
    ``image_process`` is deliberately not used: it hands WEBP / unchanged sources back verbatim.
    """
    if value is None or value is False or value == '' or value == b'':
        return False
    invalid = ValidationError(env._('The image must be a valid PNG, JPEG or WEBP file.'))
    if isinstance(value, bytes):
        try:
            value = value.decode('ascii')
        except UnicodeDecodeError:
            raise invalid from None
    if not isinstance(value, str):
        raise invalid
    # cheap bound before decoding: base64 expands by 4/3
    if len(value) > (max_bytes * 4) // 3 + 8:
        raise ValidationError(
            env._('The image is too large (maximum %s MB).', max(1, max_bytes // (1024 * 1024)))
        )
    try:
        data = base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError):
        raise invalid from None
    if not data or len(data) > max_bytes:
        raise ValidationError(
            env._('The image is too large (maximum %s MB).', max(1, max_bytes // (1024 * 1024)))
        )
    fmt = sniff_image_format(data)
    if fmt is None:
        raise invalid
    # Pillow reports a multi-picture JPEG (typical phone photo) as MPO
    accepted = {'JPEG', 'MPO'} if fmt == 'JPEG' else {fmt}
    if not _is_complete(data, fmt):
        raise invalid
    try:
        image = Image.open(io.BytesIO(data))
        if (image.format or '').upper() not in accepted:
            raise invalid
        width, height = image.size
        if not (0 < width <= max_side and 0 < height <= max_side):
            raise ValidationError(
                env._('The image dimensions must not exceed %(side)s x %(side)s pixels.', side=max_side)
            )
        image.load()
    except ValidationError:
        raise
    except Exception:  # noqa: BLE001 - PIL raises many types on hostile input; none is echoed
        raise invalid from None
    image = _to_srgb(image_fix_orientation(image))
    output_format = output_format or ('JPEG' if fmt == 'JPEG' else 'PNG')
    params = {'quality': 90, 'optimize': True} if output_format == 'JPEG' else {'optimize': True}
    try:
        encoded = image_apply_opt(image, output_format, **params)
    except Exception:  # noqa: BLE001
        raise invalid from None
    if len(encoded) > max_bytes:
        raise ValidationError(
            env._('The image is too large (maximum %s MB).', max(1, max_bytes // (1024 * 1024)))
        )
    return CheckedImage(base64.b64encode(encoded))


# W7: PWA picture slots. ``formats`` = accepted *uploaded* formats; ``stored`` = formats kept after the pipeline
# (WEBP always becomes PNG; the manifest icons are stored as PNG because Chrome only accepts a manifest icon that
# declares ``type: image/png``); ``size`` = ('exact', w, h) or ('square_range', min, max).
_ANY = {'PNG', 'JPEG', 'WEBP'}
PWA_IMAGE_RULES = {
    'icon': {'label': 'Android icon', 'formats': _ANY, 'stored': {'PNG'}, 'size': ('exact', 512, 512)},
    'icon_maskable': {'label': 'Android adaptive icon', 'formats': {'PNG'}, 'stored': {'PNG'}, 'size': ('exact', 512, 512)},
    'icon_ios': {'label': 'iPhone and iPad icon', 'formats': _ANY, 'stored': {'PNG', 'JPEG'}, 'size': ('square_range', 180, 1024)},
    'splash': {'label': 'iPhone start screen', 'formats': _ANY, 'stored': {'PNG', 'JPEG'}, 'size': ('exact', 1170, 2532)},
}


def _pwa_slot_label(env, slot: str) -> str:
    """Translated name of a PWA picture slot (literal keys, so the extractor finds the four labels)."""
    return {
        'icon': env._('Android icon'),
        'icon_maskable': env._('Android adaptive icon'),
        'icon_ios': env._('iPhone and iPad icon'),
        'splash': env._('iPhone start screen'),
    }[slot]


def _pwa_size_ok(rule: dict, width: int, height: int) -> bool:
    kind, *args = rule['size']
    if kind == 'exact':
        return (width, height) == tuple(args)
    return width == height and args[0] <= width <= args[1]


def _pwa_size_text(rule: dict) -> str:
    kind, *args = rule['size']
    return '%s x %s' % tuple(args) if kind == 'exact' else 'square, %s to %s' % tuple(args)


def pwa_image_ok(data: bytes, slot: str) -> bool:
    """Whether *stored* (already re-encoded) bytes satisfy the format and dimension rule of ``slot``."""
    rule = PWA_IMAGE_RULES.get(slot)
    if rule is None or sniff_image_format(data) not in rule['stored']:
        return False
    try:
        with Image.open(io.BytesIO(data)) as image:  # header only: no pixels are decoded
            width, height = image.size
    except Exception:  # noqa: BLE001
        return False
    return _pwa_size_ok(rule, width, height)


def _uploaded_format(value) -> str | None:
    """Format named by the first bytes of base64 ``value``, or ``None`` when they cannot be read."""
    if not isinstance(value, (str, bytes)):
        return None
    try:
        return sniff_image_format(base64.b64decode(value[:16]))
    except (binascii.Error, ValueError):
        return None


def check_pwa_image(env, value, slot: str):
    """Validate a PWA picture upload for ``slot`` and return the re-encoded base64 bytes (``False`` removes).

    Runs the shared W6 pipeline (``glass_check_image``) first, then the slot rules: the *uploaded* format
    must be allowed (adaptive icons: PNG only) and the dimensions must match exactly (icons, start screen)
    or be a large enough square (iOS). Errors name the slot and the required size, never the input.
    """
    rule = PWA_IMAGE_RULES[slot]
    label = _pwa_slot_label(env, slot)
    fmt = _uploaded_format(value)
    if fmt is not None and fmt not in rule['formats']:  # before any decoding
        raise ValidationError(env._('%s must be a PNG picture.', label))
    # a slot that stores PNG only gets a JPEG upload encoded straight to PNG: one step, not JPEG then PNG
    encoded = glass_check_image(env, value, output_format=None if 'JPEG' in rule['stored'] else 'PNG')
    if not encoded:
        return False
    with Image.open(io.BytesIO(base64.b64decode(encoded))) as image:
        width, height = image.size
        if not _pwa_size_ok(rule, width, height):
            raise ValidationError(env._('%(label)s must be %(size)s pixels.', label=label, size=_pwa_size_text(rule)))
    return encoded


def image_mimetype(data: bytes) -> str | None:
    """Mimetype of validated stored bytes (png/jpeg only; WEBP is re-encoded to PNG on upload)."""
    return {'PNG': 'image/png', 'JPEG': 'image/jpeg'}.get(sniff_image_format(data))


def check_plain_text(env, value, max_length: int, label: str) -> str:
    """Return ``value`` stripped if it is plain text of at most ``max_length`` characters.

    Rejects non-strings, control / line-separator characters. Markup characters are *allowed* (they are
    inert text everywhere this value is rendered: ``t-esc``, OWL text nodes, ``document.title``).
    """
    if not isinstance(value, str):
        raise ValidationError(env._('%s must be text.', label))
    value = value.strip()
    if len(value) > max_length:
        raise ValidationError(env._('%(label)s is too long (maximum %(max)s characters).', label=label, max=max_length))
    if CONTROL_CHARS.search(value):
        raise ValidationError(env._('%s contains invalid characters.', label))
    return value


def check_https_url(env, value, label: str) -> str:
    """Return ``value`` if it is an ``https://host/...`` URL without credentials, else raise."""
    if not isinstance(value, str):
        raise ValidationError(env._('%s must be an https:// address.', label))
    value = value.strip()
    invalid = ValidationError(env._('%s must be an https:// address.', label))
    if not value or len(value) > MAX_URL_LENGTH or URL_FORBIDDEN.search(value):
        raise invalid
    try:
        parts = urlsplit(value)
        hostname = parts.hostname
    except ValueError:
        raise invalid from None
    if parts.scheme != 'https' or not parts.netloc or not hostname:
        raise invalid
    if '@' in parts.netloc or not value.startswith('https://'):
        raise invalid
    return value
