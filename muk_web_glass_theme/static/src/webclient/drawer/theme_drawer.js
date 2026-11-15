import { Component, onWillDestroy, useState } from '@odoo/owl';

import { browser } from '@web/core/browser/browser';
import { _t } from '@web/core/l10n/translation';
import { useHotkey } from '@web/core/hotkeys/hotkey_hook';
import { RPCError } from '@web/core/network/rpc';
import { registry } from '@web/core/registry';
import { user } from '@web/core/user';
import { useService } from '@web/core/utils/hooks';
import { useActiveElement } from '@web/core/ui/ui_service';
import { standardWidgetProps } from '@web/views/widgets/standard_widget_props';

import { accentContrastOk } from '@muk_web_glass_theme/core/glass_accent';
import { bumpFeatures } from '../features/features';
import { rovingFocus } from '../shell/utils';
import {
    CONTROL_KEYS,
    DEBRAND_ROWS,
    FONT_FAMILIES,
    HAS_FLAGS,
    LOGIN_PREVIEW_URL,
    NON_PRESET_KEYS,
    SECTION_TAB,
    SHELL_KEYS,
    TEMPLATES,
    TEXT_LIMITS,
    UPLOAD_KEYS,
    applyPreview,
    expandHex,
    fontSizes,
    isHex,
    isHex6,
    isHttpsUrl,
    isPlainText,
    loginSections,
    pickOptions,
    presetValues,
    pwaSections,
    rectStyle,
    resolveSection,
    sectionsOf,
    styleSections,
    styleToggles,
    swatchStyle,
    toServerVals,
    uploadError,
    wireframe,
} from './options';

/** Base64 text of a file the administrator picked (the data URL prefix is dropped). */
function readBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',', 2)[1] || '');
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
}

/** The options a layout preset / reset must not touch: font family, branding, login and app are not part of a preset. */
function keepNonPreset(draft) {
    return Object.fromEntries(NON_PRESET_KEYS.map((key) => [key, draft[key]]));
}

/** One value per upload key (`undefined` = unchanged for `uploads`). */
function perUpload(value) {
    return Object.fromEntries(Object.keys(UPLOAD_KEYS).map((key) => [key, value]));
}

/** CSS wireframe (no images) of one option tile. */
export class GlassWireframe extends Component {
    static template = 'muk_web_glass_theme.Wireframe';
    static props = { section: String, value: String };

    get rects() {
        return wireframe(this.props.section, this.props.value).map((rect) => ({
            style: rectStyle(rect),
        }));
    }
}

/**
 * Theme settings drawer: live preview of the company-wide glass options.
 *
 * Every change is applied to `<html>` immediately (`applyPreview`); Cancel puts the snapshot taken
 * at opening back, Save sends one whitelisted payload to `res.company.glass_save_options`. The
 * server is the only persistence: nothing is stored in the browser.
 */
export class ThemeDrawer extends Component {
    static template = 'muk_web_glass_theme.ThemeDrawer';
    static components = { GlassWireframe };
    static props = { close: Function, section: { type: String, optional: true } };

