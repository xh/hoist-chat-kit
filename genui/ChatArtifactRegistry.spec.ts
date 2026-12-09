import {reaction} from '@xh/hoist/mobx';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {range} from 'lodash';
import {beforeAll, describe, expect, it, onTestFinished} from 'vitest';
import {
    type ChatArtifact,
    ChatArtifactRegistry,
    type ChatArtifactRegistryConfig,
    type ChatDataLoadSpec,
    type ChatDataResolveSpec
} from './ChatArtifactRegistry';
import {CHAT_DATA_ROW_ID, type ChatDataFrame} from './ChatData';
import type {ChatDataLease, ChatDataRequest} from './ChatDataLease';
import {ChatMessage} from '../core';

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
            const registry = createRegistry({artifacts: [wide('a', 1, 1)]});
            expect(take(registry).frame.rows).toHaveLength(1);

            registry.add(wide('a', 3, 3));

            expect(take(registry).frame.rows).toHaveLength(3);
        });

        it("never takes a name inherited by every object as an artifact's id", () => {
            expect(createRegistry().get('constructor')).toBeNull();
            expect(() => take(createRegistry(), {artifactId: 'toString'})).toThrow(
                "Unknown artifact 'toString'"
            );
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

            it('overwrites a column that uses the reserved row id name', () => {
                const registry = createRegistry({
                        artifacts: [
                            {
                                id: 'a',
                                columns: [{name: CHAT_DATA_ROW_ID, type: 'string'}],
                                rows: [{[CHAT_DATA_ROW_ID]: 'x'}, {[CHAT_DATA_ROW_ID]: 'x'}],
                                totalRows: 2
                            }
                        ]
                    }),
                    lease = take(registry, {columns: [CHAT_DATA_ROW_ID]});

                expect(lease.frame.rows.map(it => it[CHAT_DATA_ROW_ID])).toEqual([0, 1]);
            });

            it('keeps an id column of the data as it is', () => {
                const registry = createRegistry({
                        artifacts: [
                            {
                                id: 'a',
                                columns: [{name: 'id', type: 'integer'}],
                                rows: [{id: 7}, {id: 7}],
                                totalRows: 2
                            }
                        ]
                    }),
                    lease = take(registry, {columns: ['id']});

                expect(lease.frame.rows).toEqual([
                    {id: 7, [CHAT_DATA_ROW_ID]: 0},
                    {id: 7, [CHAT_DATA_ROW_ID]: 1}
                ]);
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

    describe('resolve', () => {
        it('asks the source once for each reference in each message', async () => {
            const {dataSource, resolves} = resolvingSource(),
                registry = createRegistry({dataSource}),
                m1 = reply('m1'),
                m2 = reply('m2');

            registry.resolve('trades.csv', m1);
            registry.resolve('trades.csv', m1);
            expect(resolves).toHaveLength(1);
            expect(resolves[0].spec).toMatchObject({ref: 'trades.csv', message: m1});
            expect(registry.getResolution('trades.csv', 'm1').state).toBe('resolving');

            resolves[0].resolve(wide('trades@v1', 50));
            await flush();
            registry.resolve('trades.csv', m1);
            expect(resolves).toHaveLength(1);

            registry.resolve('trades.csv', m2);
            expect(resolves).toHaveLength(2);
            expect(registry.getResolution('trades.csv', 'm2').state).toBe('resolving');
        });

        it('holds each resolved version as its own artifact, apart from announced ones', async () => {
            const {dataSource, resolves} = resolvingSource(),
                registry = createRegistry({dataSource, artifacts: [wide('trades.csv', 5)]});
            registry.resolve('trades.csv', reply('m1'));
            registry.resolve('trades.csv', reply('m2'));
            resolves[0].resolve(wide('trades@v1', 50));
            resolves[1].resolve(wide('trades@v2', 70));
            await flush();

            const v1 = registry.getResolution('trades.csv', 'm1').artifactId,
                v2 = registry.getResolution('trades.csv', 'm2').artifactId;
            expect(v1).not.toBe(v2);
            expect(v1).not.toBe('trades@v1');
            expect(registry.get(v1).totalRows).toBe(50);
            expect(registry.get(v2).totalRows).toBe(70);
            expect(registry.get('trades.csv').totalRows).toBe(5);
            expect(registry.get('trades@v1')).toBeNull();
        });

        it('loads a resolved artifact by the id and the artifact the source gave', async () => {
            const {dataSource, resolves, calls} = resolvingSource(),
                registry = createRegistry({dataSource}),
                resolved = {...wide('trades@v1', 50), metadata: {path: '/out/trades.csv'}};
            registry.resolve('trades.csv', reply('m1'));
            resolves[0].resolve(resolved);
            await flush();

            const lease = take(registry, {
                artifactId: registry.getResolution('trades.csv', 'm1').artifactId
            });
            expect(calls).toHaveLength(1);
            expect(calls[0].spec).toMatchObject({artifactId: 'trades@v1', artifact: resolved});
            calls[0].resolve();
            expect((await lease.whenReadyAsync()).rows).toHaveLength(10);
        });

        it('keeps each reply on its own rows when two replies resolve to one app id', async () => {
            const {dataSource, resolves, calls} = resolvingSource(),
                registry = createRegistry({dataSource});
            registry.resolve('out.parquet', reply('m1'));
            resolves[0].resolve({...wide('out.parquet', 50), metadata: {version: 1}});
            await flush();
            const v1 = registry.getResolution('out.parquet', 'm1').artifactId,
                lease = take(registry, {artifactId: v1});
            calls[0].resolve();
            await lease.whenReadyAsync();

            registry.resolve('out.parquet', reply('m2'));
            resolves[1].resolve({...wide('out.parquet', 60), metadata: {version: 2}});
            await flush();
            const v2 = registry.getResolution('out.parquet', 'm2').artifactId;

            expect(v2).not.toBe(v1);
            expect(lease.isStale).toBe(false);
            expect(registry.get(v1)).toMatchObject({totalRows: 50, metadata: {version: 1}});
            expect(registry.get(v2)).toMatchObject({totalRows: 60, metadata: {version: 2}});

            take(registry, {artifactId: v2});
            expect(calls[1].spec).toMatchObject({
                artifactId: 'out.parquet',
                artifact: {metadata: {version: 2}}
            });
        });

        it('names the app id, not its own, in a lease error', async () => {
            const {dataSource, resolves} = resolvingSource(),
                registry = createRegistry({dataSource});
            registry.resolve('out.parquet', reply('m1'));
            resolves[0].resolve(wide('out.parquet', 50));
            await flush();

            expect(() =>
                take(registry, {
                    artifactId: registry.getResolution('out.parquet', 'm1').artifactId,
                    columns: ['nope']
                })
            ).toThrow("Artifact 'out.parquet' has no column 'nope'.");
        });

        it('notes a reference that names nothing as missing', async () => {
            const {dataSource, resolves} = resolvingSource(),
                registry = createRegistry({dataSource});
            registry.resolve('gone.csv', reply('m1'));
            resolves[0].resolve(null);
            await flush();

            expect(registry.getResolution('gone.csv', 'm1')).toEqual({
                state: 'missing',
                messageId: 'm1',
                messageStatus: 'complete',
                artifactId: null,
                error: null
            });
        });

        it('notes a failed resolve, and runs it again when asked', async () => {
            const {dataSource, resolves} = resolvingSource(),
                registry = createRegistry({dataSource});
            registry.resolve('trades.csv', reply('m1'));
            resolves[0].reject(new Error('Server down'));
            await flush();

            const failed = registry.getResolution('trades.csv', 'm1');
            expect(failed.state).toBe('failed');
            expect((failed.error as Error).message).toBe('Server down');

            registry.resolve('trades.csv', reply('m1'));
            expect(resolves).toHaveLength(2);
            expect(registry.getResolution('trades.csv', 'm1').state).toBe('resolving');
        });

        it('fails a resolve that returns something other than an artifact', async () => {
            const {dataSource, resolves} = resolvingSource(),
                registry = createRegistry({dataSource});
            registry.resolve('trades.csv', reply('m1'));
            resolves[0].resolve({id: 'x'} as ChatArtifact);
            await flush();

            expect(registry.getResolution('trades.csv', 'm1').state).toBe('failed');
        });

        it('needs a source that resolves', () => {
            const registry = createRegistry({dataSource: deferredSource().dataSource});
            expect(() => registry.resolve('trades.csv', reply('m1'))).toThrow(
                'The data source cannot resolve references.'
            );
        });

        it('aborts resolves in flight, and forgets them, on clear', async () => {
            const {dataSource, resolves} = resolvingSource(),
                registry = createRegistry({dataSource});
            registry.resolve('trades.csv', reply('m1'));
            registry.resolve('other.csv', reply('m1'));
            resolves[1].resolve(wide('other@v1', 5));
            await flush();
            const otherId = registry.getResolution('other.csv', 'm1').artifactId;

            registry.clear();
            expect(resolves[0].spec.signal.aborted).toBe(true);
            expect(registry.getResolution('trades.csv', 'm1')).toBeNull();
            expect(registry.get(otherId)).toBeNull();

            resolves[0].resolve(wide('trades@v1', 50));
            await flush();
            expect(registry.getResolution('trades.csv', 'm1')).toBeNull();
        });

        it('keeps what the kept messages resolved, with their rows, on a clear', async () => {
            const {dataSource, resolves, calls} = resolvingSource(),
                registry = createRegistry({dataSource, artifacts: [wide('a', 5)]});
            registry.resolve('trades.csv', reply('m1'));
            registry.resolve('trades.csv', reply('m2'));
            registry.resolve('gone.csv', reply('m1'));
            registry.resolve('late.csv', reply('m1'));
            resolves[0].resolve(wide('trades@v1', 50));
            resolves[1].resolve(wide('trades@v2', 50));
            resolves[2].resolve(null);
            await flush();
            const kept = registry.getResolution('trades.csv', 'm1').artifactId,
                dropped = registry.getResolution('trades.csv', 'm2').artifactId,
                lease = take(registry, {artifactId: kept});
            calls[0].resolve();
            await lease.whenReadyAsync();

            registry.clear({keepResolvedIn: [reply('m1')]});

            expect(registry.get(kept).totalRows).toBe(50);
            expect(lease.isStale).toBe(false);
            expect(registry.getResolution('gone.csv', 'm1').state).toBe('missing');
            expect(registry.get(dropped)).toBeNull();
            expect(registry.getResolution('trades.csv', 'm2')).toBeNull();
            expect(registry.get('a')).toBeNull();
            // A resolve in flight is aborted and forgotten, to run again.
            expect(resolves[3].spec.signal.aborted).toBe(true);
            expect(registry.getResolution('late.csv', 'm1')).toBeNull();
        });

        it('forgets what a message resolved once its status changes', async () => {
            const {dataSource, resolves} = resolvingSource(),
                registry = createRegistry({dataSource}),
                failed = new ChatMessage({id: 'm1', role: 'assistant', status: 'error'});
            registry.resolve('trades.csv', failed);
            registry.resolve('other.csv', failed);
            resolves[0].resolve(null);
            resolves[1].resolve(wide('other@v1', 5));
            await flush();
            const other = registry.getResolution('other.csv', 'm1').artifactId;

            registry.clear({keepResolvedIn: [failed]});
            expect(registry.getResolution('trades.csv', 'm1').state).toBe('missing');

            // The run finished on the server, and the reload brings the reply back complete.
            registry.clear({keepResolvedIn: [reply('m1')]});
            expect(registry.getResolution('trades.csv', 'm1')).toBeNull();
            expect(registry.get(other)).toBeNull();

            registry.resolve('trades.csv', reply('m1'));
            expect(resolves).toHaveLength(3);
        });

        it('aborts resolves in flight when destroyed', () => {
            const {dataSource, resolves} = resolvingSource(),
                registry = createRegistry({dataSource});
            registry.resolve('trades.csv', reply('m1'));
            registry.destroy();
            expect(resolves[0].spec.signal.aborted).toBe(true);
        });
    });

    describe('clear', () => {
        it('removes artifacts and loaded rows', async () => {
            const {dataSource, calls} = deferredSource(),
                registry = createRegistry({dataSource, artifacts: [wide('a', 50)]}),
                lease = take(registry);
            calls[0].resolve();
            await lease.whenReadyAsync();

            registry.clear();
            expect(registry.get('a')).toBeNull();

            registry.add(wide('a', 50));
            take(registry);
            expect(calls).toHaveLength(2);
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

/** A source that sorts and resolves, whose loads and resolves settle when a test says so. */
function resolvingSource() {
    const {dataSource, calls} = deferredSource(),
        resolves: {
            spec: ChatDataResolveSpec;
            resolve: (artifact: ChatArtifact) => void;
            reject: (e: unknown) => void;
        }[] = [];
    return {
        calls,
        resolves,
        dataSource: {
            ...dataSource,
            resolveAsync: (spec: ChatDataResolveSpec) =>
                new Promise<ChatArtifact>((resolve, reject) => {
                    resolves.push({spec, resolve, reject});
                })
        }
    };
}

/** A reply that has ended. */
function reply(id: string): ChatMessage {
    return new ChatMessage({id, role: 'assistant', status: 'complete'});
}

function flush(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, 0));
}
