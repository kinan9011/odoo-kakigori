"""W11 hardening: accent contrast clamp, mail footer translations, picture write path and public routes,
validation nits, dashboard conversion. Every test here failed on the W10 code (see HANDOFF)."""
from __future__ import annotations

import base64
import hashlib
import io
import random
import re
import struct
import threading
import unicodedata
import unittest
import zlib
from pathlib import Path
from unittest import mock

from PIL import Image, ImageFile

from odoo import Command, fields
from odoo.exceptions import ValidationError
from odoo.tests import tagged
from odoo.tests.common import HttpCase, TransactionCase, new_test_user

from odoo.addons.kakigori_theme import contrast_math
from odoo.addons.kakigori_theme.models.res_company import ACCENT_TEMPLATES
from odoo.addons.kakigori_theme.tools import glass_check_image

from . import contrast
from .test_upload import b64, make_image
from .common import skip_if_website

MODULE = Path(__file__).parents[1]
DASHBOARD_QUERY_BUDGET = 20  # measured: 16 on an empty database (the W10 estimate was 19-22)
PNG_MAGIC = b'\x89PNG\r\n\x1a\n'


def png_chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))


def png_header_only(width: int, height: int) -> bytes:
    """A PNG that announces ``width`` x ``height`` and carries no pixels (what a hostile upload looks like)."""
    return PNG_MAGIC + png_chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))


# ---------------------------------------------------------------------------
# BL-009 / BL-019: custom accent contrast
# ---------------------------------------------------------------------------

# (accent, mode, readable on the worst surface). Mirrored by static/tests/glass_accent.test.js.
ACCENT_CASES = (
    ('#ffee00', 'light', False),
    ('#f8f8f8', 'light', False),
    ('#101010', 'dark', False),
    ('#000', 'dark', False),
    ('#fff', 'light', False),
    ('#123456', 'light', True),
    ('#112233', 'light', True),
    ('#000', 'light', True),
    ('#fff', 'dark', True),
    ('#abc', 'dark', True),
)
# (accent, text colour on an accent-filled element). Same table in the HOOT test.
FOREGROUND_CASES = (
    ('#f59e0b', '#000'),
    ('#7cb342', '#000'),
    ('#2f5bd3', '#fff'),
    ('#000', '#fff'),
    ('#fff', '#000'),
    ('#767676', '#000'),
    ('#009688', '#000'),
)


