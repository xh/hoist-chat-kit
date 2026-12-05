import {
    compact,
    findKey,
    isArray,
    isEmpty,
    isEqual,
    isFinite,
    isNil,
    isPlainObject,
    isString,
    map,
    maxBy,
    minBy,
    omitBy
} from 'lodash';
import type {PlainObject} from '@xh/hoist/core';
import type {
    TimeSeriesAxisSpec,
    TimeSeriesRange,
    TimeSeriesRebase,
    TimeSeriesSpec
} from '@xh/hoist/cmp/chart';
// Hoist preview APIs, used by design - see D141 in DECISIONS.md.
import {
    type TimeSeriesChartSpec,
    validateTimeSeriesChartSpec
} from '@xh/hoist/cmp/chart/impl/TimeSeriesChartSpec';
import type {ChatDataColumn, ChatDataFrame} from '../../../../genui';
import type {ChatUiTimeSeriesChartSpecProps, ChatUiTimeSeriesRange} from '../ChatUiTimeSeriesChart';
import {toTimestamp} from './ChatUiChartData';
import {
    type ChatUiChartFrameFields,
    findChartColumnProblems,
    findInlineRowsProblem,
    findRepeatedKeyProblems,
    getChartFrameFields,
    getSeriesColumnChecks,
    isScaled,
    TIME_TYPES,
    toAxisFormatRef,
    toChartSeriesSpecs,
    toCheckFields,
    toFormatRef
} from './ChatUiChartRows';

/**
 * The range tokens a model writes, each with the Hoist range it stands for. Relative windows end
 * on the last date in the data.
 * @internal
 */
export const TIME_SERIES_RANGE_TOKENS: Record<string, TimeSeriesRange> = {
    '1m': {kind: 'relative', count: 1, unit: 'months'},
    '3m': {kind: 'relative', count: 3, unit: 'months'},
    '6m': {kind: 'relative', count: 6, unit: 'months'},
    mtd: 'mtd',
    qtd: 'qtd',
    ytd: 'ytd',
    '1y': {kind: 'relative', count: 1, unit: 'years'},
    '2y': {kind: 'relative', count: 2, unit: 'years'},
    '3y': {kind: 'relative', count: 3, unit: 'years'},
    '5y': {kind: 'relative', count: 5, unit: 'years'},
    '10y': {kind: 'relative', count: 10, unit: 'years'},
    all: 'all'
};

/**
 * The Hoist range for a range as the model writes it, or null for none. A value that is not a
 * range is none, as a bound prop may hold any value.
 * @internal
 */
export function toHoistRange(range: ChatUiTimeSeriesRange | TimeSeriesRange): TimeSeriesRange {
    if (isString(range)) return TIME_SERIES_RANGE_TOKENS[range] ?? null;
    if (!isPlainObject(range)) return null;
    if ('kind' in range) return range as TimeSeriesRange;
    const {start, end} = range as {start: string; end: string};
    if (!isDateText(start) || !isDateText(end)) return null;
    return DATE_RE.test(start) && DATE_RE.test(end)
        ? {kind: 'custom', start, end}
        : {kind: 'window', start, end};
}

/** True if two Hoist ranges show the same data. None and `all` both show all of it. @internal */
export function isSameRange(a: TimeSeriesRange, b: TimeSeriesRange): boolean {
    return isEqual(a ?? 'all', b ?? 'all');
}

/** The rebase mode of a prop, or null for none - as a bound prop may hold any value. @internal */
export function toRebase(rebase: unknown): TimeSeriesRebase {
    return rebase === 'percent' || rebase === 'index100' ? rebase : null;
}

/**
 * A Hoist range as the model writes it: a token where one matches, else `{start, end}` for an
 * exact window, else the Hoist range as it is. Null, all data, is `all`.
 * @internal
 */
export function fromHoistRange(range: TimeSeriesRange): ChatUiTimeSeriesRange | TimeSeriesRange {
    if (isNil(range)) return 'all';
    const token = findKey(TIME_SERIES_RANGE_TOKENS, it => isEqual(it, range));
    if (token) return token;
    if (isPlainObject(range)) {
        const {kind, start, end} = range as PlainObject;
        if (kind === 'custom' || kind === 'window') return {start, end};
    }
    return range;
}

