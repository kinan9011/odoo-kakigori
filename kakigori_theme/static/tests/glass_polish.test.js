import { describe, expect, test } from '@odoo/hoot';
import { click, press, queryAll, queryAllTexts } from '@odoo/hoot-dom';
import { animationFrame } from '@odoo/hoot-mock';

import { user } from '@web/core/user';
import { MainComponentsContainer } from '@web/core/main_components_container';
import { registry } from '@web/core/registry';

import { mountWithCleanup, patchTranslations, patchWithCleanup } from '@web/../tests/web_test_helpers';

import { defineMailModels } from '@mail/../tests/mail_test_helpers';

import { filterFacetNames, searchChanged } from '@kakigori_theme/webclient/views/empty_search';
import { MAX_LISTED_FIELDS, invalidFieldsMessage } from '@kakigori_theme/webclient/views/form_errors';
import { GlassAppearance } from '@kakigori_theme/webclient/shell/patches';
import {
    SECTION_IDS,
    SECTION_TAB,
    resolveSection,
    sectionsOf,
} from '@kakigori_theme/webclient/drawer/options';

describe.current.tags('desktop');
defineMailModels();

test.tags('kakigori_theme');
test('the invalid-fields toast names the fields as text, caps the list and falls back to core wording (BL-084)', () => {
    patchTranslations();
    expect(invalidFieldsMessage([])).toBe('Missing required fields');
    expect(invalidFieldsMessage([''])).toBe('Missing required fields');
    expect(invalidFieldsMessage(['Name'])).toBe('Check these fields: Name');
    expect(invalidFieldsMessage(['Name', 'Email', 'Phone'])).toBe('Check these fields: Name, Email, Phone');
    expect(MAX_LISTED_FIELDS).toBe(3);
    expect(invalidFieldsMessage(['A', 'B', 'C', 'D', 'E'])).toBe('Check these fields: A, B, C and 2 more');
    // labels are strings only: a non-string never reaches the message
    expect(invalidFieldsMessage([{ toString: () => '<img src=x>' }, 'Name'])).toBe('Check these fields: Name');
});

test.tags('kakigori_theme');
test('drawer sections are a frozen list: unknown ids resolve to the first one (BL-072, BL-078)', () => {
    expect(SECTION_IDS).toEqual(['shell', 'controls', 'colors', 'fonts', 'features', 'branding', 'login', 'pwa']);
    expect(Object.isFrozen(SECTION_TAB)).toBe(true);
    for (const id of SECTION_IDS) {
        expect(resolveSection(id)).toBe(id);
    }
    for (const bad of [undefined, null, '', 'constructor', '__proto__', 'toString', '<script>', 'Shell']) {
        expect(resolveSection(bad)).toBe('shell');
    }
    expect(sectionsOf('look').map(([id]) => id)).toEqual(['shell', 'controls', 'colors', 'fonts']);
    expect(sectionsOf('identity').map(([id]) => id)).toEqual(['branding', 'login', 'pwa']);
    expect(sectionsOf('features')).toEqual([]);
});

test.tags('kakigori_theme');
test('Appearance: one systray control holds dark mode, and the theme drawer only for administrators (BL-074)', async () => {
    patchTranslations();
    patchWithCleanup(user, { isSystem: true });
    await mountWithCleanup(MainComponentsContainer);
    await mountWithCleanup(GlassAppearance);
    expect('.o_glass_appearance_btn').toHaveCount(1);
    expect('.o_glass_appearance_btn').toHaveAttribute('aria-label', 'Appearance');
    await click('.o_glass_appearance_btn');
    await animationFrame();
    expect(queryAllTexts('.o_glass_appearance_row .o_glass_appearance_scope')).toEqual(['Only for you', 'For all users']);
    expect(queryAll('.o_glass_appearance_row').length).toBe(2);
});

test.tags('kakigori_theme');
test('Appearance: a non administrator sees dark mode only (BL-074)', async () => {
    patchTranslations();
    patchWithCleanup(user, { isSystem: false });
    await mountWithCleanup(MainComponentsContainer);
    await mountWithCleanup(GlassAppearance);
    await click('.o_glass_appearance_btn');
    await animationFrame();
    expect(queryAllTexts('.o_glass_appearance_row .o_glass_appearance_scope')).toEqual(['Only for you']);
    expect('.o_glass_theme_btn').toHaveCount(0);
});

