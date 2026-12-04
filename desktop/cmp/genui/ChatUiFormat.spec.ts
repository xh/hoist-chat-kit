import {Formats} from '@xh/hoist/format';
import {describe, expect, it, onTestFinished} from 'vitest';
import type {ChatUiNumberFormat} from './Types';
import {fmtChatUiNumber, getNumberFormatOptions, toFormatRef} from './ChatUiFormat';

const fmt = (value: number, format?: ChatUiNumberFormat, decimals?: number) =>
    fmtChatUiNumber(value, format, decimals, {asHtml: true});

describe('fmtChatUiNumber', () => {
    it('formats numbers with separators and precision to suit the value', () => {
        expect(fmt(1234567)).toBe('1,234,567');
        expect(fmt(1234.5678, 'number', 2)).toBe('1,234.57');
    });

    it('shows a fraction as a percentage, with one decimal by default', () => {
        expect(fmt(0.125, 'percent')).toBe('12.5%');
        expect(fmt(0.125, 'percent', 0)).toBe('13%');
    });

    it('prefixes currency, with two decimals by default', () => {
        expect(fmt(1250000, 'currency')).toBe('$1,250,000.00');
        expect(fmt(1250000, 'currency', 0)).toBe('$1,250,000');
    });

    it('shows a number as is for the none format', () => {
        expect(fmt(2026, 'none')).toBe('2026');
        expect(fmt(10250.5, 'none')).toBe('10250.5');
    });

    it('formats null as an empty string', () => {
        expect(fmt(null, 'currency')).toBe('');
    });

    describe('compact', () => {
        const compact = (value: number, format?: ChatUiNumberFormat, decimals?: number) =>
            fmtChatUiNumber(value, format, decimals, {compact: true, asHtml: true});

        it('scales a large value to K, M, B or T, to three significant digits', () => {
            expect(compact(48500000000, 'currency')).toBe('$48.5B');
            expect(compact(123456789012, 'currency')).toBe('$123B');
            expect(compact(1250000)).toBe('1.25M');
            expect(compact(-2400000000000)).toBe('-2.4T');
            expect(compact(250000, 'currency', 0)).toBe('$250K');
        });

        it('takes the next unit for a value that would round up to 1000', () => {
            expect(compact(999800)).toBe('1M');
        });

        it('leaves smaller values, percentages and plain numbers in full', () => {
            expect(compact(99500, 'currency', 0)).toBe('$99,500');
            expect(compact(1250000, 'percent')).toBe('125,000,000.0%');
            expect(compact(20261013, 'none')).toBe('20261013');
        });
    });
});

describe('toFormatRef', () => {
    it('names the Hoist format for each kit format, with its options', () => {
        expect(toFormatRef('number')).toEqual({name: 'number', precision: 'auto', labelCls: null});
        expect(toFormatRef('percent', 2)).toEqual({name: 'percent', precision: 2, labelCls: null});
        expect(toFormatRef('currency')).toMatchObject({name: 'number', prefix: '$', precision: 2});
        expect(toFormatRef('none')).toMatchObject({precision: null, withCommas: false});
    });

    it('scales by units with their label, except a percentage', () => {
        expect(toFormatRef('number', 1, 'millions')).toMatchObject({
            name: 'millions',
            precision: 1,
            label: true
        });
        expect(toFormatRef('percent', null, 'millions')).toMatchObject({name: 'percent'});
        expect(toFormatRef('number', null, 'none')).toMatchObject({name: 'number'});
    });

    it('gives references that Hoist accepts', () => {
        const formats: ChatUiNumberFormat[] = ['number', 'percent', 'currency', 'none'];
        formats.forEach(it =>
            expect(Formats.validate(toFormatRef(it, 3, 'thousands'))).toEqual([])
        );
    });
});

describe('rendering through named formats', () => {
    it("follows an app's replacement of a built-in format", () => {
        Formats.register({name: 'number', base: 'number', prefix: '#'}, {replace: true});
        onTestFinished(() => Formats.register({name: 'number', base: 'number'}, {replace: true}));

        expect(fmtChatUiNumber(1234, 'number', 0, {asHtml: true})).toBe('#1,234');
    });
});

describe('getNumberFormatOptions', () => {
    it('lets decimals override the default precision of each format', () => {
        expect(getNumberFormatOptions('number').precision).toBe('auto');
        expect(getNumberFormatOptions('percent', 3).precision).toBe(3);
        expect(getNumberFormatOptions('currency', 0).precision).toBe(0);
    });
});