/**
 * The series of the props as Hoist series specs. A column name is a series of that column. Each
 * series gets an id from its field, and its `splitBy` if any, made unique.
 * @internal
 */
export function toSeriesSpecs(series: ChatUiTimeSeriesChartSpecProps['series']): TimeSeriesSpec[] {
    return toChartSeriesSpecs<TimeSeriesSpec>(series, SERIES_KEYS);
}

/**
 * The Hoist definition of a chart from its props. The card draws no navigator or range buttons.
 * The expanded chart shows both, with the range buttons that fit the span of its data.
 * @internal
 */
export function toTimeSeriesSpec(
    props: Partial<ChatUiTimeSeriesChartSpecProps>,
    opts: {isExpanded?: boolean; frame?: ChatDataFrame} = {}
): TimeSeriesChartSpec {
    const {isExpanded = false, frame = null} = opts,
        {timeField, series, rebase, range, panes, valueLines, timeBands, timeMarkers} = props;
    return omitBy(
        {
            timeField,
            series: toSeriesSpecs(series),
            panes,
            axes: toAxisSpecs(props),
            rebase: toRebase(rebase),
            range: toHoistRange(range),
            rangePresets: isExpanded
                ? getRangePresets(frame, timeField).map(it => toHoistRange(it))
                : null,
            showNavigator: isExpanded,
            valueLines,
            timeBands,
            timeMarkers
        },
        isNil
    ) as unknown as TimeSeriesChartSpec;
}

/**
 * The range buttons of an expanded chart: each relative window shorter than the span of the
 * data, then `ytd` and `all`. All of them with no data to measure.
 * @internal
 */
export function getRangePresets(frame: ChatDataFrame, timeField: string): string[] {
    const times = frame && timeField ? map(frame.rows, timeField).filter(isFinite) : [],
        span = isEmpty(times) ? Infinity : maxBy(times) - minBy(times);
    return RANGE_PRESETS.filter(it => PRESET_SPANS[it] == null || PRESET_SPANS[it] < span);
}

/**
 * How a time series chart reads rows passed inline: the time column, the series and their
 * splits, and the filter. Split values keep the text the model wrote.
 * @internal
 */
export function getTimeSeriesFrameFields(
    props: Partial<ChatUiTimeSeriesChartSpecProps>
): ChatUiChartFrameFields {
    return getChartFrameFields(props.timeField, props.series, props.filter, {isTimeKey: true});
}

/**
 * Problems with props that show only against the data: a column that the data does not have, a
 * time column that holds no dates, or a series of values that are not numbers. Then any problem
 * that Hoist's own check finds with the columns' types.
 * @internal
 */
export function findTimeSeriesDataProblems(
    props: Partial<ChatUiTimeSeriesChartSpecProps>,
    columns: ChatDataColumn[]
): string[] {
    const ret = findChartColumnProblems(
        [
            {name: props.timeField, path: 'timeField', types: TIME_TYPES, noun: 'a date'},
            ...getSeriesColumnChecks(props.series)
        ],
        props.filter,
        columns
    );
    if (!isEmpty(ret)) return ret;
    return validateTimeSeriesChartSpec(toTimeSeriesSpec(props), {
        fields: toCheckFields(columns),
        allowHighchartsConfig: false
    });
}

/**
 * Problems with the rows that pass the filter that would draw a wrong chart: a time that two rows
 * of one series repeat, each with a value, which Hoist would draw as a jagged line.
 * @internal
 */
export function findTimeSeriesRowProblems(
    props: Partial<ChatUiTimeSeriesChartSpecProps>,
    frame: ChatDataFrame
): string[] {
    return findRepeatedKeyProblems(frame, props.timeField, props.series, 'time');
}

/**
 * Checks on complete props that the schema cannot express, and that need no data: rows passed
 * inline with too many fields, Hoist's own check of the definition, a series split by its own
 * field, and a window that ends before it starts.
 * @internal
 */
