import {isArray, omit} from 'lodash';
import type {ReactElement, ReactNode} from 'react';
import {
    categoryChart,
    type CategoryChartConfig,
    CategoryChartModel,
    type CategoryChartType,
    type CategorySeriesType,
    type ChartColor,
    type ChartDashStyle,
    type ChartLegendSpec,
    type ChartTooltipSpec,
    type ValueLineSpec
} from '@xh/hoist/cmp/chart';
// Hoist preview APIs, used by design - see D141 in DECISIONS.md.
import type {CategoryChartSpec} from '@xh/hoist/cmp/chart/impl/CategoryChartSpec';
import {
    CATEGORY_CHART_TYPES,
    CATEGORY_SERIES_TYPES
} from '@xh/hoist/cmp/chart/impl/CategorySpecSupport';
import {div} from '@xh/hoist/cmp/layout';
import {hoistCmp, type PlainObject, useLocalModel, uses} from '@xh/hoist/core';
import {Icon} from '@xh/hoist/icon';
import {action} from '@xh/hoist/mobx';
import type {FormatRef} from '@xh/hoist/format';
import type {ChatCategoryChartRequest} from '../../../core';
import {
    chatDataViewProperties,
    chatUiFormatSchema,
    type ChatDataColumn,
    type ChatDataFilter,
    type ChatDataFrame,
    type ChatUiComponentSpec
} from '../../../genui';
import {
    type ChatUiCategoryStacking,
    findCategoryDataProblems,
    findCategoryRowProblems,
    getCategoryChartNoun,
    getCategoryKitDefaults,
    getUniformSeriesType,
    getCategoryStoreTypes,
    getCategoryFrameFields,
    toCategoryChartSpec,
    toChartType,
    toStacking,
    validateCategoryChartProps
} from './impl/ChatUiCategoryData';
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
    type ChatUiChartFrameFields,
    getOfferedSeriesTypes
} from './impl/ChatUiChartRows';
import {expandDialog} from './impl/ChatUiExpand';
import {resolveChartConfig} from './impl/ChatUiChartConfig';
import type {ChatUiChartConfig, ChatUiSpecOptions, ChatUiValueColors} from './Types';
import './ChatUiChart.scss';

/** A series of a {@link ChatUiCategoryChart}, as written by the model. */
export interface ChatUiCategorySeries {
    /** The numeric column to plot. */
    field: string;
    /** Name in the legend and the tooltip. */
    name?: string;
    /** A type of its own, over the chart's `type`, for a combo such as a line over columns. */
    type?: CategorySeriesType;
    /** A column whose values each make a series of `field`. */
    splitBy?: string;
    /** The id of the value axis. Default the first. */
    axis?: string;
    /** `positive`, `negative`, `neutral`, or a palette color, `series1` to `series10`. */
    color?: ChartColor;
    /** `sign` to color values at or above zero positive, and those below negative, as for P&L. */
    colorBy?: 'sign';
    /**
     * How the values display in tooltips: a Hoist number format reference. Default the format of
     * its axis, else the format of its column.
     */
    format?: FormatRef;
    /** A waterfall's boolean column that marks a total row: the sum of every value before it. */
    sumField?: string;
    /** A waterfall's boolean column that marks a subtotal row: the sum since the last one. */
    intermediateSumField?: string;
    /** Unique id, for another series' `linkedTo`. Default the field, and its `splitBy` if any. */
    id?: string;
    /** Line width in pixels, for line, spline and area series. */
    lineWidth?: number;
    dashStyle?: ChartDashStyle;
    /** True to hide the series until the user shows it. */
    hidden?: boolean;
    /** Id of a series to show and hide with. This series has no legend item of its own. */
    linkedTo?: string;
}

/** A value axis of a {@link ChatUiCategoryChart}, as written by the model. */
export interface ChatUiCategoryAxis {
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

/** Props of a {@link ChatUiCategoryChart}, as written by the model - in this order. */
export interface ChatUiCategoryChartSpecProps {
    /** The id of an artifact, or the rows themselves, such as the result of a `Query()`. */
    data: string | PlainObject[];

    /** The column that names each row's category. Categories show in row order. */
    categoryField: string;

    /** The series: a numeric column name, or an object with a `field` and options. */
    series: (string | ChatUiCategorySeries)[];

    /** Title shown above the chart. */
    title?: string;

