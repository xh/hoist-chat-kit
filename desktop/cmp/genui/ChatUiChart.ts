import {capitalize, isEmpty, isString, omit, pick} from 'lodash';
import type {ReactElement, ReactNode} from 'react';
import {chart, ChartModel} from '@xh/hoist/cmp/chart';
import {errorMessage} from '@xh/hoist/cmp/error';
import {div} from '@xh/hoist/cmp/layout';
import {hoistCmp, type HoistProps, managed, useLocalModel, uses, XH} from '@xh/hoist/core';
import {button} from '@xh/hoist/cmp/button';
import {Icon} from '@xh/hoist/icon';
import {action, computed, observableRef} from '@xh/hoist/mobx';
import type {FormatRef} from '@xh/hoist/format';
import {ChatKit} from '../../../core';
import {
    chatChartViewProperties,
    ChatArtifactRegistry,
    type ChatChartType,
    type ChatChartView,
    type ChatDataLoadModel,
    type ChatDataLoadState,
    type ChatUiComponentSpec,
    chatUiFormatSchema,
    useChatDataLoad
} from '../../../genui';
import {CHAT_UI_CHART_DEFAULTS} from './impl/ChatUiDefaults';
import {chartViewRule} from './impl/ChatUiViewRule';
import {planFullGrid} from './impl/ChatUiTableExport';
import {chartMenuButton} from './impl/ChatUiChartMenu';
import {
    type ChatUiChartLayoutProps,
    limitChartProps,
    toChartArtifact,
    toChartProps,
    toHighchartsConfig,
    toSeries,
    toTableView,
    validateChartProps
} from './impl/ChatUiChartData';
import {ChatUiExpandModel, type ChatUiExpandRequest, expandDialog} from './impl/ChatUiExpand';
import {chatUiExpandButton, chatUiFrame, chatUiSkeleton} from './ChatUiFrame';
import type {ChatUiChartDefaults, ChatUiSpecOptions} from './Types';
import './ChatUiChart.scss';
import {getMissingDataText} from './impl/ChatUiDataText';

/** Type of a {@link ChatUiChart}. */
export type ChatUiChartType = 'line' | 'column' | 'bar' | 'area' | 'pie';

/** A point in a {@link ChatUiChartSeries}: a value, or an `[x, value]` pair - `[name, value]` for a pie. */
export type ChatUiChartPoint = number | [number | string, number];

/** A series of a {@link ChatUiChart}, as written by the model. */
export interface ChatUiChartSeries {
    /** Name of the series, for the legend and tooltips. */
    name: string;

    /**
     * The series' values. Plain values line up with the x-axis categories. On a datetime axis,
     * each point is a `[date, value]` pair, with the date as a `YYYY-MM-DD` string or as epoch
     * milliseconds. A pie's slices are `[name, value]` pairs - or plain values, named by the
     * x-axis categories.
     */
    data: ChatUiChartPoint[];
}

/** Props of a {@link ChatUiChart}, as written by the model. */
export interface ChatUiChartSpecProps {
    /** Title shown above the chart. */
    title?: string;

    /** Subtitle, shown in the chart under the title. */
    subtitle?: string;

    /** Type of chart. A `bar` chart is horizontal, a `column` chart vertical. */
    type: ChatUiChartType;

    /** The x-axis. A pie uses only its `categories`, to name slices sent as plain values. */
    xAxis?: {
        /** `category` for named points, or `datetime` for a time series. Default `category`. */
        type?: 'category' | 'datetime';

        /** Names of the points, in order, for a category axis. */
        categories?: string[];

        /** Axis title. */
        title?: string;

        /**
         * How a `datetime` axis shows its dates, on the axis and at the head of the tooltip: a
         * Hoist date format reference, such as `{name: 'date', fmt: 'MMM D'}`. Default labels that
         * change with the zoom level.
         */
        format?: FormatRef;
    };

    /** The y-axis. */
    yAxis?: {
        /** Axis title. */
        title?: string;

        /**
         * How values display, on the axis and in tooltips: a Hoist number format reference. On
         * the axis, a large value of the `number` format shows in a compact form, such as `$1.2M`.
         * Default `number`.
         */
        format?: FormatRef;
    };

    /** The data series. A pie chart takes exactly one. */
    series: ChatUiChartSeries[];
}

