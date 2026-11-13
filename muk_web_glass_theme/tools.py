from __future__ import annotations

import base64
import binascii
import io
import re
import threading
from urllib.parse import urlsplit

from PIL import Image, ImageFile

# Odoo only preloads the common Pillow plugins: register the WEBP reader explicitly (without it WEBP
# uploads would be rejected as unknown files).
from PIL import WebPImagePlugin  # noqa: F401

from odoo.exceptions import ValidationError
from odoo.tools.image import image_apply_opt, image_fix_orientation

# Shared by W6 (favicon, login background) and W7 (PWA icons).
MAX_IMAGE_BYTES = 2 * 1024 * 1024
MAX_IMAGE_SIDE = 4096
MAX_URL_LENGTH = 2048

# Core (ir_actions_report) sets ImageFile.LOAD_TRUNCATED_IMAGES = True process-wide; the check below flips it for
# the duration of one decode, so the flip is serialized to always restore the original value.
_DECODE_LOCK = threading.Lock()

PNG_MAGIC = b'\x89PNG\r\n\x1a\n'
JPEG_MAGIC = b'\xff\xd8\xff'

CONTROL_CHARS = re.compile(r'[\x00-\x1f\x7f-\x9f  ]')
URL_FORBIDDEN = re.compile(r'[\s\x00-\x1f\x7f<>"\'\\`]')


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


def glass_check_image(env, value, max_bytes: int = MAX_IMAGE_BYTES, max_side: int = MAX_IMAGE_SIDE):
    """Validate an uploaded image (base64 text) and return the *re-encoded* base64 bytes.

    ``env`` only provides translations. Falsy ``value`` means "remove" and returns ``False``. Every failure is a value-free ``ValidationError``.
    Pipeline: strict base64 -> byte cap -> magic-byte allowlist (png/jpeg/webp, never SVG) -> header
    dimension cap (before pixels are decoded) -> full decode (truncated files fail) -> re-encode through
    ``odoo.tools.image`` so appended or polyglot payloads and metadata do not survive.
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
    with _DECODE_LOCK:
        previous_truncated = ImageFile.LOAD_TRUNCATED_IMAGES
        ImageFile.LOAD_TRUNCATED_IMAGES = False
        try:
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
        finally:
            ImageFile.LOAD_TRUNCATED_IMAGES = previous_truncated
    image = image_fix_orientation(image)
    output_format = 'JPEG' if fmt == 'JPEG' else 'PNG'
    params = {'quality': 90, 'optimize': True} if output_format == 'JPEG' else {'optimize': True}
    try:
        encoded = image_apply_opt(image, output_format, **params)
    except Exception:  # noqa: BLE001
        raise invalid from None
    if len(encoded) > max_bytes:
        raise ValidationError(
            env._('The image is too large (maximum %s MB).', max(1, max_bytes // (1024 * 1024)))
        )
    return base64.b64encode(encoded)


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
