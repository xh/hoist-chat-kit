import {isArray, omit} from 'lodash';
import type {ReactNode} from 'react';
import {
    type ChartColor,
    type ChartDashStyle,
    type ChartLegendSpec,
    type ChartTooltipSpec,
    type ValueLineSpec,
    xyChart,
    type XYChartConfig,
    XYChartModel,
    type XYMarkerSpec,
    type XYSeriesType
} from '@xh/hoist/cmp/chart';
// Hoist preview APIs, used by design - see D141 in DECISIONS.md.
import {type XYChartSpec, XY_SERIES_TYPES} from '@xh/hoist/cmp/chart/impl/XYChartSpec';
import {div} from '@xh/hoist/cmp/layout';
import {hoistCmp, type PlainObject, useLocalModel, uses} from '@xh/hoist/core';
import {Icon} from '@xh/hoist/icon';
import type {FormatRef} from '@xh/hoist/format';
import type {ChatXYChartRequest} from '../../../core';
import {
    chatDataViewProperties,
    chatUiFormatSchema,
    type ChatDataColumn,
    type ChatDataFilter,
    type ChatUiComponentSpec
} from '../../../genui';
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
    CHART_DATA_SCHEMA,
    CHART_FIELD_SCHEMA,
    CHART_ID_SCHEMA,
    CHART_LABEL_SCHEMA,
    CHART_LEGEND_SCHEMA,
    CHART_SERIES_DISPLAY_PROPERTIES,
    CHART_VALUE_COLOR_SCHEMA,
    CHART_VALUE_LINES_SCHEMA,
    chartAxisProperties,
    chartSeriesFormatSchema,
    type ChatUiChartFrameFields,
    getOfferedSeriesTypes
} from './impl/ChatUiChartRows';
import {expandDialog} from './impl/ChatUiExpand';
import {
    findXYDataProblems,
    getXYChartNoun,
    getXYFrameFields,
    getXYStoreTypes,
    toXYChartSpec,
    validateXYChartProps
} from './impl/ChatUiXYData';
import type {ChatDataFrame} from '../../../genui';
import type {ChatUiChartConfig, ChatUiSpecOptions, ChatUiValueColors} from './Types';
import './ChatUiChart.scss';

/** A series of a {@link ChatUiXYChart}, as written by the model. */
export interface ChatUiXYSeries {
    /** The numeric column of the y values. */
    field: string;
    /** Name in the legend and the tooltip. */
    name?: string;
    /** `scatter` (default), `bubble`, or `line` or `spline` to join the points in order of x. */
    type?: XYSeriesType;
    /** A column whose values each make a series of `field`. */
    splitBy?: string;
    /** Bubble only, and required for a bubble: the numeric column that sizes each point. */
    sizeField?: string;
    /** The id of the value axis. Default the first. */
    axis?: string;
    /** `positive`, `negative`, `neutral`, or a palette color, `series1` to `series10`. */
    color?: ChartColor;
    /**
     * How the values display in tooltips: a Hoist number format reference. Default the format of
     * its axis, else the format of its column.
     */
    format?: FormatRef;
    /** True to draw each point's label beside it. Needs the chart's `labelField`. */
    showLabels?: boolean;
    /** Unique id, for another series' `linkedTo`. Default the field, and its `splitBy` if any. */
    id?: string;
    /** The point marker: its symbol and radius, as Hoist's. */
    marker?: XYMarkerSpec;
    /** Line width in pixels, for line and spline series. */
    lineWidth?: number;
    dashStyle?: ChartDashStyle;
    /** Bubble only: how the size displays in tooltips, as a Hoist number format reference. */
    sizeFormat?: FormatRef;
    /** True to hide the series until the user shows it. */
    hidden?: boolean;
    /** Id of a series to show and hide with. This series has no legend item of its own. */
    linkedTo?: string;
}

