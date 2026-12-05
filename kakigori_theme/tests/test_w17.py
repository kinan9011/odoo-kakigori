from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from pathlib import Path

from odoo.tests import tagged
from odoo.tests.common import BaseCase, TransactionCase

MODULE = Path(__file__).parents[1]
AI_MODULE = MODULE.parent / 'kakigori_theme_ai'
SRC = MODULE / 'static/src'
WEB = SRC / 'webclient'


def strip_comments(text: str) -> str:
    return re.sub(r'(?m)//.*$', '', re.sub(r'/\*.*?\*/', '', text, flags=re.S))


def block(text: str, selector: str, last: bool = False) -> str:
    """The body of the first (or last) rule that starts with ``selector`` (SCSS written one rule per block in this code base)."""
    start = (text.rindex if last else text.index)(selector + ' {') + len(selector) + 2
    depth, i = 1, start
    while depth and i < len(text):
        depth += {'{': 1, '}': -1}.get(text[i], 0)
        i += 1
    return text[start:i - 1]


@tagged('post_install', '-at_install')
class TestGlassWaveSeventeenSources(BaseCase):
    """W17: regression probes for the visual / structural findings of the independent final review (the browser behaviour
    is covered by the HOOT suite and by the live matrix of the wave)."""

    # ------------------------------------------------------------ shell

    def test_launcher_menu_hits_are_one_column_and_cannot_overprint(self):
        text = strip_comments((WEB / 'shell/launcher.scss').read_text())
        self.assertNotIn('&.o_glass_launcher_hits', text, 'the doubled class outranked the single column rule')
        hits = block(text, '.o_glass_launcher_hits', last=True)
        self.assertIn('grid-template-columns: minmax(0, 1fr)', hits)
        self.assertNotIn('auto-fill', hits)
        for selector in ('.o_glass_hit_path', '.o_glass_hit_label'):
            body = block(text, selector)
            self.assertIn('text-overflow: ellipsis', body)
            self.assertIn('min-width: 0', body)

    def test_every_menu_item_button_of_the_theme_is_navigable_by_the_arrow_keys(self):
        """FF-1: core's dropdown navigates only `.o-navigable` / `DropdownItem`. A plain <button> in a menu is skipped by Tab and arrows."""
        offenders = []
        for path in [*SRC.rglob('*.xml'), *AI_MODULE.glob('static/src/**/*.xml')]:
            try:
                root = ET.parse(path).getroot()
            except ET.ParseError:
                continue
            parent = {child: node for node in root.iter() for child in node}
            for dropdown in root.iter('Dropdown'):
                for slot in dropdown.iter():
                    if slot.get('t-set-slot') != 'content':
                        continue
                    for el in slot.iter():
                        if el.tag not in ('button', 'a'):
                            continue
                        ancestors, node = [], el
                        while node in parent:
                            node = parent[node]
                            ancestors.append(node.tag)
                        if 'DropdownItem' in ancestors:
                            continue
                        if 'o-navigable' not in (el.get('class') or ''):
                            offenders.append(f'{path.name}: <{el.tag} class="{el.get("class")}">')
        self.assertEqual(offenders, [])
        for name, xml in (('shell/shell.xml', 'o_glass_dark_btn'), ('drawer/drawer_service.xml', 'o_glass_theme_btn')):
            text = (WEB / name).read_text()
            self.assertRegex(text, rf'class="{xml}[^"]*o-navigable')

    def test_phone_menu_panel_keeps_tab_inside(self):
        """FF-2: the panel declares aria-modal, so Tab wraps inside it."""
        js = (WEB / 'shell/patches.js').read_text()
        self.assertIn("ev.key === 'Tab'", js)
        self.assertIn('.o_app_menu_sidebar', js.split("ev.key === 'Tab'", 1)[1][:400])

    # ------------------------------------------------------------ views

    def test_kanban_sticky_header_is_a_solid_surface(self):
        text = strip_comments((WEB / 'views/kanban.scss').read_text())
        header = block(text, '.o_kanban_header')
        self.assertRegex(header, r'background:\s*var\(--card\)')
        self.assertNotIn('transparent', header.split('.o_column_title')[0])
        # the group container keeps its quiet tint
        self.assertIn('55%', block(text, '.o_kanban_group'))

    def test_facet_label_is_centred_in_its_pill(self):
        text = strip_comments((WEB / 'views/control_panel.scss').read_text())
        facet = block(text, '.o_searchview .o_searchview_facet')
        label = facet.split('.o_searchview_facet_label', 1)[1]
        for needle in ('align-items: center', 'height: 100%', 'line-height: 1', 'padding-block: 0'):
            self.assertIn(needle, label)

    def test_search_ring_encloses_the_toggler(self):
        text = strip_comments((WEB / 'views/control_panel.scss').read_text())
        group = block(text, '.o_cp_searchview')
        self.assertIn('&:has(:focus-visible)', group)
        self.assertIn('@include glass-focus-ring(1px)', group)
        shell = block(text, '.o_cp_searchview .o_searchview')
        self.assertNotIn('glass-focus-ring', shell, 'a ring on the shell alone stops before the toggler')

    def test_schedule_activity_dialog_keeps_its_padding(self):
        text = strip_comments((WEB / 'components/overlays.scss').read_text())
        body = block(text, '.modal-body.o_act_window')
        self.assertIn('padding: var(--modal-padding) !important', body)

    def test_modal_body_keeps_a_focus_ring(self):
        text = strip_comments((WEB / 'components/overlays.scss').read_text())
        self.assertNotRegex(text, r'\.modal-body:focus-visible\s*\{\s*outline:\s*0')
        self.assertIn('@include glass-focus-ring(-2px)', text)

    def test_record_preview_lies_over_the_list_instead_of_squeezing_it(self):
        text = strip_comments((WEB / 'features/preview_panels.scss').read_text())
        grid = block(text, '.o_content:has(> .o_glass_record_preview)')
        self.assertIn('grid-template-columns: minmax(0, 1fr)', grid)
        self.assertNotIn('320px', grid)
        panel = block(text, '.o_glass_record_preview')
        for needle in ('grid-area: 1 / 1', 'justify-self: end', 'width: #{"min(320px, 100%)"}', 'position: sticky'):
            self.assertIn(needle, panel)

    def test_values_and_titles_use_the_chosen_family(self):
        text = strip_comments((WEB / 'views/form.scss').read_text())
        self.assertRegex(text, r'\.o_form_view \.o_input,[^{]*\{\s*font-family:\s*inherit')

    def test_statusbar_label_is_centred_and_the_time_in_stage_is_readable(self):
        text = strip_comments((WEB / 'components/navigation.scss').read_text())
        arrow = text.split('> .o_arrow_button.o_arrow_button:not(.d-none) {', 1)[1]
        self.assertIn('display: inline-flex', arrow)
        self.assertIn('align-items: center', arrow)
        current = arrow.split('&.o_arrow_button_current,', 1)[1]
        self.assertIn('.text-muted', current)
        self.assertIn('color: inherit !important', current)

    def test_destructive_confirmation_and_error_dialogs_look_like_it(self):
        js = (WEB / 'views/dialogs.js').read_text()
        self.assertIn("'btn-danger'", js)
        self.assertIn("_t('Delete')", js)
        self.assertIn('glassConfirmClass', (WEB / 'views/dialogs.xml').read_text())
        css = strip_comments((WEB / 'components/overlays.scss').read_text())
        self.assertIn('.modal-content.o_error_dialog', css)
        self.assertIn('var(--bad)', block(css, '.modal-content.o_error_dialog'))

    def test_no_transition_ignores_the_motion_token(self):
        """A2-9: reduced motion zeroes `--glass-dur`; a literal duration would keep moving."""
        offenders = []
        for path in [*SRC.rglob('*.scss'), *AI_MODULE.glob('static/src/**/*.scss')]:
            for line in strip_comments(path.read_text()).splitlines():
                if re.search(r'\btransition\s*:', line) and re.search(r'(?<![\w-])\.?\d*\.?\d+m?s\b', re.sub(r'var\(--glass-dur,[^)]*\)', '', line)):
                    offenders.append(f'{path.name}: {line.strip()}')
        self.assertEqual(offenders, [])

    def test_forced_colors_chart_bars_are_not_disabled_text(self):
        text = (SRC / 'scss/forced_colors.scss').read_text()
        self.assertNotIn('GrayText', strip_comments(text))

    def test_dead_exports_are_gone(self):
        self.assertNotIn('ZOOM_STEP', (WEB / 'features/print_preview.js').read_text())
        self.assertNotIn('PWA_COLOR_KEYS', (WEB / 'drawer/options.js').read_text())

    # ------------------------------------------------------------ blur

    def test_tiles_and_print_scrim_do_not_blur(self):
        header = strip_comments((WEB / 'shell/header.scss').read_text())
        tiles = header.split(':root[data-glass-topbar="tiles"]', 1)[1].split(':root[data-glass-variant]', 1)[0]
        self.assertNotRegex(tiles, r'(?<!-webkit-)backdrop-filter:\s*var\(')
        self.assertNotIn('backdrop-filter', strip_comments((WEB / 'features/preview_panels.scss').read_text()))

    # ------------------------------------------------------------ dashboard

    def test_dashboard_layout_has_no_orphan_tiles_and_every_period_is_reachable(self):
        text = strip_comments((WEB / 'dashboard/dashboard.scss').read_text())
        self.assertRegex(text, r'@media \(max-width: #\{glass-bp-max\("dash-wide"\)\}\) \{\s*\.o_glass_dash_myday,\s*\.o_glass_dash_period \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}')
        self.assertIn('flex-wrap: wrap; overflow: visible', text)

    def test_colour_help_matches_what_the_colour_does(self):
        xml = (WEB / 'drawer/theme_drawer.xml').read_text()
        self.assertIn('Colors the date and the bars of the weekly chart', xml)
        self.assertNotIn('and of the current week', xml)

    # ------------------------------------------------------------ login

    def test_login_dark_gradient_is_deep_and_a_logo_has_a_backing_chip(self):
        text = strip_comments((SRC / 'login/login.scss').read_text())
        self.assertIn('--lg-grad-a', text)
        self.assertIn('oklch(.42 .1 var(--acc-h))', text)
        self.assertEqual(text.count('@include glass-login-dark-extras'), 2, 'explicit dark and auto under a dark system theme')
        self.assertIn('.card-body > .text-center > img', text)
        self.assertIn('border-color: var(--border-strong)', block(text, '.list-group-item,\n        .list-group-item-action'))


