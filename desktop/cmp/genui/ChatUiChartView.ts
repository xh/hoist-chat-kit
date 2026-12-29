import {isEmpty} from 'lodash';
import type {ReactNode} from 'react';
import {chart, ChartModel} from '@xh/hoist/cmp/chart';
import {errorMessage} from '@xh/hoist/cmp/error';
import {filler, frame, span} from '@xh/hoist/cmp/layout';
import {
    creates,
    hoistCmp,
    HoistModel,
    type HoistProps,
    managed,
    type PlainObject
} from '@xh/hoist/core';
import {select} from '@xh/hoist/cmp/input';
import {picker, segmentedControl} from '@xh/hoist/desktop/cmp/input';
import {panel, type PanelProps} from '@xh/hoist/desktop/cmp/panel';
import {action, computed, observable, observableRef} from '@xh/hoist/mobx';
import type {ChatChartRequest} from '../../../core';
import {
    type ChatChartType,
    type ChatChartView,
    type ChatDataColumn,
    type ChatDataFrame,
    ChatDataLoadModel,
    findDataViewProblems
} from '../../../genui';
import {loadNote} from './impl/ChatUiExpandedChart';
import {chartMenuButton} from './impl/ChatUiChartMenu';
import {CHAT_UI_CHART_DEFAULTS} from './impl/ChatUiDefaults';
import {
    type ChatUiChartLayoutProps,
    getChartColumnLabel,
    toChartProps,
    toHighchartsConfig,
    toSeries
} from './impl/ChatUiChartData';
import './ChatUiChartView.scss';

/** Props for {@link ChatUiChartView}. */
export interface ChatUiChartViewProps extends HoistProps {
    /** The chart to show: the artifact, its registry and the card's view. */
    request: ChatChartRequest;

    /** Toolbar items before the switchers. */
    tbarItems?: ReactNode[];

    /** Props for the view's Hoist `Panel`, such as its title, icon and header items. */
    panelProps?: Omit<PanelProps, 'tbar' | 'item' | 'items' | 'mask'>;
}

/**
 * The expanded tier of a chart card: a Hoist `Chart` of the whole artifact, with switchers for the
 * chart type and the axes. A switch between line, column and area updates the series in place, so
 * a zoom survives it. A switch to or from a bar or a pie draws the chart again. The chat's side
 * panel shows it for a chart request, and a dialog shows it where the chat has no side panel.
 */
export const [ChatUiChartView, chatUiChartView] = hoistCmp.withFactory<ChatUiChartViewProps>({
    displayName: 'ChatUiChartView',
    // Its own model, kept out of context, so that it needs no model above it.
    model: creates(() => new ChatUiChartViewLocalModel(), {publishMode: 'none'}),
    className: 'xh-chat-ui-chart-view',

    render({model, className, tbarItems = [], panelProps}) {
        const impl = model as ChatUiChartViewLocalModel,
            {chartModel, load} = impl;

        return panel({
            className,
            ...panelProps,
            tbar: [
                ...tbarItems,
                segmentedControl({
                    className: 'xh-chat-ui-chart-view__type',
                    value: impl.type,
                    onChange: v => impl.setType(v),
                    options: impl.typeOptions.map(it => ({value: it, label: TYPE_LABELS[it]})),
                    domAttrs: {'aria-label': 'Chart type'}
                }),
                impl.type !== 'pie'
                    ? span({className: 'xh-chat-ui-chart-view__label', children: 'Y'})
                    : null,
                picker({
                    className: 'xh-chat-ui-chart-view__select',
                    width: 200,
                    enableMulti: impl.type !== 'pie',
                    multiSelectButtonStyle: 'values',
                    displayNoun: 'series',
                    value: impl.type === 'pie' ? impl.y[0] : impl.y,
                    options: impl.yOptions,
                    onChange: v => impl.setY(v),
                    domAttrs: {'aria-label': 'Values'}
                }),
                span({
                    className: 'xh-chat-ui-chart-view__label',
                    children: impl.type === 'pie' ? 'By' : 'X'
                }),
                select({
                    className: 'xh-chat-ui-chart-view__select',
                    width: 160,
                    value: impl.x,
                    options: impl.xOptions,
                    onChange: v => impl.setX(v),
                    domAttrs: {'aria-label': impl.type === 'pie' ? 'Slices' : 'X axis'}
                }),
                filler(),
                chartMenuButton({chartModel})
            ],
            mask: load.state === 'loading' || load.state === 'waiting',
            children: loadNote(load)
                ? loadNote(load)
                : impl.problem
                  ? errorMessage({error: {}, title: 'Nothing to chart', message: impl.problem})
                  : frame({
                        className: 'xh-chat-ui-chart-view__body',
                        role: 'img',
                        'aria-label': impl.ariaLabel,
                        children: chart({model: chartModel})
                    })
        });
    }
});

//------------------
// Implementation
//------------------
const TYPE_LABELS: Record<ChatChartType, string> = {
    line: 'Line',
    column: 'Column',
    bar: 'Bar',
    area: 'Area',
    pie: 'Pie',
    scatter: 'Scatter'
};

