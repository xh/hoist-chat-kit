import type {PlainObject} from '@xh/hoist/core';
import {Formats} from '@xh/hoist/format';
import {formatRegistry} from '@xh/hoist/format/impl/FormatRegistry';
import {afterEach, beforeAll, describe, expect, it, onTestFinished, vi} from 'vitest';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {ChatUiCatalog} from './ChatUiCatalog';
import type {ChatUiComponentSpec} from './ChatUiComponentSpec';
import {chatUiFormatSchema, fmtChatUiValue} from './ChatUiFormat';

/**
 * The kit formats numbers and dates with Hoist's named formats. Apps rely on one schema for a
 * format prop that offers the model a short list of options and the app's presets, while any
 * valid Hoist reference still renders, and on one helper that formats a value as the kit's
 * components do.
 */
describe('ChatUiFormat', () => {
    beforeAll(async () => {
        await initTestAppAsync();
    });

    afterEach(() => formatRegistry.reset());

    describe('chatUiFormatSchema', () => {
        it('offers the number names, and a short list of number options', () => {
            const schema = chatUiFormatSchema({type: 'number'}),
                [names, object] = schema.anyOf;

            expect(names.enum).toEqual([
                'number',
                'thousands',
                'millions',
                'billions',
                'quantity',
                'price',
                'percent'
            ]);
            expect(object.required).toEqual(['name']);
            expect(Object.keys(object.properties)).toEqual([
                'name',
                'precision',
                'unscaledPrecision',
                'prefix',
                'label',
                'withCommas',
                'withPlusSign',
                'ledger',
                'colorSpec'
            ]);
            expect(object.properties.colorSpec.type).toBe('boolean');
        });

        it('offers the date names, with fmt as the only option', () => {
            const [names, object] = chatUiFormatSchema({type: 'date'}).anyOf;

            expect(names.enum).toEqual(['date', 'dateTime', 'dateTimeSec', 'time', 'compactDate']);
            expect(Object.keys(object.properties)).toEqual(['name', 'fmt']);
        });

        it('offers both types with no type', () => {
            const [names, object] = chatUiFormatSchema().anyOf;

            expect(names.enum).toContain('millions');
            expect(names.enum).toContain('dateTime');
            expect(object.properties).toHaveProperty('precision');
            expect(object.properties).toHaveProperty('fmt');
        });

        it('takes a description of the prop', () => {
            const schema = chatUiFormatSchema({type: 'number', description: 'Format of the P&L.'});
            expect(schema.description).toBe('Format of the P&L.');
        });

        it('lists the presets registered when it is built, by their type', () => {
            const before = chatUiFormatSchema({type: 'number'});
            Formats.register({name: 'pnl', base: 'number', precision: 0, ledger: true});
            Formats.register({name: 'tradeDate', base: 'date', fmt: 'MMM D'});

            expect(before.anyOf[0].enum).not.toContain('pnl');
            expect(chatUiFormatSchema({type: 'number'}).anyOf[0].enum).toContain('pnl');
            expect(chatUiFormatSchema({type: 'number'}).anyOf[0].enum).not.toContain('tradeDate');
            expect(chatUiFormatSchema({type: 'date'}).anyOf[0].enum).toContain('tradeDate');
        });
    });

    describe('in a catalog', () => {
        it('changes the version when a preset is registered', () => {
            const before = createCatalog().version;
            expect(createCatalog().version).toBe(before);

            Formats.register({name: 'pnl', base: 'number', ledger: true});
            expect(createCatalog().version).not.toBe(before);
        });

        it('accepts any valid Hoist reference, with options the schema does not offer', () => {
            const catalog = createCatalog();
            Formats.register({name: 'bps', base: 'number', label: ' bps'});

            expect(catalog.validate('figure', {value: 1, format: 'millions'})).toEqual([]);
            expect(
                catalog.validate('figure', {
                    value: 1,
                    format: {
                        name: 'number',
                        zeroPad: false,
                        precision: null,
                        colorSpec: {pos: 'my-up', neg: 'my-down'}
                    }
                })
            ).toEqual([]);
            expect(catalog.validate('figure', {value: 1, format: 'bps'})).toEqual([]);
        });

        it("reports a bad reference with Hoist's own check, at its path", () => {
            const catalog = createCatalog();

            expect(
                catalog.validate('figure', {value: 1, format: {name: 'millions', precision: 13}})
            ).toEqual(["format.precision: must be 'auto', an integer from 0 to 12 or null"]);
            expect(catalog.validate('figure', {value: 1, format: 'date'})[0]).toMatch(
                /^format: 'date' is not a number format/
            );
            expect(catalog.validate('figure', {value: 1, format: 'nope'})[0]).toMatch(
                /^format: unknown format 'nope'/
            );
            expect(
                catalog.validate('figure', {value: 1, format: {name: 'date', fmt: 'MMM'}})[0]
            ).toMatch(/^format\.name: 'date' is not a number format/);
        });

        it('takes unscaledPrecision on the quantity format, and on no other', () => {
            const catalog = createCatalog(),
                validate = (name: string) =>
                    catalog.validate('figure', {value: 1, format: {name, unscaledPrecision: 1}});

            expect(validate('quantity')).toEqual([]);
            expect(validate('millions')[0]).toMatch(/unscaledPrecision/);
        });

        it('lets a format still streaming pass', () => {
            const catalog = createCatalog();
            expect(
                catalog.validate('figure', {value: 1, format: 'mill'}, {isPartial: true})
            ).toEqual([]);
            expect(
                catalog.validate('figure', {value: 1, format: {name: 'mill'}}, {isPartial: true})
            ).toEqual([]);
        });

        it('is no stricter than Hoist while a reference streams', () => {
            const catalog = createCatalog(),
                format = {name: 'number', precision: null, colorSpec: {pos: 'my-up'}},
                partial = catalog.validate('figure', {value: 1, format}, {isPartial: true});

            // A partial error would show a fallback until the reference completes.
            expect(partial).toEqual([]);
            expect(catalog.validate('figure', {value: 1, format})).toEqual([]);
            expect(
                catalog.validate('figure', {value: 1, format: 12}, {isPartial: true})
            ).not.toEqual([]);
        });

        it('checks a copy of the schema as plain JSON Schema', () => {
            const catalog = new ChatUiCatalog({
                components: [
                    {
                        ...FIGURE,
                        props: {
                            ...FIGURE.props,
                            properties: {
                                ...FIGURE.props.properties,
                                format: {...chatUiFormatSchema({type: 'number'})}
                            }
                        }
                    }
                ]
            });

            expect(
                catalog.validate('figure', {value: 1, format: {name: 'number', colorSpec: {}}})
            ).not.toEqual([]);
        });
    });

    describe('fmtChatUiValue', () => {
        const text = (value: unknown, format?: PlainObject | string, compact = false) =>
            fmtChatUiValue(value, format as any, {output: 'text', compact});

        it('falls back silently for a format that is not valid for the value', () => {
            const warn = vi.spyOn(console, 'warn');
            onTestFinished(() => warn.mockRestore());

            // Formats still streaming, or of the wrong type, as a partial prop may hold.
            expect(text(1234.5, 'pe')).toBe('1,234.5');
            expect(text(1234.5, {name: 'mil'})).toBe('1,234.5');
            expect(text(1234.5, {precision: 'x'})).toBe('1,234.5');
            expect(text(1234.5, {name: 'number', precision: 'x'})).toBe('1,234.5');
            expect(text(1234.5, 'date')).toBe('1,234.5');
            expect(text('A+', 'millions')).toBe('A+');
            expect(fmtChatUiValue('<b>A</b>', 'pe', {output: 'html'})).toBe('&lt;b&gt;A&lt;/b&gt;');
            expect(warn.mock.calls.flat().join(' ')).not.toMatch(/not found|ignoring/);
        });

        it('formats a number as a date when the caller says it is one', () => {
            const ms = new Date(2026, 2, 31, 15, 0).getTime();
            expect(fmtChatUiValue(ms, 'date', {type: 'date', output: 'text'})).toBe('2026-03-31');
            expect(fmtChatUiValue(ms, 'millions', {type: 'date', output: 'text'})).toBe(String(ms));
        });

        it('formats a value with a Hoist format reference', () => {
            expect(text(1234567)).toBe('1,234,567');
            expect(
                text(-1250000, {name: 'millions', precision: 1, prefix: '$', ledger: true})
            ).toBe('($1.3)');
            expect(text(0.125, 'percent')).toBe('12.50%');
            expect(text(2026, {name: 'number', withCommas: false})).toBe('2026');
        });

        it('gives a quantity with no unit its own precision', () => {
            const format = {name: 'quantity', precision: 1, unscaledPrecision: 2, label: false};
            expect(text(1234.567, format)).toBe('1,234.57');
            expect(text(1234.567, {name: 'quantity', precision: 1})).toBe('1,235');
        });

        it('formats dates, with a YYYY-MM-DD string read as a local date', () => {
            expect(text('2026-03-31', {name: 'date', fmt: 'MMM D, YYYY'})).toBe('Mar 31, 2026');
            expect(text('2026-03-31', 'date')).toBe('2026-03-31');
        });

        it('shows an empty value as an empty string, whatever the format', () => {
            expect(text(null, 'millions')).toBe('');
            expect(text(undefined, 'date')).toBe('');
            expect(text(' ', 'number')).toBe('');
            expect(text(null, {name: 'number', nullDisplay: 'n/a'})).toBe('');
        });

        it('applies a preset', () => {
            Formats.register({name: 'pnl', base: 'number', precision: 0, ledger: true});
            expect(text(-1500, 'pnl')).toBe('(1,500)');
        });

        describe('compact', () => {
            it('scales a large number to K, M, B or T, to three significant digits', () => {
                expect(text(48500000000, {name: 'number', prefix: '$'}, true)).toBe('$48.5B');
                expect(text(123456789012, {name: 'number', prefix: '$'}, true)).toBe('$123B');
                expect(text(1250000, 'number', true)).toBe('1.25M');
                expect(text(-2400000000000, 'number', true)).toBe('-2.4T');
            });

            it('takes the next unit for a value that would round up to 1000', () => {
                expect(text(999800, 'number', true)).toBe('1M');
            });

            it('leaves a number without commas in full, as for an id', () => {
                expect(text(1234567, {name: 'number', withCommas: false}, true)).toBe('1234567');
            });

            it('leaves small values, other formats and labeled numbers in full', () => {
                expect(text(99500, {name: 'number', precision: 0}, true)).toBe('99,500');
                expect(text(12.5, 'percent', true)).toBe('1,250.00%');
                expect(text(4200000, 'millions', true)).toBe('4.2');
                expect(text(4200000, {name: 'number', label: ' units'}, true)).toBe(
                    '4,200,000 units'
                );
            });
        });
    });
});

//------------------
// Helpers
//------------------
const FIGURE: ChatUiComponentSpec = {
    name: 'figure',
    description: 'A figure.',
    get props() {
        return {
            type: 'object',
            required: ['value'],
            additionalProperties: false,
            properties: {
                value: {type: 'number'},
                format: chatUiFormatSchema({type: 'number'})
            }
        };
    },
    render: () => null
};

// A catalog whose spec builds its schema now, as a spec factory does.
function createCatalog(): ChatUiCatalog {
    return new ChatUiCatalog({components: [{...FIGURE, props: FIGURE.props}]});
}
