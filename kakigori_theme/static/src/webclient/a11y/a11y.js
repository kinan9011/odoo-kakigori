import { browser } from '@web/core/browser/browser';
import { _t } from '@web/core/l10n/translation';
import { registry } from '@web/core/registry';
import { patch } from '@web/core/utils/patch';
import { Notebook } from '@web/core/notebook/notebook';
import { ListRenderer } from '@web/views/list/list_renderer';

import { rovingFocus } from '../shell/utils';

/**
 * Names for the controls core renders without one (W13, BL-062 / BL-065). The labels are constants (or the control's own
 * title); nothing read from the page is used as markup, and an existing name is never overwritten.
 */

/**
 * Sort state of a column header (BL-071): the sorted column says so (core renders only an arrow icon); the CSS gives it the accent.
 * Read by the `aria-sort` attribute of the header cell (a11y.xml), so it follows the render that changes the sort order and
 * costs nothing per row. `false` leaves the cell without the attribute (not sortable).
 */
patch(ListRenderer.prototype, {
    glassAriaSort(column) {
        if (!this.isSortable(column)) {
            return false;
        }
        const sorted = this.props.list?.orderBy?.[0];
        if (sorted?.name !== column.name) {
            return 'none';
        }
        return sorted.asc ? 'ascending' : 'descending';
    },
});

/** Keys of the notebook tablist (W17, FF-4): the arrows move the focus, Space opens the tab like Enter does. */
patch(Notebook.prototype, {
    onGlassTabKeydown(ev) {
        const tab = ev.target.closest('a[role="tab"]');
        if (!tab) {
            return;
        }
        if (ev.key === ' ' && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
            ev.preventDefault();
            tab.click();
            return;
        }
        rovingFocus(ev, ev.currentTarget, 'a[role="tab"]', { horizontal: this.props.orientation !== 'vertical' });
    },
});

// ----------------------------------------------------------------------
// Attributes that core JS renders (W13, BL-062 / BL-065 / BL-066). They are set by OWL templates of core, mail and the
// search bar on every render, so a template inherit cannot reach them all without forking markup: one observer repairs them.
// It only removes ARIA that is invalid for the element's role, or adds an empty alt / a constant label. No value of the page
// ever becomes markup, nothing is fetched. Work is batched into one animation frame.
// ----------------------------------------------------------------------

// roles and native elements that may carry aria-selected
const SELECTABLE = ['option', 'tab', 'row', 'gridcell', 'columnheader', 'rowheader', 'treeitem', 'cell'];
const SELECTABLE_TAGS = ['OPTION', 'TR', 'TD', 'TH'];

