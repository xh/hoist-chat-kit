import {isEmpty} from 'lodash';
import type {ReactElement, ReactNode} from 'react';
import {errorMessage} from '@xh/hoist/cmp/error';
import {div, filler, frame} from '@xh/hoist/cmp/layout';
import {HoistModel, managed, type PlainObject, TaskObserver, XH} from '@xh/hoist/core';
import {panel, type PanelProps} from '@xh/hoist/desktop/cmp/panel';
import {Icon} from '@xh/hoist/icon';
import {action, computed, observableRef} from '@xh/hoist/mobx';
import type {ChatCategoryChartRequest, ChatTimeSeriesChartRequest} from '../../../../core';
import type {ChatDataColumn, ChatDataFrame} from '../../../../genui';
import type {ChatUiDeclarativeChartModel} from './ChatUiChartCard';
import {chartMenuButton} from './ChatUiChartMenu';
import {filterChartFrame, findSplitOverflowNotes, toEpochFrame} from './ChatUiChartRows';

// The expanded tier shared by the chart components over Hoist's declarative chart models: the
// whole artifact, in the side panel or a dialog. See `ChatUiChartCard` for the card tier.

/** A request for an expanded chart: its artifact, registry, title and the card's props. @internal */
export type ChatUiChartViewRequest = ChatTimeSeriesChartRequest | ChatCategoryChartRequest;

/**
 * The local model of an expanded chart. It loads the whole artifact, checks it against the
 * card's props, and makes the chart's model once it can draw.
 * @internal
 */
export abstract class ChatUiChartViewModel<
    M extends ChatUiDeclarativeChartModel,
    R extends ChatUiChartViewRequest
> extends HoistModel {
    override xhImpl = true;

    @managed @observableRef accessor chartModel: M = null;

    @managed readonly loadTask = TaskObserver.trackLast();

    @observableRef accessor frame: ChatDataFrame = null;
    @observableRef accessor loadError: unknown = null;

    get request(): R {
        return (this.componentProps as {request: R}).request;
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
            (this.request.props as PlainObject).series
        );
    }

    override onLinked() {
        this.addReaction({
            track: () => [this.frame, this.problem] as const,
            run: ([frame, problem]) => this.updateChartModel(problem ? null : frame),
            fireImmediately: true
        });
    }

    override afterLinked() {
        this.loadRowsAsync();
    }

    async loadRowsAsync() {
        const {registry, artifactId} = this.request,
            artifact = registry?.get(artifactId);
        if (!artifact) {
            this.setLoaded(null, new Error('The data for this chart is no longer available.'));
            return;
        }
        try {
            this.setLoaded(null, null);
            const frame = await registry
                .loadRangeAsync(artifactId, 0, artifact.totalRows)
                .linkTo(this.loadTask);
            this.setLoaded(toEpochFrame(frame), null);
        } catch (e) {
            this.setLoaded(null, e);
            XH.handleException(e, {showAlert: false});
        }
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

    @action
    private setLoaded(frame: ChatDataFrame, error: unknown) {
        this.frame = frame;
        this.loadError = error;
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
    impl: ChatUiChartViewModel<ChatUiDeclarativeChartModel, ChatUiChartViewRequest>,
    config: ChatUiChartViewPanelConfig
): ReactElement {
    const {className, panelProps, tbarItems, ariaLabel, renderChart} = config,
        {chartModel, loadError, problem, notes} = impl;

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
        mask: impl.frame || loadError ? null : impl.loadTask,
        children: loadError
            ? errorMessage({
                  error: loadError,
                  title: 'Chart unavailable',
                  message: "The chart's rows could not be loaded.",
                  actionFn: () => impl.loadRowsAsync(),
                  actionButtonProps: {text: 'Retry', icon: Icon.refresh()}
              })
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