/** The x axis of a {@link ChatUiXYChart}, as written by the model. */
export interface ChatUiXYAxis {
    title?: string;
    /** Default `datetime` for an x column of dates, else `linear`. */
    type?: 'linear' | 'logarithmic' | 'datetime';
    /**
     * How the x values display: a Hoist number format reference, or a date format for dates.
     * Default the format of the x column.
     */
    format?: FormatRef;

    /** Lowest x shown: a number, or an ISO date or date-time on a date axis. */
    min?: number | string;

    /** Highest x shown: a number, or an ISO date or date-time on a date axis. */
    max?: number | string;
}

/** A value axis of a {@link ChatUiXYChart}, as written by the model. */
export interface ChatUiXYValueAxis {
    /** Id of the axis, which a series and a value line name. */
    id: string;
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

/** A vertical reference line of a {@link ChatUiXYChart}, as written by the model. */
export interface ChatUiXYLine {
    /** A number, or an ISO date on an x axis of dates. */
    value: number | string;
    label?: string;
    color?: 'positive' | 'negative' | 'neutral';
    dashStyle?: 'solid' | 'dash' | 'dot';
}

/** Props of a {@link ChatUiXYChart}, as written by the model - in this order. */
export interface ChatUiXYChartSpecProps {
    /** The id of an artifact, or the rows themselves, such as the result of a `Query()`. */
    data: string | PlainObject[];

    /** The x column: numbers, or dates. Each row is one point. */
    xField: string;

    /** The series: a numeric column name, or an object with a `field` and options. */
    series: (string | ChatUiXYSeries)[];

    /** Title shown above the chart. */
    title?: string;

    /** The x axis: its title, type, format and range. */
    xAxis?: ChatUiXYAxis;

    /** Value axes. Default one, `main`, on the left. */
    axes?: ChatUiXYValueAxis[];

    /** The column that names each point, at the head of its tooltip. */
    labelField?: string;

    /**
     * Horizontal reference lines. A line takes a value color, `positive`, `negative` or `neutral`.
     * Default `neutral`.
     */
    valueLines?: ValueLineSpec[];

    /** Vertical reference lines, at x values. */
    xLines?: ChatUiXYLine[];

    /** Conditions a row must all meet. */
    filter?: ChatDataFilter[];

    /** Subtitle, shown in the chart under the title. */
    subtitle?: string;

    /**
     * The legend, as Hoist's. One with a `position` shows, even for one series, unless it sets
     * `enabled: false`. A legend in the app's `chartConfig` takes no such rule.
     */
    legend?: ChartLegendSpec;

    /** The tooltip, as Hoist's. An XY chart's tooltip shows one point. */
    tooltip?: Omit<ChartTooltipSpec, 'mode'>;
}

/** Options for {@link chatUiXYChartSpec}. */
export interface ChatUiXYChartSpecOptions extends ChatUiSpecOptions {
    /**
     * Most rows the chart takes inline: rows the model writes, or the result of a `Query()`. Rows
     * written out stop at the catalog's `limits.maxInlineRows` if lower. A chart by reference
     * loads up to `ChatUiChart.defaults.maxRows` instead. Default 5,000.
     */
    maxRows?: number;

    /** Most series the model may declare. A split series counts once. Default 8. */
    maxSeries?: number;

    /**
     * Series types the model may use. Default the types that the page's Highcharts can draw:
     * `bubble` only with the `highcharts-more` module. With no Highcharts installed, as in a build
     * script, every type. Set it where the app installs only some modules, so that the browser
     * and a catalog export agree. It must list at least one type, else the spec throws.
     */
    seriesTypes?: XYSeriesType[];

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
     * Config for this spec's Hoist `XYChartModel`s, in the card and expanded. Replaces
     * `ChatUiChart.defaults.xyChartConfig` - see `timeSeriesChartConfig` there.
     */
    chartConfig?: ChatUiChartConfig<XYChartConfig>;