test.tags('kakigori_theme');
test('the systray has one Appearance entry instead of separate dark and theme buttons (BL-074)', () => {
    const systray = registry.category('systray');
    expect(systray.contains('kakigori_theme.appearance')).toBe(true);
    expect(systray.contains('kakigori_theme.dark')).toBe(false);
    expect(systray.contains('kakigori_theme.theme')).toBe(false);
});

test.tags('kakigori_theme');
test('choosing the theme row closes the Appearance menu and opens the drawer on the first section (BL-074)', async () => {
    patchTranslations();
    patchWithCleanup(user, { isSystem: true, activeCompany: { id: 1, name: 'Acme', glass: {} } });
    await mountWithCleanup(MainComponentsContainer);
    await mountWithCleanup(GlassAppearance);
    await click('.o_glass_appearance_btn');
    await animationFrame();
    expect('.o_glass_appearance_menu').toHaveCount(1);
    await click('.o_glass_theme_btn');
    await animationFrame();
    expect('.o_glass_appearance_menu').toHaveCount(0);
    expect('.o_glass_drawer').toHaveCount(1);
});

test.tags('kakigori_theme');
test('facet names for the empty-search state skip group-bys and non-text values (BL-103)', () => {
    patchTranslations(); // the fallback separator is `_t('or')`
    expect(filterFacetNames([])).toEqual([]);
    expect(filterFacetNames(undefined)).toEqual([]);
    expect(filterFacetNames([{ type: 'filter', values: ['Name: bob'] }, { type: 'groupBy', values: ['Country'] }])).toEqual(['Name: bob']);
    expect(filterFacetNames([{ type: 'field', values: ['a', 'b'] }])).toEqual(['a or b']);
    expect(filterFacetNames([{ type: 'filter', values: [1, null] }, null, { type: 'filter' }])).toEqual([]);
    // the facet brings its own (translated) separator (kakigori#316)
    expect(filterFacetNames([{ type: 'field', values: ['a', 'b'], separator: 'oder' }])).toEqual(['a oder b']);
});

test.tags('kakigori_theme');
test('searchChanged compares the active search items with the default ones (kakigori#316)', () => {
    const item = (type, isDefault) => ({ type, isDefault });
    const model = (query, items) => ({ query: query.map((id) => ({ searchItemId: id })), searchItems: items });
    const items = { 1: item('filter', true), 2: item('filter', false), 3: item('groupBy', true) };
    expect(searchChanged(model([1], items))).toBe(false); // only the default filter
    expect(searchChanged(model([1, 3], items))).toBe(false); // group-bys are ignored
    expect(searchChanged(model([1, 2], items))).toBe(true); // one more filter
    expect(searchChanged(model([], items))).toBe(true); // the default was removed
    const withFavorite = { ...items, 4: item('favorite', true) };
    expect(searchChanged(model([4], withFavorite))).toBe(false); // a default favorite replaces the default filters
    expect(searchChanged(model([1], withFavorite))).toBe(true);
    expect(searchChanged(model([2], { ...items, 4: item('favorite', false) }))).toBe(true);
    expect(searchChanged(undefined)).toBe(false);
});

test.tags('kakigori_theme');
test('Appearance: the arrow keys reach both rows and Enter uses the focused one (W17, FF-1)', async () => {
    patchTranslations();
    patchWithCleanup(user, { isSystem: true, activeCompany: { id: 1, name: 'Acme', glass: {} } });
    await mountWithCleanup(MainComponentsContainer);
    await mountWithCleanup(GlassAppearance);
    await click('.o_glass_appearance_btn');
    await animationFrame();
    expect(queryAll('.o_glass_appearance_row.o-navigable')).toHaveLength(2);
    await press('ArrowDown');
    const first = document.activeElement;
    expect(first.classList.contains('o_glass_appearance_row')).toBe(true);
    await press('ArrowDown');
    const second = document.activeElement;
    expect(second.classList.contains('o_glass_appearance_row')).toBe(true);
    expect(second).not.toBe(first);
    await press('ArrowUp');
    expect(document.activeElement).toBe(first);
    await press('ArrowDown');
    await press('Enter'); // the theme row: closes the menu and opens the drawer
    await animationFrame();
    expect('.o_glass_appearance_menu').toHaveCount(0);
    expect('.o_glass_drawer').toHaveCount(1);
});
