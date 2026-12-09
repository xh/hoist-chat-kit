import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import type {ReactElement} from 'react';
import {CategoryChartModel} from '@xh/hoist/cmp/chart';
import type {TimeSeriesChartModel, XYChartModel} from '@xh/hoist/cmp/chart';
import type {ChartColor} from '@xh/hoist/cmp/chart';
import {fragment} from '@xh/hoist/cmp/layout';
import {hoistCmp, type HoistModel, type HoistProps, type PlainObject, uses} from '@xh/hoist/core';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
    type ChatCategoryChartRequest,
    ChatModel,
    ChatSidePanelModel,
    type ChatXYChartRequest
} from '../../../core';
import {ChatArtifactRegistry, ChatUiCatalog, toChatUiDocument} from '../../../genui';
import {ScriptedChatTransport} from '../../../transport';
import {ChatUiChartCardModel, type ChatUiStoreChartModel} from './impl/ChatUiChartCard';
import type {ChatUiChartViewModel} from './impl/ChatUiExpandedChart';
import {chatUiCategoryChart, chatUiCategoryChartSpec} from './ChatUiCategoryChart';
import {chatUiCategoryChartView} from './ChatUiCategoryChartView';
import {ChatUiChart} from './ChatUiChart';
import {chatUiTimeSeriesChart, chatUiTimeSeriesChartSpec} from './ChatUiTimeSeriesChart';
import {chatUiXYChart, chatUiXYChartSpec} from './ChatUiXYChart';
import {chatUiXYChartView} from './ChatUiXYChartView';

/**
 * Colors by value. An app colors the values of a column the same in every chart - a sector, a
 * strategy, a desk - with `ChatUiChart.defaults.valueColors`, and a spec's `valueColors` option
 * overrides it. The model never writes colors.
 */
