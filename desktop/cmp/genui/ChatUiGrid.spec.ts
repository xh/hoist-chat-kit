import {act, fireEvent, render, screen, within} from '@testing-library/react';
import type {ReactElement} from 'react';
import {GridModel} from '@xh/hoist/cmp/grid';
import {div, fragment} from '@xh/hoist/cmp/layout';
import {hoistCmp, type HoistProps, type PlainObject, uses, XH} from '@xh/hoist/core';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {ChatKit, ChatModel, ChatSidePanelModel, type ChatTableRequest} from '../../../core';
import {
    type ChatArtifact,
    ChatArtifactRegistry,
    type ChatDataLoadSpec,
    type ChatDataSource,
    ChatUiCatalog,
    type ChatUiDocumentContext,
    toChatUiDocument
} from '../../../genui';
import {ScriptedChatTransport} from '../../../transport';
import {ChatUiChart, chatUiChartSpec} from './ChatUiChart';
import {ChatUiGrid, chatUiGrid, type ChatUiGridColumn, chatUiGridSpec} from './ChatUiGrid';

/**
 * The result table's inline tier (D69, B1). Users rely on the preview never mounting a grid, on
 * its footer always saying what it leaves out, and on Expand opening the whole result, however
 * small - in the side panel when the chat has one, else in a dialog. Apps rely on the defaults capping the
 * preview, and on failures offering only the actions that can work.
 */