    /**
     * Height of the chart body, in pixels. Default the `--xh-chat-chart-height` CSS variable: 220
     * px, and 160 px at compact density.
     */
    height?: number;
}

/**
 * An XY chart component for a {@link ChatUiCatalog}, drawn by Hoist's `XYChartModel`: one point
 * per row, a numeric column against another, as a scatter, a bubble or a line. The model names an
 * artifact by id, or passes rows - the result of an OpenUI `Query()`, or a short list it writes
 * out. It picks the x column and the series, and may split a series by a column, size bubbles by
 * a column, name each point by a column, and add reference lines on either axis.
 *
 * Rows never merge: two rows with the same x are two points. Expand opens the full chart in the
 * chat's side panel or a dialog, where the user can zoom on both axes.
 *
 * A bubble series needs the Highcharts `highcharts-more` module, installed by the app - see
 * Hoist's `cmp/chart` README. Without it, a bubble shows Hoist's error placeholder, so the spec
 * offers `bubble` only where Highcharts has the module, or as `seriesTypes` allows.
 *
 * The model's tool is `show_xy_chart`, or `show_<name>` with a `name` of your own.
 */
export function chatUiXYChartSpec(
    opts: ChatUiXYChartSpecOptions = {}
): ChatUiComponentSpec<ChatUiXYChartSpecProps> {
    const {
            name = 'xyChart',
            maxRows = 5_000,
            maxSeries = 8,
            height = null,
            valueColors,
            splitLimit,
            chartConfig
        } = opts,
        seriesTypes = getOfferedSeriesTypes(XY_SERIES_TYPES, opts.seriesTypes, 'chatUiXYChartSpec'),
        description = opts.description ?? getDescription(seriesTypes);

    return {
        name,
        toolName: name === 'xyChart' ? 'show_xy_chart' : null,
        kitComponent: 'xyChart',
        // Getters, as the grid's are. The load and the checks read the limit live. The catalog
        // reads the description once, as it is built, so the prompt states the limit set then.
        get description() {
            return `${description.trim()} ${wholeChartRule(CHAT_UI_CHART_DEFAULTS.maxRows)}`;
        },
        props: {
            type: 'object',
            required: ['data', 'xField', 'series'],
            additionalProperties: false,
            properties: {
                data: CHART_DATA_SCHEMA,
                xField: {
                    type: 'string',
                    minLength: 1,
                    maxLength: 100,
                    description: 'The x column, of numbers or dates. Each row is one point.'
                },
                series: {
                    type: 'array',
                    minItems: 1,
                    maxItems: maxSeries,
                    description: SERIES_DESCRIPTION,
                    items: {anyOf: [CHART_FIELD_SCHEMA, seriesSchema(seriesTypes)]}
                },
                title: {type: 'string', maxLength: 120, description: 'Short title.'},
                xAxis: {
                    type: 'object',
                    additionalProperties: false,
                    description: 'The x axis. Default a date axis for dates, else linear.',
                    properties: {
                        title: CHART_LABEL_SCHEMA,
                        type: {enum: ['linear', 'logarithmic', 'datetime']},
                        format: chatUiFormatSchema({
                            description:
                                'Format of the x values: a number format, or a date format for ' +
                                'dates. Default the format of the column.'
                        }),
                        min: X_VALUE_SCHEMA,
                        max: X_VALUE_SCHEMA
                    }
                },
                axes: {
                    type: 'array',
                    maxItems: 4,
                    description: 'Value axes. Default one, with the id "main".',
                    items: {
                        type: 'object',
                        required: ['id'],
                        additionalProperties: false,
                        properties: {
                            id: CHART_ID_SCHEMA,
                            side: {enum: ['left', 'right']},
                            ...chartAxisProperties(),
                            type: {enum: ['linear', 'logarithmic']}
                        }
                    }
                },
                labelField: {
                    ...CHART_FIELD_SCHEMA,
                    description: 'The column that names each point, as a fund or a ticker.'
                },
                valueLines: CHART_VALUE_LINES_SCHEMA,
                xLines: {
                    type: 'array',
                    maxItems: 10,
                    description: 'Vertical lines at x values, such as a threshold.',
                    items: {
                        type: 'object',
                        required: ['value'],
                        additionalProperties: false,
                        properties: {
                            value: X_VALUE_SCHEMA,
                            label: CHART_LABEL_SCHEMA,
                            color: CHART_VALUE_COLOR_SCHEMA,
                            dashStyle: CHART_DASH_SCHEMA
                        }
                    }
                },
                filter: chatDataViewProperties().filter,
                subtitle: {
                    type: 'string',
                    maxLength: 160,
                    description: 'Short subtitle, shown in the chart under the title.'
                },
                legend: CHART_LEGEND_SCHEMA,
                tooltip: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {enabled: {type: 'boolean'}}
                }
            }
        },
        get dataProps() {
            return [
                {name: 'data', consumer: 'chart' as const, maxRows: CHAT_UI_CHART_DEFAULTS.maxRows}
            ];
        },
        rowProps: [{name: 'data', maxInlineRows: maxRows}],
        validate: validateXYChartProps,
        render: ({data, ...props}, context) => {
            const {isPartial, isLoading, artifacts} = context,
                load = useChartCardLoad(
                    context,
                    data,
                    props.filter,
                    getXYFrameFields(props).fields
                );
            return chatUiXYChart({
                ...props,
                rows: isArray(data) ? data : null,
                load,
                registry: artifacts,
                maxRows: CHAT_UI_CHART_DEFAULTS.maxRows,
                valueColors,
                splitLimit,
                chartConfig,
                isPartial,
                isLoading,
                height
            });
        },
        example: {
            data: 'funds-1',
            xField: 'volatility',
            series: [{field: 'return', splitBy: 'strategy'}],
            title: 'Return vs. volatility',
            labelField: 'fund'
        }
    };
}

