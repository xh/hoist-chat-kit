import {isArray, omit} from 'lodash';
import type {ReactNode} from 'react';
import {
    type ChartColor,
    type ChartDashStyle,
    type ChartLegendSpec,
    type ChartTooltipSpec,
    type TimeBandSpec,
    timeSeriesChart,
    type TimeSeriesChartConfig,
    TimeSeriesChartModel,
    type TimeMarkerSpec,
    type TimeSeriesCrosshairSpec,
    type TimeSeriesPaneSpec,
    type TimeSeriesRange,
    type TimeSeriesRebase,
    type TimeSeriesType,
    type ValueLineSpec
} from '@xh/hoist/cmp/chart';
// Hoist preview APIs, used by design - see D141 in DECISIONS.md.
import {
    TIME_SERIES_TYPES,
    type TimeSeriesChartSpec
} from '@xh/hoist/cmp/chart/impl/TimeSeriesChartSpec';
import {div} from '@xh/hoist/cmp/layout';
import {hoistCmp, type PlainObject, useLocalModel, uses} from '@xh/hoist/core';
import {Icon} from '@xh/hoist/icon';
import {action} from '@xh/hoist/mobx';
import type {FormatRef} from '@xh/hoist/format';
import {
    chatDataViewProperties,
    chatUiFormatSchema,
    type ChatDataColumn,
    type ChatDataFilter,
    type ChatDataFrame,
    type ChatUiComponentSpec
} from '../../../genui';
import type {ChatTimeSeriesChartRequest} from '../../../core';
import {
    CHART_CARD_PROPS,
    ChatUiChartCardModel,
    type ChatUiChartCardProps,
    chartCardFrame,
    getChartAriaLabel,
    useChartCardLoad
} from './impl/ChatUiChartCard';
import {CHAT_UI_CHART_DEFAULTS} from './impl/ChatUiDefaults';
import {wholeChartRule} from './impl/ChatUiViewRule';
import {
    CHART_COLOR_SCHEMA,
    CHART_DASH_SCHEMA,
    CHART_FIELD_SCHEMA,
    CHART_ID_SCHEMA,
    CHART_LABEL_SCHEMA,
    CHART_LEGEND_SCHEMA,
    CHART_SERIES_DESCRIPTION,
    CHART_SERIES_DISPLAY_PROPERTIES,
    CHART_TOOLTIP_SCHEMA,
    CHART_VALUE_LINES_SCHEMA,
    CHART_DATA_SCHEMA,
    chartAxisProperties,
    chartSeriesFormatSchema,
    type ChatUiChartFrameFields
} from './impl/ChatUiChartRows';
import {expandDialog} from './impl/ChatUiExpand';
import {
    findTimeSeriesDataProblems,
    findTimeSeriesRowProblems,
    fromHoistRange,
    isSameRange,
    getTimeSeriesFrameFields,
    TIME_SERIES_RANGE_TOKENS,
    toStateRange,
    toStateRebase,
    toTimeSeriesSpec,
    validateTimeSeriesChartProps
} from './impl/ChatUiTimeSeriesData';
import type {ChatUiChartConfig, ChatUiSpecOptions, ChatUiValueColors} from './Types';
import './ChatUiChart.scss';

/**
 * A visible window of a {@link ChatUiTimeSeriesChart}: a token, or `{start, end}` as ISO dates or
 * date-times. The tokens are `1m`, `3m`, `6m`, `mtd`, `qtd`, `ytd`, `1y`, `2y`, `3y`, `5y`, `10y`
 * and `all`.
 */
export type ChatUiTimeSeriesRange = string | {start: string; end: string};

/** A series of a {@link ChatUiTimeSeriesChart}, as written by the model. */
export interface ChatUiTimeSeriesShorthand {
    /** The numeric column to plot. */
    field: string;
    /** Name in the legend and the tooltip. */
    name?: string;
    type?: TimeSeriesType;
    /** A column whose values each make a series of `field`. */
    splitBy?: string;
    /** The id of the pane. */
    pane?: string;
    /** The id of the value axis. */
    axis?: string;
    /** `positive`, `negative`, `neutral`, or a palette color, `series1` to `series10`. */
    color?: ChartColor;
    /** `sign` to color values at or above zero positive, and those below negative, as for P&L. */
    colorBy?: 'sign';
    dashStyle?: ChartDashStyle;
    /**
     * How the values display in tooltips: a Hoist number format reference. Default the format of
     * its axis, else the format of its column.
     */
    format?: FormatRef;

