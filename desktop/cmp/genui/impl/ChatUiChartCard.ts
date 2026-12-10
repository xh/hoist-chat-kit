import {isArray, isEmpty, isEqual, isString, omit} from 'lodash';
import type {ReactElement, ReactNode} from 'react';
import type {BaseStoreChartModel} from '@xh/hoist/cmp/chart';
import {button} from '@xh/hoist/cmp/button';
import {errorMessage} from '@xh/hoist/cmp/error';
import {div} from '@xh/hoist/cmp/layout';
import {type HoistProps, managed, type PlainObject, XH} from '@xh/hoist/core';
import type {StoreConfig} from '@xh/hoist/data';
import {Icon} from '@xh/hoist/icon';
import {action, computed, observableRef} from '@xh/hoist/mobx';
import {
    ChatArtifactRegistry,
    type ChatDataColumn,
    type ChatDataFilter,
    type ChatDataFrame,
    type ChatDataLoadModel,
    type ChatUiRenderContext,
    useChatDataLoad
} from '../../../../genui';
import {chatUiExpandButton, chatUiFrame, chatUiSkeleton} from '../ChatUiFrame';
import {chartMenuButton} from './ChatUiChartMenu';
import {
    type ChatUiChartFrameFields,
    filterChartFrame,
    findDateValueProblems,
    findInlineRowsProblem,
    getSplitNotes,
    inferChartFrame,
    toChartStoreConfig,
    toEpochFrame
} from './ChatUiChartRows';
import {
    type ChatUiChartKind,
    type ChatUiResolvedChartConfig,
    getChartConfigSource,
    resolveChartConfig,
    withChartConfig
} from './ChatUiChartConfig';
import {CHAT_UI_CHART_DEFAULTS} from './ChatUiDefaults';
import {ChatUiExpandModel} from './ChatUiExpand';
import type {ChatUiChartConfig, ChatUiValueColors} from '../Types';
import {planFullGrid} from './ChatUiTableExport';
import {getMissingDataText} from './ChatUiDataText';

// The card tier shared by the chart components over Hoist's declarative chart models: a compact
// chart in the message. See `ChatUiExpandedChart` for the expanded tier.

/** A Hoist declarative chart model that the tiers draw: any model over Hoist's shared base. @internal */
export type ChatUiStoreChartModel = BaseStoreChartModel<any, any, any, any>;

/** The definition that a chart model of kind `M` takes. @internal */
export type ChatUiChartSpecOf<M extends ChatUiStoreChartModel> =
    M extends BaseStoreChartModel<any, any, infer Spec, any> ? Spec : never;

/** The props a chart card takes beside the chart's own definition. @internal */
export interface ChatUiChartCardProps extends HoistProps {
    title?: string;
    filter?: ChatDataFilter[];

    /** Rows passed inline. Takes the place of `load`. */
    rows?: PlainObject[];

    /** The load of a chart by reference - see `useChartCardLoad()`. */
    load?: ChatDataLoadModel;

    /** The registry that holds the artifact of `load`, for the expanded chart. */
    registry?: ChatArtifactRegistry;

    /** Most rows the chart loads - `ChatUiChart.defaults.maxRows` - for the expanded chart. */
    maxRows?: number;

    /** Colors by value, for the card and the expanded chart. Default `ChatUiChart.defaults.valueColors`. */
    valueColors?: ChatUiValueColors;

    /**
     * Most series one split series draws, for the card and the expanded chart. Default
     * `ChatUiChart.defaults.splitLimit`.
     */
    splitLimit?: number;

    /**
     * Config for the chart's Hoist model, for the card and the expanded chart. Default the
     * app-wide config for the chart's kind, such as `ChatUiChart.defaults.timeSeriesChartConfig`.
     */
    chartConfig?: ChatUiChartConfig<PlainObject>;

    /** True while the props stream - the card shows a placeholder until they are complete. */
    isPartial?: boolean;

    /**
     * True while the rows passed inline are placeholders, as the defaults of a `Query()` that has
     * no result yet - see `context.isLoading`. The card shows that it is loading.
     */
    isLoading?: boolean;

