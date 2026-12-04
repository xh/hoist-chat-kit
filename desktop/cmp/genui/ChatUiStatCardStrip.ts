import {dropRight, first, isArray, isEmpty, isFinite, isPlainObject, last} from 'lodash';
import type {ReactNode} from 'react';
import {span} from '@xh/hoist/cmp/layout';
import {sparkline} from '@xh/hoist/cmp/sparkline';
import {statCard, statCardStrip} from '@xh/hoist/cmp/statcard';
import type {ColorClassSpec} from '@xh/hoist/format';
import type {ChatUiComponentSpec} from '../../../genui';
import {
    CHAT_UI_DECIMALS_SCHEMA,
    fmtChatUiNumber,
    CHAT_UI_NUMBER_FORMAT_SCHEMA
} from './ChatUiFormat';
import {chatUiSkeleton} from './ChatUiFrame';
import type {ChatUiSpecOptions, ChatUiIntent, ChatUiNumberFormat} from './Types';
import '../../../styles/vars.scss';
import './ChatUiStatCardStrip.scss';

/** One figure of a stat card strip, as written by the model. Each shows as a Hoist `StatCard`. */
export interface ChatUiStatCard {
    /** What the value measures, such as `Revenue`. */
    label: string;

    /**
     * The headline value - a number, formatted with `format`, or text shown as is. A large number
     * shows in a compact form, such as `$48.5B`, with the full value in a tooltip.
     */
    value: number | string;

    /** How a numeric value displays. Default `number`. */
    format?: ChatUiNumberFormat;

    /** Decimal places for a numeric value. Default suits the value and the format. */
    decimals?: number;

    /**
     * Change in the value, shown after it with an arrow, in Hoist's positive color when up and
     * its negative color when down - or the reverse with `invert`.
     */
    delta?: number;

    /**
     * How the delta displays. Defaults to `format`, in which case the delta also takes the
     * value's `decimals`.
     */
    deltaFormat?: ChatUiNumberFormat;

    /** What the delta compares against, such as `vs last month`. Shows under the value. */
    deltaLabel?: string;

    /** True for a figure where up is bad, such as a risk measure: a rise shows in red. */
    invert?: boolean;

    /** Color for the card's outline - for example `danger` for a breached limit. Default `none`. */
    intent?: ChatUiIntent;

    /**
     * Past values of this same figure, oldest first, from tool data. They show under the value as
     * a small line, a Hoist `Sparkline`, after the `deltaLabel`. A trend needs at least two
     * numbers. The prompt tells the model to leave it out when no tool gives that history.
     */
    trend?: number[];
}

/** Props of a stat card strip component, as written by the model. */
export interface ChatUiStatCardStripSpecProps {
    /** The figures, in display order. */
    cards: ChatUiStatCard[];
}

/** Options for {@link chatUiStatCardStripSpec}. */
export interface ChatUiStatCardStripSpecOptions extends ChatUiSpecOptions {
    /** Most figures the model may send. Default 4 - more figures read better as a table. */
    maxItems?: number;

    /** Most values in the trend of a figure. Default 60. */
    maxTrendPoints?: number;
}

/**
 * A stat card strip component for a {@link ChatUiCatalog}: a row of key figures, each with a label,
 * a headline value and an optional change. It renders Hoist's `StatCardStrip`, with a `StatCard`
 * per figure. The spec formats each number, and the strip wraps cards to fit the width of the chat.
 * A figure with a `trend` draws it as a Hoist `Sparkline` under the value. While the props stream,
 * only complete figures show.
 *
 * Only the delta has color, always with an arrow, so that color is never the only signal. Style
 * the cards through Hoist's `--xh-stat-card-*` CSS variables, under `.xh-chat-ui-stat-card-strip`.
 *
 * The model's tool is `show_stat_card_strip`. With a `name`, it is `show_<name>`.
 */
