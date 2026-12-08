import type {PlainObject} from '@xh/hoist/core';
import type {FormatRef} from '@xh/hoist/format';
import {isArray, isEmpty, isString, keyBy, pick, uniq, upperFirst} from 'lodash';
import {
    CHAT_DATA_ROW_ID,
    type ChatDataColumn,
    type ChatDataColumnType,
    type ChatDataFrame
} from './ChatData';
import {chatUiFormatSchema} from './ChatUiFormat';
import {compareValues, normalizeValue, parseSortBy} from '../impl/DataSortUtils';
import {formatError} from '../impl/SchemaUtils';
import {registerViewSchemas} from './impl/viewSchemaSupport';

/** An operator of a {@link ChatDataFilter} - a closed set, so the kit never evaluates code. */
export type ChatDataFilterOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'notNull';

/**
 * One condition of a {@link ChatDataView}. `eq` and `neq` with a null value match empty and
 * non-empty values. `in` takes a list of values. `notNull` takes no value.
 */
export interface ChatDataFilter {
    /** Name of the column to test. */
    field: string;

    /** How to test it. */
    op: ChatDataFilterOp;

    /** The value to test against - converted to the column's type, so `"2024"` matches 2024. */
    value?: any;
}

/** A column of a {@link ChatDataView}, with a label or format in place of the frame's own. */
export interface ChatDataViewColumn {
    name: string;
    label?: string;

    /** A Hoist format reference of the column's type, such as `millions` for numbers. */
    format?: FormatRef;
}

/**
 * A view over tabular data, as the model writes it for a table or a chart: which rows, in what
 * order, and which columns, with their labels and formats. Apply one with {@link applyDataView}.
 * Views over one artifact are independent, so a chart can show a different slice than a table.
 */
export interface ChatDataView {
    /** The columns to show, in order. Default all, in the frame's order. */
    columns?: (string | ChatDataViewColumn)[];

    /** The column to sort by, ascending - or descending, as `field|desc`. Default unsorted. */
    sortBy?: string;

    /** Conditions a row must all meet. Default none. */
    filter?: ChatDataFilter[];

    /** Keep the first N rows, after sorting. Default all. */
    top?: number;
}

/** The type of a {@link ChatChartView}. */
export type ChatChartType = 'line' | 'column' | 'bar' | 'area' | 'pie' | 'scatter';

/** A {@link ChatDataView} drawn as a chart: its type, the x column and the y columns. */
export interface ChatChartView extends ChatDataView {
    type: ChatChartType;

    /** The column for the x-axis, or for the slices of a pie. */
    x: string;

    /** The numeric columns to plot, one series each - unless `groupBy` is set. */
    y: string[];

    /** A column whose values each make a series of the first `y` column. */
    groupBy?: string;

    /** Stack the series - by value, or as a percent of the total. */
    stacking?: 'normal' | 'percent';

    /** Color each point of a single series by its sign. */
    colorBySign?: boolean;

    /**
     * How the values display, on the axis and in tooltips: a Hoist number format reference, such
     * as `millions`. Default the format of the first `y` column.
     */
    format?: FormatRef;
}

/** Options for {@link chatDataViewProperties} and {@link chatChartViewProperties}. */
export interface ChatDataViewPropertiesOptions {
    /**
     * The largest `top` the model may write: the most rows the component that takes the view can
     * load, such as `ChatUiGrid.defaults.maxRows`. Default 10,000.
     */
    maxTop?: number;
}

/**
 * JSON Schemas for the props of a {@link ChatDataView}, to merge into the `properties` of a
 * component that shows a table over an artifact. A column's format takes the format names
 * registered when this runs - see `chatUiFormatSchema()`. Pass `maxTop` with the row limit of the
 * component, so that the model may write any `top` the component can load.
 */
export function chatDataViewProperties(opts: ChatDataViewPropertiesOptions = {}): PlainObject {
    const {maxTop = 10_000} = opts;
    return registerViewSchemas({
        columns: {
            type: 'array',
            maxItems: 50,
            description: 'The columns to show, in order. Default all.',
            items: {
                anyOf: [
                    {type: 'string', maxLength: 100},
                    {
                        type: 'object',
                        required: ['name'],
                        additionalProperties: false,
                        properties: {
                            name: {type: 'string', maxLength: 100},
                            label: {type: 'string', maxLength: 100},
                            format: chatUiFormatSchema()
                        }
                    }
                ]
            }
        },
        ...DATA_VIEW_PROPERTIES,
        top: {
            type: 'integer',
            minimum: 1,
            maximum: maxTop,
            description: 'Keep the first N rows, after sorting.'
        }
    });
}

