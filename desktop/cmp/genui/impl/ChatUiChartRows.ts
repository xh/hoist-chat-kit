import {
    compact,
    every,
    find,
    isArray,
    isEmpty,
    isFinite,
    isNil,
    isPlainObject,
    isString,
    keyBy,
    omitBy,
    pick,
    uniq,
    without
} from 'lodash';
import type {ChartColor, ChartSplitCounts} from '@xh/hoist/cmp/chart';
import type {PlainObject} from '@xh/hoist/core';
import {Highcharts} from '@xh/hoist/kit/highcharts';
import {throwIf} from '@xh/hoist/utils/js';
import type {StoreConfig} from '@xh/hoist/data';
import {LocalDate} from '@xh/hoist/utils/datetime';
import {CHAT_UI_CHART_DEFAULTS} from './ChatUiDefaults';
import {
    applyDataView,
    CHAT_DATA_ROW_ID,
    type ChatDataColumn,
    type ChatDataColumnType,
    type ChatDataFilter,
    type ChatDataFrame,
    chatUiFormatSchema,
    findDataViewProblems
} from '../../../../genui';
import type {ChatUiValueColors} from '../Types';
import type {FormatRef} from '@xh/hoist/format';
import {toValidFormat} from '../../../../genui/impl/formatSupport';
import {toTimestamp} from './ChatUiChartData';

// Rows, schemas and formats shared by the chart components over Hoist's declarative chart models:
// `timeSeriesChart` and `categoryChart`. Each takes an artifact id or rows inline, series in the
// same shorthand, value axes and series with Hoist format references, and a filter.

//------------------
// Schemas
//------------------
/** @internal */
export const CHART_ID_SCHEMA = {type: 'string', minLength: 1, maxLength: 40, pattern: '^[^|]+$'},
    /** @internal */
    CHART_LABEL_SCHEMA = {type: 'string', maxLength: 60},
    /** @internal */
    CHART_FIELD_SCHEMA = {type: 'string', minLength: 1, maxLength: 100},
    /** A pattern, not an enum, to keep the prompt short. The series description lists them. @internal */
    CHART_COLOR_SCHEMA = {
        type: 'string',
        pattern: '^(positive|negative|neutral|series([1-9]|10))$'
    },
    /** Reference lines take a value color, or the neutral default. @internal */
    CHART_VALUE_COLOR_SCHEMA = {enum: ['positive', 'negative', 'neutral']},
    /** @internal */
    CHART_DASH_SCHEMA = {enum: ['solid', 'dash', 'dot']},
    /** @internal */
    CHART_SERIES_DESCRIPTION =
        'A numeric column, or {field, ...}. splitBy makes a series per value of a column. ' +
        'colorBy "sign" colors values by sign, as for P&L. Colors: positive, negative, neutral, ' +
        'series1 to series10.',
    /** @internal */
    CHART_LEGEND_SCHEMA = {
        type: 'object',
        additionalProperties: false,
        description: 'Default shown for two or more series, at the bottom. A position shows it.',
        properties: {
            enabled: {type: 'boolean'},
            position: {enum: ['top', 'bottom', 'left', 'right']}
        }
    },
    /** @internal */
    CHART_TOOLTIP_SCHEMA = {
        type: 'object',
        additionalProperties: false,
        description: '"shared" (default) shows every series at the point, "single" one.',
        properties: {enabled: {type: 'boolean'}, mode: {enum: ['shared', 'single']}}
    },
    /** The keys a series takes in every chart, for how it shows. @internal */
    CHART_SERIES_DISPLAY_PROPERTIES = {
        id: {
            ...CHART_ID_SCHEMA,
            description: 'Unique id, for linkedTo. Default the field.'
        },
        lineWidth: {type: 'number', minimum: 0, maximum: 10},
        hidden: {type: 'boolean', description: 'True to hide it until the user shows it.'},
        linkedTo: {
            ...CHART_ID_SCHEMA,
            description: 'Id of a series to show and hide with, with no legend item of its own.'
        }
    },
    /** @internal */
    CHART_VALUE_LINES_SCHEMA = {
        type: 'array',
        maxItems: 10,
        description: 'Horizontal lines, such as a limit.',
        items: {
            type: 'object',
            required: ['value'],
            additionalProperties: false,
            properties: {
                value: {type: 'number'},
                axis: CHART_ID_SCHEMA,
                label: CHART_LABEL_SCHEMA,
                color: CHART_VALUE_COLOR_SCHEMA,
                dashStyle: CHART_DASH_SCHEMA
            }
        }
    };