/**
 * Props of a {@link ChatUiChart} by reference, as written by the model: the id of an artifact that
 * a tool produced, and a chart view over it. The model never writes the points.
 */
export interface ChatUiChartRefSpecProps extends ChatChartView {
    /** Title shown above the chart. */
    title?: string;

    /** Subtitle, shown in the chart under the title. */
    subtitle?: string;

    /** Id of the artifact to chart. */
    data: string;
}

/** Options for {@link chatUiChartSpec}. */
export interface ChatUiChartSpecOptions extends ChatUiSpecOptions {
    /** Most series the model may send inline. Default 8. */
    maxSeries?: number;

    /** Most points per series the model may send inline. Default 500. */
    maxPoints?: number;

    /**
     * Height of the chart body, in pixels. Default the `--xh-chat-chart-height` CSS variable: 220
     * px, and 160 px at compact density.
     */
    height?: number;

    /**
     * True for a chart by reference: the model names an artifact a tool produced, with a chart
     * view over it - the type, the x column and the y columns - and the chat loads the rows from
     * the chat's artifact registry. The props are then {@link ChatUiChartRefSpecProps}. Default
     * false - the model writes the series.
     */
    byReference?: boolean;

    /**
     * True if the chat's data source sorts - its `sorts` is true. A chart by reference then tells
     * the model that a result over `ChatUiChart.defaults.maxRows` may take a sort with its top.
     * Overrides `ChatKit.defaults.sourceSorts` for this spec. Default that setting.
     */
    sourceSorts?: boolean;
}

/**
 * A chart component for a {@link ChatUiCatalog}: the model picks a chart type and sends its
 * series, and the chat shows them in a Hoist chart card. Series fill in as the model writes them.
 * The chart follows the app's light or dark theme. Expand opens the chart in the chat's side panel,
 * or a dialog, with switchers for its type and axes.
 *
 * With `byReference`, the model names an artifact and a chart view over it instead, and the chat
 * charts the artifact's rows.
 *
 * Requires Highcharts, installed by the app as for any Hoist chart - see `installHighcharts`.
 *
 * The model's tool is `show_chart`, unless renamed with `name`.
 */
export function chatUiChartSpec(
    opts?: ChatUiChartSpecOptions & {byReference?: false}
): ChatUiComponentSpec<ChatUiChartSpecProps>;
export function chatUiChartSpec(
    opts: ChatUiChartSpecOptions & {byReference: true}
): ChatUiComponentSpec<ChatUiChartRefSpecProps>;
export function chatUiChartSpec(opts: ChatUiChartSpecOptions = {}): ChatUiComponentSpec<any> {
    return opts.byReference ? createRefSpec(opts) : createInlineSpec(opts);
}

function createInlineSpec(opts: ChatUiChartSpecOptions): ChatUiComponentSpec<ChatUiChartSpecProps> {
    const {
        name = 'chart',
        description = DESCRIPTION,
        maxSeries = 8,
        maxPoints = 500,
        height = null
    } = opts;

    return {
        name,
        kitComponent: 'chart',
        description,
        props: {
            type: 'object',
            required: ['type', 'series'],
            additionalProperties: false,
            properties: {
                title: {type: 'string', maxLength: 120, description: 'Short title for the chart.'},
                type: {
                    enum: ['line', 'column', 'bar', 'area', 'pie'],
                    description:
                        '"line" or "area" for trends over time, "column" to compare categories, ' +
                        '"bar" for horizontal bars with long category names, "pie" for the parts ' +
                        'of a whole - one series of [name, value] pairs, one per slice.'
                },
                xAxis: {
                    type: 'object',
                    additionalProperties: false,
                    description:
                        'The x-axis. Leave out for a pie, and name its slices in [name, value] pairs.',
                    properties: {
                        type: {
                            enum: ['category', 'datetime'],
                            description:
                                '"category" for named points, "datetime" for a time series. ' +
                                'Default "category".'
                        },
                        categories: {
                            type: 'array',
                            maxItems: maxPoints,
                            items: {type: 'string', maxLength: 60},
                            description:
                                'Names of the points, in order, for a category axis or a pie.'
                        },
                        title: {type: 'string', maxLength: 60},
                        format: chatUiFormatSchema({
                            type: 'date',
                            description: 'Date format of a datetime axis and its tooltips.'
                        })
                    }
                },
                yAxis: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        title: {type: 'string', maxLength: 60},
                        format: chatUiFormatSchema({type: 'number'})
                    }
                },
                series: {
                    type: 'array',
                    minItems: 1,
                    maxItems: maxSeries,
                    items: {
                        type: 'object',
                        required: ['name', 'data'],
                        additionalProperties: false,
                        properties: {
                            name: {type: 'string', maxLength: 60},
                            data: {
                                type: 'array',
                                maxItems: maxPoints,
                                description:
                                    'Values in category order, or [x, value] pairs. On a ' +
                                    'datetime axis, use [date, value] pairs with "YYYY-MM-DD" ' +
                                    'dates. For a pie, use [name, value] pairs.',
                                items: {
                                    anyOf: [
                                        {type: 'number'},
                                        {
                                            type: 'array',
                                            minItems: 2,
                                            maxItems: 2,
                                            items: {type: ['number', 'string']}
                                        }
                                    ]
                                }
                            }
                        }
                    }
                },
                subtitle: {
                    type: 'string',
                    maxLength: 160,
                    description: 'Short subtitle, shown in the chart under the title.'
                }
            }
        },
        validate: validateChartProps,
        render: (props, {isPartial}) => chatUiChart({...props, isPartial, height}),
        example: {
            title: 'Monthly revenue',
            type: 'column',
            xAxis: {categories: ['Jan', 'Feb', 'Mar']},
            yAxis: {title: 'USD', format: {name: 'number', prefix: '$', precision: 0}},
            series: [{name: 'Revenue', data: [182000, 205000, 231000]}]
        }
    };
}