    setup() {
        this.orm = useService('orm');
        this.notification = useService('notification');
        useActiveElement('root');
        useHotkey('escape', () => this.cancel(), { global: true });
        this.ui = useService('ui');
        // W13 (BL-063): focus returns to the opener on every way out, also when it never took focus (a synthetic or
        // touch click), in which case the theme button / user menu is the fallback
        this.opener = document.activeElement;
        if (!this.opener || this.opener === document.body) {
            this.opener = document.querySelector('.o_glass_theme_btn, .o_user_menu button');
        }

        this.rootEl = document.documentElement;
        this.company = user.activeCompany;
        this.snapshot = pickOptions(this.company?.glass);
        const styleParts = styleSections();
        this.shellSections = styleParts.filter((part) => SHELL_KEYS.includes(part.key));
        this.controlSections = styleParts.filter((part) => CONTROL_KEYS.includes(part.key));
        this.toggles = styleToggles();
        this.sizes = fontSizes();
        this.fonts = FONT_FAMILIES.map(([id, name]) => ({ id, name }));
        this.pwa = pwaSections();
        this.debrandRows = DEBRAND_ROWS;
        this.login = loginSections();
        this.templates = TEMPLATES.map(([id, name, hue, chroma]) => ({
            id,
            name,
            ...swatchStyle(hue, chroma),
        }));
        // W14 (BL-072): three primary tabs in one row; Look and Identity hold a second row of sections
        this.tabs = [
            { id: 'look', label: _t('Look') },
            { id: 'features', label: _t('Features') },
            { id: 'identity', label: _t('Identity') },
        ];
        this.lookSections = sectionsOf('look');
        this.identitySections = sectionsOf('identity');
        // Tabs of other addons (W9: AI). Registry `glass_drawer_tabs`, key = tab id, value =
        // `{ label, span, component, keys, valid?, sequence? }`. `keys` are the company options (without the
        // `glass_` prefix) the tab edits; the addon's own `glass_save_options` override validates them. A key whose
        // value stays `null` (write-only secrets) is not sent.
        this.extensions = registry.category('glass_drawer_tabs').getEntries().map(([id, def]) => ({ ...def, id }));
        for (const ext of this.extensions) {
            this.tabs.push({ id: `ext_${ext.id}`, label: ext.label });
        }
        const section = resolveSection(this.props.section);
        this.extInitial = Object.fromEntries(
            this.extensions.flatMap((ext) => ext.keys || []).map((key) => [key, this.company?.glass?.[key] ?? null])
        );
        this.state = useState({
            tab: SECTION_TAB[section],
            // the section shown inside Look / Identity (a section of another tab is remembered for when it is opened)
            section: { look: 'shell', identity: 'branding', [SECTION_TAB[section]]: section },
            draft: { ...this.snapshot },
            hex: {
                light: this.snapshot.accent_custom_light,
                dark: this.snapshot.accent_custom_dark,
                dash: this.snapshot.accent_custom_dash,
            },
            ext: { ...this.extInitial },
            error: '',
            saving: false,
            // uploads (W6, W7): undefined = unchanged, false = remove, text = new picture (base64)
            uploads: perUpload(undefined),
            fileNames: perUpload(''),
            uploadErrors: perUpload(''),
        });
        // The overlay can disappear without Cancel (closed by the service, shell replaced): never leave an
        // unsaved preview on <html>. A successful save stores the server answer first, so nothing is reverted then.
        this.committed = false;
        onWillDestroy(() => {
            if (!this.committed) {
                applyPreview(this.rootEl, this.snapshot);
            }
            const opener = this.opener;
            browser.setTimeout(() => {
                const active = document.activeElement;
                if (!active || active === document.body) {
                    // the opener can be gone (a user menu item unmounts with its dropdown): the theme button / user menu then
                    const target = opener?.isConnected ? opener : document.querySelector('.o_glass_theme_btn, .o_user_menu button');
                    target?.focus();
                }
            });
        });
    }

    /**
     * Below 768px the drawer is a full sheet over the page: modal. From 768px it is a floating panel next to a live page,
     * so `aria-modal` (which tells assistive technology the page is unavailable) would be false.
     */
    get isModal() {
        return this.ui.isSmall;
    }

    // ------------------------------------------------------------------
    // Texts
    // ------------------------------------------------------------------

    get companyName() {
        return this.company?.name || '';
    }

    /** The panel shown: the section of Look / Identity, `features`, or the tab of another addon. */
    get view() {
        const tab = this.state.tab;
        if (tab === 'look' || tab === 'identity') {
            return this.state.section[tab];
        }
        return tab;
    }

    get subSections() {
        return this.state.tab === 'look' ? this.lookSections : this.state.tab === 'identity' ? this.identitySections : [];
    }

    /** Pending changes: draft options that differ from what was loaded, pictures to upload or remove, tabs of other addons. */
    get dirtyCount() {
        const draft = this.state.draft;
        let count = Object.keys(this.snapshot).filter((key) => draft[key] !== this.snapshot[key]).length;
        count += Object.values(this.state.uploads).filter((value) => value !== undefined).length;
        count += Object.keys(this.extInitial).filter((key) => this.state.ext[key] !== this.extInitial[key]).length;
        return count;
    }

