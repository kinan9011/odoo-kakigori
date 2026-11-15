import { Component, onMounted, onWillUnmount, useState } from '@odoo/owl';

import { browser } from '@web/core/browser/browser';
import { _t } from '@web/core/l10n/translation';
import { Dialog } from '@web/core/dialog/dialog';
import { registry } from '@web/core/registry';
import { useService } from '@web/core/utils/hooks';

import { aiErrorState } from './ai';

/**
 * Shows text written by the assistant. The text is plain text rendered with `t-esc` (never as markup), it is labelled
 * as AI-generated and the user is told to check it. The dialog asks for the text itself (`run`, an async function that
 * returns the plain text), so it can show the waiting state, stop waiting, and ask again (Regenerate).
 *
 * Actions (BL-043): Copy, Add as internal note (hands the text to `onInsertNote`, which only fills the composer: nothing
 * is ever posted from here), Regenerate, Close. "Stop" only stops waiting: the request may still finish on the server
 * (and is counted by its rate limit); a late answer is ignored.
 */
export class GlassAiResult extends Component {
    static template = 'muk_web_glass_theme_ai.Result';
    static components = { Dialog };
    static props = {
        title: String,
        scope: { type: String, optional: true },
        run: Function,
        onInsertNote: { type: Function, optional: true },
        close: Function,
    };

    setup() {
        this.notification = useService('notification');
        this.state = useState({ loading: true, text: '', error: '', kind: '', title: '', icon: '', wait: 0, canRetry: true });
        this.sequence = 0;
        onMounted(() => this.generate());
        onWillUnmount(() => {
            this.sequence += 1; // a late answer must not touch a closed dialog
            this.stopCountdown();
        });
    }

    async generate() {
        const mine = ++this.sequence;
        this.stopCountdown();
        Object.assign(this.state, { loading: true, text: '', error: '', kind: '', title: '', icon: '', wait: 0, canRetry: true });
        try {
            const text = await this.props.run();
            if (mine !== this.sequence) {
                return;
            }
            if (typeof text !== 'string' || !text) {
                throw new Error('unexpected answer');
            }
            this.state.text = text;
        } catch (error) {
            if (mine === this.sequence) {
                const failure = aiErrorState(error);
                Object.assign(this.state, {
                    error: failure.text,
                    kind: failure.kind,
                    title: failure.title,
                    icon: failure.icon,
                    canRetry: failure.canRetry,
                });
                this.startCountdown(failure.retryAfter);
            }
        } finally {
            if (mine === this.sequence) {
                this.state.loading = false;
            }
        }
    }

    /** Rate limit: Retry stays disabled for the seconds the server named, then enables itself. */
    startCountdown(seconds) {
        this.state.wait = seconds;
        if (seconds > 0) {
            this.timer = browser.setInterval(() => {
                this.state.wait = Math.max(this.state.wait - 1, 0);
                if (!this.state.wait) {
                    this.stopCountdown();
                }
            }, 1000);
        }
    }

    stopCountdown() {
        browser.clearInterval(this.timer);
        this.timer = null;
    }

    get retryLabel() {
        return this.state.wait > 0 ? _t('Retry in %s s', this.state.wait) : _t('Retry');
    }

    stop() {
        this.sequence += 1;
        Object.assign(this.state, {
            loading: false,
            text: '',
            error: _t('Stopped. The request may still finish on the server.'),
            kind: 'failed',
            title: '',
            icon: 'fa-stop-circle-o',
            canRetry: true,
        });
    }

    async copy() {
        try {
            await browser.navigator.clipboard.writeText(this.state.text);
            this.notification.add(_t('Copied to the clipboard.'), { type: 'success' });
        } catch {
            this.notification.add(_t('The text could not be copied.'), { type: 'warning' });
        }
    }

    addNote() {
        if (this.state.text && this.props.onInsertNote) {
            this.props.onInsertNote(this.state.text);
            this.props.close();
        }
    }
}

// W15 (BL-105): lazy bundle `muk_web_glass_theme.assets_lazy`, fetched when the first summary is opened
registry.category('lazy_components').add('muk_web_glass_theme_ai.Result', GlassAiResult);