describe('ChatUiGrid', () => {
    beforeAll(() => initTestAppAsync());

    // jsdom has no layout, and so no ResizeObserver.
    beforeEach(() => vi.stubGlobal('ResizeObserver', NoopResizeObserver));
    afterEach(() => Object.assign(ChatUiGrid.defaults, DEFAULTS));

    describe('preview', () => {
        it('shows at most 8 rows and 6 columns, and says what it leaves out', () => {
            const {container} = renderInChat(
                chatUiGrid({title: 'Positions', columns: COLUMNS, rows: rows(30)})
            );

            expect(container.querySelectorAll('tbody tr')).toHaveLength(8);
            expect(container.querySelectorAll('thead th')).toHaveLength(6);
            expect(footerText(container)).toBe('Showing 8 of 30 rows · 6 of 8 columns');
            // Never an ag-Grid inline.
            expect(container.querySelector('.ag-root')).toBeNull();
        });

        it('takes its limits from ChatUiGrid.defaults', () => {
            ChatUiGrid.defaults.previewRows = 3;
            ChatUiGrid.defaults.previewColumns = 2;
            const {container} = renderInChat(chatUiGrid({columns: COLUMNS, rows: rows(5)}));

            expect(container.querySelectorAll('tbody tr')).toHaveLength(3);
            expect(footerText(container)).toBe('Showing 3 of 5 rows · 2 of 8 columns');
        });

        it('offers Expand, but not View Full Table, for a result that fits the preview', () => {
            const {container} = renderInChat(
                chatUiGrid({title: 'Desks', columns: COLUMNS.slice(0, 3), rows: rows(3)})
            );

            expect(footerText(container)).toBe('3 rows');
            expect(screen.getByRole('button', {name: 'Expand Desks'})).toBeTruthy();
            expect(screen.queryByRole('button', {name: 'View Full Table'})).toBeNull();
            expect(screen.getByRole('button', {name: 'Download Desks'})).toBeTruthy();
        });

        it('offers no Expand for a result with no rows, even one with columns left out', () => {
            renderInChat(chatUiGrid({title: 'Positions', columns: COLUMNS, rows: []}));

            expect(screen.getByText('No rows.')).toBeTruthy();
            expect(screen.queryByRole('button', {name: 'Expand Positions'})).toBeNull();
            expect(screen.queryByRole('button', {name: 'View Full Table'})).toBeNull();
        });

        it('offers no Expand until the rows are complete', () => {
            const card = {title: 'Desks', columns: COLUMNS.slice(0, 3), rows: rows(3)},
                {rerender} = renderInChat(chatUiGrid({...card, isPartial: true}));
            expect(screen.queryByRole('button', {name: 'Expand Desks'})).toBeNull();

            rerender(chatUiGrid(card));
            expect(screen.getByRole('button', {name: 'Expand Desks'})).toBeTruthy();
        });

        it('sorts by the sortBy before it takes the first rows', () => {
            const {container} = renderInChat(
                chatUiGrid({columns: COLUMNS, rows: rows(30), sortBy: 'qty|desc'})
            );
            const firstSymbol = container.querySelector('tbody tr td').textContent;
            expect(firstSymbol).toBe('S29');
        });

        it('formats cells as the full grid does: in their format, right-aligned numbers', () => {
            const {container} = renderInChat(
                chatUiGrid({
                    columns: [
                        {field: 'pnl', type: 'number', format: {name: 'number', ledger: true}}
                    ],
                    rows: [{pnl: -1200}]
                })
            );
            const cell = container.querySelector('tbody td');
            expect(cell.textContent).toContain('(1,200)');
            expect(cell.className).toContain('xh-chat-ui-table__cell--right');
        });

        it('is a table whose caption is its counts', () => {
            renderInChat(chatUiGrid({title: 'Positions', columns: COLUMNS, rows: rows(30)}));
            const table = screen.getByRole('table', {
                name: 'Showing 8 of 30 rows · 6 of 8 columns'
            });
            expect(within(table).getAllByRole('columnheader')).toHaveLength(6);
            expect(screen.getByRole('region', {name: 'Positions'})).toBeTruthy();
        });

        it('says it is building until the title arrives, then shows skeleton rows', () => {
            const {container, rerender} = renderInChat(chatUiGrid({isPartial: true}));
            expect(screen.getByRole('status').textContent).toContain('Building table…');

            rerender(chatUiGrid({title: 'Positions', columns: COLUMNS, isPartial: true}));
            expect(container.querySelector('.xh-chat-ui-table-skeleton')).toBeTruthy();
            expect(footerText(container)).toBe('Loading rows…');
        });

        it('shows rows as they stream, holding back the one still being written', () => {
            const {container} = renderInChat(
                chatUiGrid({columns: COLUMNS, rows: rows(3), isPartial: true})
            );
            expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
        });

        it('shows 3 columns and a shorter footer at compact density', () => {
            const {container} = renderInChat(
                div({
                    className: 'xh-chat--compact',
                    children: chatUiGrid({title: 'Positions', columns: COLUMNS, rows: rows(30)})
                })
            );

            expect(container.querySelectorAll('thead th')).toHaveLength(3);
            expect(footerText(container)).toBe('8 of 30 rows · 3 of 8 cols');
            expect(screen.getByRole('button', {name: 'Full Table'})).toBeTruthy();
        });
    });

    describe('full tier', () => {
        it('opens a table request in the side panel, and shows it as open', () => {
            const sidePanel = createSidePanel();
            renderInChat(chatUiGrid({title: 'Positions', columns: COLUMNS, rows: rows(30)}), {
                sidePanel
            });

            const viewFull = screen.getByRole('button', {name: 'View Full Table'});
            fireEvent.click(viewFull);

            const request = sidePanel.request as ChatTableRequest;
            expect(request).toMatchObject({type: 'table', title: 'Positions', view: {}});
            expect(request.registry.get(request.artifactId).totalRows).toBe(30);
            expect(sidePanel.opener).toBe(viewFull);
            expect(screen.getByText('Open in panel')).toBeTruthy();
        });

        it('opens the same request from the Expand button in its header', () => {
            const sidePanel = createSidePanel();
            renderInChat(chatUiGrid({title: 'Positions', columns: COLUMNS, rows: rows(30)}), {
                sidePanel
            });

            fireEvent.click(screen.getByRole('button', {name: 'Expand Positions'}));
            expect(sidePanel.request?.type).toBe('table');
        });

        it('opens a result that fits the preview in the same full grid', () => {
            const card = {title: 'Desks', columns: COLUMNS.slice(0, 3), rows: rows(3)},
                sidePanel = createSidePanel(),
                {unmount} = renderInChat(chatUiGrid(card), {sidePanel}),
                expand = screen.getByRole('button', {name: 'Expand Desks'});
            fireEvent.click(expand);

            const request = sidePanel.request as ChatTableRequest;
            expect(request).toMatchObject({type: 'table', title: 'Desks'});
            expect(request.registry.get(request.artifactId).totalRows).toBe(3);
            expect(sidePanel.opener).toBe(expand);
            unmount();

            renderInChat(chatUiGrid(card));
            fireEvent.click(screen.getByRole('button', {name: 'Expand Desks'}));
            const dialog = document.querySelector('.xh-chat-ui-expand-dialog');
            expect(dialog.querySelector('.xh-chat-ui-table-view')).toBeTruthy();
        });

        it('opens the full grid in a dialog where the chat has no side panel', () => {
            renderInChat(chatUiGrid({title: 'Positions', columns: COLUMNS, rows: rows(30)}));

            fireEvent.click(screen.getByRole('button', {name: 'View Full Table'}));

            const dialog = document.querySelector('.xh-chat-ui-expand-dialog');
            expect(dialog).toBeTruthy();
            expect(dialog.querySelector('.xh-chat-ui-table-view')).toBeTruthy();
        });

        it('opens a dialog where the side panel has no room', () => {
            const sidePanel = createSidePanel(false);
            renderInChat(chatUiGrid({title: 'Positions', columns: COLUMNS, rows: rows(30)}), {
                sidePanel
            });

            fireEvent.click(screen.getByRole('button', {name: 'View Full Table'}));
            expect(sidePanel.request).toBeNull();
            expect(document.querySelector('.xh-chat-ui-expand-dialog')).toBeTruthy();
        });
    });

    describe('by reference', () => {
        beforeEach(() => vi.stubGlobal('IntersectionObserver', undefined));

        it('loads the first preview columns of the view, in its sort, and says so', async () => {
            const {source, container} = renderRef({
                data: 'pos',
                columns: ['qty', 'symbol', 'desk', 'price', 'date', 'open', 'book', 'trader'],
                sortBy: 'qty|desc'
            });

            await vi.waitFor(() =>
                expect(footerText(container)).toBe(
                    'Showing 8 of 1,240 rows · Sorted by Qty · 6 of 8 columns'
                )
            );
            expect(source.specs).toMatchObject([
                {
                    columns: ['symbol', 'desk', 'qty', 'price', 'date', 'open'],
                    offset: 0,
                    limit: 8,
                    sortBy: ['qty|desc']
                }
            ]);
            expect(container.querySelector('thead th').textContent).toBe('Qty');
            expect(container.querySelector('tbody td').textContent).toBe('123,900');
        });

        it('counts the rows a filter keeps', async () => {
            const {container} = renderRef(
                {data: 'pos', filter: [{field: 'qty', op: 'lt', value: 1000}]},
                {totalRows: 30}
            );
            await vi.waitFor(() =>
                expect(footerText(container)).toBe('Showing 8 of 10 matching rows · 6 of 8 columns')
            );
        });

        it('says what a top kept', async () => {
            const {container} = renderRef({data: 'pos', sortBy: 'qty|desc', top: 20});
            await vi.waitFor(() =>
                expect(footerText(container)).toBe(
                    'Showing 8 of 20 rows · Top 20 by Qty · 6 of 8 columns'
                )
            );
        });

        it('opens the full grid with the chat registry and the view', async () => {
            const sidePanel = createSidePanel(),
                view = {sortBy: 'qty|desc', columns: ['symbol', 'qty']},
                {registry} = renderRef({title: 'Positions', data: 'pos', ...view}, {sidePanel});

            fireEvent.click(await screen.findByRole('button', {name: 'View Full Table'}));

            expect(sidePanel.request).toEqual({
                type: 'table',
                artifactId: 'pos',
                view,
                registry,
                title: 'Positions'
            });
        });

        it('offers Expand, but not View Full Table, for a view that fits the preview', async () => {
            ChatUiGrid.defaults.previewColumns = 8;
            const sidePanel = createSidePanel();
            renderRef({title: 'Desks', data: 'pos'}, {totalRows: 3, sidePanel});

            fireEvent.click(await screen.findByRole('button', {name: 'Expand Desks'}));
            expect(sidePanel.request).toMatchObject({type: 'table', artifactId: 'pos'});
            expect(screen.queryByRole('button', {name: 'View Full Table'})).toBeNull();
        });

        it('says why it cannot expand when the full plan is refused, and cannot download', async () => {
            ChatUiGrid.defaults.maxRows = 1000;
            const {container} = renderRef({title: 'Positions', data: 'pos'}, {sorts: false});

            await screen.findByText('This result has 1,240 rows, and tables load up to 1,000.');
            expect(container.querySelectorAll('tbody tr')).toHaveLength(8);
            expect(screen.queryByRole('button', {name: 'View Full Table'})).toBeNull();
            expect(screen.queryByRole('button', {name: 'Expand Positions'})).toBeNull();
            expect(downloadButton('Positions').disabled).toBe(true);
        });

        it('expands to a paged full grid, but cannot download one', async () => {
            ChatUiGrid.defaults.maxRows = 1000;
            renderRef({title: 'Positions', data: 'pos'});

            expect(await screen.findByRole('button', {name: 'View Full Table'})).toBeTruthy();
            expect(downloadButton('Positions').disabled).toBe(true);
        });

        it('plans with the row limit of ChatUiGrid.defaults, read as it renders', async () => {
            const spec = chatUiGridSpec({byReference: true});
            expect(spec.props.required).toEqual(['data']);
            expect(Object.keys(spec.props.properties)).toEqual(
                expect.arrayContaining(['data', 'columns', 'sortBy', 'filter', 'top'])
            );
            expect(spec.dataProps).toEqual([
                {name: 'data', consumer: 'previewGrid', maxRows: 50_000}
            ]);

            // The load reads the default live, even one set after the catalog is built.
            ChatUiGrid.defaults.maxRows = 100;
            expect(spec.dataProps).toEqual([{name: 'data', consumer: 'previewGrid', maxRows: 100}]);
            renderRef({data: 'pos', sortBy: 'qty'}, {sorts: false});
            await screen.findByText(
                'This result has 1,240 rows, and tables load up to 100. Its source cannot sort it.'
            );
        });

        it("lets a top reach the grid's row limit, as set when the spec is built", () => {
            // With the default limits, a top of 20,000 over a large result is valid.
            const catalog = new ChatUiCatalog({components: [chatUiGridSpec({byReference: true})]});
            expect(catalog.validate('grid', {data: 'pos', top: 20_000})).toEqual([]);
            expect(catalog.validate('grid', {data: 'pos', top: 50_001})).toEqual([
                'top: expected at most 50000, got 50001'
            ]);

            ChatUiGrid.defaults.maxRows = 30_000;
            const lower = chatUiGridSpec({byReference: true});
            expect(lower.props.properties.top.maximum).toBe(30_000);

            // Charts keep their own limit.
            const chart = chatUiChartSpec({byReference: true});
            expect(chart.props.properties.top.maximum).toBe(ChatUiChart.defaults.maxRows);
        });

        it('states the view rule in its description, with its row limit, as the catalog reads it', () => {
            const plain = chatUiGridSpec({byReference: true}),
                sorts = chatUiGridSpec({byReference: true, sourceSorts: true});
            expect(plain.description).toContain(
                'A result of more than 50,000 rows takes only a top of up to 50,000, in its own ' +
                    'order. It takes no sort or filter.'
            );
            expect(sorts.description).toContain(
                'A result of more than 50,000 rows takes a sort, a top of up to 50,000, or both. ' +
                    'It takes no filter.'
            );

            ChatUiGrid.defaults.maxRows = 20_000;
            expect(sorts.description).toContain('A result of more than 20,000 rows');
        });

        it('states the sort rule from ChatKit.defaults.sourceSorts, unless a spec overrides it', () => {
            onTestFinished(() => {
                ChatKit.defaults.sourceSorts = false;
            });
            const SORTS = 'takes a sort, a top of up to 50,000, or both',
                PLAIN = 'takes only a top of up to 50,000, in its own order',
                CHART_SORTS = 'needs a top of up to 5,000, and may take a sort',
                CHART_PLAIN = 'needs a top of up to 5,000, in its own order',
                grid = chatUiGridSpec({byReference: true}),
                chart = chatUiChartSpec({byReference: true}),
                gridOff = chatUiGridSpec({byReference: true, sourceSorts: false}),
                chartOff = chatUiChartSpec({byReference: true, sourceSorts: false}),
                gridOn = chatUiGridSpec({byReference: true, sourceSorts: true}),
                chartOn = chatUiChartSpec({byReference: true, sourceSorts: true});

            expect(ChatKit.defaults.sourceSorts).toBe(false);
            expect(grid.description).toContain(PLAIN);
            expect(chart.description).toContain(CHART_PLAIN);
            expect(gridOn.description).toContain(SORTS);
            expect(chartOn.description).toContain(CHART_SORTS);

            ChatKit.defaults.sourceSorts = true;
            expect(grid.description).toContain(SORTS);
            expect(chart.description).toContain(CHART_SORTS);
            expect(gridOff.description).toContain(PLAIN);
            expect(chartOff.description).toContain(CHART_PLAIN);
        });

        it('writes the limits set before the catalog is built into its tools and prompt', () => {
            const chartDefaults = {...ChatUiChart.defaults};
            onTestFinished(() => {
                Object.assign(ChatUiChart.defaults, chartDefaults);
            });
            ChatUiGrid.defaults.maxRows = 20_000;
            ChatUiChart.defaults.maxRows = 2000;

            const catalog = new ChatUiCatalog({
                    components: [
                        chatUiGridSpec({byReference: true}),
                        chatUiChartSpec({byReference: true})
                    ],
                    modes: ['tools', 'tags']
                }),
                [grid, chart] = catalog.tools;

            expect(grid.description).toContain('A result of more than 20,000 rows');
            expect(chart.description).toContain('A result of more than 2,000 rows');
            expect(catalog.instructions).toContain('A result of more than 20,000 rows');
            expect(catalog.instructions).toContain('A result of more than 2,000 rows');
        });

        it('stays quiet when its download is aborted, as by a changed artifact', async () => {
            const handleException = vi.spyOn(XH, 'handleException');
            onTestFinished(() => handleException.mockRestore());
            const {source, registry, container} = renderRef(
                {title: 'Positions', data: 'pos'},
                {totalRows: 30}
            );
            await vi.waitFor(() => expect(container.querySelectorAll('tbody tr')).toHaveLength(8));

            source.hold = true;
            fireEvent.click(downloadButton('Positions'));
            await vi.waitFor(() => expect(source.specs).toHaveLength(2));
            act(() => registry.add({...registry.get('pos'), metadata: {v: 2}}));

            await vi.waitFor(() =>
                expect(downloadButton('Positions').getAttribute('aria-busy')).toBeNull()
            );
            expect(handleException).not.toHaveBeenCalled();
        });

        it('offers Retry for rows that failed to load', async () => {
            const {source, container} = renderRef({title: 'Positions', data: 'pos'}, {fail: true});

            fireEvent.click(await screen.findByRole('button', {name: 'Retry'}));

            await vi.waitFor(() => expect(container.querySelectorAll('tbody tr')).toHaveLength(8));
            expect(source.specs).toHaveLength(2);
        });

        it('offers no Retry for an artifact that is gone', async () => {
            renderRef({title: 'Positions', data: 'gone'});

            expect(
                await screen.findByText('The data for this table is not available.')
            ).toBeTruthy();
            expect(screen.queryByRole('button', {name: 'Retry'})).toBeNull();
        });

        it('says so when the view names a column the result does not have', async () => {
            const {source} = renderRef({data: 'pos', columns: ['nope']});

            expect(await screen.findByText("Unknown column 'nope'.")).toBeTruthy();
            expect(screen.queryByRole('button', {name: 'Retry'})).toBeNull();
            expect(source.specs).toHaveLength(0);
        });
    });

    it('keeps one resize observer as its rows stream', () => {
        const observers = vi.fn();
        vi.stubGlobal(
            'ResizeObserver',
            class extends NoopResizeObserver {
                constructor() {
                    super();
                    observers();
                }
            }
        );
        const {rerender} = renderInChat(
            chatUiGrid({columns: COLUMNS, rows: rows(3), isPartial: true})
        );
        rerender(chatUiGrid({columns: COLUMNS, rows: rows(4), isPartial: true}));
        rerender(chatUiGrid({columns: COLUMNS, rows: rows(5), isPartial: true}));

        expect(observers).toHaveBeenCalledOnce();
    });

    it('destroys the registry of inline rows it replaces, and its own on unmount', async () => {
        const exportAsync = vi.spyOn(GridModel.prototype, 'exportAsync').mockResolvedValue(),
            destroy = vi.spyOn(ChatArtifactRegistry.prototype, 'destroy');
        onTestFinished(() => {
            exportAsync.mockRestore();
            destroy.mockRestore();
        });
        const download = () =>
                fireEvent.click(screen.getByRole('button', {name: 'Download Positions'})),
            props = {title: 'Positions', columns: COLUMNS},
            {rerender, unmount} = renderInChat(chatUiGrid({...props, rows: rows(30)}));

        download();
        await vi.waitFor(() => expect(exportAsync).toHaveBeenCalledTimes(1));
        rerender(chatUiGrid({...props, rows: rows(31)}));
        download();
        await vi.waitFor(() => expect(exportAsync).toHaveBeenCalledTimes(2));
        expect(destroy).toHaveBeenCalledOnce();

        unmount();
        expect(destroy).toHaveBeenCalledTimes(2);
    });

    it('exports every row on download, not just the preview', async () => {
        const exportAsync = vi.spyOn(GridModel.prototype, 'exportAsync').mockResolvedValue(),
            loadData = vi.spyOn(GridModel.prototype, 'loadData');
        onTestFinished(() => {
            exportAsync.mockRestore();
            loadData.mockRestore();
        });
        renderInChat(chatUiGrid({title: 'Positions', columns: COLUMNS, rows: rows(30)}));

        fireEvent.click(screen.getByRole('button', {name: 'Download Positions'}));
        await vi.waitFor(() => expect(exportAsync).toHaveBeenCalledOnce());
        expect(loadData.mock.calls[0][0]).toHaveLength(30);
    });

    it('shows a spinner on the download button while the export runs', async () => {
        let release: () => void;
        const exportAsync = vi
            .spyOn(GridModel.prototype, 'exportAsync')
            .mockImplementation(() => new Promise<void>(resolve => (release = resolve)));
        onTestFinished(() => exportAsync.mockRestore());
        renderInChat(chatUiGrid({title: 'Positions', columns: COLUMNS, rows: rows(30)}));

        const download = screen.getByRole('button', {name: 'Download Positions'});
        fireEvent.click(download);
        await vi.waitFor(() => expect(exportAsync).toHaveBeenCalledOnce());
        expect(download.getAttribute('aria-busy')).toBe('true');

        await act(async () => release());
        await vi.waitFor(() => expect(download.getAttribute('aria-busy')).toBeNull());
    });
});

