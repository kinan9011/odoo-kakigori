from __future__ import annotations

import ast
import re
from pathlib import Path

from odoo.tests import tagged
from odoo.tests.common import TransactionCase

MODULE = Path(__file__).parents[1]
SRC = MODULE / 'static/src'
FILES = sorted(p for p in SRC.rglob('*') if p.suffix in {'.js', '.xml', '.scss'})
FORBIDDEN_SINKS = (
    r't-raw', r't-out', r'markup\(', r'innerHTML', r'outerHTML', r'insertAdjacentHTML',
    r'document\.write', r'\beval\(', r'new Function', r'dangerouslySetInnerHTML', r'xml`',
    r'window\.open', r'location\.(href|assign|replace)\s*=', r'\.srcdoc',
)


@tagged('post_install', '-at_install')
class TestGlassAISources(TransactionCase):
    """The client of the AI addon: no HTML sink for model output, no network of its own, no key in the browser."""

    def test_expected_files(self):
        self.assertEqual(
            {p.name for p in FILES},
            {
                'ai.js', 'ai.scss', 'ai_tab.js', 'ai_tab.xml', 'chatter_summary.js', 'chatter_summary.xml',
                'discuss_draft.js', 'privacy.js', 'result_dialog.js', 'result_dialog.xml', 'search_ai.js', 'search_ai.xml',
                'systray.js', 'systray.xml',
            },
        )

    def test_no_html_sinks_and_no_network(self):
        for path in FILES:
            text = path.read_text()
            with self.subTest(path=path.name):
                for sink in FORBIDDEN_SINKS:
                    self.assertIsNone(re.search(sink, text), sink)
                self.assertNotRegex(text, r'https?://')
                self.assertNotRegex(text, r'\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\b')
                self.assertNotRegex(text, r'@import|url\(')
                self.assertNotRegex(text, r'sessionStorage|indexedDB|console\.')
                if path.name != 'privacy.js':  # W12: the one place that keeps the first-use notice flag (see test below)
                    self.assertNotRegex(text, r'localStorage')

    def test_only_the_expected_server_calls(self):
        calls = set()
        for path in FILES:
            text = path.read_text()
            self.assertNotRegex(text, r"\brpc\(\s*['\"/]")
            calls |= set(re.findall(r"[oO]rm\w*\.(\w+)\(\s*'([\w.]+)',\s*'(\w+)'", text))
        self.assertEqual(
            calls,
            {
                ('call', 'glass.ai', 'search_domain'),
                ('call', 'glass.ai', 'summarise'),
                ('call', 'glass.ai', 'draft_reply'),
                ('call', 'res.company', 'glass_ai_settings'),
            },
        )

    def test_the_key_is_write_only_in_the_browser(self):
        tab = (SRC / 'ai_tab.xml').read_text()
        field = re.search(r'<input[^>]*id="o_glass_ai_api_key"[^>]*/>', tab, re.S).group(0)
        self.assertIn('type="password"', field)
        # the field shows only the key that is waiting for Save (drawer state), never one that came from the server
        self.assertNotRegex(field, r'\svalue=|t-model')
        self.assertEqual(re.findall(r't-att-value="([^"]+)"', field), ['keyValue'])
        self.assertIn('autocomplete="new-password"', field)
        for path in FILES:
            text = path.read_text()
            with self.subTest(path=path.name):
                # the key is only ever assigned from the typed input, never read from a record, session or answer
                self.assertNotRegex(text, r'glass\??\.(ai_)?api_key|settings\??\.(api_)?key|\.api_key\b')
        js = (SRC / 'ai_tab.js').read_text()
        # assigned from the typed input, or to false / null (remove the stored key / send nothing); never from the server
        self.assertEqual(
            re.findall(r"values\.ai_api_key\s*=(?!=)\s*([^;]+);", js),
            ['false', 'null', "value === '' ? null : value"],
        )


    def test_model_output_is_rendered_as_text_only(self):
        xml = (SRC / 'result_dialog.xml').read_text()
        self.assertEqual(re.findall(r't-esc="([^"]+)"', xml), ['props.scope', 'state.title', 'state.error', 'state.text', 'retryLabel'])
        for path in FILES:
            if path.suffix == '.xml':
                self.assertNotRegex(path.read_text(), r't-(out|raw)=|t-att-inner|t-set-body')

    def test_draft_is_never_sent(self):
        js = (SRC / 'discuss_draft.js').read_text()
        self.assertNotRegex(js, r'sendMessage|message_post|post\(|\.send\b')
        self.assertIn('composerText', js)

    def test_the_note_action_only_fills_the_composer(self):
        """BL-043: "Add as internal note" opens the note composer with the text; nothing is posted from the addon."""
        for name in ('chatter_summary.js', 'result_dialog.js'):
            self.assertNotRegex((SRC / name).read_text(), r'sendMessage|message_post|\.post\(|\.send\b|onPostCallback|/mail/message/post')
        self.assertIn('composerText', (SRC / 'chatter_summary.js').read_text())

    def test_the_first_use_notice_promises_what_the_server_sends(self):
        """BL-042: the numbers of the notice are the limits of ``glass.ai`` (``MAX_MESSAGES`` / ``MAX_THREAD_CHARS``)."""
        js = (SRC / 'privacy.js').read_text()
        python = (MODULE / 'models/glass_ai.py').read_text()
        self.assertEqual(
            (re.search(r'SUMMARY_MESSAGES = (\d+);', js).group(1), re.search(r'SUMMARY_CHARS = (\d+);', js).group(1)),
            (re.search(r'MAX_MESSAGES = (\d+)', python).group(1), re.search(r'MAX_THREAD_CHARS = (\d+)', python).group(1)),
        )

    def test_the_only_browser_storage_is_one_boolean_per_user(self):
        """The only file that touches ``localStorage`` stores the notice flag ('1') under one key, wrapped in try / catch."""
        for path in FILES:
            if path.name != 'privacy.js':
                self.assertNotIn('localStorage', path.read_text())
        js = (SRC / 'privacy.js').read_text()
        self.assertEqual(re.findall(r"localStorage\.(\w+)\(", js), ['getItem', 'setItem'])
        self.assertEqual(re.findall(r"setItem\([^,]+,\s*'(\w+)'\)", js), ['1'])
        self.assertEqual(js.count('try {'), 2)
        self.assertEqual(len(re.findall(r"'muk_web_glass_theme_ai\.[a-z_]+'", js)), 1)

    def test_manifest(self):
        manifest = ast.literal_eval((MODULE / '__manifest__.py').read_text())
        self.assertEqual(set(manifest['depends']), {'mail', 'muk_ai', 'muk_web_glass_theme'})
        self.assertNotIn('muk_web_glass_theme_ai', (MODULE.parent / 'muk_web_glass_theme/__manifest__.py').read_text())
