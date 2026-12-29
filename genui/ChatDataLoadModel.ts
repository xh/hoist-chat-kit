import {HoistModel, useLocalModel} from '@xh/hoist/core';
import {action, computed, observableRef} from '@xh/hoist/mobx';
import {throwIf} from '@xh/hoist/utils/js';
import {createObservableRef, useOnMount} from '@xh/hoist/utils/react';
import {useEffect} from 'react';
import {isArray, isEmpty, isEqual, isString, omit, uniq, without} from 'lodash';
import type {ChatMessage, ChatTranscript} from '../core';
import type {ChatArtifact, ChatArtifactRegistry, ChatDataResolution} from './ChatArtifactRegistry';
import type {ChatDataFrame} from './ChatData';
import type {ChatDataLease} from './ChatDataLease';
import {
    applyDataView,
    type ChatChartView,
    type ChatDataView,
    describeDataViewProblems,
    findDataViewProblems
} from './ChatDataView';
import {
    type ChatDataConsumer,
    type ChatLoadPlan,
    getDataSourceKind,
    planLoad
} from './ChatLoadPlan';
import type {ChatUiRenderContext} from './ChatUiComponentSpec';
import {getDataProps, isMessageStreaming} from './impl/renderSupport';
import {isAbortError} from '../impl/AbortUtils';
import {normalizeSortBy} from '../impl/DataSortUtils';

/**
 * Load the rows behind a reference prop of a catalog component, in its `render`. Plans with the
 * `consumer` and `maxRows` of the prop's entry in the spec's `dataProps`, and returns a model that
 * lives as long as the component. Put its `ref` on the element that shows the rows, so that it
 * loads once the element scrolls into view, and render by its `state`.
 *
 * @param context - the render context of the component.
 * @param prop - name of the reference prop, listed in the spec's `dataProps` with a `consumer`.
 * @param opts - the view, and what to load and keep.
 */
export function useChatDataLoad(
    context: ChatUiRenderContext,
    prop: string,
    opts: ChatDataLoadOptions = {}
): ChatDataLoadModel {
    const {catalog, element, artifacts, isPartial, host, chatModel, messageId} = context,
        spec = catalog.getComponent(element.component),
        entry = spec ? getDataProps(spec).find(it => it.name === prop) : null;
    throwIf(
        !entry?.consumer || entry.maxRows == null,
        `useChatDataLoad() needs '${prop}' in the dataProps of component ` +
            `'${element.component}', with a consumer and maxRows.`
    );

    const model = useLocalModel(ChatDataLoadModel),
        value = element.props?.[prop],
        config: ChatDataLoadConfig = {
            ...opts,
            registry: artifacts,
            artifactId: isString(value) && value ? value : null,
            consumer: entry.consumer,
            maxRows: entry.maxRows,
            isComplete: !isPartial || element.isPartial === false,
            isStreaming: isMessageStreaming(context),
            transcript: host ?? chatModel ?? null,
            messageId: messageId ?? null
        };

    // After each render, as a model must not change while its component renders.
    useEffect(() => model.configure(config));
    useOnMount(() => model.noteMounted());
    return model;
}

/**
 * Where a {@link ChatDataLoadModel} is:
 *
 *  - `waiting` - for complete props, for the artifact while the reply streams, for the reply to
 *    end before a reference resolves, or for the element to scroll into view.
 *  - `loading` - the reference is resolving, or rows are loading.
 *  - `ready` - the rows to show are in `frame`.
 *  - `refused` - the plan refused the view. `refusal` says why.
 *  - `missing` - no artifact has the id, and the reply is over. Or the data source resolved the
 *    reference to nothing.
 *  - `failed` - the resolve or the load failed, with the reason in `error`. `retry()` runs it
 *    again.
 */
export type ChatDataLoadState = 'waiting' | 'loading' | 'ready' | 'refused' | 'missing' | 'failed';

/** Options for `useChatDataLoad()`. */
export interface ChatDataLoadOptions {
    /** The view the model wrote. Default none. */
    view?: ChatDataView | ChatChartView;

