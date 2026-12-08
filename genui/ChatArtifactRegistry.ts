import {HoistBase, type PlainObject} from '@xh/hoist/core';
import {action, observableRef} from '@xh/hoist/mobx';
import {throwIf} from '@xh/hoist/utils/js';
import {castArray, isEmpty, isEqual, keyBy} from 'lodash';
import {CHAT_DATA_ROW_ID, type ChatDataColumn, type ChatDataFrame} from './ChatData';
import {ChatDataLease, type ChatDataRequest} from './ChatDataLease';
import {normalizeSortBy, sortRows} from '../impl/DataSortUtils';
import {getOwn} from '../impl/LangUtils';
import {isChatArtifact} from '../impl/ArtifactUtils';

/**
 * A result set that a tool produced, for a component to show by reference. The model names the
 * artifact by its id, and never writes the rows. The first rows may come inline, and a
 * {@link ChatDataSource} loads the rest on demand.
 *
 * This is the value of an `xh.chat.artifact` event, and the shape of each entry under
 * `metadata.artifacts` of a tool result or a stored message.
 */
export interface ChatArtifact {
    /** Id the model refers to the artifact by, unique within the chat. */
    id: string;

    /** The columns, in display order. */
    columns: ChatDataColumn[];

    /** The first rows of the result, if sent inline. */
    rows?: PlainObject[];

    /** Number of rows in the whole result. */
    totalRows: number;

    /** App data about the artifact, such as the query that produced it. */
    metadata?: PlainObject;
}

/** A request for a page of an artifact's rows - see {@link ChatDataSource}. */
export interface ChatDataLoadSpec {
    /** Id of the artifact. */
    artifactId: string;

    /** The columns to return, by name. Never empty. */
    columns: string[];

    /** Index of the first row to load. */
    offset: number;

    /** Number of rows to load - never past the end of the result. */
    limit: number;

    /**
     * Hoist sorter strings, as `pnl|desc`, first sorter first. Empty for the result's own order.
     * Sent only to a source that `sorts`.
     */
    sortBy: string[];

    /** Aborts when no consumer still wants the rows, or the registry is destroyed. */
    signal: AbortSignal;
}

/**
 * Loads the rows of artifacts that are not yet in the browser - typically from the app's server,
 * which keeps the result sets its tools produce. Return a column-oriented response through
 * {@link fromColumnar}, which is much smaller than rows for a whole result.
 *
 * A response holds exactly the rows requested: `limit` rows, or fewer only at the end of the
 * result. A different count fails the load, as the result has changed. Its `columns` list every
 * requested column, and the registry drops any other. A frame with rows but no columns fails.
 * Its `totalRows` is ignored, as the artifact's own count stands. The registry asks for a whole
 * result in one request, which the source may split for its backend.
 *
 * A source that `sorts` orders rows by `asc` or `desc` only, puts empty values last in both
 * directions, and breaks ties by the result's own order, so that pages never repeat or skip a row.
 */
export interface ChatDataSource {
    loadAsync(spec: ChatDataLoadSpec): Promise<ChatDataFrame>;

    /** True if `loadAsync` honors `spec.sortBy`. Default false. */
    sorts?: boolean;
}

/** Configuration for a {@link ChatArtifactRegistry}. */
export interface ChatArtifactRegistryConfig {
    /** Loads rows that are not yet in the browser. Without one, only inline rows show. */
    dataSource?: ChatDataSource;

    /** Artifacts to start with. */
    artifacts?: ChatArtifact[];
}

/**
 * The artifacts of one chat, by id, and the rows loaded for them. Components that take data by
 * reference read it here, so that large results stay out of the model's context and the user sees
 * numbers straight from the source.
 *
 * Add artifacts as tools produce them, and as stored messages restore. A consumer takes rows with
 * {@link lease}, which loads them through the app's {@link ChatDataSource} and keeps them while the
 * lease lives. Give each version of a result its own id: a changed artifact added under an id
 * drops the rows loaded for it.
 *
 * Give a {@link ChatUiCatalog} the registry of each chat with its `artifacts` config.
 */
export class ChatArtifactRegistry extends HoistBase {
    /** Loads rows that are not yet in the browser, or null. */
    readonly dataSource: ChatDataSource;

    constructor(config: ChatArtifactRegistryConfig = {}) {
        super();
        this.dataSource = config.dataSource ?? null;
        if (config.artifacts) this.add(config.artifacts);
    }

    /**
     * Add artifacts, or replace those with the same ids. An artifact equal to the one it replaces,
     * as a stored message restores it, changes nothing. A changed one - new columns, row count,
     * inline rows or metadata - drops every block of rows leased for its id, aborts their loads,
     * and turns their leases stale.
     */
    @action
    add(artifacts: ChatArtifact | ChatArtifact[]) {
        const added = castArray(artifacts);
        added.forEach(it =>
            throwIf(!isChatArtifact(it), 'A ChatArtifact requires an id, columns and totalRows.')
        );

        const next = {...this.artifacts},
            changedIds = new Set<string>();
        let isNoop = true;
        added.forEach(it => {
            const prior = getOwn(next, it.id);
            if (prior && isSameArtifact(prior, it)) return;
            if (prior) changedIds.add(it.id);
            next[it.id] = it;
            isNoop = false;
        });
        if (isNoop) return;

        this.artifacts = next;
        changedIds.forEach(id => this.dropLeasedRows(id));
    }

