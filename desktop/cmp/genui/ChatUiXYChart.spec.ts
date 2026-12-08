import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import type {ReactElement} from 'react';
import {XYChartModel} from '@xh/hoist/cmp/chart';
import {fragment} from '@xh/hoist/cmp/layout';
import {hoistCmp, type HoistModel, type HoistProps, type PlainObject, uses} from '@xh/hoist/core';
import type {FormatRef} from '@xh/hoist/format';
import {reaction} from '@xh/hoist/mobx';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {ChatModel, ChatSidePanelModel, type ChatXYChartRequest} from '../../../core';
import {
    type ChatArtifact,
    ChatArtifactRegistry,
    type ChatDataLoadSpec,
    ChatDataLoadModel,
    ChatUiCatalog,
    toChatUiDocument
} from '../../../genui';
import {ScriptedChatTransport} from '../../../transport';
import {ChatUiChartCardModel} from './impl/ChatUiChartCard';
import {CHAT_UI_CHART_DEFAULTS} from './impl/ChatUiDefaults';
import {inferChartFrame} from './impl/ChatUiChartRows';
import type {ChatUiChartViewModel} from './impl/ChatUiExpandedChart';
import {getXYFrameFields, toXYChartSpec, validateXYChartProps} from './impl/ChatUiXYData';
import {chatUiTimeSeriesChartSpec} from './ChatUiTimeSeriesChart';
import {chatUiCategoryChartSpec} from './ChatUiCategoryChart';
import {chatUiXYChart, type ChatUiXYChartProps, chatUiXYChartSpec} from './ChatUiXYChart';
import {chatUiXYChartView} from './ChatUiXYChartView';

/**
 * The XY chart component: one point per row, one numeric column against another. Apps rely on the
 * model writing a small, positional set of props, on an artifact and inline rows drawing the same
 * chart, on rows that share an x staying separate points, and on a chart that cannot draw saying
 * why.
 */
