import type {PlainObject} from '@xh/hoist/core';
import {reaction} from '@xh/hoist/mobx';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {range} from 'lodash';
import {beforeAll, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
    type ChatArtifact,
    ChatArtifactRegistry,
    type ChatArtifactRegistryConfig,
    type ChatDataLoadSpec
} from './ChatArtifactRegistry';
import {CHAT_DATA_ROW_ID, type ChatDataFrame} from './ChatData';
import type {ChatDataLease, ChatDataRequest} from './ChatDataLease';

/**
 * The artifact registry holds the result sets a chat's components show by reference. Apps rely on
 * it to load each range of rows once, however many components ask, to give every row an id that
 * a Hoist store can trust, and to report each artifact's state so a component can render it.
 */
describe('ChatArtifactRegistry', () => {
    beforeAll(() => initTestAppAsync());

    describe('add and get', () => {
        it('holds artifacts by id, and replaces one added again', () => {
            const registry = createRegistry({artifacts: [artifact('a', 3)]});
            registry.add([artifact('b', 1), {...artifact('a', 5), metadata: {v: 2}}]);

            expect(registry.get('a')).toMatchObject({totalRows: 5, metadata: {v: 2}});
            expect(registry.get('b').totalRows).toBe(1);
            expect(registry.get('c')).toBeNull();
        });

        it('refuses an artifact with no id, columns or row count', () => {
            const registry = createRegistry();
            expect(() => registry.add({id: 'x', columns: []} as any)).toThrow('totalRows');
            expect(() => registry.add({columns: [], totalRows: 1} as any)).toThrow('an id');
        });
    });

    describe('add again', () => {
        it("reads a replaced artifact's inline rows afresh", () => {
            const registry = createRegistry({artifacts: [{...artifact('a', 1), rows: rows(1)}]});
            expect(registry.getHandle('a').frame.rows).toHaveLength(1);

            registry.add({...artifact('a', 3), rows: rows(3)});

            expect(registry.getHandle('a').frame.rows).toHaveLength(3);
        });

        it("never takes a name inherited by every object as an artifact's id", () => {
            expect(createRegistry().get('constructor')).toBeNull();
            expect(createRegistry().getHandle('toString').state).toBe('missing');
        });
    });

    describe('isComplete', () => {
        it('is true only when the first page holds every row, for views over the whole result', () => {
            const registry = createRegistry({
                artifacts: [
                    {...artifact('small', 3), rows: rows(3)},
                    {...artifact('big', 300), rows: rows(300)}
                ]
            });
            expect(registry.getHandle('small').isComplete).toBe(true);
            expect(registry.getHandle('big').isComplete).toBe(false);
            expect(registry.getHandle('big', {pageSize: 300}).isComplete).toBe(true);
        });
    });

    describe('loadRangeAsync', () => {
        it('serves inline rows with no load, with a synthetic id per row', async () => {
            const loadAsync = vi.fn(),
                registry = createRegistry({
                    dataSource: {loadAsync},
                    artifacts: [{...artifact('a', 3), rows: rows(3)}]
                });

            const frame = await registry.loadRangeAsync('a', 1, 5);

            expect(frame.rows).toEqual([
                {n: 1, [CHAT_DATA_ROW_ID]: 1},
                {n: 2, [CHAT_DATA_ROW_ID]: 2}
            ]);
            expect(frame.totalRows).toBe(3);
            expect(loadAsync).not.toHaveBeenCalled();
        });

        it('loads rows past the inline ones from the data source, ending at the last row', async () => {
            const {dataSource, specs} = fakeSource(),
                registry = createRegistry({
                    dataSource,
                    artifacts: [{...artifact('a', 10), rows: rows(2)}]
                });

            const frame = await registry.loadRangeAsync('a', 5, 100);

            expect(specs).toMatchObject([
                {artifactId: 'a', columns: ['n'], offset: 5, limit: 5, sortBy: []}
            ]);
            expect(frame.rows.map(it => it[CHAT_DATA_ROW_ID])).toEqual([5, 6, 7, 8, 9]);
        });

        it('shares a load in flight, and caches it once loaded', async () => {
            const {dataSource, specs} = fakeSource(),
                registry = createRegistry({dataSource, artifacts: [artifact('a', 50)]});

            const [first, second] = await Promise.all([
                registry.loadRangeAsync('a', 0, 10),
                registry.loadRangeAsync('a', 0, 10)
            ]);
            const third = await registry.loadRangeAsync('a', 0, 10),
                other = await registry.loadRangeAsync('a', 10, 10);

            expect(specs.map(it => it.offset)).toEqual([0, 10]);
            expect(second).toBe(first);
            expect(third).toBe(first);
            expect(other.rows[0][CHAT_DATA_ROW_ID]).toBe(10);
        });

        it('loads a failed range again on the next request', async () => {
            let fail = true;
            const loadAsync = vi.fn(async (spec: ChatDataLoadSpec): Promise<ChatDataFrame> => {
                    if (fail) throw new Error('Server down');
                    return page(spec);
                }),
                registry = createRegistry({dataSource: {loadAsync}, artifacts: [artifact('a', 5)]});

            await expect(registry.loadRangeAsync('a', 0, 5)).rejects.toThrow('Server down');
            fail = false;
            await expect(registry.loadRangeAsync('a', 0, 5)).resolves.toMatchObject({totalRows: 5});
            expect(loadAsync).toHaveBeenCalledTimes(2);
        });

        it('overwrites a column that uses the reserved row id name', async () => {
            const registry = createRegistry({
                artifacts: [
                    {
                        ...artifact('a', 2),
                        rows: [{[CHAT_DATA_ROW_ID]: 'x'}, {[CHAT_DATA_ROW_ID]: 'x'}]
                    }
                ]
            });
            const {rows: loaded} = await registry.loadRangeAsync('a', 0, 2);
            expect(loaded.map(it => it[CHAT_DATA_ROW_ID])).toEqual([0, 1]);
        });

        it('keeps an id column of the data as it is', async () => {
            const registry = createRegistry({
                artifacts: [{...artifact('a', 2), rows: [{id: 7}, {id: 7}]}]
            });
            const {rows: loaded} = await registry.loadRangeAsync('a', 0, 2);
            expect(loaded).toEqual([
                {id: 7, [CHAT_DATA_ROW_ID]: 0},
                {id: 7, [CHAT_DATA_ROW_ID]: 1}
            ]);
        });

        it('serves only the inline rows when there is no data source', async () => {
            const registry = createRegistry({artifacts: [{...artifact('a', 100), rows: rows(3)}]}),
                frame = await registry.loadRangeAsync('a', 0, 10);
            expect(frame.rows).toHaveLength(3);
            expect(frame.totalRows).toBe(100);
        });

        it('rejects for an unknown artifact', async () => {
            await expect(createRegistry().loadRangeAsync('nope', 0, 1)).rejects.toThrow(
                "Unknown artifact 'nope'."
            );
        });

        it('aborts loads in flight when destroyed', async () => {
            let signal: AbortSignal;
            const registry = new ChatArtifactRegistry({
                dataSource: {
                    loadAsync: spec => {
                        signal = spec.signal;
                        return new Promise(() => {});
                    }
                },
                artifacts: [artifact('a', 5)]
            });

            void registry.loadRangeAsync('a', 0, 5);
            await Promise.resolve();
            registry.destroy();

            expect(signal.aborted).toBe(true);
        });
    });

    describe('getHandle', () => {
        it.each<[string, ChatArtifactRegistryConfig, PlainObject, PlainObject]>([
            ['missing, once the reply is over', {}, {}, {state: 'missing', totalRows: null}],
            ['waiting, while the reply streams', {}, {isStreaming: true}, {state: 'waiting'}],
            [
                'ready, with inline rows',
                {artifacts: [{...artifact('a', 3), rows: rows(3)}]},
                {pageSize: 2},
                {state: 'ready', totalRows: 3}
            ],
            [
                'loading, for rows not yet loaded',
                {dataSource: fakeSource().dataSource, artifacts: [artifact('a', 3)]},
                {},
                {state: 'loading', frame: null}
            ],
            [
                'too large, past the row limit',
                {artifacts: [artifact('a', 3000)]},
                {maxRows: 1000},
                {state: 'tooLarge', totalRows: 3000}
            ]
        ])('reports an artifact %s', (_, config, opts, expected) => {
            expect(createRegistry(config).getHandle('a', opts)).toMatchObject({
                artifactId: 'a',
                ...expected
            });
        });

        it('returns the same frame of inline rows on every call', () => {
            const registry = createRegistry({artifacts: [{...artifact('a', 3), rows: rows(3)}]});
            expect(registry.getHandle('a').frame).toBe(registry.getHandle('a').frame);
        });

        it('turns ready once its first page loads, or failed with the error', async () => {
            let fail = false;
            const registry = createRegistry({
                dataSource: {
                    loadAsync: async spec => {
                        if (fail) throw new Error('No access');
                        return page(spec);
                    }
                },
                artifacts: [artifact('a', 30), artifact('b', 30)]
            });

            await registry.getHandle('a', {pageSize: 10}).loadRangeAsync(0, 10);
            expect(registry.getHandle('a', {pageSize: 10})).toMatchObject({state: 'ready'});
            expect(registry.getHandle('a', {pageSize: 10}).frame.rows).toHaveLength(10);

            fail = true;
            await expect(
                registry.getHandle('b', {pageSize: 10}).loadRangeAsync(0, 10)
            ).rejects.toThrow();
            expect(registry.getHandle('b', {pageSize: 10})).toMatchObject({
                state: 'failed',
                error: expect.objectContaining({message: 'No access'})
            });
        });
    });

    describe('lease', () => {
        describe('blocks and sharing', () => {
            it('loads the requested columns, rows and sort, and stamps the artifact row count', async () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                    lease = take(registry, {
                        columns: ['s'],
                        offset: 10,
                        limit: 2,
                        sortBy: ['n|desc']
                    });

                expect(lease.state).toBe('loading');
                expect(calls.map(it => it.spec)).toMatchObject([
                    {artifactId: 'a', columns: ['s'], offset: 10, limit: 2, sortBy: ['n|desc']}
                ]);

                calls[0].resolve();
                const frame = await lease.whenReadyAsync();

                expect(lease).toMatchObject({state: 'ready', frame, error: null});
                expect(frame.columns).toEqual([{name: 's', type: 'string'}]);
                expect(frame.rows).toEqual([
                    {s: 's11', [CHAT_DATA_ROW_ID]: 10},
                    {s: 's10', [CHAT_DATA_ROW_ID]: 11}
                ]);
                expect(frame.totalRows).toBe(50);
            });

            it('shares a block in flight with a second lease of the same request', async () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                    first = take(registry, {columns: ['n', 's']}),
                    second = take(registry, {columns: ['s', 'n', 's']});

                calls[0].resolve();
                const [one, two] = await Promise.all([
                    first.whenReadyAsync(),
                    second.whenReadyAsync()
                ]);

                expect(calls).toHaveLength(1);
                expect(two).toBe(one);
            });

            it('serves a loaded block to a new lease with no load', async () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                    first = take(registry);
                calls[0].resolve();
                await first.whenReadyAsync();

                const second = take(registry);

                expect(second.state).toBe('ready');
                expect(second.frame).toBe(first.frame);
                expect(calls).toHaveLength(1);
            });

            it.each<[string, Partial<ChatDataRequest>]>([
                ['columns', {columns: ['n']}],
                ['sort', {sortBy: ['n|desc']}],
                ['offset', {offset: 5}],
                ['limit', {limit: 5}]
            ])('loads a request that differs in %s as its own block', (_, change) => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]});

                take(registry);
                take(registry, change);

                expect(calls).toHaveLength(2);
            });

            it('takes a sort with no direction, and a limit past the end, as their plain forms', () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]});

                take(registry, {sortBy: ['n'], offset: 40, limit: 100});
                const lease = take(registry, {sortBy: ['n|asc'], offset: 40, limit: 10});

                expect(calls.map(it => it.spec)).toMatchObject([
                    {offset: 40, limit: 10, sortBy: ['n|asc']}
                ]);
                expect(lease.request).toMatchObject({offset: 40, limit: 10, sortBy: ['n|asc']});
            });
        });

        describe('release and abort', () => {
            it('aborts the load once the last lease on a block in flight goes', () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                    first = take(registry),
                    second = take(registry);

                first.destroy();
                expect(calls[0].spec.signal.aborted).toBe(false);

                second.destroy();
                expect(calls[0].spec.signal.aborted).toBe(true);
            });

            it('serves a lease that stays when another leaves', async () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                    leaving = take(registry),
                    staying = take(registry);

                leaving.destroy();
                calls[0].resolve();

                await expect(staying.whenReadyAsync()).resolves.toMatchObject({totalRows: 50});
                expect(staying.state).toBe('ready');
            });

            it('gives each lease its own signal, which aborts as the lease goes', async () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                    first = take(registry),
                    second = take(registry);
                expect(first.signal).not.toBe(second.signal);

                first.destroy();

                expect(first.signal.aborted).toBe(true);
                expect(second.signal.aborted).toBe(false);
                await expect(first.whenReadyAsync()).rejects.toMatchObject({name: 'AbortError'});
                calls[0].resolve();
                await second.whenReadyAsync();
            });

            it('drops a block once its last lease goes, so the next lease loads again', async () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                    first = take(registry);
                calls[0].resolve();
                await first.whenReadyAsync();

                first.destroy();
                take(registry);

                expect(calls).toHaveLength(2);
            });

            it('ignores a load that settles after its block was released', async () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                    first = take(registry);

                first.destroy();
                calls[0].resolve();
                await flush();
                const second = take(registry);

                expect(first.state).toBe('loading');
                expect(second.state).toBe('loading');
                expect(calls).toHaveLength(2);
            });

            it('fails every lease of a failed load, and loads again on the next lease', async () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                    first = take(registry),
                    second = take(registry);

                calls[0].reject(new Error('Server down'));
                await expect(first.whenReadyAsync()).rejects.toThrow('Server down');

                expect(second).toMatchObject({state: 'failed', error: {message: 'Server down'}});
                take(registry);
                expect(calls).toHaveLength(2);
            });

            it('marks leases stale once when destroyed, and refuses new leases', () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                    lease = take(registry),
                    errors: unknown[] = [];
                // A consumer that leases again as soon as its lease turns stale.
                const dispose = reaction(
                    () => lease.isStale,
                    () => {
                        try {
                            take(registry);
                        } catch (e) {
                            errors.push(e);
                        }
                    }
                );
                onTestFinished(dispose);

                registry.destroy();

                expect(calls[0].spec.signal.aborted).toBe(true);
                expect(calls).toHaveLength(1);
                expect(errors).toMatchObject([{message: expect.stringContaining('destroyed')}]);
            });

            it('aborts loads in flight, and marks leases stale, when cleared', () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                    lease = take(registry);

                registry.clear();

                expect(calls[0].spec.signal.aborted).toBe(true);
                expect(lease.isStale).toBe(true);
            });
        });

        describe('response checks', () => {
            it.each<[string, (spec: ChatDataLoadSpec) => ChatDataFrame, string]>([
                [
                    'fewer rows than requested',
                    spec => ({...widePage(spec), rows: widePage(spec).rows.slice(1)}),
                    'returned 9 rows'
                ],
                [
                    'more rows than requested',
                    spec => widePage({...spec, limit: spec.limit + 1}),
                    'returned 11 rows'
                ],
                [
                    'rows and no columns',
                    spec => ({...widePage(spec), columns: []}),
                    "no column 'n'"
                ],
                [
                    'a requested column missing',
                    spec => ({...widePage(spec), columns: [{name: 'n', type: 'integer'}]}),
                    "no column 's'"
                ]
            ])('fails a response with %s', async (_, respond, message) => {
                const registry = createRegistry({
                        dataSource: {loadAsync: async spec => respond(spec)},
                        artifacts: [wide('a', 50)]
                    }),
                    lease = take(registry, {limit: 10});

                await expect(lease.whenReadyAsync()).rejects.toThrow(message);
                expect(lease.state).toBe('failed');
            });

            it('takes fewer rows than the limit at the end of the result', async () => {
                const registry = createRegistry({
                    dataSource: {loadAsync: async spec => widePage(spec)},
                    artifacts: [wide('a', 12)]
                });
                const frame = await take(registry, {offset: 10, limit: 10}).whenReadyAsync();
                expect(frame.rows).toHaveLength(2);
            });

            it('drops columns not requested, and the source frame row count', async () => {
                const registry = createRegistry({
                    dataSource: {
                        loadAsync: async spec => ({
                            ...widePage({...spec, columns: ['n', 's']}),
                            totalRows: 3
                        })
                    },
                    artifacts: [wide('a', 50)]
                });

                const frame = await take(registry, {columns: ['n'], limit: 2}).whenReadyAsync();

                expect(frame).toEqual({
                    columns: [{name: 'n', type: 'integer'}],
                    rows: [
                        {n: 0, [CHAT_DATA_ROW_ID]: 0},
                        {n: 1, [CHAT_DATA_ROW_ID]: 1}
                    ],
                    totalRows: 50
                });
            });
        });

        describe('requests', () => {
            it.each<[string, ChatArtifactRegistryConfig, Partial<ChatDataRequest>, string]>([
                ['an unknown artifact', {}, {artifactId: 'nope'}, "Unknown artifact 'nope'"],
                ['no columns', {}, {columns: []}, 'at least one column'],
                ['an unknown column', {}, {columns: ['x']}, "no column 'x'"],
                ['a sort by an unknown column', {}, {sortBy: ['x|asc']}, "no column 'x'"],
                ['a sort by absolute value', {}, {sortBy: ['n|desc|abs']}, "'n|desc|abs'"],
                [
                    'a sort from a source that cannot sort',
                    {dataSource: {loadAsync: async spec => widePage(spec)}},
                    {sortBy: ['n|desc']},
                    'cannot sort'
                ],
                [
                    'rows past the inline ones, with no source',
                    {dataSource: null},
                    {},
                    'no data source'
                ]
            ])('refuses %s', (_, config, request, message) => {
                const registry = createRegistry({
                    dataSource: deferredSource().dataSource,
                    artifacts: [wide('a', 50)],
                    ...config
                });
                expect(() => take(registry, request)).toThrow(message);
            });
        });

        describe('rows served in the browser', () => {
            it('numbers rows by their position in the requested sort, wherever they come from', async () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({
                        dataSource,
                        artifacts: [wide('a', 5, 5), wide('b', 5)]
                    }),
                    request = {columns: ['n'], sortBy: ['n|desc'], offset: 1, limit: 2},
                    inline = take(registry, request),
                    loaded = take(registry, {...request, artifactId: 'b'});
                calls[0].resolve({
                    columns: wide('b', 5).columns,
                    rows: [{n: 3}, {n: 2}],
                    totalRows: 2
                });
                await loaded.whenReadyAsync();

                const ids = (lease: ChatDataLease) =>
                    lease.frame.rows.map(it => [it.n, it[CHAT_DATA_ROW_ID]]);
                expect(ids(inline)).toEqual([
                    [3, 1],
                    [2, 2]
                ]);
                expect(ids(loaded)).toEqual(ids(inline));
            });

            it('serves any request from inline rows that hold the whole result', () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 5, 5)]}),
                    lease = take(registry, {
                        columns: ['s'],
                        sortBy: ['n|desc'],
                        offset: 1,
                        limit: 2
                    });

                expect(calls).toHaveLength(0);
                expect(lease.state).toBe('ready');
                expect(lease.frame).toEqual({
                    columns: [{name: 's', type: 'string'}],
                    rows: [
                        {s: 's3', [CHAT_DATA_ROW_ID]: 1},
                        {s: 's2', [CHAT_DATA_ROW_ID]: 2}
                    ],
                    totalRows: 5
                });
            });

            it('ignores inline rows past the row count', () => {
                const registry = createRegistry({
                        artifacts: [{...wide('a', 10), rows: range(12).map(n => ({n, s: `s${n}`}))}]
                    }),
                    lease = take(registry, {columns: ['n'], sortBy: ['n|desc'], limit: 2});

                expect(lease.frame.rows.map(it => it.n)).toEqual([9, 8]);
            });

            it('serves a request in the own order within the inline rows', async () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50, 8)]}),
                    lease = take(registry, {limit: 8});

                expect(calls).toHaveLength(0);
                expect(lease.frame.rows.map(it => it.n)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
                await expect(lease.whenReadyAsync()).resolves.toBe(lease.frame);
            });

            it('loads a sorted request within the inline rows of a larger result', () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50, 8)]});

                take(registry, {limit: 8, sortBy: ['n|desc']});

                expect(calls).toHaveLength(1);
            });

            it('serves any columns and sort from a loaded complete block of every column', async () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 5)]}),
                    complete = take(registry, {limit: 5});
                calls[0].resolve();
                await complete.whenReadyAsync();

                const lease = take(registry, {columns: ['s'], sortBy: ['n|desc'], limit: 2});

                expect(calls).toHaveLength(1);
                expect(lease.frame.rows).toEqual([
                    {s: 's4', [CHAT_DATA_ROW_ID]: 0},
                    {s: 's3', [CHAT_DATA_ROW_ID]: 1}
                ]);
            });

            it.each<[string, Partial<ChatDataRequest>, boolean]>([
                ['some columns', {columns: ['n'], limit: 5}, true],
                ['a sort', {sortBy: ['n|desc'], limit: 5}, true],
                ['every row, still in flight', {limit: 5}, false]
            ])('loads from the source past a block of %s', async (_, held, settle) => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 5)]}),
                    block = take(registry, held);
                if (settle) {
                    calls[0].resolve();
                    await block.whenReadyAsync();
                }

                take(registry, {columns: ['n'], sortBy: ['n|asc'], limit: 2});

                expect(calls).toHaveLength(2);
            });
        });

        describe('when an artifact is added again', () => {
            it('keeps the blocks and leases of an equal artifact', async () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                    prior = registry.get('a'),
                    lease = take(registry);
                calls[0].resolve();
                await lease.whenReadyAsync();

                registry.add(structuredClone(wide('a', 50)));
                take(registry);

                expect(registry.get('a')).toBe(prior);
                expect(lease.isStale).toBe(false);
                expect(calls).toHaveLength(1);
            });

            it.each<[string, Partial<ChatArtifact>]>([
                [
                    'columns',
                    {
                        columns: [
                            {name: 'n', type: 'number'},
                            {name: 's', type: 'string'}
                        ]
                    }
                ],
                ['row count', {totalRows: 60}],
                ['inline rows', {rows: [{n: 0, s: 's0'}]}],
                ['metadata', {metadata: {v: 2}}]
            ])('drops every block of an artifact with new %s', async (_, change) => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({
                        dataSource,
                        artifacts: [wide('a', 50), wide('b', 50)]
                    }),
                    loaded = take(registry),
                    inFlight = take(registry, {offset: 10}),
                    other = take(registry, {artifactId: 'b'});
                calls[0].resolve();
                await loaded.whenReadyAsync();

                registry.add({...wide('a', 50), ...change});

                expect(calls[1].spec.signal.aborted).toBe(true);
                expect([loaded.isStale, inFlight.isStale, other.isStale]).toEqual([
                    true,
                    true,
                    false
                ]);
                expect(loaded.signal.aborted).toBe(true);
                await expect(inFlight.whenReadyAsync()).rejects.toMatchObject({
                    name: 'AbortError'
                });

                take(registry);
                expect(calls).toHaveLength(4);
            });

            it('ignores a load of the prior artifact that settles after the change', async () => {
                const {dataSource, calls} = deferredSource(),
                    registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                    stale = take(registry, {limit: 5});

                registry.add({...wide('a', 50), metadata: {v: 2}});
                const fresh = take(registry, {limit: 5});
                calls[0].resolve();
                await flush();

                expect(stale.state).toBe('loading');
                expect(fresh.state).toBe('loading');
                calls[1].resolve();
                await expect(fresh.whenReadyAsync()).resolves.toMatchObject({totalRows: 50});
            });

            it('marks a lease served from inline rows stale', () => {
                const registry = createRegistry({artifacts: [wide('a', 5, 5)]}),
                    lease = take(registry, {limit: 5});

                registry.add(wide('a', 6, 6));

                expect(lease.isStale).toBe(true);
                expect(lease.frame.totalRows).toBe(5);
            });
        });

        it('leaves get() a pure read', () => {
            const {dataSource, calls} = deferredSource(),
                registry = createRegistry({dataSource, artifacts: [wide('a', 50)]});
            registry.get('a');
            expect(calls).toHaveLength(0);
        });
    });

    describe('clear', () => {
        it('removes artifacts and loaded rows', async () => {
            const {dataSource, specs} = fakeSource(),
                registry = createRegistry({dataSource, artifacts: [artifact('a', 5)]});
            await registry.loadRangeAsync('a', 0, 5);

            registry.clear();
            expect(registry.get('a')).toBeNull();

            registry.add(artifact('a', 5));
            await registry.loadRangeAsync('a', 0, 5);
            expect(specs).toHaveLength(2);
        });
    });
});