    /**
     * The columns to load, by name. Default every column if the model holds its rows, else the
     * view's columns - for a chart, with its x, y and groupBy columns. Columns the result lacks
     * are left out. If it has none of them, the default applies.
     */
    columns?: string[];

    /**
     * Most columns to load, the first ones, where neither `columns` nor the view names them. For
     * a consumer that does not `hold`. Default every column.
     */
    maxColumns?: number;

    /**
     * True to keep the loaded rows, in `loaded`, while the model lives. False to keep only the
     * rows the consumer shows, and release the rest at once. Default true for a `fullGrid`.
     */
    hold?: boolean;

    /** Rows in a grid card's preview. Default 8, not the app's `ChatUiGrid.defaults`. */
    previewRows?: number;

    /** Rows in a page of a paged grid. Default 1,000, not the app's `ChatUiGrid.defaults`. */
    pageSize?: number;
}

/**
 * What a {@link ChatDataLoadModel} loads: the artifact, the consumer and its limit, and the state
 * of the props and the reply. `useChatDataLoad()` builds it from a component's render context.
 */
export interface ChatDataLoadConfig extends ChatDataLoadOptions {
    /** The registry that holds the artifact. */
    registry: ChatArtifactRegistry;

    /** Id of the artifact, or null if there is none. */
    artifactId: string;

    /** What shows the rows. */
    consumer: ChatDataConsumer;

    /** Most rows the consumer loads. */
    maxRows: number;

    /** True once the props that name the artifact and the view are complete. */
    isComplete: boolean;

    /** True while the reply that names the artifact streams, so that it may still arrive. */
    isStreaming: boolean;

    /**
     * The conversation that holds the reply, and the id of the reply's message. With a data
     * source that has `resolveAsync()`, a reference the registry does not hold resolves in that
     * message once its reply has ended. Default none, for no resolve.
     */
    transcript?: ChatTranscript;
    messageId?: string;
}

/**
 * Loads the rows behind one reference prop of a component, by the load rule of
 * {@link planLoad}. Create one in a component's `render` with `useChatDataLoad()`. Elsewhere,
 * create one, `configure()` it, and call `noteMounted()`.
 *
 * It waits for the element's props to complete and for the element to scroll into view, plans the
 * load, leases the rows, and applies the view in the browser where the plan says so. Without
 * `hold`, it keeps only what its consumer shows and releases the rest. A held lease whose
 * artifact changes loads again. Destroying the model releases its rows and aborts its loads.
 */
export class ChatDataLoadModel extends HoistModel {
    /**
     * A ref for the element that shows the rows. The model loads once the element first scrolls
     * into view. If no element takes the ref, it loads on mount.
     */
    readonly ref = createObservableRef<HTMLElement>();

    /** Where the rows are. Observable. */
    @observableRef accessor state: ChatDataLoadState = 'waiting';

    /** The plan of the current load, or null before one. Observable. */
    @observableRef accessor plan: ChatLoadPlan = null;

    /**
     * The rows to show, with the view applied, once `ready`. A grid card's holds its preview rows.
     * Its `totalRows` counts the rows that match the view's filter. Kept while a new load runs.
     * Observable.
     */
    @observableRef accessor frame: ChatDataFrame = null;

    /**
     * With `hold`, the rows as loaded, before the view, so that a full grid can clear the filter
     * the model wrote. Else null. Observable.
     */
    @observableRef accessor loaded: ChatDataFrame = null;

    /**
     * Rows that match the view's filter - every row if it has none. A top the source applied
     * counts as its rows, since they are the result. Observable.
     */
    @observableRef accessor matchingRows: number = null;

    /** Why the load failed, if `failed`. Else null. Observable. */
    @observableRef accessor error: unknown = null;

    /** For a `paged` plan, the sort of the loaded pages. Observable. */
    @observableRef accessor sortBy: string[] = [];

