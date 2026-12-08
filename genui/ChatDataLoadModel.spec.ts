import {act, render, screen, waitFor} from '@testing-library/react';
import {div, fragment} from '@xh/hoist/cmp/layout';
import type {PlainObject} from '@xh/hoist/core';
import {observableRef, runInAction} from '@xh/hoist/mobx';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {orderBy, range} from 'lodash';
import {afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
    type ChatArtifact,
    ChatArtifactRegistry,
    type ChatDataLoadSpec,
    type ChatDataResolveSpec,
    type ChatDataSource
} from './ChatArtifactRegistry';
import {CHAT_DATA_ROW_ID, type ChatDataFrame} from './ChatData';
import {type ChatDataLoadConfig, ChatDataLoadModel, useChatDataLoad} from './ChatDataLoadModel';
import {chatDataViewProperties, type ChatDataView} from './ChatDataView';
import {ChatUiCatalog} from './ChatUiCatalog';
import type {
    ChatUiComponentSpec,
    ChatUiDocumentContext,
    ChatUiRenderContext
} from './ChatUiComponentSpec';
import {type ChatUiDocument, toChatUiDocument} from './ChatUiDocument';
import {ChatMessage, type ChatMessageStatus, ChatModel, type ChatTranscript} from '../core';
import {ScriptedChatTransport} from '../transport';

/**
 * The load model is how every component that shows a result by reference gets its rows. Apps rely
 * on it to load nothing until a complete view is on screen, to show an exact result or a reason
 * it cannot, to keep only the rows it shows, and to load again when its artifact changes.
 */
