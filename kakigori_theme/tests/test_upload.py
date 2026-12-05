from __future__ import annotations

import base64
import io
import random

from PIL import Image, MpoImagePlugin  # noqa: F401 (registers MPO: Odoo only preloads the common plugins)


from odoo.exceptions import AccessError, ValidationError
from odoo.tests import tagged
from odoo.tests.common import TransactionCase, new_test_user

from odoo.addons.kakigori_theme.tools import (
    MAX_IMAGE_BYTES,
    check_https_url,
    check_plain_text,
    glass_check_image,
    sniff_image_format,
)


def make_image(fmt='PNG', size=(8, 8), noise=False, color=(200, 30, 30)):
    image = Image.new('RGB', size, color)
    if noise:
        rng = random.Random(7)
        image.putdata([(rng.randrange(256), rng.randrange(256), rng.randrange(256)) for _ in range(size[0] * size[1])])
    out = io.BytesIO()
    image.save(out, format=fmt)
    return out.getvalue()


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


# 1x1 lossless WEBP (Pillow in the Odoo process cannot always save WEBP, but it must open it)
WEBP_1X1 = base64.b64decode('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==')
SVG = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
SVG_XML = b'<?xml version="1.0"?>\n' + SVG
HTML = b'<html><body><script>alert(1)</script></body></html>'
PNG_MAGIC = b'\x89PNG\r\n\x1a\n'