    /**
     * Height of the chart body, in pixels. Default the `--xh-chat-chart-height` CSS variable: 220
     * px, and 160 px at compact density.
     */
    height?: number;

    /** Called with a new value of a state prop as the user changes it - see `context.setProp()`. */
    onPropChange?: (name: string, value: unknown) => void;
}

/** Props of a chart card that are not the chart's definition. @internal */
export const CHART_CARD_PROPS = [
    'rows',
    'load',
    'registry',
    'maxRows',
    'valueColors',
    'splitLimit',
    'chartConfig',
    'isPartial',
    'isLoading',
    'height',
    'onPropChange'
];

/** What a chart card can draw: the rows, or why not. @internal */
export interface ChatUiChartSource {
    state:
        | 'building'
        | 'waiting'
        | 'loading'
        | 'missing'
        | 'refused'
        | 'failed'
        | 'empty'
        | 'invalid'
        | 'ready';
    /** All the rows, before the filter. Null until known. */
    frame: ChatDataFrame;
    error: unknown;
}

/**
 * The local model of a chart card. It reads the rows - inline, or of an artifact - checks them
 * against the props, and makes the chart's model once they can draw. New rows of the same columns,
 * as when a `Query()` runs again, update the chart in place.
 * @internal
 */
export abstract class ChatUiChartCardModel<
    M extends ChatUiStoreChartModel