    /**
     * The artifact, once known. Else null. A resolved artifact has the id the registry gave it,
     * which a side panel can open it by.
     */
    get artifact(): ChatArtifact {
        const {inputs} = this;
        if (inputs?.artifactId == null) return null;
        const ret = inputs.registry.get(inputs.artifactId);
        if (ret) return ret;
        const {resolution} = this;
        return resolution?.state === 'resolved' ? inputs.registry.get(resolution.artifactId) : null;
    }

    /** Rows in the whole result, once the artifact is known. Else null. */
    get totalRows(): number {
        return this.artifact?.totalRows ?? null;
    }

    /**
     * Why the plan was refused, written for the user, if `refused`. Else null. The `reasonCode` of
     * the `plan` codes it, for a component that words its own message.
     */
    get refusal(): string {
        return this.state === 'refused' ? this.plan.reason : null;
    }

    /** True if a `paged` plan has more rows to load, up to its row limit. */
    get canLoadNext(): boolean {
        return (
            this.plan?.type === 'paged' &&
            this.state === 'ready' &&
            !this.isLoadingNext &&
            this.getRowCount() < this.getPagedLimit()
        );
    }

    /** For a `paged` plan, load the next page. Rejects if it fails. */
    async loadNextAsync(): Promise<void> {
        if (!this.canLoadNext) return;
        const offset = this.getRowCount(),
            limit = Math.min(
                this.inputs.pageSize ?? DEFAULT_PAGE_SIZE,
                this.getPagedLimit() - offset
            );
        this.setIsLoadingNext(true);
        try {
            await this.loadPageAsync(offset, limit);
        } finally {
            this.setIsLoadingNext(false);
        }
    }

    /**
     * For a `paged` plan, load again from the first row in a new sort, and drop the pages of the
     * old one. Ignored for any other plan.
     *
     * @param sortBy - Hoist sorter strings, as `pnl|desc`. Empty for the result's own order.
     */
    @action
    setSortBy(sortBy: string[]) {
        if (this.plan?.type !== 'paged') return;
        this.releaseLeases();
        this.pages = [];
        this.sortBy = normalizeSortBy(sortBy);
        this.state = 'loading';
        void this.loadPageAsync(0, this.plan.limit).catch(() => null);
    }

    /**
     * Load again after a failure, with a new lease. A `paged` plan loads its first page again in
     * its current sort.
     */
    @action
    retry() {
        if (this.state === 'failed' && this.plan?.type === 'paged') {
            this.setSortBy(this.sortBy);
            return;
        }
        if (this.resolution?.state === 'failed') {
            this.inputs.registry.resolve(this.inputs.artifactId, this.message);
            return;
        }
        this.loadedInputs = null;
        this.sync();
    }

    constructor() {
        super();
        this.addReaction(
            {
                track: () => this.ref.current,
                run: el => this.observeElement(el)
            },
            {
                track: () => [
                    this.inputs,
                    this.isVisible,
                    this.artifact,
                    this.resolution,
                    this.isReplyEnded,
                    this.leases.some(it => it.isStale)
                ],
                run: () => this.sync()
            }
        );
    }

    /**
     * Set what to load. `useChatDataLoad()` calls it after each render. Outside a catalog
     * component, such as in a side panel, call it to load, and again on any change. A config equal
     * to the current one changes nothing.
     */
    @action
    configure(config: ChatDataLoadConfig) {
        const prior = this.inputs;
        if (
            prior?.registry === config.registry &&
            (prior.transcript ?? null) === (config.transcript ?? null) &&
            isEqual(omit(prior, IDENTITY_KEYS), omit(config, IDENTITY_KEYS))
        ) {
            return;
        }
        this.inputs = config;
    }

    /**
     * Note that the element that shows the rows has mounted. If no element took `ref`, the model
     * then loads at once. `useChatDataLoad()` calls it, and a host without an element calls it
     * after `configure()`. A host that is a Hoist model calls it in `afterLinked()`.
     */
    @action
    noteMounted() {
        if (!this.ref.current) this.isVisible = true;
    }

    override destroy() {
        this.observer?.disconnect();
        this.releaseLeases();
        super.destroy();
    }

