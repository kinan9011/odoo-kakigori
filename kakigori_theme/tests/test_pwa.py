from __future__ import annotations

import base64
import io
import json
import re

from PIL import Image

from odoo.exceptions import AccessError, ValidationError
from odoo.tests import tagged
from odoo.tests.common import HttpCase, TransactionCase, new_test_user

from odoo.addons.kakigori_theme.models.res_company import GLASS_SELECTIONS, PWA_START_URLS
from odoo.addons.kakigori_theme.tools import PWA_IMAGE_RULES, check_pwa_image, pwa_image_ok, sniff_image_format
from .test_upload import make_image

SVG = b'<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><script>alert(1)</script></svg>'
HTML = b'<html><body><script>alert(1)</script></body></html>'
GIF = base64.b64decode('R0lGODlhAQABAAAAACw=')
WEBP_1X1 = base64.b64decode('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==')

# names that would break a naive JSON / HTML / script concatenation
METACHARS = (
    '"},{"a":"',
    '</script><img src=x onerror=alert(1)>',
    "'; alert(1); //",
    '\\"\\\\ \\u0022',
    '<!-- --> ${7*7} {{7*7}} %s',
    'Ünïcödé 名前 🚀',
)


def png(size, fmt='PNG', color=(30, 90, 200)):
    out = io.BytesIO()
    Image.new('RGB', size, color).save(out, format=fmt)
    return out.getvalue()


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


@tagged('post_install', '-at_install')
class TestPwaImages(TransactionCase):
    """Slot rules on top of the W6 upload pipeline: formats, exact / minimum dimensions, hostile files."""

    def _check(self, slot, data):
        return check_pwa_image(self.env, b64(data), slot)

    def test_valid_pictures_per_slot(self):
        for slot, size in (('icon', (512, 512)), ('icon_maskable', (512, 512)), ('icon_ios', (180, 180)),
                           ('icon_ios', (360, 360)), ('splash', (1170, 2532))):
            with self.subTest(slot=slot, size=size):
                out = base64.b64decode(self._check(slot, png(size)))
                self.assertEqual(sniff_image_format(out), 'PNG')
                self.assertTrue(pwa_image_ok(out, slot))

    def test_jpeg_and_webp_are_accepted_where_png_is_not_required(self):
        out = base64.b64decode(self._check('icon', png((512, 512), 'JPEG')))
        self.assertEqual(sniff_image_format(out), 'PNG', 'manifest icons are stored as PNG (Chrome needs type image/png)')
        self.assertTrue(pwa_image_ok(out, 'icon'))
        ios = base64.b64decode(self._check('icon_ios', png((180, 180), 'JPEG')))
        self.assertEqual(sniff_image_format(ios), 'JPEG')
        self.assertTrue(pwa_image_ok(ios, 'icon_ios'))
        self.assertFalse(pwa_image_ok(ios, 'icon'), 'stored JPEG never satisfies a PNG-only slot')
        self.assertFalse(pwa_image_ok(ios, 'icon_maskable'))

    def test_slot_format_is_checked_before_decoding(self):
        """kakigori#313: a JPEG for a PNG-only slot is refused with the slot message, even when the file is cut off."""
        cut = png((512, 512), 'JPEG')[:200]
        with self.assertRaises(ValidationError) as ctx:
            self._check('icon_maskable', cut)
        self.assertIn('must be a PNG picture', str(ctx.exception.args[0]))
        for falsy in (False, None, ''):
            self.assertIs(check_pwa_image(self.env, falsy, 'icon_maskable'), False)

    def test_jpeg_icon_is_encoded_once(self):
        """kakigori#313: JPEG -> PNG is a single lossless step, so the pixels are the decoded JPEG's (no second JPEG pass)."""
        source = make_image('JPEG', (512, 512), noise=True)
        out = base64.b64decode(self._check('icon', source))
        self.assertEqual(sniff_image_format(out), 'PNG')
        self.assertEqual(Image.open(io.BytesIO(out)).convert('RGB').tobytes(), Image.open(io.BytesIO(source)).convert('RGB').tobytes())

    def test_wrong_dimensions_are_rejected(self):
        for slot, size in (
            ('icon', (511, 512)), ('icon', (512, 500)), ('icon', (1024, 1024)), ('icon', (192, 192)),
            ('icon_maskable', (512, 511)), ('icon_ios', (179, 179)), ('icon_ios', (180, 200)),
            ('splash', (1080, 1920)), ('splash', (2532, 1170)),
        ):
            with self.subTest(slot=slot, size=size):
                with self.assertRaises(ValidationError) as ctx:
                    self._check(slot, png(size))
                self.assertIn('pixels', str(ctx.exception.args[0]))

    def test_adaptive_icon_is_png_only(self):
        for data in (png((512, 512), 'JPEG'), ):
            with self.subTest(fmt='JPEG'):
                with self.assertRaises(ValidationError):
                    self._check('icon_maskable', data)
        out = io.BytesIO()
        Image.new('RGB', (512, 512), (1, 2, 3)).save(out, format='WEBP')
        with self.assertRaises(ValidationError):
            self._check('icon_maskable', out.getvalue())

    def test_hostile_files_are_rejected(self):
        for label, data in (('svg', SVG), ('svg-xml', b'<?xml version="1.0"?>' + SVG), ('html', HTML), ('gif', GIF),
                            ('text', b'hello'), ('truncated', png((512, 512))[:100]),
                            ('polyglot-not-image', b'GIF89a<script>alert(1)</script>')):
            for slot in PWA_IMAGE_RULES:
                with self.subTest(label=label, slot=slot):
                    with self.assertRaises(ValidationError):
                        self._check(slot, data)

    def test_appended_payload_does_not_survive(self):
        payload = b'<script>alert(1)</script>GLASS_POLYGLOT'
        out = base64.b64decode(self._check('icon', png((512, 512)) + payload))
        self.assertNotIn(b'GLASS_POLYGLOT', out)
        self.assertNotIn(b'<script', out)

    def test_error_never_echoes_the_input(self):
        with self.assertRaises(ValidationError) as ctx:
            self._check('icon', b'SECRET-MARKER-123')
        self.assertNotIn('SECRET-MARKER-123', str(ctx.exception.args[0]))

    def test_empty_removes(self):
        for value in (False, None, '', b''):
            self.assertIs(check_pwa_image(self.env, value, 'icon'), False)

    def test_unknown_slot_has_no_rule(self):
        self.assertFalse(pwa_image_ok(png((512, 512)), 'nope'))
        with self.assertRaises(KeyError):
            check_pwa_image(self.env, b64(png((512, 512))), 'nope')


