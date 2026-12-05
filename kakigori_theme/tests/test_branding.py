from __future__ import annotations

import json
import re
from types import SimpleNamespace
from unittest.mock import patch

from markupsafe import escape

from odoo.exceptions import AccessError, ValidationError
from odoo.tests import tagged
from odoo.tests.common import HttpCase, TransactionCase, new_test_user
from odoo.tools import config

from odoo.addons.kakigori_theme.models.res_company import (
    DEBRAND_TOGGLES,
    GLASS_DEFAULTS,
    GLASS_TEXT_FIELDS,
)
from .common import skip_if_website

RES_COMPANY = 'odoo.addons.kakigori_theme.models.res_company'

PAYLOADS = (
    '<script>alert(1)</script>',
    '"><img src=x onerror=alert(1)>',
    "'\"><svg/onload=alert(1)>",
    '</title><script>alert(1)</script>',
    '{{7*7}} ${7*7} #{7*7}',
    '&lt;b&gt;&amp;',
)
RAW_NEEDLES = ('<script>alert(1)', '<img src=x', '<svg/onload', '</title><script', 'onerror=alert(1)>')


def title_of(html: str) -> str:
    return re.search(r'<title>(.*?)</title>', html, re.S).group(1)


@tagged('post_install', '-at_install')
class TestBrandingValidation(TransactionCase):
    """Text / URL / boolean options of the Branding tab: strict, atomic, administrators only."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.env.company
        cls.admin = new_test_user(cls.env, login='glass_brand_admin', groups='base.group_system')
        cls.user = new_test_user(cls.env, login='glass_brand_user', groups='base.group_user,base.group_erp_manager')
        cls.portal = new_test_user(cls.env, login='glass_brand_portal', groups='base.group_portal')
        for user in (cls.admin, cls.user):
            user.company_ids = [(4, cls.company.id)]
            user.company_id = cls.company

    def _save(self, vals, user=None):
        return self.company.with_user(user or self.admin).glass_save_options(vals)

    def test_defaults(self):
        values = self.company.sudo()._glass_clean()
        self.assertEqual(values['glass_brand_name'], 'Kakigori')
        self.assertFalse(values['glass_debrand'])
        self.assertTrue(all(values[f'glass_debrand_{name}'] for name in DEBRAND_TOGGLES))
        self.assertEqual(values['glass_help_url'], '')
        self.assertEqual(values['glass_login_design'], 'card')
        self.assertEqual(values['glass_login_bg'], 'aurora')
        self.assertEqual(values['glass_login_mode'], 'light')
        self.assertTrue(values['glass_login_logo'])

    def test_payloads_are_accepted_as_inert_text(self):
        """Markup characters are legal plain text: safety comes from escaping at every sink."""
        for payload in PAYLOADS:
            with self.subTest(payload=payload):
                result = self._save({
                    'glass_brand_name': payload,
                    'glass_login_headline': payload,
                    'glass_login_subtext': payload,
                })
                self.assertEqual(result['brand_name'], payload.strip())
                self.assertEqual(result['login_headline'], payload.strip())

    def test_text_limits(self):
        for name, limit in GLASS_TEXT_FIELDS.items():
            with self.subTest(name=name):
                self._save({name: 'x' * limit})
                self.assertEqual(self.company.sudo()._glass_clean()[name], 'x' * limit)
                for bad in ('x' * (limit + 1), 'a\x00b', 'a\nb', 'a b', 'a\x1bb', 7, True, ['a'], {'a': 1}):
                    with self.assertRaises(ValidationError):
                        self._save({name: bad})
                self.assertEqual(self.company.sudo()._glass_clean()[name], 'x' * limit)

    def test_text_over_limit_is_rejected_not_truncated(self):
        """kakigori#312: a plain write (import, settings form, RPC) must raise, never store a cut-off value."""
        company = self.company.sudo()
        for name, limit in GLASS_TEXT_FIELDS.items():
            with self.subTest(name=name):
                company.write({name: 'x' * limit})
                with self.assertRaises(ValidationError):
                    company.write({name: 'x' * (limit + 1)})
                self.assertEqual(company[name], 'x' * limit)
                self.assertIsNone(self.env['res.company']._fields[name].size, 'no size: Odoo would cut the value silently')

    def test_empty_text_is_allowed(self):
        result = self._save({'glass_brand_name': '', 'glass_login_headline': '   ', 'glass_login_subtext': False})
        self.assertEqual((result['brand_name'], result['login_headline'], result['login_subtext']), ('', '', ''))
        self.assertEqual(self.company.sudo()._glass_brand(), self.company.name)

    def test_help_url(self):
        self.assertEqual(self._save({'glass_help_url': ' https://help.example.com/x?y=1 '})['help_url'], 'https://help.example.com/x?y=1')
        self.assertEqual(self._save({'glass_help_url': ''})['help_url'], '')
        self._save({'glass_help_url': 'https://help.example.com'})
        self.assertEqual(self._save({'glass_help_url': False})['help_url'], '')
        self._save({'glass_help_url': 'https://help.example.com'})
        for bad in (
            'javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', 'http://help.example.com', '//help.example.com',
            'https://u:p@help.example.com', 'https://help.example.com/"><script>', 'https://exa mple.com', 7, True, [],
        ):
            with self.subTest(bad=bad):
                with self.assertRaises(ValidationError):
                    self._save({'glass_help_url': bad})
        self.assertEqual(self.company.sudo()._glass_clean()['glass_help_url'], 'https://help.example.com')

    def test_booleans_need_real_booleans(self):
        for name in ('glass_debrand', 'glass_login_logo', *(f'glass_debrand_{n}' for n in DEBRAND_TOGGLES)):
            for bad in (1, 0, 'true', None, [], 'on'):
                with self.subTest(name=name, bad=bad):
                    with self.assertRaises(ValidationError):
                        self._save({name: bad})

    def test_login_selections(self):
        for name, good, bad in (
            ('glass_login_design', ('default', 'split', 'card', 'picture', 'gradient', 'minimal', 'side'), ('Card', 'x', '', None, 'card"><script>')),
            ('glass_login_bg', ('aurora', 'mesh', 'waves', 'grid', 'picture'), ('Aurora', 'url(x)', '', None, 1)),
            ('glass_login_mode', ('light', 'dark', 'auto'), ('LIGHT', 'system', '', None, True)),
        ):
            for value in good:
                self.assertEqual(self._save({name: value})[name[len('glass_'):]], value)
            for value in bad:
                with self.subTest(name=name, value=value):
                    with self.assertRaises(ValidationError):
                        self._save({name: value})

    def test_one_bad_value_stores_nothing(self):
        before = self.company.sudo()._glass_clean()
        with self.assertRaises(ValidationError):
            self._save({
                'glass_brand_name': 'Acme', 'glass_debrand': True, 'glass_login_design': 'split',
                'glass_help_url': 'javascript:alert(1)',
            })
        self.assertEqual(self.company.sudo()._glass_clean(), before)

    def test_unknown_and_foreign_keys_are_refused(self):
        for key in ('name', 'favicon', 'glass_login_bg_image2', 'glass_debrand_x', 'glass_brand_name ', 'glass_pwa_nme', 'glass_pwa_icon2'):
            with self.subTest(key=key):
                with self.assertRaises(ValidationError):
                    self._save({key: 'x'})

    def test_non_admin_is_denied_everywhere(self):
        keys = {
            'glass_brand_name': 'x', 'glass_help_url': 'https://a.example.com', 'glass_debrand': True,
            'glass_debrand_email': False, 'glass_login_design': 'split', 'glass_login_headline': 'x',
        }
        for user in (self.user, self.portal):
            for key, value in keys.items():
                with self.subTest(user=user.login, key=key):
                    with self.assertRaises(AccessError):
                        self._save({key: value}, user=user)
                    with self.assertRaises(AccessError):
                        self.company.with_user(user).write({key: value})
                    with self.assertRaises(AccessError):
                        self.company.with_user(user)[key]

    def test_other_company_is_denied(self):
        other = self.env['res.company'].create({'name': 'Elsewhere Brand Co'})
        before = other.sudo()._glass_clean()
        with self.assertRaises(AccessError):
            other.with_user(self.admin).glass_save_options({'glass_brand_name': 'Hijack'})
        self.assertEqual(other.sudo()._glass_clean(), before)

    def test_raw_sql_garbage_falls_back_to_defaults(self):
        cr = self.env.cr
        self.company.flush_recordset()
        cr.execute(
            # the headline is a translatable field: stored as {lang: text}
            'UPDATE res_company SET glass_help_url = %s, glass_login_headline = %s::jsonb, glass_login_design = %s WHERE id = %s',
            ('javascript:alert(1)', json.dumps({'en_US': 'bad\x07text'}), '"><script>', self.company.id),
        )
        self.company.invalidate_recordset()
        clean = self.company.sudo()._glass_clean()
        self.assertEqual(clean['glass_help_url'], '')
        self.assertEqual(clean['glass_login_headline'], GLASS_DEFAULTS['glass_login_headline'])
        self.assertEqual(clean['glass_login_design'], GLASS_DEFAULTS['glass_login_design'])

    def test_debrand_needs_master_and_sub_switch(self):
        company = self.company.sudo()
        for master in (False, True):
            for sub in (False, True):
                company.write({'glass_debrand': master, 'glass_debrand_email': sub})
                with self.subTest(master=master, sub=sub):
                    self.assertEqual(company._glass_debrand_on('email'), master and sub)
                    self.assertEqual(
                        company._glass_html_data().get('data-glass-debrand-upgrade'),
                        '1' if master else None,
                    )
        self.assertFalse(company._glass_debrand_on('nope'))
        self.assertFalse(company._glass_debrand_on("title'; DROP"))
        self.assertFalse(self.env['res.company']._glass_debrand_on('email'))
        self.assertFalse((company | self.env['res.company'].create({'name': 'Two'}))._glass_debrand_on('email'))

    def test_debrand_check_works_for_a_non_admin_reader(self):
        """Mail layouts render for any user: the boolean helper must not need system rights."""
        self.company.sudo().write({'glass_debrand': True, 'glass_debrand_email': True})
        self.assertTrue(self.company.with_user(self.user)._glass_debrand_on('email'))
        self.assertTrue(self.company.with_user(self.portal)._glass_debrand_on('email'))

    def test_login_values_have_a_fixed_primitive_shape(self):
        self.company.sudo().write({'email': 'secret@example.com', 'phone': '+1 555 0100', 'street': 'Secret St 1'})
        values = self.company.with_user(self.portal)._glass_login_values()
        self.assertEqual(
            set(values),
            {'variant', 'accent', 'font_family', 'design', 'bg', 'mode', 'headline', 'subtext', 'logo', 'brand', 'brand_shown',
             'bg_image', 'show_powered', 'show_db', 'title', 'font_size', 'accent_light', 'accent_dark'},
        )
        for key, value in values.items():
            self.assertIsInstance(value, (str, bool), key)
        flat = repr(values)
        for secret in ('secret@example.com', '555 0100', 'Secret St'):
            self.assertNotIn(secret, flat)

    def test_login_brand_is_the_brand_helper_for_every_viewer_and_never_stale(self):
        """kakigori#334: one fallback (brand, else company name) behind the login page and the preview.

        The fake request makes ``glass_request_memo`` store for real: a change between two calls, or another company,
        must never be answered from the first call's memo.
        """
        other = self.env['res.company'].create({'name': 'Brand Other'})
        with patch(f'{RES_COMPANY}.request', SimpleNamespace()):
            for company in (self.company, other):
                company.sudo().write({'glass_brand_name': 'Acme'})
            for viewer in (None, self.portal):  # the real page (public) and the designer preview run as other users
                for company in (self.company, other):
                    shown = company.with_user(viewer) if viewer else company
                    self.assertEqual(shown._glass_login_values()['brand'], 'Acme')
                    self.assertEqual(shown.sudo()._glass_brand(), 'Acme')
            self.company.sudo().write({'glass_brand_name': 'Changed'})
            self.assertEqual(self.company._glass_login_values()['brand'], 'Changed')
            self.assertEqual(other._glass_login_values()['brand'], 'Acme', 'the memo is not shared across companies')
            other.sudo().write({'glass_brand_name': ''})
            values = other._glass_login_values()
            self.assertEqual((values['brand'], other.sudo()._glass_brand()), ('Brand Other', 'Brand Other'))
            self.assertEqual(self.company._glass_login_values()['brand'], 'Changed')