/**
 * JSON Schemas for the props of a {@link ChatChartView}, to merge into the `properties` of a
 * component that charts an artifact. Mark `type`, `x` and `y` required. The format takes the
 * format names registered when this runs - see `chatUiFormatSchema()`.
 */
export function chatChartViewProperties(opts: ChatDataViewPropertiesOptions = {}): PlainObject {
    return registerViewSchemas({
        ...chatDataViewProperties(opts),
        ...CHART_VIEW_PROPERTIES,
        format: chatUiFormatSchema({
            type: 'number',
            description:
                'Number format of the values, on the axis and in tooltips. ' +
                'thousands, millions and billions scale them. percent takes fractions.'
        })
    });
}

/**
 * Check that a view fits the columns of the data it applies to: that each column it names exists,
 * that each filter has the value its operator needs, and that a chart plots numeric columns.
 *
 * @returns problems in the kit's `path: message` form. Empty if the view applies.
 */
export function findDataViewProblems(
    view: ChatDataView | ChatChartView,
    columns: ChatDataColumn[]
): string[] {
    const byName = keyBy(columns, 'name'),
        ret: string[] = [],
        checkColumn = (name: string, path: string) => {
            if (!Object.hasOwn(byName, name))
                ret.push(formatError(path, `unknown column '${name}'`));
        };

    view.columns?.forEach((it, idx) => checkColumn(getViewColumnName(it), `columns[${idx}]`));
    if (view.sortBy != null) checkColumn(parseSortBy(view.sortBy).field, 'sortBy');
    view.filter?.forEach(({field, op, value}, idx) => {
        const path = `filter[${idx}]`;
        checkColumn(field, `${path}.field`);
        if (op === 'in' && !isArray(value)) {
            ret.push(
                formatError(
                    `${path}.value`,
                    `filter on column '${field}' needs a list of values for 'in'`
                )
            );
        } else if (RANGE_OPS.includes(op) && value == null) {
            ret.push(
                formatError(
                    `${path}.value`,
                    `filter on column '${field}' needs a value for '${op}'`
                )
            );
        }
    });

    if (isChartView(view)) {
        checkColumn(view.x, 'x');
        view.y.forEach((name, idx) => {
            const path = `y[${idx}]`;
            checkColumn(name, path);
            if (byName[name] && !isNumericType(byName[name].type)) {
                ret.push(formatError(path, `column '${name}' is not numeric`));
            }
        });
        if (view.groupBy != null) checkColumn(view.groupBy, 'groupBy');
    }
    return ret;
}

/**
 * The message for a view that does not fit its data, from {@link findDataViewProblems}, for the
 * user and the model alike: "Column 'region' is not numeric." It drops the paths, which mean
 * nothing to a user. The column names say what to fix.
 */
export function describeDataViewProblems(problems: string[]): string {
    return uniq(problems.map(it => upperFirst(it.replace(PATH_RE, '')) + '.')).join(' ');
}

/**
 * Apply a view to a frame: filter, then sort, then keep the top rows, then select the columns,
 * with their labels and formats. A pure function - the frame is left as it was.
 *
 * A view sees only the rows of the frame it is given. Apply it to a complete frame - one that
 * holds all of the artifact's rows - or the filter, the sort and `top` work on a part of the
 * data, and `totalRows` counts only that part.
 *
 * @returns a new frame. Its `totalRows` counts the rows that pass the filter, before `top`.
 * @throws if the view does not fit the frame - see {@link findDataViewProblems}.
 */