> extends ChatUiExpandModel {
    /** The chart's model - null until the props are complete and the rows are at hand. */
    @managed @observableRef accessor chartModel: M = null;

    get props(): ChatUiChartCardProps {
        return this.componentProps as ChatUiChartCardProps;
    }

    /** The colors by value the chart applies: the card's, else the app's default. */
    get valueColors(): ChatUiValueColors {
        return this.props.valueColors ?? CHAT_UI_CHART_DEFAULTS.valueColors;
    }

    /** Most series one split series draws: the card's, else the app's default. */
    get splitLimit(): number {
        return this.props.splitLimit ?? CHAT_UI_CHART_DEFAULTS.splitLimit;
    }

    /** The kind of chart, for the app's config. */
    protected abstract get chartKind(): ChatUiChartKind;

    /** The props the user changes, such as a range. The app's config never sees them. */
    protected get stateProps(): string[] {
        return [];
    }

    /**
     * The app's config for the card's chart model: the card's own, else the app-wide default for
     * its kind. Resolved again only when it or the props it sees change, so that a config function
     * that returns new functions does not rebuild the chart.
     */
    @computed
    get chartConfig(): ChatUiResolvedChartConfig {
        const source = getChartConfigSource(this.chartKind, this.props.chartConfig),
            props = omit(this.props, [...CHART_CARD_PROPS, ...this.stateProps]),
            cached = this.configCache;
        if (cached?.source === source && isEqual(cached.props, props)) return cached.value;
        const value = resolveChartConfig(this.chartKind, source, 'card', props);
        this.configCache = {source, props, value};
        return value;
    }

    // The last config resolved, with what it was resolved from.
    private configCache: {source: unknown; props: PlainObject; value: ChatUiResolvedChartConfig} =
        null;

    /** How the chart reads rows passed inline: the fields it reads, and how to read each. */
    protected abstract getFrameFields(): ChatUiChartFrameFields;

    /** Problems with the props that show only against the columns of the data. */
    protected abstract findDataProblems(columns: ChatDataColumn[]): string[];

    /** The chart's definition from the props, with formats from the rows it draws. */
    protected abstract toSpec(frame: ChatDataFrame): ChatUiChartSpecOf<M>;

    /** A new chart model. */
    protected abstract createChartModel(config: PlainObject): M;

    /** Store types of columns of the frame, by name, in place of the type of each column. */
    protected getStoreTypes(frame: ChatDataFrame): Record<string, string> {
        return {};
    }

    /**
     * Problems with the rows that pass the filter, that would draw a wrong chart, such as a
     * category that two rows of one series repeat.
     */
    protected findRowProblems(frame: ChatDataFrame): string[] {
        return [];
    }

    /** The definition with any state of the props, for a chart made or updated with it. */
    protected withState(spec: ChatUiChartSpecOf<M>): ChatUiChartSpecOf<M> {
        return spec;
    }

    /** The kit's own choices for the card's chart, under the app's config and the props. */
    protected getKitDefaults(): PlainObject {
        return {};
    }

    /** A definition from the props, with the app's config and the kit's choices under it. */
    protected withConfig(spec: ChatUiChartSpecOf<M>): ChatUiChartSpecOf<M> {
        return withChartConfig(spec, this.chartConfig, this.getKitDefaults());
    }

    @computed
    get source(): ChatUiChartSource {
        const {rows, load, isPartial, isLoading} = this.props;
        if (isPartial) return {state: 'building', frame: null, error: null};
        if (load) {
            const {state, frame, error} = load;
            if (state === 'ready') return this.checkFrame(toEpochFrame(frame));
            return {state, frame: null, error: state === 'refused' ? load.refusal : error};
        }
        // Placeholder rows, such as the defaults of a Query that has no result yet.
        if (isLoading) return {state: 'loading', frame: null, error: null};
        if (isArray(rows)) {
            const tooWide = findInlineRowsProblem(rows);
            if (tooWide) return {state: 'invalid', frame: null, error: [tooWide]};
            const frame = this.getInlineFrame(rows),
                badValues = findDateValueProblems(rows, frame);
            return isEmpty(badValues)
                ? this.checkFrame(frame)
                : {state: 'invalid', frame, error: badValues};
        }
        return {state: 'building', frame: null, error: null};
    }

    /** The definition and the rows to draw. */
    @computed
    get chartInput(): {spec: ChatUiChartSpecOf<M>; frame: ChatDataFrame} {
        const {state, frame} = this.source;
        if (state !== 'ready') return null;
        const filtered = filterChartFrame(frame, this.props);
        return {spec: this.withConfig(this.toSpec(filtered)), frame: filtered};
    }

    /**
     * Notes on what the chart leaves out, such as the values of a split series past its limit.
     * Empty if it draws every row.
     */
    @computed
    get notes(): string[] {
        return getSplitNotes(this.chartModel);
    }

    get seriesCount(): number {
        return (
            this.chartModel?.resolvedSeries.length ??
            (this.props as PlainObject).series?.length ??
            0
        );
    }

    override onLinked() {
        super.onLinked();
        this.addReaction({
            track: () => this.chartInput,
            run: input => this.updateChartModel(input),
            equals: 'structural',
            fireImmediately: true
        });
    }

    /** Open the rows as a table - for data with nothing to chart. */
    openTable(opener: HTMLElement) {
        const target = this.getTarget();
        if (target) this.expand({type: 'table', ...target, title: this.props.title}, opener);
    }

    /** Load the rows again, after they failed. */
    retry() {
        this.props.load?.retry();
    }

    /** True if the rows can open as a table: inline, or a result the full grid can show. */
    get canShowTable(): boolean {
        const {load, registry} = this.props;
        if (!load) return true;
        const artifactId = load.artifact?.id;
        return !!artifactId && planFullGrid(registry, artifactId, {})?.type !== 'refused';
    }

    //------------------
    // Implementation
    //------------------
    // The frame of the last inline rows, and the registry made for them.
    private inlineFrame: {
        rows: PlainObject[];
        fields: ChatUiChartFrameFields;
        frame: ChatDataFrame;
    } = null;
    private inlineRegistry: {frame: ChatDataFrame; registry: ChatArtifactRegistry} = null;

    // The fields of the chart model's store, to tell when new rows fit it.
    private storeFields: StoreConfig['fields'] = null;

    /**
     * The artifact and registry the expanded chart and the table read: the chat's, or one made
     * for the rows passed inline.
     */
    protected getTarget(): {artifactId: string; registry: ChatArtifactRegistry} {
        const {load, registry} = this.props,
            {frame} = this.source;
        if (load) {
            const artifactId = load.artifact?.id;
            return registry && artifactId ? {artifactId, registry} : null;
        }
        if (!frame) return null;
        if (this.inlineRegistry?.frame !== frame) {
            this.inlineRegistry = {
                frame,
                registry: this.setInlineRegistry(
                    new ChatArtifactRegistry({
                        artifacts: [
                            {
                                id: INLINE_ID,
                                columns: frame.columns,
                                rows: frame.rows,
                                totalRows: frame.rows.length
                            }
                        ]
                    })
                )
            };
        }
        return {artifactId: INLINE_ID, registry: this.inlineRegistry.registry};
    }

    private checkFrame(frame: ChatDataFrame): ChatUiChartSource {
        if (isEmpty(frame.rows)) return {state: 'empty', frame, error: null};
        const problems = this.findDataProblems(frame.columns);
        if (!isEmpty(problems)) return {state: 'invalid', frame, error: problems};
        const filtered = filterChartFrame(frame, this.props);
        if (isEmpty(filtered.rows)) return {state: 'empty', frame, error: null};
        const rowProblems = this.findRowProblems(filtered);
        if (!isEmpty(rowProblems)) return {state: 'invalid', frame, error: rowProblems};
        return {state: 'ready', frame, error: null};
    }

    // The frame of inline rows, with the fields the chart reads, made again only when they
    // change. A program evaluates again on each change of its state, with a new copy of the same
    // rows.
    private getInlineFrame(rows: PlainObject[]): ChatDataFrame {
        const fields = this.getFrameFields(),
            cached = this.inlineFrame;
        if (cached && isEqual(cached.fields, fields) && isEqual(cached.rows, rows)) {
            return cached.frame;
        }
        const frame = inferChartFrame(rows, fields);
        this.inlineFrame = {rows, fields, frame};
        return frame;
    }

    // Update the chart in place where its columns are the same, as when a Query reads new rows,
    // so that the chart does not blink. Otherwise make it again.
    @action
    private updateChartModel(input: {spec: ChatUiChartSpecOf<M>; frame: ChatDataFrame}) {
        const {chartModel} = this;
        if (!input) {
            XH.safeDestroy(chartModel);
            this.chartModel = null;
            this.storeFields = null;
            return;
        }

        const spec = this.withState(input.spec),
            {data, ...storeConfig} = toChartStoreConfig(
                input.frame,
                this.getStoreTypes(input.frame)
            );

        if (chartModel && isEqual(this.storeFields, storeConfig.fields)) {
            chartModel.setSpec(spec);
            chartModel.store.loadData(data);
            return;
        }

        XH.safeDestroy(chartModel);
        this.storeFields = storeConfig.fields;
        this.chartModel = this.createChartModel({
            ...this.chartConfig.build,
            ...spec,
            store: {...storeConfig, data}
        });
    }
}