    /** True to keep the values of this series while the chart rebases, as for a volume. */
    excludeFromRebase?: boolean;

    /** Unique id, for another series' `linkedTo`. Default the field, and its `splitBy` if any. */
    id?: string;

    /** Line width in pixels. */
    lineWidth?: number;

    /** True to hide the series until the user shows it. */
    hidden?: boolean;

    /** Id of a series to show and hide with. This series has no legend item of its own. */
    linkedTo?: string;
}

/** A value axis of a {@link ChatUiTimeSeriesChart}, as written by the model. */
export interface ChatUiTimeSeriesAxis {
    /** Id of the axis, which a series and a value line name. */
    id: string;
    /** The id of the pane that holds the axis. */
    pane?: string;
    side?: 'left' | 'right';
    title?: string;

    /**
     * How the axis and its series show their values: a Hoist number format reference, such as
     * `{name: 'millions', label: true}`. Default the format of its first series, else `number`.
     */
    format?: FormatRef;

    min?: number;
    max?: number;
    type?: 'linear' | 'logarithmic';
}

/** Props of a {@link ChatUiTimeSeriesChart}, as written by the model - in this order. */
export interface ChatUiTimeSeriesChartSpecProps {
    /** The id of an artifact, or the rows themselves, such as the result of a `Query()`. */
    data: string | PlainObject[];

    /** The column of dates or times. */
    timeField: string;

    /** The series: a numeric column name, or an object with a `field` and options. */
    series: (string | ChatUiTimeSeriesShorthand)[];

    /** Title shown above the chart. */
    title?: string;

    /**
     * The visible window. Default all data. A relative token, such as `1y`, counts back from the
     * last date in the data.
     */
    range?: ChatUiTimeSeriesRange;

    /** Rebase every series: `percent` for the change in percent, `index100` for an index. */
    rebase?: TimeSeriesRebase;

    /** Stacked panes that share the time axis. Default one. */
    panes?: TimeSeriesPaneSpec[];

    /** Value axes. Default one per pane. */
    axes?: ChatUiTimeSeriesAxis[];

    /**
     * Horizontal reference lines. A line takes a value color, `positive`, `negative` or `neutral`.
     * Default `neutral`.
     */
    valueLines?: ValueLineSpec[];

    /** Shaded time ranges, in the neutral color. */
    timeBands?: TimeBandSpec[];

    /** Vertical lines at points in time, in the neutral color. */
    timeMarkers?: TimeMarkerSpec[];

    /** Conditions a row must all meet. */
    filter?: ChatDataFilter[];

    /**
     * How the time at the head of the tooltip displays: a Hoist date format reference, such as
     * `{name: 'date', fmt: 'D MMM YYYY'}`. Default the format of the time column, else a long
     * date, with the time of day when any point has one.
     */
    timeFormat?: FormatRef;

    /**
     * How the time axis labels display: a Hoist date format reference. One format applies at every
     * zoom level. Default labels that change with the zoom level.
     */
    timeAxisFormat?: FormatRef;

    /** Subtitle, shown in the chart under the title. */
    subtitle?: string;

    /**
     * True to show the navigator under the chart. Default none on the card, and shown in the
     * expanded chart.
     */
    showNavigator?: boolean;

    /**
     * Range buttons, as the tokens of {@link ChatUiTimeSeriesRange}. An empty list shows none.
     * Default none on the card, and the buttons that fit the span of the data in the expanded
     * chart.
     */
    rangePresets?: string[];

    /**
     * The base of a rebase: `visibleStart`, the first visible point, or a `YYYY-MM-DD` date.
     * Default `visibleStart`.
     */
    rebaseFrom?: string;

    /** False for a true time scale, where gaps such as weekends show. Default true. */
    collapseGaps?: boolean;

    /**
     * The legend, as Hoist's. One with a `position` shows, even for one series, unless it sets
     * `enabled: false`. A legend in the app's `chartConfig` takes no such rule.
     */
    legend?: ChartLegendSpec;

    /** The tooltip, as Hoist's. */
    tooltip?: ChartTooltipSpec;

    /** The crosshair, as Hoist's. */
    crosshair?: TimeSeriesCrosshairSpec;

    /**
     * False to hide the rebase switch of the expanded chart. Default the spec's option of this
     * name, else `ChatUiChart.defaults.showRebaseSwitch`.
     */
    showRebaseSwitch?: boolean;
}

