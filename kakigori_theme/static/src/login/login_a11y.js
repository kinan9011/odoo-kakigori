import { Interaction } from '@web/public/interaction';
import { registry } from '@web/core/registry';

/**
 * Login accessibility (W13, BL-049 / BL-051).
 *
 * - The password visibility toggle (core `ShowPassword`) gets `aria-pressed` and a label that follows its state. The labels
 *   are rendered by the template as hidden text nodes (`data-glass-label`, translated with the view); nothing is built from
 *   markup and nothing is fetched.
 * - On a coarse pointer (phones, tablets) no field keeps the autofocus: it would open the on-screen keyboard over the card
 *   before the person has read the form.
 */
export class GlassLoginA11y extends Interaction {
    static selector = '.oe_login_form';
    dynamicContent = {
        _root: { 't-on-submit': (ev) => this.onSubmit(ev) },
        '.o_show_password': {
            't-on-click': () => (this.revealed = !this.revealed),
            't-att-aria-pressed': () => (this.revealed ? 'true' : 'false'),
            't-att-aria-label': (el) => this.label(el, this.revealed ? 'hide' : 'show'),
        },
    };

    setup() {
        this.revealed = false;
    }

    /** The translated text of one state, from the hidden node the template renders (null if the template has none). */
    label(el, name) {
        return (el.closest('form') ?? this.el).querySelector(`[data-glass-label="${name}"]`)?.textContent.trim() || null;
    }

    /**
     * BL-097: once submitted, the button says "Signing in…" and the fields stop taking input (the page is about to be
     * replaced). The label comes from the template (`data-glass-label="busy"`); a back / forward cache restore puts everything back.
     * Like core's login interaction, a submit that is already cancelled is left alone, and a handler that cancels it later
     * (captcha, passkey) gets the idle state back through `preventDefault`.
     */
    onSubmit(ev) {
        const button = this.el.querySelector('button[type="submit"][data-glass-busy]');
        if (!button || this.busy || ev.defaultPrevented) {
            return;
        }
        this.busy = true;
        // the label sits in its own span: core's spinner (`addLoadingEffect`) stays in the button
        this.idleNodes = [...button.childNodes].filter((node) => !node.classList?.contains('fa-spin'));
        const label = document.createElement('span');
        label.className = 'o_glass_busy_label';
        label.textContent = this.label(button, 'busy') || button.textContent;
        this.idleNodes.forEach((node) => node.remove());
        button.append(label);
        this.el.setAttribute('aria-busy', 'true');
        for (const field of this.el.querySelectorAll('input[name="login"], input[name="password"]')) {
            field.readOnly = true;
        }
        // `addListener`: removed with the interaction (a raw listener on `window` would outlive it)
        this.addListener(this.el, 'glass-idle', () => this.onIdle(button, label), { once: true });
        this.addListener(window, 'pageshow', (pageshow) => pageshow.persisted && this.el.dispatchEvent(new Event('glass-idle')), { once: true });
        const preventDefault = ev.preventDefault.bind(ev);
        ev.preventDefault = () => {
            this.el.dispatchEvent(new Event('glass-idle'));
            preventDefault();
        };
    }

    onIdle(button, label) {
        this.busy = false;
        label.remove();
        button.append(...this.idleNodes);
        this.el.removeAttribute('aria-busy');
        for (const field of this.el.querySelectorAll('input[readonly]')) {
            field.readOnly = false;
        }
    }

    start() {
        if (!window.matchMedia('(pointer: coarse)').matches) {
            return;
        }
        for (const field of this.el.querySelectorAll('[autofocus]')) {
            field.removeAttribute('autofocus');
        }
        if (this.el.contains(document.activeElement)) {
            document.activeElement.blur();
        }
    }
}

registry.category('public.interactions').add('kakigori_theme.login_a11y', GlassLoginA11y);