describe('chatUiXYChartSpec', () => {
    beforeAll(() => initTestAppAsync());

    beforeEach(() => vi.stubGlobal('ResizeObserver', NoopResizeObserver));
    afterEach(() => vi.unstubAllGlobals());

    describe('props', () => {
        it('declares its props in positional order, with data as an id or rows', () => {
            const spec = chatUiXYChartSpec();

            expect(spec.name).toBe('xyChart');
            expect(spec.kitComponent).toBe('xyChart');
            expect(Object.keys(spec.props.properties)).toEqual([
                'data',
                'xField',
                'series',
                'title',
                'xAxis',
                'axes',
                'labelField',
                'valueLines',
                'xLines',
                'filter',
                'subtitle',
                'legend',
                'tooltip'
            ]);
            expect(spec.props.required).toEqual(['data', 'xField', 'series']);
            expect(Object.keys(spec.props.properties.series.items.anyOf[1].properties)).toEqual([
                'field',
                'name',
                'type',
                'splitBy',
                'sizeField',
                'axis',
                'color',
                'format',
                'showLabels',
                'marker',
                'dashStyle',
                'sizeFormat',
                'id',
                'lineWidth',
                'hidden',
                'linkedTo'
            ]);
            expect(spec.dataProps).toEqual([{name: 'data', consumer: 'chart', maxRows: 5000}]);
            expect(spec.rowProps).toEqual([{name: 'data', maxInlineRows: 5000}]);
            expect(spec.stateProps).toBeUndefined();
            expect(JSON.stringify(spec.props)).not.toContain('highchartsConfig');
        });

        it('tells the model when to use it, over a time series or category chart', () => {
            const {description} = chatUiXYChartSpec();

            expect(description).toContain('one numeric column against another');
            expect(description).toContain('Values over time belong in a time series chart');
            expect(description).toContain('one value per category in a category chart');
            expect(description).toContain(
                'A result by reference of more than 5,000 rows cannot be charted.'
            );
        });

        it('has a snake case tool, as its siblings do', () => {
            const toolNames = new ChatUiCatalog({
                components: [
                    chatUiTimeSeriesChartSpec(),
                    chatUiCategoryChartSpec(),
                    chatUiXYChartSpec()
                ]
            })
                .toToolSchemas()
                .map(it => it.name);

            expect(toolNames).toEqual([
                'show_time_series_chart',
                'show_category_chart',
                'show_xy_chart'
            ]);
        });

        it('checks what the schema cannot, before any data is at hand', () => {
            const base = {data: 'funds-1', xField: 'vol'};

            expect(
                validateXYChartProps({...base, series: [{field: 'ret', type: 'bubble'}]})
            ).toEqual(['series[0].sizeField: is required for a bubble']);
            expect(
                validateXYChartProps({...base, series: [{field: 'ret', splitBy: 'ret'}]})
            ).toEqual(["series[0].splitBy: must not be the series' own field"]);
            expect(
                validateXYChartProps({...base, series: [{field: 'ret', showLabels: true}]})
            ).toEqual(['series[0].showLabels: needs the chart to set labelField']);
            // A date format and a date line wait for the data, which says if the x axis is dates.
            expect(
                validateXYChartProps({
                    ...base,
                    series: ['ret'],
                    xAxis: {format: {name: 'date', fmt: 'MMM YYYY'}},
                    xLines: [{value: '2024-06-30'}]
                })
            ).toEqual([]);
            // So do the bounds of the x axis, which may be dates.
            expect(
                validateXYChartProps({
                    ...base,
                    series: ['ret'],
                    xAxis: {min: '2024-01-01', max: '2024-12-31T00:00:00'}
                })
            ).toEqual([]);
        });

        it('bounds the x axis with a number or a date, as its lines take', () => {
            const {xAxis, xLines} = chatUiXYChartSpec().props.properties;
            expect(xAxis.properties.min).toEqual(xLines.items.properties.value);
            expect(xAxis.properties.max).toEqual(xLines.items.properties.value);
            expect(xAxis.properties.min.anyOf).toHaveLength(2);
        });
    });

    describe('mapping', () => {
        it('maps shorthand series, and takes formats from the columns', () => {
            const frame = {
                    columns: [
                        {name: 'vol', type: 'number' as const, format: 'percent'},
                        {name: 'ret', type: 'number' as const, format: 'percent'}
                    ],
                    rows: [],
                    totalRows: 0
                },
                spec = toXYChartSpec({xField: 'vol', series: ['ret']}, {frame});

            expect(spec.series).toEqual([{id: 'ret', field: 'ret', format: 'percent'}]);
            expect(spec.xAxis).toEqual({format: 'percent'});
        });

        it('reads x, value and size columns as numbers, and keeps labels and splits as written', () => {
            const props = {
                    xField: 'vol',
                    labelField: 'fund',
                    series: [
                        {field: 'ret', type: 'bubble' as const, sizeField: 'aum', splitBy: 'code'}
                    ]
                },
                frame = inferChartFrame(
                    [{vol: '0.1', ret: '0.05', aum: '100', fund: '00123', code: '007'}],
                    getXYFrameFields(props)
                );

            expect(frame.columns).toEqual([
                {name: 'vol', type: 'number'},
                {name: 'ret', type: 'number'},
                {name: 'code', type: 'string'},
                {name: 'aum', type: 'number'},
                {name: 'fund', type: 'string'}
            ]);
            expect(frame.rows[0]).toMatchObject({fund: '00123', code: '007', aum: 100});
        });
    });

    describe('card', () => {
        it('draws one point per row, so rows that share an x stay apart', () => {
            const models = trackChartModels();
            renderInHost(chatUiXYChart(inlineProps()));

            const [model] = models();
            expect(model).toBeInstanceOf(XYChartModel);
            expect(model.store.count).toBe(FUND_ROWS.length);
            expect(
                screen.getByRole('img', {name: 'Funds: scatter chart of 1 series'})
            ).toBeTruthy();
            expect(screen.queryByText('Nothing to chart')).toBeNull();
        });

        it('names the chart by its type while it builds', () => {
            renderInHost(chatUiXYChart({...inlineProps(), title: undefined, isPartial: true}));
            expect(screen.getByRole('status').textContent).toContain('Building scatter chart…');
        });

        it('splits a series by a column, and sizes bubbles by a column', () => {
            const models = trackChartModels();
            renderInHost(
                chatUiXYChart({
                    ...inlineProps(),
                    series: [{field: 'ret', type: 'bubble', sizeField: 'aum', splitBy: 'strategy'}]
                })
            );

            const [model] = models();
            expect(model.resolvedSeries.map(it => it.name)).toEqual(['Macro', 'Equity']);
            expect(model.series[0]).toMatchObject({type: 'bubble', sizeField: 'aum'});
        });

        it('draws a date axis for an x column of dates', () => {
            const models = trackChartModels();
            renderInHost(
                chatUiXYChart({
                    title: 'Trades',
                    xField: 'date',
                    series: ['price'],
                    rows: [
                        {date: '2024-01-02', price: 10},
                        {date: '2024-01-02', price: 11}
                    ]
                })
            );

            const [model] = models();
            expect(model.store.getField('date').type).toBe('date');
            expect(model.store.count).toBe(2);
        });

        it('bounds a date axis with dates, and says why a date cannot bound a numeric axis', () => {
            const models = trackChartModels();
            renderInHost(
                chatUiXYChart({
                    title: 'Trades',
                    xField: 'date',
                    series: ['price'],
                    xAxis: {min: '2024-01-01'},
                    rows: [{date: '2024-01-02', price: 10}]
                })
            );
            expect(models()[0].xAxis.min).toBe('2024-01-01');

            renderInHost(chatUiXYChart({...inlineProps(), xAxis: {min: '2024-01-01'}}));
            expect(screen.getByText('Nothing to chart')).toBeTruthy();
            expect(screen.getByText(/xAxis\.min/)).toBeTruthy();
        });

        it('says there is nothing to chart, and why, for an x column that is not numeric', () => {
            renderInHost(chatUiXYChart({...inlineProps(), xField: 'fund'}));

            expect(screen.getByText('Nothing to chart')).toBeTruthy();
            expect(screen.getByText("xField: column 'fund' is not numeric or a date")).toBeTruthy();
        });

        it('says when a bubble size column is not numeric', () => {
            renderInHost(
                chatUiXYChart({
                    ...inlineProps(),
                    series: [{field: 'ret', type: 'bubble', sizeField: 'strategy'}]
                })
            );

            expect(
                screen.getByText("series[0].sizeField: column 'strategy' is not numeric")
            ).toBeTruthy();
        });

        it('says the data is not available for an artifact the chat does not hold', () => {
            const registry = fundRegistry();
            renderInHost(
                chatUiXYChart({
                    title: 'Funds',
                    xField: 'vol',
                    series: ['ret'],
                    load: loadFor(registry, 'nope'),
                    registry
                })
            );

            expect(screen.getByText('The data for this chart is not available.')).toBeTruthy();
        });

        it('says an artifact past its row limit is too large, and offers the table', () => {
            const registry = fundRegistry();
            renderInHost(
                chatUiXYChart({
                    title: 'Funds',
                    xField: 'vol',
                    series: ['ret'],
                    load: loadFor(registry, 'funds-1', {maxRows: 2}),
                    registry
                })
            );

            expect(
                screen.getByText(
                    `This result has ${FUND_ROWS.length} rows, and charts plot up to 2.`
                )
            ).toBeTruthy();
            expect(screen.getByRole('button', {name: 'Show as Table'})).toBeTruthy();
        });

        it('loads only the columns it plots, from a catalog, and draws them', async () => {
            const specs: ChatDataLoadSpec[] = [],
                artifact = {...fundRegistry().get('funds-1'), rows: undefined},
                registry = new ChatArtifactRegistry({
                    dataSource: {
                        loadAsync: async spec => {
                            specs.push(spec);
                            return {columns: artifact.columns, rows: FUND_ROWS, totalRows: 0};
                        }
                    },
                    artifacts: [artifact]
                }),
                catalog = new ChatUiCatalog({
                    components: [chatUiXYChartSpec()],
                    artifacts: () => registry
                }),
                models = trackChartModels();
            onTestFinished(() => registry.destroy());
            renderInHost(
                fragment(
                    catalog.renderDocument(
                        toChatUiDocument('xyChart', {
                            title: 'Funds',
                            data: 'funds-1',
                            xField: 'vol',
                            series: [{field: 'ret', type: 'bubble', sizeField: 'aum'}],
                            labelField: 'fund'
                        }),
                        {
                            chatModel: null,
                            messageId: 'm1',
                            part: {type: 'data', id: 'd1', dataType: 'xh.chat.ui', data: null},
                            isPartial: false
                        }
                    )
                )
            );

            await vi.waitFor(() => expect(models()).toHaveLength(1));
            expect(specs).toMatchObject([
                {columns: ['fund', 'vol', 'ret', 'aum'], offset: 0, limit: FUND_ROWS.length}
            ]);
        });

        it('opens the full chart in a dialog where the chat has no side panel', async () => {
            renderInHost(chatUiXYChart(inlineProps()));
            fireEvent.click(screen.getByRole('button', {name: 'Expand Funds'}));
            await waitFor(() =>
                expect(
                    document.querySelector('.xh-chat-ui-expand-dialog .xh-chat-ui-xy-chart-view')
                ).toBeTruthy()
            );
        });
    });

    describe("the app's config and the model's settings", () => {
        it("passes the model's series and chart settings through, as Hoist names them", () => {
            const props = {
                xField: 'vol',
                series: [
                    {field: 'ret', id: 'r', marker: {symbol: 'diamond' as const, radius: 6}},
                    {field: 'aum', type: 'line' as const, linkedTo: 'r', dashStyle: 'dot' as const},
                    {field: 'ret', type: 'spline' as const, hidden: true, lineWidth: 2}
                ],
                legend: {enabled: false},
                tooltip: {enabled: false}
            };
            expect(toXYChartSpec(props)).toMatchObject({
                legend: {enabled: false},
                tooltip: {enabled: false},
                series: [
                    {id: 'r', marker: {symbol: 'diamond', radius: 6}},
                    {id: 'aum', type: 'line', linkedTo: 'r', dashStyle: 'dot'},
                    {id: 'ret', type: 'spline', hidden: true, lineWidth: 2}
                ]
            });
            expect(validateXYChartProps({data: 'funds-1', ...props})).toEqual([]);
        });

        it("shows the model's legend where it gives a position", () => {
            const props = {xField: 'vol', series: ['ret'], legend: {position: 'right' as const}};
            expect(toXYChartSpec(props).legend).toEqual({position: 'right', enabled: true});
        });

        it("applies the app's config under the props, in the card and expanded", async () => {
            const tiers: string[] = [];
            setDefault('xyChartConfig', ({tier}) => {
                tiers.push(tier);
                return {
                    legend: {position: 'right'},
                    seriesDefaults: {marker: {radius: 2}},
                    xAxis: {title: 'Volatility'}
                };
            });
            const models = trackChartModels();
            renderInHost(chatUiXYChart({...inlineProps(), xAxis: {title: 'Vol'}}));
            const [card] = models();
            expect(card.legend).toEqual({position: 'right'});
            expect(card.xAxis).toMatchObject({title: 'Vol'});
            expect(card.seriesDefaults).toMatchObject({marker: {radius: 2}});

            const {modelRef, built} = trackViewChartModels();
            renderInHost(
                chatUiXYChartView({
                    modelRef,
                    request: {
                        type: 'xyChart',
                        artifactId: 'funds-1',
                        registry: fundRegistry(),
                        props: {xField: 'vol', series: ['ret']}
                    }
                })
            );
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            expect(built[0].xAxis).toMatchObject({title: 'Volatility'});
            expect(tiers).toEqual(expect.arrayContaining(['card', 'expanded']));
        });
    });

    describe('expanded view', () => {
        it('opens in the side panel', () => {
            const panel = new ChatSidePanelModel();
            onTestFinished(() => panel.destroy());
            expect(
                panel.canRender({
                    type: 'xyChart',
                    artifactId: 'funds-1',
                    registry: fundRegistry(),
                    props: {}
                })
            ).toBe(true);
        });

        it('loads the artifact, with the formats of its columns', async () => {
            const registry = fundRegistry({ret: 'percent'}),
                {modelRef, built} = trackViewChartModels();
            renderInHost(
                chatUiXYChartView({
                    modelRef,
                    request: {
                        type: 'xyChart',
                        artifactId: 'funds-1',
                        registry,
                        title: 'Funds',
                        props: {xField: 'vol', series: ['ret'], labelField: 'fund'}
                    }
                })
            );

            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            expect(built[0].store.count).toBe(FUND_ROWS.length);
            expect(built[0].series[0].format).toBe('percent');
            expect(built[0].labelField).toBe('fund');
            expect(
                screen.getByRole('img', {name: 'Funds: scatter chart of 1 series'})
            ).toBeTruthy();
        });
    });
});

