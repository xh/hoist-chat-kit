import {act, fireEvent, render, screen} from '@testing-library/react';
import type {ReactElement} from 'react';
import {GridModel} from '@xh/hoist/cmp/grid';
import {fragment} from '@xh/hoist/cmp/layout';
import {hoistCmp, type HoistProps, uses} from '@xh/hoist/core';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    type Mock,
    onTestFinished,
    vi
} from 'vitest';
import {ChatSidePanelModel, type ChatTableRequest} from '../../../core';
import {
    ChatArtifactRegistry,
    type ChatDataColumn,
    type ChatDataFrame,
    type ChatDataLoadSpec,
    type ChatDataView
} from '../../../genui';
import {ChatUiGrid} from './ChatUiGrid';
import {chatUiTableView} from './ChatUiTableView';

/**
 * The result table's full tier (D69): one Hoist grid over the whole result. Users rely on a result
 * within the limit loading whole, so that sort, Find and export cover every row, and on a larger
 * result paging in a sort the source applies, with a plain note of what it covers.
 */
describe('ChatUiTableView', () => {
    beforeAll(() => initTestAppAsync());

    beforeEach(() => vi.stubGlobal('ResizeObserver', NoopResizeObserver));
    afterEach(() => Object.assign(ChatUiGrid.defaults, DEFAULTS));

    describe('a result within the limit', () => {
        it('loads every row in one request, with no Load Next', async () => {
            const {loadAsync, request} = setup(2500),
                {container} = renderInHost(chatUiTableView({request}));

            await screen.findByText('2,500 rows');
            expect(loadAsync).toHaveBeenCalledOnce();
            expect(loadAsync.mock.calls[0][0]).toMatchObject({
                columns: ['symbol', 'qty', 'desk'],
                offset: 0,
                limit: 2500,
                sortBy: []
            });
            expect(screen.queryByRole('button', {name: /Load Next/})).toBeNull();
            expect(container.querySelector('.xh-grid-find-field')).toBeTruthy();
            expect(exportButton()).toBeTruthy();
        });

        it("keeps the card's columns visible, starts the rest hidden, and sorts as the card did", async () => {
            const {request} = setup(10, {columns: ['qty', 'symbol'], sortBy: 'qty|desc'});
            renderInHost(chatUiTableView({request}));

            await screen.findByText('10 rows');
            expect(screen.getByRole('button', {name: 'Columns 2 of 3'})).toBeTruthy();
            expect(screen.getByText('Sorted by Qty, descending')).toBeTruthy();
        });

        it("shows the model's filter as a chip the user can clear", async () => {
            const loadData = spyOnLoadData(),
                {request} = setup(10, {filter: [{field: 'qty', op: 'lt', value: 4}]});
            renderInHost(chatUiTableView({request}));

            await screen.findByText('4 of 10 rows');
            expect(loadData.mock.calls.at(-1)[0]).toHaveLength(4);

            fireEvent.click(screen.getByRole('button', {name: 'Clear filter: Qty < 4'}));

            await screen.findByText('10 rows');
            expect(loadData.mock.calls.at(-1)[0]).toHaveLength(10);
            expect(screen.queryByRole('button', {name: /Clear filter/})).toBeNull();
        });

        it('says that a top of a larger result applies, whatever the header sort', async () => {
            const loadData = spyOnLoadData(),
                {loadAsync, request} = setup(85_000, {sortBy: 'qty|desc', top: 20}, {sorts: true});
            renderInHost(chatUiTableView({request}));

            await screen.findByText('Top 20 by Qty of 85,000 rows');
            expect(loadAsync.mock.calls[0][0]).toMatchObject({
                offset: 0,
                limit: 20,
                sortBy: ['qty|desc']
            });
            // The rows past the top were never loaded, so there is nothing to clear.
            expect(screen.queryByRole('button', {name: /Clear filter/})).toBeNull();

            act(() => (loadData.mock.contexts.at(-1) as GridModel).setSortBy('col2'));
            await screen.findByText('Sorted by Desk, ascending');
            expect(screen.getByText('Top 20 by Qty of 85,000 rows')).toBeTruthy();
        });

        it('shows a filter and a top of the whole result as one chip, which clears both', async () => {
            const loadData = spyOnLoadData(),
                {request} = setup(100, {
                    filter: [{field: 'qty', op: 'lt', value: 50}],
                    sortBy: 'qty|desc',
                    top: 10
                });
            renderInHost(chatUiTableView({request}));

            await screen.findByText('Top 10 by Qty of 50 matching rows');
            expect(loadData.mock.calls.at(-1)[0]).toHaveLength(10);

            fireEvent.click(screen.getByRole('button', {name: 'Clear filter: Qty < 50 · Top 10'}));

            await screen.findByText('100 rows');
            expect(loadData.mock.calls.at(-1)[0]).toHaveLength(100);
        });

        it('names each sorter of the header sort', async () => {
            const loadData = spyOnLoadData(),
                {request} = setup(10);
            renderInHost(chatUiTableView({request}));
            await screen.findByText('10 rows');

            act(() =>
                (loadData.mock.contexts.at(-1) as GridModel).setSortBy(['col2', 'col1|desc'])
            );

            await screen.findByText('Sorted by Desk, ascending, then Qty, descending');
        });

        it('exports the rows it holds, in the format the app sets', async () => {
            const exportAsync = vi.spyOn(GridModel.prototype, 'exportAsync').mockResolvedValue();
            onTestFinished(() => exportAsync.mockRestore());
            const {loadAsync, request} = setup(2500);
            renderInHost(chatUiTableView({request: {...request, title: 'Positions'}}));
            await screen.findByText('2,500 rows');

            fireEvent.click(exportButton());

            await vi.waitFor(() => expect(exportAsync).toHaveBeenCalledOnce());
            expect((exportAsync.mock.contexts[0] as GridModel).exportOptions).toEqual({
                filename: 'Positions'
            });
            expect(loadAsync).toHaveBeenCalledOnce();
        });

        it('shows a spinner on Export while the export runs', async () => {
            let release: () => void;
            const exportAsync = vi
                .spyOn(GridModel.prototype, 'exportAsync')
                .mockImplementation(() => new Promise<void>(resolve => (release = resolve)));
            onTestFinished(() => exportAsync.mockRestore());
            const {request} = setup(10);
            renderInHost(chatUiTableView({request}));
            await screen.findByText('10 rows');

            fireEvent.click(exportButton());
            await vi.waitFor(() => expect(exportAsync).toHaveBeenCalledOnce());
            expect(exportButton().getAttribute('aria-busy')).toBe('true');

            await act(async () => release());
            await vi.waitFor(() => expect(exportButton().getAttribute('aria-busy')).toBeNull());
        });

        it('sizes its columns from the rows on screen, so that a large result sizes fast', async () => {
            const loadData = spyOnLoadData(),
                {request} = setup(10);
            renderInHost(chatUiTableView({request}));
            await screen.findByText('10 rows');

            expect((loadData.mock.contexts.at(-1) as GridModel).autosizeOptions).toMatchObject({
                mode: 'managed',
                renderedRowsOnly: true
            });
        });

        it('masks the grid while its rows load', async () => {
            const {request, source} = setup(10, {}, {deferred: true}),
                {container} = renderInHost(chatUiTableView({request}));

            await vi.waitFor(() => expect(container.querySelector('.xh-mask')).toBeTruthy());
            await act(async () => source.release());
            await screen.findByText('10 rows');
            expect(container.querySelector('.xh-mask')).toBeNull();
        });
    });

    describe('a result over the limit, from a source that sorts', () => {
        beforeEach(() => Object.assign(ChatUiGrid.defaults, {maxRows: 2000, pageSize: 1000}));

        it('pages in the sort the source applies, and stops at the row limit', async () => {
            const {loadAsync, request} = setup(2500, {}, {sorts: true}),
                {container} = renderInHost(chatUiTableView({request}));

            await screen.findByText('Browsing 2,500 rows · Loaded 1,000');
            expect(loadAsync.mock.calls[0][0]).toMatchObject({offset: 0, limit: 1000});
            expect(container.querySelector('.xh-grid-find-field')).toBeNull();
            expect(screen.queryByRole('button', {name: 'Export'})).toBeNull();

            fireEvent.click(screen.getByRole('button', {name: 'Load Next 1,000'}));

            await screen.findByText(
                'Loaded the first 2,000 of 2,500. Narrow the result to see more.'
            );
            expect(loadAsync.mock.calls[1][0]).toMatchObject({offset: 1000, limit: 1000});
            expect(screen.queryByRole('button', {name: /Load Next/})).toBeNull();
        });

        it('reloads from the first row in a header sort, and clears the selection', async () => {
            const loadData = spyOnLoadData(),
                clearSelection = vi.spyOn(GridModel.prototype, 'clearSelection');
            onTestFinished(() => clearSelection.mockRestore());
            const {loadAsync, request} = setup(2500, {}, {sorts: true});
            renderInHost(chatUiTableView({request}));
            await screen.findByText('Browsing 2,500 rows · Loaded 1,000');

            const gridModel = loadData.mock.contexts[0] as GridModel;
            act(() => gridModel.setSortBy('col1|desc'));

            await screen.findByText('Sorted by Qty, descending');
            expect(loadAsync.mock.calls.at(-1)[0]).toMatchObject({
                offset: 0,
                limit: 1000,
                sortBy: ['qty|desc']
            });
            expect(clearSelection).toHaveBeenCalled();
            expect(loadData.mock.calls.at(-1)[0][0]).toMatchObject({col1: 2499});
        });
    });

    describe('a paged grid that plans again', () => {
        beforeEach(() => Object.assign(ChatUiGrid.defaults, {maxRows: 2000, pageSize: 1000}));

        it('takes the sort of the new plan, not the old header sort', async () => {
            const loadData = spyOnLoadData(),
                {request, registry} = setup(2500, {}, {sorts: true});
            renderInHost(chatUiTableView({request}));
            await screen.findByText('Browsing 2,500 rows · Loaded 1,000');

            act(() => (loadData.mock.contexts.at(-1) as GridModel).setSortBy('col1|desc'));
            await screen.findByText('Sorted by Qty, descending');

            act(() => registry.add({...registry.get('pos'), metadata: {v: 2}}));

            await vi.waitFor(() => expect(screen.queryByText(/Sorted by/)).toBeNull());
            await screen.findByText('Browsing 2,500 rows · Loaded 1,000');
            expect((loadData.mock.contexts.at(-1) as GridModel).sortBy).toEqual([]);
        });
    });

    describe('fullGridConfig', () => {
        it("merges the app's config over the kit's, as a context menu and export options", async () => {
            const loadData = spyOnLoadData(),
                openTrade = {text: 'Open Trade', actionFn: () => {}};
            ChatUiGrid.defaults.fullGridConfig = {
                contextMenu: ['copyCell', openTrade],
                exportOptions: {type: 'csv'},
                emptyText: 'Nothing here.'
            };
            const {request} = setup(10);
            renderInHost(chatUiTableView({request: {...request, title: 'Positions'}}));
            await screen.findByText('10 rows');

            const gridModel = loadData.mock.contexts[0] as GridModel;
            expect(gridModel.contextMenu).toEqual(['copyCell', openTrade]);
            expect(gridModel.exportOptions).toEqual({filename: 'Positions', type: 'csv'});
            expect(gridModel.emptyText).toBe('Nothing here.');
            expect(gridModel.enableExport).toBe(true);
        });

        it('takes a function of the request, the artifact and the plan', async () => {
            const loadData = spyOnLoadData(),
                fullGridConfig = vi.fn(() => ({exportOptions: {filename: 'Book'}}));
            ChatUiGrid.defaults.fullGridConfig = fullGridConfig;
            const {request} = setup(10);
            renderInHost(chatUiTableView({request}));
            await screen.findByText('10 rows');

            expect(fullGridConfig).toHaveBeenCalledWith(
                expect.objectContaining({
                    request,
                    artifact: expect.objectContaining({id: 'pos'}),
                    plan: expect.objectContaining({type: 'complete'})
                })
            );
            expect((loadData.mock.contexts[0] as GridModel).exportOptions).toEqual({
                filename: 'Book'
            });
        });

        it('keeps the keys the load rule owns, so a paged grid sorts by source and never exports', async () => {
            Object.assign(ChatUiGrid.defaults, {maxRows: 2000, pageSize: 1000});
            const loadData = spyOnLoadData();
            ChatUiGrid.defaults.fullGridConfig = {
                externalSort: false,
                enableExport: true,
                sortBy: 'desk',
                contextMenu: ['copyCell', 'export']
            };
            const {request} = setup(2500, {}, {sorts: true});
            renderInHost(chatUiTableView({request}));
            await screen.findByText('Browsing 2,500 rows · Loaded 1,000');

            const gridModel = loadData.mock.contexts[0] as GridModel;
            expect(gridModel.externalSort).toBe(true);
            expect(gridModel.enableExport).toBe(false);
            expect(gridModel.sortBy).toEqual([]);
            expect(screen.queryByRole('button', {name: 'Export'})).toBeNull();
        });

        it('hides Export when the app turns export off', async () => {
            ChatUiGrid.defaults.fullGridConfig = {enableExport: false};
            const {request} = setup(10);
            renderInHost(chatUiTableView({request}));
            await screen.findByText('10 rows');
            expect(screen.queryByRole('button', {name: 'Export'})).toBeNull();
        });
    });

    describe('a result it cannot show', () => {
        it('says why the plan is refused', async () => {
            ChatUiGrid.defaults.maxRows = 2000;
            const {loadAsync, request} = setup(2500);
            renderInHost(chatUiTableView({request}));

            await screen.findByText('This result has 2,500 rows, and tables load up to 2,000.');
            expect(loadAsync).not.toHaveBeenCalled();
            expect(screen.queryByRole('button', {name: 'Retry'})).toBeNull();
        });

        it('offers Retry for rows that failed to load', async () => {
            const {loadAsync, request, source} = setup(10);
            source.failNext = true;
            renderInHost(chatUiTableView({request}));

            fireEvent.click(await screen.findByRole('button', {name: 'Retry'}));

            await screen.findByText('10 rows');
            expect(loadAsync).toHaveBeenCalledTimes(2);
        });

        it('says the table is unavailable when its registry no longer has the artifact', () => {
            const registry = new ChatArtifactRegistry();
            onTestFinished(() => registry.destroy());
            renderInHost(chatUiTableView({request: {type: 'table', artifactId: 'gone', registry}}));
            expect(
                screen.getByText('The data for this table is no longer available.')
            ).toBeTruthy();
        });
    });
});