/** Options for {@link chatUiTimeSeriesChartSpec}. */
export interface ChatUiTimeSeriesChartSpecOptions extends ChatUiSpecOptions {
    /**
     * Most rows the chart takes inline: rows the model writes, or the result of a `Query()`. Rows
     * written out stop at the catalog's `limits.maxInlineRows` if lower. A chart by reference
     * loads up to `ChatUiChart.defaults.maxRows` instead. Default 5,000.
     */
    maxRows?: number;

    /** Most series the model may declare. A split series counts once. Default 8. */
    maxSeries?: number;

    /**
     * Colors of the values of columns, by column and then value, for this spec's charts. Replaces
     * `ChatUiChart.defaults.valueColors`. Pass `{}` for none.
     */
    valueColors?: ChatUiValueColors;

    /**
     * Most series one split series draws, for this spec's charts. Replaces
     * `ChatUiChart.defaults.splitLimit`.
     */
    splitLimit?: number;

    /**
     * Config for this spec's Hoist `TimeSeriesChartModel`s, in the card and expanded. Replaces
     * `ChatUiChart.defaults.timeSeriesChartConfig` - see there.
     */
    chartConfig?: ChatUiChartConfig<TimeSeriesChartConfig>;

    /**
     * True to show the rebase switch of the expanded chart. The model's `showRebaseSwitch` wins.
     * Default `ChatUiChart.defaults.showRebaseSwitch`.
     */
    showRebaseSwitch?: boolean;

    /**
     * Height of the chart body, in pixels. Default the `--xh-chat-chart-height` CSS variable: 220
     * px, and 160 px at compact density.
     */
    height?: number;
}

/**
 * A time series chart component for a {@link ChatUiCatalog}, drawn by Hoist's
 * `TimeSeriesChartModel`. The model names an artifact by id, or passes rows - the result of an
 * OpenUI `Query()`, or a short series it writes out. It picks the date column and the series,
 * and may rebase them, pick a range, and add panes, axes and annotations.
 *
 * The card is compact, with no navigator or range buttons by default. Expand opens the full
 * chart, with both and a rebase switch by default, in the chat's side panel or a dialog. The
 * model can set each, and the app sets its own defaults with `chartConfig`. `range` and `rebase`
 * are state props: a user's zoom writes `range` back, and an OpenUI `$variable` can drive either.
 *
 * Requires Highcharts Stock, installed by the app - see Hoist's `cmp/chart` README. Without it,
 * the chart shows Hoist's error placeholder.
 *
 * The model's tool is `show_time_series_chart`, or `show_<name>` with a `name` of your own.
 */