function createRefSpec(opts: ChatUiChartSpecOptions): ChatUiComponentSpec<ChatUiChartRefSpecProps> {
    const {name = 'chart', description = REF_DESCRIPTION, height = null} = opts;

    return {
        name,
        // Getters, as the grid's are. The load and the checks read the limit live. The catalog
        // reads the description once, as it is built, so the prompt states the limit set then.
        get description() {
            const {maxRows} = CHAT_UI_CHART_DEFAULTS,
                sourceSorts = opts.sourceSorts ?? ChatKit.defaults.sourceSorts;
            return `${description.trim()} ${chartViewRule(maxRows, sourceSorts)}`;
        },
        props: {
            type: 'object',
            required: ['data', 'type', 'x', 'y'],
            additionalProperties: false,
            properties: {
                title: {type: 'string', maxLength: 120, description: 'Short title for the chart.'},
                data: {
                    type: 'string',
                    minLength: 1,
                    maxLength: 200,
                    description: 'Id of the artifact to chart - a result set a tool produced.'
                },
                // A top can reach the chart's row limit, as set when this spec is built.
                ...chatChartViewProperties({maxTop: CHAT_UI_CHART_DEFAULTS.maxRows}),
                subtitle: {
                    type: 'string',
                    maxLength: 160,
                    description: 'Short subtitle, shown in the chart under the title.'
                }
            }
        },
        get dataProps() {
            return [
                {name: 'data', consumer: 'chart' as const, maxRows: CHAT_UI_CHART_DEFAULTS.maxRows}
            ];
        },
        render: (props, context) => {
            const view =
                    props.type && props.x && !isEmpty(props.y)
                        ? (pick(props, VIEW_PROPS) as ChatChartView)
                        : null,
                load = useChatDataLoad(context, 'data', {view: view ?? {}});
            return chatUiChart({
                title: props.title,
                subtitle: props.subtitle,
                load: isString(props.data) ? load : null,
                registry: context.artifacts,
                maxRows: CHAT_UI_CHART_DEFAULTS.maxRows,
                view,
                isPartial: context.isPartial,
                height
            });
        },
        example: {
            title: 'Daily P&L',
            data: 'pnl-1',
            type: 'line',
            x: 'date',
            y: ['pnl'],
            format: {name: 'millions', precision: 1, prefix: '$', label: true}
        }
    };
}

/** Props for {@link ChatUiChart}. */
export interface ChatUiChartProps extends HoistProps, Partial<ChatUiChartSpecProps> {
    /** True while the props stream - the chart shows the points that are complete so far. */
    isPartial?: boolean;

    /**
     * Height of the chart body, in pixels. Default the `--xh-chat-chart-height` CSS variable: 220
     * px, and 160 px at compact density.
     */
    height?: number;