export function chatUiStatCardStripSpec(
    opts: ChatUiStatCardStripSpecOptions = {}
): ChatUiComponentSpec<ChatUiStatCardStripSpecProps> {
    const {name = NAME, description = DESCRIPTION, maxItems = 4, maxTrendPoints = 60} = opts;

    return {
        name,
        kitComponent: 'statCardStrip',
        toolName: name === NAME ? 'show_stat_card_strip' : null,
        description,
        props: {
            type: 'object',
            required: ['cards'],
            additionalProperties: false,
            properties: {
                cards: {
                    type: 'array',
                    minItems: 1,
                    maxItems,
                    items: {
                        type: 'object',
                        required: ['label', 'value'],
                        additionalProperties: false,
                        properties: {
                            label: {type: 'string', maxLength: 40},
                            value: {
                                type: ['number', 'string'],
                                description:
                                    'A number, or short text shown as is. Send the full number - ' +
                                    'a large value is shown in a compact form, such as $48.5B.'
                            },
                            format: CHAT_UI_NUMBER_FORMAT_SCHEMA,
                            decimals: CHAT_UI_DECIMALS_SCHEMA,
                            delta: {
                                type: 'number',
                                description: 'Change in the value, shown with an up or down arrow.'
                            },
                            deltaFormat: {
                                ...CHAT_UI_NUMBER_FORMAT_SCHEMA,
                                description:
                                    'How to display the delta. Default the format of the value. ' +
                                    '"percent" expects a fraction - 0.012 shows as 1.2%.'
                            },
                            deltaLabel: {
                                type: 'string',
                                maxLength: 40,
                                description: 'What the delta compares against - e.g. "vs Q2".'
                            },
                            invert: {
                                type: 'boolean',
                                description:
                                    'True where up is bad, such as a risk measure, so a rise ' +
                                    'shows in red.'
                            },
                            intent: {
                                enum: ['none', 'primary', 'success', 'warning', 'danger'],
                                description:
                                    'Outline color, to flag a card - e.g. "danger" for a ' +
                                    'breach. Default "none".'
                            },
                            trend: {
                                type: 'array',
                                maxItems: maxTrendPoints,
                                items: {type: 'number'},
                                description:
                                    'Past values of this same figure, oldest first, from tool ' +
                                    'data. Leave it out when no tool gives that history.'
                            }
                        }
                    }
                }
            }
        },
        render: ({cards}, {isPartial}) => {
            // While streaming, the last figure may be cut short - its value still being written.
            const complete = (isPartial ? dropRight(cards) : (cards ?? [])).filter(isPlainObject);
            if (isEmpty(complete)) return isPartial ? chatUiSkeleton(SKELETON_HEIGHT) : null;
            return statCardStrip({
                className: 'xh-chat-ui-stat-card-strip',
                children: complete.map(toStatCard)
            });
        },
        example: {
            cards: [
                {label: 'Revenue', value: 1250000, format: 'currency', decimals: 0},
                {label: 'Margin', value: 0.184, format: 'percent', delta: 0.012},
                {label: 'Open issues', value: 7, intent: 'warning'}
            ]
        }
    };
}

//------------------
// Implementation
//------------------
const NAME = 'statCardStrip',
    DESCRIPTION =
        'A strip of stat cards: key figures, each a label, a headline value and an optional ' +
        'change. Use it for a few headline figures - a summary ahead of the detail, or a ' +
        'dashboard at a glance.';

const SKELETON_HEIGHT = 76;

// A line needs two points.
const MIN_TREND_POINTS = 2;

// For a figure where up is bad: a rise takes Hoist's negative color.
const INVERTED_COLOR_SPEC: ColorClassSpec = {
    pos: 'xh-neg-val',
    neg: 'xh-pos-val',
    neutral: 'xh-neutral-val'
};

function toStatCard(card: ChatUiStatCard, idx: number): ReactNode {
    const {label, value, format, decimals, delta, invert, intent} = card,
        deltaFormat = card.deltaFormat ?? format,
        deltaDecimals = deltaFormat === format ? decimals : null;

    return statCard({
        key: idx,
        title: label,
        value: isFinite(value) ? fmtValue(value as number, format, decimals) : String(value),
        subValue: isFinite(delta) ? fmtDelta(delta, deltaFormat, deltaDecimals, invert) : null,
        detail: toDetail(card),
        intent: intent && intent !== 'none' ? intent : null
    });
}

/**
 * The line under the value: the label of the delta, then the trend in the rest of the line. The
 * trend has no color of its own, as only the delta has. Its name gives the figure and its first
 * and last values, formatted as the value is.
 */
function toDetail({label, deltaLabel, trend, format, decimals}: ChatUiStatCard): ReactNode {
    const data = isArray(trend) ? trend.filter(isFinite) : [];
    if (data.length < MIN_TREND_POINTS) return deltaLabel;

    const fmt = (it: number) =>
            fmtChatUiNumber(it, format, decimals, {compact: true, asText: true}) as string,
        name = `${label} trend: ${data.length} values, from ${fmt(first(data))} to ${fmt(last(data))}`;

    return span({
        className: 'xh-chat-ui-stat-card-strip__trend',
        children: [
            span({omit: !deltaLabel, children: deltaLabel}),
            sparkline({
                data,
                flex: 1,
                minWidth: 0,
                markers: ['last'],
                domAttrs: {'aria-label': name}
            })
        ]
    });
}

/**
 * The delta in color, with an arrow glyph. A screen reader hears it in words instead, such as
 * "up 1.2%", as the glyph alone does not say which way the value moved. The words are a label, not
 * text, as `StatCard` shows the text of a cut-off delta in its tooltip.
 */
function fmtDelta(
    delta: number,
    format: ChatUiNumberFormat,
    decimals: number,
    invert: boolean
): ReactNode {
    const shown = fmtChatUiNumber(delta, format, decimals, {
            compact: true,
            withSignGlyph: true,
            colorSpec: invert ? INVERTED_COLOR_SPEC : true
        }),
        size = fmtChatUiNumber(Math.abs(delta), format, decimals, {compact: true, asText: true}),
        words = delta > 0 ? `up ${size}` : delta < 0 ? `down ${size}` : 'unchanged';

    return span({role: 'img', 'aria-label': words, children: shown});
}

/** A value in its compact form, with the full value in a tooltip where the two differ. */
function fmtValue(value: number, format: ChatUiNumberFormat, decimals: number): ReactNode {
    const full = fmtChatUiNumber(value, format, decimals, {asText: true}) as string,
        compact = fmtChatUiNumber(value, format, decimals, {compact: true, asText: true}) as string;
    return compact === full
        ? fmtChatUiNumber(value, format, decimals)
        : span({
              className: 'xh-title-tip',
              title: full,
              children: fmtChatUiNumber(value, format, decimals, {compact: true})
          });
}