@tagged('post_install', '-at_install')
class TestAccentContrast(TransactionCase):

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.company = cls.env.company
        cls.admin = new_test_user(cls.env, login='glass_w11_admin', groups='base.group_system')
        cls.admin.company_ids = [(4, cls.company.id)]
        cls.admin.company_id = cls.company

    def _save(self, vals):
        return self.company.with_user(self.admin).glass_save_options(vals)

    def test_worst_surface_constants_follow_the_tokens(self):
        """The two constants are recomputed from primary_variables.scss: a token change that moves them fails here."""
        for mode, rgb in contrast.worst_accent_surfaces().items():
            for expected, stored in zip(rgb, contrast_math.ACC_WORST_SURFACE[mode]):
                self.assertAlmostEqual(expected, stored, places=5, msg=mode)

    def test_js_constants_equal_the_python_constants(self):
        js = (MODULE / 'static/src/core/glass_accent.js').read_text()
        for mode, rgb in contrast_math.ACC_WORST_SURFACE.items():
            match = re.search(rf'{mode}:\s*\[([\d.]+),\s*([\d.]+),\s*([\d.]+)\]', js)
            self.assertTrue(match, mode)
            for stored, expected in zip(match.groups(), rgb):
                self.assertAlmostEqual(float(stored), expected, places=5, msg=mode)

    def test_accent_ok_cases(self):
        for value, mode, expected in ACCENT_CASES:
            with self.subTest(value=value, mode=mode):
                self.assertIs(contrast_math.accent_ok(value, mode), expected)

    def test_clamped_accent_is_readable_on_every_real_surface(self):
        """The worst-surface shortcut is sound: a colour that passes it passes every surface x backdrop of the matrix,
        as text and as text on its 12 % tint."""
        rng = random.Random(11)
        samples = [f'#{rng.randrange(1 << 24):06x}' for _n in range(150)] + ['#ffff00', '#ffffff', '#000000', '#808080']
        for mode in contrast.MODES:
            surfaces = [
                contrast.surface_under(tokens, surface, backdrop)
                for variant in contrast.VARIANTS
                for tokens in (contrast.tokens_of(variant, mode),)
                for _where, backdrop in contrast.backdrops(tokens)
                for surface in (*contrast.SURFACES, 'solid')
            ]
            for value in samples:
                clamped = contrast_math.clamp_accent(value, mode)
                acc = contrast_math.hex_to_rgb(clamped)
                with self.subTest(value=value, mode=mode, clamped=clamped):
                    self.assertTrue(contrast_math.accent_ok(clamped, mode))
                    for under in surfaces:
                        self.assertGreaterEqual(contrast.contrast(acc, under), 4.5)
                        self.assertGreaterEqual(contrast.contrast(acc, contrast.over(acc, 0.12, under)), 4.5)

    def test_clamp_keeps_good_colours_and_the_hue(self):
        for value, mode, ok in ACCENT_CASES:
            if ok:
                self.assertEqual(contrast_math.clamp_accent(value, mode), value)
        # a yellow stays a yellow (red >= green > blue) while it darkens
        r, g, b = contrast_math.hex_to_rgb(contrast_math.clamp_accent('#ffee00', 'light'))
        self.assertGreaterEqual(r, g)
        self.assertGreater(g, b)
        self.assertLess(contrast_math.luminance((r, g, b)), contrast_math.luminance((1, 0.93, 0)))
        # the extremes terminate on a passing colour
        for mode in ('light', 'dark'):
            for value in ('#000000', '#ffffff'):
                self.assertTrue(contrast_math.accent_ok(contrast_math.clamp_accent(value, mode), mode))

    def test_foreground_is_the_better_of_black_and_white(self):
        for value, expected in FOREGROUND_CASES:
            with self.subTest(value=value):
                self.assertEqual(contrast_math.pick_fg(contrast_math.hex_to_rgb(value)), expected)
        # BL-019: no accent gets less than AA text on its fill (the old #111 / 0.19 rule gave 4.32:1 at the crossover)
        for level in range(256):
            rgb = (level / 255,) * 3
            fg = (0.0,) * 3 if contrast_math.pick_fg(rgb) == '#000' else (1.0,) * 3
            self.assertGreaterEqual(contrast_math.contrast(fg, rgb), 4.5, level)
        for value in ('#767676', '#777777', '#707070', '#808080'):
            rgb = contrast_math.hex_to_rgb(value)
            fg = (0.0,) * 3 if contrast_math.pick_fg(rgb) == '#000' else (1.0,) * 3
            self.assertGreaterEqual(contrast_math.contrast(fg, rgb), 4.5, value)

    def test_clean_clamps_what_reaches_the_client(self):
        """Values written around the drawer (SQL, import, settings form) are clamped when delivered."""
        self.env.cr.execute(
            'UPDATE res_company SET glass_accent_custom_light = %s, glass_accent_custom_dark = %s WHERE id = %s',
            ('#ffee00', '#101010', self.company.id),
        )
        self.env.invalidate_all()
        clean = self.company._glass_clean()
        self.assertEqual(clean['glass_accent_custom_light'], contrast_math.clamp_accent('#ffee00', 'light'))
        self.assertEqual(clean['glass_accent_custom_dark'], contrast_math.clamp_accent('#101010', 'dark'))
        self.assertNotEqual(clean['glass_accent_custom_light'], '#ffee00')
        self.assertTrue(contrast_math.accent_ok(clean['glass_accent_custom_light'], 'light'))
        # a readable colour is delivered untouched
        self.env.cr.execute('UPDATE res_company SET glass_accent_custom_light = %s WHERE id = %s', ('#123456', self.company.id))
        self.env.invalidate_all()
        self.assertEqual(self.company._glass_clean()['glass_accent_custom_light'], '#123456')

    def test_save_stores_the_clamped_colour_and_returns_it(self):
        result = self._save({'glass_accent_custom_light': '#ffee00', 'glass_accent_custom_dark': '#101010'})
        light, dark = result['accent_custom_light'], result['accent_custom_dark']
        self.assertEqual(light, contrast_math.clamp_accent('#ffee00', 'light'))
        self.assertEqual(dark, contrast_math.clamp_accent('#101010', 'dark'))
        stored = self.company.sudo()
        self.assertEqual((stored.glass_accent_custom_light, stored.glass_accent_custom_dark), (light, dark))
        # the grammar check stays in front of the clamp
        for bad in ('#ffee0', 'yellow', '#ffee00;}', 7):
            with self.assertRaises(ValidationError):
                self._save({'glass_accent_custom_light': bad})
        self.assertEqual(self._save({'glass_accent_custom_light': False})['accent_custom_light'], '')

    def test_templates_are_not_touched(self):
        """Clamping only concerns custom accents: the 16 templates stay as shipped."""
        self.assertEqual(len(ACCENT_TEMPLATES), 16)
        self.assertEqual(self._save({'glass_accent_template': 'amber'})['accent_template'], 'amber')


