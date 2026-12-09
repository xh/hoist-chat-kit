import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import type {ReactElement} from 'react';
import type {TimeSeriesChartModel} from '@xh/hoist/cmp/chart';
import {div, fragment} from '@xh/hoist/cmp/layout';
import {hoistCmp, type HoistProps, type PlainObject, type HoistModel, uses} from '@xh/hoist/core';
import {reaction} from '@xh/hoist/mobx';
import {initTestAppAsync} from '@xh/hoist/test-support';
import type {FormatRef} from '@xh/hoist/format';
import {LocalDate} from '@xh/hoist/utils/datetime';
import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    onTestFinished,
    vi
} from 'vitest';
import {ChatModel, ChatSidePanelModel, type ChatTimeSeriesChartRequest} from '../../../core';
import {
    CHAT_DATA_ROW_ID,
    ChatArtifactRegistry,
    type ChatArtifact,
    type ChatDataColumn,
    type ChatDataFrame,
    ChatDataLoadModel,
    ChatUiCatalog,
    type ChatUiDocumentContext,
    type ChatUiDocumentSegment
} from '../../../genui';
import {openUiLangFormat} from '../../../genui/openui';
import {ScriptedChatTransport, textEvents} from '../../../transport';
import {
    filterChartFrame,
    findDateValueProblems,
    inferChartFrame,
    toChartStoreConfig,
    toEpochFrame
} from './impl/ChatUiChartRows';
import {
    fromHoistRange,
    getRangePresets,
    getTimeSeriesKitDefaults,
    getTimeSeriesFrameFields,
    toHoistRange,
    toRebase,
    toSeriesSpecs,
    toTimeSeriesSpec,
    validateTimeSeriesChartProps
} from './impl/ChatUiTimeSeriesData';
import {validateTimeSeriesChartSpec} from '@xh/hoist/cmp/chart/impl/TimeSeriesChartSpec';
import {ChatUiChartCardModel} from './impl/ChatUiChartCard';
import {CHAT_UI_CHART_DEFAULTS} from './impl/ChatUiDefaults';
import type {ChatUiChartConfigContext} from './Types';
import type {ChatUiChartViewModel} from './impl/ChatUiExpandedChart';
import {chatUiStackSpec} from './ChatUiStack';
import {chatUiTimeSeriesChartView} from './ChatUiTimeSeriesChartView';
import {
    chatUiTimeSeriesChart,
    type ChatUiTimeSeriesChartProps,
    chatUiTimeSeriesChartSpec
} from './ChatUiTimeSeriesChart';

/**
 * The time series chart component. Apps rely on the model writing a small, positional set of
 * props, on an artifact and inline rows drawing the same chart, on checks the model can act on,
 * on a user's zoom and rebase reaching the props, and on a chart that cannot draw saying why.
 */
