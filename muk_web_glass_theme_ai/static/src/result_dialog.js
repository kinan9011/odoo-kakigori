import { Component } from '@odoo/owl';

import { Dialog } from '@web/core/dialog/dialog';

/**
 * Shows text written by the assistant. The text is plain text rendered with `t-esc` (never as markup),
 * it is labelled as AI-generated and the user is told to check it.
 */
export class GlassAiResult extends Component {
    static template = 'muk_web_glass_theme_ai.Result';
    static components = { Dialog };
    static props = { title: String, text: String, close: Function };
}
