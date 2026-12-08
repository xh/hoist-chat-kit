import type {ChartColor} from '@xh/hoist/cmp/chart';
import type {GridConfig} from '@xh/hoist/cmp/grid';
import type {ChatTableRequest} from '../../../core';
import type {ChatArtifact, ChatLoadPlan} from '../../../genui';

/** Options shared by the factories of the built-in generative UI components. */
export interface ChatUiSpecOptions {
    /**
     * Name of the component in its catalog, and in documents and programs. A standalone
     * component also has a tool: `show_<name>` for a name you give, and a default tool for the
     * default name, such as `show_grid` or `show_stat_card_strip`. Defaults to the component's own
     * name, such as `grid`, `chart` or `tabContainer`.
     */
    name?: string;

    /**
     * What the component shows and when to use it, for the model. Replaces the default
     * description - describe the app's data here, so the model knows when the component fits.
     */
    description?: string;
}

/** Hoist intents that a component can use to color a value or a tile. */
export type ChatUiIntent = 'none' | 'primary' | 'success' | 'warning' | 'danger';

/** App-wide settings of the result table - see `ChatUiGrid.defaults`. */
export interface ChatUiGridDefaults {
    /**
     * Most rows a table by reference loads, for its card and its full grid. A larger result shows
     * a preview, and a full grid that pages from a source that sorts. The load and the checks at
     * `execute` read it live. The prompt and tool descriptions state it as it was when the
     * catalog was built, so set it first. Default 50,000.
     */
    maxRows: number;

    /** Most rows the inline preview shows. Default 8. */
    previewRows: number;

    /**
     * Most columns the inline preview shows: the first of the view's columns, which are all a
     * card by reference loads. It shows fewer where they do not fit at 110 px each, and 3 at
     * compact density. The first column always shows. Default 6.
     */
    previewColumns: number;

    /** Rows per page of a full grid that pages a result over `maxRows`. Default 1,000. */
    pageSize: number;

    /**
     * Config for the full grid's Hoist `GridModel`, merged over the kit's own: a partial
     * `GridConfig`, or a function of the request, the artifact and the plan that returns one. Read
     * as each full grid builds its model. Default null.
     *
     * The app can set any key, such as `contextMenu`, `colChooserModel`, `autosizeOptions`,
     * `emptyText`, `selModel` or `exportOptions`, which merge over the kit's, so its filename
     * stays unless the app sets one. The kit keeps the keys the load rule owns: `store`,
     * `columns`, `sortBy` and `externalSort`, and `enableExport` false for a grid that pages.
     */
    fullGridConfig: Partial<GridConfig> | ((context: ChatUiFullGridContext) => Partial<GridConfig>);
}

/** Passed to a `ChatUiGrid.defaults.fullGridConfig` function. */
export interface ChatUiFullGridContext {
    /** The table request the full grid shows. */
    request: ChatTableRequest;

    /** The artifact it shows. */
    artifact: ChatArtifact;

    /** The plan of its load - `paged` for a grid that pages. */
    plan: ChatLoadPlan;
}

/** App-wide settings of the chart - see `ChatUiChart.defaults`. */
export interface ChatUiChartDefaults {
    /**
     * Most rows a chart by reference loads - the chart, and the time series, category and XY
     * charts, in the card and expanded. A larger result takes a top within the limit, where the
     * chart has one, or shows why it cannot be charted. The load and the checks at `execute` read
     * it live. The prompt and tool descriptions state it as it was when the catalog was built, so
     * set it first. Default 5,000.
     */
    maxRows: number;

    /** Most series an inline chart draws. The expanded chart draws them all. Default 5. */
    maxInlineSeries: number;

    /**
     * Most points per series an inline chart draws. A longer series is sampled down, and the
     * expanded chart draws it in full. Default 500.
     */
    maxInlinePoints: number;

    /**
     * Colors of the values of some columns, by column name and then value, such as
     * `{sector: {Technology: '#1f77b4', Energy: 'series4'}}`. Colors are Hoist chart colors. Each
     * time series, category and XY chart applies them: a series split by a listed column colors
     * each split by its value. A pie colors each slice, and a chart with one series of columns
     * or bars each column, by the value of its category column. A chart with more series, a
     * split, sign colors or another series type does not color its categories. The legacy chart
     * of `chatUiChartSpec()` takes none. A value not listed takes a palette color, or the series'
     * color for a column. A spec's `valueColors` option overrides it. The model never writes
     * colors. Read as each chart draws. Default null, for none.
     */
    valueColors: ChatUiValueColors;

    /**
     * Most series one split series draws, one per value of its `splitBy`, in order of first
     * appearance. A chart with more values draws the first ones and says so in its footer. Applies
     * to the time series, category and XY charts. A spec's `splitLimit` option overrides it. Read
     * as each chart draws. Default 20.
     */
    splitLimit: number;
}

/**
 * Colors of the values of columns, by column name and then value - see
 * `ChatUiChartDefaults.valueColors`. For text values. Key a value as it shows in a category
 * label. A split by a date column is not supported.
 */
export type ChatUiValueColors = Record<string, Record<string, ChartColor>>;
