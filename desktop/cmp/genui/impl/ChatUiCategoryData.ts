import {
    compact,
    find,
    isArray,
    isEmpty,
    isFinite,
    isNil,
    isPlainObject,
    isString,
    omit,
    omitBy,
    uniq,
    without
} from 'lodash';
import type {PlainObject} from '@xh/hoist/core';
import type {
    CategoryChartType,
    CategorySeriesSpec,
    CategorySeriesType,
    ValueAxisSpec
} from '@xh/hoist/cmp/chart';
// Hoist preview APIs, used by design - see D141 in DECISIONS.md.
import {
    type CategoryChartSpec,
    validateCategoryChartSpec
} from '@xh/hoist/cmp/chart/impl/CategoryChartSpec';
import {
    categoryLabeler,
    resolveCategoryAxes,
    resolveCategorySeriesLayout
} from '@xh/hoist/cmp/chart/impl/CategoryOptions';
import type {FormatRef} from '@xh/hoist/format';
import {toValidFormat} from '../../../../genui/impl/formatSupport';
import {CATEGORY_CHART_TYPES} from '@xh/hoist/cmp/chart/impl/CategorySpecSupport';
import type {ChatDataColumn, ChatDataFrame} from '../../../../genui';
import type {ChatUiCategoryChartSpecProps, ChatUiCategorySeries} from '../ChatUiCategoryChart';
import {
    type ChatUiChartFrameFields,
    findChartColumnProblems,
    findInlineRowsProblem,
    findRepeatedKeyProblems,
    getChartFrameFields,
    getColumnFormat,
    getSeriesColumnChecks,
    getValueColors,
    TIME_TYPES,
    toChartSeriesSpecs,
    toCheckFields,
    withColumnFormats,
    toModelLegend,
    withSplitSettings
} from './ChatUiChartRows';
import type {ChatUiValueColors} from '../Types';

/** The stacking of a category chart. */
export type ChatUiCategoryStacking = 'normal' | 'percent';

/** The chart type of a prop, or null for none - as a bound prop may hold any value. @internal */
export function toChartType(type: unknown): CategoryChartType {
    return CATEGORY_CHART_TYPES.includes(type as CategoryChartType)
        ? (type as CategoryChartType)
        : null;
}

/**
 * The type that every series sets, if they all set the same valid one, else null. Such a type is the
 * chart's own: a model often repeats the chart's type on each series. The chart takes it, and the
 * series drop it, so that a change of the chart's type, as from the expanded chart's switch,
 * changes every series.
 * @internal
 */
export function getUniformSeriesType(series: unknown): CategorySeriesType {
    const types = (isArray(series) ? series : []).map(it =>
        isPlainObject(it) ? ((it as PlainObject).type ?? null) : null
    );
    // Only a valid chart type, so that a series never drops a type the chart cannot take.
    const ret = types.length && types.every(it => it === types[0]) ? toChartType(types[0]) : null;
    return ret as CategorySeriesType;
}

/**
 * True if the series set different types, or some set a type and others none: a combo, such as
 * columns with a line. A change of the chart's type then changes only the series with no type.
 * @internal
 */
export function hasMixedSeriesTypes(series: unknown): boolean {
    const list = isArray(series) ? series : [];
    return (
        !getUniformSeriesType(list) &&
        list.some(it => isPlainObject(it) && (it as PlainObject).type != null)
    );
}

/**
 * The chart's type: its `type` prop, else the type that every series sets. Null for neither, and
 * for a bound value that is not a type.
 * @internal
 */
export function getCategoryChartType(
    props: Partial<ChatUiCategoryChartSpecProps>
): CategoryChartType {
    return toChartType(props.type) ?? toChartType(getUniformSeriesType(props.series));
}

/** The stacking of a prop, or null for none - as a bound prop may hold any value. @internal */
export function toStacking(stacking: unknown): ChatUiCategoryStacking {
    return stacking === 'normal' || stacking === 'percent' ? stacking : null;
}