/**
 * The format of a series, for its values in tooltips. It takes the format names registered when
 * this runs.
 * @internal
 */
export function chartSeriesFormatSchema(): PlainObject {
    return chatUiFormatSchema({
        type: 'number',
        description:
            'Number format of the values in tooltips. Default the format of the axis, else of ' +
            'the column.'
    });
}

/**
 * The keys of a value axis after its `id`, `pane` and `side`: its title, its format and its
 * range. The format takes the format names registered when this runs.
 * @internal
 */
export function chartAxisProperties(): PlainObject {
    return {
        title: CHART_LABEL_SCHEMA,
        format: chatUiFormatSchema({
            type: 'number',
            description:
                'Number format of the axis and its series: a name, or {name, ...options}. ' +
                'thousands, millions and billions scale the values. percent takes fractions.'
        }),
        min: {type: 'number'},
        max: {type: 'number'}
    };
}

/**
 * The schema of a `data` prop: an artifact id, or rows. It names no cap, as the cap depends on how
 * the model delivers the chart: rows of a query result in OpenUI, which its prompt states, and
 * few rows written out in other modes. See `rowProps` in the genui README.
 * @internal
 */
export const CHART_DATA_SCHEMA = {
    description: 'A result id, or rows that hold only the fields the chart uses.',
    anyOf: [
        {type: 'string', minLength: 1, maxLength: 200},
        {type: 'array', items: {type: 'object'}}
    ]
};

//------------------
// Columns and rows
//------------------
/**
 * Most distinct fields that rows passed inline may hold. Each row of the frame holds every
 * field, so wide rows cost more than they show.
 * @internal
 */
export const MAX_INLINE_FIELDS = 50;

/** @internal */
export const TIME_TYPES: ChatDataColumnType[] = ['date', 'datetime'],
    /** @internal */
    NUMBER_TYPES: ChatDataColumnType[] = ['number', 'integer'];

/** A column that props name, with the types it must have, for {@link findChartColumnProblems}. */
export interface ChatUiChartColumnCheck {
    name: string;
    path: string;
    /** The types the column may have, or null for any. */
    types?: ChatDataColumnType[];
    /** What the column must be, as in `column 'x' is not <noun>`. */
    noun?: string;
}

/**
 * The first problem with rows passed inline that makes them too costly to chart: more than
 * {@link MAX_INLINE_FIELDS} distinct fields. Null if there is none. Stops counting at the cap.
 * @internal
 */
export function findInlineRowsProblem(rows: unknown[], path: string = 'data'): string {
    if (!isArray(rows)) return null;
    const names = new Set<string>();
    for (const row of rows) {
        if (!isPlainObject(row)) continue;
        for (const name of Object.keys(row)) {
            names.add(name);
            if (names.size > MAX_INLINE_FIELDS) {
                return (
                    `${path}: rows hold more than ${MAX_INLINE_FIELDS} distinct fields - pass ` +
                    'only the fields the chart uses'
                );
            }
        }
    }
    return null;
}

/**
 * How a chart reads rows passed inline: the fields it reads, and which of them it reads as
 * numbers or dates. Every other field keeps its values as written, so that a code such as
 * `00123` stays a label.
 * @internal
 */
export interface ChatUiChartFrameFields {
    /** The fields the chart reads, in order. Null for every field of the rows. */
    fields?: string[];

    /** Fields whose numeric strings read as numbers: the values of the series. */
    numberFields?: string[];

    /** Fields whose ISO date and date-time strings read as dates and times. */
    dateFields?: string[];

    /**
     * The time field, whose numeric strings read as numbers, and whose numbers read as times if
     * they are epoch ms.
     */
    epochField?: string;
}

/**
 * Columns and rows for rows the model passed inline, such as the result of a `Query()`, with the
 * given fields only. A column of numbers is a `number`, and so is one of numeric strings in
 * `numberFields`. In `dateFields`, a column of `YYYY-MM-DD` strings is a `date`, and one of ISO
 * date-times a `datetime`, both as epoch ms - a date at local midnight. `epochField`, if it holds
 * epoch ms, is a `datetime`. Any other column keeps its values as written. Each row gets an id. A
 * field that no row holds has no column.
 * @internal
 */