export function chatUiTimeSeriesChartSpec(
    opts: ChatUiTimeSeriesChartSpecOptions = {}
): ChatUiComponentSpec<ChatUiTimeSeriesChartSpecProps> {
    const {
        name = 'timeSeriesChart',
        description = DESCRIPTION,
        maxRows = 5_000,
        maxSeries = 8,
        height = null,
        valueColors,
        splitLimit,
        chartConfig,
        showRebaseSwitch
    } = opts;

    return {
        name,
        toolName: name === 'timeSeriesChart' ? 'show_time_series_chart' : null,
        kitComponent: 'timeSeriesChart',
        // Getters, as the grid's are. The load and the checks read the limit live. The catalog
        // reads the description once, as it is built, so the prompt states the limit set then.
        get description() {
            return `${description.trim()} ${wholeChartRule(CHAT_UI_CHART_DEFAULTS.maxRows)}`;
        },
        props: {
            type: 'object',
            required: ['data', 'timeField', 'series'],
            additionalProperties: false,
            properties: {
                data: CHART_DATA_SCHEMA,
                timeField: {
                    type: 'string',
                    minLength: 1,
                    maxLength: 100,
                    description: 'The date or time column.'
                },
                series: {
                    type: 'array',
                    minItems: 1,
                    maxItems: maxSeries,
                    description: CHART_SERIES_DESCRIPTION,
                    items: {anyOf: [CHART_FIELD_SCHEMA, seriesSchema()]}
                },
                title: {type: 'string', maxLength: 120, description: 'Short title.'},
                range: {
                    description:
                        'The visible window, as a token or {start, end}. Relative tokens count ' +
                        'back from the last date in the data. Default all.',
                    anyOf: [{enum: RANGE_TOKENS}, WINDOW_SCHEMA]
                },
                rebase: {
                    enum: ['percent', 'index100'],
                    description: 'To compare series that start at different levels.'
                },
                panes: {
                    type: 'array',
                    maxItems: 4,
                    description: 'Stacked panes, such as prices over volumes.',
                    items: {
                        type: 'object',
                        required: ['id'],
                        additionalProperties: false,
                        properties: {
                            id: CHART_ID_SCHEMA,
                            size: {
                                type: 'number',
                                minimum: 0.1,
                                maximum: 100,
                                description:
                                    'Relative height. Panes share the height by size, such as 3 ' +
                                    'and 1, or 75 and 25. Default 1.'
                            },
                            title: CHART_LABEL_SCHEMA
                        }
                    }
                },
                axes: {
                    type: 'array',
                    maxItems: 6,
                    description: 'Value axes. Default one per pane, with its id.',
                    items: {
                        type: 'object',
                        required: ['id'],
                        additionalProperties: false,
                        properties: {
                            id: CHART_ID_SCHEMA,
                            pane: CHART_ID_SCHEMA,
                            side: {enum: ['left', 'right']},
                            ...chartAxisProperties(),
                            type: {enum: ['linear', 'logarithmic']}
                        }
                    }
                },
                valueLines: CHART_VALUE_LINES_SCHEMA,
                timeBands: {
                    type: 'array',
                    maxItems: 20,
                    description: 'Shaded time ranges.',
                    items: {
                        type: 'object',
                        required: ['from', 'to'],
                        additionalProperties: false,
                        properties: {from: DATE_SCHEMA, to: DATE_SCHEMA, label: CHART_LABEL_SCHEMA}
                    }
                },
                timeMarkers: {
                    type: 'array',
                    maxItems: 20,
                    description: 'Vertical lines at dates.',
                    items: {
                        type: 'object',
                        required: ['date'],
                        additionalProperties: false,
                        properties: {date: DATE_SCHEMA, label: CHART_LABEL_SCHEMA}
                    }
                },
                filter: chatDataViewProperties().filter,
                timeFormat: chatUiFormatSchema({
                    type: 'date',
                    description:
                        'Date format of the time in tooltips. Default the format of the time ' +
                        'column, else a long date.'
                }),
                timeAxisFormat: chatUiFormatSchema({
                    type: 'date',
                    description:
                        'Date format of the time axis labels, at every zoom level. Default ' +
                        'labels that fit the zoom level.'
                }),
                subtitle: {
                    type: 'string',
                    maxLength: 160,
                    description: 'Short subtitle, shown in the chart under the title.'
                },
                showNavigator: {
                    type: 'boolean',
                    description: 'The navigator under the chart. Default only when expanded.'
                },
                rangePresets: {
                    type: 'array',
                    maxItems: RANGE_TOKENS.length,
                    description:
                        'Range buttons, as tokens. [] for none. Default only when expanded, ' +
                        'those that fit the data.',
                    items: {enum: RANGE_TOKENS}
                },
                rebaseFrom: {
                    type: 'string',
                    pattern: '^(visibleStart|\\d{4}-\\d{2}-\\d{2})$',
                    description: 'Base of a rebase: "visibleStart" (default) or a date.'
                },
                collapseGaps: {
                    type: 'boolean',
                    description: 'False to show gaps such as weekends. Default true.'
                },
                legend: CHART_LEGEND_SCHEMA,
                tooltip: CHART_TOOLTIP_SCHEMA,
                crosshair: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {enabled: {type: 'boolean'}}
                },
                showRebaseSwitch: {
                    type: 'boolean',
                    description: 'False to hide the rebase switch when expanded.'
                }
            }
        },
        get dataProps() {
            return [
                {name: 'data', consumer: 'chart' as const, maxRows: CHAT_UI_CHART_DEFAULTS.maxRows}
            ];
        },
        rowProps: [{name: 'data', maxInlineRows: maxRows}],
        stateProps: ['range', 'rebase'],
        validate: validateTimeSeriesChartProps,
        render: ({data, ...props}, context) => {
            const {isPartial, isLoading, artifacts, setProp} = context,
                load = useChartCardLoad(
                    context,
                    data,
                    props.filter,
                    getTimeSeriesFrameFields(props).fields
                );
            return chatUiTimeSeriesChart({
                ...props,
                showRebaseSwitch: props.showRebaseSwitch ?? showRebaseSwitch,
                rows: isArray(data) ? data : null,
                load,
                registry: artifacts,
                maxRows: CHAT_UI_CHART_DEFAULTS.maxRows,
                valueColors,
                splitLimit,
                chartConfig,
                isPartial,
                isLoading,
                height,
                onPropChange: setProp
            });
        },
        example: {
            data: 'nav-1',
            timeField: 'date',
            series: ['fund', {field: 'benchmark', dashStyle: 'dot'}],
            title: 'Fund vs. benchmark',
            range: '1y',
            rebase: 'percent'
        }
    };
}