    //------------------
    // Implementation
    //------------------
    @observableRef private accessor inputs: ChatDataLoadConfig = null;
    @observableRef private accessor isVisible = false;
    @observableRef private accessor isLoadingNext = false;

    // Live leases: one, or a page each for a `paged` plan. Observed for staleness.
    @observableRef private accessor leases: ChatDataLease[] = [];

    // The frame of each page loaded, before the view. One unless `paged`.
    private pages: ChatDataFrame[] = [];

    // What the current load is for, so that the model loads again only when that changes.
    private loadedInputs: ChatDataLoadConfig = null;
    private loadedArtifact: ChatArtifact = null;

    // True once a model without `hold` has shown its rows and released them.
    private isReleased = false;

    private observer: IntersectionObserver = null;

    // The message that holds the reference, if the model can resolve it. Replaced on every
    // streamed change, so read only through `isReplyEnded` and at the resolve.
    @computed
    private get message(): ChatMessage {
        const {inputs} = this;
        if (
            !inputs?.transcript ||
            inputs.messageId == null ||
            inputs.artifactId == null ||
            !inputs.registry.dataSource?.resolveAsync
        ) {
            return null;
        }
        return inputs.transcript.messages.find(it => it.id === inputs.messageId) ?? null;
    }

    // True if the reference can resolve: the source resolves, and the message is known.
    @computed
    private get canResolve(): boolean {
        return this.message != null;
    }

    // True once the reply that holds the reference has ended: complete, failed, or stopped. A
    // paused reply resumes into the same message, and a detached one still runs on the server.
    @computed
    private get isReplyEnded(): boolean {
        const {message} = this;
        return (
            message != null &&
            ENDED_STATUSES.includes(message.status) &&
            !message.metadata?.detached
        );
    }

    // The resolve of the reference in its message, or null.
    @computed
    private get resolution(): ChatDataResolution {
        const {inputs} = this;
        return this.canResolve
            ? inputs.registry.getResolution(inputs.artifactId, inputs.messageId)
            : null;
    }

