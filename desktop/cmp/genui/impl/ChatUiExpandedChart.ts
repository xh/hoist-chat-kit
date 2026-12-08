import {isEmpty} from 'lodash';
import type {ReactElement, ReactNode} from 'react';
import {errorMessage} from '@xh/hoist/cmp/error';
import {div, filler, frame} from '@xh/hoist/cmp/layout';
import {HoistModel, managed, type PlainObject, XH} from '@xh/hoist/core';
import {panel, type PanelProps} from '@xh/hoist/desktop/cmp/panel';
import {Icon} from '@xh/hoist/icon';
import {action, computed, observableRef} from '@xh/hoist/mobx';
import type {
    ChatCategoryChartRequest,
    ChatTimeSeriesChartRequest,
    ChatXYChartRequest
} from '../../../../core';
import {type ChatDataColumn, type ChatDataFrame, ChatDataLoadModel} from '../../../../genui';
import type {ChatUiStoreChartModel} from './ChatUiChartCard';
import {chartMenuButton} from './ChatUiChartMenu';
import {CHAT_UI_CHART_DEFAULTS} from './ChatUiDefaults';
import type {ChatUiValueColors} from '../Types';
import {filterChartFrame, findSplitOverflowNotes, toEpochFrame} from './ChatUiChartRows';

// The expanded tier shared by the chart components over Hoist's declarative chart models: the
// whole artifact, in the side panel or a dialog. See `ChatUiChartCard` for the card tier.

/** A request for an expanded chart: its artifact, registry, title and the card's props. @internal */
export type ChatUiChartViewRequest =
    ChatTimeSeriesChartRequest | ChatCategoryChartRequest | ChatXYChartRequest;

/**
 * The local model of an expanded chart. It loads every column of the artifact, up to the card's
 * row limit, and holds them while it shows. It checks the rows against the card's props, and makes
 * the chart's model once they can draw.
 * @internal
 */
export abstract class ChatUiChartViewModel<
    M extends ChatUiStoreChartModel,
    R extends ChatUiChartViewRequest
> extends HoistModel {
    override xhImpl = true;

    @managed @observableRef accessor chartModel: M = null;

    /** Loads every column, by the chart's plan, and holds them. */
    @managed readonly load = new ChatDataLoadModel();

    get request(): R {
        return (this.componentProps as {request: R}).request;
    }

    /** The colors by value the chart applies: the request's, else the app's default. */
    get valueColors(): ChatUiValueColors {
        return this.request.valueColors ?? CHAT_UI_CHART_DEFAULTS.valueColors;
    }

    /** Most series one split series draws: the request's, else the app's default. */
    get splitLimit(): number {
        return this.request.splitLimit ?? CHAT_UI_CHART_DEFAULTS.splitLimit;
    }

    /** Every loaded row, before the filter, with dates as epoch millis. Null until loaded. */
    @computed
    get frame(): ChatDataFrame {
        const {loaded} = this.load;
        return loaded ? toEpochFrame(loaded) : null;
    }

    /** Problems with the props that show only against the columns of the data. */
    protected abstract findDataProblems(columns: ChatDataColumn[]): string[];

    /** Problems with the rows that pass the filter, that would draw a wrong chart. */
    protected findRowProblems(frame: ChatDataFrame): string[] {
        return [];
    }

    /** A new chart model for the rows that pass the filter. */
    protected abstract createChartModel(rows: ChatDataFrame): M;

    /** Why the rows cannot chart, or null. */
    @computed
    get problem(): string {
        const {frame} = this;
        if (!frame) return null;
        const problems = this.findDataProblems(frame.columns);
        if (!isEmpty(problems)) return problems.join('; ');
        const filtered = filterChartFrame(frame, this.request.props);
        if (isEmpty(filtered.rows)) return 'No rows to chart.';
        const rowProblems = this.findRowProblems(filtered);
        return isEmpty(rowProblems) ? null : rowProblems.join('; ');
    }

    /**
     * Notes on what the chart leaves out, such as the values of a split series past its limit,
     * as the card words them. Empty if it draws every row.
     */
    @computed
    get notes(): string[] {
        const {frame, problem} = this;
        if (!frame || problem) return [];
        return findSplitOverflowNotes(
            filterChartFrame(frame, this.request.props),
            (this.request.props as PlainObject).series,
            this.splitLimit
        );
    }

    override onLinked() {
        const {registry, artifactId, maxRows, props} = this.request,
            filter = (props as PlainObject).filter;
        this.load.configure({
            registry,
            artifactId: registry ? artifactId : null,
            consumer: 'chart',
            maxRows: maxRows ?? CHAT_UI_CHART_DEFAULTS.maxRows,
            view: isEmpty(filter) ? {} : {filter},
            hold: true,
            isComplete: true,
            isStreaming: false
        });
        this.addReaction({
            track: () => [this.frame, this.problem] as const,
            run: ([frame, problem]) => this.updateChartModel(problem ? null : frame),
            fireImmediately: true
        });
    }

    override afterLinked() {
        // After the first render, as a load that starts during it never runs its reaction.
        this.load.noteMounted();
    }

    //------------------
    // Implementation
    //------------------
    @action
    private updateChartModel(frame: ChatDataFrame) {
        XH.safeDestroy(this.chartModel);
        this.chartModel = null;
        if (!frame) return;
        this.chartModel = this.createChartModel(filterChartFrame(frame, this.request.props));
    }
}