describe('chatUiTimeSeriesChartSpec', () => {
    beforeAll(() => initTestAppAsync());

    beforeEach(() => vi.stubGlobal('ResizeObserver', NoopResizeObserver));
    afterEach(() => vi.unstubAllGlobals());

    describe('props', () => {
        it('declares its props in positional order, with data as an id or rows', () => {
            const spec = chatUiTimeSeriesChartSpec();

            expect(spec.name).toBe('timeSeriesChart');
            expect(Object.keys(spec.props.properties)).toEqual([
                'data',
                'timeField',
                'series',
                'title',
                'range',
                'rebase',
                'panes',
                'axes',
                'valueLines',
                'timeBands',
                'timeMarkers',
                'filter',
                'timeFormat',
                'timeAxisFormat',
                'subtitle',
                'showNavigator',
                'rangePresets',
                'rebaseFrom',
                'collapseGaps',
                'legend',
                'tooltip',
                'crosshair',
                'showRebaseSwitch'
            ]);
            expect(spec.props.properties.subtitle).toMatchObject({type: 'string', maxLength: 160});
            expect(spec.props.required).toEqual(['data', 'timeField', 'series']);
            expect(spec.dataProps).toEqual([{name: 'data', consumer: 'chart', maxRows: 5000}]);
            expect(spec.description).toContain(
                'A result by reference of more than 5,000 rows cannot be charted.'
            );
            expect(spec.rowProps).toEqual([{name: 'data', maxInlineRows: 5000}]);
            expect(spec.stateProps).toEqual(['range', 'rebase']);
            expect(JSON.stringify(spec.props)).not.toContain('highchartsConfig');
            expect(Object.keys(spec.props.properties.axes.items.properties)).toEqual([
                'id',
                'pane',
                'side',
                'title',
                'format',
                'min',
                'max',
                'type'
            ]);
        });

        it('takes an artifact id or rows in data, up to its row cap', () => {
            const catalog = createCatalog({maxRows: 10}),
                base = {timeField: 'date', series: ['nav']};

            expect(catalog.validate('timeSeriesChart', {...base, data: 'nav-1'})).toEqual([]);
            expect(catalog.validate('timeSeriesChart', {...base, data: rows(10)})).toEqual([]);
            expect(catalog.validate('timeSeriesChart', {...base, data: rows(11)})).toEqual([
                'data: expected at most 10 items inline, got 11 - pass large data by reference'
            ]);
        });

        it('refuses rows inline with more distinct fields than the chart reads', () => {
            const catalog = createCatalog(),
                wide = [Object.fromEntries(Array.from({length: 51}, (_, idx) => [`f${idx}`, idx]))];

            expect(
                catalog.validate('timeSeriesChart', {data: wide, timeField: 'f0', series: ['f1']})
            ).toEqual([
                'data: rows hold more than 50 distinct fields - pass only the fields the chart uses'
            ]);
        });

        it('takes a series color from a pattern, and colorBy sign', () => {
            const catalog = createCatalog(),
                base = {data: 'pnl-1', timeField: 'date'};

            expect(
                catalog.validate('timeSeriesChart', {
                    ...base,
                    series: [{field: 'pnl', type: 'column', colorBy: 'sign', color: 'series10'}]
                })
            ).toEqual([]);
            expect(
                catalog.validate('timeSeriesChart', {
                    ...base,
                    series: [{field: 'pnl', color: 'red'}]
                })
            ).toHaveLength(1);
        });

        it('keeps Query() wording, component names and row caps for queries out of the tool and document modes', () => {
            const catalog = new ChatUiCatalog({
                components: [chatUiStackSpec(), chatUiTimeSeriesChartSpec()],
                modes: ['tools', 'document']
            });
            const text = JSON.stringify(catalog.toToolSchemas()) + catalog.toPrompt();

            expect(text).not.toMatch(/Query|5000|`chart`|categoryChart/);
            expect(text).toContain('write out at most 500 items in any list');
        });

        it('states its own row cap in OpenUI, for the rows of a query result', () => {
            const catalog = new ChatUiCatalog({
                components: [chatUiStackSpec(), chatUiTimeSeriesChartSpec()],
                textFormats: [openUiLangFormat({root: 'stack', queryTools: ['get_nav']})],
                modes: ['openui']
            });

            expect(catalog.toPrompt()).toContain(
                'The data argument of TimeSeriesChart holds at most 5000 items.'
            );
        });

        it('checks what the schema cannot, before any data is at hand', () => {
            const catalog = createCatalog(),
                base = {data: 'nav-1', timeField: 'date'};

            expect(
                catalog.validate('timeSeriesChart', {
                    ...base,
                    series: [
                        {field: 'nav', splitBy: 'nav'},
                        {field: 'px', pane: 'lower'}
                    ],
                    range: {start: '2024-06-01', end: '2024-01-01'},
                    timeBands: [{from: '2024-03-01', to: '2024-02-01'}]
                })
            ).toEqual([
                "series[0].splitBy: must not be the series' own field",
                'range: ends before it starts',
                'timeBands[0]: ends before it starts',
                "series[1].pane: unknown pane 'lower'"
            ]);
            expect(catalog.validate('timeSeriesChart', {...base, series: ['nav']})).toEqual([]);
            // The schema refuses a range the model writes that is not one.
            expect(
                catalog.validate('timeSeriesChart', {...base, series: ['nav'], range: 'max'})
            ).not.toEqual([]);
        });
    });

    describe('mapping to a Hoist spec', () => {
        it('maps shorthand series, and gives each a unique id', () => {
            expect(
                toSeriesSpecs([
                    'nav',
                    {field: 'nav', name: 'NAV', dashStyle: 'dot'},
                    {field: 'px', splitBy: 'symbol', color: 'series3'},
                    {field: 'volume', type: 'column', excludeFromRebase: true},
                    {field: 'pnl', type: 'column', colorBy: 'sign'}
                ])
            ).toEqual([
                {id: 'nav', field: 'nav'},
                {id: 'nav-2', field: 'nav', name: 'NAV', dashStyle: 'dot'},
                {
                    id: 'px-symbol',
                    field: 'px',
                    splitBy: 'symbol',
                    color: 'series3'
                },
                {id: 'volume', field: 'volume', type: 'column', excludeFromRebase: true},
                {id: 'pnl', field: 'pnl', type: 'column', colorBy: 'sign'}
            ]);
        });

        it('maps range tokens and windows, and back', () => {
            expect(toHoistRange('1y')).toEqual({kind: 'relative', count: 1, unit: 'years'});
            expect(toHoistRange('ytd')).toBe('ytd');
            expect(toHoistRange({start: '2024-01-01', end: '2024-06-30'})).toEqual({
                kind: 'custom',
                start: '2024-01-01',
                end: '2024-06-30'
            });
            expect(toHoistRange({start: '2024-01-02T09:30', end: '2024-01-02T16:00'})).toEqual({
                kind: 'window',
                start: '2024-01-02T09:30',
                end: '2024-01-02T16:00'
            });

            expect(fromHoistRange({kind: 'relative', count: 3, unit: 'months'})).toBe('3m');
            expect(
                fromHoistRange({kind: 'custom', start: '2024-01-01', end: '2024-02-01'})
            ).toEqual({start: '2024-01-01', end: '2024-02-01'});
            expect(fromHoistRange(null)).toBe('all');
        });

        it('reads a range or rebase that is not one as none, as a bound prop may hold any value', () => {
            expect(toHoistRange('bogus')).toBeNull();
            expect(toHoistRange('toString')).toBeNull();
            expect(toHoistRange(42 as any)).toBeNull();
            expect(toHoistRange({start: 'soon', end: 'later'})).toBeNull();
            expect(toRebase('xyz')).toBeNull();
            expect(toRebase('index100')).toBe('index100');
        });

        it('maps only what the props set, with the kit choosing the navigator per tier', () => {
            const props = {timeField: 'date', series: ['nav'], range: '1y'};

            expect(toTimeSeriesSpec(props)).toEqual({
                timeField: 'date',
                series: [{id: 'nav', field: 'nav'}],
                range: {kind: 'relative', count: 1, unit: 'years'}
            });
            expect(getTimeSeriesKitDefaults('card', null, 'date')).toEqual({});
            expect(getTimeSeriesKitDefaults('expanded', null, 'date')).toEqual({
                showNavigator: true,
                rangePresets: getRangePresets(null, 'date').map(it => toHoistRange(it))
            });
        });

        it('takes pane sizes as relative heights, so percentages work as well', () => {
            const props = (sizes: number[]) => ({
                data: 'nav-1',
                timeField: 'date',
                series: ['nav', {field: 'vol', pane: 'vol'}],
                panes: [
                    {id: 'main', size: sizes[0]},
                    {id: 'vol', size: sizes[1]}
                ]
            });
            const catalog = createCatalog();
            expect(catalog.validate('timeSeriesChart', props([55, 45]))).toEqual([]);
            expect(catalog.validate('timeSeriesChart', props([3, 1]))).toEqual([]);
            expect(catalog.validate('timeSeriesChart', props([150, 1]))).toEqual([
                'panes[0].size: expected at most 100, got 150'
            ]);
        });

        it("passes the model's settings for Hoist's chart through, as Hoist names them", () => {
            const props = {
                timeField: 'date',
                series: [
                    {field: 'close', id: 'px', lineWidth: 3},
                    {field: 'volume', linkedTo: 'px', hidden: true, pane: 'vol'}
                ],
                panes: [{id: 'main'}, {id: 'vol'}],
                showNavigator: true,
                rangePresets: ['ytd', '1y', 'all'],
                rebaseFrom: '2024-01-02',
                collapseGaps: false,
                legend: {enabled: false},
                tooltip: {mode: 'single' as const},
                crosshair: {enabled: false}
            };

            expect(toTimeSeriesSpec(props)).toMatchObject({
                series: [
                    {id: 'px', field: 'close', lineWidth: 3},
                    {id: 'volume', field: 'volume', linkedTo: 'px', hidden: true, pane: 'vol'}
                ],
                showNavigator: true,
                rangePresets: ['ytd', {kind: 'relative', count: 1, unit: 'years'}, 'all'],
                rebaseFrom: '2024-01-02',
                collapseGaps: false,
                legend: {enabled: false},
                tooltip: {mode: 'single'},
                crosshair: {enabled: false}
            });
            expect(validateTimeSeriesChartProps({data: 'nav-1', ...props})).toEqual([]);
            expect(toTimeSeriesSpec({...props, rangePresets: []}).rangePresets).toEqual([]);
            expect(toTimeSeriesSpec({...props, showNavigator: false}).showNavigator).toBe(false);
        });

        it('offers only the range buttons that the span of the data fills', () => {
            const frame = (days: number) => ({
                columns: [{name: 'date', type: 'date' as const}],
                rows: [{date: 1e12}, {date: 1e12 + days * 24 * 60 * 60 * 1000}],
                totalRows: 2
            });

            expect(getRangePresets(frame(3), 'date')).toEqual(['ytd', 'all']);
            expect(getRangePresets(frame(2 * 365), 'date')).toEqual([
                '1m',
                '3m',
                '6m',
                'ytd',
                '1y',
                'all'
            ]);
            expect(getRangePresets(null, 'date')).toHaveLength(8);
            expect(
                getRangePresets(
                    {columns: [{name: 'date', type: 'date'}], rows: [{date: 1e12}], totalRows: 1},
                    'date'
                )
            ).toEqual(['ytd', 'all']);
        });

        it('passes the format of each axis and series to Hoist as is', () => {
            const thousands: FormatRef = {name: 'thousands', precision: 1, label: true},
                spec = toTimeSeriesSpec({
                    timeField: 'd',
                    series: ['px', {field: 'vol', pane: 'volume', format: 'quantity'}],
                    panes: [{id: 'price'}, {id: 'volume'}],
                    axes: [
                        {id: 'px', pane: 'price', format: {name: 'price', prefix: '$'}},
                        {id: 'vol', pane: 'volume', format: thousands}
                    ]
                });

            expect(spec.axes).toEqual([
                {id: 'px', pane: 'price', format: {name: 'price', prefix: '$'}},
                {id: 'vol', pane: 'volume', format: thousands}
            ]);
            expect(spec.series[1]).toMatchObject({field: 'vol', format: 'quantity'});
            expect(toTimeSeriesSpec({timeField: 'd', series: ['v']}).axes).toBeUndefined();
        });

        it('passes the date formats of the tooltip and the time axis to Hoist as is', () => {
            const base = {timeField: 'd', series: ['v']},
                spec = toTimeSeriesSpec({
                    ...base,
                    timeFormat: {name: 'date', fmt: 'D MMM YYYY'},
                    timeAxisFormat: 'compactDate'
                });

            expect(spec.timeFormat).toEqual({name: 'date', fmt: 'D MMM YYYY'});
            expect(spec.timeAxisFormat).toBe('compactDate');
            expect(toTimeSeriesSpec(base)).not.toHaveProperty('timeFormat');
            expect(toTimeSeriesSpec(base)).not.toHaveProperty('timeAxisFormat');
        });

        it('takes the formats of the series and the time from their columns, if valid', () => {
            const columns: ChatDataColumn[] = [
                    {name: 'date', type: 'date', format: {name: 'date', fmt: 'MMM D'}},
                    {name: 'nav', type: 'number', format: {name: 'number', prefix: '$'}},
                    {name: 'vol', type: 'number', format: 'date'},
                    {name: 'px', type: 'number', format: 'price'}
                ],
                spec = toTimeSeriesSpec(
                    {timeField: 'date', series: ['nav', 'vol', {field: 'px', format: 'quantity'}]},
                    {columns}
                );

            // A column format that is not valid for numbers is ignored.
            expect(spec.series.map(it => it.format)).toEqual([
                {name: 'number', prefix: '$'},
                undefined,
                'quantity'
            ]);
            expect(spec.timeFormat).toEqual({name: 'date', fmt: 'MMM D'});
            // The time axis keeps Hoist's labels, which change with the zoom level.
            expect(spec).not.toHaveProperty('timeAxisFormat');

            // The model's formats win: a series with none takes its axis' format, not its column's.
            const own = toTimeSeriesSpec(
                {
                    timeField: 'date',
                    series: ['nav', {field: 'px', pane: 'lower'}],
                    panes: [{id: 'main'}, {id: 'lower'}],
                    axes: [{id: 'main', format: 'millions'}],
                    timeFormat: 'dateTime'
                },
                {columns}
            );
            expect(own.timeFormat).toBe('dateTime');
            expect(own.series.map(it => it.format)).toEqual([undefined, 'price']);
            expect(
                toTimeSeriesSpec({timeField: 'date', series: ['nav']}).series[0].format
            ).toBeUndefined();
        });

        it("reports a time format that is not a valid date format, with Hoist's check", () => {
            const errors = validateTimeSeriesChartProps({
                data: [{d: '2024-01-02', v: 1}],
                timeField: 'd',
                series: ['v'],
                timeFormat: 'percent',
                timeAxisFormat: {name: 'date', fmt: 5 as any}
            });
            expect(errors.join('\n')).toContain("timeFormat: 'percent' is not a date format");
            expect(errors.join('\n')).toContain('timeAxisFormat.fmt');
        });

        it("reports a format that is not a valid number format, with Hoist's check", () => {
            const errors = validateTimeSeriesChartProps({
                data: [{d: '2024-01-02', v: 1}],
                timeField: 'd',
                series: [{field: 'v', format: {name: 'number', precision: 13 as any}}],
                axes: [{id: 'main', format: 'dateTime'}]
            });
            expect(errors.join('\n')).toContain(
                "axes[0].format: 'dateTime' is not a number format"
            );
            expect(errors.join('\n')).toContain('series[0].format.precision');
        });
    });

    describe('data', () => {
        it('infers dates, date-times and numbers in rows passed inline', () => {
            const frame = inferChartFrame(
                [
                    {day: '2024-01-02', at: '2024-01-02T09:30:00', px: '101.5', ms: 1704186000000},
                    {day: '2024-01-03', at: '2024-01-03T09:30:00', px: 102, ms: 1704272400000}
                ],
                {numberFields: ['px'], dateFields: ['day', 'at'], epochField: 'ms'}
            );

            expect(frame.columns).toEqual([
                {name: 'day', type: 'date'},
                {name: 'at', type: 'datetime'},
                {name: 'px', type: 'number'},
                {name: 'ms', type: 'datetime'}
            ]);
            expect(frame.rows[0]).toMatchObject({
                day: LocalDate.get('2024-01-02').timestamp,
                at: Date.parse('2024-01-02T09:30:00'),
                px: 101.5,
                ms: 1704186000000
            });
        });

        it('builds the frame of inline rows from only the fields the chart reads', () => {
            const frame = inferChartFrame(
                [{date: '2024-01-02', nav: 1, note: 'x', extra: 2}],
                getTimeSeriesFrameFields({
                    timeField: 'date',
                    series: ['nav'],
                    filter: [{field: 'nav', op: 'notNull'}]
                })
            );

            expect(frame.columns.map(it => it.name)).toEqual(['date', 'nav']);
            expect(Object.keys(frame.rows[0])).toEqual([CHAT_DATA_ROW_ID, 'date', 'nav']);
        });

        it('names a column with a date that cannot be read', () => {
            const rows = [{date: '2024-02-29'}, {date: '2024-02-30'}];

            expect(
                findDateValueProblems(rows, inferChartFrame(rows, {epochField: 'date'}))
            ).toEqual(["column 'date' holds an invalid date, such as '2024-02-30'"]);
        });

        it('draws the same store from an artifact and from the same rows inline', async () => {
            const registry = navRegistry(),
                fromArtifact = wholeFrame(registry, 'nav-1'),
                fromRows = inferChartFrame(
                    NAV_ROWS.map(it => ({...it, date: LocalDate.from(it.date).isoString})),
                    {epochField: 'date'}
                );

            expect(toChartStoreConfig(fromRows)).toEqual(toChartStoreConfig(fromArtifact));
        });
    });

    describe('card', () => {
        it("shows a subtitle in Hoist's chart, in the card and when expanded", async () => {
            const models = trackChartModels();
            renderInHost(chatUiTimeSeriesChart({...inlineProps(), subtitle: 'Net of fees'}));
            expect(models()[0].subtitle).toBe('Net of fees');
            expect(
                toTimeSeriesSpec({timeField: 'date', series: ['nav'], subtitle: 'Net'}).subtitle
            ).toBe('Net');

            const {modelRef, built} = trackViewChartModels();
            render(
                chatUiTimeSeriesChartView({
                    modelRef,
                    request: {
                        type: 'timeSeriesChart',
                        artifactId: 'nav-1',
                        registry: navRegistry(),
                        title: 'NAV',
                        props: {timeField: 'date', series: ['nav'], subtitle: 'Net of fees'}
                    }
                })
            );
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            expect(built[0].subtitle).toBe('Net of fees');
        });

        it('renders a time series chart, named for screen readers', () => {
            renderInHost(chatUiTimeSeriesChart(inlineProps()));

            expect(
                screen.getByRole('img', {name: 'NAV: time series chart of 1 series'})
            ).toBeTruthy();
        });

        it('says there is nothing to chart, and why, for a column the rows lack', () => {
            renderInHost(chatUiTimeSeriesChart({...inlineProps(), series: ['navv']}));

            expect(screen.getByText('Nothing to chart')).toBeTruthy();
            expect(screen.getByText("series[0]: unknown column 'navv'")).toBeTruthy();
            expect(screen.getByRole('button', {name: 'Show as Table'})).toBeTruthy();
        });

        it('says when the time column holds no dates, and when there are no rows', () => {
            const {unmount} = renderInHost(
                chatUiTimeSeriesChart({...inlineProps(), timeField: 'nav'})
            );
            expect(screen.getByText("timeField: column 'nav' is not a date")).toBeTruthy();
            unmount();

            renderInHost(chatUiTimeSeriesChart({...inlineProps(), rows: []}));
            expect(screen.getByText('No rows to chart')).toBeTruthy();
        });

        it('keeps split values as written, such as a code with leading zeros', () => {
            const models = trackChartModels();
            renderInHost(
                chatUiTimeSeriesChart({
                    ...inlineProps(),
                    series: [{field: 'nav', splitBy: 'fund'}],
                    rows: [
                        {date: '2024-01-02', fund: '007', nav: '1.5'},
                        {date: '2024-01-02', fund: '1e3', nav: 2}
                    ]
                })
            );
            const model = models()[0];

            expect(model.resolvedSeries.map(it => it.id)).toEqual(['nav-fund|007', 'nav-fund|1e3']);
            expect(model.store.records.map(it => it.data.nav)).toEqual([1.5, 2]);
        });

        it('says when rows repeat a time of a series, for each split value', () => {
            const twice = [...inlineProps().rows, {date: '2024-01-03', nav: 1}],
                {unmount} = renderInHost(chatUiTimeSeriesChart({...inlineProps(), rows: twice}));
            expect(
                screen.getByText(
                    "series[0]: rows repeat time '2024-01-03' - aggregate them first, or set splitBy"
                )
            ).toBeTruthy();
            unmount();

            renderInHost(
                chatUiTimeSeriesChart({
                    ...inlineProps(),
                    series: [{field: 'nav', splitBy: 'fund'}],
                    rows: [
                        {date: '2024-01-02', fund: 'A', nav: 1},
                        {date: '2024-01-02', fund: 'B', nav: 2},
                        {date: '2024-01-02', fund: 'B', nav: 3}
                    ]
                })
            );
            expect(
                screen.getByText(
                    "series[0]: rows repeat time '2024-01-02' for fund 'B' - aggregate them first"
                )
            ).toBeTruthy();
        });

        it('notes split values past the limit, which it does not draw', () => {
            const manyFunds = Array.from({length: 22}, (_, idx) => ({
                date: '2024-01-02',
                fund: `F${idx}`,
                nav: idx
            }));
            renderInHost(
                chatUiTimeSeriesChart({
                    ...inlineProps(),
                    series: [{field: 'nav', splitBy: 'fund'}],
                    rows: manyFunds
                })
            );

            expect(screen.getByText('fund has 22 values - showing the first 20')).toBeTruthy();
        });

        it('says an artifact past its row limit is too large, and offers the table', () => {
            const registry = navRegistry();
            renderInHost(
                chatUiTimeSeriesChart({
                    title: 'NAV',
                    timeField: 'date',
                    series: ['nav'],
                    load: loadFor(registry, 'nav-1', {maxRows: 2}),
                    registry
                })
            );

            expect(
                screen.getByText(
                    `This result has ${NAV_ROWS.length} rows, and charts plot up to 2.`
                )
            ).toBeTruthy();
            expect(screen.getByRole('button', {name: 'Show as Table'})).toBeTruthy();
        });

        it("writes the user's range and rebase back to its props, and applies new ones", () => {
            const onPropChange = vi.fn(),
                models = trackChartModels();
            const {rerender} = renderInHost(
                    chatUiTimeSeriesChart({...inlineProps(), range: '1y', onPropChange})
                ),
                model = models()[0];

            expect(model.range).toEqual({kind: 'relative', count: 1, unit: 'years'});
            expect(onPropChange).not.toHaveBeenCalled();

            model.setRange({kind: 'custom', start: '2024-01-03', end: '2024-01-04'});
            expect(onPropChange).toHaveBeenLastCalledWith('range', {
                start: '2024-01-03',
                end: '2024-01-04'
            });
            model.setRebase('percent');
            expect(onPropChange).toHaveBeenLastCalledWith('rebase', 'percent');

            rerender(
                inHost(
                    chatUiTimeSeriesChart({
                        ...inlineProps(),
                        range: 'ytd',
                        rebase: 'index100',
                        onPropChange
                    })
                )
            );
            expect(model.range).toBe('ytd');
            expect(model.rebase).toBe('index100');
        });

        it('keeps its chart for new rows of the same columns, as from a Query that runs again', () => {
            const models = trackChartModels();
            const {rerender} = renderInHost(chatUiTimeSeriesChart({...inlineProps(), range: '1y'})),
                model = models()[0],
                newRows = inlineProps().rows.map(it => ({...it, nav: it.nav * 2, extra: 1}));

            rerender(
                inHost(
                    chatUiTimeSeriesChart({
                        ...inlineProps(),
                        rows: newRows,
                        series: [{field: 'nav', name: 'NAV x2'}],
                        range: '1y'
                    })
                )
            );
            expect(model.isDestroyed).toBe(false);
            expect(model.store.records.map(it => it.data.nav)).toEqual(newRows.map(it => it.nav));
            expect(model.resolvedSeries[0].name).toBe('NAV x2');
            expect(model.range).toEqual({kind: 'relative', count: 1, unit: 'years'});

            rerender(
                inHost(
                    chatUiTimeSeriesChart({
                        ...inlineProps(),
                        rows: newRows,
                        series: ['nav', 'extra']
                    })
                )
            );
            expect(model.isDestroyed).toBe(true);
        });

        it('ignores a bound range or rebase that is not valid, and keeps drawing', () => {
            const onPropChange = vi.fn(),
                models = trackChartModels();
            const {rerender} = renderInHost(
                    chatUiTimeSeriesChart({
                        ...inlineProps(),
                        range: 'bogus',
                        rebase: 'xyz' as any,
                        onPropChange
                    })
                ),
                model = models()[0];

            expect(model.range).toBeNull();
            expect(model.rebase).toBeNull();
            rerender(
                inHost(
                    chatUiTimeSeriesChart({
                        ...inlineProps(),
                        range: {start: 'soon', end: 'later'},
                        rebase: 7 as any,
                        onPropChange
                    })
                )
            );
            expect(model.range).toBeNull();
            expect(
                screen.getByRole('img', {name: 'NAV: time series chart of 1 series'})
            ).toBeTruthy();
            expect(onPropChange).not.toHaveBeenCalled();
        });

        it('says when rows inline hold too many fields, or a date that cannot be read', () => {
            const wide = inlineProps().rows.map(row => ({
                    ...row,
                    ...Object.fromEntries(Array.from({length: 50}, (_, idx) => [`f${idx}`, idx]))
                })),
                {unmount} = renderInHost(chatUiTimeSeriesChart({...inlineProps(), rows: wide}));
            expect(
                screen.getByText(
                    'data: rows hold more than 50 distinct fields - pass only the fields the chart uses'
                )
            ).toBeTruthy();
            unmount();

            renderInHost(
                chatUiTimeSeriesChart({
                    ...inlineProps(),
                    rows: [...inlineProps().rows, {date: '2024-02-30', nav: 1}]
                })
            );
            expect(screen.getByText('Nothing to chart')).toBeTruthy();
            expect(
                screen.getByText("column 'date' holds an invalid date, such as '2024-02-30'")
            ).toBeTruthy();
        });

        it('shows rows as loading while they are placeholders', () => {
            renderInHost(chatUiTimeSeriesChart({...inlineProps(), rows: [], isLoading: true}));

            expect(screen.getByText('Loading rows…')).toBeTruthy();
            expect(screen.queryByText('No rows to chart')).toBeNull();
        });

        it('destroys its chart and the registry of its inline rows when it unmounts', () => {
            const sidePanel = new ChatSidePanelModel(),
                models = trackChartModels();
            onTestFinished(() => sidePanel.destroy());
            const {unmount} = renderInHost(chatUiTimeSeriesChart(inlineProps()), {sidePanel}),
                card = models()[0];
            fireEvent.click(screen.getByRole('button', {name: 'Expand NAV'}));
            const {registry} = sidePanel.request as ChatTimeSeriesChartRequest;
            sidePanel.close();

            unmount();
            expect(card.isDestroyed).toBe(true);
            expect(registry.isDestroyed).toBe(true);
        });

        it('opens the full chart with its range and rebase, and takes them back', () => {
            const sidePanel = new ChatSidePanelModel(),
                models = trackChartModels();
            onTestFinished(() => sidePanel.destroy());
            renderInHost(chatUiTimeSeriesChart({...inlineProps(), rebase: 'percent'}), {
                sidePanel
            });
            const card = models()[0];

            fireEvent.click(screen.getByRole('button', {name: 'Expand NAV'}));
            const request = sidePanel.request as ChatTimeSeriesChartRequest;
            expect(request).toMatchObject({
                type: 'timeSeriesChart',
                title: 'NAV',
                props: {timeField: 'date', series: ['nav'], rebase: 'percent', range: 'all'}
            });
            expect(request.registry.get(request.artifactId).totalRows).toBe(3);

            request.onStateChange({range: '3m', rebase: null});
            expect(card.range).toEqual({kind: 'relative', count: 3, unit: 'months'});
            expect(card.rebase).toBeNull();
        });

        it('writes no state when the full chart opens on all the data', () => {
            const sidePanel = new ChatSidePanelModel(),
                onPropChange = vi.fn(),
                models = trackChartModels();
            onTestFinished(() => sidePanel.destroy());
            renderInHost(chatUiTimeSeriesChart({...inlineProps(), onPropChange}), {sidePanel});
            const card = models()[0];

            fireEvent.click(screen.getByRole('button', {name: 'Expand NAV'}));
            (sidePanel.request as ChatTimeSeriesChartRequest).onStateChange({
                range: 'all',
                rebase: null
            });
            expect(card.range ?? null).toBeNull();
            expect(onPropChange).not.toHaveBeenCalled();
        });

        it('opens the full chart in a dialog where the chat has no side panel', async () => {
            renderInHost(chatUiTimeSeriesChart(inlineProps()));
            fireEvent.click(screen.getByRole('button', {name: 'Expand NAV'}));
            await waitFor(() =>
                expect(
                    document.querySelector(
                        '.xh-chat-ui-expand-dialog .xh-chat-ui-time-series-chart-view'
                    )
                ).toBeTruthy()
            );
        });
    });

    describe('expanded view', () => {
        it("shows the formats of the artifact's columns", async () => {
            const registry = navRegistry({
                    date: {name: 'date', fmt: 'MMM D'},
                    nav: {name: 'number', prefix: '$'}
                }),
                {modelRef, built} = trackViewChartModels();
            render(
                chatUiTimeSeriesChartView({
                    modelRef,
                    request: {
                        type: 'timeSeriesChart',
                        artifactId: 'nav-1',
                        registry,
                        props: {timeField: 'date', series: ['nav']}
                    }
                })
            );
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            expect(built[0].series[0].format).toEqual({name: 'number', prefix: '$'});
            expect(built[0].timeFormat).toEqual({name: 'date', fmt: 'MMM D'});

            const models = trackChartModels();
            renderInHost(
                chatUiTimeSeriesChart({
                    timeField: 'date',
                    series: ['nav'],
                    load: loadFor(registry, 'nav-1'),
                    registry
                })
            );
            expect(models()[0].series[0].format).toEqual({name: 'number', prefix: '$'});
            expect(models()[0].timeFormat).toEqual({name: 'date', fmt: 'MMM D'});
        });

        it('bounds a request with no maxRows by the default chart limit', async () => {
            const loadAsync = vi.fn(),
                registry = new ChatArtifactRegistry({
                    dataSource: {loadAsync},
                    artifacts: [{...navRegistry().get('nav-1'), rows: undefined, totalRows: 6000}]
                });
            onTestFinished(() => registry.destroy());
            renderInHost(
                chatUiTimeSeriesChartView({
                    request: {
                        type: 'timeSeriesChart',
                        artifactId: 'nav-1',
                        registry,
                        props: {timeField: 'date', series: ['nav']}
                    }
                })
            );

            expect(
                await screen.findByText('This result has 6,000 rows, and charts plot up to 5,000.')
            ).toBeTruthy();
            expect(loadAsync).not.toHaveBeenCalled();
        });

        it('loads the artifact, and destroys its chart when it unmounts', async () => {
            const registry = navRegistry(),
                {modelRef, built} = trackViewChartModels();
            const {unmount} = render(
                chatUiTimeSeriesChartView({
                    modelRef,
                    request: {
                        type: 'timeSeriesChart',
                        artifactId: 'nav-1',
                        registry,
                        title: 'NAV',
                        props: {
                            timeField: 'date',
                            series: ['nav'],
                            filter: [{field: 'date', op: 'gte', value: '2024-01-03'}]
                        }
                    }
                })
            );
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            const [model] = built;
            expect(built).toHaveLength(1);
            expect(model.store.count).toBe(2);
            expect(model.showNavigator).toBe(true);

            unmount();
            expect(model.isDestroyed).toBe(true);
        });

        it('notes a split past its limit, as the card does', async () => {
            const rows = Array.from({length: 22}, (_, idx) => ({
                    date: LocalDate.get('2024-01-02').timestamp,
                    fund: `F${idx}`,
                    nav: idx
                })),
                registry = new ChatArtifactRegistry({
                    artifacts: [
                        {
                            id: 'funds-1',
                            columns: [
                                {name: 'date', type: 'date'},
                                {name: 'fund', type: 'string'},
                                {name: 'nav', type: 'number'}
                            ],
                            rows,
                            totalRows: rows.length
                        }
                    ]
                });
            onTestFinished(() => registry.destroy());
            render(
                chatUiTimeSeriesChartView({
                    request: {
                        type: 'timeSeriesChart',
                        artifactId: 'funds-1',
                        registry,
                        title: 'NAV',
                        props: {timeField: 'date', series: [{field: 'nav', splitBy: 'fund'}]}
                    }
                })
            );

            await waitFor(() =>
                expect(screen.getByText('fund has 22 values - showing the first 20')).toBeTruthy()
            );
        });
    });

    describe("the app's config and the model's settings", () => {
        it("applies the app's config under the props, in the card", () => {
            const onPointClick = vi.fn(),
                tiers: string[] = [];
            setDefault('timeSeriesChartConfig', ({tier}) => {
                tiers.push(tier);
                return {
                    legend: {enabled: true, position: 'top'},
                    collapseGaps: false,
                    onPointClick,
                    highchartsConfig: {chart: {spacingTop: 2}}
                };
            });
            const models = trackChartModels();
            renderInHost(chatUiTimeSeriesChart({...inlineProps(), collapseGaps: true}));

            const [model] = models();
            expect(tiers).toContain('card');
            expect(model.legend).toEqual({enabled: true, position: 'top'});
            expect(model.collapseGaps).toBe(true);
            expect(model.highchartsConfig).toEqual({chart: {spacingTop: 2}});
            expect(model.onPointClick).toBe(onPointClick);
        });

        it("shows the app's default range where the props set none", () => {
            setDefault('timeSeriesChartConfig', {range: 'all', rebase: 'percent'});
            const models = trackChartModels(),
                onPropChange = vi.fn();
            renderInHost(chatUiTimeSeriesChart({...inlineProps(), onPropChange}));

            expect(models()[0].rebase).toBe('percent');
            expect(onPropChange).not.toHaveBeenCalled();
        });

        it("shows the model's legend where it gives a position, but not the app's", () => {
            const base = {timeField: 'date', series: ['nav']};
            expect(toTimeSeriesSpec({...base, legend: {position: 'top'}}).legend).toEqual({
                position: 'top',
                enabled: true
            });
            expect(
                toTimeSeriesSpec({...base, legend: {position: 'top', enabled: false}}).legend
            ).toEqual({position: 'top', enabled: false});

            // An app-wide position applies only where Hoist shows a legend.
            setDefault('timeSeriesChartConfig', {legend: {position: 'top'}});
            const models = trackChartModels();
            renderInHost(chatUiTimeSeriesChart(inlineProps()));
            expect(models()[0].legend).toEqual({position: 'top'});
        });

        it("reads a bound rebase of none as none, over the app's default", () => {
            setDefault('timeSeriesChartConfig', {rebase: 'percent'});
            const models = trackChartModels(),
                onPropChange = vi.fn();
            renderInHost(
                chatUiTimeSeriesChart({...inlineProps(), rebase: 'none' as any, onPropChange})
            );

            const [model] = models();
            expect(model.rebase).toBeNull();
            act(() => model.setRange('ytd'));
            expect(onPropChange).toHaveBeenCalledWith('range', 'ytd');
            expect(onPropChange.mock.calls.map(it => it[0])).not.toContain('rebase');
        });

        it('runs a config function again only when the props it sees change', () => {
            const config = vi.fn((_: ChatUiChartConfigContext) => ({
                highchartsConfig: {tooltip: {formatter: () => 'x'}}
            }));
            setDefault('timeSeriesChartConfig', config);
            const models = trackChartModels(),
                {rerender} = renderInHost(chatUiTimeSeriesChart(inlineProps())),
                [model] = models(),
                setSpec = vi.spyOn(model, 'setSpec'),
                calls = config.mock.calls.length;

            // A zoom, as the chat writes it back to the props.
            rerender(inHost(chatUiTimeSeriesChart({...inlineProps(), range: 'ytd'})));
            expect(config.mock.calls.length).toBe(calls);
            expect(setSpec).not.toHaveBeenCalled();
            expect(config.mock.calls[0][0]).toMatchObject({tier: 'card'});
            expect(config.mock.calls[0][0].props).not.toHaveProperty('range');

            rerender(inHost(chatUiTimeSeriesChart({...inlineProps(), title: 'NAV 2'})));
            expect(config.mock.calls.length).toBe(calls + 1);
        });

        it("takes Hoist's ranges, not the model's tokens, in the app's config", () => {
            const base = {timeField: 'date', series: [{id: 'nav', field: 'nav'}]};
            // The README's example.
            expect(
                validateTimeSeriesChartSpec(
                    {
                        ...base,
                        showNavigator: false,
                        rangePresets: ['ytd', {kind: 'relative', count: 1, unit: 'years'}, 'all']
                    },
                    {}
                )
            ).toEqual([]);
            expect(validateTimeSeriesChartSpec({...base, rangePresets: ['1y']}, {})).toEqual([
                'rangePresets[0]: invalid range preset "1y"'
            ]);
        });

        it("lets a card's own config replace the default, as a spec option sets it", () => {
            setDefault('timeSeriesChartConfig', {legend: {position: 'top'}});
            const models = trackChartModels();
            renderInHost(
                chatUiTimeSeriesChart({...inlineProps(), chartConfig: {legend: {position: 'left'}}})
            );
            expect(models()[0].legend).toEqual({position: 'left'});
        });

        it("drops the expanded chart's navigator, range buttons and rebase switch as told", async () => {
            setDefault('timeSeriesChartConfig', ({tier}) =>
                tier === 'expanded' ? {showNavigator: false, rangePresets: ['ytd', 'all']} : {}
            );
            setDefault('showRebaseSwitch', false);
            const {modelRef, built} = trackViewChartModels();
            renderInHost(chatUiTimeSeriesChartView({modelRef, request: navRequest()}));
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            expect(built[0].showNavigator).toBe(false);
            expect(built[0].rangePresets).toEqual(['ytd', 'all']);
            expect(screen.queryByRole('radio', {name: '% Change'})).toBeNull();
        });

        it("lets the model's props win over the app's config and switch default", async () => {
            setDefault('timeSeriesChartConfig', {showNavigator: false});
            setDefault('showRebaseSwitch', false);
            const {modelRef, built} = trackViewChartModels();
            renderInHost(
                chatUiTimeSeriesChartView({
                    modelRef,
                    request: navRequest({showNavigator: true, showRebaseSwitch: true})
                })
            );
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            expect(built[0].showNavigator).toBe(true);
            expect(screen.getByRole('radio', {name: '% Change'})).toBeTruthy();
        });

        it('shows the navigator and fitted range buttons by default when expanded', async () => {
            const {modelRef, built} = trackViewChartModels();
            renderInHost(
                chatUiTimeSeriesChartView({modelRef, request: navRequest({rangePresets: []})})
            );
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            expect(built[0].showNavigator).toBe(true);
            expect(built[0].rangePresets).toEqual([]);
            expect(screen.getByRole('radio', {name: '% Change'})).toBeTruthy();
        });
    });

    describe('in a time zone west of UTC', () => {
        const priorTz = process.env.TZ;
        beforeAll(() => (process.env.TZ = 'America/New_York'));
        afterAll(() => (process.env.TZ = priorTz));

        const days = () => [
            {date: '2024-01-02', nav: 1},
            {date: '2024-01-03', nav: 2},
            {date: '2024-01-04', nav: 3}
        ];

        it('runs in that zone', () => {
            expect(new Date(2024, 0, 2).getTimezoneOffset()).toBe(300);
        });

        it('filters inline dates by the day written, with each operator', () => {
            const frame = inferChartFrame(days(), {epochField: 'date'}),
                count = (op: string, value: unknown) =>
                    filterChartFrame(frame, {filter: [{field: 'date', op: op as any, value}]}).rows
                        .length;

            expect(count('lte', '2024-01-03')).toBe(2);
            expect(count('eq', '2024-01-03')).toBe(1);
            expect(count('gt', '2024-01-03')).toBe(1);
            expect(count('in', ['2024-01-02', '2024-01-04'])).toBe(2);
        });

        it('filters dates of an artifact the same way, whether epoch ms or strings', () => {
            const asMs = toEpochFrame({
                    columns: [{name: 'date', type: 'date'}],
                    rows: days().map(it => ({date: LocalDate.get(it.date).timestamp})),
                    totalRows: 3
                }),
                asText = toEpochFrame({
                    columns: [{name: 'date', type: 'date'}],
                    rows: days().map(it => ({date: it.date})),
                    totalRows: 3
                }),
                filter = {filter: [{field: 'date', op: 'lte' as const, value: '2024-01-03'}]};

            expect(asText.rows).toEqual(asMs.rows);
            expect(filterChartFrame(asMs, filter).rows).toHaveLength(2);
        });

        it('reads date-times with and without an offset as the same instant', () => {
            const frame = inferChartFrame(
                    [
                        {at: '2024-01-02T14:30:00Z', v: 1},
                        {at: '2024-01-02T09:30:00-05:00', v: 2},
                        {at: '2024-01-02T09:30:00', v: 3}
                    ],
                    {epochField: 'at'}
                ),
                instant = Date.UTC(2024, 0, 2, 14, 30);

            expect(frame.columns[0]).toEqual({name: 'at', type: 'datetime'});
            expect(frame.rows.map(it => it.at)).toEqual([instant, instant, instant]);
            expect(
                filterChartFrame(frame, {
                    filter: [{field: 'at', op: 'eq', value: '2024-01-02T14:30:00Z'}]
                }).rows
            ).toHaveLength(3);
        });
    });

    describe('in OpenUI Lang', () => {
        it('parses a positional call over a Query result, which validates and renders', async () => {
            let resolveRows: (value: PlainObject) => void;
            const getPrices = {
                    name: 'get_prices',
                    parameters: {type: 'object', properties: {}},
                    execute: vi.fn(() => new Promise<PlainObject>(it => (resolveRows = it)))
                },
                catalog = new ChatUiCatalog({
                    components: [chatUiStackSpec(), chatUiTimeSeriesChartSpec()],
                    textFormats: [openUiLangFormat({root: 'stack', queryTools: ['get_prices']})],
                    modes: ['openui']
                }),
                program =
                    'root = Stack([chart])\n' +
                    'prices = Query("get_prices", {}, {rows: []})\n' +
                    'chart = TimeSeriesChart(prices.rows, "date", ["nav"], "NAV", "ytd")',
                [segment] = catalog.parseText(program, {messageId: 'm1', partId: 'p1'});

            // The document holds the call. The program's runtime fills in the Query result.
            expect(segment.type).toBe('document');
            expect((segment as ChatUiDocumentSegment).document.elements.chart).toMatchObject({
                component: 'timeSeriesChart',
                props: {timeField: 'date', series: ['nav'], range: 'ytd', title: 'NAV'}
            });

            const chatModel = new ChatModel({
                    tools: [getPrices],
                    initialMessages: [{id: 'm1', role: 'assistant', parts: []}],
                    transport: new ScriptedChatTransport({respond: () => textEvents('Done.')})
                }),
                context: ChatUiDocumentContext = {
                    chatModel,
                    messageId: 'm1',
                    part: {type: 'text', id: 'p1', text: program, state: 'done'},
                    isPartial: false
                };
            onTestFinished(() => chatModel.destroy());
            render(div({children: catalog.renderSegment(segment, context)}));

            // The Query's defaults are placeholders until its first result, from the first
            // render on - before the query starts.
            expect(screen.queryByText('No rows to chart')).toBeNull();
            expect(screen.getByText('Loading rows…')).toBeTruthy();
            // The Query's defaults are placeholders until its first result.
            await waitFor(() => expect(getPrices.execute).toHaveBeenCalledOnce());
            await waitFor(() => expect(screen.getByText('Loading rows…')).toBeTruthy());
            expect(screen.queryByText('No rows to chart')).toBeNull();

            resolveRows({rows: NAV_ROWS.map(toIsoRow)});
            await waitFor(() =>
                expect(
                    screen.getByRole('img', {name: 'NAV: time series chart of 1 series'})
                ).toBeTruthy()
            );
            expect(document.body.textContent).not.toContain('could not be displayed');
        });

        it('draws with no range for a bound range that is not one, as an input may set', () => {
            const catalog = new ChatUiCatalog({
                    components: [chatUiStackSpec(), chatUiTimeSeriesChartSpec()],
                    textFormats: [openUiLangFormat({root: 'stack', bindings: true})],
                    modes: ['openui']
                }),
                program =
                    'root = Stack([chart])\n' +
                    '$r = "max"\n' +
                    'chart = TimeSeriesChart([{date: "2024-01-02", nav: 100}, ' +
                    '{date: "2024-01-03", nav: 101}], "date", ["nav"], "NAV", $r)',
                [segment] = catalog.parseText(program, {messageId: 'm1', partId: 'p1'}),
                chatModel = new ChatModel({
                    initialMessages: [{id: 'm1', role: 'assistant', parts: []}],
                    transport: new ScriptedChatTransport()
                });
            onTestFinished(() => chatModel.destroy());
            render(
                div({
                    children: catalog.renderSegment(segment, {
                        chatModel,
                        messageId: 'm1',
                        part: {type: 'text', id: 'p1', text: program, state: 'done'}
                    })
                })
            );

            expect(
                screen.getByRole('img', {name: 'NAV: time series chart of 1 series'})
            ).toBeTruthy();
            expect(document.body.textContent).not.toContain('could not be displayed');
        });

        it('says how many rows a Query gave past the row cap, in the card', async () => {
            const getPrices = {
                    name: 'get_prices',
                    parameters: {type: 'object', properties: {}},
                    execute: vi.fn(async () => ({rows: rows(11)}))
                },
                catalog = new ChatUiCatalog({
                    components: [chatUiStackSpec(), chatUiTimeSeriesChartSpec({maxRows: 10})],
                    textFormats: [openUiLangFormat({root: 'stack', queryTools: ['get_prices']})],
                    modes: ['openui']
                }),
                program =
                    'root = Stack([chart])\n' +
                    'prices = Query("get_prices", {}, {rows: []})\n' +
                    'chart = TimeSeriesChart(prices.rows, "date", ["nav"], "NAV")',
                [segment] = catalog.parseText(program, {messageId: 'm1', partId: 'p1'}),
                chatModel = new ChatModel({
                    tools: [getPrices],
                    initialMessages: [{id: 'm1', role: 'assistant', parts: []}],
                    transport: new ScriptedChatTransport({respond: () => textEvents('Done.')})
                });
            onTestFinished(() => chatModel.destroy());
            render(
                div({
                    children: catalog.renderSegment(segment, {
                        chatModel,
                        messageId: 'm1',
                        part: {type: 'text', id: 'p1', text: program, state: 'done'}
                    })
                })
            );

            await waitFor(() =>
                expect(
                    screen.getByText(
                        'This time series chart could not be displayed: its data holds 11 rows, ' +
                            'and it takes at most 10. Ask for fewer rows, or for a summary.'
                    )
                ).toBeTruthy()
            );
        });
    });
});