describe('chart colors by value', () => {
    beforeAll(() => initTestAppAsync());

    beforeEach(() => vi.stubGlobal('ResizeObserver', NoopResizeObserver));
    afterEach(() => {
        vi.unstubAllGlobals();
        ChatUiChart.defaults.valueColors = null;
        ChatUiChart.defaults.splitLimit = 20;
    });

    it('has no colors by default, and gives the model no way to write them', () => {
        expect(ChatUiChart.defaults.valueColors).toBeNull();
        [chatUiTimeSeriesChartSpec(), chatUiCategoryChartSpec(), chatUiXYChartSpec()].forEach(
            spec => {
                const schema = JSON.stringify(spec.props);
                expect(schema).not.toContain('valueColors');
                expect(schema).not.toContain('splitColors');
                expect(schema).not.toContain('categoryColors');
            }
        );
    });

    describe('time series chart', () => {
        it('colors a series split by a column of the defaults', () => {
            ChatUiChart.defaults.valueColors = {fund: FUND_COLORS};
            const models = trackChartModels<TimeSeriesChartModel>();
            renderInHost(
                chatUiTimeSeriesChart({
                    title: 'NAV',
                    timeField: 'date',
                    series: [{field: 'nav', splitBy: 'fund'}],
                    rows: NAV_ROWS
                })
            );

            const [model] = models();
            expect(model.series[0].splitColors).toEqual(FUND_COLORS);
            expect(colorsByName(model)).toEqual({
                Alpha: '#1f77b4',
                Beta: 'var(--xh-chart-color-3)'
            });
        });

        it('leaves a series colored by sign, or split by another column, as it is', () => {
            ChatUiChart.defaults.valueColors = {fund: FUND_COLORS};
            const models = trackChartModels<TimeSeriesChartModel>();
            renderInHost(
                chatUiTimeSeriesChart({
                    title: 'NAV',
                    timeField: 'date',
                    series: [
                        {field: 'nav', splitBy: 'fund', colorBy: 'sign'},
                        {field: 'flow', splitBy: 'desk'}
                    ],
                    rows: NAV_ROWS
                })
            );

            const [model] = models();
            expect(model.series[0].splitColors).toBeUndefined();
            expect(model.series[1].splitColors).toBeUndefined();
        });
    });

    describe('category chart', () => {
        it('colors the slices of a pie by its category column', () => {
            ChatUiChart.defaults.valueColors = {sector: SECTOR_COLORS};
            const models = trackChartModels<CategoryChartModel>();
            renderInHost(
                chatUiCategoryChart({
                    title: 'P&L',
                    categoryField: 'sector',
                    type: 'pie',
                    series: ['pnl'],
                    rows: SECTOR_ROWS
                })
            );

            const [model] = models();
            expect(model.categoryColors).toEqual(SECTOR_COLORS);
            expect(screen.queryByText('Nothing to chart')).toBeNull();
        });

        it.each<[string, PlainObject]>([
            ['a column chart', {series: ['pnl']}],
            ['a bar chart', {type: 'bar', series: ['pnl']}],
            ['one series that sets the type', {series: [{field: 'pnl', type: 'column'}]}]
        ])('colors the columns of %s with one series', (_, props) => {
            ChatUiChart.defaults.valueColors = {sector: SECTOR_COLORS};
            const models = trackChartModels<CategoryChartModel>();
            renderInHost(
                chatUiCategoryChart({
                    title: 'P&L',
                    categoryField: 'sector',
                    rows: SECTOR_ROWS,
                    ...props
                })
            );

            expect(models()[0].categoryColors).toEqual(SECTOR_COLORS);
        });

        it.each<[string, PlainObject]>([
            ['two series', {series: ['pnl', {field: 'pnl', name: 'P&L 2'}]}],
            ['a series colored by sign', {series: [{field: 'pnl', colorBy: 'sign'}]}],
            ['a line', {type: 'line', series: ['pnl']}],
            // The chart's type wins over a type that every series sets.
            [
                'a line chart whose one series asks for columns',
                {type: 'line', series: [{field: 'pnl', type: 'column'}]}
            ]
        ])('sets no category colors for %s', (_, props) => {
            ChatUiChart.defaults.valueColors = {sector: SECTOR_COLORS};
            const models = trackChartModels<CategoryChartModel>();
            renderInHost(
                chatUiCategoryChart({
                    title: 'P&L',
                    categoryField: 'sector',
                    rows: SECTOR_ROWS,
                    ...props
                })
            );

            expect(models()[0].categoryColors).toBeNull();
        });

        // The kit keeps a copy of Hoist's rule for where categoryColors applies. Hoist logs the key
        // where it does not, so a drift between the two shows here.
        it('sets category colors only where Hoist applies them, for every chart type', () => {
            ChatUiChart.defaults.valueColors = {sector: SECTOR_COLORS};
            const warn = vi.spyOn(CategoryChartModel.prototype, 'logWarn'),
                models = trackChartModels<CategoryChartModel>();
            onTestFinished(() => warn.mockRestore());
            const types = [
                    'column',
                    'bar',
                    'line',
                    'spline',
                    'area',
                    'areaspline',
                    'pie',
                    'waterfall'
                ],
                seriesSets = [['pnl'], ['pnl', {field: 'pnl', name: 'P&L 2'}]],
                colored: string[] = [];
            types.forEach(type =>
                seriesSets.forEach(series => {
                    renderInHost(
                        chatUiCategoryChart({
                            title: 'P&L',
                            categoryField: 'sector',
                            type,
                            series,
                            rows: SECTOR_ROWS
                        } as PlainObject)
                    );
                    if (models().at(-1)?.categoryColors) colored.push(`${type}:${series.length}`);
                })
            );

            expect(colored).toEqual(['column:1', 'bar:1', 'pie:1']);
            expect(JSON.stringify(warn.mock.calls)).not.toContain('categoryColors');
        });

        it('colors a split series, and sets no category colors for it', () => {
            ChatUiChart.defaults.valueColors = {sector: SECTOR_COLORS, desk: DESK_COLORS};
            const models = trackChartModels<CategoryChartModel>();
            renderInHost(
                chatUiCategoryChart({
                    title: 'P&L',
                    categoryField: 'sector',
                    series: [{field: 'pnl', splitBy: 'desk'}],
                    rows: SECTOR_ROWS
                })
            );

            const [model] = models();
            expect(model.categoryColors).toBeNull();
            expect(model.series[0].splitColors).toEqual(DESK_COLORS);
            expect(screen.queryByText('Nothing to chart')).toBeNull();
        });

        it('colors categories as the expanded chart switches type', async () => {
            ChatUiChart.defaults.valueColors = {sector: SECTOR_COLORS};
            const sidePanel = new ChatSidePanelModel();
            onTestFinished(() => sidePanel.destroy());
            renderInHost(
                chatUiCategoryChart({
                    title: 'P&L',
                    categoryField: 'sector',
                    series: ['pnl'],
                    rows: SECTOR_ROWS
                }),
                {sidePanel}
            );
            fireEvent.click(screen.getByRole('button', {name: 'Expand P&L'}));

            const request = sidePanel.request as ChatCategoryChartRequest,
                {modelRef, views} = trackViews<CategoryChartModel>();
            renderInHost(chatUiCategoryChartView({request, modelRef}));
            await waitFor(() => expect(views[0]?.chartModel).toBeTruthy());
            const [view] = views,
                setType = (type: string) =>
                    (view as unknown as {setType: (type: string) => void}).setType(type);
            expect(view.chartModel.categoryColors).toEqual(SECTOR_COLORS);

            setType('line');
            expect(view.chartModel.categoryColors).toBeNull();

            setType('pie');
            expect(view.chartModel.categoryColors).toEqual(SECTOR_COLORS);
        });
    });

    describe('XY chart', () => {
        it('colors a series split by a column of the defaults', () => {
            ChatUiChart.defaults.valueColors = {strategy: STRATEGY_COLORS};
            const models = trackChartModels<XYChartModel>();
            renderInHost(chatUiXYChart(xyProps()));

            const [model] = models();
            expect(model.series[0].splitColors).toEqual(STRATEGY_COLORS);
            expect(colorsByName(model)).toEqual({
                Macro: 'var(--xh-pos-val-color)',
                Equity: '#ff7f0e'
            });
        });

        it('passes the colors to the expanded chart', async () => {
            const sidePanel = new ChatSidePanelModel();
            onTestFinished(() => sidePanel.destroy());
            renderInHost(chatUiXYChart({...xyProps(), valueColors: {strategy: STRATEGY_COLORS}}), {
                sidePanel
            });
            fireEvent.click(screen.getByRole('button', {name: 'Expand Funds'}));

            const request = sidePanel.request as ChatXYChartRequest;
            expect(request.valueColors).toEqual({strategy: STRATEGY_COLORS});
            expect(request.props.valueColors).toBeUndefined();

            const {modelRef, views} = trackViews<XYChartModel>();
            renderInHost(chatUiXYChartView({request, modelRef}));
            await waitFor(() => expect(views[0]?.chartModel).toBeTruthy());
            expect(views[0].chartModel.series[0].splitColors).toEqual(STRATEGY_COLORS);
        });

        it('takes the defaults in an expanded chart whose request has no colors', async () => {
            ChatUiChart.defaults.valueColors = {strategy: STRATEGY_COLORS};
            const {modelRef, views} = trackViews<XYChartModel>();
            renderInHost(
                chatUiXYChartView({
                    modelRef,
                    request: {
                        type: 'xyChart',
                        artifactId: 'funds-1',
                        registry: fundRegistry(),
                        props: {xField: 'vol', series: [{field: 'ret', splitBy: 'strategy'}]}
                    }
                })
            );

            await waitFor(() => expect(views[0]?.chartModel).toBeTruthy());
            expect(views[0].chartModel.series[0].splitColors).toEqual(STRATEGY_COLORS);
        });
    });

    describe('spec option', () => {
        it('overrides the defaults, and turns them off with an empty map', async () => {
            ChatUiChart.defaults.valueColors = {strategy: STRATEGY_COLORS};
            const other = {Macro: 'series5'},
                models = trackChartModels<XYChartModel>();
            renderSpec(chatUiXYChartSpec({valueColors: {strategy: other}}));
            renderSpec(chatUiXYChartSpec({valueColors: {}}));
            renderSpec(chatUiXYChartSpec());

            await vi.waitFor(() => expect(models()).toHaveLength(3));
            expect(models().map(it => it.series[0].splitColors)).toEqual([
                other,
                undefined,
                STRATEGY_COLORS
            ]);
        });
    });

    describe('split limit', () => {
        it('defaults to 20, and gives the model no way to write it', () => {
            expect(ChatUiChart.defaults.splitLimit).toBe(20);
            [chatUiTimeSeriesChartSpec(), chatUiCategoryChartSpec(), chatUiXYChartSpec()].forEach(
                spec => expect(JSON.stringify(spec.props)).not.toContain('splitLimit')
            );
        });

        it('takes the app default in the chart and in its note', () => {
            ChatUiChart.defaults.splitLimit = 2;
            const models = trackChartModels<XYChartModel>();
            renderInHost(chatUiXYChart({...xyProps(), series: [{field: 'ret', splitBy: 'fund'}]}));

            const [model] = models();
            expect(model.series[0].splitLimit).toBe(2);
            expect(model.resolvedSeries).toHaveLength(2);
            expect(screen.getByText('fund has 3 values - showing the first 2')).toBeTruthy();
        });

        it("passes the card's limit to the expanded chart", async () => {
            const sidePanel = new ChatSidePanelModel();
            onTestFinished(() => sidePanel.destroy());
            renderInHost(
                chatUiXYChart({
                    ...xyProps(),
                    series: [{field: 'ret', splitBy: 'fund'}],
                    splitLimit: 2
                }),
                {sidePanel}
            );
            fireEvent.click(screen.getByRole('button', {name: 'Expand Funds'}));

            const request = sidePanel.request as ChatXYChartRequest;
            expect(request.splitLimit).toBe(2);
            expect(request.props.splitLimit).toBeUndefined();

            const {modelRef, views} = trackViews<XYChartModel>();
            renderInHost(chatUiXYChartView({request, modelRef}));
            await waitFor(() => expect(views[0]?.chartModel).toBeTruthy());
            expect(views[0].chartModel.resolvedSeries).toHaveLength(2);
            expect(views[0].notes).toEqual(['fund has 3 values - showing the first 2']);
        });

        it('takes a spec option over the app default', async () => {
            ChatUiChart.defaults.splitLimit = 5;
            const models = trackChartModels<XYChartModel>();
            renderSpec(chatUiXYChartSpec({splitLimit: 1}));
            renderSpec(chatUiXYChartSpec());

            await vi.waitFor(() => expect(models()).toHaveLength(2));
            expect(models().map(it => it.series[0].splitLimit)).toEqual([1, 5]);
            expect(models()[0].resolvedSeries).toHaveLength(1);
        });

        it('applies to the time series and category charts', () => {
            ChatUiChart.defaults.splitLimit = 1;
            const models = trackChartModels();
            renderInHost(
                chatUiTimeSeriesChart({
                    title: 'NAV',
                    timeField: 'date',
                    series: [{field: 'nav', splitBy: 'fund'}],
                    rows: NAV_ROWS
                })
            );
            renderInHost(
                chatUiCategoryChart({
                    title: 'P&L',
                    categoryField: 'desk',
                    series: [{field: 'pnl', splitBy: 'sector'}],
                    rows: SECTOR_ROWS
                })
            );

            expect(models().map(it => it.resolvedSeries.length)).toEqual([1, 1]);
            expect(screen.getByText('fund has 2 values - showing the first 1')).toBeTruthy();
            expect(screen.getByText('sector has 2 values - showing the first 1')).toBeTruthy();
        });
    });
});