/**
 * The series of the props as Hoist series specs. A column name is a series of that column. Each
 * series gets an id from its field, and its `splitBy` if any, made unique. A series that does not
 * draw as a waterfall in a chart of `chartType` drops its sum fields, so that a chart switched
 * from a waterfall draws its other rows.
 * @internal
 */
export function toCategorySeriesSpecs(
    series: ChatUiCategoryChartSpecProps['series'],
    chartType: CategoryChartType = null
): CategorySeriesSpec[] {
    // A type that every series sets is the chart's own - see `getUniformSeriesType()`.
    const keys = getUniformSeriesType(series) ? without(SERIES_KEYS, 'type') : SERIES_KEYS;
    return toChartSeriesSpecs<CategorySeriesSpec>(series, keys).map(it =>
        isWaterfall(it, chartType) ? it : (omit(it, SUM_KEYS) as CategorySeriesSpec)
    );
}

/**
 * The Hoist definition of a category chart from its props. A bound `type` or `stacking` that is
 * not valid is none. It holds only what the props set - see `getCategoryKitDefaults()`.
 *
 * With the rows it draws, a series with no format, on an axis with none, takes its column's
 * format. A category column of dates takes its column's date format, if that keeps each date a
 * category of its own: Hoist keys a category on its label.
 *
 * A series split by a column of `valueColors` takes its colors. So do the slices of a pie, and the
 * columns of a chart with one column series, by its category column.
 * @internal
 */
export function toCategoryChartSpec(
    props: Partial<ChatUiCategoryChartSpecProps>,
    opts: {frame?: ChatDataFrame; valueColors?: ChatUiValueColors; splitLimit?: number} = {}
): CategoryChartSpec {
    const ret = toBaseCategoryChartSpec(props, getCategoryChartType(props), opts);
    return opts.frame ? withCategoryColumnFormats(ret, opts.frame) : ret;
}

// The spec with the formats of the columns, where it sets none - see `toCategoryChartSpec()`.
function withCategoryColumnFormats(
    spec: CategoryChartSpec,
    frame: ChatDataFrame
): CategoryChartSpec {
    const {columns} = frame,
        axes = resolveCategoryAxes(spec),
        getAxisFormat = (series: CategorySeriesSpec) => {
            const {axis} = resolveCategorySeriesLayout(series, spec, axes);
            return axes.find(it => it.id === axis)?.format;
        };
    return omitBy(
        {
            ...spec,
            series: withColumnFormats(spec.series, columns, getAxisFormat),
            categoryFormat: spec.categoryFormat ?? getKeptColumnFormat(frame, spec.categoryField)
        },
        isNil
    ) as unknown as CategoryChartSpec;
}

/**
 * True if Hoist colors this chart's categories: the slices of a pie, or the columns of a chart
 * with one series of columns or bars, with no split and not colored by sign. With more series or
 * a split, color tells the series apart. Hoist's own rule, which it does not export.
 */
function takesCategoryColors(type: CategoryChartType, series: CategorySeriesSpec[]): boolean {
    if (type === 'pie') return true;
    if (series.length !== 1) return false;
    const [it] = series,
        // A bar chart draws its series as inverted columns.
        seriesType = it.type ?? (type === 'bar' ? 'column' : (type ?? 'column'));
    return isNil(it.splitBy) && it.colorBy !== 'sign' && seriesType === 'column';
}

function toBaseCategoryChartSpec(
    props: Partial<ChatUiCategoryChartSpecProps>,
    type: CategoryChartType,
    opts: {valueColors?: ChatUiValueColors; splitLimit?: number}
): CategoryChartSpec {
    const {categoryField, valueLines} = props,
        series = toCategorySeriesSpecs(props.series, type);
    return omitBy(
        {
            categoryField,
            categoryTitle: props.categoryTitle,
            type,
            categoryColors: takesCategoryColors(type, series)
                ? getValueColors(opts.valueColors, categoryField)
                : null,
            series: withSplitSettings(series, opts),
            axes: toAxisSpecs(props),
            stacking: toStacking(props.stacking),
            valueLines,
            categoryFormat: props.categoryFormat,
            subtitle: props.subtitle,
            legend: toModelLegend(props.legend),
            tooltip: props.tooltip
        },
        isNil
    ) as unknown as CategoryChartSpec;
}

