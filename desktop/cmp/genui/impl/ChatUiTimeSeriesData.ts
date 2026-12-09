import {
    compact,
    findKey,
    isArray,
    isBoolean,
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
import {
    resolveSeriesAxis,
    resolveTimeSeriesLayout
} from '@xh/hoist/cmp/chart/impl/TimeSeriesOptions';
import type {ChatDataColumn, ChatDataFrame} from '../../../../genui';
import {getOwn} from '../../../../impl/LangUtils';
import type {ChatUiTimeSeriesChartSpecProps, ChatUiTimeSeriesRange} from '../ChatUiTimeSeriesChart';
import {toTimestamp} from './ChatUiChartData';
import {
    type ChatUiChartFrameFields,
    findChartColumnProblems,
    findInlineRowsProblem,
    findRepeatedKeyProblems,
    getChartFrameFields,
    getColumnFormat,
    getSeriesColumnChecks,
    TIME_TYPES,
    toChartSeriesSpecs,
    toCheckFields,
    toModelLegend,
    withColumnFormats,
    withSplitSettings
} from './ChatUiChartRows';
import type {ChatUiValueColors} from '../Types';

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
    if (isString(range)) return getOwn(TIME_SERIES_RANGE_TOKENS, range) ?? null;
    if (!isPlainObject(range)) return null;
    if ('kind' in range) return range as TimeSeriesRange;
    const {start, end} = range as {start: string; end: string};
    if (!isDateText(start) || !isDateText(end)) return null;
    return DATE_RE.test(start) && DATE_RE.test(end)
        ? {kind: 'custom', start, end}
        : {kind: 'window', start, end};
}

/**
 * The range a card shows for the value of its `range` prop. Undefined is unset, and takes the
 * app's config, in Hoist's form. Any other value is set, by the model or the user, and a value
 * that is not a range shows all data.
 * @internal
 */
export function toStateRange(value: unknown, configRange: TimeSeriesRange): TimeSeriesRange {
    return value === undefined
        ? (configRange ?? null)
        : toHoistRange(value as ChatUiTimeSeriesRange);
}

/**
 * The rebase a card shows for the value of its `rebase` prop, by the rule of `toStateRange()`.
 * @internal
 */
export function toStateRebase(value: unknown, configRebase: unknown): TimeSeriesRebase {
    return toRebase(value === undefined ? configRebase : value);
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
 * The Hoist definition of a chart from its props. It holds only what the props set. The kit's
 * own choices for each tier, such as the navigator and range buttons of the expanded chart, and
 * the app's config go under it - see `getTimeSeriesKitDefaults()` and `withChartConfig()`.
 *
 * With the columns of the data, a series with no format, on an axis with none, takes its column's
 * format, and the tooltip's time takes the format of the time column. The time axis keeps Hoist's
 * labels, which change with the zoom level, as one column format cannot fit every zoom level. A
 * series split by a column of `valueColors` takes its colors.
 * @internal
 */
export function toTimeSeriesSpec(
    props: Partial<ChatUiTimeSeriesChartSpecProps>,
    opts: {
        frame?: ChatDataFrame;
        columns?: ChatDataColumn[];
        valueColors?: ChatUiValueColors;
        splitLimit?: number;
    } = {}
): TimeSeriesChartSpec {
    const {frame = null, columns = frame?.columns ?? null} = opts,
        {timeField, series, rebase, range, panes, valueLines, timeBands, timeMarkers} = props,
        ret = omitBy(
            {
                timeField,
                series: withSplitSettings(toSeriesSpecs(series), opts),
                panes,
                axes: toAxisSpecs(props),
                rebase: toRebase(rebase),
                range: toHoistRange(range),
                rangePresets: toRangePresets(props.rangePresets),
                showNavigator: isBoolean(props.showNavigator) ? props.showNavigator : null,
                rebaseFrom: props.rebaseFrom,
                collapseGaps: isBoolean(props.collapseGaps) ? props.collapseGaps : null,
                legend: toModelLegend(props.legend),
                tooltip: props.tooltip,
                crosshair: props.crosshair,
                valueLines,
                timeBands,
                timeMarkers,
                timeFormat: props.timeFormat,
                timeAxisFormat: props.timeAxisFormat,
                subtitle: props.subtitle
            },
            isNil
        ) as unknown as TimeSeriesChartSpec;
    return columns ? withTimeSeriesColumnFormats(ret, columns) : ret;
}

/**
 * The kit's own choices for a time series chart, under the app's config and the props. The card
 * is compact, with Hoist's defaults: no navigator or range buttons. The expanded chart shows the
 * navigator, and the range buttons that fit the span of its data.
 * @internal
 */
export function getTimeSeriesKitDefaults(
    tier: 'card' | 'expanded',
    frame: ChatDataFrame,
    timeField: string
): PlainObject {
    return tier === 'expanded'
        ? {
              showNavigator: true,
              rangePresets: getRangePresets(frame, timeField).map(it => toHoistRange(it))
          }
        : {};
}

/**
 * The range buttons the kit picks for an expanded chart: each relative window shorter than the
 * span of the data, then `ytd` and `all`. All of them with no data to measure.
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
    return [...ret, ...validateTimeSeriesChartSpec(toTimeSeriesSpec(props), NO_HIGHCHARTS)];
}

//------------------
// Implementation
//------------------
// The model writes no Highcharts options, so a definition that holds any has a problem.
const NO_HIGHCHARTS = {allowHighchartsConfig: false},
    DATE_RE = /^\d{4}-\d{2}-\d{2}$/,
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
        'format',
        'excludeFromRebase',
        'lineWidth',
        'hidden',
        'linkedTo'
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

// The range buttons as the model wrote them, as Hoist ranges. An empty list is no buttons. Null
// for none written, so that the app's config or the kit's choice applies.
function toRangePresets(presets: unknown): TimeSeriesRange[] {
    if (!isArray(presets)) return null;
    return presets.map(it => toHoistRange(it as ChatUiTimeSeriesRange)).filter(it => !isNil(it));
}

// The value axes as the model wrote them, each with its format as is - Hoist takes the same
// format references. Null for none, so that Hoist adds one per pane.
function toAxisSpecs(props: Partial<ChatUiTimeSeriesChartSpecProps>): TimeSeriesAxisSpec[] {
    const declared = (isArray(props.axes) ? props.axes : [])
        .filter(isPlainObject)
        .map(it => omitBy(it, isNil) as TimeSeriesAxisSpec);
    return isEmpty(declared) ? null : declared;
}

// The spec with the formats of the columns, where it sets none - see `toTimeSeriesSpec()`.
function withTimeSeriesColumnFormats(
    spec: TimeSeriesChartSpec,
    columns: ChatDataColumn[]
): TimeSeriesChartSpec {
    const layout = resolveTimeSeriesLayout(spec),
        getAxisFormat = (series: TimeSeriesSpec) =>
            layout.axes.find(it => it.id === resolveSeriesAxis(series, layout).axis)?.format;
    return omitBy(
        {
            ...spec,
            series: withColumnFormats(spec.series, columns, getAxisFormat),
            timeFormat: spec.timeFormat ?? getColumnFormat(columns, spec.timeField, 'date')
        },
        isNil
    ) as unknown as TimeSeriesChartSpec;
}

function isDateText(value: unknown): boolean {
    return isString(value) && toTimestamp(value) != null;
}

function isBackwards(start: unknown, end: unknown): boolean {
    const from = isString(start) ? toTimestamp(start) : null,
        to = isString(end) ? toTimestamp(end) : null;
    return from != null && to != null && from > to;
}