    get dirtyText() {
        const count = this.dirtyCount;
        return count ? _t('%s unsaved changes', count) : _t('No changes');
    }

    /** "Reset look to Clear defaults": says what is reset (layout and control styles of the chosen look, not font, branding, login or app). */
    get resetLabel() {
        const look = styleSections()[0].options.find(([id]) => id === this.state.draft.variant);
        return _t('Reset to %s defaults', look ? look[1] : '');
    }

    get resetHelp() {
        return _t('Puts the shell and control styles back to those of the chosen look. Font, branding, login and app settings stay as they are.');
    }

    get subtitle() {
        return _t('Changes show live. Save applies them for all users of %s.', this.companyName);
    }

    get customOn() {
        return Boolean(this.state.draft.accent_custom_light || this.state.draft.accent_custom_dark);
    }

    get customRows() {
        return [
            { mode: 'light', label: _t('Light mode'), fallback: '#2f5bd3' },
            { mode: 'dark', label: _t('Dark mode'), fallback: '#8fb0ff' },
        ];
    }

    /** Dashboard color (BL-044): its own option, independent of the template and of the two custom accents. */
    get dashRow() {
        return { mode: 'dash', label: _t('Dashboard color'), fallback: '#2f5bd3' };
    }

    /** "n / 12" counter under the short name. */
    get shortLen() {
        return `${[...(this.state.draft.pwa_short_name || '')].length} / ${TEXT_LIMITS.pwa_short_name}`;
    }

    uploadLabel(key) {
        return this.hasPicture(key) ? _t('Replace') : _t('Upload');
    }

    // ------------------------------------------------------------------
    // State helpers
    // ------------------------------------------------------------------

    isSelected(key, value) {
        return this.state.draft[key] === value;
    }

    isTemplateSelected(id) {
        return !this.customOn && this.state.draft.accent_template === id;
    }

    hexInvalid(mode) {
        const text = this.state.hex[mode];
        return text !== '' && !isHex(text);
    }

    /** A valid color that is too pale (light) or too dark (dark) to read as accent text: the server would clamp it. */
    hexLowContrast(mode) {
        const text = this.state.hex[mode];
        return isHex(text) && !accentContrastOk(text, mode);
    }

    hexError(mode) {
        if (this.hexInvalid(mode)) {
            return _t('Use a hex color such as #2f5bd3.');
        }
        if (mode !== 'dash' && this.hexLowContrast(mode)) {
            return mode === 'light'
                ? _t('This color is too light to read on the light theme. Pick a darker one.')
                : _t('This color is too dark to read on the dark theme. Pick a lighter one.');
        }
        return '';
    }

    pickerValue(row) {
        const current = this.state.draft[`accent_custom_${row.mode}`];
        return expandHex(isHex(current) ? current : row.fallback);
    }

    textInvalid(key) {
        return !isPlainText(this.state.draft[key], TEXT_LIMITS[key]);
    }

    get urlInvalid() {
        const url = this.state.draft.help_url.trim();
        return url !== '' && !isHttpsUrl(url);
    }

    get brandInitial() {
        const name = (this.state.draft.brand_name || '').trim() || this.companyName || '';
        return name ? [...name][0].toUpperCase() : '?';
    }

    get debrandOff() {
        return !this.state.draft.debrand;
    }

    /** Whether a picture is stored (or about to be): `favicon` / `login_bg_image`. */
    hasPicture(key) {
        const pending = this.state.uploads[key];
        if (pending !== undefined) {
            return pending !== false;
        }
        return !!this.company?.glass?.[HAS_FLAGS[key]];
    }

    get activeExtension() {
        return this.extensions.find((ext) => `ext_${ext.id}` === this.state.tab);
    }

    get extensionsValid() {
        return this.extensions.every((ext) => !ext.valid || ext.valid(this.state.ext));
    }

    /** Payload part of the tabs of other addons: only the keys each tab declared and only values that were set. */
    extensionVals() {
        const vals = {};
        for (const key of this.extensions.flatMap((ext) => ext.keys || [])) {
            const value = this.state.ext[key];
            if (value !== null && value !== undefined) {
                vals[`glass_${key}`] = value;
            }
        }
        return vals;
    }

