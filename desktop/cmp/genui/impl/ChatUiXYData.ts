import {
    compact,
    find,
    isArray,
    isEmpty,
    isNil,
    isPlainObject,
    isString,
    omitBy,
    uniq
} from 'lodash';
import type {PlainObject} from '@xh/hoist/core';
import type {ValueAxisSpec, XAxisSpec, XYSeriesSpec, XYSeriesType} from '@xh/hoist/cmp/chart';
// Hoist preview APIs, used by design - see D141 in DECISIONS.md.
import {type XYChartSpec, validateXYChartSpec} from '@xh/hoist/cmp/chart/impl/XYChartSpec';
import {resolveXYAxes, resolveXYSeriesLayout} from '@xh/hoist/cmp/chart/impl/XYOptions';
import type {ChatDataColumn} from '../../../../genui';
import type {ChatUiXYChartSpecProps} from '../ChatUiXYChart';
import {
    type ChatUiChartColumnCheck,
    type ChatUiChartFrameFields,
    findChartColumnProblems,
    findInlineRowsProblem,
    getChartFrameFields,
    getColumnFormat,
    getSeriesColumnChecks,
    NUMBER_TYPES,
    TIME_TYPES,
    toChartSeriesSpecs,
    toCheckFields,
    withColumnFormats,
    toModelLegend,
    withSplitSettings
} from './ChatUiChartRows';
import type {ChatUiValueColors} from '../Types';
import type {ChatDataFrame} from '../../../../genui';

/**
 * The series of the props as Hoist series specs. A column name is a scatter series of that
 * column. Each series gets an id from its field, and its `splitBy` if any, made unique.
 * @internal
 */
export function toXYSeriesSpecs(series: ChatUiXYChartSpecProps['series']): XYSeriesSpec[] {
    return toChartSeriesSpecs<XYSeriesSpec>(series, SERIES_KEYS);
}

/**
 * The Hoist definition of an XY chart from its props. With the rows it draws, a series with no
 * format, on an axis with none, takes its column's format, and so does an x axis with none. A
 * series split by a column of `valueColors` takes its colors.
 * @internal
 */
export function toXYChartSpec(
    props: Partial<ChatUiXYChartSpecProps>,
    opts: {frame?: ChatDataFrame; valueColors?: ChatUiValueColors; splitLimit?: number} = {}
): XYChartSpec {
    const {xField, labelField, valueLines, xLines, subtitle} = props,
        ret = omitBy(
            {
                xField,
                xAxis: toXAxisSpec(props.xAxis),
                labelField,
                axes: toValueAxisSpecs(props.axes),
                series: withSplitSettings(toXYSeriesSpecs(props.series), opts),
                valueLines,
                xLines,
                subtitle,
                legend: toModelLegend(props.legend),
                tooltip: props.tooltip
            },
            isNil
        ) as unknown as XYChartSpec;
    return opts.frame ? withXYColumnFormats(ret, opts.frame.columns) : ret;
}

/**
 * How an XY chart reads rows passed inline: its x column, the series with their splits and size
 * columns, the label column, and the filter. Numeric strings read as numbers in the x, value and
 * size columns. An x column of ISO dates reads as dates. Labels and split values keep the text
 * the model wrote.
 * @internal
 */
export function getXYFrameFields(props: Partial<ChatUiXYChartSpecProps>): ChatUiChartFrameFields {
    const {xField, labelField} = props,
        base = getChartFrameFields(xField, props.series, props.filter, {extraKeys: SIZE_KEYS}),
        sizeFields = getSizeFields(props.series);
    return {
        ...base,
        fields: uniq([...base.fields, ...(isString(labelField) ? [labelField] : [])]),
        numberFields: uniq([
            ...base.numberFields,
            ...(isString(xField) ? [xField] : []),
            ...sizeFields
        ])
    };
}

/**
 * Store types for an XY chart's columns, by name: an x column of dates or times as dates, so
 * that Hoist draws a date axis.
 * @internal
 */
export function getXYStoreTypes(columns: ChatDataColumn[], xField: string): Record<string, string> {
    const column = find(columns, {name: xField});
    return column && TIME_TYPES.includes(column.type) ? {[xField]: 'date'} : {};
}

/**
 * Problems with props that show only against the data: a column that the data does not have, or
 * an x, value or size column that is not numeric. Then any problem that Hoist's own check finds
 * with the columns' types, such as a date format on an x axis of numbers.
 * @internal
 */
export function findXYDataProblems(
    props: Partial<ChatUiXYChartSpecProps>,
    columns: ChatDataColumn[]
): string[] {
    const {xField, labelField} = props,
        checks: ChatUiChartColumnCheck[] = [
            {name: xField, path: 'xField', types: X_TYPES, noun: 'numeric or a date'},
            ...getSeriesColumnChecks(props.series),
            ...getSizeChecks(props.series),
            ...(isString(labelField) ? [{name: labelField, path: 'labelField'}] : [])
        ],
        ret = findChartColumnProblems(checks, props.filter, columns);
    if (!isEmpty(ret)) return ret;
    return validateXYChartSpec(toXYChartSpec(props), {
        fields: toCheckFields(columns).map(it =>
            it.name === xField && getXYStoreTypes(columns, xField)[xField]
                ? {...it, type: 'date'}
                : it
        ),
        allowHighchartsConfig: false
    });
}

