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
}

/** App-wide settings of the chart - see `ChatUiChart.defaults`. */
export interface ChatUiChartDefaults {
    /**
     * Most rows a chart by reference loads - the chart, the time series chart and the category
     * chart, in the card and expanded. A larger result takes a top within the limit, where the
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
}