//------------------
// Helpers
//------------------
const DEFAULTS = {...ChatUiGrid.defaults};

interface FakeSource {
    loadAsync: Mock<(spec: ChatDataLoadSpec) => Promise<ChatDataFrame>>;
    sorts: boolean;
    failNext: boolean;
    release(): void;
}

const COLUMNS: ChatDataColumn[] = [
    {name: 'symbol', type: 'string'},
    {name: 'qty', type: 'integer'},
    {name: 'desk', type: 'string'}
];

function setup(
    totalRows: number,
    view: ChatDataView = {},
    opts: {sorts?: boolean; deferred?: boolean} = {}
) {
    const waiting: (() => void)[] = [],
        source: FakeSource = {
            sorts: opts.sorts ?? false,
            failNext: false,
            release: () => waiting.splice(0).forEach(it => it()),
            loadAsync: vi.fn(async ({offset, limit, sortBy}: ChatDataLoadSpec) => {
                if (opts.deferred) await new Promise<void>(resolve => waiting.push(resolve));
                if (source.failNext) {
                    source.failNext = false;
                    throw new Error('Server down');
                }
                const isDesc = sortBy[0] === 'qty|desc',
                    rows = Array.from({length: limit}, (_, idx) =>
                        makeRow(isDesc ? totalRows - 1 - offset - idx : offset + idx)
                    );
                return {columns: COLUMNS, rows, totalRows};
            })
        },
        registry = new ChatArtifactRegistry({
            dataSource: source,
            artifacts: [{id: 'pos', columns: COLUMNS, totalRows}]
        }),
        request: ChatTableRequest = {type: 'table', artifactId: 'pos', view, registry};
    onTestFinished(() => registry.destroy());
    return {loadAsync: source.loadAsync, registry, request, source};
}

function makeRow(n: number) {
    return {symbol: `S${n}`, qty: n, desk: 'Rates'};
}

function spyOnLoadData() {
    const ret = vi.spyOn(GridModel.prototype, 'loadData');
    onTestFinished(() => ret.mockRestore());
    return ret;
}

function exportButton(): HTMLButtonElement {
    return screen.getByRole('button', {name: 'Export'}) as HTMLButtonElement;
}

class NoopResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
}

// The view renders where a chat does: below a model in context, here the side panel's.
const host = hoistCmp.factory<HoistProps<ChatSidePanelModel>>({
    displayName: 'Host',
    model: uses(ChatSidePanelModel),
    render: ({children}) => fragment({children})
});

function renderInHost(content: ReactElement) {
    const model = new ChatSidePanelModel();
    onTestFinished(() => model.destroy());
    return render(host({model, children: content}));
}