export function inferChartFrame(
    rows: PlainObject[],
    opts: ChatUiChartFrameFields = {}
): ChatDataFrame {
    const {fields = null, numberFields = [], dateFields = [], epochField = null} = opts,
        objects = (isArray(rows) ? rows : []).filter(isPlainObject),
        names = (fields ?? uniq(objects.flatMap(it => Object.keys(it)))).filter(
            name => name !== CHAT_DATA_ROW_ID && objects.some(it => Object.hasOwn(it, name))
        ),
        columns: ChatDataColumn[] = names.map(name => {
            const values = objects.map(it => it[name]),
                isEpochField = name === epochField,
                type = inferType(values, {
                    numbers: isEpochField || numberFields.includes(name),
                    dates: isEpochField || dateFields.includes(name)
                }),
                isEpoch =
                    isEpochField &&
                    type === 'number' &&
                    every(values, it => it == null || it === '' || Number(it) >= MIN_EPOCH_MS);
            return {name, type: isEpoch ? 'datetime' : type};
        }),
        byName = keyBy(columns, 'name');

    return {
        columns,
        rows: objects.map((row, idx) => {
            const ret: PlainObject = {[CHAT_DATA_ROW_ID]: idx};
            names.forEach(name => (ret[name] = convert(row[name], byName[name].type)));
            return ret;
        }),
        totalRows: objects.length
    };
}

/**
 * A frame with the values of its date and time columns as epoch ms, as the chart reads them: a
 * `YYYY-MM-DD` date at local midnight, as for rows passed inline. The same frame if it needs no
 * change.
 * @internal
 */
export function toEpochFrame(frame: ChatDataFrame): ChatDataFrame {
    const names = frame.columns.filter(it => TIME_TYPES.includes(it.type)).map(it => it.name),
        needsChange = frame.rows.some(row => names.some(name => isString(row[name])));
    if (!needsChange) return frame;
    return {
        ...frame,
        rows: frame.rows.map(row => {
            const ret = {...row};
            names.forEach(name => {
                if (isString(ret[name])) ret[name] = toTimestamp(ret[name]);
            });
            return ret;
        })
    };
}

/**
 * Problems with the values of the rows: a date or time that cannot be read, such as
 * `2024-02-30`, named by its column with an example. Reads the rows as given, before they are
 * converted to epoch ms.
 * @internal
 */
export function findDateValueProblems(rows: PlainObject[], frame: ChatDataFrame): string[] {
    return frame.columns
        .filter(it => TIME_TYPES.includes(it.type))
        .flatMap(({name}) => {
            const bad = find(
                rows,
                row => isString(row?.[name]) && row[name] !== '' && toTimestamp(row[name]) == null
            );
            return bad ? [`column '${name}' holds an invalid date, such as '${bad[name]}'`] : [];
        });
}

/**
 * Problems with the columns that props name: a column the data does not have, or one of the
 * wrong type. Then any problem with the filter.
 * @internal
 */
export function findChartColumnProblems(
    checks: ChatUiChartColumnCheck[],
    filter: ChatDataFilter[],
    columns: ChatDataColumn[]
): string[] {
    const byName = keyBy(columns, 'name'),
        ret: string[] = [];
    checks.forEach(({name, path, types, noun}) => {
        const column = byName[name];
        if (!column) {
            ret.push(`${path}: unknown column '${name}'`);
        } else if (types && !types.includes(column.type)) {
            ret.push(`${path}: column '${name}' is not ${noun}`);
        }
    });
    if (filter) ret.push(...findDataViewProblems({filter}, columns));
    return ret;
}

/**
 * The checks of the columns that the series name: a numeric `field`, a `splitBy`, and the
 * columns of any of `extraKeys`, of any type.
 * @internal
 */
export function getSeriesColumnChecks(
    series: unknown[],
    extraKeys: string[] = []
): ChatUiChartColumnCheck[] {
    return (isArray(series) ? series : []).flatMap((it, idx) => {
        const spec = isString(it) ? {field: it} : it;
        if (!isPlainObject(spec)) return [];
        const s = spec as PlainObject;
        return [
            {
                name: s.field,
                path: isString(it) ? `series[${idx}]` : `series[${idx}].field`,
                types: NUMBER_TYPES,
                noun: 'numeric'
            },
            ...['splitBy', ...extraKeys]
                .filter(key => s[key])
                .map(key => ({name: s[key], path: `series[${idx}].${key}`}))
        ];
    });
}

/**
 * How a chart reads rows passed inline - see {@link ChatUiChartFrameFields}. It reads its key
 * column, the columns its series name under `field`, `splitBy` and any of `extraKeys`, and the
 * filter's. Numeric strings read as numbers only in a series' `field`, and in a time key. Dates
 * read as dates only in the key column and in columns that only the filter reads. A `splitBy` or
 * other label column keeps its values as written.
 * @internal
 */