/** What a chart card shows in its frame, beside its model's state. @internal */
export interface ChatUiChartCardFrameConfig {
    title: string;
    height: number;
    icon: ReactElement;
    /** What the chart is, as in `Building <noun>…`. */
    noun: string;
    /** Muted text after the title. */
    meta?: ReactNode;
    /** The label of the chart for screen readers. */
    ariaLabel: string;
    /** The chart, for a card whose model is ready. */
    renderChart: () => ReactNode;
    /** Opens the expanded chart. */
    onExpand: (opener: HTMLElement) => void;
}

/**
 * The frame of a chart card in each of its states: a placeholder while it builds or loads, a
 * note that says why there is nothing to chart, an error with Retry, or the chart with Expand
 * and the options menu.
 * @internal
 */
export function chartCardFrame(
    impl: ChatUiChartCardModel<ChatUiStoreChartModel>,
    config: ChatUiChartCardFrameConfig
): ReactNode {
    const {title, height, icon, noun, meta, ariaLabel, renderChart, onExpand} = config,
        {state, error} = impl.source,
        body = (item: ReactNode) =>
            div({
                className: 'xh-chat-ui-chart__body',
                style: height ? {height} : null,
                children: item
            });

    if (state === 'building' && !title) {
        return chatUiFrame({status: `Building ${noun}…`, children: body(null)});
    }

    if (state === 'building' || state === 'waiting' || state === 'loading') {
        return chatUiFrame({
            title,
            icon,
            children: body(chatUiSkeleton(null)),
            footer:
                state === 'building'
                    ? null
                    : div({className: 'xh-chat-ui-chart__busy', children: 'Loading rows…'})
        });
    }

    if (state === 'empty' || state === 'refused' || state === 'invalid') {
        return chatUiFrame({title, icon, children: body(nothingToChart(impl, state, error))});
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
                        message:
                            state === 'missing'
                                ? getMissingDataText('chart')
                                : "The chart's rows could not be loaded.",
                        actionFn: canRetry ? () => impl.retry() : null,
                        actionButtonProps: canRetry ? {text: 'Retry', icon: Icon.refresh()} : null
                    })
                })
            )
        });
    }

    const {chartModel, notes} = impl,
        isOpen = impl.isOpenInPanel;

    return chatUiFrame({
        title,
        icon,
        meta,
        footer: isEmpty(notes)
            ? null
            : div({
                  className: 'xh-chat-ui-chart__note',
                  role: 'note',
                  title: notes.join('. '),
                  children: notes.join('. ')
              }),
        headerItems: [
            isOpen
                ? div({key: 'open', className: 'xh-chat-ui-chart__open', children: 'Expanded'})
                : null,
            chatUiExpandButton({
                title,
                isActive: isOpen,
                onClick: onExpand,
                onClose: () => impl.closeInPanel()
            }),
            chartMenuButton({
                key: 'menu',
                exportModel: chartModel,
                filename: title,
                onExpand: () => onExpand(null)
            })
        ],
        children: body(
            chartModel
                ? div({
                      className: 'xh-chat-ui-chart__plot',
                      // Names the chart for screen readers, which otherwise hear only "Created
                      // with Highcharts". Download CSV in the options menu has the data.
                      role: 'img',
                      'aria-label': ariaLabel,
                      children: renderChart()
                  })
                : chatUiSkeleton(null)
        )
    });
}

