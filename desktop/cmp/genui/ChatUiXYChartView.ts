import type {ReactNode} from 'react';
import {xyChart, XYChartModel} from '@xh/hoist/cmp/chart';
import {creates, hoistCmp, type HoistProps} from '@xh/hoist/core';
import type {PanelProps} from '@xh/hoist/desktop/cmp/panel';
import type {ChatXYChartRequest} from '../../../core';
import type {ChatDataColumn, ChatDataFrame} from '../../../genui';
import {toChartStoreConfig} from './impl/ChatUiChartRows';
import {chartViewPanel, ChatUiChartViewModel} from './impl/ChatUiExpandedChart';
import {
    findXYDataProblems,
    getXYChartNoun,
    getXYStoreTypes,
    toXYChartSpec
} from './impl/ChatUiXYData';
import type {ChatUiXYChartSpecProps} from './ChatUiXYChart';
import './ChatUiChartView.scss';

/** Props for {@link ChatUiXYChartView}. */
export interface ChatUiXYChartViewProps extends HoistProps {
    /** The chart to show: the artifact, its registry and the card's props. */
    request: ChatXYChartRequest;

    /** Toolbar items, before the options menu. */
    tbarItems?: ReactNode[];

    /** Props for the view's Hoist `Panel`, such as its title, icon and header items. */
    panelProps?: Omit<PanelProps, 'tbar' | 'item' | 'items' | 'mask'>;
}

/**
 * The expanded tier of an XY chart card: a Hoist XY chart of the whole artifact, which the user
 * can zoom on both axes. The chat's side panel shows it for an XY chart request, and a dialog
 * shows it where the chat has no side panel.
 */
export const [ChatUiXYChartView, chatUiXYChartView] = hoistCmp.withFactory<ChatUiXYChartViewProps>({
    displayName: 'ChatUiXYChartView',
    // Its own model, kept out of context, so that it needs no model above it.
    model: creates(() => new ChatUiXYChartViewLocalModel(), {publishMode: 'none'}),
    className: 'xh-chat-ui-xy-chart-view xh-chat-ui-chart-view',

    render({model, className, tbarItems = [], panelProps}) {
        const impl = model as ChatUiXYChartViewLocalModel;
        return chartViewPanel(impl, {
            className,
            panelProps,
            tbarItems,
            ariaLabel: impl.ariaLabel,
            renderChart: () => xyChart({model: impl.chartModel})
        });
    }
});

//------------------
// Implementation
//------------------
class ChatUiXYChartViewLocalModel extends ChatUiChartViewModel<XYChartModel, ChatXYChartRequest> {
    get props(): Partial<ChatUiXYChartSpecProps> {
        return this.request.props as Partial<ChatUiXYChartSpecProps>;
    }

    get ariaLabel(): string {
        const count = this.chartModel?.resolvedSeries.length ?? 0;
        return `${this.request.title ?? 'Chart'}: ${getXYChartNoun(this.props)} of ${count} series`;
    }

    protected override get chartKind() {
        return 'xy' as const;
    }

    //------------------
    // Implementation
    //------------------
    protected override findDataProblems(columns: ChatDataColumn[]): string[] {
        return findXYDataProblems(this.props, columns);
    }

    protected override createChartModel(rows: ChatDataFrame): XYChartModel {
        const {props} = this;
        const spec = toXYChartSpec(props, {
            frame: rows,
            valueColors: this.valueColors,
            splitLimit: this.splitLimit
        });
        return new XYChartModel({
            ...this.chartConfig.build,
            ...this.withConfig(spec, rows),
            store: toChartStoreConfig(rows, getXYStoreTypes(rows.columns, props.xField))
        });
    }
}