    get canSave() {
        return (
            !!this.company &&
            !this.state.saving &&
            this.extensionsValid &&
            !this.hexError('light') &&
            !this.hexError('dark') &&
            !this.hexError('dash') &&
            !this.urlInvalid &&
            !this.pwa.colors.some(([key]) => !isHex6(this.state.draft[key])) &&
            !Object.keys(TEXT_LIMITS).some((key) => this.textInvalid(key))
        );
    }

    preview() {
        applyPreview(this.rootEl, this.state.draft);
    }

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    setTab(id) {
        this.state.tab = id;
    }

    setSection(id) {
        if (this.state.tab === 'look' || this.state.tab === 'identity') {
            this.state.section[this.state.tab] = id;
        }
    }

    onTabKeydown(ev) {
        rovingFocus(ev, ev.currentTarget, 'button[role="tab"]', { horizontal: true });
    }

    setOption(key, value) {
        const draft = this.state.draft;
        if (key === 'variant') {
            // a layout applies its whole preset and goes back to the template accent
            Object.assign(draft, presetValues(value), {
                font_size: draft.font_size,
                popup_anim: draft.popup_anim,
                rec_preview: draft.rec_preview,
                print_preview: draft.print_preview,
                line_search: draft.line_search,
                bookmarks: draft.bookmarks,
                lang_switch: draft.lang_switch,
                ...keepNonPreset(draft),
            });
            this.clearCustom();
        } else {
            draft[key] = value;
        }
        this.state.error = '';
        this.preview();
    }

    setTemplate(id) {
        this.state.draft.accent_template = id;
        this.clearCustom();
        this.state.error = '';
        this.preview();
    }

    clearCustom() {
        Object.assign(this.state.draft, { accent_custom_light: '', accent_custom_dark: '' });
        Object.assign(this.state.hex, { light: '', dark: '' });
    }

    clearDash() {
        this.state.draft.accent_custom_dash = '';
        this.state.hex.dash = '';
        this.state.error = '';
        this.preview();
    }

    onToggle(key, ev) {
        this.state.draft[key] = ev.target.checked;
        this.state.error = '';
        this.preview(); // "Enterprise upgrade prompts" shows live
    }

    /** Plain text option (brand name, headline, text): the server caps and re-validates it. */
    onText(key, ev) {
        this.state.draft[key] = ev.target.value;
        this.state.error = '';
    }

    /** `<input type="color">` always yields `#rrggbb`; anything else is dropped. */
    onColor(key, ev) {
        if (isHex6(ev.target.value)) {
            this.state.draft[key] = ev.target.value;
        }
        this.state.error = '';
    }

    onUrl(ev) {
        this.state.draft.help_url = ev.target.value.trim();
        this.state.error = '';
    }

    async onFile(key, ev) {
        const input = ev.target;
        const file = input.files?.[0];
        input.value = '';
        if (!file) {
            return;
        }
        const problem = uploadError(file, key);
        this.state.uploadErrors[key] = problem;
        if (problem) {
            return;
        }
        try {
            this.state.uploads[key] = await readBase64(file);
            this.state.fileNames[key] = file.name;
        } catch {
            this.state.uploadErrors[key] = _t('The file could not be read.');
        }
        this.state.error = '';
    }

    removePicture(key) {
        this.state.uploads[key] = false;
        this.state.fileNames[key] = '';
        this.state.uploadErrors[key] = '';
    }

    /** Opens the saved login page of this company in a new tab; the URL is a constant (nothing is passed along). */
    previewLogin() {
        browser.open(LOGIN_PREVIEW_URL, '_blank', 'noopener');
    }

    /**
     * Live validation: only a complete, valid hex reaches the draft and the preview. While the text is
     * invalid nothing of it is kept (the preview drops the custom color instead of showing a stale one)
     * and Save stays disabled (`canSave`).
     */
    onHex(mode, ev) {
        const text = ev.target.value.trim();
        this.state.hex[mode] = text;
        this.state.draft[`accent_custom_${mode}`] = isHex(text) ? text : '';
        this.state.error = '';
        this.preview();
    }