    /** An artifact by id, or null. Observable. */
    get(id: string): ChatArtifact {
        return getOwn(this.artifacts, id);
    }

    /**
     * Take rows of an artifact. Plan the request with {@link planLoad}, and destroy the lease once
     * its consumer no longer shows the rows.
     *
     * A request is served only by rows loaded for the same artifact, columns, sort, offset and
     * limit - a block. A lease of a block in flight shares its load, and a block with no lease is
     * dropped. Three sources serve a request in the browser, with no load:
     *
     *  - the artifact's inline rows, when they hold the whole result, for any request.
     *  - the inline rows, for a request in the result's own order within them.
     *  - a loaded block of every column and row, in the result's own order, for any columns and
     *    sort.
     *
     * @returns a lease, ready at once if served in the browser. Its rows load as it is taken.
     * @throws for an unknown artifact, column or sorter, a sort from a source that cannot sort,
     *      or rows past the inline ones with no data source.
     */
    lease(request: ChatDataRequest): ChatDataLease {
        throwIf(this.isDestroyed, 'This ChatArtifactRegistry is destroyed.');
        const artifact = this.get(request.artifactId);
        throwIf(!artifact, `Unknown artifact '${request.artifactId}'.`);

        const req = normalizeRequest(artifact, request),
            served = this.serveInBrowser(artifact, req);
        throwIf(
            !served && !this.dataSource,
            `Rows of '${artifact.id}' past its inline rows need a data source, and there is no ` +
                'data source.'
        );
        throwIf(
            !served && !isEmpty(req.sortBy) && !this.dataSource.sorts,
            `The data source cannot sort the rows of '${artifact.id}'.`
        );

        const lease = new ChatDataLease(req, it => this.release(it));
        if (served) {
            this.leases.set(lease, null);
            lease.setFrame(served);
            return lease;
        }

        const key = getBlockKey(req),
            block = this.blocks.get(key) ?? this.startBlock(artifact, req, key);
        block.leases.add(lease);
        this.leases.set(lease, block);
        if (block.frame) lease.setFrame(block.frame);
        return lease;
    }

    /** Remove all artifacts and loaded rows, abort loads in flight, and turn leases stale. */
    @action
    clear() {
        this.dropLeasedRows(null);
        this.artifacts = {};
    }

    override destroy() {
        super.destroy();
        // After destroy, so that a consumer that leases again as its lease turns stale is refused.
        this.dropLeasedRows(null);
    }

    //------------------
    // Implementation
    //------------------
    @observableRef private accessor artifacts: Record<string, ChatArtifact> = {};

    // Rows for leases, by the key of their request - in flight or loaded.
    private readonly blocks = new Map<string, ChatDataBlock>();

    // Live leases, each with its block - or null if served in the browser, or turned stale.
    private readonly leases = new Map<ChatDataLease, ChatDataBlock>();

    private startBlock(
        artifact: ChatArtifact,
        request: ChatDataRequest,
        key: string
    ): ChatDataBlock {
        const block: ChatDataBlock = {
            key,
            artifactId: artifact.id,
            request,
            leases: new Set(),
            frame: null,
            isSettled: false,
            abortController: new AbortController()
        };
        this.blocks.set(key, block);
        void this.loadBlockAsync(artifact, block);
        return block;
    }

    private async loadBlockAsync(artifact: ChatArtifact, block: ChatDataBlock) {
        const {request} = block,
            {signal} = block.abortController;
        try {
            const loaded = await this.dataSource.loadAsync({
                artifactId: artifact.id,
                columns: request.columns,
                offset: request.offset,
                limit: request.limit,
                sortBy: request.sortBy,
                signal
            });
            if (signal.aborted) return;
            const frame = toLoadedFrame(artifact, request, loaded);
            block.isSettled = true;
            block.frame = frame;
            block.leases.forEach(it => it.setFrame(frame));
        } catch (e) {
            if (signal.aborted) return;
            // A failed block is dropped, so that the next lease of its request loads again.
            block.isSettled = true;
            this.dropBlock(block);
            block.leases.forEach(it => it.setError(e));
        }
    }

    private release(lease: ChatDataLease) {
        const block = this.leases.get(lease);
        this.leases.delete(lease);
        if (!block) return;
        block.leases.delete(lease);
        if (!block.leases.size) this.dropBlock(block);
    }

    private dropBlock(block: ChatDataBlock) {
        if (this.blocks.get(block.key) === block) this.blocks.delete(block.key);
        if (!block.isSettled) block.abortController.abort();
    }

