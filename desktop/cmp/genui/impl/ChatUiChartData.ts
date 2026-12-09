import {
    dropRight,
    escape,
    groupBy,
    isArray,
    isEmpty,
    isFinite,
    isPlainObject,
    isString,
    keyBy,
    max,
    omit,
    pick,
    sortBy,
    unescape,
    uniq
} from 'lodash';
import type {PlainObject} from '@xh/hoist/core';
import {genDisplayName} from '@xh/hoist/data';
import type {FormatRef} from '@xh/hoist/format';
import {LocalDate} from '@xh/hoist/utils/datetime';
import {
    applyDataView,
    type ChatArtifact,
    type ChatChartType,
    type ChatChartView,
    type ChatDataColumn,
    type ChatDataFrame,
    type ChatDataView,
    fmtChatUiValue
} from '../../../../genui';
import {toValidFormat} from '../../../../genui/impl/formatSupport';
import type {ChatUiChartSpecProps, ChatUiChartPoint} from '../ChatUiChart';

/**
 * The props of a chart, as the model writes them inline or as a view over an artifact makes them:
 * the inline props, with the extra types and options of a {@link ChatChartView}.
 */
export interface ChatUiChartLayoutProps extends Omit<ChatUiChartSpecProps, 'type' | 'series'> {
    type: ChatChartType;
    series?: ChatUiChartSpecProps['series'];
    stacking?: ChatChartView['stacking'];
    colorBySign?: boolean;
}

/**
 * Highcharts options for a chart's type and axes - everything but the series, which load
 * separately so that they can stream into the same chart.
 *
 * Highcharts reads a category or a title as markup, and keeps a link or an inline style it finds
 * there. The text comes from a model or from the rows of an artifact, so each string is escaped.
 * Highcharts decodes the entities for display.
 */
export function toHighchartsConfig(
    props: Pick<ChatUiChartLayoutProps, 'type' | 'xAxis' | 'yAxis' | 'stacking' | 'subtitle'>
): PlainObject {
    const {type = 'line', xAxis = {}, yAxis = {}, stacking, subtitle} = props,
        {format} = yAxis,
        fmtValue = (v: number) => fmtChatUiValue(v, format, {output: 'html'}),
        // Axis labels are short, so large values scale to K, M, B or T - tooltips show them in full.
        fmtAxisValue = (v: number) => fmtChatUiValue(v, format, {output: 'html', compact: true}),
        // A date format of a datetime axis. Without one, Highcharts labels the axis and the
        // tooltip by the zoom level. A pie has no axis: its tooltip names the slice.
        timeFormat =
            type !== 'pie' && xAxis.type === 'datetime'
                ? toValidFormat(xAxis.format, 'date', null)
                : null,
        fmtTime = (ms: number) => fmtChatUiValue(ms, timeFormat, {type: 'date', output: 'html'}),
        // A line of the tooltip: the point's series and value. The header over the points names
        // the category, the time or the slice. The name reaches Highcharts escaped - see
        // `toSeries()`.
        pointLine = (point: any) => {
            const name = point.series?.name,
                label = name ? `${name}: ` : '',
                // A slice also shows its share of the pie, as its data label does.
                share =
                    type === 'pie' && isFinite(point.percentage)
                        ? ` (${fmtChatUiValue(point.percentage / 100, PIE_SHARE_FORMAT, {output: 'html'})})`
                        : '';
            return (
                `<span style="color:${point.color}">●</span> ${label}` +
                `<b>${fmtValue(point.y)}</b>${share}<br/>`
            );
        };

    return {
        // The card behind the chart supplies the surface.
        chart: {
            type,
            animation: false,
            backgroundColor: 'transparent',
            // A data export is not markup, so its cells show each name as written.
            events: {exportData: decodeExportData}
        },
        legend: {enabled: true},
        // The card shows the title in its header, so the chart shows only the subtitle.
        subtitle: {text: escapeText(subtitle) ?? null},
        xAxis: {
            type: xAxis.type ?? 'category',
            categories: isArray(xAxis.categories)
                ? xAxis.categories.map(escapeText)
                : xAxis.categories,
            title: {text: escapeText(xAxis.title) ?? null},
            ...(timeFormat
                ? {
                      labels: {
                          formatter: function (this: any) {
                              return fmtTime(this.value);
                          }
                      }
                  }
                : {})
        },
        yAxis: {
            title: {text: escapeText(yAxis.title) ?? null},
            labels: {
                formatter: function (this: any) {
                    return fmtAxisValue(this.value);
                }
            }
        },
        tooltip: {
            shared: type !== 'pie',
            pointFormatter: function (this: any) {
                return pointLine(this);
            },
            // A date format heads the tooltip with the time in that format.
            ...(timeFormat
                ? {
                      formatter: function (this: any) {
                          const points: any[] = this.points ?? [this];
                          return (
                              `<span>${fmtTime(this.x)}</span><br/>` +
                              points.map(pointLine).join('')
                          );
                      }
                  }
                : {})
        },
        plotOptions: {
            // Markers only where points are far enough apart to read - not on a dense series.
            series: {animation: false, marker: {enabledThreshold: 6}, stacking},
            // Quiet area fill, so overlapping series still read. The fill color is the series
            // color.
            area: {fillOpacity: 0.25},
            pie: {
                innerSize: '50%',
                // No slice borders - Highcharts draws them white, which glares in the dark theme.
                borderWidth: 0,
                dataLabels: {enabled: true, format: '{point.name}: {point.percentage:.1f}%'}
            }
        }
    };
}

