import {render} from '@testing-library/react';
import {fragment} from '@xh/hoist/cmp/layout';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {beforeAll, describe, expect, it} from 'vitest';
import type {ChatDataFrame} from '../../../../genui';
import {
    describePreview,
    formatTableCell,
    formatTableText,
    toGridColumnSpecs,
    toTableColumns,
    toTablePreview
} from './ChatUiTableData';

/**
 * The column formatting and preview rules that both tiers of a result table share (P4). Users rely
 * on a value reading the same in the preview and the full grid, and on the footer never hiding
 * what the preview leaves out.
 */
describe('ChatUiTableData', () => {
    beforeAll(() => initTestAppAsync());

    const [qty, price, pct, date, ts, open, name, gross, trade] = toTableColumns([
        {name: 'qty', type: 'integer'},
        {name: 'price', type: 'number', format: {name: 'price', precision: 2, ledger: true}},
        {name: 'weight', type: 'number', format: {name: 'percent', precision: 1}},
        {name: 'date', type: 'date'},
        {name: 'at', type: 'datetime'},
        {name: 'open', type: 'boolean'},
        {name: 'name', type: 'string', label: 'Instrument'},
        {name: 'gross', type: 'number', format: {name: 'millions', prefix: '$', label: true}},
        {name: 'trade', type: 'date', format: {name: 'date', fmt: 'MMM D, YYYY'}}
    ]);

    describe('toTableColumns', () => {
        it('gives a number or date column its format, or the default for its type', () => {
            expect([qty, price, date, ts, open].map(it => it.format)).toEqual([
                {name: 'number', precision: 0},
                {name: 'price', precision: 2, ledger: true},
                'date',
                {name: 'dateTime', fmt: 'YYYY-MM-DD HH:mm'},
                null
            ]);
        });

        it('takes the default for a format that is not valid for the type', () => {
            const columns = toTableColumns([
                {name: 'a', type: 'number', format: 'currency' as any},
                {name: 'b', type: 'number', format: 'date'},
                {name: 'c', type: 'date', format: 'millions'},
                {name: 'd', type: 'string', format: 'millions'}
            ]);
            expect(columns.map(it => it.format)).toEqual(['number', 'number', 'date', null]);
        });
    });

    describe('formatTableCell', () => {
        it('formats numbers in their column format', () => {
            expect(formatTableText(180000000, qty)).toBe('180,000,000');
            expect(formatTableText(-0.41, price)).toBe('(0.41)');
            expect(formatTableText(0.341, pct)).toBe('34.1%');
            expect(formatTableText(-4250000, gross)).toBe('-$4.25m');
            expect(formatTableText('1250', qty)).toBe('1,250');
        });

        it('shows dates and timestamps in their format, YYYY-MM-DD dates in any time zone', () => {
            expect(formatTableText('2026-09-18', date)).toBe('2026-09-18');
            expect(formatTableText('2026-09-18', trade)).toBe('Sep 18, 2026');
            expect(formatTableText(new Date(2026, 9, 9, 15, 0).getTime(), ts)).toBe(
                '2026-10-09 15:00'
            );
            expect(formatTableText('soon', date)).toBe('soon');
        });

        it('shows true as a check icon and false as nothing', () => {
            const {container} = render(fragment(formatTableCell(true, open)));
            expect(container.querySelector('svg')).toBeTruthy();
            expect(formatTableCell(false, open)).toBeNull();
        });

        it('shows an empty value as an empty cell, never "null" or "NaN"', () => {
            [null, undefined, ''].forEach(v => expect(formatTableText(v, qty)).toBe(''));
            expect(formatTableText('n/a', qty)).toBe('');
            expect(formatTableText(null, name)).toBe('');
        });

        it('exports dates in the default form of their type, whatever their format', () => {
            const [tradeSpec, tsSpec, priceSpec] = toGridColumnSpecs([trade, ts, price]);
            expect((tradeSpec.exportValue as any)('2026-09-18')).toBe('2026-09-18');
            expect((tsSpec.exportValue as any)(new Date(2026, 9, 9, 15, 0).getTime())).toBe(
                '2026-10-09 15:00'
            );
            expect(priceSpec.exportValue).toBeNull();
        });

        it('renders the full grid with the same formatter', () => {
            const [spec] = toGridColumnSpecs([price]),
                {container} = render(fragment((spec.renderer as any)(-0.41)));
            expect(container.textContent).toContain('(0.41)');
            expect(spec.align).toBe('right');
        });
    });

    describe('toTablePreview', () => {
        const frame: ChatDataFrame = {
            columns: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(it => ({
                name: it,
                type: 'string'
            })),
            rows: Array.from({length: 30}, (_, idx) => ({a: `r${idx}`, b: 'x'})),
            totalRows: 30
        };

        it('keeps the first rows and columns, and counts every row', () => {
            const preview = toTablePreview(frame, {}, {maxRows: 8, maxColumns: 6});
            expect(preview.records).toHaveLength(8);
            expect(preview.columns.map(it => it.name)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
            expect(describePreview(preview, false)).toBe('Showing 8 of 30 rows · 6 of 8 columns');
            expect(describePreview(preview, true)).toBe('8 of 30 rows · 6 of 8 cols');
        });

        it("keeps the view's column order, and never drops its first column", () => {
            const preview = toTablePreview(
                frame,
                {columns: ['h', 'a', 'b']},
                {maxRows: 8, maxColumns: 1}
            );
            expect(preview.columns.map(it => it.name)).toEqual(['h']);
        });

        it('counts the rows the view keeps, and offers no full tier when all show', () => {
            const preview = toTablePreview(
                frame,
                {sortBy: 'a|desc', top: 1},
                {maxRows: 8, maxColumns: 8}
            );
            expect(preview.hasMore).toBe(false);
            expect(describePreview(preview, false)).toBe('1 row');
        });

        it('throws for a view that names a column the frame does not have', () => {
            expect(() =>
                toTablePreview(frame, {columns: ['zz']}, {maxRows: 8, maxColumns: 6})
            ).toThrow('Invalid data view');
        });
    });
});