//------------------
// Helpers
//------------------
function createRegistry(config: ChatArtifactRegistryConfig = {}): ChatArtifactRegistry {
    const ret = new ChatArtifactRegistry(config);
    onTestFinished(() => ret.destroy());
    return ret;
}

function artifact(id: string, totalRows: number): ChatArtifact {
    return {id, columns: [{name: 'n', type: 'integer'}], totalRows};
}

function rows(count: number): PlainObject[] {
    return range(count).map(n => ({n}));
}

function page({offset, limit}: ChatDataLoadSpec): ChatDataFrame {
    return {
        columns: [{name: 'n', type: 'integer'}],
        rows: range(offset, offset + limit).map(n => ({n})),
        totalRows: offset + limit
    };
}

function fakeSource() {
    const specs: ChatDataLoadSpec[] = [];
    return {
        specs,
        dataSource: {
            loadAsync: async (spec: ChatDataLoadSpec) => {
                specs.push(spec);
                return page(spec);
            }
        }
    };
}

function wide(id: string, totalRows: number, inlineRows = 0): ChatArtifact {
    return {
        id,
        columns: [
            {name: 'n', type: 'integer'},
            {name: 's', type: 'string'}
        ],
        totalRows,
        ...(inlineRows ? {rows: range(inlineRows).map(n => ({n, s: `s${n}`}))} : {})
    };
}