    /**
     * The load of a chart by reference, from `useChatDataLoad()` for a `chart`: only the columns
     * it plots, with the view applied. Takes the place of `series`.
     */
    load?: ChatDataLoadModel;

    /** The registry that holds the artifact of `load`, for the expanded chart. */
    registry?: ChatArtifactRegistry;

    /** Most rows the chart loads - `ChatUiChart.defaults.maxRows` - for the expanded chart. */
    maxRows?: number;

    /** The chart view over the artifact of `load`: its type, x column and y columns. */
    view?: ChatChartView;
}

/**
 * A chart card - the component that {@link chatUiChartSpec} renders: the title in the header
 * strip, a Hoist chart at a fixed height, Expand, and an options menu to copy the image or
 * download it, or the data as CSV. Its {@link ChartModel} is created once the chart's type and axes
 * are complete and destroyed with the component. Series load into the same model as they stream.
 *
 * An inline chart draws at most `ChatUiChart.defaults.maxInlineSeries` series, and samples each
 * one down to `maxInlinePoints` points. The expanded chart draws everything.
 */
export const [ChatUiChart, chatUiChart] = hoistCmp.withFactory<
    ChatUiChartProps,
    ChatUiChartDefaults
>({
    displayName: 'ChatUiChart',
    // Takes any model in context, as `useLocalModel()` needs a component with a model spec.
    model: uses('*', {optional: true}),
    className: 'xh-chat-ui-chart',
    defaults: CHAT_UI_CHART_DEFAULTS,

    render({className, title, type, height}) {
        const impl = useLocalModel(ChatUiChartLocalModel);
        return div({
            // A chart by reference loads once this element first scrolls into view.
            ref: impl.props.load?.ref,
            className,
            children: [cardFrame(impl, title, type, height), expandDialog(impl)]
        });
    }
});

//------------------
// Implementation
//------------------
const DESCRIPTION =
    'A chart - line, area, column, bar or pie. Use it for a series over time, a comparison ' +
    'across categories, or the parts of a whole. Prefer a grid when exact values matter more ' +
    'than the shape of the data. A pie takes one series of [name, value] pairs, for example ' +
    '{"type": "pie", "series": [{"name": "Weight", "data": [["Tech", 0.42], ["Energy", 0.18]]}]}.';

const REF_DESCRIPTION =
    'A chart of a result set that a tool produced - an artifact. Name the artifact by its id in ' +
    '`data`, and never copy its values. Pick the type, the x column and the numeric y columns - ' +
    'one series each, or one per value of `groupBy`. Filter, sort and format with the view props.';

const VIEW_PROPS = [
    'type',
    'x',
    'y',
    'groupBy',
    'stacking',
    'colorBySign',
    'sortBy',
    'filter',
    'top',
    'format'
];

const TYPE_ICONS: Partial<Record<ChatChartType, () => ReactElement>> = {
    column: () => Icon.chartBar(),
    bar: () => Icon.chartBar(),
    area: () => Icon.chartArea(),
    pie: () => Icon.chartPie()
};

type ChartLayout = Pick<
    ChatUiChartLayoutProps,
    'type' | 'xAxis' | 'yAxis' | 'stacking' | 'subtitle'
>;

/** What the card can draw: props, or why not. */
interface ChartSource {
    /** `building` until the type and axes arrive, else the state of the data. */
    state: 'building' | ChatDataLoadState;
    props: ChatUiChartLayoutProps;
    error: unknown;
}

class ChatUiChartLocalModel extends ChatUiExpandModel {
    /** The chart's model - null until its type and axes are complete. */
    @managed @observableRef accessor chartModel: ChartModel = null;

    private inlineRequest: {props: ChatUiChartSpecProps; request: ChatUiExpandRequest} = null;

    get props(): ChatUiChartProps {
        return this.componentProps as ChatUiChartProps;
    }

    get defaults(): ChatUiChartDefaults {
        return ChatUiChart.defaults;
    }

    @computed
    get source(): ChartSource {
        const {load, view, isPartial, type, xAxis, yAxis, series} = this.props;
        if (!load) {
            // The model writes the series after the axes, so the axes are complete once the series
            // begin.
            if (isPartial && series == null) return {state: 'building', props: null, error: null};
            return {state: 'ready', props: {type, xAxis, yAxis, series}, error: null};
        }

        if (!view) return {state: 'building', props: null, error: null};
        const {state, frame, error} = load;
        if (state === 'refused') return {state, props: null, error: load.refusal};
        if (state !== 'ready') return {state, props: null, error};
        // The load checked the view, and applied its filter, sort and top.
        const plotted = omit(view, ['filter', 'sortBy', 'top']) as ChatChartView;
        return {state: 'ready', props: toChartProps(frame, plotted), error: null};
    }

