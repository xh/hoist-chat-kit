import type {PlainObject} from '@xh/hoist/core';
import {range} from 'lodash';
import {describe, expect, it} from 'vitest';
import type {ChatArtifact} from './ChatArtifactRegistry';
import type {ChatDataView} from './ChatDataView';
import {
    type ChatDataConsumer,
    type ChatDataSourceKind,
    type ChatLoadPlan,
    type ChatLoadReasonCode,
    describeArtifact,
    getDataSourceKind,
    planLoad
} from './ChatLoadPlan';

/**
 * The load rule decides, for each component that shows a result by reference, which rows to load
 * and where its view runs. Apps rely on it never to show a silently partial view: a component
 * shows an exact result, or a plan refused with a reason the user can read.
 */
describe('planLoad', () => {
    // A row limit shared by every consumer in the table, so one row reads across.
    const M = 1_000;

    type Expected = Record<ChatDataConsumer, Partial<ChatLoadPlan>>;

    // Each row: the case of the load rule, what it shows, the result's total and inline rows, the
    // view, the source, and the plan for each consumer. The first case that matches wins.
    it.each<[number, string, number, number, ChatDataView, ChatDataSourceKind, Expected]>([
        [
            1,
            'every row inline, with any view or source',
            50,
            50,
            {filter: [{field: 'n', op: 'gt', value: 1}], sortBy: 'n|desc', top: 20},
            'none',
            all(inline(50))
        ],
        [
            1,
            'every row inline, over the limit with no top',
            2_000,
            2_000,
            {},
            'sorts',
            {
                previewGrid: inline(2_000),
                fullGrid: inline(2_000),
                chart: refused('This result has 2,000 rows, and charts plot up to 1,000.')
            }
        ],
        [
            1,
            'every row inline, over the limit with a top',
            2_000,
            2_000,
            {top: 10},
            'none',
            all(inline(2_000))
        ],
        [
            2,
            'a top in a sort the source applies',
            5_000,
            0,
            {sortBy: 'n|desc', top: 20},
            'sorts',
            {
                previewGrid: preview(8, ['n|desc']),
                fullGrid: top(20, ['n|desc']),
                chart: top(20, ['n|desc'])
            }
        ],
        [
            2,
            'a top in own order from a plain source, under the preview rows',
            5_000,
            0,
            {top: 5},
            'plain',
            {previewGrid: preview(5), fullGrid: top(5), chart: top(5)}
        ],
        [
            2,
            'a top within the inline rows, with no source',
            5_000,
            30,
            {top: 20},
            'none',
            {previewGrid: preview(8), fullGrid: top(20), chart: top(20)}
        ],
        [
            2,
            'a top over the whole result, which requests every row',
            12,
            0,
            {top: 500},
            'plain',
            {previewGrid: preview(8), fullGrid: top(12), chart: top(12)}
        ],
        [
            3,
            'some rows inline, no source, and no view',
            500,
            30,
            {columns: ['n']},
            'none',
            {
                previewGrid: preview(8, [], 'Only the first 30 of 500 rows are available.'),
                fullGrid: refused('This result has 500 rows, and only the first 30 are available.'),
                chart: refused('This result has 500 rows, and only the first 30 are available.')
            }
        ],
        [
            4,
            'some rows inline, no source, and a sort',
            500,
            30,
            {sortBy: 'n'},
            'none',
            all(refused('This result has 500 rows, and only the first 30 are available.'))
        ],
        [
            4,
            'some rows inline, no source, and a top past them',
            500,
            30,
            {top: 50},
            'none',
            all(refused('This result has 500 rows, and only the first 30 are available.'))
        ],
        [
            4,
            'no rows inline and no source',
            500,
            0,
            {},
            'none',
            all(refused('This result has 500 rows, and none are available.'))
        ],
        [
            5,
            'within the limit, with no filter or sort',
            500,
            0,
            {columns: ['n']},
            'plain',
            {previewGrid: preview(8), fullGrid: complete(500), chart: complete(500)}
        ],
        [
            5,
            'within the limit, with a top over the limit',
            500,
            0,
            {top: 2_000},
            'plain',
            {previewGrid: preview(8), fullGrid: complete(500), chart: complete(500)}
        ],
        [
            6,
            'within the limit, with a sort the source applies',
            500,
            0,
            {sortBy: 'n'},
            'sorts',
            {previewGrid: preview(8, ['n|asc']), fullGrid: complete(500), chart: complete(500)}
        ],
        [
            7,
            'within the limit, with a sort over a plain source',
            500,
            0,
            {sortBy: 'n'},
            'plain',
            all(complete(500))
        ],
        [
            7,
            'within the limit, with a filter',
            500,
            10,
            {filter: [{field: 'n', op: 'gt', value: 1}], top: 5},
            'sorts',
            all(complete(500))
        ],
        [
            8,
            'over the limit, with a filter',
            5_000,
            0,
            {filter: [{field: 'n', op: 'gt', value: 1}], sortBy: 'n'},
            'sorts',
            {
                previewGrid: refused(
                    'This result has 5,000 rows. A filter needs the whole result, and tables ' +
                        'load up to 1,000.'
                ),
                fullGrid: refused(
                    'This result has 5,000 rows. A filter needs the whole result, and tables ' +
                        'load up to 1,000.'
                ),
                chart: refused(
                    'This result has 5,000 rows. A filter needs the whole result, and charts ' +
                        'plot up to 1,000.'
                )
            }
        ],
        [
            8,
            'over the limit, with a top over the limit',
            5_000,
            0,
            {sortBy: 'n', top: 2_000},
            'sorts',
            {
                previewGrid: refused(
                    'This result has 5,000 rows, and tables load up to 1,000. A top of 2,000 ' +
                        'is over that limit.'
                ),
                fullGrid: refused(
                    'This result has 5,000 rows, and tables load up to 1,000. A top of 2,000 ' +
                        'is over that limit.'
                ),
                chart: refused(
                    'This result has 5,000 rows, and charts plot up to 1,000. A top of 2,000 ' +
                        'is over that limit.'
                )
            }
        ],
        [
            9,
            'over the limit, with a sort over a plain source',
            5_000,
            0,
            {sortBy: 'n|desc'},
            'plain',
            {
                previewGrid: refused(
                    'This result has 5,000 rows, and tables load up to 1,000. Its source cannot ' +
                        'sort it.'
                ),
                fullGrid: refused(
                    'This result has 5,000 rows, and tables load up to 1,000. Its source cannot ' +
                        'sort it.'
                ),
                chart: refused(
                    'This result has 5,000 rows, and charts plot up to 1,000. Its source cannot ' +
                        'sort it.'
                )
            }
        ],
        [
            10,
            'over the limit, with a sort the source applies',
            5_000,
            0,
            {sortBy: 'n|desc'},
            'sorts',
            {
                previewGrid: preview(8, ['n|desc']),
                fullGrid: paged(1_000, ['n|desc']),
                chart: refused('This result has 5,000 rows, and charts plot up to 1,000.')
            }
        ],
        [
            10,
            'over the limit, with no view, from a source that sorts',
            5_000,
            0,
            {},
            'sorts',
            {
                previewGrid: preview(8),
                fullGrid: paged(1_000),
                chart: refused('This result has 5,000 rows, and charts plot up to 1,000.')
            }
        ],
        [
            10,
            'over the limit, with no view, from a plain source',
            5_000,
            20,
            {},
            'plain',
            {
                previewGrid: preview(8),
                fullGrid: refused('This result has 5,000 rows, and tables load up to 1,000.'),
                chart: refused('This result has 5,000 rows, and charts plot up to 1,000.')
            }
        ]
    ])('case %i: %s', (_, __, totalRows, inlineRows, view, source, expected) => {
        const plans = CONSUMERS.map(consumer =>
            planLoad(view, artifact(totalRows, inlineRows), {source, maxRows: M, consumer})
        );
        expect(plans).toEqual(CONSUMERS.map(it => expect.objectContaining(expected[it])));
    });

    it('checks a chart of inline rows against the row count and top, not the filtered rows', () => {
        const fewMatch = {filter: [{field: 'n', op: 'lt' as const, value: 100}]},
            opts = {source: 'none' as const, maxRows: 5_000, consumer: 'chart' as const};

        expect(planLoad(fewMatch, artifact(8_000, 8_000), opts)).toMatchObject({
            type: 'refused',
            reason: 'This result has 8,000 rows, and charts plot up to 5,000.'
        });
        expect(planLoad({...fewMatch, top: 100}, artifact(8_000, 8_000), opts)).toMatchObject({
            type: 'inline'
        });
    });

    it('takes the preview rows and the page size as options', () => {
        const opts = {source: 'sorts' as const, maxRows: M, previewRows: 3, pageSize: 250};
        expect(planLoad({}, artifact(5_000, 0), {...opts, consumer: 'previewGrid'})).toMatchObject(
            preview(3)
        );
        expect(planLoad({}, artifact(5_000, 0), {...opts, consumer: 'fullGrid'})).toMatchObject(
            paged(250)
        );
    });

    it.each<
        [
            string,
            ChatArtifact,
            ChatDataView,
            ChatDataSourceKind,
            ChatDataConsumer,
            ChatLoadReasonCode
        ]
    >([
        [
            '1: a chart of every row inline, over the limit',
            artifact(2_000, 2_000),
            {},
            'sorts',
            'chart',
            'tooLarge'
        ],
        [
            '3: only some rows inline, with no source',
            artifact(5_000, 20),
            {},
            'none',
            'fullGrid',
            'unavailable'
        ],
        [
            '4: no rows inline, with no source',
            artifact(5_000, 0),
            {},
            'none',
            'previewGrid',
            'unavailable'
        ],
        [
            '8: a filter over the limit',
            artifact(5_000, 0),
            {filter: [{field: 'n', op: 'gt', value: 1}]},
            'sorts',
            'fullGrid',
            'filterTooLarge'
        ],
        [
            '8: a top over the limit',
            artifact(5_000, 0),
            {top: 2_000},
            'sorts',
            'fullGrid',
            'topTooLarge'
        ],
        [
            '9: a sort over the limit, from a plain source',
            artifact(5_000, 0),
            {sortBy: 'n|desc'},
            'plain',
            'fullGrid',
            'cannotSort'
        ],
        [
            '10: a full grid over the limit, from a plain source',
            artifact(5_000, 0),
            {},
            'plain',
            'fullGrid',
            'tooLarge'
        ],
        ['10: a chart over the limit', artifact(5_000, 0), {}, 'sorts', 'chart', 'tooLarge']
    ])('codes the refusal of case %s', (_, art, view, source, consumer, code) => {
        expect(planLoad(view, art, {source, maxRows: M, consumer})).toMatchObject({
            type: 'refused',
            reasonCode: code
        });
    });

    it('gives every refusal and every reason a code, and a plan with no reason none', () => {
        const views: ChatDataView[] = [
            {},
            {filter: [{field: 'n', op: 'gt', value: 1}]},
            {sortBy: 'n|desc'},
            {top: 10},
            {top: 2_000},
            {sortBy: 'n|desc', top: 10}
        ];
        for (const [totalRows, inlineRows] of [
            [50, 0],
            [50, 50],
            [5_000, 0],
            [5_000, 20],
            [5_000, 5_000]
        ]) {
            for (const view of views) {
                for (const source of ['none', 'plain', 'sorts'] as ChatDataSourceKind[]) {
                    for (const consumer of CONSUMERS) {
                        const plan = planLoad(view, artifact(totalRows, inlineRows), {
                            source,
                            maxRows: M,
                            consumer
                        });
                        expect(plan.reasonCode == null).toBe(plan.reason == null);
                        if (plan.type === 'refused') expect(plan.reasonCode).toBeTruthy();
                    }
                }
            }
        }
    });

    it('plans no view as the empty view', () => {
        expect(
            planLoad(null, artifact(500, 0), {source: 'plain', maxRows: M, consumer: 'fullGrid'})
        ).toMatchObject(complete(500));
    });
});