/**
 * Highcharts series for a chart. Dates on a datetime axis become timestamps, and values that are
 * not numbers become gaps. A pie's `[name, value]` pairs name its slices, and its plain values take
 * their names from the x-axis categories. Each name is escaped, as Highcharts reads it as markup.
 *
 * @param props - the chart's props.
 * @param isPartial - true while the props stream. The last point is left out, as it may be cut
 *      short.
 */
export function toSeries(
    props: Partial<ChatUiChartLayoutProps>,
    isPartial: boolean
): PlainObject[] {
    const {type, xAxis, series, colorBySign} = props,
        isDatetime = xAxis?.type === 'datetime',
        isPie = type === 'pie',
        categories = xAxis?.categories ?? [];

    if (!isArray(series)) return [];
    const validSeries = series.filter(isPlainObject);
    return validSeries.map((it, idx) => {
        let data = isArray(it.data) ? it.data : [];
        if (isPartial && idx === validSeries.length - 1) data = dropRight(data);
        const ret: PlainObject = {
            name: escapeText(it.name) ?? '',
            showInLegend: isPie || validSeries.length > 1,
            data: data.map((point, pointIdx) =>
                isPie && !isArray(point)
                    ? {
                          name: escapeText(categories[pointIdx]) ?? `Item ${pointIdx + 1}`,
                          y: toValue(point)
                      }
                    : toPoint(point, isDatetime)
            )
        };
        // The second series differs in dash as well as hue.
        if (idx === 1 && LINE_TYPES.includes(type ?? 'line')) ret.dashStyle = 'ShortDash';
        // Hoist's value colors. Pass them as CSS variables, as Hoist's chart themes do, so the chart
        // follows a theme change.
        if (colorBySign && validSeries.length === 1) {
            Object.assign(ret, {
                color: 'var(--xh-pos-val-color)',
                negativeColor: 'var(--xh-neg-val-color)'
            });
        }
        return ret;
    });
}

/**
 * The props of a chart of a view over a frame: the view applied to the rows, then its x column as
 * the axis and its y columns as series - or the series of each value of `groupBy`. A date x column
 * makes a datetime axis. The values take the view's format, else the first y column's.
 *
 * @throws if the view does not fit the frame's columns - see `findDataViewProblems()`.
 */
