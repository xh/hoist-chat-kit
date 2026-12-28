# Desktop Generative UI Components

> **Experimental.** The APIs of these components and their specs can change in a minor release. See
> the [`/genui/`](../../../genui/README.md) README for the catalog they plug into.

| Section | Description |
|---------|-------------|
| [Overview](#overview) | What the built-in components are for |
| [Architecture](#architecture) | How a factory becomes a rendered component, and the two tiers |
| [Usage](#usage) | Grids, charts, stat cards, record cards, nested answers, forms and inputs, config and direct use |
| [Extension Points](#extension-points) | Renaming, limiting, coloring, and writing your own |
| [Common Pitfalls](#common-pitfalls) | Mistakes that compile but misbehave |
| [Related Packages](#related-packages) | The catalog, the chat components, and Hoist packages |

## Overview

The `/desktop/cmp/genui/` package holds ready-made components for generative UI. A model shows them
inline in its reply, so it can answer with real Hoist UI in place of long tables of text.

Each component comes from a factory that returns a spec for a `ChatUiCatalog`. The spec holds a
props schema, checks, a description for the model and a render function. Add the specs you want to a
catalog, next to your own.

The components cover these needs:

- **Results** - a table, and charts over time, over categories, or of one measure against another.
  The model writes the rows, or names a result that a tool produced and never copies it.
- **Figures and records** - stat cards, a record card with follow-up actions, a property table,
  progress bars and a treemap.
- **Nested answers** - a stack, tabs, cards, callouts, badges, icons, separators and markdown.
- **Input** - a form, a button and inputs, over Hoist's own.

The components render Hoist components and follow the app's light or dark theme. They format values
with Hoist's named formats. They also fill in as the model writes them.

Import from `@xh/hoist-chat-kit/desktop/cmp/genui`.

## Architecture

```
chatUiGridSpec(options)        # Factory: an app calls it, with limits and a description
    └── ChatUiComponentSpec    # Props schema, checks, description, render
        └── ChatUiCatalog      # Tools, prompt text, documents
            └── ChatUiGrid     # The component in the reply
                └── ChatUiTableView    # The expanded view
```

Two parties set the props of a component. The app sets the options of the factory and the app-wide
defaults. The model writes the props in the spec's schema. In the source, `ChatUiGridSpecOptions`
holds the options and `ChatUiGridSpecProps` holds what the model writes. The other components follow
the same names.

A **standalone** spec becomes a tool named `show_<name>`, such as `show_grid`. A default name in
camel case has a tool name in snake case, such as `show_stat_card_strip`. When the model calls the
tool, the catalog checks the props, then calls the spec's `render`.

A spec with `standalone: false` has no tool or tag of its own. It shows only inside a nested answer:
a `show_ui` document, an `xh.chat.ui` data part, or a text format that writes documents. The layout
components, the progress bar, the property table, the form and the inputs are such specs. The
callout and the treemap are standalone.

While the model writes the props, `render` runs with `isPartial: true` and props that may be cut
short. Each component then shows only what is complete:

- A table shows skeleton rows, then the rows written so far. It leaves out the last row until the
  props are complete, as that row may still be missing values.
- `ChatUiChart` waits for its type and axes, then updates its points in place. The time series,
  category and XY charts wait for the complete props.
- Stat cards, record fields, labeled values and treemap boxes each show once they are complete.
- A stack, a tab container and a markdown component show their content as it arrives.
- A card mounts its children once its props are complete, so one that starts collapsed never shows
  open first.

A table or chart card keeps the height it will need from the moment its type is known. Nothing below
it moves when the data lands.

### Two tiers

A table or a chart has two tiers. The inline tier is a compact card in the reply. Expand opens the
full tier over the whole result.

| Card | Inline tier | Full tier |
|------|-------------|-----------|
| Table | A plain HTML table of the first rows and columns | `ChatUiTableView`: one Hoist `Grid`, with find, a column chooser and export. It pages through a result too large to load whole. |
| Chart | A Hoist `Chart` with a limited number of series and sampled points | `ChatUiChartView`: every series in full, with switchers for the type and the axes |
| Time series chart | A Hoist time series chart | `ChatUiTimeSeriesChartView`: the same chart, by default with a navigator, range buttons and a rebase switch |
| Category chart | A Hoist category chart | `ChatUiCategoryChartView`: the same chart, by default with switches for the type and the stacking |
| XY chart | A Hoist XY chart | `ChatUiXYChartView`: the same chart, with zoom on both axes |

The table preview is not an ag-Grid instance, so a long thread with many tables stays light. Its
cells use the same formatter as the full grid. A completed table with rows has Expand in its header,
unless the result is too large for the full grid. View Full Table shows in the footer only where the
preview leaves out rows or columns.

The full tier opens as a request in the chat's side panel - see `ChatSidePanelHost`. `ChatWorkspace`
publishes one. Where no side panel is in model context, or it has no room, the full tier opens in a
dialog. Closing the side panel returns focus to the button that opened it.

## Usage

Toolbox shows these components in its Chat Kit tab. See
[`genUiDemo.ts`](https://github.com/xh/toolbox/blob/develop/client-app/src/desktop/tabs/chatkit/conversations/genUiDemo.ts)
for inline answers, and
[`dataByReferenceDemo.ts`](https://github.com/xh/toolbox/blob/develop/client-app/src/desktop/tabs/chatkit/conversations/dataByReferenceDemo.ts)
for large results by reference.

### Add the components to a catalog

Create the catalog once, then give it to the `ChatModel` and its instructions to the model:

```typescript
import {ChatModel} from '@xh/hoist-chat-kit/core';
import {
    chatUiGridSpec,
    chatUiRecordCardSpec,
    chatUiStatCardStripSpec,
    chatUiTimeSeriesChartSpec
} from '@xh/hoist-chat-kit/desktop/cmp/genui';
import {ChatUiCatalog} from '@xh/hoist-chat-kit/genui';
import {AnthropicCodec, HoistChatTransport} from '@xh/hoist-chat-kit/transport';

const catalog = new ChatUiCatalog({
    components: [
        chatUiStatCardStripSpec(),
        chatUiGridSpec({maxRows: 50}),
        chatUiTimeSeriesChartSpec(),
        chatUiRecordCardSpec()
    ],
    instructions: 'Use a grid for positions and trades, and a chart for performance over time.'
});

const chatModel = new ChatModel({
    transport: new HoistChatTransport({
        url: 'llm/stream',
        codec: new AnthropicCodec({system: `${appPrompt}\n\n${catalog.instructions}`})
    }),
    tools: appTools,
    catalog
});
```

The charts and the treemap need Highcharts, which the app installs in its `Bootstrap.ts` as for any
Hoist chart. Some need an extra Highcharts module. See [Common Pitfalls](#common-pitfalls).

Each component a reply shows costs a model call, a step, and the tokens of its props on every later
step. See [Each render is a model call](../../../genui/README.md#each-render-is-a-model-call). Keep
limits such as `maxRows` and `maxPoints` as low as the use allows.

### Set app-wide defaults

`ChatUiGrid.defaults` and `ChatUiChart.defaults` hold the limits and the config that apply to every
spec. Set them once at startup, before you build the specs and the catalog:

```typescript
ChatUiGrid.defaults.maxRows = 20_000;
ChatUiChart.defaults.maxRows = 2_000;
// With a data source that sets `sorts: true`.
ChatKit.defaults.sourceSorts = true;
const catalog = new ChatUiCatalog({components});
```

The order matters for the two `maxRows` limits. The specs and the catalog write each one into the
schema, the prompt and the tool descriptions as they are built. The load reads it live, so a later
change would leave the prompt stating the old limit.

See `ChatUiGridDefaults` and `ChatUiChartDefaults` for every setting.

### Show a grid

The model declares typed columns, then sends rows keyed by column field:

```json
{
    "title": "Top positions",
    "columns": [
        {"field": "symbol", "headerName": "Symbol"},
        {"field": "pnl", "headerName": "P&L ($M)", "type": "number",
            "format": {"name": "millions", "precision": 2, "prefix": "$", "ledger": true}},
        {"field": "price", "type": "number", "format": "price"},
        {"field": "weight", "type": "number", "format": {"name": "percent", "precision": 1}},
        {"field": "tradeDate", "type": "date", "format": {"name": "date", "fmt": "MMM D"}}
    ],
    "rows": [{"symbol": "AAPL", "pnl": 1250000, "price": 227.52, "weight": 0.082, "tradeDate": "2026-10-01"}],
    "sortBy": "pnl|desc"
}
```

The type of a column decides how the preview and the full grid show each cell:

| Type | Values | Shown as |
|------|--------|----------|
| `string` | Any value | Text |
| `number` | Numbers | The column's number `format`, right-aligned. Default `number`. |
| `date` | `YYYY-MM-DD` strings | The column's date `format`. Default `YYYY-MM-DD`. |
| `boolean` | `true` or `false` | A check mark for `true`, blank otherwise |

The columns of an artifact can also be `integer` or `datetime`. An `integer` shows whole numbers by
default, and a `datetime` shows its date and time.

A value that does not fit its column's type fails the call, so the model can correct it. So does a
format of the wrong type, such as a date format on a number column.

The preview shows the first rows after `sortBy`, and the columns in the model's order. It shows as
many columns as fit, up to the preview limit, and fewer at compact density. The first column always
shows. The footer states what the preview leaves out, as "Showing 8 of 30 rows · 6 of 8 columns". A
long text cell shows its full value in a tooltip.

The download in the footer exports every row of the result, not just the preview. The full grid's
Export does the same for the rows its view shows. An export keeps each number as a value. It writes
each date in the full default form of its type, whatever format the column shows. A table by
reference exports only a result it can load whole.

### Show a table by reference

For a result that a tool produced, give the table an artifact in place of rows. Create the spec with
`byReference: true`:

```typescript
chatUiGridSpec({byReference: true})
```

The model then writes the artifact's id and a `ChatDataView` over it, and never copies the rows:

```json
{
    "title": "Largest positions",
    "data": "positions-1",
    "columns": [
        "symbol",
        "desk",
        {"name": "gross", "label": "Gross ($M)", "format": {"name": "millions", "precision": 1}},
        {"name": "pnl", "format": {"name": "number", "prefix": "$", "precision": 0, "ledger": true}}
    ],
    "sortBy": "gross|desc"
}
```

The card loads only what it shows: the first rows in the view's sort, and the first columns of the
view. It loads after its props complete, and once it first scrolls into view. Rows the artifact
holds inline load nothing. A view the card cannot preview cheaply, such as a filter, loads the whole
result, then keeps only the preview rows. The footer states exact counts and what the view did, as
"Showing 8 of 37 matching rows" or "Top 20 by P&L".

Expand opens the full grid, which loads every column of the result. The view's columns show in its
order, and the rest start hidden in the column chooser. What it loads depends on the size of the
result, against `ChatUiGrid.defaults.maxRows`:

- **Within the limit.** The grid loads the whole result in one request. Sort, Find, the column
  chooser and export cover every row. The view's filter and top show as a chip the user can clear.
  The status bar says what a top keeps, as "Top 20 by P&L of 85,000 rows".
- **A top within the limit.** The grid loads just the top rows. They come in the view's sort from a
  source that sorts, or else in the result's own order. Those rows are the whole answer, so the grid
  works on them at any result size. It has no chip to clear, as the browser holds no other rows.
- **Over the limit, from a source that sorts.** The grid pages through the result. A header sort
  loads again from the first row, in the new order. Load Next loads the next page, up to the limit,
  then says "Loaded the first 50,000 of 85,000. Narrow the result to see more." A paged grid has no
  Find, filter, top or export, as each would cover only the rows loaded. Absolute value sort is off.
- **Anything else.** The view needs the whole result and the result is too large, so the plan is
  refused. The card says why, and has no Expand.

An artifact that holds all its rows inline shows whole at any size.

A preview that cannot show keeps its height and says why. It offers only the actions that can work.
Rows that failed to load get Retry. An artifact that is gone gets none, and nor does a view that the
result cannot answer. The reason names the row count and the limit, as "This result has 85,000 rows,
and tables load up to 50,000."

The model's view must fit the result. Over the limit, it takes a sort from a source that sorts, a
top within the limit, or both, and never a filter. See
[Tell the model what a result allows](../../../genui/README.md#tell-the-model-what-a-result-allows).

### Change the full grid

Set `ChatUiGrid.defaults.fullGridConfig` to a partial Hoist `GridConfig`, or to a function of the
request, the artifact and the plan that returns one. The kit merges it over its own config:

```typescript
ChatUiGrid.defaults.fullGridConfig = ({request}) => ({
    contextMenu: ['copyCell', openTradeAction, '-', 'colChooser', 'autosizeColumns'],
    exportOptions: {filename: `${request.title ?? 'Positions'} export`}
});
```

Your `exportOptions` merge over the kit's, which keep the table's title as the filename. Set
`enableExport: false` to hide Export on every full grid. The kit keeps the keys that the load rule
owns: `store`, `columns`, `sortBy` and `externalSort`. A grid that pages never exports, whatever the
config says.

Column widths fit the rows on screen. A longer value further down shows cut off, with its full value
in a tooltip. The column menu's autosize widens the column.

### Choose a chart

Offer the model only the charts your data needs. The description of each spec tells the model when
to use its chart.

| Factory | Use it for | Data |
|---------|------------|------|
| `chatUiTimeSeriesChartSpec()` | Values over dates or times | Rows, or an artifact |
| `chatUiCategoryChartSpec()` | Values across named categories | Rows, or an artifact |
| `chatUiXYChartSpec()` | One measure against another, one point per row | Rows, or an artifact |
| `chatUiChartSpec()` | A small chart of a few values | Series the model writes out. With `byReference: true`, an artifact and a chart view. |

The first three draw Hoist's declarative chart models from a list of rows and the names of columns.
They color, format and split series alike. Prefer them for data from a tool or a query. Their
descriptions point to another chart by its purpose, not its component name. So they hold when an app
renames a component or leaves one out.

`chatUiChartSpec()` takes no rows. By reference, its chart view adds a `scatter`, and can plot the
top rows of a result over the limit. The other three refuse such a result.

### Show a chart

`chatUiChartSpec()` takes the categories and the points from the model:

```json
{
    "title": "Monthly revenue",
    "type": "column",
    "xAxis": {"categories": ["Jan", "Feb", "Mar"]},
    "yAxis": {"title": "USD", "format": {"name": "number", "prefix": "$", "precision": 0}},
    "series": [{"name": "Revenue", "data": [182000, 205000, 231000]}]
}
```

For values over time, set `xAxis.type` to `datetime` and send `[date, value]` pairs. A date is a
`YYYY-MM-DD` string, read at local midnight, or epoch milliseconds. `xAxis.format` takes a Hoist
date format for the axis labels and the tooltip header. Without one, the labels change with the zoom
level.

A pie takes one series of `[name, value]` pairs, one per slice:

```json
{"type": "pie", "series": [{"name": "Weight", "data": [["Tech", 0.42], ["Energy", 0.18]]}]}
```

A pie may also send plain values with `xAxis.categories` as the slice names. A slice with no name
fails the call.

The card puts the title in its header strip. The `--xh-chat-chart-height` CSS variable, or the
spec's `height` option, sets the height of the plot. The header holds Expand and an options menu to
copy or download the image, and to download the data as CSV. The CSV is the accessible fallback for
the chart's data.

With `byReference: true`, the model names an artifact and a `ChatChartView` over it. The view holds
the type, the `x` column and the numeric `y` columns. Each `y` column is a series, or one series per
value of `groupBy`. A date `x` column makes a time axis. A view with no numeric column says so, and
offers the table.

A chart by reference plots up to `ChatUiChart.defaults.maxRows` rows. The card loads only the
columns it plots, draws its series and releases the rows. A larger result takes a top within the
limit, so a chart can plot "the top 10 by sales" of any result. Else the card says why it cannot
chart the result, and offers the table where the full grid can show it.

The expanded chart loads every column. The user can switch the type and pick the x and y columns
with no new load. A zoom survives a switch between line, column and area. A switch to or from a bar
or a pie draws the chart again.

### Show a time series chart

`chatUiTimeSeriesChartSpec()` draws Hoist's `TimeSeriesChartModel`, so it needs Highcharts Stock.
The model names a column of times and a numeric column per series. In OpenUI Lang, a chart can draw
the rows of a query:

```
prices = Query("get_prices", {symbol: "AAPL"}, {rows: []})
chart = TimeSeriesChart(prices.rows, "date", ["close"], "AAPL", "1y")
```

See `ChatUiTimeSeriesChartSpecProps` for every prop the model can write. The interface lists them in
the order that an OpenUI Lang program passes them.

**Data.** `data` is a string or a list:

- A string is an artifact id. The card loads up to `ChatUiChart.defaults.maxRows` rows, and only the
  columns the chart plots. It refuses a larger result, names the limit and offers the table. It
  never charts a part of the result.
- A list is the rows themselves. Rows from a `Query()` are capped at the spec's `maxRows` option.
  Rows the model writes out also stop at the catalog's `limits.maxInlineRows`, if that is lower.
  Past the cap, the card says how many rows it got and how many it takes. Rows inline may hold at
  most 50 distinct fields.
- While a `Query()` that feeds `data` has no result yet, the card shows that its rows are loading.

**Inline values.** The card reads numeric strings as numbers only in a series' `field`. It reads ISO
dates only in the time column, and in columns only the filter reads. A `splitBy` column keeps its
values as written, so a code such as `007` stays a label. A day such as `2024-01-02` is that day in
any time zone, in the rows and in a filter. The card names a date it cannot read, such as
`2024-02-30`.

**Series.** A column name is a series of that column. An object sets more:

- `splitBy` draws one series per value of a column, up to `ChatUiChart.defaults.splitLimit`. Past
  the limit, the card draws the first ones and says so in its footer.
- `linkedTo` names the `id` of a series to show and hide with, as a volume pane follows its prices.
- `excludeFromRebase` keeps a series' own values while the chart rebases, as for volumes under
  prices.
- `colorBy: 'sign'` colors values at or above zero positive and those below negative, as for daily
  P&L bars.

**State.** `range` and `rebase` are state props. A zoom writes `range` back, and the rebase switch
of the expanded chart writes `rebase` back to the card. An OpenUI `$variable` can drive either. A
relative range, such as `1y`, counts back from the last date in the data. A bound value that is not
a range or a rebase reads as none.

**Expanded.** By default, the expanded chart shows the navigator, a rebase switch and range buttons.
It leaves out each button for a window longer than the data. The model's `showNavigator`,
`rangePresets` and `showRebaseSwitch` change each, as does the app's config. See
[Set Hoist chart config for the app](#set-hoist-chart-config-for-the-app).

**Formats.** A series with no format, on an axis with none, takes the format of its column. So a
chart shows the formats that a table of the same result shows. An axis with no format takes the
format of its first series, and a series takes that of its axis in tooltips. While rebased, the
chart shows a percent or an index. `timeFormat` defaults to the format of the time column.
`timeAxisFormat` does not, as one format cannot fit every zoom level.

**Checks.** The catalog checks the schema, and what needs no data, such as a window that ends before
it starts. Checks that need the data run in the card:

- an unknown column, a time column with no dates, or a series that is not numeric.
- a time that two rows of one series repeat, per split value. Hoist would draw a jagged line, so the
  card asks to aggregate the rows or set `splitBy`.

The card then says there is nothing to chart, lists each problem and offers the table. These
problems do not go back to the model.

**Size of a query.** In OpenUI Lang, a `Query()` result also meets the program gate, which caps the
values a program reads. Past the cap, the program shows one fallback that says the data is too large
to show. See [The gate and its limits](../../../genui/openui/README.md#the-gate-and-its-limits).

### Show a category chart

`chatUiCategoryChartSpec()` draws Hoist's `CategoryChartModel`: values across named categories, such
as P&L by sector:

```
pnl = Query("get_sector_pnl", {fund: $fund}, {rows: []})
chart = CategoryChart(pnl.rows, "sector", ["pnl", {field: "return", type: "line", axis: "ret"}], "P&L by sector", "column", null, [{id: "main", format: {name: "millions", prefix: "$", label: true}}, {id: "ret", side: "right", format: {name: "percent", precision: 1}}])
```

See `ChatUiCategoryChartSpecProps` for every prop the model can write, in order. Data, split series
and formats work as for a [time series chart](#show-a-time-series-chart). These points differ:

- **Categories.** They show in row order. The model sorts or limits the rows in its query or its
  tool call. The chart skips rows with no category. A category keeps its value as written, so an
  account code such as `00123` keeps its zeros.
- **Dates as categories.** Hoist keys a category on its label, so dates with the same label share a
  category. The card names it as a problem when two dates of one series share a label, such as a
  month with no year. Different split values can share one, so `splitBy: 'year'` with a month format
  overlays the years.
- **Combos.** A series `type` draws a combo, such as a line over columns. Give that series an `axis`
  on the `right` for values of another scale. A type that every series sets is the chart's type,
  unless the chart sets its own.
- **Stacking.** `normal` stacks the series of the chart's `type`, and `percent` stacks each
  category's shares. A series of another type, such as the line of a combo, does not stack.
- **Pie.** A pie takes one series that is not split and sets no type.
- **Waterfall.** `sumField` names a boolean column that marks a total row, and
  `intermediateSumField` one that marks a subtotal row. Hoist computes the sums, so the value of a
  sum row is ignored. A waterfall needs a
  [Highcharts module](#expecting-a-waterfall-or-a-bubble-without-highcharts-more).
- **State.** `type` and `stacking` are state props. The switches of the expanded chart write them
  back to the card. An OpenUI `$variable` can drive either, such as from a segmented control.
- **Expanded.** The type switch offers the types that fit the series, and each choice changes every
  series. In a combo it offers column, bar and the chart's own type, as a line or an area would
  leave the typed series as they are. The stacking switch shows for a type that stacks, with more
  than one series.
- **Repeated categories.** Hoist keeps one point per category. Rows per sector and fund, charted by
  sector, would label one fund's value as the sector's. The card asks to aggregate the rows or set
  `splitBy`.

### Show an XY chart

`chatUiXYChartSpec()` draws Hoist's `XYChartModel`: one point per row, one numeric column against
another, such as return against volatility:

```
funds = Query("get_fund_stats", {}, {rows: []})
chart = XYChart(funds.rows, "volatility", [{field: "return", splitBy: "strategy"}], "Return vs. volatility", {format: {name: "percent", precision: 1}}, null, "fund")
```

See `ChatUiXYChartSpecProps` for every prop the model can write, in order. Data, split series and
formats work as for a [time series chart](#show-a-time-series-chart). These points differ:

- **Rows.** Each row is one point, and rows never merge. Two rows with the same x are two points.
- **The x axis.** `xField` takes numbers or dates. A column of ISO dates draws a date axis. The axis
  takes the format of its column by default.
- **Series.** `scatter` is the default. `bubble` sizes each point by `sizeField`, which it requires,
  and needs a [Highcharts module](#expecting-a-waterfall-or-a-bubble-without-highcharts-more).
  `line` and `spline` join the points in order of x.
- **Labels.** `labelField` names each point at the head of its tooltip. `showLabels` also draws the
  label on the chart.

### Color values the same in every chart

An app can give the values of a column fixed colors, so that a sector or a strategy shows in one
color in every chart. Set `ChatUiChart.defaults.valueColors`, keyed by column name and then value. A
color is a CSS color or a Hoist `ChartColor`:

```typescript
ChatUiChart.defaults.valueColors = {
    sector: {Technology: '#1f77b4', Energy: 'series4'},
    strategy: {Macro: 'series2', Equity: 'series5'}
};
```

- **Where it applies.** The time series, category and XY charts read it. The `chart` component takes
  no colors by value.
- **Split series.** A series split by a listed column colors each split by its value. A series
  colored by sign keeps its sign colors.
- **Categories.** A pie colors each slice by the value of its category column. So does a chart with
  one series of columns or bars, for each column. A chart with more series, a split or a line does
  not, as color then tells the series apart.
- **Values not listed.** A split or a slice takes a palette color. A column keeps the series' color,
  so one entry highlights one column.
- **Text values only.** Key a value as it shows in a category label. A split by a date column is not
  supported.
- **Per spec.** A spec's `valueColors` option replaces the default for its charts. Pass `{}` for
  none.

The model never sees the map. It can still color a series with a name such as `positive` or
`series3`.

### Set Hoist chart config for the app

The time series, category and XY charts each build a Hoist chart model. Give that model any key of
its Hoist config, for every chart of a kind, with `ChatUiChart.defaults.timeSeriesChartConfig`,
`categoryChartConfig` or `xyChartConfig`. Each takes a partial config, or a function of the tier and
the props that returns one:

```typescript
ChatUiChart.defaults.timeSeriesChartConfig = ({tier}) => ({
    legend: {position: 'top'},
    contextMenu: ['copyToClipboard', 'downloadPNG', '-', 'resetZoom'],
    // A short list of range buttons, and no navigator, in the expanded chart.
    ...(tier === 'expanded'
        ? {showNavigator: false, rangePresets: ['ytd', {kind: 'relative', count: 1, unit: 'years'}, 'all']}
        : {})
});
ChatUiChart.defaults.showRebaseSwitch = false;
```

- **Order.** The model's props win, then the app's config, then the kit's own choices, such as the
  navigator of an expanded time series chart. A user's range, rebase, type or stacking wins over the
  config.
- **Hoist's form.** The config goes to Hoist as it is. `range` and `rangePresets` take Hoist's
  ranges, such as `{kind: 'relative', count: 1, unit: 'years'}`, not the model's tokens, such as
  `1y`.
- **State keys.** `range` and `rebase`, and a category chart's `type` and `stacking`, apply from the
  card's tier only. The expanded chart starts from what the card shows. A config function sees the
  props without these keys, so a zoom never runs it again.
- **Any key but `store`.** The kit owns the store. `highchartsConfig` merges deep over the card's
  own.
- **Per spec.** A spec's `chartConfig` option replaces the default for its charts. The expanded
  chart takes the card's.
- **Switches.** `ChatUiChart.defaults.showRebaseSwitch`, `showTypeSwitch` and `showStackingSwitch`
  hide the switches of an expanded chart. A spec option of the same name wins over the default, and
  the model's prop wins over both.
- **The model.** The app's config never reaches the model and costs no tokens.

### Show a stat card strip and a record card

A stat card strip shows a few key figures:

```json
{"cards": [
    {"label": "Revenue", "value": 1250000, "format": {"name": "number", "prefix": "$"}},
    {"label": "Margin", "value": 0.184, "format": {"name": "percent", "precision": 1},
        "delta": 0.012, "deltaLabel": "vs Q2",
        "trend": [0.162, 0.171, 0.168, 0.184]},
    {"label": "Open issues", "value": 7, "intent": "warning"}
]}
```

It renders Hoist's `StatCardStrip`, with a `StatCard` per figure. The cards wrap to an even grid
before a value is cut short. See `ChatUiStatCardStripSpecProps` for every prop.

- **Large values.** The model sends the full number. The card shows a large value of the `number`
  format in a compact form, such as `$48.5B`, with the full value in a tooltip. A value with a
  scaled format, a `label`, or `withCommas: false` shows as its format says.
- **Delta.** It shows after the value with an arrow, in Hoist's positive color when up and its
  negative color when down. Set `invert` for a figure where up is bad. It takes the format of its
  value, unless the model sets `deltaFormat`.
- **Trend.** It draws the past values of that figure, oldest first, as a Hoist `Sparkline`. The
  model takes them from tool data, and leaves the trend out when no tool gives that history.

A record card shows one record, with buttons for what to do next:

```json
{
    "title": "Acme Corp",
    "subtitle": "Counterparty - Tier 1",
    "fields": [{"label": "Exposure", "value": 4200000,
        "format": {"name": "millions", "prefix": "$", "label": true}}],
    "actions": [
        {"type": "send", "label": "Show trades", "text": "Show my open trades with Acme Corp.", "context": {"counterpartyId": 4417}}
    ]
}
```

It renders Hoist's `Card`, with its fields in a Hoist `PropertyTable`. Each action is a typed
`ChatUiAction`, shown as a chip at the foot of the card. A click runs it through the catalog's
`runActionAsync()`.

By default the card takes `send` actions only. A `send` sends its `text` as the user's own message,
with any `context` on the message's `metadata.context`. The context is a flat object of short
values, such as record ids. The tooltip shows both before the click, and the chat shows both after
it. Pass `actionTypes` to allow more kinds of action, such as `navigate` or `app`. See
[Run actions](../../../genui/README.md#run-actions) for each type and its checks.

Chips that send a message or run a tool are disabled while the chat is busy, or while a send blocker
gives a reason to wait. In a message list over a host that is not a `ChatModel`, the card hides
them.

Style both through Hoist's own variables: `--xh-stat-card-*` under `.xh-chat-ui-stat-card-strip`,
and `--xh-card-*` and `--xh-property-table-*` under `.xh-chat-ui-record-card`.

### Lay out a nested answer

A stack is the root of an answer made of several components, such as a stat card strip over a chart
over a short note. Add it, and the markdown component, with the components they lay out:

```typescript
const catalog = new ChatUiCatalog({
    components: [chatUiStackSpec(), chatUiMarkdownSpec(), chatUiStatCardStripSpec(), chatUiChartSpec()],
    modes: ['tools', 'document']
});
```

The model writes the answer as a document, with the `show_ui` tool or a text format that writes
documents:

```json
{
    "root": "answer",
    "elements": {
        "answer": {"component": "stack", "props": {"title": "Q3 revenue"}, "children": ["kpis", "trend", "note"]},
        "kpis": {"component": "statCardStrip", "props": {"cards": [{"label": "Revenue", "value": 1250000, "format": {"name": "number", "prefix": "$"}}]}},
        "trend": {"component": "chart", "props": {"type": "line", "xAxis": {"categories": ["Jul", "Aug"]}, "series": [{"name": "Revenue", "data": [182000, 205000]}]}},
        "note": {"component": "markdown", "props": {"text": "Revenue **grew** in every region."}}
    }
}
```

By default a stack is a column that fills the width of the reply. With `direction: 'row'`, its
children share the width, and wrap where they do not fit. A `title` puts the stack in a frame, and
Copy then reads the stack as its title. See `ChatUiStackSpecProps`.

In a reply, markdown text renders with the reply's own markdown settings. These include the chat's
`markdownComponents` and `markdownPlugins`, and its `allowImages` policy. With `citationMarkers` on,
the text also shows markers for the reply's sources. A document can list sources of its own. See
[List the sources a document cites](../../../genui/README.md#list-the-sources-a-document-cites).
Outside a reply, such as a document an app renders with `catalog.renderDocument()`, the text uses
`ChatMarkdown`'s defaults. The callout's text works the same way.

### Group, tab and call out parts of an answer

A tab container and a card are containers, as the stack is. Each takes children, and nests in a
document:

```json
{
    "root": "answer",
    "elements": {
        "answer": {"component": "stack", "props": {}, "children": ["note", "tags", "detail"]},
        "note": {"component": "callout", "props": {"intent": "warning", "title": "Limit breach", "text": "VaR is **12% over** its limit."}},
        "tags": {"component": "stack", "props": {"direction": "row", "gap": "small"}, "children": ["rates", "usd"]},
        "rates": {"component": "badge", "props": {"label": "Rates", "intent": "danger"}},
        "usd": {"component": "badge", "props": {"label": "USD"}},
        "detail": {"component": "card", "props": {"title": "By desk", "collapsed": true}, "children": ["views"]},
        "views": {"component": "tabContainer", "props": {"titles": ["Limits", "Actions"]}, "children": ["limits", "actions"]},
        "limits": {"component": "markdown", "props": {"text": "The Rates desk uses **112%** of its limit."}},
        "actions": {"component": "markdown", "props": {"text": "Reduce the 10Y position."}}
    }
}
```

- **A tab container** renders Hoist's `TabContainer`. `titles` names the children by position: the
  first title is the tab of the first child. A tab builds its child when first shown, and keeps it
  after that. Inside a form, every tab builds its child at once, so that the form checks and sends
  each field.
- **A card** renders Hoist's `Card`: a bordered group under a `title`. With `collapsed`, it starts
  collapsed and builds its children on first expand, or at once inside a form. Several collapsible
  cards in a column read as an accordion. A card with no title never collapses.
- **A callout** renders Hoist's `Callout`, with the icon and color of its `intent`. Its `text` takes
  markdown. It is standalone, so the model can also show it with a tool.
- **A badge** renders a Hoist `Badge`: a short `label` in the color of its `intent`. The model puts
  several in a row stack with a small gap.
- **An icon** renders a Hoist icon by `name`. See
  [Choose the icons to offer](#choose-the-icons-to-offer).
- **A separator** renders Hoist's `Separator`: a rule, with an optional `label` within it. In a row
  stack it stands as a vertical rule, with no label.

Style them through Hoist's own variables, such as `--xh-card-*` under `.xh-chat-ui-card` and
`--xh-badge-*` under `.xh-chat-ui-badge`.

### Choose the icons to offer

The icon spec's description offers the model a short list of icons, `CHAT_UI_ICON_NAMES`. Pass
`names` to offer your own:

```typescript
chatUiIconSpec({names: ['chartLine', 'warning', 'calendar']})
```

The list guides the model, and does not limit what renders. The spec accepts any icon that Hoist's
`Icon.get()` renders, by its Hoist name or its Font Awesome name. Any other name fails its checks,
and renders as a small mark with the caption on hover.

To keep an old icon name renderable, such as one in stored replies, register it with Hoist:
`Icon.register({name: 'oldName', faName: 'chart-line'})`. The model never sees it.

### Show a treemap

```json
{
    "title": "Exposure by desk",
    "nodes": [
        {"label": "Rates", "value": 4200000, "heat": 0.012},
        {"label": "Credit", "value": 2600000, "heat": -0.008},
        {"label": "FX", "value": 1100000}
    ],
    "format": {"name": "millions", "prefix": "$", "precision": 1, "label": true},
    "heatLabel": "Day change",
    "heatFormat": {"name": "percent", "precision": 1}
}
```

The treemap renders Hoist's `TreeMap` at the height of a chart card. Each box takes its size from
`value` and its color from `heat`: green above zero and red below, stronger the further from zero. A
box with no heat is neutral, as is every box when all heats are zero. A box with a zero value does
not show, and a treemap with no other box says "No values to show."

The treemap is flat, as Hoist's `TreeMap` draws nested boxes only with a tree grid bound to it. It
needs two [Highcharts modules](#expecting-a-treemap-without-its-highcharts-modules).

### Show labeled values

A property table shows the fields of one record. It nests in a document:

```json
{
    "root": "answer",
    "elements": {
        "answer": {"component": "stack", "props": {}, "children": ["facts"]},
        "facts": {"component": "propertyTable", "props": {"columns": 2, "entries": [
            {"label": "Counterparty", "value": "Acme Corp"},
            {"label": "Exposure", "value": 4200000, "format": {"name": "number", "prefix": "$"}},
            {"label": "Status", "value": "Under review", "intent": "warning"}
        ]}}
    }
}
```

The spec renders Hoist's `PropertyTable`: a label beside each value, in as many columns as fit, up
to `columns`. A boolean shows as `Yes` or `No`, and a blank value as `-`. An `intent` colors a value
to flag a status. Use the record card for a record with a frame, a title and actions.

The spec shows at most `maxItems` entries, then a muted count of the rest, such as
`4 more not shown`. A model that writes a few too many does not fail, and gets no retry. The prompt
states the maximum.

Style the table through Hoist's `--xh-property-table-*` variables, under
`.xh-chat-ui-property-table`.

### Show progress bars

A progress bar shows a value against a maximum, such as usage against a limit or the progress of a
task. It nests in a document. The model puts several in a stack, which lays them out in a column:

```json
{
    "root": "answer",
    "elements": {
        "answer": {"component": "stack", "props": {}, "children": ["storage", "budget"]},
        "storage": {"component": "progressBar", "props": {"label": "Storage", "value": 72}},
        "budget": {"component": "progressBar", "props": {"label": "Budget", "value": 7200, "max": 10000, "format": {"name": "number", "prefix": "$"}, "intent": "warning", "target": 9000}}
    }
}
```

The spec renders a Hoist `ProgressBar`. The `format` decides what the figure over the bar shows, and
what `max` is by default:

| `format` | Figure | Default `max` |
|----------|--------|---------------|
| None | The value as a whole percent of `max` | 100 |
| `percent`, or an app preset of it | The share of `max` | 1, so a fraction alone reads right |
| Any other number format | The value and `max`, such as `$7,200 of $10,000` | 100 |

A value outside the range shows an empty or a full bar. A `target` marks a goal on the bar, and an
`intent` colors the fill. Style a bar through Hoist's `--xh-progress-bar-*` variables, under
`.xh-chat-ui-progress-bar`.

### Ask the user for input

`chatUiInputSpecs()` returns the form components: a form, a button, and an input of each kind. Add
them to a catalog with a container, as they show only inside a nested answer:

```typescript
const catalog = new ChatUiCatalog({
    components: [chatUiStackSpec(), chatUiMarkdownSpec(), ...chatUiInputSpecs()],
    modes: ['document']
});
```

To offer fewer, or to set an option such as `maxOptions`, list the factories yourself. Choose an
input by the value it holds:

| Factory | Hoist component | Value |
|---------|-----------------|-------|
| `chatUiTextInputSpec` | `TextInput` | One line of short text |
| `chatUiTextAreaSpec` | `TextArea` | A short note |
| `chatUiNumberInputSpec` | `NumberInput` | A number |
| `chatUiSelectSpec` | `Select` | One choice, or a list with `multi` |
| `chatUiDateInputSpec` | `DateInput` | A day, as `YYYY-MM-DD` |
| `chatUiCheckboxSpec` | `Checkbox` | True or false |
| `chatUiSwitchInputSpec` | `SwitchInput` | True or false |
| `chatUiSegmentedControlSpec` | `SegmentedControl` | One of a few choices, side by side |
| `chatUiRadioInputSpec` | `RadioInput` | One of a few choices |
| `chatUiSliderSpec` | `Slider` | A number, or a low and a high value with `range` |

The model writes a form as a document, or as the program of a text format:

```json
{
    "root": "form",
    "elements": {
        "form": {"component": "form", "props": {"title": "Contact"}, "children": ["email", "region", "send"]},
        "email": {"component": "textInput", "props": {"name": "email", "label": "Email", "rules": {"required": true, "email": true}}},
        "region": {"component": "select", "props": {"name": "region", "label": "Region", "options": ["EMEA", "APAC"]}},
        "send": {"component": "button", "props": {"label": "Send", "intent": "primary", "action": {"type": "send", "text": "Use these contact details."}}}
    }
}
```

**Each input** renders its Hoist input in a Hoist `FormField`, which draws the label, the mark of a
required field and the validation message. `name` is the key of the field among the values a form
sends, so it must be unique in its form. `value` is a state prop, so the input works in any
document:

- With no binding, the input keeps what the user enters, for a form to send.
- Where the document binds `value` to its state, as an OpenUI `$variable` does, the input writes the
  state, and shows what the state holds. See
  [Run programs with state](../../../genui/openui/README.md#run-programs-with-state).

A text or number input writes its value when the user leaves it or presses Enter. A text area writes
when the user leaves it. The inputs that pick a choice write on each change. A slider writes once
the user stops moving a handle, so that a drag makes one write. A press or a click elsewhere writes
it at once, so that a button reads the value shown.

**Rules** are an object, such as `{required: true, email: true}`. They run as Hoist rules, and their
messages show under the input. `ChatUiInputRules` lists them. Each input's schema offers only the
rules that fit its value. A checkbox, a switch and a slider take none, as each always has a value.

**The form** groups inputs and buttons in a Hoist `FormFieldSet`. Its children can be inputs,
buttons, and any layout around them. The form fills the reply, and a field in it fills the form, or
its share of a row. Put fields in a row stack to use a wide form, or set a `max-width` on
`.xh-chat-ui-form`.

**The button** runs one typed action. With no action, it sends its label as the user's next message.
Inside a form, a click first validates every field, and shows each message. If all are valid, the
action runs. A `send` then carries the value of each field in its `context`, by field name, beside
any context of its own:

```
Use these contact details.
email: ann@example.com, region: EMEA
```

The tooltip of the button shows the message and the values before the click, and the sent message
shows them after it. A list, as from a select with `multi`, is sent as one text, joined with commas.
An empty field sends nothing.

A `send` holds a few short values, so that the user can read all of it. The form keeps to that:

- Text in an input is at most 100 characters. A longer entry fails validation.
- A form with more than 8 values, any context of the action included, cannot send. Its button is
  disabled, and its tooltip says why.

The button takes `send` and `state` actions by default. A `state` action acts on the state of the
document, as an OpenUI `@Set` does. Pass `actionTypes` to allow others. See
[Run actions](../../../genui/README.md#run-actions).

### Format numbers and dates

Each number or date the model can format takes a Hoist format reference: a name, or an object with a
`name` and the options of that format:

```json
"millions"
{"name": "millions", "precision": 1, "prefix": "$", "label": true}
{"name": "date", "fmt": "MMM D, YYYY"}
```

To show a figure the same way in every reply, register a preset with Hoist and name it in the
catalog's `instructions`. See
[Format numbers and dates](../../../genui/README.md#format-numbers-and-dates), which also covers a
format prop in your own component.

A stat card, a progress bar, a slider and the axis of an inline chart show a large value of the
`number` format in a compact form, such as `$48.5B`. For an id or a year, set `withCommas: false`,
which shows the value in full.

### Render a component directly

The components also work outside a catalog, for example in a data renderer or a custom tool
renderer. Pass the props the model would write:

```typescript
chatUiGrid({columns, rows});
chatUiRecordCard({
    title,
    fields,
    actions,
    chatModel,
    runActionAsync: action => catalog.runActionAsync(action, {chatModel, messageId})
});
chatUiTabContainer({titles: ['Chart', 'Data'], children: [chart, grid]});
chatUiTreeMap({nodes, format: {name: 'millions', prefix: '$', label: true}});
```

A table or chart by reference takes a `ChatDataLoadModel` as `load`. In the render of a catalog
component, make one with `useChatDataLoad()`:

```typescript
chatUiGrid({load: useChatDataLoad(context, 'data', {view}), registry: context.artifacts, view});
```

Elsewhere, the host configures the load itself. See
[Load the rows of a reference prop](../../../genui/README.md#load-the-rows-of-a-reference-prop).

Some specs render a Hoist component with no kit component between. For a stat card strip, a card, a
callout or a badge, render Hoist's `statCardStrip()`, `card()`, `callout()` or `badge()`.

## Extension Points

- **`description`** - every factory takes one. Name your app's records in it, so the model knows
  when a component fits. See [Add the components to a catalog](#add-the-components-to-a-catalog).
- **`name`** - gives a component a domain name, such as `positions`, and its tool the name
  `show_positions`.
- **Limits** - lower a spec's limits to keep replies small, or set them for the app. See
  [Set app-wide defaults](#set-app-wide-defaults).
- **`fullGridConfig`** - your own menu, export or other config on every full grid. See
  [Change the full grid](#change-the-full-grid).
- **`timeSeriesChartConfig`, `categoryChartConfig` and `xyChartConfig`** - Hoist config for every
  chart of a kind. See [Set Hoist chart config for the app](#set-hoist-chart-config-for-the-app).
- **`valueColors`** - your app's colors for sectors, strategies and the like. See
  [Color values the same in every chart](#color-values-the-same-in-every-chart).
- **`actionTypes`** - more kinds of action on a record card or a button. See
  [Run actions](../../../genui/README.md#run-actions).
- **`ChatUiTableView` and `ChatUiChartView`** - the full tier in your own layout. Each takes a table
  or chart request. To show requests in a panel of your own, publish a `ChatSidePanelModel`, or any
  `ChatSidePanelHost`.
- **`chatUiFrame` and `chatUiSkeleton`** - the bordered surface and the placeholder of the built-in
  components, for one of your own. See
  [Write a component spec](../../../genui/README.md#write-a-component-spec).
- **`stateProps`** - an input of your own. See
  [Write a component the user changes](../../../genui/README.md#write-a-component-the-user-changes).

## Common Pitfalls

### Expecting an input to show outside a nested answer

The form, the button and the inputs have `standalone: false`. They have no tool and no tag of their
own, as an input alone has nothing to submit it. Add a container, and the `document` mode or a text
format whose program nests components.

### Asking for long text in a form

A form sends its values as the context of a message, which holds only short values. A text area is
for a short note. Ask the user to write a long answer as their own message.

### Sending fractions as percentages

The `percent` format multiplies by 100, as Excel does. The model must send `0.125` for 12.5%. The
format descriptions in each schema tell the model so.

### Expecting a chart without Highcharts

`ChatUiChart` renders a Hoist `Chart`, which shows a placeholder if the app has not installed
Highcharts. Install it in `Bootstrap.ts` with `installHighcharts()`.

### Expecting a time series chart without Highcharts Stock

`ChatUiTimeSeriesChart` renders Hoist's time series chart, which draws with Highcharts Stock. If the
app loaded base Highcharts only, the chart shows Hoist's error placeholder. See Hoist's `cmp/chart`
README for how to load Stock.

### Expecting a waterfall or a bubble without `highcharts-more`

`ChatUiCategoryChart` draws a waterfall, and `ChatUiXYChart` a bubble, with the Highcharts
`highcharts-more` module. Without it, a waterfall or a bubble shows Hoist's error placeholder.

So each spec offers the model only the series types the page can draw. It reads the installed
Highcharts as the spec is built, and leaves a type out of the schema and the description where its
module is missing. Build the catalog after `installHighcharts()`.

With no Highcharts installed at all, as in a build script or a test, a spec offers every type. A
catalog export then matches a browser with every module. An app that installs only some modules
should set the spec's `seriesTypes` option. It wins over the check, so the browser and the export
agree.

### Expecting a treemap without its Highcharts modules

`ChatUiTreeMap` renders a Hoist `TreeMap`, which needs two Highcharts modules. Import them in
`Bootstrap.ts`, in this order, before the call to `installHighcharts()`:

```typescript
import 'highcharts/modules/heatmap';
import 'highcharts/modules/treemap';
```

The heatmap module holds the color axis that colors a box by its heat. The `coloraxis` module does
the same. With neither, the treemap draws, but every box takes one default color.

### Passing model text to a Hoist prop that reads markup

A Hoist component may read a string prop as markup. `Banner` renders a string `message` with Hoist's
markdown, which loads images, and Highcharts reads a label as HTML. Model text may come from a
prompt injection. The built-in specs pass it as rendered chat markdown, or escape it. Do the same in
a spec of your own.

### Keeping limits high

Every later step of a turn resends a component's props with the history. A grid of 100 rows costs
those tokens on each step after it. Lower `maxRows` and `maxPoints` to what a reader can take in.
For larger results, use a table by reference.

### Writing a filter over a large result

A table or chart by reference never runs a view over part of a result. A view that needs the whole
result, such as a filter, works only up to the limit of `ChatUiGrid.defaults.maxRows` or
`ChatUiChart.defaults.maxRows`. Over it, the component says why it cannot show the view.

Have the tool filter on the server and return a smaller result. Set `sorts` on a source that can
sort, with `ChatKit.defaults.sourceSorts` to match, so a large result can take a sort and a top.

### Expecting the source and the browser to sort text alike

A source can order text by another collation or case rule than the browser. A sorted preview from
the source can then differ from the same view sorted in the full grid, on a text column. The kit
does not correct for this.

## Related Packages

- [`/genui/`](../../../genui/README.md) - `ChatUiCatalog`, `ChatUiComponentSpec`, data by reference
  and actions
- [`/genui/openui/`](../../../genui/openui/README.md) - OpenUI Lang, a text format for nested
  answers and forms
- [`/desktop/cmp/chat/`](../chat/README.md) - the chat components that show tool calls and nested
  answers in a reply, and `ChatSidePanel`, which shows the full tier
- [`/desktop/cmp/workspace/`](../workspace/README.md) - the full-page chat, which publishes a side
  panel
- [`/core/`](../../../core/README.md) - `ChatModel` and `ChatToolSpec`
- [Protocols](../../../docs/protocols.md) - how generative UI protocols relate to the kit
- hoist-react `/cmp/grid/` - `GridModel`, columns and renderers
- hoist-react `/cmp/chart/` - the chart models, and installing Highcharts
- hoist-react `/cmp/tab/`, `/cmp/card/`, `/cmp/callout/`, `/cmp/badge/` and `/cmp/treemap/` - the
  components behind the layout specs and the treemap
- hoist-react `/format/` - named formats, and the number and date formatters
- hoist-react `/desktop/cmp/form/`, `/cmp/form/` and `/cmp/input/` - `FormField`, validation rules,
  and the change and commit cycle of an input