@tagged('post_install', '-at_install')
class TestImageUpload(TransactionCase):
    """``glass_check_image``: allowlist by magic bytes, caps, re-encode (never trusts name or type)."""

    def _ok(self, data: bytes):
        result = glass_check_image(self.env, b64(data))
        self.assertTrue(result)
        return base64.b64decode(result)

    def test_valid_images_are_reencoded(self):
        for fmt, expected, data in (
            ('PNG', 'PNG', make_image('PNG')),
            ('JPEG', 'JPEG', make_image('JPEG')),
            ('WEBP', 'PNG', WEBP_1X1),
        ):
            with self.subTest(fmt=fmt):
                out = self._ok(data)
                self.assertEqual(sniff_image_format(out), expected)
                Image.open(io.BytesIO(out)).load()

    def test_multi_picture_jpeg_is_accepted(self):
        """Phone photos are MPO files to Pillow although they start like any JPEG."""
        out = io.BytesIO()
        first = Image.new('RGB', (16, 16), (10, 20, 30))
        first.save(out, format='MPO', save_all=True, append_images=[Image.new('RGB', (16, 16), (40, 50, 60))])
        data = out.getvalue()
        self.assertEqual(sniff_image_format(data), 'JPEG')
        self.assertEqual(Image.open(io.BytesIO(data)).format, 'MPO')
        result = base64.b64decode(glass_check_image(self.env, b64(data)))
        self.assertEqual(sniff_image_format(result), 'JPEG')
        self.assertEqual(Image.open(io.BytesIO(result)).format, 'JPEG')

    def test_empty_means_remove(self):
        for value in (False, None, '', b''):
            with self.subTest(value=value):
                self.assertIs(glass_check_image(self.env, value), False)

    def test_rejected_inputs(self):
        png = make_image('PNG', (64, 64), noise=True)
        cases = {
            'svg': b64(SVG),
            'svg with xml header': b64(SVG_XML),
            'svg with leading whitespace': b64(b'  \n' + SVG),
            'html': b64(HTML),
            'html named png (png magic, html body)': b64(PNG_MAGIC + HTML),
            'jpeg magic, html body': b64(b'\xff\xd8\xff\xe0' + HTML),
            'gif': b64(make_image('GIF')),
            'ico': b64(make_image('ICO', (16, 16))),
            'bmp': b64(make_image('BMP')),
            'truncated png': b64(png[: len(png) * 6 // 10]),
            'truncated header': b64(png[:20]),
            'not base64': 'this is *not* base64!!',
            'base64 with spaces': ' ' + b64(png),
            'text': 'hello',
            'number': 7,
            'list': ['a'],
            'dict': {'a': 1},
            'true': True,
            'oversized bytes': b64(PNG_MAGIC + b'\x00' * (MAX_IMAGE_BYTES + 10)),
            'empty png': b64(PNG_MAGIC),
        }
        for label, value in cases.items():
            with self.subTest(label):
                with self.assertRaises(ValidationError):
                    glass_check_image(self.env, value)

    def test_dimensions_are_capped_before_decoding(self):
        wide = make_image('PNG', (5000, 10))
        self.assertLess(len(wide), MAX_IMAGE_BYTES)
        with self.assertRaises(ValidationError):
            glass_check_image(self.env, b64(wide))
        # exactly at the limit is fine
        self._ok(make_image('PNG', (4096, 8)))
        tall = make_image('JPEG', (10, 4097))
        with self.assertRaises(ValidationError):
            glass_check_image(self.env, b64(tall))

    def test_appended_payload_does_not_survive(self):
        png = make_image('PNG', (8, 8))
        out = self._ok(png + b'<script>alert(1)</script>MARKER')
        self.assertNotIn(b'MARKER', out)
        self.assertNotIn(b'<script', out)

    def test_metadata_is_dropped(self):
        image = Image.new('RGB', (8, 8), (1, 2, 3))
        info = Image.Exif()
        info[0x010E] = 'SECRET-DESCRIPTION'
        buf = io.BytesIO()
        image.save(buf, format='JPEG', exif=info)
        self.assertIn(b'SECRET-DESCRIPTION', buf.getvalue())
        self.assertNotIn(b'SECRET-DESCRIPTION', self._ok(buf.getvalue()))

    def test_error_text_never_echoes_input(self):
        secret = 'SECRET-VALUE-123'
        for value in (secret, b64(secret.encode())):
            with self.assertRaises(ValidationError) as caught:
                glass_check_image(self.env, value)
            self.assertNotIn(secret, str(caught.exception))

    def test_sniffing_ignores_everything_but_magic(self):
        self.assertIsNone(sniff_image_format(SVG))
        self.assertIsNone(sniff_image_format(b'GIF89a....'))
        self.assertIsNone(sniff_image_format(b'RIFF\x00\x00\x00\x00WAVE'))
        self.assertEqual(sniff_image_format(PNG_MAGIC + b'x'), 'PNG')
        self.assertEqual(sniff_image_format(b'RIFF\x00\x00\x00\x00WEBPxxxx'), 'WEBP')


@tagged('post_install', '-at_install')
class TestTextAndUrlChecks(TransactionCase):

    def test_plain_text(self):
        self.assertEqual(check_plain_text(self.env, '  Hello <b>x</b> ', 40, 'Name'), 'Hello <b>x</b>')
        self.assertEqual(check_plain_text(self.env, '', 40, 'Name'), '')
        self.assertEqual(check_plain_text(self.env, 'é' * 40, 40, 'Name'), 'é' * 40)
        for bad in ('x' * 41, 'a\x00b', 'a\nb', 'a\rb', 'a\tb', 'a b', 'a\x7fb', 'a\x85b', 7, None, ['a'], True):
            with self.subTest(bad=bad):
                with self.assertRaises(ValidationError):
                    check_plain_text(self.env, bad, 40, 'Name')

    def test_https_urls(self):
        for good in ('https://help.example.com', 'https://help.example.com/a/b?c=d#e', 'https://example.com:8443/x'):
            with self.subTest(good=good):
                self.assertEqual(check_https_url(self.env, good, 'Link'), good)
        for bad in (
            'javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,<script>alert(1)</script>',
            'http://example.com', '//example.com', 'ftp://example.com', 'https:example.com', 'https:///x',
            'https://user@example.com', 'https://user:pw@example.com', 'https://exa mple.com', ' https://x.y/ a',
            'https://example.com/"><script>', "https://example.com/'", 'https://example.com/<', 'https://example.com\\@evil.com',
            'https://example.com/\x00', 'https://example.com/\nx', 'https://' + 'a' * 2100 + '.com',
            'vbscript:x', 'file:///etc/passwd', '', ' ', 7, None, ['https://a.b'], True,
        ):
            with self.subTest(bad=bad):
                with self.assertRaises(ValidationError):
                    check_https_url(self.env, bad, 'Link')


@tagged('post_install', '-at_install')
class TestUploadStorage(TransactionCase):
    """Uploads through the drawer endpoint and through any other write path."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.env.company
        cls.admin = new_test_user(cls.env, login='glass_upload_admin', groups='base.group_system')
        cls.user = new_test_user(cls.env, login='glass_upload_user', groups='base.group_user,base.group_erp_manager')
        for user in (cls.admin, cls.user):
            user.company_ids = [(4, cls.company.id)]
            user.company_id = cls.company

    def _save(self, vals, user=None):
        return self.company.with_user(user or self.admin).glass_save_options(vals)

    def test_pictures_are_stored_reencoded_and_flagged(self):
        png = make_image('PNG', (16, 16))
        result = self._save({'glass_favicon': b64(png), 'glass_login_bg_image': b64(make_image('JPEG', (32, 18)))})
        self.assertTrue(result['has_favicon'])
        self.assertTrue(result['has_login_bg'])
        self.assertFalse([v for v in result.values() if isinstance(v, (bytes, bytearray))])
        self.assertTrue(all(len(str(v)) < 300 for v in result.values()), 'binary data leaked into the client payload')
        company = self.company.sudo().with_context(bin_size=False)
        self.assertEqual(sniff_image_format(base64.b64decode(company.favicon)), 'PNG')
        self.assertEqual(sniff_image_format(base64.b64decode(company.glass_login_bg_image)), 'JPEG')

    def test_remove(self):
        self._save({'glass_login_bg_image': b64(make_image('PNG'))})
        self.assertTrue(self.company.sudo()._glass_client_values()['has_login_bg'])
        result = self._save({'glass_login_bg_image': False})
        self.assertFalse(result['has_login_bg'])

    def test_bad_upload_rejects_the_whole_call(self):
        before = self.company.sudo()._glass_clean()
        favicon_before = self.company.sudo().with_context(bin_size=False).favicon
        for bad in (b64(SVG), b64(PNG_MAGIC + HTML), 'AAAA', 5, b64(make_image('GIF'))):
            with self.subTest(bad=bad):
                with self.assertRaises(ValidationError):
                    self._save({'glass_login_design': 'split', 'glass_favicon': bad})
        self.assertEqual(self.company.sudo()._glass_clean(), before)
        self.assertEqual(self.company.sudo().with_context(bin_size=False).favicon, favicon_before)

    def test_other_write_paths_cannot_store_svg(self):
        for field in ('favicon', 'glass_login_bg_image'):
            for payload in (SVG, SVG_XML, HTML, b'plain text'):
                with self.subTest(field=field, payload=payload[:12]):
                    with self.assertRaises(ValidationError):
                        self.company.sudo().write({field: base64.b64encode(payload)})

    def test_favicon_keeps_core_formats(self):
        """Core's favicon formats are stored byte for byte (ICO and GIF cannot go through the raster pipeline)."""
        for data in (make_image('PNG'), make_image('ICO', (16, 16)), make_image('GIF'), WEBP_1X1):
            self.company.sudo().write({'favicon': base64.b64encode(data)})
            self.assertEqual(base64.b64decode(self.company.sudo().with_context(bin_size=False).favicon), data)
        self.company.sudo().write({'favicon': False})
        self.assertFalse(self.company.sudo().with_context(bin_size=True).favicon)

    def test_legacy_favicon_does_not_block_other_pictures(self):
        """A favicon stored before this module (core allows an SVG) must not make saving the login background fail."""
        attachments = self.env['ir.attachment'].sudo()
        attachments.search([('res_model', '=', 'res.company'), ('res_id', '=', self.company.id), ('res_field', '=', 'favicon')]).unlink()
        attachments.create({
            'name': 'favicon', 'res_model': 'res.company', 'res_id': self.company.id, 'res_field': 'favicon', 'raw': SVG,
        })
        self.company.sudo().write({'glass_login_bg_image': base64.b64encode(make_image('JPEG', (32, 18)))})
        with self.assertRaises(ValidationError):  # writing the favicon itself is still checked
            self.company.sudo().write({'favicon': base64.b64encode(SVG)})

    def test_login_background_rejects_formats_the_helper_never_produces(self):
        for data in (make_image('GIF'), make_image('ICO', (16, 16))):
            with self.assertRaises(ValidationError):
                self.company.sudo().write({'glass_login_bg_image': base64.b64encode(data)})

    def test_non_admin_cannot_upload(self):
        for key in ('glass_favicon', 'glass_login_bg_image'):
            with self.assertRaises(AccessError):
                self._save({key: b64(make_image('PNG'))}, user=self.user)
        with self.assertRaises(AccessError):
            self.company.with_user(self.user).write({'glass_login_bg_image': base64.b64encode(make_image('PNG'))})
