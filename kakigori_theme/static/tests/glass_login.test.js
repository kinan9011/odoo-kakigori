import { after, describe, expect, getFixture, test } from '@odoo/hoot';
import { queryOne } from '@odoo/hoot-dom';

import { setupInteractionWhiteList, startInteractions } from '@web/../tests/public/helpers';

import '@kakigori_theme/login/login_a11y';

describe.current.tags('desktop');

const FORM = `
    <form class="oe_login_form">
        <input name="login" value="admin"/>
        <input name="password" value="secret"/>
        <div class="oe_login_buttons">
            <button type="submit" class="btn btn-primary" data-glass-busy="1">Log in</button>
            <div class="d-none" data-glass-label="busy">Signing in…</div>
        </div>
    </form>`;

/** Core's login interaction and ours, in the order the real page registers them (core first). */
async function startLogin() {
    const previous = setupInteractionWhiteList.getWhiteList();
    setupInteractionWhiteList(['public.login', 'kakigori_theme.login_a11y']);
    after(() => setupInteractionWhiteList(previous || []));
    const { core } = await startInteractions(FORM);
    expect(core.interactions).toHaveLength(2);
    return queryOne('button[type="submit"]');
}

function expectIdle(button) {
    expect(button.textContent.trim()).toBe('Log in');
    expect(button.querySelector('.fa-spin')).toBe(null);
    expect(button).not.toHaveClass('o_btn_loading');
    expect(button.disabled).toBe(false);
    expect('.oe_login_form').not.toHaveAttribute('aria-busy');
    expect('input[name="login"]').not.toHaveProperty('readOnly', true);
    expect('input[name="password"]').not.toHaveProperty('readOnly', true);
}

test.tags('kakigori_theme');
test('a normal submit shows the busy state and keeps the spinner of core (kakigori#315)', async () => {
    const button = await startLogin();
    queryOne('.oe_login_form').dispatchEvent(new Event('submit', { cancelable: true }));
    expect('.oe_login_form').toHaveAttribute('aria-busy', 'true');
    expect('input[name="login"]').toHaveProperty('readOnly', true);
    expect('input[name="password"]').toHaveProperty('readOnly', true);
    expect(button.textContent.trim()).toBe('Signing in…');
    expect(button.querySelector('.o_glass_busy_label').textContent).toBe('Signing in…');
    expect(button.querySelector('.fa-spin')).not.toBe(null); // core's loading spinner is not wiped
    expect(button).toHaveClass('o_btn_loading');
});

test.tags('kakigori_theme');
test('a submit cancelled by a later handler gives the fields and the label back (kakigori#315)', async () => {
    const button = await startLogin();
    // a captcha / passkey customisation: it listens after both interactions and cancels the submit
    queryOne('.oe_login_form').addEventListener('submit', (ev) => ev.preventDefault());
    const ev = new Event('submit', { cancelable: true });
    queryOne('.oe_login_form').dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expectIdle(button);
});

test.tags('kakigori_theme');
test('a submit that is already cancelled is left alone (kakigori#315)', async () => {
    const button = await startLogin();
    getFixture().addEventListener('submit', (ev) => ev.preventDefault(), { capture: true, once: true });
    queryOne('.oe_login_form').dispatchEvent(new Event('submit', { cancelable: true }));
    expect(button.textContent.trim()).toBe('Log in');
    expectIdle(button);
});

test.tags('kakigori_theme');
test('after a cancelled submit the next normal submit shows the busy state again (kakigori#315)', async () => {
    const button = await startLogin();
    const cancel = (ev) => ev.preventDefault();
    queryOne('.oe_login_form').addEventListener('submit', cancel);
    queryOne('.oe_login_form').dispatchEvent(new Event('submit', { cancelable: true }));
    queryOne('.oe_login_form').removeEventListener('submit', cancel);
    queryOne('.oe_login_form').dispatchEvent(new Event('submit', { cancelable: true }));
    expect(button.textContent.trim()).toBe('Signing in…');
    expect('.oe_login_form').toHaveAttribute('aria-busy', 'true');
});
