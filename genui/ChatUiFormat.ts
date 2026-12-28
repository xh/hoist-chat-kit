import type {PlainObject} from '@xh/hoist/core';
import {type FormatRef, Formats} from '@xh/hoist/format';
import {escape, find, isArray, isEmpty, isPlainObject, isString} from 'lodash';
import type {ReactNode} from 'react';
import {getFormatName, registerFormatSchema, withFormatOptions} from './impl/formatSupport';

/**
 * The type of value a format applies to: `number` for the number formats, such as `millions` or
 * `percent`, and `date` for the date formats, such as `date` or `dateTime`.
 */
export type ChatUiFormatType = 'number' | 'date';

/** Options for {@link chatUiFormatSchema}. */
export interface ChatUiFormatSchemaOptions {
    /** The type of value the format applies to. Default either - a number or a date format. */
    type?: ChatUiFormatType;

    /** Description of the prop, for the model. Default a short one for the type. */
    description?: string;
}

/** Options for {@link fmtChatUiValue}. */
export interface ChatUiValueFormatOptions<O extends ChatUiFormatOutput = 'node'> {
    /**
     * The result: `node` for a string or a React element, `html` for an HTML string, or `text`
     * for plain text, as for a tooltip, an export or a result for the model. Default `node`.
     */
    output?: O;

    /**
     * True to show a large value of the `number` format in a compact form, scaled to thousands,
     * millions, billions or trillions with a `K`, `M`, `B` or `T` suffix - `$48.5B` rather than
     * `$48,500,000,000`. Applies from 100,000 up, to three significant digits, in place of the
     * format's precision. A format with a `label` of its own, or with `withCommas: false`, is not
     * compacted. Default false.
     */
    compact?: boolean;

    /**
     * The type of the value: `number`, or `date` for a date, a date string or epoch milliseconds.
     * Default `number` for a number, and `date` for any other value.
     */
    type?: ChatUiFormatType;

    /**
     * Hoist format options to apply over those of the format, such as `withSignGlyph` for a
     * change. They apply to the default format too, when the format given is not valid.
     */
    options?: PlainObject;
}

/** A result of {@link fmtChatUiValue}. */
export type ChatUiFormatOutput = 'node' | 'html' | 'text';

/**
 * JSON Schema for a Hoist format reference ({@link FormatRef}), for the props schema of a catalog
 * component. Use it in your own components, so that the model formats values the same way in all
 * of them.
 *
 * The schema is what the model reads. It lists the format names of the type, built in and
 * registered with `Formats.register()`, and only a few options of each: `precision`,
 * `unscaledPrecision` (for `quantity` only), `prefix`, `label`, `withCommas`, `withPlusSign`,
 * `ledger` and `colorSpec` (a boolean) for a number, and `fmt` for a date. The names are those
 * registered when this runs, so register presets before you create the catalog and its component
 * specs. A new name changes the catalog's `version`.
 *
 * The catalog checks a complete reference with Hoist's own `Formats.validate()`, so any valid
 * Hoist reference of the type passes, including one with options the schema does not list.
 * Place the returned object in the props schema as is, not a copy of it, as the catalog knows it
 * by this object. Pass `description` to describe the prop.
 *
 * ```ts
 * properties: {
 *     pnl: {type: 'number'},
 *     format: chatUiFormatSchema({type: 'number', description: 'Format of the P&L.'})
 * }
 * ```
 */
export function chatUiFormatSchema(opts: ChatUiFormatSchemaOptions = {}): PlainObject {
    const {type = null, description = DESCRIPTIONS[type ?? 'any']} = opts,
        names = getFormatNames(type),
        options = {
            ...(type !== 'date' ? NUMBER_OPTIONS : {}),
            ...(type !== 'number' ? DATE_OPTIONS : {})
        },
        ret = {
            description,
            anyOf: [
                {type: 'string', enum: names},
                {
                    type: 'object',
                    required: ['name'],
                    // The names are listed once, in the first branch, to keep the prompt short.
                    properties: {
                        name: {type: 'string', description: 'A name, as above.'},
                        ...options
                    }
                }
            ]
        };
    registerFormatSchema(ret, type);
    return ret;
}

/**
 * Format a value with a Hoist format reference, in the style of the kit's components. It applies
 * `Formats` from `@xh/hoist/format`, and adds:
 *
 *  - an empty value - null, undefined or blank text - shows as an empty string, whatever the
 *    format.
 *  - a format must be valid for the type of the value, as `Formats.validate()` checks it.
 *    Otherwise a number takes `number`, and any other value shows as plain text, with no warning.
 *    So a format still streaming in, or one of the wrong type, shows the value plainly.
 *  - no format takes `number`.
 *  - `compact`, to scale a large number to `K`, `M`, `B` or `T`.
 *
 * ```ts
 * fmtChatUiValue(-1250000, {name: 'millions', precision: 1, prefix: '$', ledger: true}); // ($1.3)
 * fmtChatUiValue(48500000000, {name: 'number', prefix: '$'}, {compact: true});         // $48.5B
 * fmtChatUiValue('2026-03-31', {name: 'date', fmt: 'MMM D, YYYY'}, {output: 'text'});   // Mar 31, 2026
 * ```
 *
 * @param value - the value to format: a number for a number format, and a date, a `YYYY-MM-DD`
 *      string, an ISO date-time or epoch milliseconds for a date format.
 * @param format - the format. Default `number`.
 * @param opts - the output, `compact`, the type of the value, and options over the format's.
 */