export function getChartFrameFields(
    keyField: string,
    series: unknown[],
    filter: ChatDataFilter[],
    opts: {isTimeKey?: boolean; extraKeys?: string[]} = {}
): ChatUiChartFrameFields {
    const {isTimeKey = false, extraKeys = []} = opts,
        specs = (isArray(series) ? series : [])
            .map(it => (isString(it) ? {field: it} : it))
            .filter(isPlainObject) as PlainObject[],
        valueFields = specs.map(it => it.field).filter(isString),
        labelFields = specs
            .flatMap(it => ['splitBy', ...extraKeys].map(key => it[key]))
            .filter(isString),
        filterFields = (isArray(filter) ? filter : []).map(it => it?.field).filter(isString),
        key = isString(keyField) ? [keyField] : [];
    return {
        fields: uniq([
            ...key,
            ...specs.flatMap(it =>
                ['field', 'splitBy', ...extraKeys].map(k => it[k]).filter(isString)
            ),
            ...filterFields
        ]),
        numberFields: uniq(valueFields),
        dateFields: without(uniq([...key, ...filterFields]), ...valueFields, ...labelFields),
        epochField: isTimeKey ? (key[0] ?? null) : null
    };
}

/**
 * Problems with rows that would draw a chart that looks right and is wrong: a key, such as a
 * category or a time, that two rows of one series hold, each with a value. Hoist keeps one point
 * per category, the last, and draws repeated times as a jagged line. So rows that hold one value
 * per sector and fund, charted by sector, would show one fund's value as the sector's. A split
 * series is checked per split value. Reads the rows that pass the filter.
 *
 * Hoist keys a category on its label. With `labelKey`, two dates that show the same label, as a
 * date format without the year would, are the same category too.
 * @internal
 */
export function findRepeatedKeyProblems(
    frame: ChatDataFrame,
    keyField: string,
    series: unknown[],
    noun: 'category' | 'time',
    labelKey: (key: unknown) => string = null
): string[] {
    const keyType = find(frame.columns, {name: keyField})?.type;
    return toSeriesShapes(series).flatMap(({field, splitBy, idx}) => {
        // The first key of each id, by id.
        const seen = new Map<string, unknown>();
        for (const row of frame.rows) {
            const key = row[keyField];
            if (!isFinite(row[field]) || key == null || key === '') continue;
            const split = splitBy ? toLabel(row[splitBy]) : '',
                id = `${split}|${labelKey ? labelKey(key) : key}`;
            if (!seen.has(id)) {
                seen.set(id, key);
                continue;
            }
            const first = seen.get(id),
                where = splitBy ? ` for ${splitBy} '${split}'` : '';
            // Keys that differ but print the same, such as 2024 and '2024', are repeats.
            if (labelKey && first !== key) {
                return [
                    `series[${idx}]: dates '${formatKey(first, keyType)}' and ` +
                        `'${formatKey(key, keyType)}' both show as ${noun} '${labelKey(key)}'` +
                        `${where} - use a ${noun}Format that keeps them apart`
                ];
            }
            const fix = splitBy ? 'aggregate them first' : 'aggregate them first, or set splitBy';
            return [
                `series[${idx}]: rows repeat ${noun} '${formatKey(key, keyType)}'${where} - ${fix}`
            ];
        }
        return [];
    });
}

/**
 * Notes on split series that the chart draws in part, as in `fund has 25 values - showing the
 * first 20`, from the counts the Hoist chart model keeps. Empty with no model.
 * @internal
 */
export function getSplitNotes(model: {
    series: {id?: string; splitBy?: string}[];
    splitCounts: Record<string, ChartSplitCounts>;
}): string[] {
    if (!model) return [];
    const {splitCounts} = model,
        notes = model.series.map(({id, splitBy}) => {
            const counts = splitBy ? splitCounts[id] : null;
            return counts && counts.valueCount > counts.seriesCount
                ? `${splitBy} has ${counts.valueCount} values - showing the first ` +
                      `${counts.seriesCount}`
                : null;
        });
    return uniq(compact(notes));
}

/**
 * The rows of a frame that pass the props' filter. A value for a date or time column is read as
 * the chart reads the column, so `2024-01-02` is local midnight, as in the rows.
 * @internal
 */