export function validateTimeSeriesChartProps(props: ChatUiTimeSeriesChartSpecProps): string[] {
    const ret: string[] = compact([findInlineRowsProblem(props.data as PlainObject[])]);
    (props.series ?? []).forEach((it, idx) => {
        if (!isString(it) && it?.splitBy && it.splitBy === it.field) {
            ret.push(`series[${idx}].splitBy: must not be the series' own field`);
        }
    });
    const {range} = props;
    if (
        isPlainObject(range) &&
        isBackwards((range as PlainObject).start, (range as PlainObject).end)
    ) {
        ret.push('range: ends before it starts');
    }
    (props.timeBands ?? []).forEach((it, idx) => {
        if (isBackwards(it?.from, it?.to)) ret.push(`timeBands[${idx}]: ends before it starts`);
    });
    if (isString(range) && !TIME_SERIES_RANGE_TOKENS[range]) {
        ret.push(`range: unknown range '${range}'`);
    }
    return [...ret, ...validateTimeSeriesChartSpec(toTimeSeriesSpec(props), NO_HIGHCHARTS)];
}

//------------------
// Implementation
//------------------
// The model writes no Highcharts options, so a definition that holds any has a problem.
const NO_HIGHCHARTS = {allowHighchartsConfig: false},
    DATE_RE = /^\d{4}-\d{2}-\d{2}$/,
    // The id Hoist gives the one pane of a chart that declares none.
    DEFAULT_PANE_ID = 'main',
    SERIES_KEYS = [
        'name',
        'type',
        'field',
        'splitBy',
        'pane',
        'axis',
        'color',
        'colorBy',
        'dashStyle',
        'excludeFromRebase'
    ],
    // Range buttons of the expanded chart, each kept only if the data spans longer.
    RANGE_PRESETS = ['1m', '3m', '6m', 'ytd', '1y', '3y', '5y', 'all'],
    DAY_MS = 24 * 60 * 60 * 1000,
    PRESET_SPANS: Record<string, number> = {
        '1m': 31 * DAY_MS,
        '3m': 92 * DAY_MS,
        '6m': 183 * DAY_MS,
        '1y': 366 * DAY_MS,
        '3y': 3 * 366 * DAY_MS,
        '5y': 5 * 366 * DAY_MS
    };

// The value axes with their formats - see `toAxisFormatRef()`. Units scale every axis that is
// not `percent`: the axis' own units, else the chart's. Hoist adds an axis for each pane with
// none, which is declared here to give it the chart's units.
function toAxisSpecs(props: Partial<ChatUiTimeSeriesChartSpecProps>): TimeSeriesAxisSpec[] {
    const {axes, panes, units} = props,
        declared = (isArray(axes) ? axes : []).filter(isPlainObject).map(
            ({format, decimals, units: axisUnits, ...rest}) =>
                omitBy(
                    {
                        ...rest,
                        format: toAxisFormatRef({format, decimals, units: axisUnits}, units)
                    },
                    isNil
                ) as TimeSeriesAxisSpec
        );
    if (!isScaled(units)) return isEmpty(declared) ? null : declared;

    const paneIds = isEmpty(panes) ? [DEFAULT_PANE_ID] : panes.map(it => it.id),
        withAxis = declared.map(it => (paneIds.includes(it.pane) ? it.pane : paneIds[0])),
        added = paneIds
            .filter(id => !withAxis.includes(id))
            .map(
                id =>
                    omitBy(
                        {
                            id,
                            pane: isEmpty(panes) ? null : id,
                            format: toFormatRef('number', null, units)
                        },
                        isNil
                    ) as TimeSeriesAxisSpec
            );
    return [...declared, ...added];
}

function isDateText(value: unknown): boolean {
    return isString(value) && toTimestamp(value) != null;
}

function isBackwards(start: unknown, end: unknown): boolean {
    const from = isString(start) ? toTimestamp(start) : null,
        to = isString(end) ? toTimestamp(end) : null;
    return from != null && to != null && from > to;
}