/** Props for {@link ChatUiXYChart}. */
export interface ChatUiXYChartProps
    extends ChatUiChartCardProps, Partial<Omit<ChatUiXYChartSpecProps, 'data'>> {}

/**
 * An XY chart card - the component that {@link chatUiXYChartSpec} renders: the title in the
 * header strip, a Hoist XY chart at a fixed height, Expand, and an options menu to copy the image
 * or download it, or the data as CSV. Its `XYChartModel` is created once the props are complete
 * and the rows are at hand, and destroyed with the card.
 */
export const [ChatUiXYChart, chatUiXYChart] = hoistCmp.withFactory<ChatUiXYChartProps>({
    displayName: 'ChatUiXYChart',
    // Takes any model in context, as `useLocalModel()` needs a component with a model spec.
    model: uses('*', {optional: true}),
    className: 'xh-chat-ui-xy-chart',

    render({className, title, height}) {
        const impl = useLocalModel(ChatUiXYChartLocalModel);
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
// The default description. It names `bubble` only where the page can draw one.
function getDescription(seriesTypes: XYSeriesType[]): string {
    const types = seriesTypes.includes('bubble')
        ? '`bubble` sizes each point by `sizeField`, and `line` joins the points in order of x.'
        : '`line` joins the points in order of x.';
    return (
        'One point per row, one numeric column against another, such as return against ' +
        'volatility, yield against duration, or price against volume. Use it to show how two ' +
        'measures relate, to compare items on two measures, or to find outliers. Name the x ' +
        `column in \`xField\`, and a numeric column per series. ${types} Values over time belong ` +
        'in a time series chart, and one value per category in a category chart.'
    );
}

const SERIES_DESCRIPTION =
        'A numeric column, or {field, ...}. splitBy makes a series per value of a column, such ' +
        'as one color per sector. Colors: positive, negative, neutral, series1 to series10.',
    // A "YYYY-MM-DD" date, or an ISO date-time.
    DATE_SCHEMA = {type: 'string', maxLength: 30, pattern: '^\\d{4}-\\d{2}-\\d{2}'},
    // An x value: a number, or a date on a date axis.
    X_VALUE_SCHEMA = {anyOf: [{type: 'number'}, DATE_SCHEMA]};

// A series as an object. Its format takes the format names registered when this runs.
function seriesSchema(types: XYSeriesType[]): PlainObject {
    return {
        type: 'object',
        required: ['field'],
        additionalProperties: false,
        properties: {
            field: CHART_FIELD_SCHEMA,
            name: CHART_LABEL_SCHEMA,
            type: {enum: types},
            splitBy: CHART_FIELD_SCHEMA,
            sizeField: {
                ...CHART_FIELD_SCHEMA,
                description: 'Bubble only, and required: the numeric column that sizes each point.'
            },
            axis: CHART_ID_SCHEMA,
            color: CHART_COLOR_SCHEMA,
            format: chartSeriesFormatSchema(),
            showLabels: {
                type: 'boolean',
                description: "True to draw each point's label beside it. Needs labelField."
            },
            marker: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    symbol: {enum: ['circle', 'square', 'diamond', 'triangle', 'triangle-down']},
                    radius: {type: 'number', minimum: 1, maximum: 20}
                }
            },
            dashStyle: CHART_DASH_SCHEMA,
            sizeFormat: chatUiFormatSchema({
                type: 'number',
                description: 'Bubble only: number format of the size in tooltips.'
            }),
            ...CHART_SERIES_DISPLAY_PROPERTIES
        }
    };
}

class ChatUiXYChartLocalModel extends ChatUiChartCardModel<XYChartModel> {
    override get props(): ChatUiXYChartProps {
        return this.componentProps as ChatUiXYChartProps;
    }

    protected override get chartKind() {
        return 'xy' as const;
    }

    /** Open the full chart in the side panel, or a dialog. */
    openExpanded(opener: HTMLElement) {
        const {chartModel, props} = this,
            target = this.getTarget();
        if (!target || !chartModel) return;
        const request: ChatXYChartRequest = {
            type: 'xyChart',
            ...target,
            props: omit(props, CHART_CARD_PROPS),
            title: props.title,
            maxRows: props.maxRows,
            valueColors: this.valueColors,
            splitLimit: this.splitLimit,
            chartConfig: props.chartConfig
        };
        this.expand(request, opener);
    }

    //------------------
    // Implementation
    //------------------
    protected override getFrameFields(): ChatUiChartFrameFields {
        return getXYFrameFields(this.props);
    }

    protected override findDataProblems(columns: ChatDataColumn[]): string[] {
        return findXYDataProblems(this.props, columns);
    }

    protected override toSpec(frame: ChatDataFrame): XYChartSpec {
        return toXYChartSpec(omit(this.props, CHART_CARD_PROPS), {
            frame,
            valueColors: this.valueColors,
            splitLimit: this.splitLimit
        });
    }

    protected override getStoreTypes(frame: ChatDataFrame): Record<string, string> {
        return getXYStoreTypes(frame.columns, this.props.xField);
    }

    protected override createChartModel(config: PlainObject): XYChartModel {
        return new XYChartModel(config as XYChartConfig);
    }
}

function cardFrame(impl: ChatUiXYChartLocalModel, title: string, height: number): ReactNode {
    const {chartModel, props} = impl,
        noun = getXYChartNoun(props);
    return chartCardFrame(impl, {
        title,
        height,
        icon: Icon.chartLine(),
        noun,
        meta: null,
        ariaLabel: getChartAriaLabel(title, noun, impl.seriesCount),
        renderChart: () => xyChart({model: chartModel}),
        onExpand: opener => impl.openExpanded(opener)
    });
}
