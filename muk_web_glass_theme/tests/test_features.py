from __future__ import annotations

import re
from pathlib import Path

from odoo.tests import tagged
from odoo.tests.common import TransactionCase

MODULE = Path(__file__).parents[1]
FEATURES = MODULE / 'static/src/webclient/features'
FEATURE_FILES = sorted(p for p in FEATURES.iterdir() if p.suffix in {'.js', '.xml', '.scss'})

FORBIDDEN_SINKS = (
    r't-raw', r't-out', r'markup\(', r'innerHTML', r'outerHTML', r'insertAdjacentHTML',
    r'document\.write', r'\beval\(', r'new Function', r'dangerouslySetInnerHTML', r'xml`',
    r'window\.open', r'location\.(href|assign|replace)\s*=', r'\.srcdoc',
)


@tagged('post_install', '-at_install')
class TestGlassFeatureSources(TransactionCase):
    """W8 is client code on top of core routes: no sink for names or report content, no network, no endpoint."""

    def test_expected_files(self):
        self.assertEqual(
            {p.name for p in FEATURE_FILES},
            {
                'bookmarks.js', 'features.js', 'features.scss', 'features.xml', 'lang_switch.js', 'line_search.js',
                'preview_utils.js', 'print_preview.js', 'record_preview.js', 'recent_apps.js',
                # W15: split into first-paint entry points and lazy parts
                'print_handler.js', 'preview_panels.scss', 'preview_panels.xml', 'record_preview_panel.js',
            },
        )

    def test_no_html_sinks(self):
        for path in FEATURE_FILES:
            text = path.read_text()
            for sink in FORBIDDEN_SINKS:
                with self.subTest(path=path.name, sink=sink):
                    self.assertIsNone(re.search(sink, text), f'{sink} found in {path.name}')

    def test_no_external_urls_or_new_network_code(self):
        for path in FEATURE_FILES:
            text = path.read_text()
            with self.subTest(path=path.name):
                self.assertNotRegex(text, r'https?://')
                self.assertNotRegex(text, r'\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\b')
                self.assertNotRegex(text, r'@import|url\(')

    def test_only_core_routes_and_orm_calls(self):
        """Routes: the core download (through ``downloadReport``) and the report HTML (``getReportUrl``) only."""
        for path in FEATURE_FILES:
            text = path.read_text()
            self.assertNotRegex(text, r"\brpc\(\s*['\"]/", path.name)
        calls = set()
        for path in FEATURE_FILES:
            calls |= set(re.findall(r"orm\.(\w+)\(\s*'([\w.]+)'", path.read_text()))
        self.assertEqual(
            calls,
            {
                ('searchRead', 'glass.bookmark'),
                ('create', 'glass.bookmark'),
                ('unlink', 'glass.bookmark'),
                ('call', 'glass.bookmark'),
                ('call', 'res.lang'),
                ('write', 'res.users'),
            },
        )

    def test_templates_render_escaped_text_only(self):
        xml = (FEATURES / 'features.xml').read_text() + (FEATURES / 'preview_panels.xml').read_text()  # W15: panels are lazy
        self.assertGreaterEqual(xml.count('t-esc='), 8)
        for src in re.findall(r't-att-src="([^"]+)"', xml):
            self.assertEqual(src, 'reportUrl')
        # the report frame: literal sandbox attribute, no dynamic sandbox, no scripts allowed
        frames = re.findall(r'<iframe[^>]*>', xml, re.S)
        self.assertEqual(len(frames), 1)
        self.assertIn('sandbox="allow-same-origin allow-modals"', frames[0])
        self.assertNotIn('t-att-sandbox', frames[0])
        js = (FEATURES / 'print_preview.js').read_text()
        self.assertIn("PRINT_SANDBOX = 'allow-same-origin allow-modals'", js)
        for flag in ('allow-scripts', 'allow-top-navigation', 'allow-popups', 'allow-forms'):
            self.assertNotIn(flag, xml.replace('no scripts', ''))
            self.assertNotRegex(js.split('export const PRINT_SANDBOX')[1].split('\n')[0], flag)

    def test_preview_panel_is_not_resolved_by_name(self):
        """Controllers that copy ``ListController.components`` (e.g. sales) must still render the panel."""
        xml = (FEATURES / 'features.xml').read_text()
        self.assertNotIn('<GlassRecordPreview', xml)
        self.assertIn('t-component="glassPreviewComponent"', xml)

    def test_bookmark_security_artifacts(self):
        rule = self.env.ref('muk_web_glass_theme.glass_bookmark_rule_owner')
        self.assertFalse(rule.groups, 'the owner rule is global')
        self.assertEqual(rule.domain_force, "[('user_id', '=', user.id)]")
        self.assertTrue(rule.perm_read and rule.perm_write and rule.perm_create and rule.perm_unlink)
        access = self.env['ir.model.access'].search([('model_id.model', '=', 'glass.bookmark')])
        self.assertEqual(access.group_id, self.env.ref('base.group_user'))
        self.assertTrue(access.perm_read and access.perm_write and access.perm_create and access.perm_unlink)
        self.assertFalse(
            self.env['glass.bookmark']._fields.keys() & {'url', 'href', 'link', 'path'}
        )

    def test_recent_apps_use_storage_only_for_integers(self):
        js = (FEATURES / 'recent_apps.js').read_text()
        self.assertEqual(len(re.findall(r'localStorage', js)), 2)
        self.assertIn('Number.isInteger(id) && id > 0', js)