    /** The props the inline chart draws, and how many series it leaves out. */
    @computed
    get limited(): {props: ChatUiChartLayoutProps; hiddenSeries: number} {
        const {props} = this.source;
        if (!props) return {props: null, hiddenSeries: 0};
        const {maxInlineSeries, maxInlinePoints} = this.defaults;
        return limitChartProps(props, maxInlineSeries, maxInlinePoints);
    }

    /** The chart's type and axes, once complete. */
    @computed
    get layout(): ChartLayout {
        const {props} = this.limited;
        if (!props) return null;
        const {type, xAxis, yAxis, stacking} = props;
        return {type, xAxis, yAxis, stacking, subtitle: this.props.subtitle};
    }

    @computed
    get series() {
        const {props} = this.limited;
        return props ? toSeries(props, !this.props.load && !!this.props.isPartial) : [];
    }

    /** True while the model still writes the series inline. */
    get isStreaming(): boolean {
        return !this.props.load && !!this.props.isPartial;
    }

    override onLinked() {
        super.onLinked();
        this.addReaction(
            {
                // Compare the layout, not the Highcharts options, whose formatters are new
                // functions on every change of the props.
                track: () => this.layout,
                run: layout => this.updateChartModel(layout),
                equals: 'structural',
                fireImmediately: true
            },
            {
                track: () => [this.chartModel, this.series] as const,
                run: ([chartModel, series]) => chartModel?.setSeries(series),
                fireImmediately: true
            }
        );
    }

    /** Open the chart in the side panel, or a dialog. */
    openExpanded(opener: HTMLElement) {
        const request = this.createRequest();
        if (request) this.expand(request, opener);
    }

    /** The chart's rows as a table, or null if the full grid cannot show them. */
    get tableRequest(): ChatUiExpandRequest {
        const {load, registry, view, title} = this.props,
            artifact = load?.artifact;
        if (!artifact || !registry) return null;
        const tableView = toTableView(view, artifact.columns);
        return planFullGrid(registry, artifact.id, tableView)?.type === 'refused'
            ? null
            : {type: 'table', artifactId: artifact.id, view: tableView, registry, title};
    }

    /** Open the chart's data as a table - for a result it cannot chart. */
    openTable(opener: HTMLElement) {
        const request = this.tableRequest;
        if (request) this.expand(request, opener);
    }

    /** Load the rows again, after they failed. */
    retry() {
        this.props.load?.retry();
    }

    private createRequest(): ChatUiExpandRequest {
        const {load, registry, view, title, subtitle, maxRows} = this.props;
        if (load) {
            const artifactId = load.artifact?.id;
            return registry && view && artifactId
                ? {type: 'chart', artifactId, view, registry, title, subtitle, maxRows}
                : null;
        }

        // The inline series, as an artifact of their own - made again only if they change.
        const props = this.props as ChatUiChartSpecProps;
        if (this.inlineRequest?.props.series !== props.series) {
            const {artifact, view: inlineView} = toChartArtifact(props);
            this.inlineRequest = {
                props,
                request: {
                    type: 'chart',
                    artifactId: artifact.id,
                    view: inlineView,
                    registry: this.setInlineRegistry(
                        new ChatArtifactRegistry({artifacts: [artifact]})
                    ),
                    title,
                    subtitle
                }
            };
        }
        return this.inlineRequest.request;
    }

    @action
    private updateChartModel(layout: ChartLayout) {
        const highchartsConfig = layout ? toHighchartsConfig(layout) : null;
        if (!highchartsConfig) {
            XH.safeDestroy(this.chartModel);
            this.chartModel = null;
        } else if (this.chartModel) {
            this.chartModel.setHighchartsConfig(highchartsConfig);
        } else {
            this.chartModel = new ChartModel({xhImpl: true, highchartsConfig});
        }
    }
}