/**
 * The kit's own choices for a category chart, under the app's config and the props. The category
 * axis has no title, as its labels name the categories, and a card has little height to spare.
 * The card also cuts long category names short where the axis turns them, and keeps its legend
 * close to the plot.
 * @internal
 */
export function getCategoryKitDefaults(tier: 'card' | 'expanded'): PlainObject {
    return tier === 'card'
        ? {categoryTitle: '', highchartsConfig: CARD_HIGHCHARTS_CONFIG}
        : {categoryTitle: ''};
}

/**
 * How a category chart reads rows passed inline: the category column, the series with their
 * splits and sum fields, and the filter. A category column of ISO dates reads as dates, to label
 * each with its date. Other category and split values keep the text the model wrote.
 * @internal
 */
export function getCategoryFrameFields(
    props: Partial<ChatUiCategoryChartSpecProps>
): ChatUiChartFrameFields {
    return getChartFrameFields(props.categoryField, props.series, props.filter, {
        extraKeys: SUM_KEYS
    });
}

/**
 * Store types for a category chart's columns, by name: a category column of dates or times as
 * dates, so that the chart labels each with its date.
 * @internal
 */
export function getCategoryStoreTypes(
    columns: ChatDataColumn[],
    categoryField: string
): Record<string, string> {
    const column = find(columns, {name: categoryField});
    return column && TIME_TYPES.includes(column.type) ? {[categoryField]: 'date'} : {};
}

/**
 * Problems with props that show only against the data: a column that the data does not have, or
 * a series of values that are not numbers. Then any problem that Hoist's own check finds with the
 * columns' types, such as a sum field that is not boolean.
 * @internal
 */
export function findCategoryDataProblems(
    props: Partial<ChatUiCategoryChartSpecProps>,
    columns: ChatDataColumn[]
): string[] {
    const ret = findChartColumnProblems(
        [
            {name: props.categoryField, path: 'categoryField'},
            ...getSeriesColumnChecks(props.series, SUM_KEYS)
        ],
        props.filter,
        columns
    );
    if (!isEmpty(ret)) return ret;
    return validateCategoryChartSpec(toCategoryChartSpec(props), {
        fields: toCheckFields(columns),
        allowHighchartsConfig: false
    });
}

/**
 * Problems with the rows that pass the filter that would draw a wrong chart: a category that two
 * rows of one series repeat, each with a value. Hoist would show only the last.
 * @internal
 */
export function findCategoryRowProblems(
    props: Partial<ChatUiCategoryChartSpecProps>,
    frame: ChatDataFrame
): string[] {
    const {categoryField} = props,
        format =
            toValidFormat(props.categoryFormat, 'date', null) ??
            getKeptColumnFormat(frame, categoryField);
    return findRepeatedKeyProblems(
        frame,
        categoryField,
        props.series,
        'category',
        getCategoryLabeler(frame.columns, categoryField, format)
    );
}

// The date format of the category column, if it shows each date of the rows as a label of its
// own, else null.
function getKeptColumnFormat(frame: ChatDataFrame, categoryField: string): FormatRef {
    const format = getColumnFormat(frame.columns, categoryField, 'date'),
        labeler = format ? getCategoryLabeler(frame.columns, categoryField, format) : null;
    if (!labeler) return format;
    const keys = new Map<string, unknown>();
    for (const row of frame.rows) {
        const key = row[categoryField];
        if (key == null || key === '') continue;
        const label = labeler(key);
        if (keys.has(label) && keys.get(label) !== key) return null;
        keys.set(label, key);
    }
    return format;
}

// The label that Hoist shows for each value of a category column of dates, which also keys its
// category. Null for another column, whose values are their own labels.
function getCategoryLabeler(
    columns: ChatDataColumn[],
    categoryField: string,
    format: FormatRef
): (key: unknown) => string {
    const type = find(columns, {name: categoryField})?.type;
    if (!TIME_TYPES.includes(type)) return null;
    // The store reads the epoch ms of the rows as dates.
    const label = categoryLabeler(format ?? undefined);
    return key => (isFinite(key) ? label(new Date(key as number)) : String(key));
}