//------------------
// Helpers
//------------------
const NAV_ROWS = [
    {date: LocalDate.get('2024-01-02').timestamp, nav: 100},
    {date: LocalDate.get('2024-01-03').timestamp, nav: 101.5},
    {date: LocalDate.get('2024-01-04').timestamp, nav: 99.8}
];

function toIsoRow(row: PlainObject): PlainObject {
    return {...row, date: LocalDate.from(row.date).isoString};
}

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

function navRequest(props: PlainObject = {}): ChatTimeSeriesChartRequest {
    return {
        type: 'timeSeriesChart',
        artifactId: 'nav-1',
        registry: navRegistry(),
        title: 'NAV',
        props: {timeField: 'date', series: ['nav'], ...props}
    };
}

function inlineProps(): ChatUiTimeSeriesChartProps {
    return {title: 'NAV', timeField: 'date', series: ['nav'], rows: NAV_ROWS.map(toIsoRow)};
}

function rows(count: number): PlainObject[] {
    return Array.from({length: count}, (_, idx) => ({date: idx, nav: idx}));
}

function createCatalog(opts: {maxRows?: number} = {}): ChatUiCatalog {
    return new ChatUiCatalog({components: [chatUiTimeSeriesChartSpec(opts)]});
}

function navRegistry(formats: Record<string, FormatRef> = {}): ChatArtifactRegistry {
    const artifact: ChatArtifact = {
            id: 'nav-1',
            columns: [
                {name: 'date', type: 'date', format: formats.date},
                {name: 'nav', type: 'number', format: formats.nav}
            ],
            rows: NAV_ROWS,
            totalRows: NAV_ROWS.length
        },
        ret = new ChatArtifactRegistry({artifacts: [artifact]});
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

let hostModel: ChatModel = null;

function inHost(content: ReactElement, sidePanel: ChatSidePanelModel = null): ReactElement {
    const inChat = chatHost({model: hostModel, children: content});
    return sidePanel ? sidePanelHost({model: sidePanel, children: inChat}) : inChat;
}

function renderInHost(content: ReactElement, opts: {sidePanel?: ChatSidePanelModel} = {}) {
    hostModel = new ChatModel({transport: new ScriptedChatTransport()});
    const model = hostModel;
    onTestFinished(() => model.destroy());
    return render(inHost(content, opts.sidePanel));
}

// The chart model of each chart card rendered from here on, in the order rendered. Each card's
// own model holds its current chart model.
function trackChartModels(): () => TimeSeriesChartModel[] {
    const onLinked = vi.spyOn(ChatUiChartCardModel.prototype, 'onLinked');
    onTestFinished(() => onLinked.mockRestore());
    return () =>
        (onLinked.mock.contexts as ChatUiChartCardModel<TimeSeriesChartModel>[]).map(
            it => it.chartModel
        );
}

// The chart models that an expanded chart builds, in the order built. Pass `modelRef` to the
// view: its local model holds its current chart model.
function trackViewChartModels(): {
    modelRef: (model: HoistModel) => void;
    built: TimeSeriesChartModel[];
} {
    const built: TimeSeriesChartModel[] = [];
    return {
        built,
        modelRef: model => {
            if (!model) return;
            const view = model as ChatUiChartViewModel<
                    TimeSeriesChartModel,
                    ChatTimeSeriesChartRequest
                >,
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

/** Every row of an artifact, as a frame. */
function wholeFrame(registry: ChatArtifactRegistry, artifactId: string): ChatDataFrame {
    const {columns, totalRows} = registry.get(artifactId),
        lease = registry.lease({
            artifactId,
            columns: columns.map(it => it.name),
            offset: 0,
            limit: totalRows
        });
    onTestFinished(() => lease.destroy());
    return lease.frame;
}