    private observeElement(el: HTMLElement) {
        this.observer?.disconnect();
        this.observer = null;
        if (!el || this.isVisible) return;

        if (typeof IntersectionObserver === 'undefined') {
            this.setIsVisible(true);
            return;
        }
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(it => it.isIntersecting)) return;
            observer.disconnect();
            this.setIsVisible(true);
        });
        observer.observe(el);
        this.observer = observer;
    }

    @action
    private setIsVisible(isVisible: boolean) {
        this.isVisible = isVisible;
    }

    @action
    private setIsLoadingNext(isLoadingNext: boolean) {
        this.isLoadingNext = isLoadingNext;
    }

    @action
    private sync() {
        const {inputs, artifact} = this;
        if (!inputs?.isComplete) return this.reset('waiting');
        if (!artifact) {
            if (this.canResolve) return this.syncResolve();
            return this.reset(inputs.isStreaming ? 'waiting' : 'missing');
        }
        if (!this.isVisible) return this.reset('waiting');

        // A stale lease reads first: one that turned stale while loading stays `loading`.
        const hasStale = this.leases.some(it => it.isStale);
        if (
            !hasStale &&
            isSameLoad(this.loadedInputs, inputs) &&
            (this.loadedArtifact === artifact || this.isReleased)
        ) {
            return;
        }
        this.start(inputs, artifact);
    }

    // Resolve the reference once its reply has ended and its element is in view.
    @action
    private syncResolve() {
        if (!this.isReplyEnded || !this.isVisible) return this.reset('waiting');
        const {inputs, resolution} = this;
        if (!resolution) {
            this.reset('loading');
            try {
                inputs.registry.resolve(inputs.artifactId, this.message);
            } catch (e) {
                this.fail(e);
            }
            return;
        }
        switch (resolution.state) {
            case 'resolving':
                return this.reset('loading');
            case 'failed':
                this.reset('failed');
                this.error = resolution.error;
                return;
            default:
                return this.reset('missing');
        }
    }

    @action
    private reset(state: ChatDataLoadState) {
        this.releaseLeases();
        this.pages = [];
        this.loadedInputs = null;
        this.loadedArtifact = null;
        this.isReleased = false;
        this.plan = null;
        this.frame = null;
        this.loaded = null;
        this.matchingRows = null;
        this.error = null;
        this.state = state;
    }

    @action
    private start(inputs: ChatDataLoadConfig, artifact: ChatArtifact) {
        this.releaseLeases();
        this.pages = [];
        this.loadedInputs = inputs;
        this.loadedArtifact = artifact;
        this.isReleased = false;
        this.error = null;

        // A view that does not fit its result can never load, so a retry would not help.
        const problems = findDataViewProblems(inputs.view ?? {}, artifact.columns);
        if (!isEmpty(problems)) {
            this.refuse({
                type: 'refused',
                offset: 0,
                limit: 0,
                sortBy: [],
                appliesView: false,
                reason: describeDataViewProblems(problems),
                reasonCode: 'invalidView'
            });
            return;
        }

        const plan = planLoad(inputs.view, artifact, {
            source: getDataSourceKind(inputs.registry.dataSource),
            maxRows: this.getMaxRows(),
            consumer: inputs.consumer,
            previewRows: inputs.previewRows,
            pageSize: inputs.pageSize
        });
        if (plan.type === 'refused') {
            this.refuse(plan);
            return;
        }
        this.plan = plan;
        this.sortBy = plan.sortBy;

        this.state = 'loading';
        void this.loadPageAsync(plan.offset, plan.limit).catch(() => null);
    }

    /** Lease a page of rows, and show them once loaded. Rejects if the load fails. */
    private async loadPageAsync(offset: number, limit: number) {
        const {inputs, loadedArtifact: artifact} = this;
        let lease: ChatDataLease;
        try {
            lease = inputs.registry.lease({
                artifactId: artifact.id,
                columns: this.getRequestColumns(artifact),
                offset,
                limit,
                sortBy: this.sortBy
            });
            this.addLease(lease);

            const frame = lease.state === 'ready' ? lease.frame : await lease.whenReadyAsync();
            if (!this.leases.includes(lease)) return;
            this.addPage(frame);
        } catch (e) {
            // A load that a new one replaced, or that turned stale, needs no state.
            if (lease && !this.leases.includes(lease)) return;
            if (isAbortError(e) && lease?.isStale) return;

            // A failed next page leaves the pages already shown.
            if (offset > 0 && this.pages.length) {
                this.dropLease(lease);
                throw e;
            }
            this.fail(e);
        }
    }

    @action
    private dropLease(lease: ChatDataLease) {
        lease?.destroy();
        this.leases = without(this.leases, lease);
    }

    @action
    private addLease(lease: ChatDataLease) {
        this.leases = [...this.leases, lease];
    }

    @action
    private addPage(page: ChatDataFrame) {
        this.pages = [...this.pages, page];
        const {inputs, plan} = this,
            raw: ChatDataFrame =
                this.pages.length === 1 ? page : {...page, rows: this.pages.flatMap(it => it.rows)},
            view = this.getAppliedView(),
            applied = applyDataView(raw, view),
            matchingRows = plan.appliesView
                ? applied.totalRows
                : this.getSourceRows(inputs.view, this.loadedArtifact),
            rows =
                inputs.consumer === 'previewGrid'
                    ? applied.rows.slice(0, inputs.previewRows ?? DEFAULT_PREVIEW_ROWS)
                    : applied.rows;

        this.frame = {...applied, rows, totalRows: matchingRows};
        this.matchingRows = matchingRows;
        this.state = 'ready';

        if (this.isHold()) {
            this.loaded = raw;
        } else {
            this.loaded = null;
            if (plan.type !== 'paged') this.pages = [];
            this.releaseLeases();
            this.isReleased = true;
        }
    }

    @action
    private refuse(plan: ChatLoadPlan) {
        this.plan = plan;
        this.sortBy = [];
        this.frame = null;
        this.loaded = null;
        this.matchingRows = null;
        this.state = 'refused';
    }

    @action
    private fail(e: unknown) {
        this.releaseLeases();
        this.error = e;
        this.state = 'failed';
    }

    @action
    private releaseLeases() {
        // A new empty list would trigger the reaction that observes the leases.
        if (isEmpty(this.leases)) return;
        this.leases.forEach(it => it.destroy());
        this.leases = [];
    }

    private isHold(): boolean {
        const {hold, consumer} = this.inputs;
        return hold ?? consumer === 'fullGrid';
    }

    // Rows in the result a source loads with no view in the browser: the top, if any.
    private getSourceRows(view: ChatDataView, artifact: ChatArtifact): number {
        const {totalRows} = artifact;
        return view?.top != null ? Math.min(view.top, totalRows) : totalRows;
    }

    private getMaxRows(): number {
        return this.inputs.maxRows;
    }

    private getPagedLimit(): number {
        return Math.min(this.getMaxRows(), this.loadedArtifact?.totalRows ?? 0);
    }

    private getRowCount(): number {
        return this.pages.reduce((sum, it) => sum + it.rows.length, 0);
    }

    /** The columns the consumer shows, before any the view's filter and sort need. */
    private getShownColumns(artifact: ChatArtifact): string[] {
        const {columns, view, maxColumns} = this.inputs,
            names = artifact.columns.map(it => it.name),
            known = columns?.filter(it => names.includes(it));
        if (!isEmpty(known)) return known;
        if (this.isHold()) return names;

        const viewColumns = view?.columns?.map(getColumnName),
            chartColumns = isChartView(view) ? [view.x, ...view.y, view.groupBy] : [];
        if (!viewColumns && !isChartView(view)) {
            return maxColumns != null ? names.slice(0, Math.max(1, maxColumns)) : names;
        }
        return uniq([...(viewColumns ?? []), ...chartColumns].filter(it => it != null));
    }

    private getRequestColumns(artifact: ChatArtifact): string[] {
        const {view} = this.inputs,
            ret = this.getShownColumns(artifact);
        if (!this.plan.appliesView || !view) return ret;
        const sortField = view.sortBy?.split('|')[0];
        return uniq([...ret, ...(view.filter ?? []).map(it => it.field), sortField]).filter(
            it => it != null
        );
    }

    /**
     * The view to apply to the loaded rows: all of it where the plan says so, else its columns
     * only, as the source already applied its sort and top. View columns that were not loaded are
     * left out.
     */
    private getAppliedView(): ChatDataView {
        const {inputs, plan, loadedArtifact: artifact} = this,
            view = inputs.view ?? {},
            ret: ChatDataView = plan.appliesView ? view : omit(view, ['filter', 'sortBy', 'top']),
            requested = this.getRequestColumns(artifact);

        if (view.columns) {
            const columns = view.columns.filter(it => requested.includes(getColumnName(it)));
            return {...ret, columns};
        }
        const columns = inputs.columns?.filter(it => requested.includes(it));
        return isEmpty(columns) ? ret : {...ret, columns};
    }
}

//------------------
// Implementation
//------------------
const DEFAULT_PREVIEW_ROWS = 8,
    DEFAULT_PAGE_SIZE = 1_000,
    ENDED_STATUSES = ['complete', 'error', 'aborted'],
    // Config compared by identity, not by value.
    IDENTITY_KEYS = ['registry', 'transcript'];

function isChartView(view: ChatDataView): view is ChatChartView {
    return isArray((view as ChatChartView)?.y);
}

function getColumnName(column: string | {name: string}): string {
    return isString(column) ? column : column?.name;
}

/**
 * True if two configs load the same rows. `isStreaming` only decides `waiting` or `missing` for an
 * artifact not yet known, so the end of a reply never loads again. The transcript only finds the
 * message to resolve in.
 */
function isSameLoad(a: ChatDataLoadConfig, b: ChatDataLoadConfig): boolean {
    if (a === b) return true;
    if (!a || !b || a.registry !== b.registry) return false;
    const keys = [...IDENTITY_KEYS, 'isStreaming'];
    return isEqual(omit(a, keys), omit(b, keys));
}
