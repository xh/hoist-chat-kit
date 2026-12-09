import type {ChatUiChartDefaults, ChatUiGridDefaults} from '../Types';

/**
 * The object behind `ChatUiGrid.defaults`, here so that the full table can read it without
 * importing the grid.
 * @internal
 */
export const CHAT_UI_GRID_DEFAULTS: ChatUiGridDefaults = {
    maxRows: 50_000,
    previewRows: 8,
    previewColumns: 6,
    pageSize: 1_000,
    fullGridConfig: null
};

/**
 * The object behind `ChatUiChart.defaults`.
 * @internal
 */
export const CHAT_UI_CHART_DEFAULTS: ChatUiChartDefaults = {
    maxRows: 5_000,
    maxInlineSeries: 5,
    maxInlinePoints: 500,
    valueColors: null,
    splitLimit: 20,
    timeSeriesChartConfig: null,
    categoryChartConfig: null,
    xyChartConfig: null,
    showRebaseSwitch: true,
    showTypeSwitch: true,
    showStackingSwitch: true
};