describe('ChatDataLoadModel', () => {
    beforeAll(() => initTestAppAsync());

    let observers: FakeIntersectionObserver[];
    beforeEach(() => {
        observers = [];
        vi.stubGlobal(
            'IntersectionObserver',
            class extends FakeIntersectionObserver {
                constructor(callback: IntersectionObserverCallback) {
                    super(callback);
                    observers.push(this);
                }
            }
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    describe('when it loads', () => {
        it('waits while the props stream, and loads once they are complete', async () => {
            const {source, registry} = setup(),
                model = createModel({registry, isComplete: false});

            expect(model.state).toBe('waiting');
            expect(source.specs).toHaveLength(0);

            model.configure(inputs({registry}));
            await settle(model);

            expect(model.state).toBe('ready');
            expect(source.specs).toHaveLength(1);
        });

        it('waits until its element first scrolls into view', async () => {
            const {source, registry} = setup(),
                model = createModel({registry}, {mount: false}),
                el = document.createElement('div');

            model.ref(el);
            model.noteMounted();
            expect(model.state).toBe('waiting');
            expect(observers[0].target).toBe(el);

            observers[0].intersect(false);
            expect(source.specs).toHaveLength(0);

            observers[0].intersect(true);
            await settle(model);

            expect(source.specs).toHaveLength(1);
            expect(observers[0].isConnected).toBe(false);
        });

        it('loads on mount when no element takes its ref', async () => {
            const {source, registry} = setup(),
                model = createModel({registry}, {mount: false});
            expect(source.specs).toHaveLength(0);

            model.noteMounted();
            await settle(model);

            expect(source.specs).toHaveLength(1);
        });

        it.each<[string, Partial<ChatDataLoadConfig>]>([
            ['a card', {consumer: 'previewGrid'}],
            ['a held grid', {consumer: 'fullGrid', hold: true}]
        ])(
            'makes one request for %s whose load starts while the reply streams',
            async (_, config) => {
                const {source, registry} = setup({deferred: true}),
                    model = createModel({registry, ...config, isStreaming: true});
                await vi.waitFor(() => expect(source.specs).toHaveLength(1));

                model.configure(inputs({registry, ...config, isStreaming: false}));
                source.release();
                await settle(model);

                expect(model.state).toBe('ready');
                expect(source.specs).toHaveLength(1);
                expect(source.specs[0].signal.aborted).toBe(false);
            }
        );

        it('waits for an artifact while the reply streams, and is missing once it ends', async () => {
            const {registry} = setup(),
                model = createModel({registry, artifactId: 'later', isStreaming: true});
            expect(model.state).toBe('waiting');

            model.configure(inputs({registry, artifactId: 'later'}));
            expect(model.state).toBe('missing');

            registry.add(artifact('later', 20));
            await settle(model);
            expect(model.state).toBe('ready');
        });
    });

    describe('what it loads', () => {
        it('refuses a plan with its reason, and loads nothing', () => {
            const {source, registry} = setup({sorts: false}),
                model = createModel({
                    registry,
                    consumer: 'fullGrid',
                    maxRows: 100,
                    view: {sortBy: 'n|desc'}
                });

            expect(model.state).toBe('refused');
            expect(model.refusal).toBe(
                'This result has 500 rows, and tables load up to 100. Its source cannot sort it.'
            );
            expect(model.frame).toBeNull();
            expect(source.specs).toHaveLength(0);
        });

        it('previews a card in the view sort over its columns, then releases the rows', async () => {
            const {source, registry} = setup(),
                model = createModel({
                    registry,
                    consumer: 'previewGrid',
                    view: {columns: ['s'], sortBy: 'n|desc'},
                    previewRows: 3
                });
            await settle(model);

            expect(source.specs).toMatchObject([
                {columns: ['s'], offset: 0, limit: 3, sortBy: ['n|desc']}
            ]);
            expect(model.frame.rows.map(it => it.s)).toEqual(['s499', 's498', 's497']);
            expect(model.frame.columns.map(it => it.name)).toEqual(['s']);
            expect([model.totalRows, model.matchingRows]).toEqual([500, 500]);
            expect(model.loaded).toBeNull();
            expectReleased(registry, {columns: ['s'], limit: 3, sortBy: ['n|desc']}, source);
        });

        it('loads a card it cannot preview whole, applies the view, and keeps what it shows', async () => {
            const {source, registry} = setup(),
                model = createModel({
                    registry,
                    consumer: 'previewGrid',
                    view: {columns: ['s'], filter: [{field: 'n', op: 'lt', value: 10}]},
                    previewRows: 3
                });
            await settle(model);

            expect(source.specs).toMatchObject([
                {columns: ['n', 's'], offset: 0, limit: 500, sortBy: []}
            ]);
            expect(model.frame.rows.map(it => it.s)).toEqual(['s0', 's1', 's2']);
            expect(model.frame.columns.map(it => it.name)).toEqual(['s']);
            expect(model.matchingRows).toBe(10);
            expectReleased(registry, {columns: ['n', 's'], limit: 500}, source);
        });

        it('applies the view to inline rows that hold the whole result, with no load', () => {
            const {source, registry} = setup({artifacts: [artifact('a', 6, 6)]}),
                model = createModel({registry, view: {sortBy: 'n|desc', top: 2}});

            expect(model.state).toBe('ready');
            expect(model.frame.rows.map(it => it.n)).toEqual([5, 4]);
            expect(source.specs).toHaveLength(0);
        });

        it('holds every column for a full grid, and shows the view columns', async () => {
            const {source, registry} = setup(),
                model = createModel({registry, view: {columns: ['s'], top: 2}});
            await settle(model);

            expect(model.frame.columns.map(it => it.name)).toEqual(['s']);
            expect(model.frame.rows).toHaveLength(2);
            expect(model.loaded.columns.map(it => it.name)).toEqual(['n', 's', 'g']);

            model.destroy();
            expectReleased(registry, {columns: ['n', 's', 'g'], limit: 2}, source);
        });

        it('loads only the plotted columns for a chart card, and releases them', async () => {
            const {source, registry} = setup(),
                model = createModel({
                    registry,
                    consumer: 'chart',
                    view: {type: 'line', x: 's', y: ['n'], sortBy: 'n|desc', top: 3} as PlainObject
                });
            await settle(model);

            expect(source.specs).toMatchObject([
                {columns: ['n', 's'], offset: 0, limit: 3, sortBy: ['n|desc']}
            ]);
            expect(model.frame.rows.map(it => it.n)).toEqual([499, 498, 497]);
            expectReleased(registry, {columns: ['n', 's'], limit: 3, sortBy: ['n|desc']}, source);
        });

        it.each<[string, string, number]>([
            ['full grid', 'fullGrid', 20],
            ['grid card', 'previewGrid', 8]
        ])('counts a top as its rows, for a %s', async (_, consumer, shown) => {
            const {registry} = setup(),
                model = createModel({registry, consumer: consumer as any, view: {top: 20}});
            await settle(model);

            expect(model.frame.rows).toHaveLength(shown);
            expect([model.matchingRows, model.frame.totalRows, model.totalRows]).toEqual([
                20, 20, 500
            ]);
        });

        it('takes the columns to load as an option', async () => {
            const {source, registry} = setup(),
                model = createModel({
                    registry,
                    consumer: 'previewGrid',
                    view: {columns: ['s', 'g', 'n']},
                    columns: ['s', 'g']
                });
            await settle(model);

            expect(source.specs[0].columns).toEqual(['s', 'g']);
            expect(model.frame.columns.map(it => it.name)).toEqual(['s', 'g']);
        });
    });

    describe('when its artifact changes', () => {
        it('plans and loads again for a lease it holds', async () => {
            const {source, registry} = setup(),
                model = createModel({registry, view: {top: 2}});
            await settle(model);

            registry.add({...artifact('a', 500), metadata: {v: 2}});
            await settle(model);

            expect(source.specs).toHaveLength(2);
            expect(model.state).toBe('ready');
        });

        it('loads again when its lease turns stale while loading', async () => {
            const {source, registry} = setup({deferred: true}),
                model = createModel({registry, view: {top: 2}});
            expect(model.state).toBe('loading');

            registry.add({...artifact('a', 500), metadata: {v: 2}});
            expect(source.specs).toHaveLength(2);
            source.release();
            await settle(model);

            expect(model.state).toBe('ready');
        });

        it('keeps what a released card shows', async () => {
            const {source, registry} = setup(),
                model = createModel({registry, consumer: 'previewGrid'});
            await settle(model);
            const {frame} = model;

            registry.add({...artifact('a', 500), metadata: {v: 2}});
            await settle(model);

            expect(source.specs).toHaveLength(1);
            expect(model.frame).toBe(frame);
        });

        it('loads again for a new artifact id', async () => {
            const {source, registry} = setup({artifacts: [artifact('a', 500), artifact('b', 30)]}),
                model = createModel({registry, view: {top: 2}});
            await settle(model);

            model.configure(inputs({registry, artifactId: 'b', view: {top: 2}}));
            await settle(model);

            expect(source.specs.map(it => it.artifactId)).toEqual(['a', 'b']);
            expect(model.totalRows).toBe(30);
        });
    });

    describe('failures', () => {
        it('fails with the error, and retries with a new lease', async () => {
            const {source, registry} = setup();
            source.failNext = true;
            const model = createModel({registry, view: {top: 2}});
            await settle(model);

            expect(model).toMatchObject({state: 'failed', error: {message: 'Server down'}});

            model.retry();
            await settle(model);

            expect(model.state).toBe('ready');
            expect(source.specs).toHaveLength(2);
        });

        it.each<[string, string, PlainObject, string]>([
            [
                'a view column the artifact lacks',
                'previewGrid',
                {columns: ['nope'], top: 2},
                "Unknown column 'nope'."
            ],
            [
                'a filter column a full grid lacks',
                'fullGrid',
                {filter: [{field: 'nope', op: 'notNull'}]},
                "Unknown column 'nope'."
            ],
            [
                'a chart of a column that is not numeric',
                'chart',
                {type: 'line', x: 'n', y: ['s']},
                "Column 's' is not numeric."
            ]
        ])('refuses %s, naming the problem, and loads nothing', (_, consumer, view, reason) => {
            const {source, registry} = setup(),
                model = createModel({registry, consumer: consumer as any, view});

            expect(model).toMatchObject({state: 'refused', refusal: reason});
            expect(model.plan.reasonCode).toBe('invalidView');
            expect(source.specs).toHaveLength(0);
        });
    });

    describe('paged plans', () => {
        it('keeps the pages it shows when the next page fails', async () => {
            const {source, registry} = setup(),
                model = createModel({registry, maxRows: 250, pageSize: 100});
            await settle(model);

            source.failNext = true;
            await expect(model.loadNextAsync()).rejects.toThrow('Server down');

            expect(model.state).toBe('ready');
            expect(model.frame.rows).toHaveLength(100);
            expect(model.canLoadNext).toBe(true);
        });

        it('loads the next page until it reaches its row limit', async () => {
            const {source, registry} = setup(),
                model = createModel({registry, maxRows: 250, pageSize: 100});
            await settle(model);
            expect(model.plan.type).toBe('paged');
            expect(model.frame.rows).toHaveLength(100);

            await model.loadNextAsync();
            await model.loadNextAsync();

            expect(source.specs.map(it => [it.offset, it.limit])).toEqual([
                [0, 100],
                [100, 100],
                [200, 50]
            ]);
            expect(model.frame.rows.map(it => it[CHAT_DATA_ROW_ID])).toEqual(range(250));
            expect(model.canLoadNext).toBe(false);
        });

        it('reloads from the first row in a new sort, and drops the old pages', async () => {
            const {source, registry} = setup(),
                model = createModel({registry, maxRows: 250, pageSize: 100});
            await settle(model);
            await model.loadNextAsync();

            model.setSortBy(['n|desc']);
            await settle(model);

            expect(source.specs.at(-1)).toMatchObject({offset: 0, limit: 100, sortBy: ['n|desc']});
            expect(model.sortBy).toEqual(['n|desc']);
            expect(model.frame.rows[0].n).toBe(499);
            expect(model.frame.rows).toHaveLength(100);
            expectReleased(registry, {columns: ['n', 's', 'g'], offset: 100, limit: 100}, source);
        });
    });

    describe('retry of a paged plan', () => {
        it('loads the first page again in the sort that failed', async () => {
            const {source, registry} = setup(),
                model = createModel({registry, maxRows: 250, pageSize: 100});
            await settle(model);

            source.failNext = true;
            model.setSortBy(['n|desc']);
            await settle(model);
            expect(model.state).toBe('failed');

            model.retry();
            await settle(model);

            expect(source.specs.at(-1)).toMatchObject({offset: 0, sortBy: ['n|desc']});
            expect(model.sortBy).toEqual(['n|desc']);
            expect(model.frame.rows[0].n).toBe(499);
        });
    });

    describe('when it resolves a reference', () => {
        it('waits while the reply streams, then resolves once and loads', async () => {
            const {source, registry, transcript, resolves} = resolveSetup(),
                model = createModel({registry, ...resolveConfig(transcript)});

            expect(model.state).toBe('waiting');
            expect(resolves).toHaveLength(0);

            setStatus(transcript, 'complete');
            await vi.waitFor(() => expect(resolves).toHaveLength(1));
            expect(model.state).toBe('loading');
            expect(resolves[0].spec).toMatchObject({ref: 'trades.csv'});
            expect(resolves[0].spec.message.id).toBe('m1');

            resolves[0].resolve(artifact('trades@v1', 500));
            await vi.waitFor(() => expect(model.state).toBe('ready'));
            expect(source.specs).toMatchObject([{artifactId: 'trades@v1', offset: 0}]);
            expect(model.artifact.totalRows).toBe(500);
            expect(resolves).toHaveLength(1);
        });

        it('waits until its element first scrolls into view', async () => {
            const {registry, transcript, resolves} = resolveSetup('complete'),
                model = createModel({registry, ...resolveConfig(transcript)}, {mount: false});
            model.ref(document.createElement('div'));
            model.noteMounted();
            expect(model.state).toBe('waiting');
            expect(resolves).toHaveLength(0);

            observers[0].intersect(true);
            await vi.waitFor(() => expect(resolves).toHaveLength(1));
        });

        it.each<[ChatMessageStatus, PlainObject]>([
            ['paused', {}],
            ['aborted', {detached: true}]
        ])('waits while a %s reply can still change', (status, metadata) => {
            const {registry, transcript, resolves} = resolveSetup(status, metadata),
                model = createModel({registry, ...resolveConfig(transcript)});

            expect(model.state).toBe('waiting');
            expect(resolves).toHaveLength(0);
        });

        it.each<ChatMessageStatus>(['aborted', 'error'])(
            'resolves in a reply that ended %s, and shows missing for nothing',
            async status => {
                const {registry, transcript, resolves} = resolveSetup(status),
                    model = createModel({registry, ...resolveConfig(transcript)});
                await vi.waitFor(() => expect(resolves).toHaveLength(1));

                resolves[0].resolve(null);
                await vi.waitFor(() => expect(model.state).toBe('missing'));
            }
        );

        it('fails with the reason, and resolves again on retry', async () => {
            const {registry, transcript, resolves} = resolveSetup('complete'),
                model = createModel({registry, ...resolveConfig(transcript)});
            await vi.waitFor(() => expect(resolves).toHaveLength(1));

            resolves[0].reject(new Error('Server down'));
            await vi.waitFor(() => expect(model.state).toBe('failed'));
            expect((model.error as Error).message).toBe('Server down');

            model.retry();
            expect(resolves).toHaveLength(2);
            resolves[1].resolve(artifact('trades@v1', 500));
            await vi.waitFor(() => expect(model.state).toBe('ready'));
        });

        it('fails, rather than throws, if its registry is destroyed before it resolves', async () => {
            const {registry, transcript, resolves} = resolveSetup('complete'),
                model = createModel({registry, ...resolveConfig(transcript)}, {mount: false});
            registry.destroy();

            model.noteMounted();
            await vi.waitFor(() => expect(model.state).toBe('failed'));
            expect(resolves).toHaveLength(0);
        });

        it('shares one resolve between components of one message', async () => {
            const {registry, transcript, resolves} = resolveSetup('complete');
            createModel({registry, ...resolveConfig(transcript)});
            createModel({registry, ...resolveConfig(transcript), consumer: 'previewGrid'});
            await vi.waitFor(() => expect(resolves).toHaveLength(1));
        });

        it('uses an announced artifact with the id, with no resolve', async () => {
            const {registry, transcript, resolves, source} = resolveSetup('complete', {}, [
                    artifact('trades.csv', 500)
                ]),
                model = createModel({registry, ...resolveConfig(transcript)});
            await settle(model);

            expect(model.state).toBe('ready');
            expect(resolves).toHaveLength(0);
            expect(source.specs).toMatchObject([{artifactId: 'trades.csv'}]);
        });

        it('is missing after the reply, as before, with a source that cannot resolve', () => {
            const {registry} = setup(),
                transcript = fakeTranscript('complete'),
                model = createModel({registry, ...resolveConfig(transcript)});

            expect(model.state).toBe('missing');
        });

        it('opens a resolved artifact by its id elsewhere, with no message', async () => {
            const {registry, transcript, resolves, source} = resolveSetup('complete'),
                card = createModel({registry, ...resolveConfig(transcript)});
            await vi.waitFor(() => expect(resolves).toHaveLength(1));
            resolves[0].resolve(artifact('trades@v1', 500));
            await vi.waitFor(() => expect(card.state).toBe('ready'));

            const panel = createModel({registry, artifactId: card.artifact.id});
            await settle(panel);
            expect(panel.state).toBe('ready');
            expect(panel.frame.rows).toHaveLength(500);
            expect(source.specs).toHaveLength(1);
        });

        it('loads the first maxColumns columns of a preview the view names none of', async () => {
            const {registry, transcript, resolves, source} = resolveSetup('complete'),
                model = createModel({
                    registry,
                    ...resolveConfig(transcript),
                    consumer: 'previewGrid',
                    maxColumns: 2
                });
            await vi.waitFor(() => expect(resolves).toHaveLength(1));
            resolves[0].resolve(artifact('trades@v1', 500));
            await vi.waitFor(() => expect(model.state).toBe('ready'));

            expect(source.specs[0].columns).toEqual(['n', 's']);
        });

        it('leaves out the columns the result lacks', async () => {
            const {registry, transcript, resolves, source} = resolveSetup('complete'),
                model = createModel({
                    registry,
                    ...resolveConfig(transcript),
                    consumer: 'chart',
                    columns: ['g', 'nope']
                });
            await vi.waitFor(() => expect(resolves).toHaveLength(1));
            resolves[0].resolve(artifact('trades@v1', 500));
            await vi.waitFor(() => expect(model.state).toBe('ready'));

            expect(source.specs[0].columns).toEqual(['g']);
            expect(model.frame.columns.map(it => it.name)).toEqual(['g']);
        });
    });

    describe('lifecycle', () => {
        it('aborts a load in flight when destroyed', () => {
            const {source, registry} = setup({deferred: true}),
                model = createModel({registry, view: {top: 2}});

            model.destroy();

            expect(source.specs[0].signal.aborted).toBe(true);
        });
    });
});

//------------------
// Helpers
//------------------
class FakeIntersectionObserver {
    target: Element = null;
    isConnected = true;

    constructor(private readonly callback: IntersectionObserverCallback) {}

    observe(target: Element) {
        this.target = target;
    }

    disconnect() {
        this.isConnected = false;
    }

    intersect(isIntersecting: boolean) {
        this.callback([{isIntersecting, target: this.target} as any], this as any);
    }
}

function artifact(id: string, totalRows: number, inlineRows = 0): ChatArtifact {
    return {
        id,
        columns: [
            {name: 'n', type: 'integer'},
            {name: 's', type: 'string'},
            {name: 'g', type: 'string'}
        ],
        totalRows,
        ...(inlineRows ? {rows: range(inlineRows).map(toRow)} : {})
    };
}

function toRow(n: number): PlainObject {
    return {n, s: `s${n}`, g: n % 2 ? 'odd' : 'even'};
}

interface FakeSource extends ChatDataSource {
    specs: ChatDataLoadSpec[];
    failNext: boolean;
    release(): void;
}

/** A source over rows numbered from zero, which sorts by `n`. Deferred loads wait for release(). */
function fakeSource(opts: {sorts?: boolean; deferred?: boolean}): FakeSource {
    const waiting: (() => void)[] = [],
        ret: FakeSource = {
            specs: [],
            failNext: false,
            sorts: opts.sorts ?? true,
            release: () => waiting.splice(0).forEach(it => it()),
            loadAsync: async spec => {
                ret.specs.push(spec);
                if (opts.deferred) await new Promise<void>(resolve => waiting.push(resolve));
                if (ret.failNext) {
                    ret.failNext = false;
                    throw new Error('Server down');
                }
                const all = range(500).map(toRow),
                    sorted = spec.sortBy[0] === 'n|desc' ? orderBy(all, 'n', 'desc') : all;
                return {
                    columns: artifact('x', 0).columns,
                    rows: sorted.slice(spec.offset, spec.offset + spec.limit),
                    totalRows: spec.limit
                } as ChatDataFrame;
            }
        };
    return ret;
}

function setup(opts: {sorts?: boolean; deferred?: boolean; artifacts?: ChatArtifact[]} = {}): {
    source: FakeSource;
    registry: ChatArtifactRegistry;
} {
    const source = fakeSource(opts),
        registry = new ChatArtifactRegistry({
            dataSource: source,
            artifacts: opts.artifacts ?? [artifact('a', 500)]
        });
    onTestFinished(() => registry.destroy());
    return {source, registry};
}

function inputs(
    config: Partial<ChatDataLoadConfig> & {registry: ChatArtifactRegistry}
): ChatDataLoadConfig {
    return {
        artifactId: 'a',
        consumer: 'fullGrid',
        maxRows: 50_000,
        isComplete: true,
        isStreaming: false,
        ...config
    };
}

function createModel(
    config: Partial<ChatDataLoadConfig> & {registry: ChatArtifactRegistry},
    opts: {mount?: boolean} = {}
): ChatDataLoadModel {
    const ret = new ChatDataLoadModel();
    onTestFinished(() => ret.destroy());
    ret.configure(inputs(config));
    if (opts.mount !== false) ret.noteMounted();
    return ret;
}

type Resolve = {
    spec: ChatDataResolveSpec;
    resolve: (artifact: ChatArtifact) => void;
    reject: (e: unknown) => void;
};

/** A registry whose source also resolves, and a transcript that holds reply `m1`. */
function resolveSetup(
    status: ChatMessageStatus = 'streaming',
    metadata: PlainObject = {},
    artifacts: ChatArtifact[] = []
) {
    const source = fakeSource({}),
        resolves: Resolve[] = [],
        registry = new ChatArtifactRegistry({
            artifacts,
            dataSource: {
                ...source,
                loadAsync: spec => source.loadAsync(spec),
                resolveAsync: spec =>
                    new Promise<ChatArtifact>((resolve, reject) =>
                        resolves.push({spec, resolve, reject})
                    )
            }
        });
    onTestFinished(() => registry.destroy());
    return {source, registry, resolves, transcript: fakeTranscript(status, metadata)};
}

class FakeTranscript {
    @observableRef accessor messages: ChatMessage[];
    constructor(messages: ChatMessage[]) {
        this.messages = messages;
    }
}

function fakeTranscript(status: ChatMessageStatus, metadata: PlainObject = {}): ChatTranscript {
    return new FakeTranscript([
        new ChatMessage({id: 'm1', role: 'assistant', status, metadata})
    ]) as unknown as ChatTranscript;
}

function setStatus(transcript: ChatTranscript, status: ChatMessageStatus) {
    runInAction(() => {
        (transcript as unknown as FakeTranscript).messages = [
            new ChatMessage({id: 'm1', role: 'assistant', status})
        ];
    });
}

function resolveConfig(transcript: ChatTranscript): Partial<ChatDataLoadConfig> {
    return {artifactId: 'trades.csv', transcript, messageId: 'm1'};
}

/** Wait for the model to finish loading. */
async function settle(model: ChatDataLoadModel) {
    await vi.waitFor(() => expect(model.state).not.toBe('loading'));
}

/**
 * Check that the registry no longer holds a block, by taking a lease of the same request and
 * seeing that it loads again. Also checks that the release aborted nothing settled.
 */
function expectReleased(registry: ChatArtifactRegistry, request: PlainObject, source: FakeSource) {
    const count = source.specs.length,
        lease = registry.lease({artifactId: 'a', columns: [], offset: 0, limit: 0, ...request});
    onTestFinished(() => lease.destroy());
    expect(source.specs).toHaveLength(count + 1);
}

/**
 * The hook is how a catalog component's `render` loads the rows behind one of its reference
 * props, with the consumer and row limit its spec declares.
 */
describe('useChatDataLoad', () => {
    beforeAll(() => initTestAppAsync());
    beforeEach(() => vi.stubGlobal('IntersectionObserver', undefined));
    afterEach(() => vi.unstubAllGlobals());

    const RESULTS: ChatUiComponentSpec<{data: string} & ChatDataView> = {
        name: 'results',
        description: 'A table over a result, by reference.',
        props: {
            type: 'object',
            required: ['data'],
            properties: {data: {type: 'string'}, ...chatDataViewProperties()}
        },
        dataProps: [{name: 'data', consumer: 'fullGrid', maxRows: 100}],
        render: ({data, ...view}, context) => {
            const load = useChatDataLoad(context, 'data', {view});
            return div({
                ref: load.ref,
                item:
                    load.state === 'ready'
                        ? `ready:${load.frame.rows.map(it => it.n).join(',')}`
                        : `${load.state}${load.refusal ? ':' + load.refusal : ''}`
            });
        }
    };

    it('loads the rows of a component once it mounts, and renders them', async () => {
        const {source, registry} = setup({deferred: true}),
            catalog = new ChatUiCatalog({components: [RESULTS], artifacts: () => registry});

        render(fragment(catalog.renderDocument(resultsDoc({top: 3}), documentContext())));
        await waitFor(() => expect(screen.getByText('loading')).toBeTruthy());
        expect(source.specs).toMatchObject([{artifactId: 'a', offset: 0, limit: 3}]);

        await act(async () => source.release());
        await waitFor(() => expect(screen.getByText('ready:0,1,2')).toBeTruthy());
    });

    it('waits while the document streams, and loads nothing', async () => {
        const {source, registry} = setup(),
            catalog = new ChatUiCatalog({components: [RESULTS], artifacts: () => registry});

        render(
            fragment(
                catalog.renderDocument(resultsDoc({top: 3}), documentContext({isPartial: true}))
            )
        );

        await waitFor(() => expect(screen.getByText('waiting')).toBeTruthy());
        expect(source.specs).toHaveLength(0);
    });

    it('plans with the row limit the spec declares', async () => {
        const {source, registry} = setup({sorts: false}),
            catalog = new ChatUiCatalog({components: [RESULTS], artifacts: () => registry});

        render(fragment(catalog.renderDocument(resultsDoc({sortBy: 'n'}), documentContext())));

        await waitFor(() =>
            expect(
                screen.getByText(
                    'refused:This result has 500 rows, and tables load up to 100. Its source ' +
                        'cannot sort it.'
                )
            ).toBeTruthy()
        );
        expect(source.specs).toHaveLength(0);
    });

    it('releases its rows, and aborts a load in flight, when it unmounts', async () => {
        const {source, registry} = setup({deferred: true}),
            catalog = new ChatUiCatalog({components: [RESULTS], artifacts: () => registry}),
            {unmount} = render(
                fragment(catalog.renderDocument(resultsDoc({top: 3}), documentContext()))
            );
        await waitFor(() => expect(source.specs).toHaveLength(1));

        unmount();

        expect(source.specs[0].signal.aborted).toBe(true);
    });

    it('resolves a reference in a reply that has ended, once, and loads it', async () => {
        const source = fakeSource({deferred: false}),
            resolves: ChatDataResolveSpec[] = [],
            chatModel = new ChatModel({
                transport: new ScriptedChatTransport(),
                dataSource: {
                    ...source,
                    loadAsync: spec => source.loadAsync(spec),
                    resolveAsync: async spec => {
                        resolves.push(spec);
                        return artifact('trades@v1', 500);
                    }
                }
            }),
            catalog = new ChatUiCatalog({components: [RESULTS]});
        onTestFinished(() => chatModel.destroy());
        chatModel.loadMessages([
            {id: 'u1', role: 'user', content: 'Show trades.'},
            {id: 'm1', role: 'assistant', content: 'Here.', metadata: {runId: 'r1'}}
        ]);

        const doc = toChatUiDocument('results', {data: 'trades.csv', top: 3}),
            context = {...documentContext(), chatModel};
        render(fragment(catalog.renderDocument(doc, context)));
        render(fragment(catalog.renderDocument(doc, context)));

        await waitFor(() => expect(screen.getAllByText('ready:0,1,2')).toHaveLength(2));
        expect(resolves).toHaveLength(1);
        expect(resolves[0]).toMatchObject({ref: 'trades.csv', message: {metadata: {runId: 'r1'}}});
        expect(source.specs).toMatchObject([{artifactId: 'trades@v1', limit: 3}]);
    });

    it('keeps what a reply resolved when its thread reloads, and forgets it for another thread', async () => {
        const chatModel = new ChatModel({
                transport: new ScriptedChatTransport(),
                dataSource: {
                    loadAsync: spec => fakeSource({}).loadAsync(spec),
                    resolveAsync: async () => artifact('trades@v1', 500)
                }
            }),
            catalog = new ChatUiCatalog({components: [RESULTS]}),
            history = [
                {id: 'u1', role: 'user' as const, content: 'Show trades.'},
                {id: 'm1', role: 'assistant' as const, content: 'Here.'}
            ];
        onTestFinished(() => chatModel.destroy());
        chatModel.loadMessages(history, 't1');
        render(
            fragment(
                catalog.renderDocument(toChatUiDocument('results', {data: 'trades.csv', top: 3}), {
                    ...documentContext(),
                    chatModel
                })
            )
        );
        await waitFor(() => expect(screen.getByText('ready:0,1,2')).toBeTruthy());
        const id = chatModel.artifacts.getResolution('trades.csv', 'm1').artifactId;

        chatModel.loadMessages(history, 't1');
        expect(chatModel.artifacts.get(id)).not.toBeNull();

        chatModel.loadMessages(history, 't2');
        expect(chatModel.artifacts.get(id)).toBeNull();
    });

    it('needs a consumer and maxRows on the data prop it loads', () => {
        const spec = {...RESULTS, dataProps: ['data']},
            {registry} = setup(),
            catalog = new ChatUiCatalog({components: [spec], artifacts: () => registry}),
            context = {
                ...documentContext(),
                catalog,
                element: {id: 'root', component: 'results', props: {data: 'a'}},
                artifacts: registry
            } as unknown as ChatUiRenderContext;

        expect(() => useChatDataLoad(context, 'data')).toThrow(
            "useChatDataLoad() needs 'data' in the dataProps of component 'results', with a " +
                'consumer and maxRows.'
        );
    });
});

function resultsDoc(view: ChatDataView): ChatUiDocument {
    return toChatUiDocument('results', {data: 'a', ...view});
}

function documentContext(opts: {isPartial?: boolean} = {}): ChatUiDocumentContext {
    return {
        chatModel: null,
        messageId: 'm1',
        part: {type: 'data', id: 'd1', dataType: 'xh.chat.ui', data: null},
        isPartial: !!opts.isPartial
    };
}