//------------------
// Helpers
//------------------
const FUND_COLORS: Record<string, ChartColor> = {Alpha: '#1f77b4', Beta: 'series3'},
    SECTOR_COLORS: Record<string, ChartColor> = {Tech: '#1f77b4', Energy: 'series4'},
    DESK_COLORS: Record<string, ChartColor> = {Rates: 'series2'},
    STRATEGY_COLORS: Record<string, ChartColor> = {Macro: 'positive', Equity: '#ff7f0e'};

const NAV_ROWS = [
    {date: '2026-01-01', fund: 'Alpha', desk: 'Rates', nav: 100, flow: 1},
    {date: '2026-01-02', fund: 'Alpha', desk: 'Rates', nav: 101, flow: 2},
    {date: '2026-01-01', fund: 'Beta', desk: 'Credit', nav: 50, flow: 3},
    {date: '2026-01-02', fund: 'Beta', desk: 'Credit', nav: 52, flow: 4}
];

const SECTOR_ROWS = [
    {sector: 'Tech', desk: 'Rates', pnl: 5},
    {sector: 'Energy', desk: 'Credit', pnl: 3}
];

const FUND_ROWS = [
    {fund: 'Alpha', strategy: 'Macro', vol: 0.1, ret: 0.05},
    {fund: 'Beta', strategy: 'Equity', vol: 0.1, ret: 0.07},
    {fund: 'Gamma', strategy: 'Macro', vol: 0.2, ret: 0.09}
];