/** A page of every column of a wide artifact, whatever the request names. */
function widePage({offset, limit, sortBy}: ChatDataLoadSpec): ChatDataFrame {
    const ns = range(offset, offset + limit);
    if (sortBy[0] === 'n|desc') ns.reverse();
    return {
        columns: wide('x', 0).columns,
        rows: ns.map(n => ({n, s: `s${n}`})),
        totalRows: limit
    };
}

/** A source that sorts, whose loads settle only when a test says so. */
function deferredSource() {
    const calls: {
        spec: ChatDataLoadSpec;
        resolve: (frame?: ChatDataFrame) => void;
        reject: (e: unknown) => void;
    }[] = [];
    return {
        calls,
        dataSource: {
            sorts: true,
            loadAsync: (spec: ChatDataLoadSpec) =>
                new Promise<ChatDataFrame>((resolve, reject) => {
                    calls.push({spec, resolve: frame => resolve(frame ?? widePage(spec)), reject});
                })
        }
    };
}

/** A lease of a wide artifact, by default of every column of its first ten rows. */
function take(
    registry: ChatArtifactRegistry,
    request: Partial<ChatDataRequest> = {}
): ChatDataLease {
    const ret = registry.lease({
        artifactId: 'a',
        columns: ['n', 's'],
        offset: 0,
        limit: 10,
        ...request
    });
    onTestFinished(() => ret.destroy());
    return ret;
}

function flush(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, 0));
}