//------------------
// Helpers
//------------------
const FUND_ROWS = [
    {fund: 'Alpha', strategy: 'Macro', vol: 0.1, ret: 0.05, aum: 100},
    {fund: 'Beta', strategy: 'Equity', vol: 0.1, ret: 0.07, aum: 250},
    {fund: 'Gamma', strategy: 'Macro', vol: 0.2, ret: 0.09, aum: 80}
];

// Set an app-wide chart default for one test.
function setDefault<K extends keyof typeof CHAT_UI_CHART_DEFAULTS>(
    key: K,
    value: (typeof CHAT_UI_CHART_DEFAULTS)[K]
) {
    const was = CHAT_UI_CHART_DEFAULTS[key];
    CHAT_UI_CHART_DEFAULTS[key] = value;
    onTestFinished(() => {
        CHAT_UI_CHART_DEFAULTS[key] = was;
    });
}

function inlineProps(): ChatUiXYChartProps {
    return {title: 'Funds', xField: 'vol', series: ['ret'], labelField: 'fund', rows: FUND_ROWS};
}

function fundRegistry(formats: Record<string, FormatRef> = {}): ChatArtifactRegistry {
    const artifact: ChatArtifact = {
            id: 'funds-1',
            columns: [
                {name: 'fund', type: 'string'},
                {name: 'strategy', type: 'string'},
                {name: 'vol', type: 'number'},
                {name: 'ret', type: 'number', format: formats.ret},
                {name: 'aum', type: 'number'}
            ],
            rows: FUND_ROWS,
            totalRows: FUND_ROWS.length
        },
        ret = new ChatArtifactRegistry({artifacts: [artifact]});
    onTestFinished(() => ret.destroy());
    return ret;
}

