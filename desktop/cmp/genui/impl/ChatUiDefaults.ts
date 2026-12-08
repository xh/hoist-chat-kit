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
    pageSize: 1_000
};

/**
 * The default of the `maxRows` option of each chart spec: the most rows a chart by reference
 * loads. Its `dataProps` read the option, so that the load and the prompt agree.
 * @internal
 */
export const DEFAULT_CHART_MAX_ROWS = 5_000;

/**
 * The object behind `ChatUiChart.defaults`.
 * @internal
 */
export const CHAT_UI_CHART_DEFAULTS: ChatUiChartDefaults = {
    maxInlineSeries: 5,
    maxInlinePoints: 500
};
