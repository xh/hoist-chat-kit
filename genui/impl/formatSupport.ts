import type {PlainObject} from '@xh/hoist/core';
import {type FormatRef, Formats} from '@xh/hoist/format';
import {isEmpty, isPlainObject, isString, omit} from 'lodash';
import type {ChatUiFormatType} from '../ChatUiFormat';

// Helpers for the kit's format props - see `ChatUiFormat`.

/**
 * Record a schema that `chatUiFormatSchema()` returned, with its type, or null for either type.
 * @internal
 */
export function registerFormatSchema(schema: object, type: ChatUiFormatType) {
    FORMAT_SCHEMAS.set(schema, type);
}

/**
 * True if a schema is one that `chatUiFormatSchema()` returned. A copy of one is not.
 * @internal
 */
export function isChatUiFormatSchema(schema: unknown): boolean {
    return isPlainObject(schema) && FORMAT_SCHEMAS.has(schema as object);
}

/**
 * The type of a schema that `chatUiFormatSchema()` returned: `number`, `date`, or null for either.
 * Undefined for any other schema.
 * @internal
 */
export function getFormatSchemaType(schema: unknown): ChatUiFormatType {
    return isPlainObject(schema) ? FORMAT_SCHEMAS.get(schema as object) : undefined;
}

/**
 * Hoist's check of a format reference, in place of the JSON Schema, for a schema that
 * `chatUiFormatSchema()` returned - for the `check` option of `validateSchema()`. Null for any
 * other schema.
 *
 * While the value streams, a name or an option may be cut short, so any name or object passes.
 * The trimmed schema would refuse options that Hoist accepts, and a partial error shows a
 * fallback until the value completes.
 * @internal
 */
export function checkFormatSchema(
    value: unknown,
    schema: PlainObject,
    path: string,
    isPartial: boolean
): string[] {
    if (!isChatUiFormatSchema(schema)) return null;
    if (isPartial && (isString(value) || isPlainObject(value))) return [];
    const type = FORMAT_SCHEMAS.get(schema);
    return Formats.validate(value, {path, type: type ?? undefined});
}

/**
 * The name of a format reference, or null for none.
 * @internal
 */
export function getFormatName(format: unknown): string {
    if (isString(format)) return format;
    return isPlainObject(format) && isString((format as PlainObject).name)
        ? (format as PlainObject).name
        : null;
}

/**
 * True for a format that applies Hoist's `percent` formatter: `percent`, or a preset with `percent`
 * as its base, which shows a fraction as a percentage.
 *
 * `Formats` gives no preset's base, so this formats 1 with the options that change its digits set
 * to plain values. Only a percent shows it as 100.
 * @internal
 */
export function isPercentFormat(format: unknown): boolean {
    const name = getFormatName(format);
    if (name == null || !isEmpty(Formats.validate(name, {type: 'number'}))) return false;
    if (name === 'percent') return true;
    return Formats.format(1, withFormatOptions(name, PERCENT_PROBE), {output: 'text'}) === '100';
}

/**
 * A format reference with options over its own - as an object, whatever the reference was. A
 * reference with no name takes `number`.
 * @internal
 */
export function withFormatOptions(format: FormatRef, opts: PlainObject): FormatRef {
    const name = getFormatName(format) ?? 'number',
        own = isPlainObject(format) ? omit(format as PlainObject, 'name') : {};
    return {name, ...own, ...opts};
}

/**
 * A format reference if it is valid for the type, else the fallback - for a format that comes
 * with data, such as the format of an artifact's column, which no catalog has checked.
 * @internal
 */
export function toValidFormat(
    format: unknown,
    type: ChatUiFormatType,
    fallback: FormatRef
): FormatRef {
    return format != null && isEmpty(Formats.validate(format, {type}))
        ? (format as FormatRef)
        : fallback;
}

//------------------
// Implementation
//------------------
// Options that leave the digits of a number plain, over any a preset sets. A stopgap until Hoist
// gives the base of a preset, as a `Formats.getBase(name)` would.
const PERCENT_PROBE: PlainObject = {
    precision: 0,
    zeroPad: false,
    withCommas: false,
    withPlusSign: false,
    withSignGlyph: false,
    ledger: false,
    prefix: '',
    label: '',
    useMillions: false,
    useBillions: false
};

// The schemas `chatUiFormatSchema()` returned, with the type of each, or null for either type.
const FORMAT_SCHEMAS = new WeakMap<object, ChatUiFormatType>();