/**
 * Checks on complete props that the schema cannot express, and that need no data: rows passed
 * inline with too many fields, a series split by its own field, and Hoist's own check of the
 * definition, such as a bubble with no size column. Checks of x values that depend on whether
 * the x axis holds dates - its format, its bounds and its lines - wait for the data, unless the
 * props set the axis type.
 * @internal
 */
export function validateXYChartProps(props: ChatUiXYChartSpecProps): string[] {
    const ret: string[] = compact([findInlineRowsProblem(props.data as PlainObject[])]);
    (props.series ?? []).forEach((it, idx) => {
        if (isString(it) || !isPlainObject(it)) return;
        if (it.splitBy && it.splitBy === it.field) {
            ret.push(`series[${idx}].splitBy: must not be the series' own field`);
        }
    });
    const spec = toXYChartSpec(props),
        checked = props.xAxis?.type
            ? spec
            : ({
                  ...spec,
                  xAxis: spec.xAxis
                      ? omitBy({...spec.xAxis, format: null, min: null, max: null}, isNil)
                      : undefined,
                  xLines: undefined
              } as XYChartSpec);
    return [...ret, ...validateXYChartSpec(omitBy(checked, isNil) as XYChartSpec, NO_HIGHCHARTS)];
}

/**
 * The name of an XY chart for screen readers, from the type of its first series, as in
 * `scatter chart`.
 * @internal
 */
export function getXYChartNoun(props: Partial<ChatUiXYChartSpecProps>): string {
    const first = isArray(props.series) ? props.series[0] : null,
        type = (isPlainObject(first) ? (first as PlainObject).type : null) as XYSeriesType;
    return `${TYPE_NOUNS[type] ?? 'scatter'} chart`;
}

//------------------
// Implementation
//------------------
// The model writes no Highcharts options, so a definition that holds any has a problem.
const NO_HIGHCHARTS = {allowHighchartsConfig: false},
    SIZE_KEYS = ['sizeField'],
    X_TYPES = [...NUMBER_TYPES, ...TIME_TYPES],
    SERIES_KEYS = [
        'name',
        'type',
        'field',
        'splitBy',
        'sizeField',
        'axis',
        'color',
        'format',
        'showLabels',
        'marker',
        'lineWidth',
        'dashStyle',
        'sizeFormat',
        'hidden',
        'linkedTo'
    ],
    TYPE_NOUNS: Record<XYSeriesType, string> = {
        scatter: 'scatter',
        bubble: 'bubble',
        line: 'line',
        spline: 'line'
    };

function getSizeFields(series: unknown[]): string[] {
    return (isArray(series) ? series : [])
        .map(it => (isPlainObject(it) ? (it as PlainObject).sizeField : null))
        .filter(isString);
}

function getSizeChecks(series: unknown[]): ChatUiChartColumnCheck[] {
    return (isArray(series) ? series : []).flatMap((it, idx) => {
        const sizeField = isPlainObject(it) ? (it as PlainObject).sizeField : null;
        return isString(sizeField)
            ? [
                  {
                      name: sizeField,
                      path: `series[${idx}].sizeField`,
                      types: NUMBER_TYPES,
                      noun: 'numeric'
                  }
              ]
            : [];
    });
}

// The x axis as the model wrote it, or null for none, so that Hoist picks its type and title.
function toXAxisSpec(xAxis: unknown): XAxisSpec {
    if (!isPlainObject(xAxis)) return null;
    const ret = omitBy(xAxis as PlainObject, isNil) as XAxisSpec;
    return isEmpty(ret) ? null : ret;
}

// The value axes as the model wrote them, each with its format as is - Hoist takes the same
// format references. Null for none, so that Hoist adds its own.
function toValueAxisSpecs(axes: unknown): ValueAxisSpec[] {
    const declared = (isArray(axes) ? axes : [])
        .filter(isPlainObject)
        .map(it => omitBy(it, isNil) as ValueAxisSpec);
    return isEmpty(declared) ? null : declared;
}

// The spec with the formats of the columns, where it sets none - see `toXYChartSpec()`.
function withXYColumnFormats(spec: XYChartSpec, columns: ChatDataColumn[]): XYChartSpec {
    const axes = resolveXYAxes(spec),
        getAxisFormat = (series: XYSeriesSpec) => {
            const {axis} = resolveXYSeriesLayout(series, axes);
            return axes.find(it => it.id === axis)?.format;
        },
        isTime = TIME_TYPES.includes(find(columns, {name: spec.xField})?.type),
        xFormat = spec.xAxis?.format
            ? null
            : getColumnFormat(columns, spec.xField, isTime ? 'date' : 'number');
    return omitBy(
        {
            ...spec,
            series: withColumnFormats(spec.series, columns, getAxisFormat),
            xAxis: xFormat ? {...spec.xAxis, format: xFormat} : spec.xAxis
        },
        isNil
    ) as unknown as XYChartSpec;
}