describe('describeArtifact', () => {
    const loadAsync = async () => null,
        SORTS = {loadAsync, sorts: true},
        PLAIN = {loadAsync},
        HEAD = "Artifact 'a': 85,000 rows. Columns: n (integer).";

    it.each<[string, ChatArtifact, PlainObject, string]>([
        [
            'any view within the limit',
            artifact(500, 0),
            {dataSource: PLAIN},
            "Artifact 'a': 500 rows. Columns: n (integer). Views: any."
        ],
        ['any view with every row inline', artifact(85_000, 85_000), {}, `${HEAD} Views: any.`],
        [
            'sort and top over the limit, from a source that sorts',
            artifact(85_000, 0),
            {dataSource: SORTS},
            `${HEAD} Views: sort, and top up to 50,000. No filter.`
        ],
        [
            'top only over the limit, from a plain source',
            artifact(85_000, 0),
            {dataSource: PLAIN},
            `${HEAD} Views: top up to 50,000, in the result's own order. No sort or filter.`
        ],
        [
            'no view with some rows inline and no source',
            artifact(85_000, 200),
            {consumer: 'previewGrid'},
            `${HEAD} Views: none. Only the first 200 of 85,000 rows are available.`
        ],
        [
            'no view with no rows and no source',
            artifact(85_000, 0),
            {},
            `${HEAD} Views: none. This result has 85,000 rows, and none are available.`
        ]
    ])('states %s', (_, art, opts, expected) => {
        expect(describeArtifact(art, {maxRows: 50_000, ...opts})).toBe(expected);
    });

    it("plans for a chart's own limit", () => {
        expect(
            describeArtifact(artifact(8000, 0), {
                dataSource: SORTS,
                maxRows: 5000,
                consumer: 'chart'
            })
        ).toBe(
            "Artifact 'a': 8,000 rows. Columns: n (integer). Views: sort, and top up to 5,000. No filter."
        );
    });
});