/** Props for {@link ChatUiTimeSeriesChart}. */
export interface ChatUiTimeSeriesChartProps
    extends ChatUiChartCardProps, Partial<Omit<ChatUiTimeSeriesChartSpecProps, 'data'>> {
    /** Called with a new `range` or `rebase` as the user changes it - see `context.setProp()`. */
    onPropChange?: (name: string, value: unknown) => void;
}

/**
 * A time series chart card - the component that {@link chatUiTimeSeriesChartSpec} renders: the
 * title in the header strip, a Hoist time series chart at a fixed height, Expand, and an options
 * menu to copy the image or download it, or the data as CSV. Its `TimeSeriesChartModel` is
 * created once the props are complete and the rows are at hand, and destroyed with the card.
 */
export const [ChatUiTimeSeriesChart, chatUiTimeSeriesChart] =
    hoistCmp.withFactory<ChatUiTimeSeriesChartProps>({
        displayName: 'ChatUiTimeSeriesChart',
        // Takes any model in context, as `useLocalModel()` needs a component with a model spec.
        model: uses('*', {optional: true}),
        className: 'xh-chat-ui-time-series-chart',

        render({className, title, height}) {
            const impl = useLocalModel(ChatUiTimeSeriesChartLocalModel);
            return div({
                // A chart by reference loads once this element first scrolls into view.
                ref: impl.props.load?.ref,
                // The chart card's own classes, for its body and plot.
                className: `${className} xh-chat-ui-chart`,
                children: [cardFrame(impl, title, height), expandDialog(impl)]
            });
        }
    });

//------------------
// Implementation
//------------------
const DESCRIPTION =
    'Values over a date or time column, such as prices, NAV, P&L or volumes, on a time axis ' +
    'the user can zoom. The right choice for data from a tool or query result. Name the date ' +
    'column in `timeField`, and a numeric column per series.';

const RANGE_TOKENS = Object.keys(TIME_SERIES_RANGE_TOKENS),
    // A "YYYY-MM-DD" date, or an ISO date-time.
    DATE_SCHEMA = {type: 'string', maxLength: 30, pattern: '^\\d{4}-\\d{2}-\\d{2}'},
    WINDOW_SCHEMA = {
        type: 'object',
        required: ['start', 'end'],
        additionalProperties: false,
        properties: {start: DATE_SCHEMA, end: DATE_SCHEMA}
    },
    REBASE_LABELS: Record<TimeSeriesRebase, string> = {
        percent: 'Change since start',
        index100: 'Index, start = 100'
    },
    STATE_PROPS = ['range', 'rebase'];

// A series as an object. Its format takes the format names registered when this runs.
function seriesSchema(): PlainObject {
    return {
        type: 'object',
        required: ['field'],
        additionalProperties: false,
        properties: {
            field: CHART_FIELD_SCHEMA,
            name: CHART_LABEL_SCHEMA,
            type: {enum: [...TIME_SERIES_TYPES]},
            splitBy: CHART_FIELD_SCHEMA,
            pane: CHART_ID_SCHEMA,
            axis: CHART_ID_SCHEMA,
            color: CHART_COLOR_SCHEMA,
            colorBy: {enum: ['sign']},
            dashStyle: CHART_DASH_SCHEMA,
            format: chartSeriesFormatSchema(),
            excludeFromRebase: {
                type: 'boolean',
                description: 'True to keep raw values while rebased, as for a volume.'
            },
            ...CHART_SERIES_DISPLAY_PROPERTIES
        }
    };
}

class ChatUiTimeSeriesChartLocalModel extends ChatUiChartCardModel<TimeSeriesChartModel> {
    override get props(): ChatUiTimeSeriesChartProps {
        return this.componentProps as ChatUiTimeSeriesChartProps;
    }

    protected override get chartKind() {
        return 'timeSeries' as const;
    }

    /** The range the props set, else the app's config's - see `toStateRange()`. */
    get range(): TimeSeriesRange {
        return toStateRange(this.props.range, this.chartConfig.spec.range);
    }