export function toChartProps(frame: ChatDataFrame, view: ChatChartView): ChatUiChartLayoutProps {
    const applied = applyDataView(frame, omit(view, 'columns')),
        byName = keyBy(applied.columns, 'name'),
        xCol = byName[view.x],
        yCols = view.y.map(it => byName[it]),
        {type, groupBy: groupField, stacking, colorBySign} = view,
        rows = applied.rows,
        isPie = type === 'pie',
        isDatetime = !isPie && (xCol.type === 'date' || xCol.type === 'datetime'),
        isPairs = isDatetime || type === 'scatter',
        timeFormat = isDatetime ? toValidFormat(xCol.format, 'date', null) : null,
        first = yCols[0],
        yAxis = {
            title: yCols.length === 1 && !groupField ? getChartColumnLabel(first) : null,
            format: toValidFormat(view.format, 'number', null) ?? toNumberFormat(first.format)
        },
        xAxis = {
            type: isDatetime ? 'datetime' : 'category',
            title: getChartColumnLabel(xCol),
            ...(timeFormat ? {format: timeFormat} : {})
        } as const;

    if (isPie) {
        return {
            type,
            yAxis,
            series: [
                {
                    name: getChartColumnLabel(first),
                    data: rows.map(row => [toText(row[xCol.name]), toNumber(row[first.name])])
                }
            ]
        };
    }

    const pairs = (seriesRows: PlainObject[], yName: string): ChatUiChartPoint[] =>
        seriesRows.map(row => [row[xCol.name], toNumber(row[yName])] as ChatUiChartPoint);

    if (groupField) {
        const groups = groupBy(rows, row => toText(row[groupField]));
        if (isPairs) {
            return {
                type,
                xAxis,
                yAxis,
                stacking,
                series: Object.entries(groups).map(([name, groupRows]) => ({
                    name,
                    data: pairs(groupRows, first.name)
                }))
            };
        }
        const categories = uniq(rows.map(row => toText(row[xCol.name])));
        return {
            type,
            xAxis: {...xAxis, categories},
            yAxis,
            stacking,
            series: Object.entries(groups).map(([name, groupRows]) => {
                const byX = keyBy(groupRows, row => toText(row[xCol.name]));
                return {name, data: categories.map(it => toNumber(byX[it]?.[first.name]))};
            })
        };
    }

    return {
        type,
        xAxis: isPairs ? xAxis : {...xAxis, categories: rows.map(row => toText(row[xCol.name]))},
        yAxis,
        stacking,
        colorBySign,
        series: yCols.map(col => ({
            name: getChartColumnLabel(col),
            data: isPairs ? pairs(rows, col.name) : rows.map(row => toNumber(row[col.name]))
        }))
    };
}

/**
 * The view of a table that shows the data of a chart by reference: the chart view's columns, sort,
 * filter and top rows. With a format of its own, the chart formats its `y` columns that set none.
 * A chart view that names no columns takes the artifact's, so that the table shows them all. With
 * no columns to name, the table shows all of them in their own formats.
 */
export function toTableView(view: ChatChartView, columns: ChatDataColumn[]): ChatDataView {
    const ret: ChatDataView = pick(view, ['columns', 'sortBy', 'filter', 'top']),
        format = toValidFormat(view?.format, 'number', null),
        named = ret.columns ?? (columns ?? []).map(it => it.name);
    if (format == null || isEmpty(named)) return ret;
    ret.columns = named.map(it => {
        const name = isString(it) ? it : it?.name;
        if (!view.y?.includes(name)) return it;
        if (isString(it)) return {name, format};
        return it.format != null ? it : {...it, format};
    });
    return ret;
}

/**
 * An artifact of a chart's inline series, and the view that charts it again - so that the chart
 * can open in the side panel, with its type and axes free to change. Its columns are `x`, and `s0`,
 * `s1`... for the series.
 */