export function filterChartFrame(
    frame: ChatDataFrame,
    props: {filter?: ChatDataFilter[]}
): ChatDataFrame {
    if (isEmpty(props.filter)) return frame;
    const byName = keyBy(frame.columns, 'name'),
        filter = props.filter.map((it): ChatDataFilter => {
            if (!TIME_TYPES.includes(byName[it?.field]?.type)) return it;
            const toTime = (v: unknown) => (isString(v) ? (toTimestamp(v) ?? v) : v);
            return {...it, value: isArray(it.value) ? it.value.map(toTime) : toTime(it.value)};
        });
    return applyDataView(frame, {filter});
}

/**
 * The store of a chart over a frame: a field per column, with times as epoch ms, and each row's
 * id from {@link CHAT_DATA_ROW_ID}. `types` sets the store type of a column by name.
 * @internal
 */
export function toChartStoreConfig(
    frame: ChatDataFrame,
    types: Record<string, string> = {}
): StoreConfig {
    return {
        idSpec: CHAT_DATA_ROW_ID,
        fields: frame.columns.map(it => ({
            name: it.name,
            type: (types[it.name] ?? STORE_TYPES[it.type] ?? 'auto') as any,
            displayName: it.label ?? undefined
        })),
        data: frame.rows
    };
}

/**
 * The fields of a frame as Hoist's spec checks take them. Times are epoch ms in a frame, which
 * Hoist reads from a number field.
 * @internal
 */
export function toCheckFields(columns: ChatDataColumn[]): {name: string; type: string}[] {
    return columns.map(it => ({name: it.name, type: HOIST_TYPES[it.type] ?? 'auto'}));
}

/**
 * The legend as the model wrote it, for Hoist. A legend with a `position` and no `enabled` shows,
 * as the model placed it to see it. Hoist would show a legend only for two or more series. The
 * app's config takes no such rule, so an app-wide position leaves a chart of one series as it is.
 * @internal
 */
export function toModelLegend(legend: unknown): PlainObject {
    if (!isPlainObject(legend)) return null;
    const ret = legend as PlainObject;
    return ret.position != null && ret.enabled === undefined ? {...ret, enabled: true} : ret;
}

//------------------
// Series and formats
//------------------
/**
 * The series of the props as Hoist series specs, with the given keys. A column name is a series
 * of that column. Each series takes its own `id`, else an id from its field and its `splitBy` if
 * any, made unique.
 * @internal
 */
export function toChartSeriesSpecs<T>(series: unknown[], keys: string[]): T[] {
    const used = new Set<string>();
    return (isArray(series) ? series : []).flatMap(it => {
        const spec = (isString(it) ? {field: it} : it) as PlainObject;
        if (!isPlainObject(spec) || !isString(spec.field)) return [];
        const own = isString(spec.id) && spec.id ? spec.id : null,
            base = (own ?? (spec.splitBy ? `${spec.field}-${spec.splitBy}` : spec.field)).replace(
                /\|/g,
                '-'
            );
        let id = base;
        for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
        used.add(id);
        return [
            {
                id,
                ...omitBy(pick(spec, keys), isNil)
            } as T
        ];
    });
}

/**
 * The series types of `types` that a spec offers the model: those in `allowed`, the app's own
 * list, if given. Else those that Highcharts can draw, as a bubble or a waterfall needs the
 * `highcharts-more` module. With no Highcharts installed, as in a build script or a test, every
 * type, so that a catalog export matches a browser with every module.
 *
 * @throws if `allowed` names none of `types` - a mistake in the spec's setup.
 * @internal
 */
export function getOfferedSeriesTypes<T extends string>(
    types: readonly T[],
    allowed: readonly string[],
    specName: string
): T[] {
    if (allowed) {
        const ret = types.filter(it => allowed.includes(it));
        throwIf(
            isEmpty(ret),
            `${specName}: seriesTypes must list at least one of ${types.join(', ')}.`
        );
        return ret;
    }
    const installed = Highcharts?.seriesTypes;
    return installed ? types.filter(it => !!installed[it]) : [...types];
}

/**
 * The format of a column, if it is valid for the type, else null.
 * @internal
 */
export function getColumnFormat(
    columns: ChatDataColumn[],
    field: string,
    type: 'number' | 'date'
): FormatRef {
    return toValidFormat(find(columns, {name: field})?.format, type, null);
}

/**
 * Series with the format of their column, where neither the series nor its axis sets one. So a
 * chart shows the formats that a table of the same result shows, and the model's own format wins.
 * @internal
 */
