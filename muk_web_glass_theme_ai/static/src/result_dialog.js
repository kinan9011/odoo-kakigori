import { Component, onMounted, onWillUnmount, useState } from '@odoo/owl';

import { browser } from '@web/core/browser/browser';
import { _t } from '@web/core/l10n/translation';
import { Dialog } from '@web/core/dialog/dialog';
import { useService } from '@web/core/utils/hooks';

import { aiErrorMessage } from './ai';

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
        this.state = useState({ loading: true, text: '', error: '' });
        this.sequence = 0;
        onMounted(() => this.generate());
        onWillUnmount(() => {
            this.sequence += 1; // a late answer must not touch a closed dialog
        });
    }

    async generate() {
        const mine = ++this.sequence;
        Object.assign(this.state, { loading: true, text: '', error: '' });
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
                this.state.error = aiErrorMessage(error);
            }
        } finally {
            if (mine === this.sequence) {
                this.state.loading = false;
            }
        }
    }

    stop() {
        this.sequence += 1;
        Object.assign(this.state, { loading: false, text: '', error: _t('Stopped. The request may still finish on the server.') });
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