const SWITCH_TYPES: ChatChartType[] = ['line', 'column', 'bar', 'area'];

type ChartLayout = Pick<
    ChatUiChartLayoutProps,
    'type' | 'xAxis' | 'yAxis' | 'stacking' | 'subtitle'
> & {
    hasLegend: boolean;
};

function toLayoutConfig(layout: ChartLayout): PlainObject {
    if (!layout) return {};
    const config = toHighchartsConfig(layout);
    return {
        ...config,
        chart: {...config.chart, inverted: layout.type === 'bar', zooming: {type: 'x'}},
        legend: {enabled: layout.hasLegend}
    };
}

class ChatUiChartViewLocalModel extends HoistModel {
    override xhImpl = true;

    @managed readonly chartModel = new ChartModel({xhImpl: true, highchartsConfig: {}});

    /** Loads every column, up to the card's row limit, and holds them while the chart shows. */
    @managed readonly load = new ChatDataLoadModel();

    @observable accessor type: ChatChartType = 'line';
    @observableRef accessor x: string = null;
    @observableRef accessor y: string[] = [];

    /** Every loaded row, before the view, so that a switch of axes draws from them. */
    get frame(): ChatDataFrame {
        return this.load.loaded;
    }

    get request(): ChatChartRequest {
        return (this.componentProps as ChatUiChartViewProps).request;
    }

    get columns(): ChatDataColumn[] {
        const {registry, artifactId} = this.request;
        return registry?.get(artifactId)?.columns ?? [];
    }

    /** The switchable types, with the card's own if it is not one of them. */
    get typeOptions(): ChatChartType[] {
        const own = this.request.view.type;
        return SWITCH_TYPES.includes(own) ? SWITCH_TYPES : [...SWITCH_TYPES, own];
    }

    get xOptions() {
        return this.columns.map(it => ({value: it.name, label: getChartColumnLabel(it)}));
    }

    get yOptions() {
        return this.columns
            .filter(it => it.type === 'number' || it.type === 'integer')
            .map(it => ({value: it.name, label: getChartColumnLabel(it)}));
    }

    /** The view with the user's switches. */
    @computed
    get view(): ChatChartView {
        const {type, x, y} = this;
        return {...this.request.view, type, x, y};
    }

    /** Why the view cannot chart - such as no values chosen - or null. */
    @computed
    get problem(): string {
        if (!this.frame) return null;
        if (isEmpty(this.y)) return 'Choose a column of values to chart.';
        const problems = findDataViewProblems(this.view, this.frame.columns);
        return problems.length ? problems.join('; ') : null;
    }

    get ariaLabel(): string {
        const title = this.request.title ?? 'Chart';
        return `${title}: ${TYPE_LABELS[this.type].toLowerCase()} chart of ${this.y.length} series`;
    }

    @action
    setType(type: ChatChartType) {
        // A pie charts one column.
        if (type === 'pie' && this.y.length > 1) this.y = this.y.slice(0, 1);
        this.type = type;
    }

    @action
    setX(x: string) {
        this.x = x;
    }

    @action
    setY(y: string | string[]) {
        this.y = y == null ? [] : Array.isArray(y) ? y : [y];
    }

    override onLinked() {
        const {registry, artifactId, maxRows, view} = this.request,
            {type, x, y} = view;
        this.load.configure({
            registry,
            artifactId: registry ? artifactId : null,
            consumer: 'chart',
            maxRows: maxRows ?? CHAT_UI_CHART_DEFAULTS.maxRows,
            view,
            hold: true,
            isComplete: true,
            isStreaming: false
        });
        this.setType(type);
        this.setX(x);
        this.setY(y);

        this.addReaction(
            {
                // Axes change the chart's options. A new type alone does not, so that the series
                // update in place and a zoom survives.
                track: () => this.layout,
                run: layout => this.chartModel.setHighchartsConfig(toLayoutConfig(layout)),
                equals: 'structural',
                fireImmediately: true
            },
            {
                track: () => this.series,
                run: series => this.chartModel.setSeries(series),
                fireImmediately: true
            }
        );
    }

    override afterLinked() {
        // After the first render, as a load that starts during it never runs its reaction.
        this.load.noteMounted();
    }

    //------------------
    // Implementation
    //------------------
    @computed
    private get props() {
        return this.frame && !this.problem ? toChartProps(this.frame, this.view) : null;
    }

    // The chart's type and axes, as plain data to compare - not the Highcharts options, whose
    // formatters are new functions on every change. Only a pie, or a bar's inverted axes, changes
    // the chart's own type. Other types change on the series.
    @computed
    private get layout(): ChartLayout {
        const {props, type} = this,
            own = this.request.view.type;
        if (!props) return null;
        return {
            type: type === 'pie' || type === 'bar' || own === 'pie' || own === 'bar' ? type : own,
            xAxis: props.xAxis,
            yAxis: props.yAxis,
            stacking: props.stacking,
            subtitle: this.request.subtitle,
            hasLegend: type === 'pie' || (props.series?.length ?? 0) > 1
        };
    }

    @computed
    private get series() {
        const {props, type} = this;
        if (!props) return [];
        return toSeries(props, false).map(it => ({...it, type}));
    }
}