@tagged('post_install', '-at_install')
class TestGlassWaveSeventeenSettings(TransactionCase):
    """Settings: the Kakigori block covers every area of the drawer, finds what people search for, and MuK's block points at it."""

    def settings(self):
        view = self.env.ref('kakigori_theme.view_res_config_settings_theme_drawer')
        root = ET.fromstring(view.arch_db)
        return {s.get('id'): s for s in root.iter('setting')}

    def test_every_drawer_area_has_a_row_with_the_words_people_search_for(self):
        rows = self.settings()
        sections = {rows[key].find('widget').get('section') for key in rows}
        self.assertLessEqual({'shell', 'features', 'colors', 'fonts', 'branding', 'login', 'pwa'}, sections)
        text = ' '.join((s.get('string') or '') + ' ' + (s.get('help') or '') for s in rows.values()).lower()
        for noun in ('dark', 'light', 'aurora', 'graphite', 'record preview', 'print preview', 'bookmarks', 'language', 'pwa', 'logo', 'font', 'accent', 'login'):
            self.assertIn(noun, text, noun)

    def test_the_pointer_is_the_first_row_of_muks_block_and_says_what_applies(self):
        view = self.env.ref('kakigori_theme.view_res_config_settings_muk_theme_pointer')
        root = ET.fromstring(view.arch_db)
        xpath = root if root.tag == 'xpath' else root.find('xpath')
        self.assertEqual(xpath.get('expr'), "//block[@id='theme_settings']/setting[1]")
        self.assertEqual(xpath.get('position'), 'before')
        pointer = xpath.find('setting')
        self.assertEqual(pointer.get('groups'), 'base.group_system')
        self.assertIn('accent color and fonts', pointer.get('help'))
        self.assertIn('browser tab icon', pointer.get('help'))
        # muk_web_theme is not edited: the view is ours and inherits the MuK one
        self.assertEqual(view.inherit_id, self.env.ref('muk_web_theme.view_res_config_settings_colors_form'))
