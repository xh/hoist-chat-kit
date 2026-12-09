import {Formats} from '@xh/hoist/format';
import {formatRegistry} from '@xh/hoist/format/impl/FormatRegistry';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {afterEach, beforeAll, describe, expect, it} from 'vitest';
import {isPercentFormat} from './formatSupport';

/**
 * The kit treats a fraction shown as a percentage, such as the figure of a progress bar, by the
 * base of its format. Apps rely on a preset of percent reading as percent, whatever its options.
 */
describe('isPercentFormat', () => {
    beforeAll(() => initTestAppAsync());

    afterEach(() => formatRegistry.reset());

    it('is true for percent and its presets, whatever their options', () => {
        Formats.register({name: 'pct', base: 'percent', precision: 1});
        Formats.register({name: 'pctChange', base: 'percent', withSignGlyph: true, label: ' pct'});
        Formats.register({name: 'pctLedger', base: 'percent', ledger: true, prefix: '~'});

        expect(['percent', 'pct', 'pctChange', 'pctLedger'].map(isPercentFormat)).toEqual([
            true,
            true,
            true,
            true
        ]);
        expect(isPercentFormat({name: 'pctChange', precision: 3})).toBe(true);
    });

    it('is false for other formats, and for one that is not valid', () => {
        Formats.register({name: 'usd', base: 'number', prefix: '$'});

        expect(['number', 'millions', 'usd', 'date', 'pe', null].map(isPercentFormat)).toEqual([
            false,
            false,
            false,
            false,
            false,
            false
        ]);
        expect([{name: 5}, {}, 42].map(isPercentFormat)).toEqual([false, false, false]);
    });
});