/** What an expanded chart shows around its model's state. @internal */
export interface ChatUiChartViewPanelConfig {
    className: string;
    panelProps: Omit<PanelProps, 'tbar' | 'item' | 'items' | 'mask'>;
    /** Toolbar items before the menu: the app's, then the view's switches. */
    tbarItems: ReactNode[];
    ariaLabel: string;
    /** The chart, for a view whose model is ready. */
    renderChart: () => ReactNode;
}

/**
 * The panel of an expanded chart: its switches and options menu above the chart, with a mask
 * while the rows load, and an error with Retry if they fail.
 * @internal
 */
export function chartViewPanel(
    impl: ChatUiChartViewModel<ChatUiStoreChartModel, ChatUiChartViewRequest>,
    config: ChatUiChartViewPanelConfig
): ReactElement {
    const {className, panelProps, tbarItems, ariaLabel, renderChart} = config,
        {chartModel, problem, notes, load} = impl;

    return panel({
        className,
        ...panelProps,
        tbar: [
            ...tbarItems,
            filler(),
            chartMenuButton({exportModel: chartModel, filename: impl.request.title})
        ],
        bbar: isEmpty(notes)
            ? null
            : [
                  div({
                      className: 'xh-chat-ui-chart-view__note',
                      role: 'note',
                      title: notes.join('. '),
                      children: notes.join('. ')
                  })
              ],
        mask: load.state === 'loading' || load.state === 'waiting',
        children: loadNote(load)
            ? loadNote(load)
            : problem
              ? errorMessage({error: {}, title: 'Nothing to chart', message: problem})
              : frame({
                    className: 'xh-chat-ui-chart-view__body',
                    role: 'img',
                    'aria-label': ariaLabel,
                    children: chartModel ? renderChart() : null
                })
    });
}

/**
 * Why an expanded chart has no rows to draw, as an error: Retry for a load that failed, and a
 * message for a result that is gone or too large. Null once the rows are loaded.
 * @internal
 */
export function loadNote(load: ChatDataLoadModel): ReactNode {
    switch (load.state) {
        case 'failed':
            return errorMessage({
                error: load.error,
                title: 'Chart unavailable',
                message: "The chart's rows could not be loaded.",
                actionFn: () => load.retry(),
                actionButtonProps: {text: 'Retry', icon: Icon.refresh()}
            });
        case 'missing':
            return errorMessage({
                error: {},
                title: 'Chart unavailable',
                message: 'The data for this chart is no longer available.'
            });
        case 'refused':
            return errorMessage({error: {}, title: 'Chart unavailable', message: load.refusal});
        default:
            return null;
    }
}
