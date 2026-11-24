import { parseXML } from '@web/core/utils/xml';

import { normalize } from '../shell/utils';

/**
 * Pure helpers of the record preview and the line search. Nothing here reads the DOM or calls the
 * server: the preview only ever shows fields that the server already put into the form view of the
 * current user (`get_views` strips nodes of groups the user lacks and `fields` of unreadable ones).
 */

export const PREVIEW_MAX_FIELDS = 8;

// Types that make no sense in a 320px summary (or could carry markup / large payloads).
const SKIPPED_TYPES = new Set([
    'one2many',
    'many2many',
    'binary',
    'html',
    'json',
    'properties',
    'properties_definition',
    'many2one_reference',
    'reference',
]);
const SKIPPED_WIDGETS = new Set(['handle', 'password', 'image', 'signature', 'html', 'many2many_tags', 'one2many']);
// Containers whose fields are not part of the main data block.
const SKIPPED_TAGS = new Set(['notebook', 'chatter', 'field', 'button', 'header', 'footer', 'form', 'list', 'kanban']);

function staticallyInvisible(expr) {
    return expr === '1' || expr === 'True' || expr === 'true';
}

function collect(node, inherited, out, fields) {
    for (const child of node.children) {
        const tag = child.tagName;
        const invisible = child.getAttribute('invisible');
        if (staticallyInvisible(invisible) || child.getAttribute('groups')) {
            continue; // groups are already resolved by the server; a leftover attribute fails closed
        }
        const chain = invisible ? [...inherited, invisible] : inherited;
        if (tag === 'field') {
            const name = child.getAttribute('name');
            const info = fields[name];
            const widget = child.getAttribute('widget');
            if (
                !info ||
                SKIPPED_TYPES.has(info.type) ||
                SKIPPED_WIDGETS.has(widget) ||
                child.hasAttribute('password') ||
                staticallyInvisible(child.getAttribute('column_invisible'))
            ) {
                continue;
            }
            out.push({
                name,
                type: info.type,
                label: child.getAttribute('string') || info.string || name,
                invisible: chain,
                field: info,
                options: child.getAttribute('options') || '',
            });
        } else if (
            !SKIPPED_TAGS.has(tag) &&
            child.getAttribute('name') !== 'button_box' &&
            !/\boe_chatter\b/.test(child.getAttribute('class') || '')
        ) {
            collect(child, chain, out, fields);
        }
    }
}

/**
 * Fields of the form view that the preview shows, in view order: top level fields of the sheet
 * (never notebook pages, one2many lines, chatter, stat buttons, binaries, html, passwords).
 * `invisible` is the list of `invisible` expressions of the field and its containers; a field is
 * shown only when none of them evaluates to true (see `isVisible`).
 */
export function previewFields(arch, fields, limit = PREVIEW_MAX_FIELDS) {
    const root = typeof arch === 'string' ? parseXML(arch) : arch;
    const out = [];
    collect(root, [], out, fields || {});
    const seen = new Set();
    return out.filter((entry) => !seen.has(entry.name) && seen.add(entry.name)).slice(0, limit);
}

/** The status field of the form header (`<header><field widget="statusbar"/>`), if any. */
export function previewStatusField(arch, fields) {
    const root = typeof arch === 'string' ? parseXML(arch) : arch;
    for (const node of root.querySelectorAll('header > field')) {
        const info = fields?.[node.getAttribute('name')];
        if (info?.type === 'selection' || info?.type === 'many2one') {
            return { name: node.getAttribute('name'), type: info.type, field: info };
        }
    }
    return null;
}

/**
 * Evaluate the `invisible` chain of an entry. Any evaluation problem hides the field (fail closed).
 * `evaluate(expr)` is injected (`evaluateBooleanExpr` with the record's context).
 */
export function isVisible(entry, evaluate) {
    try {
        return entry.invisible.every((expr) => !evaluate(expr));
    } catch {
        return false;
    }
}

/** `web_read` specification of the shown fields (many2one only needs the name of the target). */
export function previewSpecification(entries, status) {
    const spec = { display_name: {} };
    for (const entry of [...entries, ...(status ? [status] : [])]) {
        spec[entry.name] = entry.type === 'many2one' ? { fields: { display_name: {} } } : {};
    }
    return spec;
}

/**
 * Line search: every whitespace separated word of the query must occur in the visible cell texts
 * of a row (accent and case insensitive). An empty query matches everything.
 */
export function lineMatches(texts, query) {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    if (!words.length) {
        return true;
    }
    const haystack = normalize((texts || []).join(' '));
    return words.every((word) => haystack.includes(word));
}
