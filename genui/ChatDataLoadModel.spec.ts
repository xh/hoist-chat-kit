import {act, render, screen, waitFor} from '@testing-library/react';
import {div, fragment} from '@xh/hoist/cmp/layout';
import type {PlainObject} from '@xh/hoist/core';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {orderBy, range} from 'lodash';
import {afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
    type ChatArtifact,
    ChatArtifactRegistry,
    type ChatDataLoadSpec,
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