function xyProps() {
    return {
        title: 'Funds',
        xField: 'vol',
        series: [{field: 'ret', splitBy: 'strategy'}],
        labelField: 'fund',
        rows: FUND_ROWS
    };
}

function fundRegistry(): ChatArtifactRegistry {
    const ret = new ChatArtifactRegistry({
        artifacts: [
            {
                id: 'funds-1',
                columns: [
                    {name: 'fund', type: 'string'},
                    {name: 'strategy', type: 'string'},
                    {name: 'vol', type: 'number'},
                    {name: 'ret', type: 'number'}
                ],
                rows: FUND_ROWS,
                totalRows: FUND_ROWS.length
            }
        ]
    });
    onTestFinished(() => ret.destroy());
    return ret;
}

function colorsByName(model: ChatUiStoreChartModel): Record<string, string> {
    return Object.fromEntries(model.resolvedSeries.map(it => [it.name, it.color]));
}

// The chart model of each chart card rendered from here on, in the order rendered.
function trackChartModels<M extends ChatUiStoreChartModel>(): () => M[] {
    const onLinked = vi.spyOn(ChatUiChartCardModel.prototype, 'onLinked');
    onTestFinished(() => onLinked.mockRestore());
    return () => (onLinked.mock.contexts as ChatUiChartCardModel<M>[]).map(it => it.chartModel);
}

