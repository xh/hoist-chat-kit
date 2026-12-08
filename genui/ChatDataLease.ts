import {HoistBase} from '@xh/hoist/core';
import {action, observableRef} from '@xh/hoist/mobx';
import type {ChatDataFrame} from './ChatData';
import {raceAbort} from '../impl/AbortUtils';

/** A request for rows of an artifact - see {@link ChatArtifactRegistry.lease}. */
export interface ChatDataRequest {
    /** Id of the artifact. */
    artifactId: string;

    /** The columns to load, by name. Never empty. The frame holds them in the artifact's order. */
    columns: string[];

    /** Index of the first row. */
    offset: number;

    /** Number of rows. The request stops at the end of the result. */
    limit: number;

    /** Hoist sorter strings, as `pnl|desc`, first sorter first. Default the result's own order. */
    sortBy?: string[];
}

/**
 * The state of a {@link ChatDataLease}: `loading` until its rows arrive, then `ready` with them in
 * `frame`, or `failed` with the reason in `error`.
 */
export type ChatDataLeaseState = 'loading' | 'ready' | 'failed';

/**
 * A consumer's hold on rows of an artifact, from {@link ChatArtifactRegistry.lease}. The registry
 * keeps the rows while any lease on them lives, and drops them when the last one is destroyed.
 * Destroy a lease once its consumer no longer shows the rows. Leases of the same request share one
 * load, and the load aborts if every lease on it goes before it settles.
 *
 * A lease turns `isStale` when its artifact is replaced by a changed one, or the registry is
 * cleared. Its rows then no longer match the artifact. Plan again, take a new lease and destroy
 * this one.
 */
export class ChatDataLease extends HoistBase {
    /** The request, with its sort in `field|asc` form and its limit stopped at the last row. */
    readonly request: ChatDataRequest;

    /** Where the rows are. Observable. */
    @observableRef accessor state: ChatDataLeaseState = 'loading';

    /** The rows, once `ready`. Else null. Observable. */
    @observableRef accessor frame: ChatDataFrame = null;

    /** Why the load failed, if `failed`. Else null. Observable. */
    @observableRef accessor error: unknown = null;

    /** True once the artifact changed or was removed. Observable. */
    @observableRef accessor isStale: boolean = false;

    /** Aborts when this lease is destroyed or turns stale. */
    get signal(): AbortSignal {
        return this.abortController.signal;
    }

    /**
     * Wait for the rows.
     * @returns the frame, once `ready`. Rejects if the load fails, or with an abort error if the
     *      lease is destroyed or turns stale first.
     */
    whenReadyAsync(): Promise<ChatDataFrame> {
        return raceAbort(this.loaded, this.signal);
    }

    /** @internal - leases come from {@link ChatArtifactRegistry.lease}. */
    constructor(request: ChatDataRequest, onDestroy: (lease: ChatDataLease) => void) {
        super();
        this.request = request;
        this.onDestroy = onDestroy;
        this.loaded = new Promise((resolve, reject) => {
            this.resolveLoaded = resolve;
            this.rejectLoaded = reject;
        });
        // A lease whose load fails may never be waited on.
        this.loaded.catch(() => null);
    }

    /** @internal */
    @action
    setFrame(frame: ChatDataFrame) {
        this.state = 'ready';
        this.frame = frame;
        this.resolveLoaded(frame);
    }

    /** @internal */
    @action
    setError(error: unknown) {
        this.state = 'failed';
        this.error = error;
        this.rejectLoaded(error);
    }

    /** @internal */
    @action
    markStale() {
        this.isStale = true;
        this.abortController.abort();
    }

    override destroy() {
        this.abortController.abort();
        this.onDestroy(this);
        super.destroy();
    }

    //------------------
    // Implementation
    //------------------
    private readonly abortController = new AbortController();
    private readonly onDestroy: (lease: ChatDataLease) => void;
    private readonly loaded: Promise<ChatDataFrame>;
    private resolveLoaded: (frame: ChatDataFrame) => void;
    private rejectLoaded: (e: unknown) => void;
}