    reset() {
        Object.assign(this.state.draft, presetValues(this.state.draft.variant), keepNonPreset(this.state.draft));
        this.clearCustom();
        this.state.draft.accent_custom_dash = '';
        this.state.hex.dash = '';
        this.state.error = '';
        this.preview();
    }

    cancel() {
        if (this.state.saving) {
            return;
        }
        applyPreview(this.rootEl, this.snapshot);
        this.props.close();
    }

    async save() {
        if (!this.canSave || !this.company) {
            return;
        }
        this.state.saving = true;
        this.state.error = '';
        try {
            const saved = await this.orm.call('res.company', 'glass_save_options', [
                [this.company.id],
                { ...toServerVals(this.state.draft, this.state.uploads), ...this.extensionVals() },
            ]);
            // the server answers with the validated options (same payload as `session_info`)
            this.company.glass = saved;
            bumpFeatures(); // record preview, line search, bookmarks... follow the saved switches at once
            this.committed = true;
            applyPreview(this.rootEl, pickOptions(saved));
            this.state.uploads = perUpload(undefined);
            this.notification.add(
                _t('Theme saved for all users of %s.', this.companyName),
                { type: 'success' }
            );
            this.state.saving = false;
            this.props.close();
        } catch (error) {
            this.state.saving = false;
            if (error instanceof RPCError) {
                // plain text through t-esc; the preview stays so the admin can correct the value
                this.state.error = error.data?.message || error.message || _t('The theme could not be saved.');
            } else {
                throw error;
            }
        }
    }
}

// ----------------------------------------------------------------------
// Service: one drawer at most, administrators only
// ----------------------------------------------------------------------

export const glassThemeDrawerService = {
    dependencies: ['overlay'],
    start(env, { overlay }) {
        let remove = null;

        function close() {
            const current = remove;
            remove = null;
            current?.();
        }

        return {
            get isOpen() {
                return remove !== null;
            },
            /** No-op for anyone but a system administrator (the server refuses the save as well). */
            open(options = {}) {
                if (!user.isSystem || remove) {
                    return false;
                }
                // `section` only selects a panel: it is resolved against the frozen list of section ids
                remove = overlay.add(ThemeDrawer, { close, section: resolveSection(options.section) }, { onRemove: () => (remove = null) });
                return true;
            },
            close,
        };
    },
};
registry.category('services').add('glass_theme_drawer', glassThemeDrawerService);

// ----------------------------------------------------------------------
// Entry points
// ----------------------------------------------------------------------

export class GlassThemeButton extends Component {
    static template = 'muk_web_glass_theme.ThemeButton';
    static props = {};

    setup() {
        this.drawer = useService('glass_theme_drawer');
    }

    get label() {
        return _t('Theme settings');
    }

    onClick() {
        this.drawer.open();
    }
}

// the systray entry is the Appearance menu (patches.js), which lists this button for administrators

registry.category('user_menuitems').add(
    'glass_theme_settings',
    (env) => ({
        type: 'item',
        id: 'glass_theme_settings',
        description: _t('Theme settings'),
        hide: !user.isSystem,
        callback: () => env.services.glass_theme_drawer.open(),
        sequence: 55,
    }),
    { sequence: 55 },
);

/**
 * One row of the "Frost theme" block of the Settings app (admins only; the block itself carries `groups`). The button
 * opens the drawer on the section named by the `section` attribute of the arch; `resolveSection` checks it against the
 * frozen list of section ids, so nothing else can be reached through the arch.
 */
export class GlassThemeSettings extends Component {
    static template = 'muk_web_glass_theme.ThemeSettings';
    static props = { ...standardWidgetProps, section: { type: String, optional: true }, label: { type: String, optional: true } };

    setup() {
        this.drawer = useService('glass_theme_drawer');
    }

    get label() {
        return this.props.label || _t('Open theme settings');
    }

    onOpen() {
        this.drawer.open({ section: this.props.section });
    }
}

registry.category('view_widgets').add('glass_theme_settings', {
    component: GlassThemeSettings,
    extractProps: ({ attrs }) => ({ section: attrs.section, label: attrs.label }),
});