    /**
     * The type of every series that sets none of its own. `bar` is horizontal. Default a type that
     * every series sets, else the `type` of the app's `chartConfig`, else `column`, or the first
     * type that the spec's `seriesTypes` option allows.
     */
    type?: CategoryChartType;

    /** Stack the series of the chart's `type`: `normal` stacks values, `percent` their shares. */
    stacking?: ChatUiCategoryStacking;

    /** Value axes. Default one, `main`, on the left. */
    axes?: ChatUiCategoryAxis[];

    /**
     * Horizontal reference lines. A line takes a value color, `positive`, `negative` or `neutral`.
     * Default `neutral`.
     */
    valueLines?: ValueLineSpec[];

    /** Conditions a row must all meet. */
    filter?: ChatDataFilter[];

    /**
     * How a category column of dates displays, on the axis and in tooltips: a Hoist date format
     * reference, such as `{name: 'date', fmt: 'MMM YYYY'}`. Dates that show the same label share
     * one category. Default the format of the category column, if it shows each date as a label of
     * its own, else the ISO date.
     */
    categoryFormat?: FormatRef;

    /** Subtitle, shown in the chart under the title. */
    subtitle?: string;

    /** Title of the category axis. Default none, as the labels name the categories. */
    categoryTitle?: string;

    /**
     * The legend, as Hoist's. One with a `position` shows, even for one series, unless it sets
     * `enabled: false`. A legend in the app's `chartConfig` takes no such rule.
     */
    legend?: ChartLegendSpec;

    /** The tooltip, as Hoist's. */
    tooltip?: ChartTooltipSpec;

    /**
     * False to hide the chart type switch of the expanded chart. Default the spec's option of this
     * name, else `ChatUiChart.defaults.showTypeSwitch`.
     */
    showTypeSwitch?: boolean;

    /**
     * False to hide the stacking switch of the expanded chart. Default the spec's option of this
     * name, else `ChatUiChart.defaults.showStackingSwitch`.
     */
    showStackingSwitch?: boolean;
}

/** Options for {@link chatUiCategoryChartSpec}. */
export interface ChatUiCategoryChartSpecOptions extends ChatUiSpecOptions {
    /**
     * Most rows the chart takes inline: rows the model writes, or the result of a `Query()`. Rows
     * written out stop at the catalog's `limits.maxInlineRows` if lower. A chart by reference
     * loads up to `ChatUiChart.defaults.maxRows` instead. Default 5,000.
     */
    maxRows?: number;

    /** Most series the model may declare. A split series counts once. Default 8. */
    maxSeries?: number;

    /**
     * Series types the model may use, as a series' `type` and as the chart's. The chart's `type`
     * also takes `bar` and `pie`. Default the types that the page's Highcharts can draw:
     * `waterfall` only with the `highcharts-more` module. With no Highcharts installed, as in a
     * build script, every type. Set it where the app installs only some modules, so that the
     * browser and a catalog export agree. It must list at least one type, else the spec throws.
     * Without `column`, the chart's default type is the first type allowed, in the order of
     * {@link CategorySeriesType} and not of this list.
     */
    seriesTypes?: CategorySeriesType[];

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
     * Config for this spec's Hoist `CategoryChartModel`s, in the card and expanded. Replaces
     * `ChatUiChart.defaults.categoryChartConfig` - see `timeSeriesChartConfig` there.
     */
    chartConfig?: ChatUiChartConfig<CategoryChartConfig>;

    /**
     * True to show the chart type switch of the expanded chart. The model's `showTypeSwitch`
     * wins. Default `ChatUiChart.defaults.showTypeSwitch`.
     */
    showTypeSwitch?: boolean;

    /**
     * True to show the stacking switch of the expanded chart. The model's `showStackingSwitch`
     * wins. Default `ChatUiChart.defaults.showStackingSwitch`.
     */
    showStackingSwitch?: boolean;