// The local model of each expanded chart rendered with the returned `modelRef`.
function trackViews<M extends ChatUiStoreChartModel>(): {
    modelRef: (model: HoistModel) => void;
    views: ChatUiChartViewModel<M, any>[];
} {
    const views: ChatUiChartViewModel<M, any>[] = [];
    return {
        views,
        modelRef: model => {
            if (model) views.push(model as ChatUiChartViewModel<M, any>);
        }
    };
}

// Render a spec's chart from inline rows, as the catalog renders a reply.
function renderSpec(spec: ReturnType<typeof chatUiXYChartSpec>) {
    const catalog = new ChatUiCatalog({components: [spec]});
    renderInHost(
        fragment(
            catalog.renderDocument(
                toChatUiDocument('xyChart', {
                    title: 'Funds',
                    data: FUND_ROWS,
                    xField: 'vol',
                    series: [{field: 'ret', splitBy: 'strategy'}]
                } as PlainObject),
                {
                    chatModel: null,
                    messageId: 'm1',
                    part: {type: 'data', id: 'd1', dataType: 'xh.chat.ui', data: null},
                    isPartial: false
                }
            )
        )
    );
}

class NoopResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
}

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

function renderInHost(content: ReactElement, opts: {sidePanel?: ChatSidePanelModel} = {}) {
    const model = new ChatModel({transport: new ScriptedChatTransport()});
    onTestFinished(() => model.destroy());
    const inChat = chatHost({model, children: content});
    return render(
        opts.sidePanel ? sidePanelHost({model: opts.sidePanel, children: inChat}) : inChat
    );
}