/**
 * Checks on complete props that the schema cannot express, and that need no data: rows passed
 * inline with too many fields, a series split by its own field, and Hoist's own check of the
 * definition, such as a pie with more than one series. A sum field on a series that does not draw
 * as a waterfall is no problem: the mapping drops it, so that a bound `type` can move off a
 * waterfall and back.
 * @internal
 */
export function validateCategoryChartProps(props: ChatUiCategoryChartSpecProps): string[] {
    const ret: string[] = compact([findInlineRowsProblem(props.data as PlainObject[])]);
    (props.series ?? []).forEach((it, idx) => {
        if (isString(it) || !isPlainObject(it)) return;
        if (it.splitBy && it.splitBy === it.field) {
            ret.push(`series[${idx}].splitBy: must not be the series' own field`);
        }
    });
    return [...ret, ...validateCategoryChartSpec(toCategoryChartSpec(props), NO_HIGHCHARTS)];
}

/**
 * The chart types that fit the series of the props, for the switch of the expanded chart:
 * column, bar, line and area, a pie for one series that is not split and sets no type, a
 * waterfall for series that mark sum rows, and the props' own type. So a bound type that moved
 * off a waterfall can move back.
 * @internal
 */
export function getCategoryTypeOptions(
    props: Partial<ChatUiCategoryChartSpecProps>
): CategoryChartType[] {
    const own = getCategoryChartType(props) ?? 'column',
        series = (isArray(props.series) ? props.series : []).map(it =>
            isString(it) ? {field: it} : it
        );
    // In a combo, a line or an area would change only the series with no type of their own.
    if (hasMixedSeriesTypes(series)) return uniq(['column', 'bar', own]);

    const canPie = series.length === 1 && !series[0]?.splitBy,
        hasSums = series.some(it => isPlainObject(it) && SUM_KEYS.some(key => it[key])),
        ret: CategoryChartType[] = [
            'column',
            'bar',
            'line',
            'area',
            ...(canPie ? ['pie' as const] : []),
            ...(hasSums ? ['waterfall' as const] : [])
        ];
    return ret.includes(own) ? ret : [...ret, own];
}

/** The name of a category chart type for screen readers, as in `column chart`. @internal */
export function getCategoryChartNoun(type: CategoryChartType): string {
    return `${TYPE_NOUNS[type ?? 'column']} chart`;
}

//------------------
// Implementation
//------------------
// The model writes no Highcharts options, so a definition that holds any has a problem.
const NO_HIGHCHARTS = {allowHighchartsConfig: false},
    SUM_KEYS = ['sumField', 'intermediateSumField'],
    SERIES_KEYS = [
        'name',
        'type',
        'field',
        'splitBy',
        'axis',
        'color',
        'colorBy',
        'format',
        'sumField',
        'intermediateSumField',
        'lineWidth',
        'dashStyle',
        'hidden',
        'linkedTo'
    ],
    CARD_HIGHCHARTS_CONFIG = {
        xAxis: {labels: {style: {width: '80px', textOverflow: 'ellipsis'}}},
        legend: {margin: 4, padding: 4}
    },
    TYPE_NOUNS: Record<CategoryChartType, string> = {
        column: 'column',
        bar: 'bar',
        line: 'line',
        spline: 'line',
        area: 'area',
        areaspline: 'area',
        pie: 'pie',
        waterfall: 'waterfall'
    };

function isWaterfall(
    series: Pick<ChatUiCategorySeries, 'type'>,
    chartType: CategoryChartType
): boolean {
    return chartType !== 'pie' && (series.type ?? chartType) === 'waterfall';
}

// The value axes as the model wrote them, each with its format as is - Hoist takes the same
// format references. Null for none, so that Hoist adds its own.
function toAxisSpecs(props: Partial<ChatUiCategoryChartSpecProps>): ValueAxisSpec[] {
    const declared = (isArray(props.axes) ? props.axes : [])
        .filter(isPlainObject)
        .map(it => omitBy(it, isNil) as ValueAxisSpec);
    return isEmpty(declared) ? null : declared;
}