//------------------
// Helpers
//------------------
const DEFAULTS = {...ChatUiGrid.defaults};

const COLUMNS: ChatUiGridColumn[] = [
    {field: 'symbol'},
    {field: 'desk'},
    {field: 'qty', type: 'number', format: {name: 'number', precision: 0}},
    {field: 'price', type: 'number'},
    {field: 'date', type: 'date'},
    {field: 'open', type: 'boolean'},
    {field: 'book'},
    {field: 'trader'}
];

function rows(count: number) {
    return Array.from({length: count}, (_, idx) => ({
        symbol: `S${idx}`,
        desk: 'Rates',
        qty: idx * 100,
        price: 101.25,
        date: '2026-10-01',
        open: idx % 2 === 0,
        book: 'Macro',
        trader: 'J. Ortega'
    }));
}

function artifact(totalRows: number, inline = false): ChatArtifact {
    return {
        id: 'pos',
        columns: COLUMNS.map(it => ({name: it.field, type: it.type ?? 'string'})),
        rows: inline ? rows(totalRows) : undefined,
        totalRows
    };
}

interface FakeSource extends ChatDataSource {
    specs: ChatDataLoadSpec[];

    /** True to hold each new load until the test calls `release()`. */
    hold: boolean;
    release(): void;
}

/** A source over the rows of `rows()`, which sorts by qty if `sorts`, and may fail once. */
function fakeSource(totalRows: number, opts: {sorts?: boolean; fail?: boolean}): FakeSource {
    let fail = !!opts.fail;
    const waiting: (() => void)[] = [],
        ret: FakeSource = {
            specs: [],
            sorts: opts.sorts ?? true,
            hold: false,
            release: () => waiting.splice(0).forEach(it => it()),
            loadAsync: async spec => {
                ret.specs.push(spec);
                if (ret.hold) await new Promise<void>(resolve => waiting.push(resolve));
                if (fail) {
                    fail = false;
                    throw new Error('503');
                }
                const all = rows(totalRows),
                    sorted = spec.sortBy[0] === 'qty|desc' ? [...all].reverse() : all;
                return {
                    columns: artifact(0).columns,
                    rows: sorted.slice(spec.offset, spec.offset + spec.limit),
                    totalRows
                };
            }
        };
    return ret;
}