/**
 * The load of a chart card's rows by reference, in its spec's `render`: only the columns it
 * plots, through the filter of its props. Null for rows passed inline. A hook, so call it on
 * every render.
 * @internal
 */
export function useChartCardLoad(
    context: ChatUiRenderContext,
    data: unknown,
    filter: ChatDataFilter[],
    fields: string[]
): ChatDataLoadModel {
    // The load leaves out fields the result lacks, so that the card can name them.
    const load = useChatDataLoad(context, 'data', {
        view: isEmpty(filter) ? {} : {filter},
        columns: isEmpty(fields) ? undefined : fields
    });
    return isString(data) ? load : null;
}

/** The label of a chart for screen readers: `<title>: <noun> of <n> series`. @internal */
export function getChartAriaLabel(title: string, noun: string, seriesCount: number): string {
    const series = seriesCount === 1 ? '1 series' : `${seriesCount} series`;
    return title
        ? `${title}: ${noun} of ${series}`
        : `${noun[0].toUpperCase()}${noun.slice(1)} of ${series}`;
}

//------------------
// Implementation
//------------------
const INLINE_ID = 'xh-inline-chart';

// Nothing to chart: say why, and offer the table where there are rows it can show.
function nothingToChart(
    impl: ChatUiChartCardModel<ChatUiStoreChartModel>,
    state: 'empty' | 'refused' | 'invalid',
    error: unknown
): ReactNode {
    const hasRows =
            state === 'refused' || (state === 'invalid' && !isEmpty(impl.source.frame?.rows)),
        titles = {
            empty: 'No rows to chart',
            refused: 'Chart unavailable',
            invalid: 'Nothing to chart'
        },
        detail =
            state === 'refused' && isString(error)
                ? error
                : state === 'invalid' && isArray(error)
                  ? error.map((it, idx) => div({key: idx, children: it}))
                  : null;

    return div({
        className: 'xh-chat-ui-center',
        role: 'note',
        children: [
            Icon.chartLine({className: 'xh-chat-ui-chart__empty-icon'}),
            div({className: 'xh-chat-ui-center__title', children: titles[state]}),
            ...(isArray(detail) ? detail : [detail]),
            hasRows && impl.canShowTable && (impl.props.registry || !impl.props.load)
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