export function applyDataView(
    frame: ChatDataFrame,
    view: ChatDataView | ChatChartView
): ChatDataFrame {
    const problems = findDataViewProblems(view, frame.columns);
    if (!isEmpty(problems)) throw new Error(`Invalid data view: ${problems.join('; ')}`);

    const byName = keyBy(frame.columns, 'name');

    let rows = frame.rows.filter(row =>
        (view.filter ?? []).every(it => matchesFilter(row[it.field], it, byName[it.field].type))
    );
    const totalRows = rows.length;

    if (view.sortBy != null) {
        const {field, isDesc} = parseSortBy(view.sortBy),
            {type} = byName[field];
        rows = [...rows].sort((a, b) => compareValues(a[field], b[field], type, isDesc));
    }
    if (view.top != null) rows = rows.slice(0, view.top);

    let columns = frame.columns;

    if (view.columns) {
        const selected = view.columns.map(it => {
                const column = columns.find(col => col.name === getViewColumnName(it));
                return isString(it) ? column : {...column, ...pick(it, ['label', 'format'])};
            }),
            required = isChartView(view) ? uniq([view.x, ...view.y, view.groupBy]) : [];
        required.forEach(name => {
            if (name != null && !selected.some(it => it.name === name)) {
                selected.push(columns.find(col => col.name === name));
            }
        });
        const fields = [...selected.map(it => it.name), CHAT_DATA_ROW_ID];
        columns = selected;
        rows = rows.map(row => pick(row, fields));
    }

    return {columns, rows, totalRows};
}

//------------------
// Implementation
//------------------
const DATA_VIEW_PROPERTIES: PlainObject = {
    sortBy: {
        type: 'string',
        maxLength: 110,
        pattern: '^[^|]+(\\|(asc|desc))?$',
        description: "A column to sort by - 'field' ascending, or 'field|desc'."
    },
    filter: {
        type: 'array',
        maxItems: 10,
        description: 'Conditions a row must all meet.',
        items: {
            type: 'object',
            required: ['field', 'op'],
            additionalProperties: false,
            properties: {
                field: {type: 'string', maxLength: 100},
                op: {enum: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'in', 'notNull']},
                value: {
                    type: ['string', 'number', 'boolean', 'null', 'array'],
                    maxItems: 100,
                    items: {type: ['string', 'number', 'boolean', 'null']},
                    description: "A list of values for 'in'. None for 'notNull'."
                }
            }
        }
    }
};

const CHART_VIEW_PROPERTIES: PlainObject = {
    type: {enum: ['line', 'column', 'bar', 'area', 'pie', 'scatter']},
    x: {type: 'string', maxLength: 100, description: 'The column for the x-axis.'},
    y: {
        type: 'array',
        minItems: 1,
        maxItems: 10,
        items: {type: 'string', maxLength: 100},
        description: 'The numeric columns to plot, one series each.'
    },
    groupBy: {
        type: 'string',
        maxLength: 100,
        description: 'A column whose values each make a series of the first y column.'
    },
    stacking: {enum: ['normal', 'percent']},
    colorBySign: {type: 'boolean', description: 'Color a single series by the sign of each point.'}
};

const RANGE_OPS: ChatDataFilterOp[] = ['gt', 'gte', 'lt', 'lte'];

// The path that leads a problem from findDataViewProblems(), such as 'filter[0].field: '.
const PATH_RE = /^[\w.[\]]+: /;

function isChartView(view: ChatDataView): view is ChatChartView {
    return isArray((view as ChatChartView).y);
}

function getViewColumnName(column: string | ChatDataViewColumn): string {
    return isString(column) ? column : column?.name;
}

function isNumericType(type: ChatDataColumnType): boolean {
    return type === 'number' || type === 'integer';
}

function matchesFilter(value: unknown, filter: ChatDataFilter, type: ChatDataColumnType): boolean {
    const actual = normalizeValue(value, type),
        expected = filter.op === 'in' ? null : normalizeValue(filter.value, type);

    switch (filter.op) {
        case 'eq':
            return actual === expected;
        case 'neq':
            return actual !== expected;
        case 'in':
            return (filter.value as unknown[]).some(it => actual === normalizeValue(it, type));
        case 'notNull':
            return actual != null;
        default: {
            if (actual == null || expected == null || typeof actual !== typeof expected) {
                return false;
            }
            const cmp = actual < expected ? -1 : actual > expected ? 1 : 0;
            return {gt: cmp > 0, gte: cmp >= 0, lt: cmp < 0, lte: cmp <= 0}[filter.op];
        }
    }
}