    /** The rebase the props set, else the app's config's - see `toStateRebase()`. */
    get rebase(): TimeSeriesRebase {
        return toStateRebase(this.props.rebase, this.chartConfig.spec.rebase);
    }

    protected override get stateProps(): string[] {
        return STATE_PROPS;
    }

    override onLinked() {
        super.onLinked();
        this.addReaction(
            {
                // A new range or rebase in the props - from a $variable, or written back.
                track: () => [this.chartModel, this.props.range, this.props.rebase] as const,
                run: ([chartModel, range, rebase]) => this.applyState(chartModel, range, rebase),
                equals: 'structural'
            },
            {
                // The user's zoom or range button - written back to the props.
                track: () => [this.chartModel?.range, this.chartModel?.rebase] as const,
                run: () => this.writeState()
            }
        );
    }

    /** Open the full chart in the side panel, or a dialog. */
    openExpanded(opener: HTMLElement) {
        const {chartModel, props} = this,
            target = this.getTarget();
        if (!target || !chartModel) return;
        const request: ChatTimeSeriesChartRequest = {
            type: 'timeSeriesChart',
            ...target,
            props: {
                ...omit(props, CHART_CARD_PROPS),
                range: fromHoistRange(chartModel.range),
                rebase: chartModel.rebase
            },
            title: props.title,
            maxRows: props.maxRows,
            valueColors: this.valueColors,
            splitLimit: this.splitLimit,
            chartConfig: props.chartConfig,
            onStateChange: ({range, rebase}) =>
                this.applyState(this.chartModel, range as ChatUiTimeSeriesRange, rebase)
        };
        this.expand(request, opener);
    }

    //------------------
    // Implementation
    //------------------
    protected override getFrameFields(): ChatUiChartFrameFields {
        return getTimeSeriesFrameFields(this.props);
    }

    protected override findDataProblems(columns: ChatDataColumn[]): string[] {
        return findTimeSeriesDataProblems(this.props, columns);
    }

    protected override findRowProblems(frame: ChatDataFrame): string[] {
        return findTimeSeriesRowProblems(this.props, frame);
    }

    // The definition without the state, which changes in place.
    protected override toSpec(frame: ChatDataFrame): TimeSeriesChartSpec {
        return toTimeSeriesSpec(omit(this.props, [...CHART_CARD_PROPS, ...STATE_PROPS]), {
            columns: frame.columns,
            valueColors: this.valueColors,
            splitLimit: this.splitLimit
        });
    }

    protected override withState(spec: TimeSeriesChartSpec): TimeSeriesChartSpec {
        return {...spec, range: this.range, rebase: this.rebase};
    }

    protected override createChartModel(config: PlainObject): TimeSeriesChartModel {
        return new TimeSeriesChartModel(config as TimeSeriesChartConfig);
    }

    // A range or rebase from the props, or the expanded chart, by the same rule as the getters.
    @action
    private applyState(
        chartModel: TimeSeriesChartModel,
        range: ChatUiTimeSeriesRange | TimeSeriesRange,
        rebase: string
    ) {
        if (!chartModel) return;
        const {spec} = this.chartConfig,
            hoistRange = toStateRange(range, spec.range);
        if (!isSameRange(chartModel.range, hoistRange)) chartModel.setRange(hoistRange);
        const rebaseMode = toStateRebase(rebase, spec.rebase);
        if (chartModel.rebase !== rebaseMode) chartModel.setRebase(rebaseMode);
    }

    // Write the chart's state back to the props, where it differs from what they show.
    private writeState() {
        const {chartModel, props} = this,
            {onPropChange} = props;
        if (!chartModel || !onPropChange) return;
        if (!isSameRange(this.range, chartModel.range)) {
            onPropChange('range', fromHoistRange(chartModel.range));
        }
        if (this.rebase !== chartModel.rebase) {
            onPropChange('rebase', chartModel.rebase);
        }
    }
}

function cardFrame(
    impl: ChatUiTimeSeriesChartLocalModel,
    title: string,
    height: number
): ReactNode {
    const {chartModel} = impl,
        rebase = chartModel?.rebase;
    return chartCardFrame(impl, {
        title,
        height,
        icon: Icon.chartLine(),
        noun: 'time series chart',
        meta: rebase ? REBASE_LABELS[rebase] : null,
        ariaLabel: getChartAriaLabel(title, 'time series chart', impl.seriesCount),
        renderChart: () => timeSeriesChart({model: chartModel}),
        onExpand: opener => impl.openExpanded(opener)
    });
}
