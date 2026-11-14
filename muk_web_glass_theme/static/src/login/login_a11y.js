import { Interaction } from '@web/public/interaction';
import { registry } from '@web/core/registry';

/**
 * Login accessibility (W13, BL-049 / BL-051).
 *
 * - The password visibility toggle (core `ShowPassword`) gets `aria-pressed` and a label that follows its state. The labels
 *   are rendered by the template (`data-glass-show` / `data-glass-hide`, translated server side); nothing is built from
 *   markup and nothing is fetched.
 * - On a coarse pointer (phones, tablets) no field keeps the autofocus: it would open the on-screen keyboard over the card
 *   before the person has read the form.
 */
export class GlassLoginA11y extends Interaction {
    static selector = '.oe_login_form';
    dynamicContent = {
        '.o_show_password': {
            't-on-click': () => (this.revealed = !this.revealed),
            't-att-aria-pressed': () => (this.revealed ? 'true' : 'false'),
            't-att-aria-label': (el) => (this.revealed ? el.dataset.glassHide : el.dataset.glassShow) || null,
        },
    };

    setup() {
        this.revealed = false;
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

registry.category('public.interactions').add('muk_web_glass_theme.login_a11y', GlassLoginA11y);