export function toChartArtifact(props: ChatUiChartSpecProps): {
    artifact: ChatArtifact;
    view: ChatChartView;
} {
    const {type, xAxis = {}, yAxis = {}} = props,
        series = (props.series ?? []).filter(isPlainObject),
        categories = xAxis.categories ?? [],
        isPie = type === 'pie',
        isDatetime = !isPie && xAxis.type === 'datetime',
        columns: ChatDataColumn[] = [
            {
                name: 'x',
                type: isDatetime ? 'datetime' : 'string',
                label: xAxis.title ?? (isPie ? 'Name' : isDatetime ? 'Date' : 'Category'),
                ...(isDatetime && xAxis.format ? {format: xAxis.format} : {})
            },
            ...series.map((it, idx) => ({
                name: `s${idx}`,
                type: 'number' as const,
                label: it.name || `Series ${idx + 1}`,
                format: yAxis.format
            }))
        ],
        rowsByX = new Map<string | number, PlainObject>();

    series.forEach((it, seriesIdx) => {
        (isArray(it.data) ? it.data : []).forEach((point, pointIdx) => {
            const [rawX, value] = isArray(point)
                    ? point
                    : [
                          categories[pointIdx] ?? (isPie ? `Item ${pointIdx + 1}` : pointIdx + 1),
                          point
                      ],
                x = isDatetime ? toTimestamp(rawX) : toText(rawX);
            if (x == null) return;
            if (!rowsByX.has(x)) rowsByX.set(x, {x});
            rowsByX.get(x)[`s${seriesIdx}`] = toNumber(value);
        });
    });

    const rows = isDatetime ? sortBy([...rowsByX.values()], 'x') : [...rowsByX.values()];
    return {
        artifact: {id: INLINE_CHART_ID, columns, rows, totalRows: rows.length},
        view: {type, x: 'x', y: series.map((_, idx) => `s${idx}`)}
    };
}

/**
 * A chart's props cut to what an inline chart draws: the first `maxSeries` series, and each
 * series sampled down to `maxPoints` points. Values on a category axis keep their categories.
 *
 * @returns the props, and the number of series left out.
 */
export function limitChartProps(
    props: ChatUiChartLayoutProps,
    maxSeries: number,
    maxPoints: number
): {props: ChatUiChartLayoutProps; hiddenSeries: number} {
    const series = (props.series ?? []).filter(isPlainObject),
        shown = series.slice(0, Math.max(1, maxSeries)),
        categories = props.xAxis?.categories,
        valueCount = max([categories?.length ?? 0, ...shown.map(it => it.data?.length ?? 0)]) ?? 0,
        valueIdxs = valueCount > maxPoints ? sampleIndexes(valueCount, maxPoints) : null;

    const sampled = shown.map(it => {
        const data = isArray(it.data) ? it.data : [];
        if (data.length <= maxPoints && !valueIdxs) return it;
        // Values in category order keep their places; pairs carry their own x.
        const isPairs = data.length && data.every(isArray),
            idxs = isPairs ? sampleIndexes(data.length, maxPoints) : valueIdxs;
        return {...it, data: idxs.filter(idx => idx < data.length).map(idx => data[idx])};
    });

    return {
        props: {
            ...props,
            xAxis:
                valueIdxs && categories
                    ? {...props.xAxis, categories: valueIdxs.map(idx => categories[idx])}
                    : props.xAxis,
            series: sampled
        },
        hiddenSeries: series.length - shown.length
    };
}

/**
 * Checks on complete chart props that the schema cannot express: one series of named slices for a
 * pie, date and value pairs on a datetime axis, and no more values than categories.
 */
