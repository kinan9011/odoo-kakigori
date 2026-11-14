import { Component } from '@odoo/owl';

import { _t } from '@web/core/l10n/translation';

export const CHART_WIDTH = 400;
export const CHART_HEIGHT = 200;
const LABEL_ROOM = 18; // room under the bars for the week label
const VALUE_ROOM = 16; // room above the tallest bar for its value

/** Compact value above a bar: 6200 -> "6.2k". */
export function compactValue(value) {
    const number = Number(value) || 0;
    if (Math.abs(number) >= 1000) {
        return `${Math.round(number / 100) / 10}k`;
    }
    return String(Math.round(number));
}

/**
 * Geometry of the bars (pure): one slot per bar, height relative to the tallest, the last bar is the
 * current week. Negative or non-numeric values count as 0.
 */
export function chartLayout(bars, width = CHART_WIDTH, height = CHART_HEIGHT) {
    const list = Array.isArray(bars) ? bars : [];
    const values = list.map((bar) => Math.max(Number(bar?.value) || 0, 0));
    const max = Math.max(...values, 0);
    const slot = list.length ? width / list.length : width;
    const barWidth = Math.min(slot * 0.62, 44);
    const room = height - LABEL_ROOM - VALUE_ROOM;
    return list.map((bar, index) => {
        const h = max ? Math.max(Math.round((values[index] / max) * room), values[index] ? 2 : 0) : 0;
        return {
            key: index,
            x: Math.round(slot * index + (slot - barWidth) / 2),
            y: height - LABEL_ROOM - h,
            width: Math.round(barWidth),
            height: h,
            cx: Math.round(slot * index + slot / 2),
            last: index === list.length - 1,
            value: compactValue(values[index]),
            label: `W${Number(bar?.week) || ''}`,
        };
    });
}

/**
 * Tiny SVG bar chart (no chart library). Everything shown is plain text through `t-esc`; the colors are the
 * `--dash` token (last bar) and the same token at 24 % with a `--dash` outline (the others, 3:1 against the card).
 */
export class GlassBarChart extends Component {
    static template = 'muk_web_glass_theme.BarChart';
    static props = {
        bars: Array,
        label: { type: String, optional: true },
        formatValue: { type: Function, optional: true },
    };

    get width() {
        return CHART_WIDTH;
    }

    get height() {
        return CHART_HEIGHT;
    }

    get layout() {
        return chartLayout(this.props.bars);
    }

    get labelY() {
        return CHART_HEIGHT - 4;
    }

    valueY(bar) {
        return Math.max(bar.y - 5, 10);
    }

    get summary() {
        return _t('%s by week, last %s weeks', this.props.label || _t('Revenue'), this.props.bars.length);
    }

    /** Full value of a bar for the data table ("W12" -> formatted amount, not the compact "6.2k"). */
    rowValue(bar) {
        const raw = this.props.bars[bar.key]?.value ?? 0;
        return this.props.formatValue ? this.props.formatValue(raw) : bar.value;
    }

    /** Row header of the data table: the week number, with the week start date when the server sent one. */
    rowLabel(bar) {
        const start = this.props.bars[bar.key]?.start;
        return /^\d{4}-\d{2}-\d{2}$/.test(start) ? `${bar.label} (${start})` : bar.label;
    }

    barTitle(bar) {
        return `${bar.label}: ${this.rowValue(bar)}`;
    }
}