    /**
     * Height of the chart body, in pixels. Default the `--xh-chat-chart-height` CSS variable: 220
     * px, and 160 px at compact density.
     */
    height?: number;
}

/**
 * A category chart component for a {@link ChatUiCatalog}, drawn by Hoist's `CategoryChartModel`:
 * values across named categories, as columns, bars, lines, areas, a pie or a waterfall. The model
 * names an artifact by id, or passes rows - the result of an OpenUI `Query()`, or a short list it
 * writes out. It picks the category column and the series, and may split a series by a column,
 * stack the series, give a series a type and an axis of its own for a combo chart, and mark the
 * total and subtotal rows of a waterfall.
 *
 * Categories show in the order of the rows. Expand opens the full chart in the chat's side panel
 * or a dialog, by default with a switch for the types that fit its series and one for the
 * stacking. The model can hide either, and the app sets its own defaults with `chartConfig`.
 * `type` and `stacking` are state props: the switches write them back, and an OpenUI `$variable`
 * can drive either.
 *
 * A waterfall needs the Highcharts `highcharts-more` module, installed by the app - see Hoist's
 * `cmp/chart` README. Without it, a waterfall shows Hoist's error placeholder, so the spec offers
 * `waterfall` only where Highcharts has the module, or as `seriesTypes` allows.
 *
 * The model's tool is `show_category_chart`, or `show_<name>` with a `name` of your own.
 */
export function chatUiCategoryChartSpec(
    opts: ChatUiCategoryChartSpecOptions = {}
): ChatUiComponentSpec<ChatUiCategoryChartSpecProps> {
    const {
            name = 'categoryChart',
            maxRows = 5_000,
            maxSeries = 8,
            height = null,
            valueColors,
            splitLimit,
            chartConfig,
            showTypeSwitch,
            showStackingSwitch
        } = opts,
        seriesTypes = getOfferedSeriesTypes(
            CATEGORY_SERIES_TYPES,
            opts.seriesTypes,
            'chatUiCategoryChartSpec'
        ),
        hasWaterfall = seriesTypes.includes('waterfall'),
        // Column where allowed, as it comes first, else the first type allowed.
        defaultType = seriesTypes[0],
        description = opts.description ?? getDescription(hasWaterfall);

    return {
        name,
        toolName: name === 'categoryChart' ? 'show_category_chart' : null,
        kitComponent: 'categoryChart',
        // Getters, as the grid's are. The load and the checks read the limit live. The catalog
        // reads the description once, as it is built, so the prompt states the limit set then.
        get description() {
            return `${description.trim()} ${wholeChartRule(CHAT_UI_CHART_DEFAULTS.maxRows)}`;
        },
        props: {
            type: 'object',
            required: ['data', 'categoryField', 'series'],
            additionalProperties: false,
            properties: {
                data: CHART_DATA_SCHEMA,
                categoryField: {
                    ...CHART_FIELD_SCHEMA,
                    description: 'The category column, shown in row order.'
                },
                series: {
                    type: 'array',
                    minItems: 1,
                    maxItems: maxSeries,
                    description:
                        CHART_SERIES_DESCRIPTION +
                        ' A type and axis make a combo, such as a line on a right axis.' +
                        (hasWaterfall
                            ? ' sumField, intermediateSumField: boolean columns that mark ' +
                              'waterfall totals and subtotals.'
                            : ''),
                    items: {anyOf: [CHART_FIELD_SCHEMA, seriesSchema(seriesTypes)]}
                },
                title: {type: 'string', maxLength: 120, description: 'Short title.'},
                type: {
                    // Bar and pie are no series type, and need no module.
                    enum: CATEGORY_CHART_TYPES.filter(
                        it => !isSeriesType(it) || seriesTypes.includes(it)
                    ),
                    description: `"bar" is horizontal. "pie" takes one series. Default "${defaultType}".`
                },
                stacking: {
                    enum: ['normal', 'percent'],
                    description:
                        "Stacks the series of the chart's type. A series of another type, such " +
                        'as a line over columns, stays unstacked.'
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
                valueLines: CHART_VALUE_LINES_SCHEMA,
                filter: chatDataViewProperties().filter,
                categoryFormat: chatUiFormatSchema({
                    type: 'date',
                    description:
                        'Date format of a category column of dates. Dates with the same label ' +
                        'share a category. Default the format of the column.'
                }),
                subtitle: {
                    type: 'string',
                    maxLength: 160,
                    description: 'Short subtitle, shown in the chart under the title.'
                },
                categoryTitle: {
                    ...CHART_LABEL_SCHEMA,
                    description: 'Title of the category axis. Default none.'
                },
                legend: CHART_LEGEND_SCHEMA,
                tooltip: CHART_TOOLTIP_SCHEMA,
                showTypeSwitch: {
                    type: 'boolean',
                    description: 'False to hide the chart type switch when expanded.'
                },
                showStackingSwitch: {
                    type: 'boolean',
                    description: 'False to hide the stacking switch when expanded.'
                }
            }
        },
        get dataProps() {
            return [
                {name: 'data', consumer: 'chart' as const, maxRows: CHAT_UI_CHART_DEFAULTS.maxRows}
            ];
        },
        rowProps: [{name: 'data', maxInlineRows: maxRows}],
        stateProps: ['type', 'stacking'],
        validate: validateCategoryChartProps,
        render: ({data, ...props}, context) => {
            const {isPartial, isLoading, artifacts, setProp} = context,
                load = useChartCardLoad(
                    context,
                    data,
                    props.filter,
                    getCategoryFrameFields(props).fields
                );
            return chatUiCategoryChart({
                ...props,
                type:
                    props.type ??
                    getUniformSeriesType(props.series) ??
                    toChartType(
                        resolveChartConfig(
                            'category',
                            chartConfig,
                            'card',
                            omit(props, STATE_PROPS)
                        ).spec.type
                    ) ??
                    defaultType,
                showTypeSwitch: props.showTypeSwitch ?? showTypeSwitch,
                showStackingSwitch: props.showStackingSwitch ?? showStackingSwitch,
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
            data: 'pnl-1',
            categoryField: 'sector',
            series: [{field: 'pnl', splitBy: 'fund'}],
            title: 'P&L by sector and fund',
            type: 'column',
            stacking: 'normal'
        }
    };
}

/** Props for {@link ChatUiCategoryChart}. */
export interface ChatUiCategoryChartProps
    extends ChatUiChartCardProps, Partial<Omit<ChatUiCategoryChartSpecProps, 'data'>> {
    /** Called with a new `type` or `stacking` as the user changes it - see `context.setProp()`. */
    onPropChange?: (name: string, value: unknown) => void;
}

/**
 * A category chart card - the component that {@link chatUiCategoryChartSpec} renders: the title
 * in the header strip, a Hoist category chart at a fixed height, Expand, and an options menu to
 * copy the image or download it, or the data as CSV. Its `CategoryChartModel` is created once the
 * props are complete and the rows are at hand, and destroyed with the card.
 */
export const [ChatUiCategoryChart, chatUiCategoryChart] =
    hoistCmp.withFactory<ChatUiCategoryChartProps>({
        displayName: 'ChatUiCategoryChart',
        // Takes any model in context, as `useLocalModel()` needs a component with a model spec.
        model: uses('*', {optional: true}),
        className: 'xh-chat-ui-category-chart',

        render({className, title, height}) {
            const impl = useLocalModel(ChatUiCategoryChartLocalModel);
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
// The default description. It names a waterfall only where the page can draw one.
function getDescription(hasWaterfall: boolean): string {
    const types = hasWaterfall
        ? 'columns, bars, lines, areas, a pie or a waterfall'
        : 'columns, bars, lines, areas or a pie';
    return (
        `Values across named categories, such as P&L by sector or exposure by fund: ${types}. ` +
        'The right choice for data from a tool or query result. Values over dates belong in a ' +
        'time series chart. Name the category column in `categoryField`, and a numeric column ' +
        'per series.'
    );
}

// The props the user changes, from the expanded chart.
const STATE_PROPS = ['type', 'stacking'];

function isSeriesType(type: string): type is CategorySeriesType {
    return (CATEGORY_SERIES_TYPES as readonly string[]).includes(type);
}

// A series as an object. Its format takes the format names registered when this runs.
function seriesSchema(types: CategorySeriesType[]): PlainObject {
    return {
        type: 'object',
        required: ['field'],
        additionalProperties: false,
        properties: {
            field: CHART_FIELD_SCHEMA,
            name: CHART_LABEL_SCHEMA,
            type: {enum: types},
            splitBy: CHART_FIELD_SCHEMA,
            axis: CHART_ID_SCHEMA,
            color: CHART_COLOR_SCHEMA,
            colorBy: {enum: ['sign']},
            format: chartSeriesFormatSchema(),
            sumField: CHART_FIELD_SCHEMA,
            intermediateSumField: CHART_FIELD_SCHEMA,
            dashStyle: CHART_DASH_SCHEMA,
            ...CHART_SERIES_DISPLAY_PROPERTIES
        }
    };
}

class ChatUiCategoryChartLocalModel extends ChatUiChartCardModel<CategoryChartModel> {
    override get props(): ChatUiCategoryChartProps {
        return this.componentProps as ChatUiCategoryChartProps;
    }

    protected override get chartKind() {
        return 'category' as const;
    }

    protected override get stateProps(): string[] {
        return STATE_PROPS;
    }

    /**
     * The stacking the card shows. An undefined prop is unset, and takes the app's config. Any
     * other value is set, by the model or the user, so a stacking set to none stays none.
     */
    get stacking(): ChatUiCategoryStacking {
        const {stacking} = this.props;
        return toStacking(stacking === undefined ? this.chartConfig.spec.stacking : stacking);
    }

    /** Open the full chart in the side panel, or a dialog. */
    openExpanded(opener: HTMLElement) {
        const {chartModel, props} = this,
            target = this.getTarget();
        if (!target || !chartModel) return;
        const request: ChatCategoryChartRequest = {
            type: 'categoryChart',
            ...target,
            // The type and stacking as the card shows them, from the props or the app's config.
            props: {
                ...omit(props, CHART_CARD_PROPS),
                type: chartModel.type,
                stacking: chartModel.stacking
            },
            title: props.title,
            maxRows: props.maxRows,
            valueColors: this.valueColors,
            splitLimit: this.splitLimit,
            chartConfig: props.chartConfig,
            onStateChange: ({type, stacking}) => this.applyState(type, stacking)
        };
        this.expand(request, opener);
    }

    //------------------
    // Implementation
    //------------------
    protected override getFrameFields(): ChatUiChartFrameFields {
        return getCategoryFrameFields(this.props);
    }

    protected override findDataProblems(columns: ChatDataColumn[]): string[] {
        return findCategoryDataProblems(this.props, columns);
    }

    protected override findRowProblems(frame: ChatDataFrame): string[] {
        return findCategoryRowProblems(this.props, frame);
    }

    protected override toSpec(frame: ChatDataFrame): CategoryChartSpec {
        return toCategoryChartSpec(omit(this.props, CHART_CARD_PROPS), {
            frame,
            valueColors: this.valueColors,
            splitLimit: this.splitLimit
        });
    }

    protected override getKitDefaults(): PlainObject {
        return getCategoryKitDefaults('card');
    }

    protected override withState(spec: CategoryChartSpec): CategoryChartSpec {
        return {...spec, stacking: this.stacking};
    }

    protected override getStoreTypes(frame: ChatDataFrame): Record<string, string> {
        return getCategoryStoreTypes(frame.columns, this.props.categoryField);
    }

    protected override createChartModel(config: PlainObject): CategoryChartModel {
        return new CategoryChartModel(config as CategoryChartConfig);
    }

    // The type and stacking the user picked in the expanded chart: drawn here, and written back
    // to the props, where they differ.
    @action
    private applyState(type: string, stacking: string) {
        const {chartModel, props} = this,
            {onPropChange} = props;
        // The user's stacking wins over the app's config, also when it is none. It is written
        // back where it differs from what the card showed, so none stays none over the config.
        const shown = this.stacking,
            picked = toStacking(stacking);
        chartModel?.setSpec({
            ...this.withConfig(
                toCategoryChartSpec(
                    {...omit(props, CHART_CARD_PROPS), type, stacking} as PlainObject,
                    {
                        frame: this.chartInput?.frame,
                        valueColors: this.valueColors,
                        splitLimit: this.splitLimit
                    }
                )
            ),
            stacking: picked
        });
        if (!onPropChange) return;
        if (toChartType(props.type) !== toChartType(type)) onPropChange('type', type);
        if (shown !== picked) onPropChange('stacking', picked);
    }
}

function cardFrame(impl: ChatUiCategoryChartLocalModel, title: string, height: number): ReactNode {
    const {chartModel, props} = impl,
        type = chartModel?.type ?? toChartType(props.type);
    return chartCardFrame(impl, {
        title,
        height,
        icon: getTypeIcon(type),
        noun: 'category chart',
        meta: chartModel?.stacking === 'percent' ? 'Share of each category' : null,
        ariaLabel: getChartAriaLabel(title, getCategoryChartNoun(type), impl.seriesCount),
        renderChart: () => categoryChart({model: chartModel}),
        onExpand: opener => impl.openExpanded(opener)
    });
}

function getTypeIcon(type: CategoryChartType): ReactElement {
    switch (type) {
        case 'pie':
            return Icon.chartPie();
        case 'line':
        case 'spline':
            return Icon.chartLine();
        case 'area':
        case 'areaspline':
            return Icon.chartArea();
        default:
            return Icon.chartBar();
    }
}