export function validateChartProps(props: ChatUiChartSpecProps): string[] {
    const {type, xAxis, series = []} = props,
        isDatetime = xAxis?.type === 'datetime',
        categories = xAxis?.categories,
        errors: string[] = [];

    if (type === 'pie' && series.length !== 1) {
        errors.push(`series: a pie chart takes exactly one series, got ${series.length}`);
    }

    series.forEach(({data = []}, idx) => {
        if (type === 'pie') {
            const badIdx = data.findIndex(
                (it, pointIdx) => !isArray(it) && categories?.[pointIdx] == null
            );
            if (badIdx >= 0) {
                errors.push(
                    `series[${idx}].data[${badIdx}]: a pie slice needs a name - send ` +
                        '[name, value] pairs'
                );
            }
        } else if (isDatetime) {
            const badIdx = data.findIndex(it => !isArray(it) || toTimestamp(it[0]) == null);
            if (badIdx >= 0) {
                errors.push(
                    `series[${idx}].data[${badIdx}]: a datetime x-axis needs [date, value] ` +
                        'pairs, with dates as "YYYY-MM-DD" strings or epoch milliseconds'
                );
            }
        } else if (categories && data.length > categories.length) {
            errors.push(
                `series[${idx}].data: ${data.length} values for ${categories.length} categories`
            );
        }
    });
    return errors;
}

/**
 * A timestamp for an x value on a datetime axis: epoch milliseconds as is, a `YYYY-MM-DD` date at
 * local midnight, or any other date string Date can parse. Null if it is not a date.
 */
export function toTimestamp(value: unknown): number {
    if (isFinite(value)) return value as number;
    if (!isString(value)) return null;
    if (DATE_RE.test(value)) {
        try {
            return LocalDate.get(value).timestamp;
        } catch {
            return null;
        }
    }
    const ret = Date.parse(value);
    return isNaN(ret) ? null : ret;
}

/**
 * The name a chart shows for a column - its label, or its name, humanized. The axis titles and the
 * expanded chart's pickers use it, as the grid's headers do.
 * @internal
 */
export function getChartColumnLabel(column: ChatDataColumn): string {
    return column.label ?? genDisplayName(column.name);
}

//------------------
// Implementation
//------------------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/,
    LINE_TYPES: ChatChartType[] = ['line', 'area'],
    PIE_SHARE_FORMAT: FormatRef = {name: 'percent', precision: 1},
    INLINE_CHART_ID = 'xh-inline-chart';

// The format of a column, if it suits numbers. A column of an artifact may carry any format.
function toNumberFormat(format: FormatRef): FormatRef {
    return toValidFormat(format, 'number', 'number');
}

function toNumber(value: unknown): number {
    const ret = isString(value) && value.trim() !== '' ? Number(value) : value;
    return isFinite(ret) ? (ret as number) : null;
}

function toText(value: unknown): string {
    return value == null ? '' : String(value);
}

// Indexes of `count` values sampled evenly down to `max`, keeping the first and the last.
function sampleIndexes(count: number, max: number): number[] {
    if (count <= max) return Array.from({length: count}, (_, idx) => idx);
    const step = (count - 1) / (max - 1);
    return uniq(Array.from({length: max}, (_, idx) => Math.round(idx * step)));
}

function toValue(value: unknown): number {
    return isFinite(value) ? (value as number) : null;
}

function toPoint(point: ChatUiChartPoint, isDatetime: boolean): number | [unknown, number] {
    if (!isArray(point)) return toValue(point);
    const [x, y] = point;
    // A text x names the point: a pie slice, or a category.
    return [isDatetime ? toTimestamp(x) : escapeText(x), toValue(y)];
}

// Text for Highcharts, which reads a string as markup. Other values pass as they are.
function escapeText<T>(value: T): T {
    return (isString(value) ? escape(value) : value) as T;
}

// Handler of Highcharts' `exportData` event, which fires with the rows of a CSV or a table before
// they are written: the header row, then a row per x value. Decodes the text that
// `escapeText()` encoded, in place, as Highcharts reads the same array after the event.
function decodeExportData(e: {dataRows: unknown[][]}) {
    e?.dataRows?.forEach(row =>
        row?.forEach((cell, idx) => {
            if (isString(cell)) row[idx] = unescape(cell);
        })
    );
}