# ---------------------------------------------------------------------------
# BL-015: mail footer keeps core's translations
# ---------------------------------------------------------------------------

@tagged('post_install', '-at_install')
class TestMailFooterTranslation(TransactionCase):

    def _render(self, template: str, lang: str) -> str:
        company = self.env.company
        message = self.env['mail.message'].create({
            'body': '<p>Hello</p>', 'model': 'res.partner', 'res_id': company.partner_id.id, 'message_type': 'comment',
        })
        values = {
            'message': message, 'company': company, 'lang': lang, 'show_unfollow': True,
            'subtype': self.env.ref('mail.mt_comment'), 'author_user': self.env.ref('base.user_admin'),
            'email_notification_force_header': False, 'email_notification_allow_header': False,
            'email_notification_force_footer': True, 'email_notification_allow_footer': True,
            'has_button_access': False, 'is_discussion': True, 'subtitles': [], 'tracking_values': [],
            'email_add_signature': False, 'signature': '', 'record_name': 'Doc', 'model_description': 'document',
            'record': company.partner_id,
        }
        qweb = self.env['ir.qweb'].with_context(lang=lang)
        return str(qweb._render(template, values, minimal_qcontext=True))

    def test_core_terms_stay_translated_when_not_debranded(self):
        self.env['res.lang']._activate_lang('de_DE')
        self.env['ir.module.module']._load_module_terms(['mail'], ['de_DE'])
        self.env.company.sudo().write({'glass_debrand': False})
        for template in ('mail.mail_notification_layout', 'mail.mail_notification_light'):
            with self.subTest(template=template):
                html = self._render(template, 'de_DE')
                self.assertIn('Unterstützt durch', html)
                self.assertIn('Nicht mehr folgen', html)
                self.assertIn('utm_medium=email', html)
                self.assertNotIn('Powered by', html)
                self.assertNotIn('>Unfollow<', html)

    def test_debranded_footer_keeps_the_unfollow_link_only(self):
        self.env.company.sudo().write({'glass_debrand': True, 'glass_debrand_email': True})
        for template in ('mail.mail_notification_layout', 'mail.mail_notification_light'):
            with self.subTest(template=template):
                html = self._render(template, 'en_US')
                self.assertIn('/mail/unfollow', html)
                self.assertEqual(html.count('mail_unfollow'), 1)
                self.assertNotIn('odoo.com', html)
                self.assertNotIn('Powered by', html)