/** Render a table by reference, through a catalog, over an artifact of 1,240 rows by default. */
function renderRef(
    props: PlainObject,
    opts: {
        totalRows?: number;
        sorts?: boolean;
        fail?: boolean;
        sidePanel?: ChatSidePanelModel;
    } = {}
) {
    const source = fakeSource(opts.totalRows ?? 1240, opts),
        registry = createRegistry(artifact(opts.totalRows ?? 1240), {source}),
        catalog = new ChatUiCatalog({
            components: [chatUiGridSpec({byReference: true})],
            artifacts: () => registry
        }),
        doc = toChatUiDocument('grid', props),
        context: ChatUiDocumentContext = {
            chatModel: null,
            messageId: 'm1',
            part: {type: 'data', id: 'd1', dataType: 'xh.chat.ui', data: null},
            isPartial: false
        },
        result = renderInChat(fragment(catalog.renderDocument(doc, context)), opts);
    return {...result, source, registry};
}

function downloadButton(title: string): HTMLButtonElement {
    return screen.getByRole('button', {name: `Download ${title}`}) as HTMLButtonElement;
}

function createRegistry(
    entry: ChatArtifact = null,
    opts: {source?: ChatDataSource} = {}
): ChatArtifactRegistry {
    const ret = new ChatArtifactRegistry({
        dataSource: opts.source,
        artifacts: entry ? [entry] : []
    });
    onTestFinished(() => ret.destroy());
    return ret;
}

