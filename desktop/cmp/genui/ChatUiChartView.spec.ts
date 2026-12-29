import {fireEvent, render, screen} from '@testing-library/react';
import type {ReactElement} from 'react';
import {ChartModel} from '@xh/hoist/cmp/chart';
import {div, fragment} from '@xh/hoist/cmp/layout';
import {hoistCmp, type HoistModel, type HoistProps, type PlainObject, uses} from '@xh/hoist/core';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {type ChatChartRequest, ChatModel, ChatSidePanelModel} from '../../../core';
import {
    ChatArtifactRegistry,
    type ChatDataColumn,
    type ChatDataLoadSpec,
    ChatDataLoadModel,
    ChatUiCatalog
} from '../../../genui';
import {chatUiCategoryChartSpec} from './ChatUiCategoryChart';
import {chatUiTimeSeriesChartSpec} from './ChatUiTimeSeriesChart';
import {chatUiXYChartSpec} from './ChatUiXYChart';
import {ScriptedChatTransport} from '../../../transport';
import {ChatUiChart, chatUiChart, type ChatUiChartProps, chatUiChartSpec} from './ChatUiChart';
import {chatUiChartView} from './ChatUiChartView';

/**
 * The chart card and its expanded tier (P4). Users rely on Expand opening the whole chart - with
 * switchers for its type and axes that keep the zoom - on an inline chart that stays light, and on
 * a chart that cannot draw saying why and offering the table.
 */