# ---------------------------------------------------------------------------
# BL-020 / BL-028: picture write path
# ---------------------------------------------------------------------------

@tagged('post_install', '-at_install')
class TestPictureWritePath(TransactionCase):
    """Whatever the write path, a picture is capped, decoded and re-encoded exactly like a drawer upload."""

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.company = cls.env.company
        cls.admin = new_test_user(cls.env, login='glass_w11_pics', groups='base.group_system')
        cls.admin.company_ids = [(4, cls.company.id)]
        cls.admin.company_id = cls.company

    def _stored(self, company, field):
        return base64.b64decode(company.sudo().with_context(bin_size=False)[field])

    def test_create_with_a_valid_splash_keeps_its_size(self):
        splash = make_image('PNG', (1170, 2532))
        company = self.env['res.company'].with_user(self.admin).create({'name': 'Splash Co', 'glass_pwa_splash': b64(splash)})
        with Image.open(io.BytesIO(self._stored(company, 'glass_pwa_splash'))) as image:
            self.assertEqual(image.size, (1170, 2532), 'core must not downsize the exact-size start screen on create')

    def test_create_rejects_what_the_drawer_rejects(self):
        for field, value in (
            ('glass_login_bg_image', b'<svg xmlns="http://www.w3.org/2000/svg"/>'),
            ('glass_pwa_icon', make_image('PNG', (64, 64))),
            ('glass_pwa_icon_ios', png_header_only(60000, 60000)),
        ):
            with self.subTest(field=field):
                with self.assertRaises(ValidationError):
                    self.env['res.company'].with_user(self.admin).create({'name': 'Bad Co', field: base64.b64encode(value)})

    def test_plain_write_has_a_byte_cap(self):
        big = make_image('PNG', (900, 900), noise=True)
        self.assertGreater(len(big), 2 * 1024 * 1024)
        with self.assertRaises(ValidationError):
            self.company.with_user(self.admin).write({'glass_login_bg_image': base64.b64encode(big)})
        self.assertFalse(self.company.sudo().with_context(bin_size=True).glass_login_bg_image)

    def test_plain_write_has_a_dimension_cap_for_every_slot(self):
        for field in ('glass_pwa_icon_ios', 'glass_login_bg_image'):
            with self.subTest(field=field):
                with self.assertRaises(ValidationError):
                    self.company.with_user(self.admin).write({field: base64.b64encode(png_header_only(60000, 60000))})

    def test_icon_ios_has_a_maximum(self):
        for side, ok in ((180, True), (1024, True), (1025, False), (179, False)):
            with self.subTest(side=side):
                value = base64.b64encode(make_image('PNG', (side, side)))
                if ok:
                    self.company.with_user(self.admin).write({'glass_pwa_icon_ios': value})
                else:
                    with self.assertRaises(ValidationError):
                        self.company.with_user(self.admin).write({'glass_pwa_icon_ios': value})

    def test_plain_write_reencodes_and_drops_appended_payloads(self):
        payload = b'<script>alert(1)</script>'
        for field in ('glass_login_bg_image', 'glass_pwa_icon'):
            size = (512, 512) if field == 'glass_pwa_icon' else (32, 32)
            with self.subTest(field=field):
                self.company.with_user(self.admin).write({field: base64.b64encode(make_image('PNG', size) + payload)})
                self.assertNotIn(payload, self._stored(self.company, field))

    def test_webp_through_plain_write_is_stored_as_png(self):
        webp = base64.b64decode('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==')
        self.company.with_user(self.admin).write({'glass_login_bg_image': base64.b64encode(webp)})
        self.assertTrue(self._stored(self.company, 'glass_login_bg_image').startswith(PNG_MAGIC))

    def test_removing_a_picture_still_works(self):
        self.company.with_user(self.admin).write({'glass_login_bg_image': base64.b64encode(make_image('PNG'))})
        self.company.with_user(self.admin).write({'glass_login_bg_image': False})
        self.assertFalse(self.company.sudo().with_context(bin_size=True).glass_login_bg_image)

    def test_the_drawer_path_is_not_reencoded_twice(self):
        """JPEG is lossy: the bytes stored by the drawer are the output of one pipeline run, not two."""
        original = base64.b64encode(make_image('JPEG', (64, 48), noise=True))
        expected = base64.b64decode(glass_check_image(self.env, original))
        self.company.with_user(self.admin).glass_save_options({'glass_login_bg_image': original.decode()})
        self.assertEqual(self._stored(self.company, 'glass_login_bg_image'), expected)

    def test_a_client_cannot_skip_the_check_with_a_context_flag(self):
        with self.assertRaises(ValidationError):
            self.company.with_user(self.admin).with_context(glass_images_checked=True).write(
                {'glass_login_bg_image': base64.b64encode(b'<svg/>')}
            )

    def test_favicon_has_a_byte_cap(self):
        with self.assertRaises(ValidationError):
            self.company.sudo().write({'favicon': base64.b64encode(PNG_MAGIC + b'\x00' * (2 * 1024 * 1024 + 1))})

    def test_truncated_upload_is_rejected_and_the_global_flag_is_never_touched(self):
        """BL-028: the check must not flip ``ImageFile.LOAD_TRUNCATED_IMAGES`` (core sets it True process-wide)."""
        self.assertTrue(ImageFile.LOAD_TRUNCATED_IMAGES, 'core (ir_actions_report) sets it at import')
        seen = []
        real_load = ImageFile.ImageFile.load

        def spy(image):
            seen.append(ImageFile.LOAD_TRUNCATED_IMAGES)
            return real_load(image)

        for fmt in ('PNG', 'JPEG'):
            data = make_image(fmt, (200, 200), noise=True)
            with mock.patch.object(ImageFile.ImageFile, 'load', spy):
                with self.assertRaises(ValidationError, msg=fmt):
                    glass_check_image(self.env, b64(data[: len(data) // 2]))
                self.assertTrue(glass_check_image(self.env, b64(data)), fmt)
        self.assertTrue(seen)
        self.assertTrue(all(seen), 'the flag was False while an upload was decoded')
        self.assertTrue(ImageFile.LOAD_TRUNCATED_IMAGES)

    def test_a_concurrent_decode_never_sees_the_flag_flipped(self):
        data = make_image('PNG', (200, 200), noise=True)
        states = []
        stop = threading.Event()

        def watch():
            while not stop.is_set():
                states.append(ImageFile.LOAD_TRUNCATED_IMAGES)

        thread = threading.Thread(target=watch)
        thread.start()
        try:
            for _n in range(5):
                glass_check_image(self.env, b64(data))
        finally:
            stop.set()
            thread.join()
        self.assertTrue(states)
        self.assertTrue(all(states))


# ---------------------------------------------------------------------------
# BL-026 / BL-027: public picture routes
# ---------------------------------------------------------------------------

@tagged('post_install', '-at_install')
class TestPicturePublicRoutes(HttpCase):

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.company = cls.env.company
        cls.admin = cls.env.ref('base.user_admin')

    def _save(self, vals):
        return self.company.with_user(self.admin).glass_save_options(vals)

    def _checksum(self, field):
        attachment = self.env['ir.attachment'].sudo().search(
            [('res_model', '=', 'res.company'), ('res_id', '=', self.company.id), ('res_field', '=', field)])
        self.assertEqual(len(attachment), 1)
        return attachment.checksum

    def test_a_matching_etag_is_answered_without_reading_the_file(self):
        self._save({'glass_pwa_icon': b64(make_image('PNG', (512, 512))), 'glass_login_bg_image': b64(make_image('PNG')),
                    'glass_login_bg': 'picture'})
        for url in ('/web/glass/pwa/icon', '/web/glass/login_background'):
            with self.subTest(url=url):
                etag = self.url_open(url).headers['ETag']
                with mock.patch.object(type(self.env['ir.attachment']), '_file_read', side_effect=AssertionError('file read')):
                    response = self.url_open(url, headers={'If-None-Match': etag})
                self.assertEqual(response.status_code, 304)
                self.assertEqual(response.content, b'')
                self.assertEqual(response.headers['ETag'], etag)
                self.assertEqual(response.headers['Cache-Control'], 'no-cache')
                self.assertEqual(response.headers['Vary'], 'Cookie')
                self.assertEqual(response.headers['X-Content-Type-Options'], 'nosniff')

    def test_the_etag_is_still_the_sha1_of_the_bytes(self):
        """Browser caches filled before W11 stay valid."""
        self._save({'glass_pwa_icon': b64(make_image('PNG', (512, 512)))})
        response = self.url_open('/web/glass/pwa/icon')
        self.assertEqual(response.headers['ETag'], '"%s"' % hashlib.sha1(response.content).hexdigest())
        self.assertEqual(response.headers['Vary'], 'Cookie')
        self.assertEqual(self.url_open('/web/glass/pwa/icon', headers={'If-None-Match': '"other"'}).status_code, 200)

    def test_a_stale_etag_gets_the_new_picture(self):
        self._save({'glass_pwa_icon': b64(make_image('PNG', (512, 512)))})
        old = self.url_open('/web/glass/pwa/icon').headers['ETag']
        self._save({'glass_pwa_icon': b64(make_image('PNG', (512, 512), color=(1, 2, 3)))})
        response = self.url_open('/web/glass/pwa/icon', headers={'If-None-Match': old})
        self.assertEqual(response.status_code, 200)
        self.assertNotEqual(response.headers['ETag'], old)

    def test_a_stored_oversized_picture_is_not_served(self):
        self._save({'glass_pwa_icon': b64(make_image('PNG', (512, 512)))})
        self.env['ir.attachment'].sudo().search(
            [('res_model', '=', 'res.company'), ('res_id', '=', self.company.id), ('res_field', '=', 'glass_pwa_icon')]
        ).write({'raw': PNG_MAGIC + b'\x00' * (2 * 1024 * 1024 + 1)})
        self.env.flush_all()
        self.assertEqual(self.url_open('/web/glass/pwa/icon').status_code, 404)

    @skip_if_website
    def test_version_follows_the_picture_bytes_only(self):
        self._save({'glass_login_bg_image': b64(make_image('PNG')), 'glass_login_bg': 'picture'})
        first = re.search(r'/web/glass/login_background\?v=([^"&]+)', self.url_open('/web/login').text).group(1)
        self.assertEqual(first, self._checksum('glass_login_bg_image')[:12])
        self.assertRegex(first, r'^[0-9a-f]{12}$')
        self.company.sudo().write({'street': 'Changed Street 1', 'glass_variant': 'aurora'})
        second = re.search(r'/web/glass/login_background\?v=([^"&]+)', self.url_open('/web/login').text).group(1)
        self.assertEqual(second, first, 'an unrelated write must not change the picture URL')
        self._save({'glass_login_bg_image': b64(make_image('PNG', color=(5, 5, 5)))})
        third = re.search(r'/web/glass/login_background\?v=([^"&]+)', self.url_open('/web/login').text).group(1)
        self.assertNotEqual(third, first)

    def test_no_write_time_leaks_into_public_pages(self):
        self._save({'glass_login_bg_image': b64(make_image('PNG')), 'glass_login_bg': 'picture', 'glass_pwa_icon': b64(make_image('PNG', (512, 512)))})
        epoch = str(int(self.company.sudo().write_date.timestamp()))
        self.assertNotIn(epoch, self.url_open('/web/login').text)
        self.assertNotIn(epoch, self.url_open('/web/manifest.webmanifest').text)

    def test_values_of_values_carry_the_checksum(self):
        self._save({'glass_pwa_icon': b64(make_image('PNG', (512, 512)))})
        values = self.company.sudo()._glass_pwa_values()
        self.assertEqual(values['pictures'], {'icon': '/web/glass/pwa/icon?v=%s' % self._checksum('glass_pwa_icon')[:12]})


# ---------------------------------------------------------------------------
# BL-029: validation nits
# ---------------------------------------------------------------------------

@tagged('post_install', '-at_install')
class TestValidationNits(TransactionCase):

    def test_picture_messages_list_the_accepted_formats(self):
        company = self.env.company.sudo()
        with self.assertRaises(ValidationError) as favicon:
            company.write({'favicon': base64.b64encode(b'<svg xmlns="http://www.w3.org/2000/svg"/>')})
        for kind in ('PNG', 'JPEG', 'WEBP', 'ICO', 'GIF'):
            self.assertIn(kind, str(favicon.exception.args[0]))
        with self.assertRaises(ValidationError) as background:
            company.write({'glass_login_bg_image': base64.b64encode(b'<svg xmlns="http://www.w3.org/2000/svg"/>')})
        for kind in ('PNG', 'JPEG', 'WEBP'):
            self.assertIn(kind, str(background.exception.args[0]))
        self.assertNotIn('ICO', str(background.exception.args[0]))

    def test_sources_hold_no_invisible_characters(self):
        """Literal U+2028 / zero-width characters in code hide from editors and reviewers: only escapes are allowed."""
        offenders = []
        for root in (MODULE, MODULE.parent / 'kakigori_theme_ai'):
            for path in root.rglob('*.py'):
                for number, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
                    if any(unicodedata.category(char) in ('Cf', 'Zl', 'Zp') for char in line):
                        offenders.append(f'{path.relative_to(root.parent)}:{number}')
        self.assertEqual(offenders, [])

    def test_control_characters_are_still_refused(self):
        from odoo.addons.kakigori_theme.tools import check_plain_text
        for bad in ('a b', 'a b', 'a\x85b'):
            with self.assertRaises(ValidationError):
                check_plain_text(self.env, bad, 40, 'Name')

    def test_bookmark_record_id_overflow_gets_the_generic_error(self):
        user = new_test_user(self.env, login='glass_w11_bm', groups='base.group_user')
        generic = 'This bookmark points to something that is not available.'
        for res_id in (99999999999, 2 ** 31, -1, 1e12, '99999999999', 99999999999.0, True, 'x', [1], 1.5, float('inf')):  # W17 (FB-3): float, numeric string, bool
            with self.subTest(res_id=res_id):
                with self.assertRaises(ValidationError) as caught:
                    self.env['glass.bookmark'].with_user(user).create({
                        'name': 'x', 'res_model': 'res.partner', 'res_id': res_id, 'view_type': 'form',
                    })
                self.assertEqual(str(caught.exception.args[0]), generic)
        bookmark = self.env['glass.bookmark'].with_user(user).create({
            'name': 'x', 'res_model': 'res.partner', 'res_id': user.partner_id.id, 'view_type': 'form',
        })
        with self.assertRaises(ValidationError) as caught:
            bookmark.write({'res_id': 99999999999})
        self.assertEqual(str(caught.exception.args[0]), generic)


# ---------------------------------------------------------------------------
# BL-031 / BL-033: dashboard
# ---------------------------------------------------------------------------

@tagged('post_install', '-at_install')
class TestDashboardHardening(TransactionCase):

    def test_get_data_runs_on_a_read_only_cursor(self):
        method = type(self.env['glass.dashboard']).get_data
        self.assertTrue(getattr(method, '_readonly', False))
        # W17 (FB-7): and it really does only read: PostgreSQL refuses any write in a read-only transaction
        self.env.flush_all()
        cr = self.env.cr
        cr.execute('SAVEPOINT glass_w17_readonly')
        try:
            cr.execute('SET LOCAL transaction_read_only = on')
            data = self.env['glass.dashboard'].get_data('this_month')
        finally:
            cr.execute('ROLLBACK TO SAVEPOINT glass_w17_readonly')  # also undoes the SET
        self.assertIn('kpis', data)

    def test_query_budget_with_the_three_apps(self):
        """Roughly 16-20 queries per call with sale + account + crm: no server cache by design (answers depend on rights)."""
        for model in ('sale.order', 'account.move', 'crm.lead'):
            if model not in self.env:
                raise unittest.SkipTest(f'needs {model} (run with the sales, accounting and CRM apps installed)')
        dashboard = self.env['glass.dashboard']
        dashboard.get_data('this_month')  # registry and access caches are warm
        before = self.env.cr.sql_log_count
        dashboard.get_data('last_7')
        used = self.env.cr.sql_log_count - before
        self.assertLessEqual(used, DASHBOARD_QUERY_BUDGET)

    def test_mixed_currency_flag_is_false_without_foreign_amounts(self):
        data = self.env['glass.dashboard'].get_data('this_month')
        self.assertIs(data['mixed_currency'], False)

    def test_company_less_group_uses_the_active_company_currency(self):
        dashboard = self.env['glass.dashboard']
        foreign = set()
        empty_currency = self.env['res.currency']
        self.assertEqual(dashboard._glass_convert(10.0, empty_currency, fields.Date.today(), foreign=foreign), 10.0)
        self.assertEqual(foreign, set())

    def test_foreign_amounts_set_the_flag_and_use_the_owning_company_rate(self):
        if 'crm.lead' not in self.env:
            raise unittest.SkipTest('needs crm.lead (run with the CRM app installed)')
        usd, eur = self.env.ref('base.USD'), self.env.ref('base.EUR')
        (usd | eur).active = True
        company_a = self.env['res.company'].create({'name': 'Glass Rate A', 'currency_id': usd.id})
        company_b = self.env['res.company'].create({'name': 'Glass Rate B', 'currency_id': eur.id})
        today = fields.Date.context_today(self.env['res.partner'])
        Rate = self.env['res.currency.rate']
        Rate.create([
            {'currency_id': eur.id, 'company_id': company_a.id, 'name': today, 'rate': 0.5},   # active company: 1 EUR = 2 USD
            {'currency_id': usd.id, 'company_id': company_b.id, 'name': today, 'rate': 4.0},   # owner company: 1 EUR = 4 USD
        ])
        user = new_test_user(self.env, login='glass_w11_rates', groups='base.group_user,sales_team.group_sale_salesman', context={'no_reset_password': True})
        user.write({'company_ids': [Command.set([company_a.id, company_b.id])], 'company_id': company_a.id})
        lead = self.env['crm.lead'].with_company(company_b).create(
            {'name': 'Foreign lead', 'type': 'opportunity', 'expected_revenue': 100.0, 'company_id': company_b.id, 'user_id': False})
        orphan = self.env['crm.lead'].with_company(company_a).create(
            {'name': 'Company-less lead', 'type': 'opportunity', 'expected_revenue': 50.0, 'company_id': company_a.id, 'user_id': False})
        self.env.cr.execute('UPDATE crm_lead SET company_id = NULL WHERE id = %s', (orphan.id,))
        self.env.invalidate_all()
        dashboard = self.env['glass.dashboard'].with_user(user).with_context(allowed_company_ids=[company_a.id, company_b.id])
        data = dashboard.get_data('this_month')
        self.assertTrue(lead.exists())
        # 100 EUR at the owner's rate (4) + the 50 of the company-less lead taken as active-company (USD) money
        self.assertAlmostEqual(data['kpis']['pipeline']['value'], 400.0 + 50.0)
        self.assertIs(data['mixed_currency'], True)