export function fmtChatUiValue<O extends ChatUiFormatOutput = 'node'>(
    value: unknown,
    format: FormatRef = null,
    opts: ChatUiValueFormatOptions<O> = {}
): O extends 'node' ? ReactNode : string {
    type Ret = O extends 'node' ? ReactNode : string;
    const {output = 'node', compact = false, options = null} = opts,
        isNumber = Number.isFinite(value),
        type = opts.type ?? (isNumber ? 'number' : 'date');
    if (value == null || (isString(value) && !value.trim())) return '' as Ret;

    let ref = toUsableFormat(format, type);
    if (type === 'number' && !isNumber) ref = null;
    if (ref == null) return toPlainText(value, output) as Ret;
    if (options) ref = withFormatOptions(ref, options);

    const unit = compact ? getCompactUnit(value, ref) : null;
    if (unit) {
        const scaled = (value as number) / unit.size,
            absScaled = Math.abs(scaled);
        return Formats.format(
            scaled,
            withFormatOptions(ref, {
                precision: absScaled < 10 ? 2 : absScaled < 100 ? 1 : 0,
                zeroPad: false,
                label: unit.label,
                labelCls: null
            }),
            {output}
        ) as Ret;
    }
    return Formats.format(value, ref, {output}) as Ret;
}

//------------------
// Implementation
//------------------
const DESCRIPTIONS: Record<ChatUiFormatType | 'any', string> = {
    number:
        'Number format: a name, or {name, ...options}. thousands, millions and billions scale ' +
        'the value. percent takes a fraction - 0.125 shows as 12.50%.',
    date: 'Date format: a name, or {name, fmt}.',
    any:
        'Format of the values: a name, or {name, ...options}. A number format for numbers - ' +
        'percent takes a fraction - and a date format for dates.'
};

// The options the model is offered. Hoist's check accepts the rest.
const NUMBER_OPTIONS: PlainObject = {
        precision: {
            anyOf: [{const: 'auto'}, {type: 'integer', minimum: 0, maximum: 12}],
            description: "Decimal places, or 'auto' to suit the value."
        },
        // Hoist refuses it on any other format, so the description names the one that takes it.
        unscaledPrecision: {
            anyOf: [{const: 'auto'}, {type: 'integer', minimum: 0, maximum: 12}],
            description:
                'quantity format only: decimal places of a value too small to show in a unit, ' +
                'such as 1,234.5. Default 0.'
        },
        prefix: {type: 'string', description: "Text before the digits, such as '$'."},
        label: {
            type: ['boolean', 'string'],
            description:
                "true for the scale label, such as 'm' for millions, or a suffix, such as ' bps'."
        },
        withCommas: {type: 'boolean', description: 'false for years and ids.'},
        withPlusSign: {type: 'boolean', description: "true to show '+' on gains, for changes."},
        ledger: {type: 'boolean', description: 'true to show negatives in parentheses.'},
        colorSpec: {
            type: 'boolean',
            description: 'true to color values by sign: green up, red down.'
        }
    },
    DATE_OPTIONS: PlainObject = {
        fmt: {type: 'string', description: "A Moment.js format string, such as 'MMM D, YYYY'."}
    };

const COMPACT_MIN = 100_000;

const COMPACT_UNITS = [
    {size: 1e12, label: 'T'},
    {size: 1e9, label: 'B'},
    {size: 1e6, label: 'M'},
    {size: 1e3, label: 'K'}
];

// The registered names of a type, in Hoist's order - built-ins first.
function getFormatNames(type: ChatUiFormatType): string[] {
    const types: ChatUiFormatType[] = type ? [type] : ['number', 'date'];
    return Formats.names.filter(name =>
        types.some(it => isEmpty(Formats.validate(name, {type: it})))
    );
}

// The format if it is valid for the type, else `number` for a number and none for a date.
function toUsableFormat(format: FormatRef, type: ChatUiFormatType): FormatRef {
    if (format != null && isEmpty(Formats.validate(format, {type}))) return format;
    return type === 'number' ? 'number' : null;
}

function toPlainText(value: unknown, output: ChatUiFormatOutput): string {
    const text = isString(value)
        ? value
        : isPlainObject(value) || isArray(value)
          ? JSON.stringify(value)
          : String(value);
    return output === 'html' ? escape(text) : text;
}

// Only the plain `number` format compacts. A scaled, priced or labeled format already says how it
// shows its values. A preset's options are not known, so a preset never compacts.
function getCompactUnit(value: unknown, ref: FormatRef) {
    if (!Number.isFinite(value) || getFormatName(ref) !== 'number') return null;
    // A label says how the value shows, and no commas marks an id or a year, never an amount.
    const opts = isPlainObject(ref) ? (ref as PlainObject) : {};
    if (opts.label != null || opts.withCommas === false) return null;
    const absValue = Math.abs(value as number);
    // A value that would round up to 1000 of one unit takes the next - `1M`, not `1,000K`.
    return absValue < COMPACT_MIN ? null : find(COMPACT_UNITS, it => absValue >= it.size * 0.9995);
}