describe('ChatUiChart tiers', () => {
    beforeAll(() => initTestAppAsync());

    beforeEach(() => vi.stubGlobal('ResizeObserver', NoopResizeObserver));
    afterEach(() => Object.assign(ChatUiChart.defaults, DEFAULTS));

    const props: ChatUiChartProps = {
        title: 'Daily P&L',
        type: 'line',
        xAxis: {categories: ['Mon', 'Tue', 'Wed']},
        yAxis: {format: 'number'},
        series: [
            {name: 'Daily', data: [1, -2, 3]},
            {name: 'Cumulative', data: [1, -1, 2]}
        ]
    };

    it('states the view rule by reference in its description, with its row limit', () => {
        expect(chatUiChartSpec({byReference: true}).description).toContain(
            'A result of more than 5,000 rows needs a top of up to 5,000, in its own order. It ' +
                'takes no sort or filter.'
        );
        ChatUiChart.defaults.maxRows = 2000;
        expect(chatUiChartSpec({byReference: true, sourceSorts: true}).description).toContain(
            'A result of more than 2,000 rows needs a top of up to 2,000, and may take a sort. It ' +
                'takes no filter.'
        );
    });

    it('reads ChatUiChart.defaults.maxRows in every chart spec by reference, as it is used', async () => {
        const specs = [
                chatUiChartSpec({byReference: true}),
                chatUiTimeSeriesChartSpec(),
                chatUiCategoryChartSpec(),
                chatUiXYChartSpec()
            ],
            props = [
                {data: 'big', type: 'line', x: 'n', y: ['v']},
                {data: 'big', timeField: 'n', series: ['v']},
                {data: 'big', categoryField: 'label', series: ['v']},
                {data: 'big', xField: 'n', series: ['v']}
            ],
            {registry} = largeRegistry(3000),
            catalog = new ChatUiCatalog({components: specs, artifacts: () => registry});
        specs.forEach(it =>
            expect(it.dataProps).toEqual([{name: 'data', consumer: 'chart', maxRows: 5000}])
        );

        // The load and the checks read the default live, even one set after the catalog is built.
        ChatUiChart.defaults.maxRows = 2000;
        for (const [idx, spec] of specs.entries()) {
            expect(spec.dataProps).toEqual([{name: 'data', consumer: 'chart', maxRows: 2000}]);
            expect(spec.description).toContain('more than 2,000 rows');
            await expect(async () =>
                catalog.tools[idx].execute(props[idx], {
                    chatModel: null,
                    toolCallId: 'c1',
                    signal: new AbortController().signal
                })
            ).rejects.toThrow('This result has 3,000 rows, and charts plot up to 2,000.');
        }
    });

    it('caps inline rows only with the maxRows option of a time series, category or XY chart', () => {
        [
            chatUiTimeSeriesChartSpec({maxRows: 100}),
            chatUiCategoryChartSpec({maxRows: 100}),
            chatUiXYChartSpec({maxRows: 100})
        ].forEach(it => {
            expect(it.rowProps).toEqual([{name: 'data', maxInlineRows: 100}]);
            expect(it.dataProps).toEqual([{name: 'data', consumer: 'chart', maxRows: 5000}]);
        });
    });

    it('opens a chart request for its inline series in the side panel', () => {
        const sidePanel = new ChatSidePanelModel();
        onTestFinished(() => sidePanel.destroy());
        renderInHost(chatUiChart(props), {sidePanel});

        fireEvent.click(screen.getByRole('button', {name: 'Expand Daily P&L'}));

        const request = sidePanel.request as ChatChartRequest;
        expect(request).toMatchObject({
            type: 'chart',
            title: 'Daily P&L',
            view: {type: 'line', x: 'x', y: ['s0', 's1']}
        });
        expect(request.registry.get(request.artifactId).rows).toEqual([
            {x: 'Mon', s0: 1, s1: 1},
            {x: 'Tue', s0: -2, s1: -1},
            {x: 'Wed', s0: 3, s1: 2}
        ]);
    });

    it('shows a subtitle in the card, and passes it to the expanded chart', async () => {
        const sidePanel = new ChatSidePanelModel(),
            setConfig = vi.spyOn(ChartModel.prototype, 'setHighchartsConfig');
        onTestFinished(() => {
            sidePanel.destroy();
            setConfig.mockRestore();
        });
        // The card's chart model is the first to take series.
        const setSeries = vi.spyOn(ChartModel.prototype, 'setSeries');
        onTestFinished(() => setSeries.mockRestore());
        renderInHost(chatUiChart({...props, subtitle: 'Desk <A>'}), {sidePanel});
        const card = setSeries.mock.contexts[0] as ChartModel;
        expect(card.highchartsConfig.subtitle).toEqual({text: 'Desk &lt;A&gt;'});

        fireEvent.click(screen.getByRole('button', {name: 'Expand Daily P&L'}));
        const request = sidePanel.request as ChatChartRequest;
        expect(request.subtitle).toBe('Desk <A>');

        renderInHost(chatUiChartView({request}));
        await vi.waitFor(() =>
            expect(setConfig.mock.lastCall?.[0].subtitle).toEqual({text: 'Desk &lt;A&gt;'})
        );
    });

    it('opens the expanded chart in a dialog where the chat has no side panel', () => {
        renderInHost(chatUiChart(props));
        fireEvent.click(screen.getByRole('button', {name: 'Expand Daily P&L'}));
        expect(
            document.querySelector('.xh-chat-ui-expand-dialog .xh-chat-ui-chart-view')
        ).toBeTruthy();
    });

    it('draws at most the inline series, and says how many it leaves out', () => {
        ChatUiChart.defaults.maxInlineSeries = 1;
        const setSeries = vi.spyOn(ChartModel.prototype, 'setSeries');
        onTestFinished(() => setSeries.mockRestore());
        renderInHost(chatUiChart(props));

        expect(screen.getByText('First 1 of 2 series')).toBeTruthy();
        expect(setSeries.mock.lastCall[0]).toHaveLength(1);
    });

    it('samples a long series down to the inline points', () => {
        ChatUiChart.defaults.maxInlinePoints = 10;
        const setSeries = vi.spyOn(ChartModel.prototype, 'setSeries');
        onTestFinished(() => setSeries.mockRestore());
        renderInHost(
            chatUiChart({
                type: 'line',
                series: [{name: 'NAV', data: Array.from({length: 100}, (_, idx) => idx)}]
            })
        );
        expect(setSeries.mock.lastCall[0][0].data).toHaveLength(10);
    });

    it('takes its height from the chart height variable, unless given one', () => {
        const {container} = renderInHost(
                div({
                    children: [
                        chatUiChart({key: 'a', ...props}),
                        chatUiChart({key: 'b', ...props, height: 300})
                    ]
                })
            ),
            bodies = container.querySelectorAll<HTMLElement>('.xh-chat-ui-chart__body');
        // The variable is 220 px, and 160 px under `.xh-chat--compact`.
        expect(bodies[0].style.height).toBe('');
        expect(bodies[1].style.height).toBe('300px');
    });

    describe('by reference', () => {
        it('says why it cannot chart a column that is not numeric, and offers the table', () => {
            const sidePanel = new ChatSidePanelModel(),
                registry = textRegistry(),
                view = {type: 'column' as const, x: 'trader', y: ['desk']},
                load = new ChatDataLoadModel();
            onTestFinished(() => {
                sidePanel.destroy();
                load.destroy();
            });
            load.configure({
                registry,
                artifactId: 'traders',
                consumer: 'chart',
                maxRows: 5000,
                view,
                isComplete: true,
                isStreaming: false
            });
            load.noteMounted();
            renderInHost(chatUiChart({title: 'Positions by Trader', load, registry, view}), {
                sidePanel
            });

            expect(screen.getByText("Column 'desk' is not numeric.")).toBeTruthy();
            fireEvent.click(screen.getByRole('button', {name: 'Show as Table'}));
            expect(sidePanel.request).toMatchObject({type: 'table', artifactId: 'traders'});
        });
    });

    describe('expanded', () => {
        it('loads every column of the result in one request, up to the card limit', async () => {
            const {registry, specs} = largeRegistry(12_000);
            renderInHost(
                chatUiChartView({
                    request: {
                        type: 'chart',
                        artifactId: 'big',
                        registry,
                        maxRows: 20_000,
                        view: {type: 'line', x: 'n', y: ['v']}
                    }
                })
            );

            await vi.waitFor(() => expect(specs).toHaveLength(1));
            expect(specs[0]).toMatchObject({
                columns: ['n', 'v', 'label'],
                offset: 0,
                limit: 12_000
            });
        });

        it('says why it cannot chart a result past the card limit', async () => {
            const {registry, specs} = largeRegistry(12_000);
            renderInHost(
                chatUiChartView({
                    request: {
                        type: 'chart',
                        artifactId: 'big',
                        registry,
                        maxRows: 5000,
                        view: {type: 'line', x: 'n', y: ['v']}
                    }
                })
            );

            expect(
                await screen.findByText('This result has 12,000 rows, and charts plot up to 5,000.')
            ).toBeTruthy();
            expect(specs).toHaveLength(0);
        });

        it('bounds a request with no maxRows by the default chart limit', async () => {
            const {registry, specs} = largeRegistry(6000);
            renderInHost(
                chatUiChartView({
                    request: {
                        type: 'chart',
                        artifactId: 'big',
                        registry,
                        view: {type: 'line', x: 'n', y: ['v']}
                    }
                })
            );

            expect(
                await screen.findByText('This result has 6,000 rows, and charts plot up to 5,000.')
            ).toBeTruthy();
            expect(specs).toHaveLength(0);
        });

        it('bounds a request with no maxRows by ChatUiChart.defaults.maxRows', async () => {
            ChatUiChart.defaults.maxRows = 2000;
            const {registry, specs} = largeRegistry(3000);
            renderInHost(
                chatUiChartView({
                    request: {
                        type: 'chart',
                        artifactId: 'big',
                        registry,
                        view: {type: 'line', x: 'n', y: ['v']}
                    }
                })
            );

            expect(
                await screen.findByText('This result has 3,000 rows, and charts plot up to 2,000.')
            ).toBeTruthy();
            expect(specs).toHaveLength(0);
        });

        it('switches the type in place, so that a zoom survives', async () => {
            const setSeries = vi.spyOn(ChartModel.prototype, 'setSeries'),
                setConfig = vi.spyOn(ChartModel.prototype, 'setHighchartsConfig');
            onTestFinished(() => {
                setSeries.mockRestore();
                setConfig.mockRestore();
            });
            renderInHost(chatUiChartView({request: chartRequest()}));
            await vi.waitFor(() => expect(setSeries.mock.lastCall?.[0]).toHaveLength(2));
            const configCalls = setConfig.mock.calls.length;

            fireEvent.click(screen.getByRole('radio', {name: 'Column'}));

            expect(setSeries.mock.lastCall[0].map(it => it.type)).toEqual(['column', 'column']);
            expect(setConfig.mock.calls).toHaveLength(configCalls);
            expect(new Set(setSeries.mock.contexts).size).toBe(1);
        });

        it('switches a bar chart to an upright line chart', async () => {
            const setConfig = vi.spyOn(ChartModel.prototype, 'setHighchartsConfig');
            onTestFinished(() => setConfig.mockRestore());
            const request = chartRequest();
            renderInHost(
                chatUiChartView({request: {...request, view: {...request.view, type: 'bar'}}})
            );
            await vi.waitFor(() => expect(setConfig.mock.lastCall?.[0].chart.inverted).toBe(true));

            fireEvent.click(screen.getByRole('radio', {name: 'Line'}));
            expect(setConfig.mock.lastCall[0].chart.inverted).toBeFalsy();
        });

        it('shows a legend for the slices of a pie, but not for a single line', async () => {
            const setConfig = vi.spyOn(ChartModel.prototype, 'setHighchartsConfig');
            onTestFinished(() => setConfig.mockRestore());
            const request = chartRequest(),
                renderType = async (type: 'pie' | 'line') => {
                    setConfig.mockClear();
                    const view = {type, x: 'day', y: ['daily']},
                        {unmount} = renderInHost(chatUiChartView({request: {...request, view}}));
                    await vi.waitFor(() =>
                        expect(setConfig.mock.lastCall?.[0].chart?.type).toBe(type)
                    );
                    unmount();
                    return setConfig.mock.lastCall[0].legend;
                };

            expect(await renderType('line')).toEqual({enabled: false});
            expect(await renderType('pie')).toEqual({enabled: true});
        });

        it('names columns with no label in its pickers as the axis titles do', () => {
            let impl: PlainObject = null;
            renderInHost(
                chatUiChartView({
                    modelRef: (m: HoistModel) => {
                        impl = m;
                    },
                    request: chartRequest()
                })
            );

            expect(impl.xOptions.map(it => it.label)).toEqual(['Day', 'Daily', 'Cum']);
            expect(impl.yOptions.map(it => it.label)).toEqual(['Daily', 'Cum']);
        });

        it('inverts the axes for a bar chart', async () => {
            const setConfig = vi.spyOn(ChartModel.prototype, 'setHighchartsConfig');
            onTestFinished(() => setConfig.mockRestore());
            renderInHost(chatUiChartView({request: chartRequest()}));
            await vi.waitFor(() => expect(setConfig.mock.lastCall?.[0].chart).toBeTruthy());

            fireEvent.click(screen.getByRole('radio', {name: 'Bar'}));
            expect(setConfig.mock.lastCall[0].chart.inverted).toBe(true);
        });
    });
});