function cardFrame(
    impl: ChatUiChartLocalModel,
    title: string,
    type: ChatChartType,
    height: number
): ReactNode {
    const {state, error} = impl.source,
        chartType = impl.props.view?.type ?? type,
        icon = TYPE_ICONS[chartType]?.() ?? Icon.chartLine(),
        body = (item: ReactNode) =>
            div({
                className: 'xh-chat-ui-chart__body',
                style: height ? {height} : null,
                children: item
            });

    if (state === 'building' && !title) {
        const typeName = chartType ? `${chartType} chart` : 'chart';
        return chatUiFrame({status: `Building ${typeName}…`, children: body(null)});
    }

    if (state === 'building' || state === 'waiting' || state === 'loading') {
        return chatUiFrame({
            title,
            icon,
            children: body(chatUiSkeleton(null)),
            footer: impl.props.load
                ? div({className: 'xh-chat-ui-chart__busy', children: 'Loading rows…'})
                : null
        });
    }

    if (state === 'refused') {
        return chatUiFrame({title, icon, children: body(nothingToChart(impl, error as string))});
    }

    if (state !== 'ready') {
        const canRetry = state === 'failed';
        return chatUiFrame({
            title,
            icon,
            children: body(
                div({
                    className: 'xh-chat-ui-center',
                    role: 'alert',
                    children: errorMessage({
                        error: error ?? {},
                        title: 'Chart unavailable',
                        message: getUnavailableText(state, error),
                        actionFn: canRetry ? () => impl.retry() : null,
                        actionButtonProps: canRetry ? {text: 'Retry', icon: Icon.refresh()} : null
                    })
                })
            )
        });
    }

    const {chartModel} = impl,
        {hiddenSeries, props} = impl.limited,
        shownSeries = props.series?.length ?? 0,
        isOpen = impl.isOpenInPanel,
        canExpand = !impl.isStreaming,
        onExpand = (opener: HTMLElement) => impl.openExpanded(opener);

    return chatUiFrame({
        title,
        icon,
        meta: hiddenSeries
            ? `First ${shownSeries} of ${shownSeries + hiddenSeries} series`
            : (props.yAxis?.title ?? null),
        headerItems: canExpand
            ? [
                  isOpen
                      ? div({
                            key: 'open',
                            className: 'xh-chat-ui-chart__open',
                            children: 'Expanded'
                        })
                      : null,
                  chatUiExpandButton({
                      title,
                      isActive: isOpen,
                      onClick: onExpand,
                      onClose: () => impl.closeInPanel()
                  }),
                  chartMenuButton({
                      key: 'menu',
                      chartModel,
                      onExpand: () => impl.openExpanded(null)
                  })
              ]
            : [],
        children: body(
            chartModel
                ? div({
                      className: 'xh-chat-ui-chart__plot',
                      // Names the chart for screen readers, which otherwise hear only "Created
                      // with Highcharts". Download CSV in the options menu has the data.
                      role: 'img',
                      'aria-label': getAriaLabel(title, chartType, shownSeries),
                      children: chart({model: chartModel})
                  })
                : chatUiSkeleton(null)
        )
    });
}

// Why the chart's plan was refused, with the table offered if the full grid can show it.
function nothingToChart(impl: ChatUiChartLocalModel, reason: string): ReactNode {
    return div({
        className: 'xh-chat-ui-center',
        role: 'note',
        children: [
            Icon.chartBar({className: 'xh-chat-ui-chart__empty-icon'}),
            div({className: 'xh-chat-ui-center__title', children: 'Chart unavailable'}),
            div(reason),
            impl.tableRequest
                ? button({
                      icon: Icon.grid(),
                      text: 'Show as Table',
                      outlined: true,
                      onClick: e => impl.openTable(e.currentTarget as HTMLElement)
                  })
                : null
        ]
    });
}

function getUnavailableText(state: string, error: unknown): string {
    switch (state) {
        case 'missing':
            return getMissingDataText('chart');
        case 'failed':
            return "The chart's rows could not be loaded.";
        default:
            return Array.isArray(error) ? error.join('; ') : 'This chart could not be shown.';
    }
}

function getAriaLabel(title: string, type: ChatChartType, seriesCount: number): string {
    const kind = type ? `${capitalize(type)} chart` : 'Chart',
        series = seriesCount === 1 ? '1 series' : `${seriesCount} series`;
    return title ? `${title}: ${kind.toLowerCase()} of ${series}` : `${kind} of ${series}`;
}
