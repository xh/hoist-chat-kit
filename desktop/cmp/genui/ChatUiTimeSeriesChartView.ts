import type {ReactNode} from 'react';
import {
    timeSeriesChart,
    type TimeSeriesChartConfig,
    TimeSeriesChartModel
} from '@xh/hoist/cmp/chart';
import {creates, hoistCmp, type HoistProps} from '@xh/hoist/core';
import {segmentedControl} from '@xh/hoist/desktop/cmp/input';
import type {PanelProps} from '@xh/hoist/desktop/cmp/panel';
import type {ChatTimeSeriesChartRequest} from '../../../core';
import type {ChatDataColumn, ChatDataFrame} from '../../../genui';
import {toChartStoreConfig} from './impl/ChatUiChartRows';
import {chartViewPanel, ChatUiChartViewModel} from './impl/ChatUiExpandedChart';
import {
    findTimeSeriesDataProblems,
    findTimeSeriesRowProblems,
    fromHoistRange,
    toRebase,
    toTimeSeriesSpec
} from './impl/ChatUiTimeSeriesData';
import type {ChatUiTimeSeriesChartSpecProps} from './ChatUiTimeSeriesChart';
import './ChatUiChartView.scss';

/** Props for {@link ChatUiTimeSeriesChartView}. */
export interface ChatUiTimeSeriesChartViewProps extends HoistProps {
    /** The chart to show: the artifact, its registry and the card's props. */
    request: ChatTimeSeriesChartRequest;

    /** Toolbar items before the rebase switch. */
    tbarItems?: ReactNode[];

    /** Props for the view's Hoist `Panel`, such as its title, icon and header items. */
    panelProps?: Omit<PanelProps, 'tbar' | 'item' | 'items' | 'mask'>;
}

/**
 * The expanded tier of a time series chart card: a Hoist time series chart of the whole artifact,
 * with its navigator, the range buttons that fit the span of its data, and a switch for the
 * rebase. The range and rebase start from the card's, and go back to it as the user changes
 * them. The chat's side panel shows it for a time series chart request, and a dialog shows it
 * where the chat has no side panel.
 */
export const [ChatUiTimeSeriesChartView, chatUiTimeSeriesChartView] =
    hoistCmp.withFactory<ChatUiTimeSeriesChartViewProps>({
        displayName: 'ChatUiTimeSeriesChartView',
        // Its own model, kept out of context, so that it needs no model above it.
        model: creates(() => new ChatUiTimeSeriesChartViewLocalModel(), {publishMode: 'none'}),
        className: 'xh-chat-ui-time-series-chart-view xh-chat-ui-chart-view',

        render({model, className, tbarItems = [], panelProps}) {
            const impl = model as ChatUiTimeSeriesChartViewLocalModel,
                {chartModel} = impl;

            return chartViewPanel(impl, {
                className,
                panelProps,
                tbarItems: [
                    ...tbarItems,
                    segmentedControl({
                        value: chartModel?.rebase ?? NO_REBASE,
                        onChange: v => chartModel?.setRebase(v === NO_REBASE ? null : v),
                        options: REBASE_OPTIONS,
                        disabled: !chartModel,
                        domAttrs: {'aria-label': 'Rebase'}
                    })
                ],
                ariaLabel: impl.ariaLabel,
                renderChart: () => timeSeriesChart({model: chartModel})
            });
        }
    });

//------------------
// Implementation
//------------------
const NO_REBASE = 'none',
    REBASE_OPTIONS = [
        {value: NO_REBASE, label: 'Values'},
        {value: 'percent', label: '% Change'},
        {value: 'index100', label: 'Index 100'}
    ];

class ChatUiTimeSeriesChartViewLocalModel extends ChatUiChartViewModel<
    TimeSeriesChartModel,
    ChatTimeSeriesChartRequest
> {
    get props(): Partial<ChatUiTimeSeriesChartSpecProps> {
        return this.request.props as Partial<ChatUiTimeSeriesChartSpecProps>;
    }

    get ariaLabel(): string {
        const count = this.chartModel?.resolvedSeries.length ?? 0;
        return `${this.request.title ?? 'Chart'}: time series chart of ${count} series`;
    }

    override onLinked() {
        super.onLinked();
        this.addReaction({
            track: () => [this.chartModel?.range, this.chartModel?.rebase] as const,
            run: ([range, rebase]) =>
                this.request.onStateChange?.({range: fromHoistRange(range), rebase})
        });
    }

    //------------------
    // Implementation
    //------------------
    protected override findDataProblems(columns: ChatDataColumn[]): string[] {
        return findTimeSeriesDataProblems(this.props, columns);
    }

    protected override findRowProblems(frame: ChatDataFrame): string[] {
        return findTimeSeriesRowProblems(this.props, frame);
    }

    protected override createChartModel(rows: ChatDataFrame): TimeSeriesChartModel {
        // The config gives its formats as refs, which the model resolves as setSpec() does.
        return new TimeSeriesChartModel({
            ...toTimeSeriesSpec(this.props, {isExpanded: true, frame: rows}),
            rebase: toRebase(this.props.rebase),
            store: toChartStoreConfig(rows)
        } as TimeSeriesChartConfig);
    }
}