//------------------
// Helpers
//------------------
const DEFAULTS = {...ChatUiChart.defaults};

function chartRequest(): ChatChartRequest {
    const registry = new ChatArtifactRegistry({
        artifacts: [
            {
                id: 'pnl',
                columns: [
                    {name: 'day', type: 'string'},
                    {name: 'daily', type: 'number'},
                    {name: 'cum', type: 'number'}
                ],
                rows: [
                    {day: 'Mon', daily: 1, cum: 1},
                    {day: 'Tue', daily: -2, cum: -1}
                ],
                totalRows: 2
            }
        ]
    });
    onTestFinished(() => registry.destroy());
    return {
        type: 'chart',
        artifactId: 'pnl',
        view: {type: 'line', x: 'day', y: ['daily', 'cum']},
        registry,
        title: 'P&L'
    };
}

function textRegistry(): ChatArtifactRegistry {
    const ret = new ChatArtifactRegistry({
        artifacts: [
            {
                id: 'traders',
                columns: [
                    {name: 'trader', type: 'string'},
                    {name: 'desk', type: 'string'}
                ],
                rows: [{trader: 'J. Ortega', desk: 'Rates'}],
                totalRows: 1
            }
        ]
    });
    onTestFinished(() => ret.destroy());
    return ret;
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

/** An artifact of `totalRows` rows from a data source, which records each load. */
function largeRegistry(totalRows: number) {
    const specs: ChatDataLoadSpec[] = [],
        columns: ChatDataColumn[] = [
            {name: 'n', type: 'integer'},
            {name: 'v', type: 'number'},
            {name: 'label', type: 'string'}
        ],
        registry = new ChatArtifactRegistry({
            dataSource: {
                loadAsync: async spec => {
                    specs.push(spec);
                    const rows = Array.from({length: spec.limit}, (_, idx) => ({
                        n: spec.offset + idx,
                        v: idx,
                        label: 'x'
                    }));
                    return {columns, rows, totalRows};
                }
            },
            artifacts: [{id: 'big', columns, totalRows}]
        });
    onTestFinished(() => registry.destroy());
    return {registry, specs};
}