    /**
     * Drop the blocks of an artifact, or of all with a null id, and turn their leases stale. An
     * action, and over a copy of the leases, so that a consumer that leases again as its lease
     * turns stale never gets its new lease turned stale too.
     */
    @action
    private dropLeasedRows(id: string) {
        [...this.blocks.values()].forEach(block => {
            if (id == null || block.artifactId === id) this.dropBlock(block);
        });
        [...this.leases.keys()].forEach(lease => {
            if (id == null || lease.request.artifactId === id) {
                this.leases.set(lease, null);
                lease.markStale();
            }
        });
    }

    private serveInBrowser(artifact: ChatArtifact, request: ChatDataRequest): ChatDataFrame {
        const {offset, limit, sortBy} = request,
            {totalRows} = artifact,
            // Rows past the row count are not part of the result.
            inline = (artifact.rows ?? []).slice(0, totalRows),
            end = offset + limit;

        let rows: PlainObject[];
        if (limit === 0) {
            rows = [];
        } else if (inline.length >= totalRows || (isEmpty(sortBy) && end <= inline.length)) {
            rows = inline;
        } else {
            const complete = this.blocks.get(
                getBlockKey({
                    artifactId: artifact.id,
                    columns: artifact.columns.map(it => it.name),
                    offset: 0,
                    limit: totalRows,
                    sortBy: []
                })
            );
            rows = complete?.frame?.rows;
        }
        if (!rows) return null;

        const byName = keyBy(artifact.columns, 'name'),
            sorted = sortRows(rows, sortBy, field => byName[field].type);
        return toFrame(artifact, request.columns, sorted.slice(offset, end), offset);
    }
}

//------------------
// Implementation
//------------------
/** Rows loaded for one request, shared by every lease of it. */
interface ChatDataBlock {
    key: string;
    artifactId: string;
    request: ChatDataRequest;
    leases: Set<ChatDataLease>;
    frame: ChatDataFrame;
    isSettled: boolean;
    abortController: AbortController;
}

function isSameArtifact(a: ChatArtifact, b: ChatArtifact): boolean {
    return (
        a === b ||
        (a.totalRows === b.totalRows &&
            isEqual(a.columns, b.columns) &&
            isEqual(a.rows ?? null, b.rows ?? null) &&
            isEqual(a.metadata ?? null, b.metadata ?? null))
    );
}

/** A request checked against its artifact, in the one form its block key reads. */
function normalizeRequest(artifact: ChatArtifact, request: ChatDataRequest): ChatDataRequest {
    const names = artifact.columns.map(it => it.name),
        checkColumn = (name: string) =>
            throwIf(!names.includes(name), `Artifact '${artifact.id}' has no column '${name}'.`);

    throwIf(isEmpty(request.columns), 'A data request needs at least one column.');
    request.columns.forEach(checkColumn);
    (request.sortBy ?? []).forEach(it => {
        const [field, dir, ...rest] = it.split('|');
        throwIf(
            (dir != null && dir !== 'asc' && dir !== 'desc') || !isEmpty(rest),
            `Invalid sorter '${it}' - use 'field|asc' or 'field|desc'.`
        );
        checkColumn(field);
    });

    const offset = Math.max(0, request.offset),
        end = Math.max(offset, Math.min(offset + request.limit, artifact.totalRows));
    return {
        artifactId: artifact.id,
        columns: names.filter(it => request.columns.includes(it)),
        offset,
        limit: end - offset,
        sortBy: normalizeSortBy(request.sortBy ?? [])
    };
}

function getBlockKey(request: ChatDataRequest): string {
    const {artifactId, columns, sortBy, offset, limit} = request;
    return JSON.stringify([artifactId, columns, sortBy, offset, limit]);
}

/**
 * A frame of the requested columns, in the artifact's order, with its row count. Each row's id is
 * its position in the order of the request.
 */
function toFrame(
    artifact: ChatArtifact,
    columns: string[],
    rows: PlainObject[],
    offset: number
): ChatDataFrame {
    return {
        columns: artifact.columns.filter(it => columns.includes(it.name)),
        rows: rows.map((row, idx) => ({
            ...Object.fromEntries(columns.map(it => [it, row[it]])),
            [CHAT_DATA_ROW_ID]: offset + idx
        })),
        totalRows: artifact.totalRows
    };
}

/** A frame from the data source, checked against its request. */
function toLoadedFrame(
    artifact: ChatArtifact,
    request: ChatDataRequest,
    loaded: ChatDataFrame
): ChatDataFrame {
    const rows = loaded?.rows ?? [],
        returned = new Set((loaded?.columns ?? []).map(it => it.name));
    throwIf(
        rows.length !== request.limit,
        `The data source returned ${rows.length} rows of '${artifact.id}', not the ` +
            `${request.limit} requested. The result may have changed.`
    );
    request.columns.forEach(it =>
        throwIf(
            !returned.has(it),
            `The data source returned no column '${it}' of '${artifact.id}'.`
        )
    );
    return toFrame(artifact, request.columns, rows, request.offset);
}