@tagged('post_install', '-at_install')
class TestBrandingRendering(HttpCase):
    """Where the brand name and the debranding switches show up."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.company = cls.env.company
        cls.admin = cls.env.ref('base.user_admin')

    def _save(self, vals):
        return self.company.with_user(self.admin).glass_save_options(vals)

    def _login_html(self):
        response = self.url_open('/web/login')
        self.assertEqual(response.status_code, 200)
        # the csrf token is time based: normalise it so pages can be compared
        return re.sub(r'(name="csrf_token" value=")[^"]+', r'\1X', re.sub(r'csrf_token: "[^"]+"', 'csrf_token: "X"', response.text))

    # ---- stored XSS matrix -------------------------------------------------

    @skip_if_website
    def test_payloads_render_as_inert_text_on_the_login_page(self):
        for payload in PAYLOADS:
            with self.subTest(payload=payload):
                self._save({
                    'glass_brand_name': payload, 'glass_login_headline': payload, 'glass_login_subtext': payload,
                    'glass_debrand': True, 'glass_debrand_title': True,
                })
                html = self._login_html()
                escaped = str(escape(payload))
                self.assertIn(escaped, html)
                self.assertIn(f'<title>{escaped}</title>', html)
                for needle in RAW_NEEDLES:
                    self.assertNotIn(needle, html, needle)
                self.assertEqual(title_of(html), escaped)
                self.assertEqual(html.count('<title>'), 1)

    def test_payloads_render_as_inert_text_in_the_backend_page(self):
        self.authenticate('admin', 'admin')
        for payload in PAYLOADS:
            with self.subTest(payload=payload):
                self._save({'glass_brand_name': payload, 'glass_debrand': True, 'glass_debrand_title': True})
                html = self.url_open('/odoo').text
                self.assertEqual(title_of(html), str(escape(payload)))
                for needle in RAW_NEEDLES:
                    self.assertNotIn(needle, html, needle)

    def test_payloads_are_not_used_in_emails(self):
        for payload in PAYLOADS:
            self._save({'glass_brand_name': payload, 'glass_login_headline': payload, 'glass_debrand': True})
            for template in ('mail.mail_notification_layout', 'mail.mail_notification_light'):
                with self.subTest(payload=payload, template=template):
                    html = self._render_mail(template)
                    self.assertNotIn(payload, html)
                    for needle in RAW_NEEDLES:
                        self.assertNotIn(needle, html)

    # ---- debranding switches ----------------------------------------------

    @skip_if_website
    def test_login_powered_by_and_database_link(self):
        base = self._login_html()
        self.assertIn('utm_medium=auth', base)
        has_db_link = '/web/database/manager' in base
        self.assertEqual(has_db_link, bool(config['list_db']))

        # master off: sub-switches do nothing
        self._save({'glass_debrand': False, 'glass_debrand_powered': True, 'glass_debrand_db': True})
        self.assertEqual(self._login_html(), base)

        self._save({'glass_debrand': True, 'glass_debrand_powered': True, 'glass_debrand_db': False})
        html = self._login_html()
        self.assertNotIn('utm_medium=auth', html)
        self.assertEqual('/web/database/manager' in html, has_db_link)

        self._save({'glass_debrand_powered': False, 'glass_debrand_db': True})
        html = self._login_html()
        self.assertIn('utm_medium=auth', html)
        self.assertNotIn('/web/database/manager', html)
        if has_db_link:
            self.assertNotIn('border-end', html)

        self._save({'glass_debrand_powered': True})
        html = self._login_html()
        self.assertNotIn('utm_medium=auth', html)
        self.assertNotIn('/web/database/manager', html)
        self.assertNotIn('border-top', html.split('o_database_list', 1)[1].split('</form>', 1)[1])
        # the rest of the page is untouched
        self.assertIn('oe_login_form', html)
        self.assertIn('name="csrf_token"', html)

    @skip_if_website
    def test_title_switch(self):
        """W14 (BL-096): the tab title names the company instead of "Odoo"; the brand replaces it while the switch is on."""
        html = self._login_html()
        self.assertEqual(title_of(html), self.company.name)
        self._save({'glass_brand_name': 'Acme', 'glass_debrand': True, 'glass_debrand_title': False})
        self.assertEqual(title_of(self._login_html()), self.company.name)
        self._save({'glass_debrand_title': True})
        self.assertEqual(title_of(self._login_html()), 'Acme')
        self._save({'glass_brand_name': ''})
        self.assertEqual(title_of(self._login_html()), self.company.name)
        self._save({'glass_debrand': False})
        self.assertEqual(title_of(self._login_html()), self.company.name)

    @skip_if_website
    def test_brand_is_shown_next_to_the_logo_only_when_debranded(self):
        self._save({'glass_brand_name': 'Acme', 'glass_debrand': False})
        self.assertNotIn('o_glass_login_brand', self._login_html())
        self._save({'glass_debrand': True})
        self.assertRegex(self._login_html(), r'o_glass_login_brand[^>]*>Acme<')
        self._save({'glass_login_logo': False})
        html = self._login_html()
        self.assertNotIn('o_glass_login_brand', html)
        self.assertNotIn('/web/binary/company_logo', html)

    def test_upgrade_attribute_on_the_backend(self):
        self.authenticate('admin', 'admin')
        self.assertNotIn('data-glass-debrand-upgrade', self.url_open('/odoo').text)
        self._save({'glass_debrand': True, 'glass_debrand_upgrade': True})
        self.assertIn('data-glass-debrand-upgrade="1"', self.url_open('/odoo').text)
        self._save({'glass_debrand_upgrade': False})
        self.assertNotIn('data-glass-debrand-upgrade', self.url_open('/odoo').text)

    def _render_mail(self, template: str) -> str:
        message = self.env['mail.message'].create({
            'body': '<p>Hello</p>', 'model': 'res.partner', 'res_id': self.company.partner_id.id,
            'message_type': 'comment',
        })
        values = {
            'message': message, 'company': self.company, 'lang': 'en_US', 'show_unfollow': True,
            'subtype': self.env.ref('mail.mt_comment'), 'author_user': self.admin,
            'email_notification_force_header': False, 'email_notification_allow_header': False,
            'email_notification_force_footer': True, 'email_notification_allow_footer': True,
            'has_button_access': False, 'is_discussion': True, 'subtitles': [], 'tracking_values': [],
            'email_add_signature': False, 'signature': '', 'record_name': 'Doc', 'model_description': 'document',
            'record': self.company.partner_id,
        }
        return str(self.env['ir.qweb']._render(template, values, minimal_qcontext=True))

    def test_email_footer_switch(self):
        for template in ('mail.mail_notification_layout', 'mail.mail_notification_light'):
            with self.subTest(template=template):
                self._save({'glass_debrand': False})
                html = self._render_mail(template)
                self.assertIn('utm_medium=email', html)
                self.assertIn('Powered by', html)
                self.assertIn('/mail/unfollow', html)

                self._save({'glass_debrand': True, 'glass_debrand_email': False})
                self.assertEqual(self._render_mail(template), html)

                self._save({'glass_debrand_email': True})
                cleaned = self._render_mail(template)
                self.assertNotIn('utm_medium=email', cleaned)
                self.assertNotIn('Powered by', cleaned)
                self.assertNotIn('odoo.com', cleaned)
                self.assertIn('/mail/unfollow', cleaned)
                self.assertIn('Hello', cleaned)
                self.assertNotIn('Unfollow</a> |', cleaned)

    def test_brand_promotion_template_hook(self):
        view = self.env.ref('kakigori_theme.brand_promotion')
        self.assertEqual(view.inherit_id.key, 'web.brand_promotion')
        self.assertIn("_glass_debrand_on('powered')", view.arch_db)
        self.assertNotIn('t-out', view.arch_db)