// The chart model of each chart card rendered from here on, in the order rendered.
function trackChartModels(): () => XYChartModel[] {
    const onLinked = vi.spyOn(ChatUiChartCardModel.prototype, 'onLinked');
    onTestFinished(() => onLinked.mockRestore());
    return () =>
        (onLinked.mock.contexts as ChatUiChartCardModel<XYChartModel>[]).map(it => it.chartModel);
}

// The chart models that an expanded chart builds, in the order built.
function trackViewChartModels(): {
    modelRef: (model: HoistModel) => void;
    built: XYChartModel[];
} {
    const built: XYChartModel[] = [];
    return {
        built,
        modelRef: model => {
            if (!model) return;
            const view = model as ChatUiChartViewModel<XYChartModel, ChatXYChartRequest>,
                dispose = reaction(
                    () => view.chartModel,
                    it => {
                        if (it) built.push(it);
                    },
                    {fireImmediately: true}
                );
            onTestFinished(dispose);
        }
    };
}

/** A chart's load of an artifact, as the spec's render takes it with `useChatDataLoad()`. */
function loadFor(
    registry: ChatArtifactRegistry,
    artifactId: string,
    opts: {maxRows?: number; view?: PlainObject} = {}
): ChatDataLoadModel {
    const ret = new ChatDataLoadModel();
    onTestFinished(() => ret.destroy());
    ret.configure({
        registry,
        artifactId,
        consumer: 'chart',
        maxRows: opts.maxRows ?? 5000,
        view: opts.view ?? {},
        isComplete: true,
        isStreaming: false
    });
    ret.noteMounted();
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

function renderInHost(content: ReactElement) {
    const model = new ChatModel({transport: new ScriptedChatTransport()});
    onTestFinished(() => model.destroy());
    return render(chatHost({model, children: content}));
}
