import {act, fireEvent, render, screen, waitFor} from '@testing-library/react';
import type {ReactElement} from 'react';
import {CategoryChartModel} from '@xh/hoist/cmp/chart';
import {div, fragment} from '@xh/hoist/cmp/layout';
import {hoistCmp, type HoistProps, type PlainObject, type HoistModel, uses} from '@xh/hoist/core';
import type {FormatRef} from '@xh/hoist/format';
import {reaction} from '@xh/hoist/mobx';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {LocalDate} from '@xh/hoist/utils/datetime';
import {afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {ChatModel, type ChatCategoryChartRequest, ChatSidePanelModel} from '../../../core';
import {
    ChatArtifactRegistry,
    type ChatArtifact,
    type ChatDataColumn,
    type ChatDataFrame,
    type ChatDataLoadSpec,
    ChatDataLoadModel,
    ChatUiCatalog,
    toChatUiDocument,
    type ChatUiDocumentContext,
    type ChatUiDocumentSegment
} from '../../../genui';
import {openUiLangFormat} from '../../../genui/openui';
import {ScriptedChatTransport, textEvents} from '../../../transport';
import {
    findCategoryRowProblems,
    getCategoryStoreTypes,
    getCategoryTypeOptions,
    getCategoryFrameFields,
    toCategoryChartSpec,
    getUniformSeriesType,
    toCategorySeriesSpecs,
    validateCategoryChartProps
} from './impl/ChatUiCategoryData';
import {inferChartFrame, toChartStoreConfig, toEpochFrame} from './impl/ChatUiChartRows';
import {chatUiCategoryChartView} from './ChatUiCategoryChartView';
import {
    chatUiCategoryChart,
    type ChatUiCategoryChartProps,
    chatUiCategoryChartSpec
} from './ChatUiCategoryChart';
import {ChatUiChartCardModel} from './impl/ChatUiChartCard';
import {CHAT_UI_CHART_DEFAULTS} from './impl/ChatUiDefaults';
import type {ChatUiChartViewModel} from './impl/ChatUiExpandedChart';
import {chatUiStackSpec} from './ChatUiStack';

/**
 * The category chart component. Apps rely on the model writing a small, positional set of props,
 * on an artifact and inline rows drawing the same chart, on checks the model can act on, on the
 * user's type and stacking reaching the props, and on a chart that cannot draw saying why.
 */
describe('chatUiCategoryChartSpec', () => {
    beforeAll(() => initTestAppAsync());

    beforeEach(() => vi.stubGlobal('ResizeObserver', NoopResizeObserver));
    afterEach(() => vi.unstubAllGlobals());

    describe('props', () => {
        it('declares its props in positional order, with data as an id or rows', () => {
            const spec = chatUiCategoryChartSpec();

            expect(spec.name).toBe('categoryChart');
            expect(Object.keys(spec.props.properties)).toEqual([
                'data',
                'categoryField',
                'series',
                'title',
                'type',
                'stacking',
                'axes',
                'valueLines',
                'filter',
                'categoryFormat',
                'subtitle',
                'categoryTitle',
                'legend',
                'tooltip',
                'showTypeSwitch',
                'showStackingSwitch'
            ]);
            expect(spec.props.properties.subtitle).toMatchObject({type: 'string', maxLength: 160});
            expect(spec.props.required).toEqual(['data', 'categoryField', 'series']);
            expect(spec.dataProps).toEqual([{name: 'data', consumer: 'chart', maxRows: 5000}]);
            expect(spec.description).toContain(
                'A result by reference of more than 5,000 rows cannot be charted.'
            );
            expect(spec.rowProps).toEqual([{name: 'data', maxInlineRows: 5000}]);
            expect(spec.stateProps).toEqual(['type', 'stacking']);
            expect(Object.keys(spec.props.properties.axes.items.properties)).toEqual([
                'id',
                'side',
                'title',
                'format',
                'min',
                'max',
                'type'
            ]);
            expect(JSON.stringify(spec.props)).not.toContain('highchartsConfig');
            expect(Object.keys(spec.props.properties.series.items.anyOf[1].properties)).toEqual(
                expect.arrayContaining(['dashStyle', 'id', 'lineWidth', 'hidden', 'linkedTo'])
            );
        });

        it('takes an artifact id or rows in data, up to its row cap', () => {
            const catalog = createCatalog({maxRows: 10}),
                base = {categoryField: 'sector', series: ['pnl']};

            expect(catalog.validate('categoryChart', {...base, data: 'pnl-1'})).toEqual([]);
            expect(catalog.validate('categoryChart', {...base, data: rows(10)})).toEqual([]);
            expect(catalog.validate('categoryChart', {...base, data: rows(11)})).toEqual([
                'data: expected at most 10 items inline, got 11 - pass large data by reference'
            ]);
        });

        it('refuses rows inline with more distinct fields than the chart reads', () => {
            const catalog = createCatalog(),
                wide = [Object.fromEntries(Array.from({length: 51}, (_, idx) => [`f${idx}`, idx]))];

            expect(
                catalog.validate('categoryChart', {data: wide, categoryField: 'f0', series: ['f1']})
            ).toEqual([
                'data: rows hold more than 50 distinct fields - pass only the fields the chart uses'
            ]);
        });

        it('refuses an unknown type or stacking, and a series given as a string', () => {
            const catalog = createCatalog(),
                base = {data: 'pnl-1', categoryField: 'sector', series: ['pnl']};

            expect(catalog.validate('categoryChart', {...base, type: 'donut'})).toHaveLength(1);
            expect(catalog.validate('categoryChart', {...base, stacking: 'stacked'})).toHaveLength(
                1
            );
            expect(catalog.validate('categoryChart', {...base, series: 'pnl' as any})).toHaveLength(
                1
            );
        });

        it('keeps Query() wording, component names and row caps for queries out of the tool and document modes', () => {
            const catalog = new ChatUiCatalog({
                components: [chatUiStackSpec(), chatUiCategoryChartSpec()],
                modes: ['tools', 'document']
            });
            const text = JSON.stringify(catalog.toToolSchemas()) + catalog.toPrompt();

            expect(text).not.toMatch(/Query|5000|timeSeriesChart/);
            expect(text).toContain('write out at most 500 items in any list');
            expect(catalog.getComponent('categoryChart').description).toContain(
                'Values over dates belong in a time series chart'
            );
        });

        it('caps rows written in tool calls at the catalog cap, and rows of a query at its own', () => {
            const catalog = createCatalog(),
                props = {categoryField: 'sector', series: ['pnl'], data: rows(501)};

            expect(catalog.validate('categoryChart', props)).toEqual([
                'data: expected at most 500 items inline, got 501 - pass large data by reference'
            ]);
            expect(catalog.validate('categoryChart', props, {queryRows: true})).toEqual([]);
        });

        it('checks what the schema cannot, before any data is at hand', () => {
            const catalog = createCatalog(),
                base = {data: 'pnl-1', categoryField: 'sector'};

            expect(
                catalog.validate('categoryChart', {
                    ...base,
                    series: [
                        {field: 'pnl', splitBy: 'pnl'},
                        {field: 'pnl', sumField: 'isTotal'},
                        {field: 'ret', axis: 'pct'}
                    ]
                })
            ).toEqual([
                "series[0].splitBy: must not be the series' own field",
                "series[2].axis: unknown axis 'pct'"
            ]);
            expect(
                catalog.validate('categoryChart', {...base, type: 'pie', series: ['pnl', 'mv']})
            ).toEqual(['series: a pie chart takes exactly one series']);
            expect(
                catalog.validate('categoryChart', {
                    ...base,
                    type: 'pie',
                    series: [{field: 'pnl', splitBy: 'fund'}]
                })
            ).toEqual(['series[0].splitBy: not supported in a pie chart']);
            expect(
                catalog.validate('categoryChart', {
                    ...base,
                    type: 'waterfall',
                    series: [{field: 'pnl', sumField: 'isTotal', intermediateSumField: 'isSub'}]
                })
            ).toEqual([]);
        });
    });

    describe('mapping to a Hoist spec', () => {
        it('maps shorthand series, and gives each a unique id', () => {
            expect(
                toCategorySeriesSpecs([
                    'pnl',
                    {field: 'pnl', name: 'P&L', color: 'series3'},
                    {field: 'pnl', splitBy: 'fund'},
                    {field: 'ret', type: 'line', axis: 'pct'},
                    {field: 'pnl', colorBy: 'sign'}
                ])
            ).toEqual([
                {id: 'pnl', field: 'pnl'},
                {id: 'pnl-2', field: 'pnl', name: 'P&L', color: 'series3'},
                {id: 'pnl-fund', field: 'pnl', splitBy: 'fund'},
                {id: 'ret', field: 'ret', type: 'line', axis: 'pct'},
                {id: 'pnl-3', field: 'pnl', colorBy: 'sign'}
            ]);
        });

        it('keeps sum fields only on a series that draws as a waterfall', () => {
            const series = [
                {field: 'pnl', sumField: 'isTotal', intermediateSumField: 'isSub'},
                {field: 'pnl', type: 'waterfall' as const, sumField: 'isTotal'}
            ];

            expect(toCategorySeriesSpecs(series, 'waterfall')[0]).toEqual({
                id: 'pnl',
                field: 'pnl',
                sumField: 'isTotal',
                intermediateSumField: 'isSub'
            });
            expect(toCategorySeriesSpecs(series, 'column')).toEqual([
                {id: 'pnl', field: 'pnl'},
                {id: 'pnl-2', field: 'pnl', type: 'waterfall', sumField: 'isTotal'}
            ]);
        });

        it('reads a type or stacking that is not one as none, as a bound prop may hold any value', () => {
            expect(
                toCategoryChartSpec({
                    categoryField: 'sector',
                    series: ['pnl'],
                    type: 'donut' as any,
                    stacking: 7 as any
                })
            ).toEqual({
                categoryField: 'sector',
                series: [{id: 'pnl', field: 'pnl'}]
            });
            expect(
                toCategoryChartSpec({
                    categoryField: 'sector',
                    series: ['pnl'],
                    type: 'bar',
                    stacking: 'percent'
                })
            ).toMatchObject({type: 'bar', stacking: 'percent'});
        });

        it('passes the format of each axis and series to Hoist as is', () => {
            const base = {categoryField: 'sector', series: ['pnl']},
                millions: FormatRef = {name: 'millions', precision: 1, prefix: '$', label: true};

            expect(toCategoryChartSpec(base).axes).toBeUndefined();
            const spec = toCategoryChartSpec({
                ...base,
                series: ['pnl', {field: 'weight', axis: 'pct', format: 'percent'}],
                axes: [
                    {id: 'main', format: millions},
                    {id: 'pct', side: 'right', format: {name: 'percent', precision: 1}}
                ]
            });
            expect(spec.axes).toEqual([
                {id: 'main', format: millions},
                {id: 'pct', side: 'right', format: {name: 'percent', precision: 1}}
            ]);
            expect(spec.series[1]).toMatchObject({field: 'weight', format: 'percent'});
        });

        it('takes the formats of the series and the categories from their columns, if valid', () => {
            const columns: ChatDataColumn[] = [
                    {name: 'month', type: 'date', format: {name: 'date', fmt: 'MMM YYYY'}},
                    {name: 'pnl', type: 'number', format: 'millions'},
                    {name: 'ret', type: 'number', format: {name: 'percent', precision: 1}},
                    {name: 'qty', type: 'number', format: 'dateTime'}
                ],
                spec = toCategoryChartSpec(
                    {categoryField: 'month', series: ['pnl', 'qty', {field: 'ret', axis: 'pct'}]},
                    {frame: {columns, rows: [], totalRows: 0}}
                );

            // A column format that is not valid for numbers is ignored.
            expect(spec.series.map(it => it.format)).toEqual([
                'millions',
                undefined,
                {name: 'percent', precision: 1}
            ]);
            expect(spec.categoryFormat).toEqual({name: 'date', fmt: 'MMM YYYY'});

            // The model's formats win: a series with none takes its axis' format, not its column's.
            const own = toCategoryChartSpec(
                {
                    categoryField: 'month',
                    series: ['pnl', {field: 'ret', axis: 'pct'}],
                    axes: [
                        {id: 'main', format: 'thousands'},
                        {id: 'pct', side: 'right'}
                    ],
                    categoryFormat: 'date'
                },
                {frame: {columns, rows: [], totalRows: 0}}
            );
            expect(own.categoryFormat).toBe('date');
            expect(own.series.map(it => it.format)).toEqual([
                undefined,
                {name: 'percent', precision: 1}
            ]);
        });

        it('takes a date format from the category column only if it keeps each date apart', () => {
            const base = {categoryField: 'month', series: ['pnl']};

            expect(toCategoryChartSpec(base, {frame: monthFrame('MMM')})).not.toHaveProperty(
                'categoryFormat'
            );
            expect(
                toCategoryChartSpec(base, {frame: monthFrame('MMM YYYY')}).categoryFormat
            ).toEqual({name: 'date', fmt: 'MMM YYYY'});
        });

        it('says when a date format shows two dates as one category', () => {
            const base = {categoryField: 'month', series: ['pnl']},
                frame = monthFrame(null);

            expect(
                findCategoryRowProblems(
                    {...base, categoryFormat: {name: 'date', fmt: 'MMM'}},
                    frame
                )
            ).toEqual([
                "series[0]: dates '2024-01-31' and '2025-01-31' both show as category 'Jan' - " +
                    'use a categoryFormat that keeps them apart'
            ]);
            expect(findCategoryRowProblems(base, frame)).toEqual([]);
            expect(
                findCategoryRowProblems(
                    {...base, categoryFormat: {name: 'date', fmt: 'MMM YY'}},
                    frame
                )
            ).toEqual([]);
        });

        it('passes the date format of the categories to Hoist as is', () => {
            const base = {categoryField: 'month', series: ['pnl']};

            expect(
                toCategoryChartSpec({...base, categoryFormat: {name: 'date', fmt: 'MMM YYYY'}})
                    .categoryFormat
            ).toEqual({name: 'date', fmt: 'MMM YYYY'});
            expect(toCategoryChartSpec(base)).not.toHaveProperty('categoryFormat');
            expect(
                validateCategoryChartProps({
                    data: [{month: '2024-01-31', pnl: 1}],
                    ...base,
                    categoryFormat: 'millions'
                }).join('\n')
            ).toContain("categoryFormat: 'millions' is not a date format");
        });

        it("reports a format that is not a valid number format, with Hoist's check", () => {
            const errors = validateCategoryChartProps({
                data: [{sector: 'Tech', pnl: 1}],
                categoryField: 'sector',
                series: [{field: 'pnl', format: 'date'}],
                axes: [{id: 'main', format: {name: 'millions', precision: 13 as any}}]
            });
            expect(errors.join('\n')).toContain('axes[0].format.precision');
            expect(errors.join('\n')).toContain("series[0].format: 'date' is not a number format");
        });

        it('offers the types that fit the series, and its own', () => {
            expect(getCategoryTypeOptions({series: ['pnl']})).toEqual([
                'column',
                'bar',
                'line',
                'area',
                'pie'
            ]);
            expect(
                getCategoryTypeOptions({series: [{field: 'pnl', splitBy: 'fund'}], type: 'spline'})
            ).toEqual(['column', 'bar', 'line', 'area', 'spline']);
            expect(
                getCategoryTypeOptions({series: ['pnl', {field: 'ret', type: 'line'}]})
            ).not.toContain('pie');
            expect(getCategoryTypeOptions({series: ['pnl'], type: 'waterfall'})).toContain(
                'waterfall'
            );
        });

        it('offers a waterfall for series that mark sum rows, whatever the current type', () => {
            expect(
                getCategoryTypeOptions({
                    series: [{field: 'pnl', sumField: 'isTotal'}],
                    type: 'column'
                })
            ).toEqual(['column', 'bar', 'line', 'area', 'pie', 'waterfall']);
            expect(
                getCategoryTypeOptions({series: [{field: 'pnl', intermediateSumField: 'isSub'}]})
            ).toContain('waterfall');
        });
    });

    describe('data', () => {
        it('reads the category, the series, their splits and sum fields and the filter', () => {
            expect(
                getCategoryFrameFields({
                    categoryField: 'step',
                    series: [
                        'pnl',
                        {field: 'amt', splitBy: 'fund', sumField: 'isTotal'},
                        {field: 'amt', intermediateSumField: 'isSub'}
                    ],
                    filter: [{field: 'desk', op: 'eq', value: 'Rates'}]
                })
            ).toEqual({
                fields: ['step', 'pnl', 'amt', 'fund', 'isTotal', 'isSub', 'desk'],
                numberFields: ['pnl', 'amt'],
                dateFields: ['step', 'desk'],
                epochField: null
            });
        });

        it('labels a category column of dates by its date', () => {
            const frame = inferChartFrame(
                [{month: '2024-01-31', pnl: 1}],
                getCategoryFrameFields({categoryField: 'month', series: ['pnl']})
            );

            expect(getCategoryStoreTypes(frame.columns, 'month')).toEqual({month: 'date'});
            expect(getCategoryStoreTypes(frame.columns, 'pnl')).toEqual({});
        });

        it('keeps codes in category and split columns as written, and reads values as numbers', () => {
            const frame = inferChartFrame(
                [
                    {code: '00123', fund: '1e3', pnl: '5'},
                    {code: '0456', fund: '007', pnl: 6}
                ],
                getCategoryFrameFields({
                    categoryField: 'code',
                    series: [{field: 'pnl', splitBy: 'fund'}]
                })
            );

            expect(frame.columns).toEqual([
                {name: 'code', type: 'string'},
                {name: 'pnl', type: 'number'},
                {name: 'fund', type: 'string'}
            ]);
            expect(frame.rows.map(it => [it.code, it.fund, it.pnl])).toEqual([
                ['00123', '1e3', 5],
                ['0456', '007', 6]
            ]);
        });

        it('draws the same store from an artifact and from the same rows inline', async () => {
            const registry = sectorRegistry();

            expect(toChartStoreConfig(inferChartFrame(SECTOR_ROWS))).toEqual(
                toChartStoreConfig(toEpochFrame(wholeFrame(registry, 'pnl-1')))
            );
        });
    });

    describe('card', () => {
        it("shows a subtitle in Hoist's chart, in the card and when expanded", async () => {
            const models = trackChartModels();
            renderInHost(chatUiCategoryChart({...inlineProps(), subtitle: 'Month to date'}));
            expect(models()[0].subtitle).toBe('Month to date');

            const {modelRef, built} = trackViewChartModels();
            renderInHost(
                chatUiCategoryChartView({
                    modelRef,
                    request: {
                        type: 'categoryChart',
                        artifactId: 'pnl-1',
                        registry: sectorRegistry(),
                        props: {categoryField: 'sector', series: ['pnl'], subtitle: 'Month to date'}
                    }
                })
            );
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            expect(built[0].subtitle).toBe('Month to date');
            // A switch of type keeps it.
            act(() => fireEvent.click(screen.getByRole('radio', {name: 'Bar'})));
            expect(built[0].subtitle).toBe('Month to date');
        });

        it('renders a category chart, named for screen readers by its type', () => {
            renderInHost(chatUiCategoryChart({...inlineProps(), type: 'bar'}));

            expect(screen.getByRole('img', {name: 'P&L: bar chart of 1 series'})).toBeTruthy();
        });

        it('splits a series by a column, and stacks the series', () => {
            const models = trackChartModels();
            renderInHost(
                chatUiCategoryChart({
                    title: 'P&L',
                    categoryField: 'sector',
                    series: [{field: 'pnl', splitBy: 'fund'}],
                    stacking: 'normal',
                    rows: FUND_ROWS
                })
            );
            const model = models()[0];

            expect(model.stacking).toBe('normal');
            expect(model.resolvedSeries.map(it => it.id)).toEqual([
                'pnl-fund|Alpha',
                'pnl-fund|Beta'
            ]);
            expect(screen.getByRole('img', {name: 'P&L: column chart of 2 series'})).toBeTruthy();
        });

        it('draws a combo, with a line on a second axis', () => {
            const models = trackChartModels();
            renderInHost(
                chatUiCategoryChart({
                    ...inlineProps(),
                    series: ['pnl', {field: 'ret', type: 'line', axis: 'pct'}],
                    axes: [
                        {id: 'main', format: {name: 'number', prefix: '$'}},
                        {id: 'pct', side: 'right', format: 'percent'}
                    ]
                })
            );
            const model = models()[0];

            expect(model.resolvedSeries.map(it => [it.id, it.type, it.axis])).toEqual([
                ['pnl', 'column', 'main'],
                ['ret', 'line', 'pct']
            ]);
        });

        it('says there is nothing to chart, and why, for a column the rows lack', () => {
            renderInHost(chatUiCategoryChart({...inlineProps(), series: ['pnll']}));

            expect(screen.getByText('Nothing to chart')).toBeTruthy();
            expect(screen.getByText("series[0]: unknown column 'pnll'")).toBeTruthy();
            expect(screen.getByRole('button', {name: 'Show as Table'})).toBeTruthy();
        });

        it('says when a series is not numeric, a category is unknown, and when no rows pass', () => {
            const {unmount} = renderInHost(
                chatUiCategoryChart({...inlineProps(), series: ['sector']})
            );
            expect(screen.getByText("series[0]: column 'sector' is not numeric")).toBeTruthy();
            unmount();

            const second = renderInHost(
                chatUiCategoryChart({...inlineProps(), categoryField: 'desk'})
            );
            expect(screen.getByText("categoryField: unknown column 'desk'")).toBeTruthy();
            second.unmount();

            renderInHost(
                chatUiCategoryChart({
                    ...inlineProps(),
                    filter: [{field: 'pnl', op: 'gt', value: 1e9}]
                })
            );
            expect(screen.getByText('No rows to chart')).toBeTruthy();
        });

        it('says when a sum field is not a column of true and false', () => {
            renderInHost(
                chatUiCategoryChart({
                    ...inlineProps(),
                    type: 'waterfall',
                    series: [{field: 'pnl', sumField: 'sector'}]
                })
            );

            expect(screen.getByText('Nothing to chart')).toBeTruthy();
            expect(screen.getByText(/series\[0\]\.sumField: .*'sector'/)).toBeTruthy();
        });

        it('labels categories and splits with the codes the rows hold', () => {
            const models = trackChartModels();
            renderInHost(
                chatUiCategoryChart({
                    title: 'P&L',
                    categoryField: 'account',
                    series: [{field: 'pnl', splitBy: 'fund'}],
                    rows: [
                        {account: '00123', fund: '007', pnl: 1},
                        {account: '0456', fund: '1e3', pnl: 2}
                    ]
                })
            );
            const model = models()[0];

            expect(model.store.records.map(it => it.data.account)).toEqual(['00123', '0456']);
            expect(model.resolvedSeries.map(it => it.id)).toEqual(['pnl-fund|007', 'pnl-fund|1e3']);
        });

        it('says when rows repeat a category of a series, rather than show one of them', () => {
            const {unmount} = renderInHost(
                chatUiCategoryChart({...inlineProps(), rows: FUND_ROWS})
            );
            expect(screen.getByText('Nothing to chart')).toBeTruthy();
            expect(
                screen.getByText(
                    "series[0]: rows repeat category 'Technology' - aggregate them first, or set splitBy"
                )
            ).toBeTruthy();
            expect(screen.getByRole('button', {name: 'Show as Table'})).toBeTruthy();
            unmount();

            renderInHost(
                chatUiCategoryChart({
                    ...inlineProps(),
                    rows: FUND_ROWS,
                    filter: [{field: 'fund', op: 'eq', value: 'Alpha'}]
                })
            );
            expect(screen.getByRole('img', {name: 'P&L: column chart of 1 series'})).toBeTruthy();
        });

        it('says when its date format shows two dates as one category, rather than merge them', () => {
            renderInHost(
                chatUiCategoryChart({
                    title: 'P&L',
                    categoryField: 'month',
                    series: ['pnl'],
                    categoryFormat: {name: 'date', fmt: 'MMM'},
                    rows: [
                        {month: '2024-01-31', pnl: 1},
                        {month: '2025-01-31', pnl: 2}
                    ]
                })
            );
            expect(screen.getByText('Nothing to chart')).toBeTruthy();
            expect(
                screen.getByText(
                    "series[0]: dates '2024-01-31' and '2025-01-31' both show as category 'Jan' - " +
                        'use a categoryFormat that keeps them apart'
                )
            ).toBeTruthy();
        });

        it('says rows repeat a category whose values differ only in type', () => {
            renderInHost(
                chatUiCategoryChart({
                    ...inlineProps(),
                    categoryField: 'year',
                    rows: [
                        {year: 2024, pnl: 1},
                        {year: '2024', pnl: 2}
                    ]
                })
            );
            expect(screen.getByText('Nothing to chart')).toBeTruthy();
            expect(
                screen.getByText(
                    "series[0]: rows repeat category '2024' - aggregate them first, or set splitBy"
                )
            ).toBeTruthy();
        });

        it('says when rows repeat a category for one value of a split', () => {
            renderInHost(
                chatUiCategoryChart({
                    ...inlineProps(),
                    series: [{field: 'pnl', splitBy: 'fund'}],
                    rows: [...FUND_ROWS, {sector: 'Energy', fund: 'Beta', pnl: 1}]
                })
            );

            expect(
                screen.getByText(
                    "series[0]: rows repeat category 'Energy' for fund 'Beta' - aggregate them first"
                )
            ).toBeTruthy();
        });

        it('notes split values past the limit, which it does not draw', () => {
            const models = trackChartModels(),
                manyFunds = Array.from({length: 25}, (_, idx) => ({
                    sector: 'Technology',
                    fund: `F${idx}`,
                    pnl: idx
                }));
            renderInHost(
                chatUiCategoryChart({
                    ...inlineProps(),
                    series: [{field: 'pnl', splitBy: 'fund'}],
                    rows: manyFunds
                })
            );
            const model = models()[0];

            expect(model.resolvedSeries).toHaveLength(20);
            expect(screen.getByText('fund has 25 values - showing the first 20')).toBeTruthy();
        });

        it('says an artifact past its row limit is too large, and offers the table', () => {
            const registry = sectorRegistry();
            renderInHost(
                chatUiCategoryChart({
                    title: 'P&L',
                    categoryField: 'sector',
                    series: ['pnl'],
                    load: loadFor(registry, 'pnl-1', {maxRows: 2}),
                    registry
                })
            );

            expect(
                screen.getByText(
                    `This result has ${SECTOR_ROWS.length} rows, and charts plot up to 2.`
                )
            ).toBeTruthy();
            expect(screen.getByRole('button', {name: 'Show as Table'})).toBeTruthy();
        });

        it('loads only the columns it plots, from a catalog, and draws them', async () => {
            const specs: ChatDataLoadSpec[] = [],
                artifact = {...sectorRegistry().get('pnl-1'), rows: undefined},
                registry = new ChatArtifactRegistry({
                    dataSource: {
                        loadAsync: async spec => {
                            specs.push(spec);
                            return {columns: artifact.columns, rows: SECTOR_ROWS, totalRows: 0};
                        }
                    },
                    artifacts: [artifact]
                }),
                catalog = new ChatUiCatalog({
                    components: [chatUiCategoryChartSpec()],
                    artifacts: () => registry
                }),
                models = trackChartModels();
            onTestFinished(() => registry.destroy());
            renderInHost(
                fragment(
                    catalog.renderDocument(
                        toChatUiDocument('categoryChart', {
                            title: 'P&L',
                            data: 'pnl-1',
                            categoryField: 'sector',
                            series: ['pnl']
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
                {columns: ['sector', 'pnl'], offset: 0, limit: SECTOR_ROWS.length, sortBy: []}
            ]);
        });

        it('defaults its type to the first allowed series type, where seriesTypes has no column', async () => {
            expect(chatUiCategoryChartSpec().props.properties.type.description).toContain(
                'Default "column".'
            );
            const spec = chatUiCategoryChartSpec({seriesTypes: ['line', 'area']}),
                catalog = new ChatUiCatalog({components: [spec]}),
                models = trackChartModels();
            expect(spec.props.properties.type.description).toContain('Default "line".');
            expect(spec.props.properties.type.enum).toEqual(['bar', 'line', 'area', 'pie']);

            renderInHost(
                fragment(
                    catalog.renderDocument(
                        toChatUiDocument('categoryChart', {
                            title: 'P&L',
                            data: SECTOR_ROWS,
                            categoryField: 'sector',
                            series: ['pnl']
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

            await vi.waitFor(() => expect(models()[0]).toBeTruthy());
            expect(models()[0].type).toBe('line');
        });

        it('shows rows as loading while they are placeholders', () => {
            renderInHost(chatUiCategoryChart({...inlineProps(), rows: [], isLoading: true}));

            expect(screen.getByText('Loading rows…')).toBeTruthy();
            expect(screen.queryByText('No rows to chart')).toBeNull();
        });

        it('keeps its chart for new rows of the same columns, as from a Query that runs again', () => {
            const models = trackChartModels();
            const {rerender} = renderInHost(chatUiCategoryChart(inlineProps())),
                model = models()[0],
                newRows = SECTOR_ROWS.map(it => ({...it, pnl: it.pnl * 2, extra: 1}));

            rerender(
                inHost(
                    chatUiCategoryChart({
                        ...inlineProps(),
                        rows: newRows,
                        series: [{field: 'pnl', name: 'P&L x2'}],
                        type: 'line'
                    })
                )
            );
            expect(model.isDestroyed).toBe(false);
            expect(model.store.records.map(it => it.data.pnl)).toEqual(newRows.map(it => it.pnl));
            expect(model.resolvedSeries[0].name).toBe('P&L x2');
            expect(model.type).toBe('line');

            rerender(
                inHost(
                    chatUiCategoryChart({...inlineProps(), rows: newRows, series: ['pnl', 'extra']})
                )
            );
            expect(model.isDestroyed).toBe(true);
        });

        it('ignores a bound type or stacking that is not valid, and keeps drawing', () => {
            const models = trackChartModels();
            renderInHost(
                chatUiCategoryChart({...inlineProps(), type: 'donut' as any, stacking: 3 as any})
            );
            const model = models()[0];

            expect(model.type).toBeNull();
            expect(model.stacking).toBeNull();
            expect(screen.getByRole('img', {name: 'P&L: column chart of 1 series'})).toBeTruthy();
        });

        it('names a download for its title, with characters a file system refuses as hyphens', async () => {
            const exportAsync = vi
                .spyOn(CategoryChartModel.prototype, 'localExportAsync')
                .mockResolvedValue(undefined);
            onTestFinished(() => exportAsync.mockRestore());
            renderInHost(chatUiCategoryChart({...inlineProps(), title: 'P&L: Q1/Q2'}));

            fireEvent.click(screen.getByRole('button', {name: 'Chart options'}));
            const item = await screen.findByText('Download CSV');
            fireEvent.click(item.closest('[role="menuitem"]') ?? item);
            await waitFor(() => expect(exportAsync).toHaveBeenCalledWith('P&L- Q1-Q2', 'csv'));
        });

        it('closes the side panel from its active Expand button, labeled Close', () => {
            const sidePanel = new ChatSidePanelModel();
            onTestFinished(() => sidePanel.destroy());
            renderInHost(chatUiCategoryChart(inlineProps()), {sidePanel});

            fireEvent.click(screen.getByRole('button', {name: 'Expand P&L'}));
            fireEvent.click(screen.getByRole('button', {name: 'Close P&L'}));

            expect(sidePanel.request).toBeNull();
        });

        it('destroys its chart and the registry of its inline rows when it unmounts', () => {
            const sidePanel = new ChatSidePanelModel(),
                models = trackChartModels();
            onTestFinished(() => sidePanel.destroy());
            const {unmount} = renderInHost(chatUiCategoryChart(inlineProps()), {sidePanel}),
                card = models()[0];
            fireEvent.click(screen.getByRole('button', {name: 'Expand P&L'}));
            const {registry} = sidePanel.request as ChatCategoryChartRequest;
            sidePanel.close();

            unmount();
            expect(card.isDestroyed).toBe(true);
            expect(registry.isDestroyed).toBe(true);
        });

        it("opens the full chart with its props, and writes the user's type and stacking back", () => {
            const sidePanel = new ChatSidePanelModel(),
                onPropChange = vi.fn(),
                models = trackChartModels();
            onTestFinished(() => sidePanel.destroy());
            renderInHost(chatUiCategoryChart({...inlineProps(), type: 'bar', onPropChange}), {
                sidePanel
            });
            const card = models()[0];

            fireEvent.click(screen.getByRole('button', {name: 'Expand P&L'}));
            const request = sidePanel.request as ChatCategoryChartRequest;
            expect(request).toMatchObject({
                type: 'categoryChart',
                title: 'P&L',
                props: {categoryField: 'sector', series: ['pnl'], type: 'bar'}
            });
            expect(request.registry.get(request.artifactId).totalRows).toBe(3);
            expect(screen.getByText('Expanded')).toBeTruthy();
            expect(onPropChange).not.toHaveBeenCalled();

            act(() => request.onStateChange({type: 'line', stacking: 'normal'}));
            expect(card.type).toBe('line');
            expect(card.stacking).toBe('normal');
            expect(onPropChange.mock.calls).toEqual([
                ['type', 'line'],
                ['stacking', 'normal']
            ]);
        });

        it('opens the full chart in a dialog where the chat has no side panel', async () => {
            renderInHost(chatUiCategoryChart(inlineProps()));
            fireEvent.click(screen.getByRole('button', {name: 'Expand P&L'}));
            await waitFor(() =>
                expect(
                    document.querySelector(
                        '.xh-chat-ui-expand-dialog .xh-chat-ui-category-chart-view'
                    )
                ).toBeTruthy()
            );
        });
    });

    describe('expanded view', () => {
        it("shows the formats of the artifact's columns", async () => {
            const registry = sectorRegistry({pnl: 'millions'}),
                {modelRef, built} = trackViewChartModels();
            renderInHost(
                chatUiCategoryChartView({
                    modelRef,
                    request: {
                        type: 'categoryChart',
                        artifactId: 'pnl-1',
                        registry,
                        props: {categoryField: 'sector', series: ['pnl']}
                    }
                })
            );
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            expect(built[0].series[0].format).toBe('millions');

            // A switch of type keeps the format.
            act(() => fireEvent.click(screen.getByRole('radio', {name: 'Bar'})));
            expect(built[0].series[0].format).toBe('millions');

            const models = trackChartModels();
            renderInHost(
                chatUiCategoryChart({
                    categoryField: 'sector',
                    series: ['pnl'],
                    load: loadFor(registry, 'pnl-1'),
                    registry
                })
            );
            expect(models()[0].series[0].format).toBe('millions');
        });

        it('loads the artifact, switches type in place, and destroys its chart when it unmounts', async () => {
            const registry = sectorRegistry(),
                onStateChange = vi.fn(),
                {modelRef, built} = trackViewChartModels();
            const {unmount} = renderInHost(
                chatUiCategoryChartView({
                    modelRef,
                    request: {
                        type: 'categoryChart',
                        artifactId: 'pnl-1',
                        registry,
                        title: 'P&L',
                        props: {
                            categoryField: 'sector',
                            series: ['pnl'],
                            filter: [{field: 'pnl', op: 'gt', value: 0}]
                        },
                        onStateChange
                    }
                })
            );
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            const [model] = built;
            expect(model.store.count).toBe(2);
            expect(screen.getAllByRole('radio').map(it => it.textContent)).toEqual([
                'Column',
                'Bar',
                'Line',
                'Area',
                'Pie'
            ]);

            fireEvent.click(screen.getByRole('radio', {name: 'Pie'}));
            await waitFor(() => expect(model.type).toBe('pie'));
            expect(built).toHaveLength(1);
            expect(onStateChange).toHaveBeenLastCalledWith({type: 'pie', stacking: null});

            unmount();
            expect(model.isDestroyed).toBe(true);
        });
    });

    describe('expanded view notes and types', () => {
        it('offers Waterfall after a bound type moved off it, and notes a split past its limit', async () => {
            const rows = Array.from({length: 25}, (_, idx) => ({
                    sector: 'Technology',
                    fund: `F${idx}`,
                    pnl: idx,
                    isTotal: false
                })),
                registry = new ChatArtifactRegistry({
                    artifacts: [
                        {
                            id: 'funds-1',
                            columns: [
                                {name: 'sector', type: 'string'},
                                {name: 'fund', type: 'string'},
                                {name: 'pnl', type: 'number'},
                                {name: 'isTotal', type: 'boolean'}
                            ],
                            rows,
                            totalRows: rows.length
                        }
                    ]
                });
            onTestFinished(() => registry.destroy());
            renderInHost(
                chatUiCategoryChartView({
                    request: {
                        type: 'categoryChart',
                        artifactId: 'funds-1',
                        registry,
                        title: 'P&L',
                        props: {
                            categoryField: 'sector',
                            series: [{field: 'pnl', splitBy: 'fund', sumField: 'isTotal'}],
                            type: 'column'
                        }
                    }
                })
            );

            await waitFor(() =>
                expect(screen.getByText('fund has 25 values - showing the first 20')).toBeTruthy()
            );
            expect(screen.getByRole('radio', {name: 'Waterfall'})).toBeTruthy();
        });
    });

    describe("the app's config and the model's settings", () => {
        it("passes the model's series and chart settings through, as Hoist names them", () => {
            const props = {
                categoryField: 'sector',
                series: [
                    {field: 'pnl', id: 'p'},
                    {field: 'ret', type: 'line' as const, linkedTo: 'p', lineWidth: 3},
                    {field: 'gross', dashStyle: 'dot' as const, hidden: true}
                ],
                categoryTitle: 'Sector',
                legend: {position: 'right' as const},
                tooltip: {mode: 'single' as const}
            };
            expect(toCategoryChartSpec(props)).toMatchObject({
                categoryTitle: 'Sector',
                legend: {position: 'right'},
                tooltip: {mode: 'single'},
                series: [
                    {id: 'p', field: 'pnl'},
                    {id: 'ret', field: 'ret', type: 'line', linkedTo: 'p', lineWidth: 3},
                    {id: 'gross', field: 'gross', dashStyle: 'dot', hidden: true}
                ]
            });
            expect(validateCategoryChartProps({data: 'pnl-1', ...props})).toEqual([]);
        });

        it('takes a log value axis, as Hoist does', () => {
            const props = {
                data: 'pnl-1',
                categoryField: 'sector',
                series: ['pnl'],
                axes: [{id: 'main', type: 'logarithmic' as const}]
            };
            expect(createCatalog().validate('categoryChart', props)).toEqual([]);
            expect(toCategoryChartSpec(props).axes).toEqual([{id: 'main', type: 'logarithmic'}]);
            const models = trackChartModels();
            renderInHost(chatUiCategoryChart({...inlineProps(), axes: props.axes}));
            expect(models()[0].axes).toEqual([{id: 'main', type: 'logarithmic'}]);
        });

        it("shows the model's legend where it gives a position", () => {
            const props = {
                categoryField: 'sector',
                series: ['pnl'],
                legend: {position: 'top' as const}
            };
            expect(toCategoryChartSpec(props).legend).toEqual({position: 'top', enabled: true});
        });

        it("puts the app's config between the kit's choices and the props", () => {
            setDefault('categoryChartConfig', {
                categoryTitle: 'Sector',
                legend: {position: 'top'},
                highchartsConfig: {legend: {margin: 10}}
            });
            const models = trackChartModels();
            renderInHost(chatUiCategoryChart({...inlineProps(), legend: {position: 'left'}}));

            const [model] = models();
            expect(model.categoryTitle).toBe('Sector');
            expect(model.legend).toEqual({position: 'left', enabled: true});
            // The app's Highcharts options merge over the card's own.
            expect(model.highchartsConfig).toMatchObject({
                legend: {margin: 10, padding: 4},
                xAxis: {labels: {style: {width: '80px'}}}
            });
        });

        it('gives the category axis no title by default, and the title the model sets', () => {
            const models = trackChartModels();
            renderInHost(chatUiCategoryChart(inlineProps()));
            renderInHost(chatUiCategoryChart({...inlineProps(), categoryTitle: 'Sector'}));
            expect(models().map(it => it.categoryTitle)).toEqual(['', 'Sector']);
        });

        it("hides the expanded chart's switches as the app or the model says", async () => {
            setDefault('showTypeSwitch', false);
            const {modelRef, built} = trackViewChartModels();
            const {unmount} = renderInHost(
                chatUiCategoryChartView({modelRef, request: fundRequest()})
            );
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            expect(screen.queryByRole('radio', {name: 'Bar'})).toBeNull();
            expect(screen.getByRole('radio', {name: 'Stacked'})).toBeTruthy();
            unmount();

            renderInHost(
                chatUiCategoryChartView({
                    modelRef,
                    request: fundRequest({showTypeSwitch: true, showStackingSwitch: false})
                })
            );
            await waitFor(() => expect(screen.getByRole('radio', {name: 'Bar'})).toBeTruthy());
            expect(screen.queryByRole('radio', {name: 'Stacked'})).toBeNull();
        });

        it('draws the type the switch shows, for a series that repeats the chart type', async () => {
            const {modelRef, built} = trackViewChartModels();
            renderInHost(
                chatUiCategoryChartView({
                    modelRef,
                    request: sectorRequest({
                        series: [{field: 'pnl', type: 'column', colorBy: 'sign'}],
                        type: 'column'
                    })
                })
            );
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            const types = () => built.at(-1).resolvedSeries.map(it => it.type);
            expect(types()).toEqual(['column']);

            act(() => fireEvent.click(screen.getByRole('radio', {name: 'Line'})));
            expect(types()).toEqual(['line']);
            act(() => fireEvent.click(screen.getByRole('radio', {name: 'Area'})));
            expect(types()).toEqual(['area']);
            // A pie fits one series, typed or not.
            expect(screen.getByRole('radio', {name: 'Pie'})).toBeTruthy();
        });

        it('takes the type that every series sets as the chart type, where the chart sets none', () => {
            const models = trackChartModels();
            renderInHost(
                chatUiCategoryChart({
                    ...inlineProps(),
                    type: undefined,
                    series: [{field: 'pnl', type: 'line'}]
                })
            );
            expect(models()[0].type).toBe('line');
            expect(models()[0].resolvedSeries.map(it => it.type)).toEqual(['line']);
        });

        it('keeps a shared series type that is not a chart type on the series', () => {
            const series = [{field: 'pnl', type: 'donut' as any}];
            expect(getUniformSeriesType(series)).toBeNull();
            expect(toCategorySeriesSpecs(series)[0]).toMatchObject({type: 'donut'});
        });

        it('offers only the types that draw as labeled, where the series set different types', async () => {
            const {modelRef, built} = trackViewChartModels();
            renderInHost(
                chatUiCategoryChartView({
                    modelRef,
                    request: sectorRequest({
                        series: ['pnl', {field: 'pnl', name: 'Trend', type: 'line'}],
                        type: 'column'
                    })
                })
            );
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            expect(built[0].resolvedSeries.map(it => it.type)).toEqual(['column', 'line']);
            // Column and Bar draw as labeled. Line and Area would leave the typed series as it is.
            expect(screen.getByRole('radio', {name: 'Bar'})).toBeTruthy();
            expect(screen.queryByRole('radio', {name: 'Line'})).toBeNull();
            expect(screen.queryByRole('radio', {name: 'Area'})).toBeNull();
            act(() => fireEvent.click(screen.getByRole('radio', {name: 'Bar'})));
            expect(built.at(-1).type).toBe('bar');
            expect(built.at(-1).resolvedSeries.map(it => it.type)).toEqual(['column', 'line']);
        });

        it("keeps a card unstacked, over the app's default, once the user picks none", () => {
            setDefault('categoryChartConfig', {stacking: 'normal'});
            const sidePanel = new ChatSidePanelModel(),
                models = trackChartModels(),
                onPropChange = vi.fn(),
                props = {
                    ...inlineProps(),
                    series: [{field: 'pnl', splitBy: 'fund'}],
                    rows: FUND_ROWS,
                    onPropChange
                };
            onTestFinished(() => sidePanel.destroy());
            const {rerender} = renderInHost(chatUiCategoryChart(props), {sidePanel});
            expect(models()[0].stacking).toBe('normal');

            fireEvent.click(screen.getByRole('button', {name: 'Expand P&L'}));
            const request = sidePanel.request as ChatCategoryChartRequest;
            expect(request.props.stacking).toBe('normal');
            act(() => request.onStateChange({type: 'bar', stacking: null}));
            expect(models()[0].stacking).toBeNull();
            expect(onPropChange).toHaveBeenCalledWith('stacking', null);
            expect(onPropChange).toHaveBeenCalledWith('type', 'bar');

            // The props the chat writes back, then new rows, as a Query that runs again.
            rerender(
                inHost(chatUiCategoryChart({...props, type: 'bar', stacking: null}), sidePanel)
            );
            rerender(
                inHost(
                    chatUiCategoryChart({
                        ...props,
                        type: 'bar',
                        stacking: null,
                        rows: FUND_ROWS.map(it => ({...it, pnl: it.pnl + 1}))
                    }),
                    sidePanel
                )
            );
            expect(models()[0].stacking).toBeNull();
        });

        it("keeps the user's stacking over the app's default stacking", async () => {
            setDefault('categoryChartConfig', {stacking: 'normal'});
            const {modelRef, built} = trackViewChartModels();
            renderInHost(
                chatUiCategoryChartView({modelRef, request: fundRequest({stacking: 'normal'})})
            );
            await waitFor(() => expect(built.length).toBeGreaterThan(0));
            expect(built[0].stacking).toBe('normal');
            act(() => fireEvent.click(screen.getByRole('radio', {name: 'Unstacked'})));
            expect(built[0].stacking).toBeNull();
        });
    });

    describe('in OpenUI Lang', () => {
        it('parses a positional call over a Query result, which validates and renders', async () => {
            let resolveRows: (value: PlainObject) => void;
            const getPnl = {
                    name: 'get_pnl',
                    parameters: {type: 'object', properties: {}},
                    execute: vi.fn(() => new Promise<PlainObject>(it => (resolveRows = it)))
                },
                catalog = new ChatUiCatalog({
                    components: [chatUiStackSpec(), chatUiCategoryChartSpec()],
                    textFormats: [openUiLangFormat({root: 'stack', queryTools: ['get_pnl']})],
                    modes: ['openui']
                }),
                program =
                    'root = Stack([chart])\n' +
                    'pnl = Query("get_pnl", {}, {rows: []})\n' +
                    'chart = CategoryChart(pnl.rows, "sector", ["pnl"], "P&L", "bar")',
                [segment] = catalog.parseText(program, {messageId: 'm1', partId: 'p1'});

            expect(segment.type).toBe('document');
            expect((segment as ChatUiDocumentSegment).document.elements.chart).toMatchObject({
                component: 'categoryChart',
                props: {categoryField: 'sector', series: ['pnl'], type: 'bar', title: 'P&L'}
            });

            const chatModel = new ChatModel({
                    tools: [getPnl],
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

            // The Query's defaults are placeholders until its first result.
            expect(screen.getByText('Loading rows…')).toBeTruthy();
            await waitFor(() => expect(getPnl.execute).toHaveBeenCalledOnce());
            expect(screen.queryByText('No rows to chart')).toBeNull();

            resolveRows({rows: SECTOR_ROWS});
            await waitFor(() =>
                expect(screen.getByRole('img', {name: 'P&L: bar chart of 1 series'})).toBeTruthy()
            );
            expect(document.body.textContent).not.toContain('could not be displayed');
        });

        it('lets a bound type move off a waterfall and back', () => {
            const sidePanel = new ChatSidePanelModel(),
                models = trackChartModels(),
                catalog = new ChatUiCatalog({
                    components: [chatUiStackSpec(), chatUiCategoryChartSpec()],
                    textFormats: [openUiLangFormat({root: 'stack', bindings: true})],
                    modes: ['openui']
                }),
                program =
                    'root = Stack([chart])\n' +
                    '$t = "waterfall"\n' +
                    'chart = CategoryChart([{step: "Open", amt: 10}, {step: "Trades", amt: 5}, ' +
                    '{step: "Close", isTotal: true}], "step", [{field: "amt", sumField: "isTotal"}], ' +
                    '"Bridge", $t)',
                [segment] = catalog.parseText(program, {messageId: 'm1', partId: 'p1'});
            onTestFinished(() => sidePanel.destroy());
            hostModel = new ChatModel({
                initialMessages: [{id: 'm1', role: 'assistant', parts: []}],
                transport: new ScriptedChatTransport()
            });
            const chatModel = hostModel,
                context: ChatUiDocumentContext = {
                    chatModel,
                    messageId: 'm1',
                    part: {type: 'text', id: 'p1', text: program, state: 'done'},
                    isPartial: false
                },
                lastType = () => models().at(-1).type;
            onTestFinished(() => chatModel.destroy());
            render(inHost(div({children: catalog.renderSegment(segment, context)}), sidePanel));
            expect(lastType()).toBe('waterfall');

            fireEvent.click(screen.getByRole('button', {name: 'Expand Bridge'}));
            const request = sidePanel.request as ChatCategoryChartRequest;
            act(() => request.onStateChange({type: 'column', stacking: null}));
            expect(document.body.textContent).not.toContain('could not be displayed');
            expect(lastType()).toBe('column');

            act(() => request.onStateChange({type: 'waterfall', stacking: null}));
            expect(document.body.textContent).not.toContain('could not be displayed');
            expect(lastType()).toBe('waterfall');
        });

        it('reports a model slip with a message it can act on', () => {
            const catalog = new ChatUiCatalog({
                    components: [chatUiStackSpec(), chatUiCategoryChartSpec()],
                    textFormats: [openUiLangFormat({root: 'stack'})],
                    modes: ['openui']
                }),
                program =
                    'root = Stack([chart])\n' +
                    'chart = CategoryChart("pnl-1", "sector", ["pnl", "mv"], "Mix", "pie")',
                [segment] = catalog.parseText(program, {messageId: 'm1', partId: 'p1'}),
                {document} = segment as ChatUiDocumentSegment;

            expect(catalog.validateDocument(document)).toContain(
                'elements.chart.props.series: a pie chart takes exactly one series'
            );
        });
    });
});

//------------------
// Helpers
//------------------
const SECTOR_ROWS = [
        {sector: 'Technology', pnl: 1_200_000, ret: 0.04},
        {sector: 'Energy', pnl: -300_000, ret: -0.02},
        {sector: 'Financials', pnl: 450_000, ret: 0.01}
    ],
    FUND_ROWS = [
        {sector: 'Technology', fund: 'Alpha', pnl: 700_000},
        {sector: 'Technology', fund: 'Beta', pnl: 500_000},
        {sector: 'Energy', fund: 'Alpha', pnl: -100_000},
        {sector: 'Energy', fund: 'Beta', pnl: -200_000}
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

// A request for an expanded chart of P&L by sector, one row per sector.
function sectorRequest(props: PlainObject = {}): ChatCategoryChartRequest {
    return {
        type: 'categoryChart',
        artifactId: 'pnl-1',
        registry: sectorRegistry(),
        props: {categoryField: 'sector', series: ['pnl'], ...props}
    };
}

// A request for an expanded chart of P&L by sector, split by fund.
function fundRequest(props: PlainObject = {}): ChatCategoryChartRequest {
    const registry = new ChatArtifactRegistry({
        artifacts: [
            {
                id: 'funds-1',
                columns: [
                    {name: 'sector', type: 'string'},
                    {name: 'fund', type: 'string'},
                    {name: 'pnl', type: 'number'}
                ],
                rows: FUND_ROWS,
                totalRows: FUND_ROWS.length
            }
        ]
    });
    onTestFinished(() => registry.destroy());
    return {
        type: 'categoryChart',
        artifactId: 'funds-1',
        registry,
        props: {categoryField: 'sector', series: [{field: 'pnl', splitBy: 'fund'}], ...props}
    };
}

function inlineProps(): ChatUiCategoryChartProps {
    return {title: 'P&L', categoryField: 'sector', series: ['pnl'], rows: SECTOR_ROWS};
}

function rows(count: number): PlainObject[] {
    return Array.from({length: count}, (_, idx) => ({sector: `S${idx}`, pnl: idx}));
}

function createCatalog(opts: {maxRows?: number} = {}): ChatUiCatalog {
    return new ChatUiCatalog({components: [chatUiCategoryChartSpec(opts)]});
}

// The chart model of each chart card rendered from here on, in the order rendered. Each card's
// own model holds its current chart model.
function trackChartModels(): () => CategoryChartModel[] {
    const onLinked = vi.spyOn(ChatUiChartCardModel.prototype, 'onLinked');
    onTestFinished(() => onLinked.mockRestore());
    return () =>
        (onLinked.mock.contexts as ChatUiChartCardModel<CategoryChartModel>[]).map(
            it => it.chartModel
        );
}

// The chart models that an expanded chart builds, in the order built. Pass `modelRef` to the
// view: its local model holds its current chart model.
function trackViewChartModels(): {
    modelRef: (model: HoistModel) => void;
    built: CategoryChartModel[];
} {
    const built: CategoryChartModel[] = [];
    return {
        built,
        modelRef: model => {
            if (!model) return;
            const view = model as ChatUiChartViewModel<
                    CategoryChartModel,
                    ChatCategoryChartRequest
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

// Rows of one series over the same month of two years, with a date format on the month column.
function monthFrame(fmt: string): ChatDataFrame {
    return {
        columns: [
            {name: 'month', type: 'date', format: fmt ? {name: 'date', fmt} : undefined},
            {name: 'pnl', type: 'number'}
        ],
        rows: [
            {month: LocalDate.get('2024-01-31').timestamp, pnl: 1},
            {month: LocalDate.get('2025-01-31').timestamp, pnl: 2}
        ],
        totalRows: 2
    };
}

function sectorRegistry(formats: Record<string, FormatRef> = {}): ChatArtifactRegistry {
    const artifact: ChatArtifact = {
            id: 'pnl-1',
            columns: [
                {name: 'sector', type: 'string'},
                {name: 'pnl', type: 'number', format: formats.pnl},
                {name: 'ret', type: 'number'}
            ],
            rows: SECTOR_ROWS,
            totalRows: SECTOR_ROWS.length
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