describe('getDataSourceKind', () => {
    it('reads none with no source, sorts for a source that sorts, and plain for any other', () => {
        const loadAsync = async () => null;
        expect(getDataSourceKind(null)).toBe('none');
        expect(getDataSourceKind({loadAsync, sorts: true})).toBe('sorts');
        expect(getDataSourceKind({loadAsync, sorts: false})).toBe('plain');
        expect(getDataSourceKind({loadAsync})).toBe('plain');
    });
});

//------------------
// Helpers
//------------------
const CONSUMERS: ChatDataConsumer[] = ['previewGrid', 'fullGrid', 'chart'];

function artifact(totalRows: number, inlineRows: number): ChatArtifact {
    return {
        id: 'a',
        columns: [{name: 'n', type: 'integer'}],
        totalRows,
        rows: inlineRows ? range(inlineRows).map(n => ({n})) : undefined
    };
}

function all(plan: Partial<ChatLoadPlan>): Record<ChatDataConsumer, Partial<ChatLoadPlan>> {
    return {previewGrid: plan, fullGrid: plan, chart: plan};
}

function inline(totalRows: number): Partial<ChatLoadPlan> {
    return {
        type: 'inline',
        offset: 0,
        limit: totalRows,
        sortBy: [],
        appliesView: true,
        reason: null
    };
}

function preview(
    limit: number,
    sortBy: string[] = [],
    reason: string = null
): Partial<ChatLoadPlan> {
    return {type: 'preview', offset: 0, limit, sortBy, appliesView: false, reason};
}

function complete(totalRows: number): Partial<ChatLoadPlan> {
    return {
        type: 'complete',
        offset: 0,
        limit: totalRows,
        sortBy: [],
        appliesView: true,
        reason: null
    };
}

function top(limit: number, sortBy: string[] = []): Partial<ChatLoadPlan> {
    return {type: 'top', offset: 0, limit, sortBy, appliesView: false, reason: null};
}

function paged(limit: number, sortBy: string[] = []): Partial<ChatLoadPlan> {
    return {type: 'paged', offset: 0, limit, sortBy, appliesView: false, reason: null};
}

function refused(reason: string): Partial<ChatLoadPlan> {
    return {type: 'refused', offset: 0, limit: 0, sortBy: [], appliesView: false, reason};
}