export function withColumnFormats<S extends {field?: string; format?: unknown}>(
    series: S[],
    columns: ChatDataColumn[],
    getAxisFormat: (series: S) => unknown
): S[] {
    if (!isArray(series)) return series;
    return series.map(it => {
        if (it.format != null || getAxisFormat(it) != null) return it;
        const format = getColumnFormat(columns, it.field, 'number');
        return format ? {...it, format} : it;
    });
}

/**
 * Series with the app's split settings. Each split series takes `splitLimit`, default
 * `ChatUiChart.defaults.splitLimit`. A series split by a column of `valueColors` takes that
 * column's colors as its `splitColors`. A series colored by sign takes none, as Hoist colors it
 * by sign alone.
 * @internal
 */
export function withSplitSettings<S extends {splitBy?: string; colorBy?: string}>(
    series: S[],
    opts: {valueColors?: ChatUiValueColors; splitLimit?: number}
): S[] {
    if (!isArray(series)) return series;
    const {valueColors, splitLimit = CHAT_UI_CHART_DEFAULTS.splitLimit} = opts;
    return series.map(it => {
        if (!it.splitBy) return it;
        const splitColors = getValueColors(valueColors, it.splitBy);
        return splitColors && it.colorBy !== 'sign'
            ? {...it, splitLimit, splitColors}
            : {...it, splitLimit};
    });
}

/**
 * The app's colors of the values of one column, or null for none.
 * @internal
 */
export function getValueColors(
    valueColors: ChatUiValueColors,
    field: string
): Record<string, ChartColor> {
    return isString(field) &&
        valueColors &&
        Object.prototype.hasOwnProperty.call(valueColors, field)
        ? valueColors[field]
        : null;
}

//------------------
// Implementation
//------------------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/,
    DATETIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/,
    // Epoch ms from March 1973 on - well past any year written as a plain number.
    MIN_EPOCH_MS = 1e11,
    HOIST_TYPES: Partial<Record<ChatDataColumnType, string>> = {
        number: 'number',
        integer: 'int',
        date: 'number',
        datetime: 'number',
        string: 'string',
        boolean: 'bool'
    },
    STORE_TYPES: Partial<Record<ChatDataColumnType, string>> = {
        number: 'number',
        integer: 'int',
        date: 'number',
        datetime: 'number'
    };

// The type of a column from its values. Numeric strings make a number only with `numbers`, and
// ISO strings a date or time only with `dates`.
function inferType(
    values: unknown[],
    opts: {numbers: boolean; dates: boolean}
): ChatDataColumnType {
    const {numbers, dates} = opts,
        present = values.filter(it => it != null && it !== '');
    if (isEmpty(present)) return 'string';
    if (every(present, it => isFinite(it) || (numbers && isString(it) && isFinite(Number(it))))) {
        return 'number';
    }
    if (dates && every(present, it => isString(it) && DATE_RE.test(it))) return 'date';
    if (
        dates &&
        every(present, it => isString(it) && DATETIME_RE.test(it) && !isNaN(Date.parse(it)))
    ) {
        return 'datetime';
    }
    if (every(present, it => typeof it === 'boolean')) return 'boolean';
    return 'string';
}

// The series of the props with their index, field and split column.
function toSeriesShapes(series: unknown[]): {idx: number; field: string; splitBy: string}[] {
    return (isArray(series) ? series : []).flatMap((it, idx) => {
        const spec = (isString(it) ? {field: it} : it) as PlainObject;
        if (!isPlainObject(spec) || !isString(spec.field)) return [];
        return [{idx, field: spec.field, splitBy: isString(spec.splitBy) ? spec.splitBy : null}];
    });
}

// A split value as text, as Hoist names its series: blank for none.
function toLabel(value: unknown): string {
    return value == null ? '' : String(value);
}

// A key of the rows as the model wrote it: a date or time column holds epoch ms.
function formatKey(value: unknown, type: ChatDataColumnType): string {
    if (!isFinite(value)) return String(value);
    if (type === 'date') return LocalDate.from(value as number).isoString;
    if (type === 'datetime') return new Date(value as number).toISOString();
    return String(value);
}

function convert(value: unknown, type: ChatDataColumnType): unknown {
    if (value == null || value === '') return null;
    switch (type) {
        case 'number':
            return Number(value);
        case 'date':
        case 'datetime':
            return isString(value) && isFinite(Number(value)) ? Number(value) : toTimestamp(value);
        default:
            return value;
    }
}