/** Repair one subtree: the root itself and its descendants (the whole document by default). Exported for the tests. */
export function repairAria(root = document) {
    const all = (selector) => {
        const found = root.querySelectorAll ? [...root.querySelectorAll(selector)] : [];
        if (root.matches?.(selector)) {
            found.unshift(root);
        }
        return found;
    };
    // aria-selected on comboboxes, search inputs and facets (invalid for their role); native option / row / cell keep it
    for (const el of all('[aria-selected]')) {
        if (!SELECTABLE.includes(el.getAttribute('role')) && !SELECTABLE_TAGS.includes(el.tagName)) {
            el.removeAttribute('aria-selected');
        }
    }
    // aria-label on a plain div (the mail avatar container; its image gets an alt instead)
    for (const el of all('.o-mail-Message-avatarContainer[aria-label]:not([role])')) {
        el.removeAttribute('aria-label');
    }
    // the navbar is a plain toolbar of links and buttons, not an ARIA menu without the menu children
    for (const el of all('.o_menu_sections[role="menu"], .o_menu_systray[role="menu"]')) {
        el.removeAttribute('role');
    }
    for (const el of all('a.o_menu_brand[role="menuitem"], .o_menu_sections > [role="menuitem"], .o_menu_systray > [role="menuitem"]')) {
        el.removeAttribute('role');
    }
    // aria-expanded on the mail composer actions div, aria-autocomplete on the search box container
    for (const el of all('.o-mail-Composer-actions[aria-expanded]:not([role])')) {
        el.removeAttribute('aria-expanded');
    }
    for (const el of all('.o_searchview[aria-autocomplete]:not([role="combobox"])')) {
        el.removeAttribute('aria-autocomplete');
    }
    // a search facet is not an item of a list (its container is a plain div): drop the role and the label the role needed
    for (const el of all('.o_searchview_facet[role="listitem"]')) {
        el.removeAttribute('role');
        el.removeAttribute('aria-label');
    }
    // selection checkboxes of the list (the header one selects all, group headers select their rows) and the icon-only optional
    // columns toggle: they are new DOM when a list, a row or a group is rendered, so the added-node repair names them once
    for (const input of all('.o_list_record_selector input.form-check-input:not([aria-label])')) {
        input.setAttribute('aria-label', input.closest('thead') ? _t('Select all records') : _t('Select record'));
    }
    for (const button of all('.o_optional_columns_dropdown button:not([aria-label]), .o_optional_columns_dropdown_toggle:not([aria-label])')) {
        if (!button.textContent.trim()) {
            button.setAttribute('aria-label', _t('Optional columns'));
        }
    }
    // an icon with the invalid role "image"
    for (const el of all('[role="image"]')) {
        el.setAttribute('role', 'img');
    }
    // icon-only controls of core that have no name on phones (BL-062): the back button of the breadcrumbs, the hidden message
    // action placeholders, the call / SMS links of phone fields
    for (const el of all('.o_back_button:not([aria-label]):not([aria-labelledby])')) {
        if (!el.textContent.trim()) {
            el.setAttribute('aria-label', _t('Back'));
        }
    }
    for (const el of all('.o-mail-Message-actions button:not([aria-label]):not([aria-labelledby]):not([title])')) {
        if (!el.textContent.trim()) {
            el.setAttribute('aria-label', _t('Message actions'));
        }
    }
    // an icon-only button of the top bar that has a title and no name (MuK's AI robot): the title is its name
    for (const el of all('.o_main_navbar .o_menu_systray button[title]:not([aria-label]):not([aria-labelledby])')) {
        const name = el.getAttribute('title');
        if (name && !el.textContent.trim()) {
            el.setAttribute('aria-label', name);
        }
    }
    // an icon-only button of the control panel with a title: the title is its name
    for (const el of all('.o_control_panel button[title]:not([aria-label]):not([aria-labelledby])')) {
        const name = el.getAttribute('title');
        if (name && !el.textContent.trim()) {
            el.setAttribute('aria-label', name);
        }
    }
    for (const el of all('.o_cp_switch_buttons > button:not([aria-label]):not([aria-labelledby])')) {
        if (!el.textContent.trim()) {
            el.setAttribute('aria-label', _t('Switch view'));
        }
    }
    for (const el of all('.o_control_panel button[name="embedded_actions"]:not([aria-label]):not([aria-labelledby]), .o_control_panel button[name="openEmbeddedActions"]:not([aria-label]):not([aria-labelledby])')) {
        el.setAttribute('aria-label', _t('Embedded actions'));
    }
    for (const el of all('.o_control_panel_navigation > button:not([aria-label]):not([aria-labelledby]):has(> .fa-search)')) {
        el.setAttribute('aria-label', _t('Search'));
    }
    for (const el of all('a.o_phone_form_link:not([aria-label]):not([aria-labelledby])')) {
        el.setAttribute('aria-label', _t('Call'));
    }
    for (const el of all('a.o_field_phone_sms:not([aria-label]):not([aria-labelledby])')) {
        el.setAttribute('aria-label', _t('Send SMS'));
    }
    // a command without a name
    for (const el of all('.o_searchview_facet_label[role="button"]:not([aria-label]):not([aria-labelledby])')) {
        if (!el.textContent.trim()) {
            el.setAttribute('aria-label', _t('Filter'));
        }
    }
    // W14 (BL-084): an invalid field says so to assistive technology (the red border alone is colour); the description is a
    // constant. `data-glass-invalid` marks what this repair set, so it can be taken back when the field becomes valid.
    for (const el of all('.o_field_widget.o_field_invalid')) {
        const input = el.matches('input, textarea, select') ? el : el.querySelector('input, textarea, select');
        if (input) {
            input.setAttribute('aria-invalid', 'true');
            input.setAttribute('aria-description', el.classList.contains('o_required_modifier') ? _t('This field is required') : _t('This value is not valid'));
            input.dataset.glassInvalid = '1';
        }
    }
    for (const el of all('[data-glass-invalid]')) {
        if (!el.closest('.o_field_invalid')) {
            el.removeAttribute('aria-invalid');
            el.removeAttribute('aria-description');
            delete el.dataset.glassInvalid;
        }
    }
    // images without alt text are decorative here (the name is the text next to them)
    for (const el of all('.o_web_client img:not([alt])')) {
        el.setAttribute('alt', '');
    }
}

/** The Discuss app renders its root outside <main>: it becomes the main landmark when the page has none (BL-060, BL-065). */
export function repairLandmarks() {
    const discuss = document.querySelector('.o-mail-Discuss:not([role])');
    if (discuss && !document.querySelector('main, [role="main"]')) {
        discuss.setAttribute('role', 'main');
    }
}

// The class of a field widget is the one class change that matters (W14, BL-084: o_field_invalid). Core sets it by rendering and
// the properties field by hand, always on the widget root, so only those roots are watched, never the class of the whole page.
// A MutationObserver holds its targets weakly: roots that leave the page need no cleanup. Services have no teardown in Odoo, so
// both observers live as long as the page, like the one this replaces.
const FIELD_CLASS = { attributes: true, attributeFilter: ['class'] };

registry.category('services').add('glass_a11y', {
    start() {
        // only what changed is repaired: the added nodes and the elements whose ARIA attributes changed, once per frame
        const queue = new Set();
        let frame = 0;
        const fieldObserver = new MutationObserver((records) => {
            for (const record of records) {
                queue.add(record.target);
            }
            schedule();
        });
        const watchFields = (node) => {
            const fields = node.querySelectorAll ? [...node.querySelectorAll('.o_field_widget')] : [];
            if (node.matches?.('.o_field_widget')) {
                fields.unshift(node);
            }
            for (const field of fields) {
                fieldObserver.observe(field, FIELD_CLASS);
            }
        };
        const schedule = () => {
            if (!frame) {
                frame = browser.requestAnimationFrame(() => {
                    frame = 0;
                    const nodes = [...queue];
                    queue.clear();
                    for (const node of nodes) {
                        if (node.isConnected) {
                            repairAria(node);
                            watchFields(node);
                        }
                    }
                    repairLandmarks();
                });
            }
        };
        const observer = new MutationObserver((records) => {
            for (const record of records) {
                if (record.type === 'attributes') {
                    queue.add(record.target);
                } else {
                    for (const node of record.addedNodes) {
                        if (node.nodeType === Node.ELEMENT_NODE) {
                            queue.add(node);
                        }
                    }
                }
            }
            if (queue.size) {
                schedule(); // a removal or a text change adds nothing to repair: no frame
            }
        });
        observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['aria-selected', 'aria-label', 'aria-expanded', 'aria-autocomplete', 'role'],
        });
        queue.add(document.body);
        schedule();
    },
});