function createSidePanel(hasRoom = true): ChatSidePanelModel {
    const ret = new ChatSidePanelModel({hasRoom: () => hasRoom});
    onTestFinished(() => ret.destroy());
    return ret;
}

function footerText(container: HTMLElement): string {
    return container.querySelector('.xh-chat-ui-frame__footer span').textContent;
}

class NoopResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
}

// Components render within a chat - and a workspace's side panel, if given - whose models give
// them the model context Hoist needs.
const chatHost = hoistCmp.factory<HoistProps<ChatModel>>({
    displayName: 'ChatHost',
    model: uses(ChatModel),
    render: ({children}) => fragment({children})
});

const sidePanelHost = hoistCmp.factory<HoistProps<ChatSidePanelModel>>({
    displayName: 'SidePanelHost',
    model: uses(ChatSidePanelModel),
    render: ({children}) => fragment({children})
});

function renderInChat(content: ReactElement, opts: {sidePanel?: ChatSidePanelModel} = {}) {
    const model = new ChatModel({transport: new ScriptedChatTransport()});
    onTestFinished(() => model.destroy());

    const wrap = (it: ReactElement) => {
            const inChat = chatHost({model, children: it});
            return opts.sidePanel
                ? sidePanelHost({model: opts.sidePanel, children: inChat})
                : inChat;
        },
        result = render(wrap(content));
    return {...result, rerender: (it: ReactElement) => result.rerender(wrap(it))};
}