@tagged('post_install', '-at_install')
class TestPwaSettings(TransactionCase):
    """Server-side validation of every PWA option, on every write path, plus the ACL."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.env.company
        cls.admin = cls.env.ref('base.user_admin')
        cls.employee = new_test_user(cls.env, login='glass_pwa_employee', groups='base.group_user')

    def _save(self, vals):
        return self.company.with_user(self.admin).glass_save_options(vals)

    def test_valid_save_round_trips(self):
        saved = self._save({
            'glass_pwa_name': 'Acme Cloud', 'glass_pwa_short_name': 'Acme',
            'glass_pwa_theme_color': '#112233', 'glass_pwa_bg_color': '#FFEEDD',
            'glass_pwa_start': 'discuss', 'glass_pwa_display': 'fullscreen',
            'glass_pwa_icon': b64(png((512, 512))),
        })
        self.assertEqual((saved['pwa_name'], saved['pwa_short_name']), ('Acme Cloud', 'Acme'))
        self.assertEqual((saved['pwa_theme_color'], saved['pwa_bg_color']), ('#112233', '#FFEEDD'))
        self.assertEqual((saved['pwa_start'], saved['pwa_display']), ('discuss', 'fullscreen'))
        self.assertTrue(saved['has_pwa_icon'])
        self.assertFalse(saved['has_pwa_splash'])

    def test_pictures_keep_their_exact_size_in_storage(self):
        """Core downsizes stored images above 1920 px: the 1170 x 2532 start screen must survive, also across writes."""
        self._save({'glass_pwa_splash': b64(png((1170, 2532))), 'glass_pwa_icon': b64(png((512, 512)))})
        self.env.flush_all()
        self.env.invalidate_all()
        stored = base64.b64decode(self.company.sudo().with_context(bin_size=False).glass_pwa_splash)
        self.assertEqual(Image.open(io.BytesIO(stored)).size, (1170, 2532))
        self._save({'glass_pwa_name': 'Later write'})  # re-runs the picture constraint on the stored bytes
        self.env.invalidate_all()
        self.assertTrue(pwa_image_ok(base64.b64decode(self.company.sudo().with_context(bin_size=False).glass_pwa_splash), 'splash'))

    def test_short_name_is_capped_at_twelve(self):
        self._save({'glass_pwa_short_name': '123456789012'})
        for value in ('1234567890123', 'x' * 100):
            with self.subTest(value=value):
                with self.assertRaises(ValidationError):
                    self._save({'glass_pwa_short_name': value})
        with self.assertRaises(ValidationError):
            self._save({'glass_pwa_name': 'x' * 61})

    def test_names_reject_control_characters(self):
        for value in ('a\nb', 'a\x00b', 'a b', 'a b', 'tab\there', 5, ['a'], {'a': 1}):
            for field in ('glass_pwa_name', 'glass_pwa_short_name'):
                with self.subTest(value=value, field=field):
                    with self.assertRaises(ValidationError):
                        self._save({field: value})

    def test_colors_are_strict_hex(self):
        for value in ('#fff', '#12345', '#1234567', 'red', 'rgb(1,2,3)', '#12345g', '#123456;}', 'javascript:alert(1)',
                      '"><script>', '', None, False, 3, '#123456\n'):
            for field in ('glass_pwa_theme_color', 'glass_pwa_bg_color'):
                with self.subTest(value=value, field=field):
                    with self.assertRaises(ValidationError):
                        self._save({field: value})
        with self.assertRaises(ValidationError):
            self.company.sudo().write({'glass_pwa_theme_color': 'red'})

    def test_start_and_display_are_selections(self):
        for field, bad in (('glass_pwa_start', 'javascript:alert(1)'), ('glass_pwa_start', 'https://evil.example/'),
                           ('glass_pwa_start', '//evil.example'), ('glass_pwa_start', '/odoo/../web/session/logout'),
                           ('glass_pwa_start', '/odoo/discuss'), ('glass_pwa_start', ''),
                           ('glass_pwa_display', 'browser'), ('glass_pwa_display', 'standalone; x'), ('glass_pwa_display', None)):
            with self.subTest(field=field, value=bad):
                with self.assertRaises(ValidationError):
                    self._save({field: bad})
        self.assertEqual({k for k, _l in GLASS_SELECTIONS['glass_pwa_start']}, set(PWA_START_URLS))

    def test_bad_icons_are_rejected_on_save_and_on_any_write(self):
        with self.assertRaises(ValidationError):
            self._save({'glass_pwa_icon': b64(SVG)})
        with self.assertRaises(ValidationError):
            self._save({'glass_pwa_icon': b64(png((511, 512)))})
        with self.assertRaises(ValidationError):
            self._save({'glass_pwa_icon_maskable': b64(png((512, 512), 'JPEG'))})
        # constraint path: bytes that bypassed the upload pipeline (ORM write by a system user, import)
        for slot, data in (('icon', SVG), ('icon', png((100, 100))), ('splash', png((512, 512))), ('icon_maskable', png((512, 512), 'JPEG'))):
            with self.subTest(slot=slot):
                with self.assertRaises(ValidationError):
                    self.company.sudo().write({f'glass_pwa_{slot}': b64(data)})
                self.env.invalidate_all()
        self.assertFalse(self.company.sudo().glass_pwa_icon)
        # a JPEG icon is as valid as in the drawer: any write path stores it as the PNG the manifest needs
        self.company.sudo().write({'glass_pwa_icon': b64(png((512, 512), 'JPEG'))})
        self.assertEqual(sniff_image_format(base64.b64decode(self.company.sudo().with_context(bin_size=False).glass_pwa_icon)), 'PNG')

    def test_one_bad_value_stores_nothing(self):
        before = self.company._glass_pwa_values()
        with self.assertRaises(ValidationError):
            self._save({'glass_pwa_name': 'Fine', 'glass_pwa_theme_color': 'red'})
        self.env.invalidate_all()
        self.assertEqual(self.company._glass_pwa_values(), before)

    def test_picture_can_be_removed(self):
        self._save({'glass_pwa_icon': b64(png((512, 512)))})
        saved = self._save({'glass_pwa_icon': False})
        self.assertFalse(saved['has_pwa_icon'])

    def test_non_admin_is_denied(self):
        values = {'glass_pwa_name': 'x', 'glass_pwa_theme_color': '#000000', 'glass_pwa_start': 'home'}
        with self.assertRaises(AccessError):
            self.company.with_user(self.employee).glass_save_options(values)
        for field, value in (('glass_pwa_name', 'x'), ('glass_pwa_short_name', 'x'), ('glass_pwa_theme_color', '#000000'),
                             ('glass_pwa_bg_color', '#000000'), ('glass_pwa_start', 'home'), ('glass_pwa_display', 'standalone'),
                             ('glass_pwa_icon', b64(png((512, 512))))):
            with self.subTest(field=field):
                with self.assertRaises(AccessError):
                    self.company.with_user(self.employee).write({field: value})
                with self.assertRaises(AccessError):
                    self.company.with_user(self.employee).read([field])

    def test_session_info_only_carries_flags(self):
        self._save({'glass_pwa_icon': b64(png((512, 512))), 'glass_pwa_splash': b64(png((1170, 2532)))})
        values = self.company.with_user(self.admin)._glass_client_values()
        for slot in PWA_IMAGE_RULES:
            self.assertIs(type(values[f'has_pwa_{slot}']), bool)
            self.assertNotIn(f'pwa_{slot}', values)
        self.assertTrue(values['has_pwa_icon'] and values['has_pwa_splash'])
        self.assertFalse(any(isinstance(v, (bytes, bytearray)) or (isinstance(v, str) and len(v) > 500) for v in values.values()))

    def test_start_url_is_a_constant_below_the_scope(self):
        registry = self.env.registry
        for key, (url, module) in PWA_START_URLS.items():
            with self.subTest(key=key):
                added = module and module not in registry._init_modules
                if added:
                    registry._init_modules.add(module)
                    self.addCleanup(registry._init_modules.discard, module)
                self.assertEqual(self.company._glass_pwa_start_url(key), url)
                self.assertTrue(url == '/odoo' or url.startswith('/odoo/'))
        self.assertEqual(self.company._glass_pwa_start_url('javascript:alert(1)'), '/odoo')
        self.assertEqual(self.company._glass_pwa_start_url(None), '/odoo')

    def test_module_missing_falls_back_to_home(self):
        registry = self.env.registry
        if 'calendar' in registry._init_modules:
            registry._init_modules.discard('calendar')
            self.addCleanup(registry._init_modules.add, 'calendar')
        self.assertEqual(self.company._glass_pwa_start_url('calendar'), '/odoo')

    def test_forged_database_values_fall_back(self):
        self.env.cr.execute(
            "UPDATE res_company SET glass_pwa_start = %s, glass_pwa_display = %s, glass_pwa_theme_color = %s, "
            "glass_pwa_name = %s WHERE id = %s",
            ('//evil', 'browser', 'red;}', 'bad\nname', self.company.id),
        )
        self.env.invalidate_all()
        values = self.company._glass_pwa_values()
        self.assertEqual(values['start_url'], '/odoo')
        self.assertEqual(values['display'], 'standalone')
        self.assertEqual(values['theme_color'], '#2f5bd3')
        self.assertEqual(values['name'], '')


@tagged('post_install', '-at_install')
class TestPwaManifest(HttpCase):
    """The public manifest, the picture route and the HTML head."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.env.company
        cls.admin = cls.env.ref('base.user_admin')

    def _save(self, vals):
        return self.company.with_user(self.admin).glass_save_options(vals)

    def _manifest(self):
        response = self.url_open('/web/manifest.webmanifest')
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.headers['Content-Type'].startswith('application/manifest+json'))
        self.assertEqual(response.headers['X-Content-Type-Options'], 'nosniff')
        # the content follows the ``cids`` cookie (active company), like the picture route
        self.assertIn('Cookie', [token.strip() for token in response.headers.get('Vary', '').split(',')])
        return json.loads(response.content)

    def test_default_manifest(self):
        manifest = self._manifest()
        self.assertEqual(manifest['scope'], '/odoo')
        self.assertEqual(manifest['start_url'], '/odoo')
        self.assertEqual(manifest['display'], 'standalone')
        self.assertEqual(manifest['theme_color'], '#2f5bd3')
        self.assertEqual(manifest['background_color'], '#ffffff')
        self.assertEqual(manifest['name'], self.env['ir.config_parameter'].sudo().get_param('web.web_app_name', 'Odoo'))
        self.assertNotIn('short_name', manifest)
        self.assertEqual([i['sizes'] for i in manifest['icons']], ['192x192', '512x512'], 'core icons until one is uploaded')
        self.assertFalse(manifest['prefer_related_applications'])

    def test_custom_manifest(self):
        self._save({
            'glass_pwa_name': 'Acme Cloud', 'glass_pwa_short_name': 'Acme', 'glass_pwa_theme_color': '#112233',
            'glass_pwa_bg_color': '#ddeeff', 'glass_pwa_display': 'minimal-ui', 'glass_pwa_start': 'discuss',
            'glass_pwa_icon': b64(png((512, 512))), 'glass_pwa_icon_maskable': b64(png((512, 512), color=(1, 2, 3))),
        })
        manifest = self._manifest()
        self.assertEqual(manifest['name'], 'Acme Cloud')
        self.assertEqual(manifest['short_name'], 'Acme')
        self.assertEqual(manifest['theme_color'], '#112233')
        self.assertEqual(manifest['background_color'], '#ddeeff')
        self.assertEqual(manifest['display'], 'minimal-ui')
        self.assertEqual(manifest['scope'], '/odoo')
        self.assertIn(manifest['start_url'], {'/odoo', '/odoo/discuss'})  # discuss when mail is loaded (it is a dependency)
        self.assertEqual(manifest['start_url'], '/odoo/discuss')
        icons = {i['purpose']: i for i in manifest['icons']}
        self.assertEqual(set(icons), {'any', 'maskable'})
        self.assertTrue(icons['any']['src'].startswith('/web/glass/pwa/icon?v='))
        self.assertTrue(icons['maskable']['src'].startswith('/web/glass/pwa/icon_maskable?v='))
        self.assertEqual({i['sizes'] for i in manifest['icons']}, {'512x512'})
        self.assertEqual({i['type'] for i in manifest['icons']}, {'image/png'}, 'Chrome only accepts icons that declare a type')
        for icon in manifest['icons']:  # same-origin only
            self.assertTrue(icon['src'].startswith('/') and not icon['src'].startswith('//'))

    def test_metachar_names_are_inert(self):
        for payload in METACHARS:
            with self.subTest(payload=payload):
                self._save({'glass_pwa_name': payload, 'glass_pwa_short_name': payload[:12]})
                response = self.url_open('/web/manifest.webmanifest')
                manifest = json.loads(response.content)  # still valid JSON, structure intact
                self.assertEqual(manifest['name'], payload)
                self.assertEqual(manifest['short_name'], payload[:12])
                self.assertEqual(manifest['scope'], '/odoo')
                self.assertEqual(set(manifest) & {'a'}, set(), 'a payload must not inject keys')
                self.assertTrue(response.headers['Content-Type'].startswith('application/manifest+json'))
                self.assertEqual(response.headers['X-Content-Type-Options'], 'nosniff')
                # the name is only ever data of the manifest: it is not echoed in the HTML shell
                self.assertNotIn(payload, self.url_open('/web/login').text)

    def test_metachar_rejected_forms(self):
        for value in ('a\nb', 'a b'):
            with self.assertRaises(ValidationError):
                self._save({'glass_pwa_name': value})

    def test_forged_start_never_reaches_the_manifest(self):
        for value in ('javascript:alert(1)', 'https://evil.example/', '//evil.example', '/odoo/../x'):
            with self.subTest(value=value):
                self.env.cr.execute('UPDATE res_company SET glass_pwa_start = %s WHERE id = %s', (value, self.company.id))
                self.env.invalidate_all()
                self.assertEqual(self._manifest()['start_url'], '/odoo')

    def test_picture_route(self):
        self._save({
            'glass_pwa_icon': b64(png((512, 512))), 'glass_pwa_icon_maskable': b64(png((512, 512))),
            'glass_pwa_icon_ios': b64(png((180, 180), 'JPEG')), 'glass_pwa_splash': b64(png((1170, 2532))),
        })
        for slot, expected in (('icon', 'image/png'), ('icon_maskable', 'image/png'), ('icon_ios', 'image/jpeg'), ('splash', 'image/png')):
            with self.subTest(slot=slot):
                response = self.url_open(f'/web/glass/pwa/{slot}')
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.headers['Content-Type'], expected)
                self.assertEqual(response.headers['X-Content-Type-Options'], 'nosniff')
                self.assertEqual(response.headers['Content-Security-Policy'], "default-src 'none'")
                self.assertEqual(response.headers['Cache-Control'], 'no-cache')
                etag = response.headers['ETag']
                self.assertEqual(self.url_open(f'/web/glass/pwa/{slot}', headers={'If-None-Match': etag}).status_code, 304)

    def test_picture_route_refuses(self):
        self.assertEqual(self.url_open('/web/glass/pwa/icon').status_code, 404, 'nothing uploaded')
        self._save({'glass_pwa_icon': b64(png((512, 512)))})
        for slot in ('nope', '..', 'icon.png', 'ICON', 'favicon', 'glass_login_bg_image', '%2e%2e'):
            with self.subTest(slot=slot):
                self.assertEqual(self.url_open(f'/web/glass/pwa/{slot}').status_code, 404)
        self.assertEqual(self.url_open('/web/glass/pwa/splash').status_code, 404, 'unset slot')
        self.assertEqual(self.url_open('/web/glass/pwa/icon', data={'x': '1'}).status_code, 405)
        other = self.env['res.company'].create({'name': 'Other PWA Co'})
        other.sudo().write({'glass_pwa_icon': b64(png((512, 512), color=(9, 9, 9)))})
        mine = self.url_open('/web/glass/pwa/icon').content
        for query in ('?company_id=%d' % other.id, '?id=%d' % other.id):
            self.assertEqual(self.url_open('/web/glass/pwa/icon' + query).content, mine, 'no record id is honoured')

    def test_picture_route_only_serves_validated_bytes(self):
        self._save({'glass_pwa_icon': b64(png((512, 512)))})
        attachment = self.env['ir.attachment'].sudo().search(
            [('res_model', '=', 'res.company'), ('res_id', '=', self.company.id), ('res_field', '=', 'glass_pwa_icon')]
        )
        self.assertEqual(len(attachment), 1)
        self.assertFalse(attachment.public)
        attachment.write({'raw': SVG})
        self.env.flush_all()
        self.env.invalidate_all()
        self.assertEqual(self.url_open('/web/glass/pwa/icon').status_code, 404)

    def test_html_head(self):
        self._save({'glass_pwa_theme_color': '#0a0b0c'})
        self.authenticate('admin', 'admin')
        html = self.url_open('/odoo').text
        meta = re.search(r'<meta[^>]*name="theme-color"[^>]*>', html).group(0)
        self.assertIn('content="#0a0b0c"', meta)
        self.assertIn('href="/web/static/img/odoo-icon-ios.png"', html)
        self.assertNotIn('apple-touch-startup-image', html)
        self._save({'glass_pwa_icon_ios': b64(png((180, 180))), 'glass_pwa_splash': b64(png((1170, 2532)))})
        html = self.url_open('/odoo').text
        self.assertRegex(html, r'rel="apple-touch-icon"[^>]*href="/web/glass/pwa/icon_ios\?v=[0-9a-f]{12}"')
        self.assertRegex(html, r'rel="apple-touch-startup-image"[^>]*href="/web/glass/pwa/splash\?v=[0-9a-f]{12}"')
        self.assertIn('rel="manifest" href="/web/manifest.webmanifest"', html)

    def test_service_worker_is_core_and_scoped(self):
        response = self.url_open('/web/service-worker.js')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers['Service-Worker-Allowed'], '/odoo')

    def test_manifest_has_no_foreign_origin(self):
        self._save({'glass_pwa_icon': b64(png((512, 512)))})
        text = self.url_open('/web/manifest.webmanifest').text
        self.assertNotRegex(text, r'https?://')
