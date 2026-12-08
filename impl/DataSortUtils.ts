import type {PlainObject} from '@xh/hoist/core';
import {castArray, isString} from 'lodash';
import type {ChatDataColumnType} from '../genui/ChatData';

/**
 * A sorter string, `field` or `field|desc`, split into its field and direction.
 * @internal
 */
export function parseSortBy(sortBy: string): {field: string; isDesc: boolean} {
    const [field, dir] = sortBy.split('|');
    return {field, isDesc: dir === 'desc'};
}

/**
 * Sorter strings in their one written form, `field|asc` or `field|desc`, so that two requests for
 * the same order match. Takes a view's single sorter, a list, or null for the result's own order.
 * @internal
 */
export function normalizeSortBy(sortBy: string | string[]): string[] {
    if (sortBy == null) return [];
    return castArray(sortBy).map(it => {
        const {field, isDesc} = parseSortBy(it);
        return `${field}|${isDesc ? 'desc' : 'asc'}`;
    });
}

/**
 * A value converted to its column's type, for comparison - or null if empty.
 * @internal
 */
export function normalizeValue(value: unknown, type: ChatDataColumnType): any {
    if (value == null || value === '') return null;
    switch (type) {
        case 'number':
        case 'integer': {
            const num = isString(value) ? Number(value) : value;
            return Number.isNaN(num) ? value : num;
        }
        case 'date':
        case 'datetime': {
            if (!isString(value)) return value;
            const ms = Date.parse(value);
            return Number.isNaN(ms) ? value : ms;
        }
        case 'boolean':
            return value === 'true' ? true : value === 'false' ? false : value;
        default:
            return value;
    }
}

/**
 * Compare two values for sorting. Empty values sort last in either direction.
 * @internal
 */
export function compareValues(
    a: unknown,
    b: unknown,
    type: ChatDataColumnType,
    isDesc: boolean
): number {
    const left = normalizeValue(a, type),
        right = normalizeValue(b, type);
    if (left == null || right == null) return left == null ? (right == null ? 0 : 1) : -1;

    const cmp =
        isString(left) && isString(right)
            ? left.localeCompare(right)
            : left < right
              ? -1
              : left > right
                ? 1
                : 0;
    return isDesc ? -cmp : cmp;
}

/**
 * Rows sorted by sorter strings, first sorter first. The sort is stable, so ties keep the order
 * the rows came in.
 * @internal
 */
export function sortRows(
    rows: PlainObject[],
    sortBy: string[],
    typeOf: (field: string) => ChatDataColumnType
): PlainObject[] {
    if (!sortBy.length) return rows;
    const sorters = sortBy.map(it => {
        const {field, isDesc} = parseSortBy(it);
        return {field, isDesc, type: typeOf(field)};
    });
    return [...rows].sort((a, b) => {
        for (const {field, isDesc, type} of sorters) {
            const cmp = compareValues(a[field], b[field], type, isDesc);
            if (cmp) return cmp;
        }
        return 0;
    });
}
