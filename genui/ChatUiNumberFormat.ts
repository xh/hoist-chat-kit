import {find} from 'lodash';
import type {ReactNode} from 'react';
import {
    type FormatName,
    type FormatRefOptions,
    Formats,
    type NumberFormatOptions,
    type NumberFormatRefOptions,
    type Precision
} from '@xh/hoist/format';
import type {ChatDataUnits} from './ChatData';

/**
 * How a number displays:
 *
 *  - `number` - with thousands separators, and decimals to suit the value unless set.
 *  - `percent` - a fraction shown as a percentage: 0.125 displays as 12.5%.
 *  - `currency` - with a `$` prefix, and two decimals unless set.
 *  - `none` - as is, with no separators - for years, ids and codes.
 */
export type ChatUiNumberFormat = 'number' | 'percent' | 'currency' | 'none';

/**
 * JSON Schema for a {@link ChatUiNumberFormat}, for the props schema of a catalog component. Use
 * it in your own components, so that the model formats numbers the same way in all of them.
 */
export const CHAT_UI_NUMBER_FORMAT_SCHEMA = {
    enum: ['number', 'percent', 'currency', 'none'],
    description:
        'How to display the number. "percent" expects a fraction - 0.125 shows as 12.5%. ' +
        '"none" shows the number as is, for years and ids. Default "number".'
};

/** JSON Schema for the decimal places of a number, for the props schema of a catalog component. */
export const CHAT_UI_DECIMALS_SCHEMA = {
    type: 'integer',
    minimum: 0,
    maximum: 6,
    description: 'Decimal places to show. Default suits the value and the format.'
};

/**
 * Options for {@link fmtChatUiNumber}: those of a Hoist number format reference, which apply over
 * the format's own, plus `compact`, `asHtml` and `asText`.
 */
export interface ChatUiNumberFormatOptions extends NumberFormatRefOptions {
    /**
     * True to show a large `number` or `currency` value in a compact form, scaled to thousands,
     * millions, billions or trillions with a `K`, `M`, `B` or `T` suffix - `$48.5B` rather than
     * `$48,500,000,000`. Applies from 100,000 up, and to three significant digits, in place of
     * `decimals`. Default false.
     */
    compact?: boolean;

    /** True to return an HTML string, in place of a React node. Default false. */
    asHtml?: boolean;

    /**
     * True to return plain text, for an attribute such as a tooltip or a label. Ignores options that
     * need markup, such as `colorSpec`. Overrides `asHtml`. Default false.
     */
    asText?: boolean;
}

/**
 * Hoist number format options for a {@link ChatUiNumberFormat} - for example to format a column
 * of an app grid to match the chat's components.
 *
 * @param format - the format, default `number`.
 * @param decimals - decimal places to show, or null for the format's default.
 */
export function getNumberFormatOptions(
    format: ChatUiNumberFormat = 'number',
    decimals: number = null
): NumberFormatOptions {
    return getNumberFormatRefOptions(format, decimals);
}

/**
 * The options of {@link getNumberFormatOptions}, typed as the options of a Hoist format reference.
 * @internal
 */
export function getNumberFormatRefOptions(
    format: ChatUiNumberFormat = 'number',
    decimals: number = null
): NumberFormatRefOptions {
    const precision = (fixed: Precision) => (decimals ?? fixed) as Precision;
    switch (format) {
        case 'percent':
            return {precision: precision(1)};
        case 'currency':
            return {prefix: '$', precision: precision(2)};
        case 'none':
            return {precision: precision(null), withCommas: false};
        default:
            return {precision: precision('auto')};
    }
}

/**
 * A Hoist format reference for a {@link ChatUiNumberFormat} - for example to format a grid column
 * of the app's own, or a chart axis, to match the chat's components. The kit's components render
 * through these references, so an app preset that replaces a built-in format, such as `number`,
 * applies to them too.
 *
 * @param format - the format, default `number`.
 * @param decimals - decimal places to show, or null for the format's default.
 * @param units - the unit to scale to, labeled, such as `millions`. A percentage never scales.
 */
export function toFormatRef(
    format: ChatUiNumberFormat = 'number',
    decimals: number = null,
    units: ChatDataUnits = null
): FormatRefOptions & {name: FormatName} {
    // A unit label draws as plain text, with no span, as in the kit's compact numbers.
    const opts = {...getNumberFormatRefOptions(format, decimals), labelCls: null};
    if (format === 'percent') return {name: 'percent', ...opts};
    return units != null && units !== 'none'
        ? {name: units, ...opts, label: true}
        : {name: 'number', ...opts};
}

/**
 * Format a number with a {@link ChatUiNumberFormat}, through its Hoist format reference - see
 * {@link toFormatRef}.
 *
 * @param value - the number to format. Null and non-numbers format as an empty string.
 * @param format - the format, default `number`.
 * @param decimals - decimal places to show, or null for the format's default.
 * @param opts - extra format options, such as `compact`, `colorSpec` or `asText`.
 */
export function fmtChatUiNumber(
    value: number,
    format: ChatUiNumberFormat = 'number',
    decimals: number = null,
    opts: ChatUiNumberFormatOptions = {}
): ReactNode {
    const {compact, asHtml, asText, ...refOpts} = opts,
        unit = compact ? getCompactUnit(value, format) : null,
        output = asText ? 'text' : asHtml ? 'html' : 'node';

    if (unit) {
        const scaled = value / unit.size,
            absScaled = Math.abs(scaled);
        return Formats.format(
            scaled,
            {
                ...toFormatRef(format),
                precision: absScaled < 10 ? 2 : absScaled < 100 ? 1 : 0,
                zeroPad: false,
                label: unit.label,
                ...refOpts
            },
            {output}
        );
    }

    return Formats.format(value, {...toFormatRef(format, decimals), ...refOpts}, {output});
}

//------------------
// Implementation
//------------------
const COMPACT_MIN = 100_000;

const COMPACT_UNITS = [
    {size: 1e12, label: 'T'},
    {size: 1e9, label: 'B'},
    {size: 1e6, label: 'M'},
    {size: 1e3, label: 'K'}
];

function getCompactUnit(value: number, format: ChatUiNumberFormat) {
    if (!Number.isFinite(value) || (format !== 'number' && format !== 'currency')) return null;
    const absValue = Math.abs(value);
    // A value that would round up to 1000 of one unit takes the next - `1M`, not `1,000K`.
    return absValue < COMPACT_MIN ? null : find(COMPACT_UNITS, it => absValue >= it.size * 0.9995);
}
