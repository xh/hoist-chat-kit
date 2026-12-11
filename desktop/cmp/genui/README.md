# Desktop Generative UI Components

> **Experimental.** These components and their specs are the newest layer of the kit, and their
> APIs can change in a minor release while the first integrations settle. See the
> [`/genui/`](../../../genui/README.md) README for the catalog they plug into.

| Section | Description |
|---------|-------------|
| [Overview](#overview) | What the built-in components are, and the key features |
| [Architecture](#architecture) | Factories, components, and how a call becomes a rendered component |
| [Configuration Pattern](#configuration-pattern) | Adding the components to a `ChatUiCatalog` and a `ChatModel` |
| [Common Usage Patterns](#common-usage-patterns) | Grids, charts, time series charts, category charts, XY charts, Hoist chart config, stat card strips, record cards, nested answers, tab containers, cards, callouts, labeled values, progress bars, forms and inputs, and direct use |
| [Properties/API Reference](#propertiesapi-reference) | Formats, factory options and the props each component takes |
| [Extension Points](#extension-points) | Renaming, describing, limiting, and writing your own |
| [Common Pitfalls](#common-pitfalls) | Mistakes that compile but misbehave |
| [Related Packages](#related-packages) | The catalog, the chat components, and Hoist packages |

## Overview

The `/desktop/cmp/genui/` package holds ready-made components for generative UI. A model shows
them inline in its reply: a result table, a Hoist chart, a stat card strip, and a record card. A
stack and a markdown component lay these out in a nested answer. A tab container, a card, a
callout, a badge, an icon, a separator and a treemap add structure and emphasis. A property table
shows labeled values, and a progress bar shows a value against a maximum. Each is a spec over a
Hoist component, and takes its name. Add them to a `ChatUiCatalog` next to your own components.
The model can then answer with real Hoist UI in place of long tables of text.

Import from `@xh/hoist-chat-kit/desktop/cmp/genui`.

Key features:

- **Factories that return specs** - `chatUiGridSpec()`, `chatUiChartSpec()`,
  `chatUiStatCardStripSpec()`, `chatUiRecordCardSpec()`, `chatUiStackSpec()` and
  `chatUiMarkdownSpec()` each return a `ChatUiComponentSpec`, with a props schema, checks, a
  description for the model, and an example.
- **Nested answers** - a stack lays out components in a column or a row, and a markdown component
  holds the prose between them.
- **Hoist components for structure** - `chatUiTabContainerSpec()`, `chatUiCardSpec()`,
  `chatUiCalloutSpec()`, `chatUiBadgeSpec()`, `chatUiIconSpec()`, `chatUiSeparatorSpec()` and
  `chatUiTreeMapSpec()` map plain props to Hoist's `TabContainer`, `Card`, `Callout`, `Badge`,
  `Icon`, `Separator` and `TreeMap`.
- **Hoist components for one thing** - `chatUiPropertyTableSpec()` and `chatUiProgressBarSpec()`
  map plain props to Hoist's `PropertyTable` and `ProgressBar`.
- **Result tables in two tiers** - inline, a table is a light preview of its first rows and
  columns, with a footer that says what it leaves out. Expand opens one Hoist `Grid` over the
  whole result, in the chat's side panel or in a dialog.
- **Data inline or by reference** - the model writes the rows or points, or names an artifact
  that a tool produced. A component by reference loads only what it shows, through the chat's
  `ChatDataSource`, and shows an exact result or says why it cannot.
- **Hoist components inside** - the chart is a Hoist `Chart` with its own `ChartModel`, created
  with the card and destroyed with it. Expand opens it with switchers for its type and axes.
- **Time series** - `chatUiTimeSeriesChartSpec()` draws a Hoist `TimeSeriesChartModel` over an
  artifact, or over rows such as an OpenUI `Query()` result. Expand opens it with a navigator,
  range buttons and a rebase switch, by default.
- **Categories** - `chatUiCategoryChartSpec()` draws a Hoist `CategoryChartModel`: columns, bars,
  lines, areas, a pie or a waterfall, with combos, stacking and split series. Expand opens it with
  switches for the type and the stacking, by default.
- **XY** - `chatUiXYChartSpec()` draws a Hoist `XYChartModel`: one point per row, as a scatter, a
  bubble or a line, with split series and point labels. Expand opens it with zoom on both axes.
- **Hoist's chart config** - the model sets the legend, the tooltip, series widths, dashes and
  links, and the navigator and range buttons, with Hoist's names. The app sets any key of Hoist's
  chart config for every chart of a kind, and the model's props win over it.
- **Streaming** - table rows and chart points fill in as the model writes them. A chart fills
  the same model. Nothing is rebuilt per update.
- **Typed, formatted values** - the model declares a type and a Hoist named format, such as
  `millions` or `{name: 'percent', precision: 1}`. Hoist's formatters render each value.
- **Themes** - the components use Hoist and chat CSS variables, and the chart uses Hoist's chart
  themes, so they follow the light and dark themes.
- **Numbers that never cut short** - a stat card shows a large value in a compact form, such as
  `$48.5B`, with the full value in a tooltip.
- **Follow-up actions** - a record card's follow-up chips run typed actions. By default each one sends
  a message as the user's next turn, and its tooltip shows what the click does.
- **One card frame** - the table, chart and treemap share a 28 px header strip, a footer for
  counts, and the same loading, failed and empty states. `.xh-chat--compact` narrows them for a
  docked chat.
- **Forms and inputs** - a form, a button and ten inputs put Hoist's `FormField`, inputs and
  `Button` to work. Each input holds a value that the user changes, validates it with Hoist
  rules, and can bind it to the state of its document.

## Architecture

```
chatUiGridSpec(opts)          → ChatUiComponentSpec<ChatUiGridSpecProps> → ChatUiGrid → ChatUiTableView
chatUiChartSpec(opts)         → ChatUiComponentSpec<ChatUiChartSpecProps> → ChatUiChart → ChatUiChartView
chatUiTimeSeriesChartSpec(opts) → ChatUiComponentSpec<ChatUiTimeSeriesChartSpecProps>
                              → ChatUiTimeSeriesChart → ChatUiTimeSeriesChartView
chatUiCategoryChartSpec(opts) → ChatUiComponentSpec<ChatUiCategoryChartSpecProps>
                              → ChatUiCategoryChart → ChatUiCategoryChartView
chatUiStatCardStripSpec(opts) → ChatUiComponentSpec<ChatUiStatCardStripSpecProps> → StatCardStrip (Hoist)
chatUiRecordCardSpec(opts)    → ChatUiComponentSpec<ChatUiRecordCardSpecProps> → ChatUiRecordCard
chatUiStackSpec(opts)         → ChatUiComponentSpec<ChatUiStackSpecProps> → ChatUiStack
chatUiMarkdownSpec(opts)      → ChatUiComponentSpec<ChatUiMarkdownSpecProps> → ChatUiMarkdown
chatUiTabContainerSpec(opts)  → ChatUiComponentSpec<ChatUiTabContainerSpecProps> → ChatUiTabContainer → TabContainer (Hoist)
chatUiCardSpec(opts)          → ChatUiComponentSpec<ChatUiCardSpecProps> → Card (Hoist)
chatUiCalloutSpec(opts)       → ChatUiComponentSpec<ChatUiCalloutSpecProps> → Callout (Hoist)
chatUiBadgeSpec(opts)         → ChatUiComponentSpec<ChatUiBadgeSpecProps> → Badge (Hoist)
chatUiIconSpec(opts)          → ChatUiComponentSpec<ChatUiIconSpecProps> → Icon (Hoist)
chatUiSeparatorSpec(opts)     → ChatUiComponentSpec<ChatUiSeparatorSpecProps> → Separator (Hoist)
chatUiTreeMapSpec(opts)       → ChatUiComponentSpec<ChatUiTreeMapSpecProps> → ChatUiTreeMap → TreeMap (Hoist)
chatUiPropertyTableSpec(opts) → ChatUiComponentSpec<ChatUiPropertyTableSpecProps> → PropertyTable (Hoist)
chatUiProgressBarSpec(opts)   → ChatUiComponentSpec<ChatUiProgressBarSpecProps> → ProgressBar (Hoist)
```

Each factory returns a spec for a `ChatUiCatalog`. The catalog turns the spec into a tool named
`show_<name>`, or the spec's own `toolName`. The default tools are `show_grid`, `show_chart`,
`show_stat_card_strip`, `show_record_card`, `show_callout`, `show_tree_map`,
`show_time_series_chart` and `show_category_chart`. Specs with a camel case name set a `toolName`
in snake case for their default name only. With a `name` of your own, the tool is `show_<name>`.

When the model calls the tool, the catalog checks the props against the spec's schema and its
`validate` function. It then calls the spec's `render`, which returns the matching component.

The stack, markdown, tab container, card, badge, separator, property table and progress bar
components set `standalone: false`, so they have no tool or tag of their own. They show only inside
a nested answer: a `show_ui` document, an `xh.chat.ui` data part, or a text format that writes
documents.

While the model writes the props, `render` runs with `isPartial: true` and props that may be cut
short. The components handle this:

- `ChatUiGrid` says "Building table…" until the title arrives, then shows skeleton rows until
  the columns are complete and the rows begin. The preview then shows the rows written so far.
  The last row is left out until the props are complete, as it may still be missing values.
- `ChatUiChart` waits until the chart type and axes are complete, creates its `ChartModel`, and
  passes the series to `setSeries()`. Hoist updates the points in place.
- The stat card strip spec shows each card once its figure is complete.
- `ChatUiRecordCard` shows a placeholder until its first field is complete, then each field as it
  completes, and its actions once the props are complete.
- `ChatUiStack` shows each child as it arrives. The catalog draws a placeholder for a child still
  to come.
- `ChatUiMarkdown` renders its markdown as it streams, as a reply's own text does.
- `ChatUiTabContainer` adds a tab once a child and its title arrive, and renames it as the title
  grows. It keeps one `TabContainerModel`, so the tab the user chose stays active.
- The card spec shows its title over a placeholder while a format still writes its props, and
  mounts its children once they are complete. A card that starts collapsed never shows open
  first. In a document with no state per element, it remounts its `Card` if a collapse prop
  arrives after the title, as a `CardModel` reads its config once.
- The callout spec takes its intent and title before its text, so a warning shows as one from its
  first word. The badge spec shows its label as it arrives.
- The property table spec shows each labeled value once it is complete. The progress bar spec
  shows its bar once its value, maximum and format are final: when its props are complete, or
  once its `intent` or `target` arrives. Its target line waits for the complete props.
- `ChatUiTreeMap` loads its `Store` with each complete box. Hoist updates the boxes in place.

A table or chart card keeps the height it will need from the moment its type is known, so
nothing below it moves when the data lands. A skeleton still shown after a second shimmers three
times, then holds still.

### Two tiers

A component that can show more than fits inline has two tiers:

| Card | Inline tier | Full tier |
|------|-------------|-----------|
| Table | A plain HTML table: at most 8 rows and 6 columns, on Hoist's compact grid tokens | `ChatUiTableView`: one Hoist `Grid` over the whole result, with find, a column chooser and export, or one that pages through a result too large to load whole |
| Chart | A Hoist `Chart` at a fixed height: at most 5 series, each sampled down to 500 points | `ChatUiChartView`: every series in full, with switchers for the type and the axes |
| Time series chart | A Hoist time series chart at a fixed height, with no navigator or range buttons by default | `ChatUiTimeSeriesChartView`: the same chart, by default with its navigator, the range buttons that fit its data, and a rebase switch |
| Category chart | A Hoist category chart at a fixed height | `ChatUiCategoryChartView`: the same chart of the whole artifact, by default with switches for the types that fit its series and for the stacking |
| XY chart | A Hoist XY chart at a fixed height | `ChatUiXYChartView`: the same chart of the whole artifact, with zoom on both axes |

The preview is not an ag-Grid instance, so a long thread with many tables stays light. Its cells
use the same formatter as the full grid. A table whose result fits the preview has no full tier,
only a download.

Expand, or View Full Table, opens the full tier as a request in the chat's side panel - see
`ChatSidePanelHost`. `ChatWorkspace` publishes one. Where no side panel is in model context, or
it has no room, the full tier opens in a dialog. Closing the side panel returns focus to the
button that opened it. While the panel shows a card's full tier, the card reads "Expanded", and its
Expand button becomes Close.

## Configuration Pattern

Create the catalog once, then give its tools to the `ChatModel` and its instructions to the
model:

```typescript
import {ChatModel} from '@xh/hoist-chat-kit/core';
import {
    chatUiRecordCardSpec,
    chatUiChartSpec,
    chatUiGridSpec,
    chatUiStatCardStripSpec
} from '@xh/hoist-chat-kit/desktop/cmp/genui';
import {ChatUiCatalog} from '@xh/hoist-chat-kit/genui';
import {AnthropicCodec, HoistChatTransport} from '@xh/hoist-chat-kit/transport';

const catalog = new ChatUiCatalog({
    components: [
        chatUiStatCardStripSpec(),
        chatUiGridSpec({maxRows: 50}),
        chatUiChartSpec(),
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

The chart needs Highcharts, installed by the app in its `Bootstrap.ts` as for any Hoist chart.

## Common Usage Patterns

Each component a reply shows costs a model call, a step and the tokens of its props on every
later step. See [Each render is a model call](../../../genui/README.md#each-render-is-a-model-call).
Keep `maxRows` and `maxPoints` as low as the use allows.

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

Column types decide how the preview and the full grid show each cell:

| Type | Values | Shown as |
|------|--------|----------|
| `string` | Any value | Text |
| `number`, `integer` | Numbers | The column's number `format`, right-aligned. Default `number`, and whole numbers for an `integer` |
| `date`, `datetime` | `YYYY-MM-DD` strings, or ISO date-times | The column's date `format`. Default `YYYY-MM-DD`, or `YYYY-MM-DD HH:mm` for a `datetime` |
| `boolean` | `true` or `false` | A check mark for `true`, blank otherwise |

A value that does not fit its column's type fails the call, so the model can correct it. So
does a format of the wrong type, such as a date format on a number column. See
[Formats](#formats).

The preview shows the first rows after `sortBy`. Its columns follow the model's order, and the
first one always shows. It shows as many columns as fit at 110 px each, up to the preview limit,
and 3 at compact density. The footer always states what the preview leaves out, as "Showing 8 of
30 rows · 6 of 8 columns". Numbers align right, and a long text cell shows its full value in a
tooltip.

The download in the footer exports every row of the result, not just the preview, with Hoist's grid
export. The full grid's Export does the same for the rows its view shows. An export keeps each
number as a value, and each date in the full default form of its type, such as `YYYY-MM-DD`,
whatever format the column shows. A table by reference exports only a result it can load whole,
up to `ChatUiGrid.defaults.maxRows` rows.

### Show a table by reference

For a result that a tool produced, give the table an artifact in place of rows. Create the spec
with `byReference: true`. The model then writes the artifact's id and a `ChatDataView` over it,
and never copies the rows:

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

The card loads only what it shows: the first `previewRows` rows, in the view's sort, and the first
`previewColumns` columns of the view. It loads after its props complete, and once it first scrolls
into view. Rows the artifact holds inline load nothing. A view the card cannot preview cheaply, such
as a filter, loads the whole result, then keeps only the preview rows. The footer states exact
counts and what the view did, as "Showing 8 of 1,240 rows", "Showing 8 of 37 matching rows",
"Top 20 by P&L" or "Sorted by P&L".

Expand opens the full grid, which loads every column of the result. The view's columns show in its
order, and the rest start hidden in the column chooser. What it loads depends on the size of the
result, against `ChatUiGrid.defaults.maxRows`:

- **Within the limit.** The grid loads the whole result in one request. Sort, Find, the column
  chooser and export cover every row. The view's filter and top show as a chip the user can
  clear. The status bar says what a top keeps, as "Top 20 by P&L of 85,000 rows".
- **A top within the limit.** The grid loads just the top rows: in the view's sort from a source
  that sorts, or in the result's own order. Those rows are the whole answer, so the grid works as
  above, at any result size.
- **Over the limit, from a source that sorts.** The grid pages through the result. A header sort
  loads again from the first row, in the new order. Load Next loads the next page of
  `pageSize` rows, up to `maxRows`, then says "Loaded the first 50,000 of 85,000. Narrow the result
  to see more." A paged grid has no Find, filter, top or export, as each would cover only the rows
  loaded. Absolute value sort is off.
- **Anything else.** The view needs the whole result and the result is too large, so the plan is
  refused. The card says why, and has no Expand.

The full grid's column widths fit the rows on screen. A longer value further down shows cut off,
with its full value in a tooltip, and the column menu's autosize widens the column.

To change the full grid, set `ChatUiGrid.defaults.fullGridConfig` to a partial Hoist
`GridConfig`, or to a function of the request, the artifact and the plan that returns one. The kit
merges it over its own config:

```typescript
ChatUiGrid.defaults.fullGridConfig = ({request}) => ({
    contextMenu: ['copyCell', openTradeAction, '-', 'colChooser', 'autosizeColumns'],
    exportOptions: {filename: `${request.title ?? 'Positions'} export`}
});
```

The app can set any key, such as `contextMenu`, `colChooserModel`, `autosizeOptions`, `emptyText`,
`selModel` or `exportOptions`. Its `exportOptions` merge over the kit's, which keep the table's
title as the filename. The kit keeps the keys the load rule owns: `store`, `columns`, `sortBy` and
`externalSort`. A grid that pages never exports, whatever the config says. Set `enableExport:
false` to hide Export on every full grid.

The model's view must fit the result. Over the limit, it takes a sort from a source that sorts, a
top within the limit, or both, and never a filter. See
[Tell the model what a result allows](../../../genui/README.md#tell-the-model-what-a-result-allows).

A preview that cannot show keeps its height and says why, with only the actions that can work:
Retry for rows that failed to load, and nothing for an artifact that is gone, a view that names a
column the result does not have, or a view the result is too large for. The reason names the row
count and the limit, as "This result has 85,000 rows, and tables load up to 50,000."

### Show a chart

```json
{
    "title": "Monthly revenue",
    "type": "column",
    "xAxis": {"categories": ["Jan", "Feb", "Mar"]},
    "yAxis": {"title": "USD", "format": {"name": "number", "prefix": "$", "precision": 0}},
    "series": [{"name": "Revenue", "data": [182000, 205000, 231000]}]
}
```

For a time series, set `xAxis.type` to `datetime` and send `[date, value]` pairs. A date is a
`YYYY-MM-DD` string, read at local midnight, or epoch milliseconds. `xAxis.format` takes a Hoist
date format for the axis labels and the tooltip header. Without one, the labels change with the zoom
level. With the `number` format, axis labels show large values in a compact form, such as `$1.25M`,
and tooltips show them in full. A chart by reference takes a `format` in its view, which applies
over the format of its first `y` column. A `subtitle` shows in the chart under the title, in the
card and in the expanded chart.

A pie takes one series of `[name, value]` pairs, one per slice. The schema, the description and
the checks all tell the model so:

```json
{"type": "pie", "series": [{"name": "Weight", "data": [["Tech", 0.42], ["Energy", 0.18]]}]}
```

A pie may also send plain values with `xAxis.categories` as the slice names. A slice with no name
fails the call.

The chart card puts the title in its header strip, never in the plot, and fixes the body at the
`--xh-chat-chart-height` CSS variable: 220 px, and 160 px at compact density. A legend shows only
for two or more series, and the second series is dashed as well as colored. The header holds
Expand and an options menu: Copy Image, Download PNG, Download CSV, then Expand. Download CSV is
the accessible fallback for the chart's data.

With `byReference: true`, the model names an artifact and a `ChatChartView` over it: the type,
the `x` column and the numeric `y` columns, one series each, or one per value of `groupBy`. A date
`x` column makes a time axis, which shows the column's date format, if it has one. A view with no
numeric column says so, and offers the table.

A chart by reference plots up to `ChatUiChart.defaults.maxRows` rows, 5,000 by default, for all
three chart specs. The card loads only the columns it plots, draws its series and releases the
rows. A result within the limit loads whole, and the view runs in the browser. A larger one takes
a top within the limit, in a sort the source applies or in the result's own order, so a chart can
plot "the top 10 by sales" of any result. Else the card says why it cannot chart the result, and
offers the table where the full grid can show it.

The expanded chart loads every column, so that a switch of x or y draws from rows already in the
browser. It holds them while it is open. A chart request with no `maxRows` takes the default
limit.

The expanded chart switches between line, column, bar and area, and picks its x and y columns
from the artifact. A change of type updates the series in place, so a zoom survives it.

### Show a time series chart

`chatUiTimeSeriesChartSpec()` draws Hoist's `TimeSeriesChartModel`, so it needs Highcharts
Stock. Its props, in the order a model writes them in OpenUI Lang:

| Prop | Takes |
|------|-------|
| `data` | The id of an artifact, or rows: the result of a `Query()`, or a short series. Required. |
| `timeField` | The column of dates or times. Required. |
| `series` | A numeric column name per series, or `{field, name, type, splitBy, pane, axis, color, colorBy, dashStyle, format, excludeFromRebase, id, lineWidth, hidden, linkedTo}`. Required. |
| `title` | Title in the header strip. |
| `range` | A token - `1m`, `3m`, `6m`, `mtd`, `qtd`, `ytd`, `1y`, `2y`, `3y`, `5y`, `10y`, `all` - or `{start, end}`. A state prop. |
| `rebase` | `percent` or `index100`. A state prop. |
| `panes`, `axes`, `valueLines`, `timeBands`, `timeMarkers` | As in Hoist's `TimeSeriesChartConfig`. An axis takes a number `format`. A value line takes a value color. Bands and markers take the neutral color. |
| `filter` | Conditions a row must meet, as in a `ChatDataView`. |
| `timeFormat` | A Hoist date format for the time at the head of the tooltip. Default the format of the time column, else a long date, with the time of day when any point has one. |
| `timeAxisFormat` | A Hoist date format for the time axis labels, at every zoom level. Default labels that change with the zoom level. |
| `subtitle` | Subtitle, shown in the chart under the title, as Hoist's `subtitle`. The expanded chart shows it too. |
| `showNavigator` | True to show the navigator. Default none on the card, and shown in the expanded chart. |
| `rangePresets` | Range buttons, as range tokens. `[]` for none. Default none on the card, and the buttons that fit the span of the data in the expanded chart. |
| `rebaseFrom` | The base of a rebase: `visibleStart` (default) or a `YYYY-MM-DD` date. |
| `collapseGaps` | False for a true time scale, where gaps such as weekends show. Default true. |
| `legend`, `tooltip`, `crosshair` | As in Hoist's `TimeSeriesChartConfig`. A legend the model gives a `position` shows, unless it sets `enabled: false`. The app's config takes no such rule. |
| `showRebaseSwitch` | False to hide the rebase switch of the expanded chart. Default `ChatUiChart.defaults.showRebaseSwitch`. |

```
prices = Query("get_prices", {symbol: "AAPL"}, {rows: []})
chart = TimeSeriesChart(prices.rows, "date", ["close"], "AAPL", "1y")
```

- **Data.** A string is an artifact id. The card loads up to `ChatUiChart.defaults.maxRows`
  rows, 5,000 by default, and shows a notice with the table for a larger artifact. It loads only
  the columns the chart plots, and passes only its `filter` to the load. A sort or a limit the
  chart applies runs in the browser over the whole result, so a result over the limit is refused,
  never cut to a top. A list is the rows themselves. Rows from a `Query()` are capped at the
  spec's `maxRows` option, 5,000 by default. Rows the model writes out, in a tool call or a
  document, are capped at the catalog's `limits.maxInlineRows`, 500 by default, if that is
  lower. Past the cap, the card says how many rows it got and how many it takes. Rows inline may
  hold at most 50 distinct fields, and the card reads only the fields the chart uses.
- **Inline values.** The card reads numeric strings as numbers only in a series' `field`, and
  ISO dates only in the time column and in columns only the filter reads. A column of
  `YYYY-MM-DD` strings is a date at local midnight, and a column of ISO date-times a date-time.
  A time column of epoch milliseconds works too. A `splitBy` column keeps its values as written,
  so a code such as `007` stays a label. A date that cannot be read, such as `2024-02-30`, is a
  problem the card names.
- **Loading.** While a `Query()` that feeds `data` has no result yet, the card shows that its
  rows are loading, not an empty result. See `context.isLoading`.
- **Series.** A name is a series of that column. `splitBy` draws one series per value of a column,
  up to `ChatUiChart.defaults.splitLimit`, 20 by default. Past the limit, the card draws the
  first ones and says so in its footer. Each series takes its own `id`, else an id from its
  field, made unique. `linkedTo` names the id of a series to show and hide with, as a volume pane
  follows its prices. `hidden` starts a series hidden. `excludeFromRebase` keeps a series' own
  values while the chart rebases, as for a volume pane under prices. `colorBy: 'sign'` colors
  values at or above zero positive and those below negative, as for daily P&L bars.
- **State.** `range` and `rebase` are state props. A zoom writes `range` back, and the rebase
  switch of the expanded chart writes `rebase` back to the card. An OpenUI `$variable` can drive
  either. A relative token, such as `1y`, counts back from the last date in the data. A bound
  value that is not a range or a rebase reads as none.
- **Expanded.** By default, the expanded chart shows the navigator, a rebase switch, and the
  range buttons that the span of its data fills: `1m`, `3m`, `6m`, `ytd`, `1y`, `3y` and `5y`
  where the data runs longer, then `all`. The model's `showNavigator`, `rangePresets` and
  `showRebaseSwitch` change each, as does the app's config. See
  [Set Hoist chart config for the app](#set-hoist-chart-config-for-the-app).
- **Formats.** While rebased, the chart formats values itself: a percent, or an index. Otherwise
  each axis and series takes a Hoist number format, as the kit's other components do, and Hoist
  applies it. A series with no format, on an axis with none, takes the format of its column, so a
  chart shows the formats that a table of the same result shows. An axis with no format takes the
  format of its first series. A series with no format takes its axis' format in tooltips. So a
  volume pane can show `{name: 'thousands', label: true}` beside prices as `price`. `timeFormat` and
  `timeAxisFormat` take a Hoist date format, which Hoist applies to the tooltip and the time axis.
  `timeFormat` defaults to the format of the time column. `timeAxisFormat` does not, as one format
  cannot fit every zoom level. A column format that is not valid for its use is ignored. See
  [Formats](#formats).
- **Filter.** A filter value for a date column reads as the rows do, so `2024-01-02` is that
  day in any time zone.
- **Checks.** The catalog checks the schema, and what needs no data: a series split by its own
  field, a window that ends before it starts, and Hoist's own check of the definition. Checks that
  need the data run in the card: an unknown column, a time column with no dates, a series that is
  not numeric, and a time that two rows of one series repeat, per split value. Hoist would draw a
  repeated time as a jagged line, so the card asks to aggregate the rows or set `splitBy`. The card
  then says there is nothing to chart, lists each problem, and offers the table. These do not go
  back to the model.

In OpenUI Lang, a `Query()` result also meets the program gate. A program may read at most
100,000 values in one evaluation, and hold at most 50,000 characters. A row of a few fields
counts about one value per field, plus one. So 5,000 rows of 3 fields fit, read once. A program
that reads the same result in two places counts it twice. Past the cap, the program shows one
fallback that says the data is too large to show. Rows written out in the program itself reach
the character cap first, so write them only for a short series.

### Show a category chart

`chatUiCategoryChartSpec()` draws Hoist's `CategoryChartModel`: values across named categories,
such as P&L by sector. Its props, in the order a model writes them in OpenUI Lang:

| Prop | Takes |
|------|-------|
| `data` | The id of an artifact, or rows: the result of a `Query()`, or a short list. Required. |
| `categoryField` | The column that names each category. Required. |
| `series` | A numeric column name per series, or `{field, name, type, splitBy, axis, color, colorBy, format, sumField, intermediateSumField, dashStyle, id, lineWidth, hidden, linkedTo}`. Required. |
| `title` | Title in the header strip. |
| `type` | `column` (default), `bar`, `line`, `spline`, `area`, `areaspline`, `pie` or `waterfall`. A state prop. With a `seriesTypes` option that leaves out `column`, the default is the first type allowed. |
| `stacking` | `normal` or `percent`. A state prop. |
| `axes` | `{id, side, title, format, min, max, type}`, as for a time series chart. `type` is `linear` or `logarithmic`. Default one axis, `main`. |
| `valueLines` | Horizontal lines, as for a time series chart. |
| `filter` | Conditions a row must meet, as in a `ChatDataView`. |
| `categoryFormat` | A Hoist date format for a category column of dates, on the axis and in tooltips. Hoist keys a category on its label, so dates with the same label share a category. Default the format of the category column, if it keeps each date apart, else the ISO date. |
| `subtitle` | Subtitle, as for a time series chart. |
| `categoryTitle` | Title of the category axis. Default none, as the labels name the categories. |
| `legend`, `tooltip` | As in Hoist's `CategoryChartConfig`. A legend with a `position` shows, as for a time series chart. |
| `showTypeSwitch`, `showStackingSwitch` | False to hide the type or stacking switch of the expanded chart. Default `ChatUiChart.defaults.showTypeSwitch` and `showStackingSwitch`. |

```
pnl = Query("get_sector_pnl", {fund: $fund}, {rows: []})
chart = CategoryChart(pnl.rows, "sector", ["pnl", {field: "return", type: "line", axis: "ret"}], "P&L by sector", "column", null, [{id: "main", format: {name: "millions", prefix: "$", label: true}}, {id: "ret", side: "right", format: {name: "percent", precision: 1}}])
```

- **When.** Values over a date or time column belong in a time series chart. The descriptions of
  both components say so by purpose, with no component names, so they hold when an app renames a
  component or leaves one out. Each says it is the right choice for data from a tool or query
  result, over the legacy `chart`, which takes series the model writes out.
- **Data.** As for a time series chart: an artifact id or rows, the same caps, and at most 50
  distinct fields in rows inline. Numeric strings read as numbers only in a series' `field`. A
  category or `splitBy` column keeps its values as written, so an account code such as `00123` keeps
  its zeros in the chart, the CSV and the table. A category column of ISO dates labels each category
  with its date. A series takes the format of its column as on a time series chart.
- **Categories.** They show in row order. The model sorts or limits the rows in its query or its
  tool call. Rows with no category are skipped.
- **Series.** A name is a series of that column. `splitBy` draws one series per value of a column,
  up to `ChatUiChart.defaults.splitLimit`, as for a time series chart. Each series gets an id from
  its field, made unique. A series `type` draws a combo, such as a line over columns. A type that
  every series sets is the chart's type, where the chart sets none, and the chart's own `type`
  wins over it. So a change of the chart's type changes every series. Give it an `axis` on the `right` for values of another scale. `colorBy: 'sign'`
  colors values below zero negative. `linkedTo` names the `id` of a series to show and hide with.
- **Stacking.** `normal` stacks the series of the chart's `type`, and `percent` stacks each
  category's shares. A series of another type, such as the line of a combo, does not stack.
- **Pie.** A pie takes one series that is not split and sets no type.
- **Waterfall.** `sumField` names a boolean column that marks a total row, and
  `intermediateSumField` one that marks a subtotal row. Hoist computes the sums, so the value of a
  sum row is ignored. A waterfall needs the Highcharts `highcharts-more` module, and the spec
  offers it only where the page has the module. See [the pitfall](#expecting-a-waterfall-or-a-bubble-without-highcharts-more).
- **State.** `type` and `stacking` are state props. The switches of the expanded chart write them
  back to the card, and an OpenUI `$variable` can drive either, such as from a segmented control.
  A bound value that is not a type or a stacking reads as none. A chart switched away from a
  waterfall drops the sum fields, and draws the other rows.
- **Expanded.** The type switch offers column, bar, line and area, a pie where the series fit one,
  and the props' own type. Each choice changes every series. In a combo, where the series set
  different types, it offers column and bar only, as a line or an area would leave the typed series
  as they are. The stacking switch shows for a type that stacks, with more than one
  series. The model's `showTypeSwitch` and `showStackingSwitch` hide either, as do the app's
  defaults.
- **Checks.** The catalog checks the schema, and what needs no data: a series split by its own
  field, and Hoist's own check, such as a pie with two series. A sum field on a series that is not a
  waterfall is no problem, so that a bound `type` can move off a waterfall and back. Checks that
  need the data run in the card: an unknown column, a series that is not numeric, a sum field that
  is not boolean, and a category that two rows of one series repeat, per split value. Hoist keeps
  one point per category, so rows per sector and fund, charted by sector, would label one fund's
  value as the sector's. The card asks to aggregate the rows or set `splitBy`. A `categoryFormat`
  that shows two dates of one series as one label, such as a month with no year, is a problem too.
  Different series and split values share the categories, so `splitBy: 'year'` with a month format
  overlays the years, as a year-over-year chart wants. The card then says there is nothing to chart, lists each problem, and offers the table.

### Show an XY chart

`chatUiXYChartSpec()` draws Hoist's `XYChartModel`: one point per row, one numeric column against
another, such as return against volatility. Its props, in the order a model writes them in OpenUI
Lang:

| Prop | Takes |
|------|-------|
| `data` | The id of an artifact, or rows: the result of a `Query()`, or a short list. Required. |
| `xField` | The x column, of numbers or dates. Required. |
| `series` | A numeric column name per series, or `{field, name, type, splitBy, sizeField, axis, color, format, showLabels, marker, dashStyle, sizeFormat, id, lineWidth, hidden, linkedTo}`. Required. |
| `title` | Title in the header strip. |
| `xAxis` | `{title, type, format, min, max}`. `type` is `linear`, `logarithmic` or `datetime`. Default `datetime` for an x column of dates, else `linear`. `format` is a number format, or a date format for dates. Default the format of the x column. `min` and `max` take a number, or an ISO date on a date axis. |
| `axes` | `{id, side, title, format, min, max, type}`, as for a time series chart. Default one axis, `main`. |
| `labelField` | The column that names each point, at the head of its tooltip. |
| `valueLines` | Horizontal lines, as for a time series chart. |
| `xLines` | Vertical lines at x values: `{value, label, color, dashStyle}`. A value is a number, or an ISO date on a date axis. |
| `filter` | Conditions a row must meet, as in a `ChatDataView`. |
| `subtitle` | Subtitle, as for a time series chart. |
| `legend`, `tooltip` | As in Hoist's `XYChartConfig`. A legend with a `position` shows, as for a time series chart. The tooltip shows one point, so it takes `enabled` only. |

```
funds = Query("get_fund_stats", {}, {rows: []})
chart = XYChart(funds.rows, "volatility", [{field: "return", splitBy: "strategy"}], "Return vs. volatility", {format: {name: "percent", precision: 1}}, null, "fund")
```

- **When.** The description tells the model to use it to show how two measures relate, to compare
  items on two measures, or to find outliers. It says that values over time belong in a time
  series chart, and one value per category in a category chart, by purpose, with no component
  names.
- **Rows.** Each row is one point, and rows never merge. Two rows with the same x are two points,
  so the card has no check for repeated keys.
- **Data.** As for a time series chart: an artifact id or rows, the same caps, and at most 50
  distinct fields in rows inline. Numeric strings read as numbers in the x, value and size
  columns. An x column of ISO dates reads as dates, and draws a date axis. Label and `splitBy`
  columns keep their values as written. A series takes the format of its column, and the x axis
  the format of the x column.
- **Series.** `scatter` is the default. `bubble` sizes each point by `sizeField`, which a bubble
  requires. A bubble needs the Highcharts `highcharts-more` module, and the spec offers it only
  where the page has the module. See [the pitfall](#expecting-a-waterfall-or-a-bubble-without-highcharts-more). `line` and `spline` join the points in
  order of x. `splitBy` draws one series per value of a column, up to `ChatUiChart.defaults.splitLimit`. `showLabels` draws
  each point's label, and needs `labelField`.
- **Expanded.** The full chart of the whole artifact, which the user can zoom on both axes.
- **Checks.** The catalog checks the schema, and what needs no data: a bubble with no
  `sizeField`, `showLabels` with no `labelField`, and a series split by its own field. The x
  axis format, its bounds and its lines wait for the data, as dates fit only a date axis, unless
  `xAxis.type` is set. The card checks the rest: an unknown column, an x column that is not
  numbers or dates, and a value or size column that is not numeric.

The legacy `chart` keeps its `scatter` type, which plots series the model writes out, or a chart
view by reference. Use the XY chart for points from a result, with labels, splits and bubbles.

The XY chart plots a whole result, as the time series and category charts do. A result by
reference over `ChatUiChart.defaults.maxRows` cannot be charted, and its description says so. The
legacy `scatter` can plot a top of such a result. The kit accepts this gap for now.

### Color values the same in every chart

An app can give the values of a column fixed colors, so that a sector or a strategy shows in one
color in every chart. Set `ChatUiChart.defaults.valueColors`, keyed by column name and then
value. A color is a Hoist chart color: a CSS color, `series1` to `series10`, `positive`,
`negative` or `neutral`.

```typescript
ChatUiChart.defaults.valueColors = {
    sector: {Technology: '#1f77b4', Energy: 'series4'},
    strategy: {Macro: 'series2', Equity: 'series5'}
};
```

- **Split series.** A time series, category or XY series split by a listed column colors each
  split by its value. A series colored by sign keeps its sign colors.
- **Categories.** A pie colors each slice by the value of its category column. So does a chart
  with one series of columns or bars, for each column. A column not listed keeps the series'
  color, so one entry highlights one column. A chart with more series, a split or a line does not
  color its categories, as color then tells the series apart.
- **Text values.** The map is for text values, such as sectors and strategies. Key a value as it
  shows in a category label. A split by a date column is not supported.
- **Other values.** A value not listed takes a palette color.
- **The legacy chart.** The legacy `chart` takes no colors by value, for its `groupBy` series or
  its slices.
- **Per spec.** A spec's `valueColors` option replaces the default for its charts. Pass `{}` for
  none.
- **The model.** The model never writes colors. The charts read the setting as they draw, and the
  expanded chart takes the card's.

### Set Hoist chart config for the app

The time series, category and XY charts each build a Hoist chart model. Give that model any key
of its Hoist config, for every chart of a kind, with `ChatUiChart.defaults.timeSeriesChartConfig`,
`categoryChartConfig` or `xyChartConfig`. Each takes a partial config, or a function of the tier
and the props that returns one:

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

- **Order.** The model's props win, then the app's config, then the kit's own choices: the
  navigator and fitted range buttons of an expanded time series chart, and no category axis
  title. A user's range, rebase or stacking wins over the config.
- **Hoist's form.** The config goes to Hoist as it is. `range` and `rangePresets` take Hoist's
  ranges, such as `'ytd'` or `{kind: 'relative', count: 1, unit: 'years'}`, not the model's
  tokens, such as `1y`.
- **State keys.** `range` and `rebase`, and a category chart's `type` and `stacking`, apply from
  the card's tier only. The expanded chart starts from what the card shows. A config function sees
  the props without these keys, so a zoom never runs it again.
- **Any key but `store`.** The kit owns the store. Keys a Hoist model reads only as it is built,
  such as `contextMenu`, `onPointClick`, `seriesDefaults` and `persistWith`, apply when the kit
  builds it. `highchartsConfig` merges deep over the card's own.
- **Per spec.** A spec's `chartConfig` option replaces the default for its charts. The expanded
  chart takes the card's.
- **Switches.** `ChatUiChart.defaults.showRebaseSwitch`, `showTypeSwitch` and
  `showStackingSwitch` hide the switches of an expanded chart. A spec option of the same name wins
  over the default, and the model's prop wins over both.
- **The model.** The app's config never reaches the model and costs no tokens. The props the
  model can set are in each chart's table above.

### Show a stat card strip and a record card

```json
{"cards": [
    {"label": "Revenue", "value": 1250000, "format": {"name": "number", "prefix": "$"}},
    {"label": "Margin", "value": 0.184, "format": {"name": "percent", "precision": 1},
        "delta": 0.012, "deltaLabel": "vs Q2",
        "trend": [0.162, 0.171, 0.168, 0.184]},
    {"label": "Open issues", "value": 7, "intent": "warning"}
]}
```

The stat card strip spec renders Hoist's `StatCardStrip`, with a `StatCard` per figure. Cards are
outlined, at least 150 px wide, and wrap to an even grid before a value is cut short. Style them
through Hoist's `--xh-stat-card-*` variables, under `.xh-chat-ui-stat-card-strip`. A delta shows
after the value with an arrow, in Hoist's positive color when up and its negative color when down. A
screen reader hears the delta in words, such as "up 1.2%", as the arrow alone does not say which way
the value moved. With `invert`, for a figure where up is bad, a rise shows in the negative color. It
takes the format of its value, unless the model sets `deltaFormat`. Its `deltaLabel` shows under the
value. A `trend`, the past values of that same figure with the oldest first, shows on the same line
as a Hoist `Sparkline`. The model takes it from tool data, and leaves it out when no tool gives that
history. The trend has no color of its own, and needs at least two numbers. Its accessible name
gives the figure and its first and last values. An `intent` colors the card's outline. A large value
of the `number` format, from 100,000 up, shows to three significant digits with a `K`, `M`, `B` or
`T` suffix, after any `prefix`. Its tooltip shows the full value. The model sends the full number. A
value with a scaled format, such as `millions`, a `label`, or `withCommas: false`, shows as its
format says.

A record card shows one record. It renders Hoist's `Card`, with the title and a muted subtitle in its
header, and its fields in a Hoist `PropertyTable`. A numeric field takes a number `format`, and a
blank value shows as `-`. The card does not collapse. Each action is a typed `ChatUiAction`
with a `label`, shown as an outlined chip in a row at the foot of the card. Hoist's `Card` has no
footer, so the row sits under the fields, after a thin rule. A click runs the action through the
catalog's `runActionAsync()`. A long chip is cut to one line. By default the card takes `send`
actions only. A `send` action sends its `text` as the user's own message, with any structured
`context` on the message's `metadata.context`. The context is a flat object of at most 8 short
values, such as record ids. The button's tooltip describes the action and its context before the
click, and the chat shows both after it. Sent text is at most 200 characters. Buttons that send a
message or run a tool are disabled while the chat is busy, or while a send blocker gives a reason to
wait. In a message list over a host that is not a `ChatModel`, the card hides them.

Style the record card through Hoist's `--xh-card-*` and `--xh-property-table-*` variables, under
`.xh-chat-ui-record-card`. A compact chat gives its table Hoist's compact size.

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

Pass `actionTypes` to allow more kinds of action, such as `navigate` or `app`. See [Run
actions](../../../genui/README.md#run-actions) for each type and its checks.

### Lay out a nested answer

A stack is the root of an answer made of several components, such as a stat card strip over a
chart over a short note. The model writes it as a document, with the `show_ui` tool or a text
format that writes documents:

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

The stack takes three props, all optional:

- `direction` - `column`, the default, fills the width of the reply. `row` shares the width
  among the children, at least 150 px each, and wraps where they do not fit. A button takes only
  the width of its label.
- `gap` - the space between the children: `none`, `small`, `medium` or `large`. Default `medium`.
- `title` - puts the stack in a `ChatUiFrame` with this title, and insets the children from its
  border. The stack then takes `xh-chat-ui-stack--framed`. Default none, with no frame.

The stack's `result()` returns its title, so Copy reads a titled stack as its title. An untitled
stack adds no line.

The markdown component renders its `text` prop as markdown, with no frame. Its `result()` returns the
text, so Copy and screen readers read it as words. `maxLength` caps the text, 2,000 characters by
default.

In a reply, the markdown component and the callout's text render with the reply's own markdown
settings: the chat's `markdownComponents` and `markdownPlugins`, its `allowImages` policy, and,
with `citationMarkers` on, markers for the reply's sources. In a reply with no source parts, a
document that lists its own sources, through a spec's `sources`, cites those. See
[List the sources a document cites](../../../genui/README.md#list-the-sources-a-document-cites).
The kit's code block and table apply too. The caret and the citation chips stay at the end of the
reply's text. Outside a reply, such as a document an app renders with `catalog.renderDocument()`,
they use `ChatMarkdown`'s defaults.

Add both to the catalog with the components they lay out:

```typescript
const catalog = new ChatUiCatalog({
    components: [chatUiStackSpec(), chatUiMarkdownSpec(), chatUiStatCardStripSpec(), chatUiChartSpec()],
    modes: ['tools', 'document']
});
```

### Group, tab and call out parts of an answer

A tab container and a card are containers, as the stack is. Each takes children, and nests in a
document:

```json
{
    "root": "answer",
    "elements": {
        "answer": {"component": "stack", "props": {}, "children": ["note", "tags", "views", "detail"]},
        "note": {"component": "callout", "props": {"intent": "warning", "title": "Limit breach", "text": "VaR is **12% over** its limit."}},
        "tags": {"component": "stack", "props": {"direction": "row", "gap": "small"}, "children": ["rates", "usd"]},
        "rates": {"component": "badge", "props": {"label": "Rates", "intent": "danger"}},
        "usd": {"component": "badge", "props": {"label": "USD"}},
        "views": {"component": "tabContainer", "props": {"titles": ["Chart", "Data"]}, "children": ["trend", "rows"]},
        "detail": {"component": "card", "props": {"title": "By desk", "collapsed": true}, "children": ["desks"]}
    }
}
```

- **A tab container** renders Hoist's `TabContainer`. `titles` names the children by position:
  the first title is the tab of the first child. A title with no child shows no tab. A child with
  no title is named `Tab 2` once the props are complete. A tab builds its child when first shown,
  and keeps it after that. Inside a form, every tab builds its child at once, so that the form
  checks and sends each field. Tabs that do not fit the width scroll, and show in a menu.
- **A card** renders Hoist's `Card`: a bordered group under a `title`, with an optional
  `intent` for the color of its border and title. With `collapsible`, a click on the title
  collapses it. With `collapsed`, it starts collapsed and builds its children on first expand,
  or at once inside a form.
  Several collapsible cards in a column read as an accordion. A card with no title never
  collapses.
- **A callout** renders Hoist's `Callout`, tinted and with the icon of its `intent`: `primary` for
  a note, `success`, `warning` or `danger`, and `none` for a neutral message with no icon. Its
  `text` takes markdown, lists and paragraphs included. It has a tool of its own, `show_callout`.
  In a `.xh-chat--compact` chat, it takes the callout's compact size.
- **A badge** renders a Hoist `Badge`: a short `label` in the color of its `intent`. It keeps
  the width of its label. The model puts several in a row stack with a small gap, which wraps
  them to fit.
- **An icon** renders a Hoist icon by `name`, in the color of its `intent`, with an optional
  `size` and `title`. Its description offers the model the icons in `names`, a short default
  list in `CHAT_UI_ICON_NAMES`. It accepts any icon that Hoist's `Icon.get()` renders, by its
  Hoist name or its Font Awesome name. Any other name fails its checks, and renders as a compact
  fallback: a mark the size of an icon, with the caption on hover. The icon shows once its props are complete, so it never changes as its name streams. To
  keep an old icon name renderable, such as one in stored replies, register it with Hoist:
  `Icon.register({name: 'oldName', faName: 'chart-line'})`. The model never sees it.
- **A separator** renders Hoist's `Separator`: a rule, with an optional `label` within it. In a row
  stack it stands as a vertical rule of its own width, with no label.

Style them through Hoist's own variables, such as `--xh-card-*` under `.xh-chat-ui-card` and
`--xh-badge-*` under `.xh-chat-ui-badge`.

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
`value` and its color from `heat`: green above zero and red below, stronger the further from
zero. A box with no heat is neutral, as is every box when all heats are zero. The tooltip shows
the value in `format`, and the heat in `heatFormat` under `heatLabel`. A box with a zero value
does not show, and a treemap with no other box says "No values to show." The treemap is flat.
Hoist's `TreeMap` draws nested boxes only with a tree grid bound to it.

The treemap needs two Highcharts modules, heatmap then treemap. See
[Expecting a treemap without its Highcharts modules](#expecting-a-treemap-without-its-highcharts-modules).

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

The spec renders Hoist's `PropertyTable`: a label beside each value, in as many columns as fit.
`columns` sets the most columns, and a narrow chat shows fewer. A number takes a number `format`.
Text shows as is, and a boolean as `Yes` or `No`. A missing or blank value shows as
`-`. An `intent` colors a value to flag a status. Use the record card spec for a record with a
frame, a title and actions.

The spec shows at most `maxItems` entries, and a muted count of the rest, such as
`4 more not shown`, rather than fail as a whole. A model that writes a few too many gets no retry.
The prompt states the maximum. Style the table through Hoist's `--xh-property-table-*` variables,
under `.xh-chat-ui-property-table`. A compact chat gives the table Hoist's compact size.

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

The spec renders a Hoist `ProgressBar`. Its `value` runs from 0 to `max`, 100 by default. With no
`format`, the figure over the bar is the value as a whole percent of `max`. With a `format`, it is
the value and `max` in that format, such as `$7,200 of $10,000`. The `percent` format, or an app
preset of it, shows one figure, the share of `max`, which is 1 by default. So a fraction alone and a
raw value with its `max` both read right. A `target` marks a goal on the bar, and an `intent` colors
the fill. A value outside the range shows an empty or a full bar. A bar with no number shows
nothing, as Hoist would draw it empty.

Style a bar through Hoist's `--xh-progress-bar-*` variables, under `.xh-chat-ui-progress-bar`.
Hoist's `ProgressBar` has no compact size, so a bar looks the same in a compact chat.

### Ask the user for input

`chatUiInputSpecs()` returns the form components: a form, a button, and an input of each kind.
Each is a spec over a Hoist component. Add them to a catalog with a container, as they show only
inside a nested answer:

```typescript
const catalog = new ChatUiCatalog({
    components: [chatUiStackSpec(), chatUiMarkdownSpec(), ...chatUiInputSpecs()],
    modes: ['document']
});
```

| Factory | Catalog name | Hoist component | Value |
|---------|--------------|-----------------|-------|
| `chatUiFormSpec` | `form` | `FormFieldSet` | - |
| `chatUiButtonSpec` | `button` | `Button` | - |
| `chatUiTextInputSpec` | `textInput` | `TextInput` | Text of at most 100 characters |
| `chatUiTextAreaSpec` | `textArea` | `TextArea` | Text of at most 100 characters |
| `chatUiNumberInputSpec` | `numberInput` | `NumberInput` | A number |
| `chatUiSelectSpec` | `select` | `Select` | One choice, or a list with `multi` |
| `chatUiDateInputSpec` | `dateInput` | `DateInput` | A day, as `YYYY-MM-DD` |
| `chatUiCheckboxSpec` | `checkbox` | `Checkbox` | True or false |
| `chatUiSwitchInputSpec` | `switchInput` | `SwitchInput` | True or false |
| `chatUiSegmentedControlSpec` | `segmentedControl` | `SegmentedControl` | One choice |
| `chatUiRadioInputSpec` | `radioInput` | `RadioInput` | One choice |
| `chatUiSliderSpec` | `slider` | `Slider` | A number, or a low and a high value with `range` |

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

**Each input** takes a `name`, a `label`, and a `value`. It renders its Hoist input in a Hoist
`FormField`, which draws the label, the mark of a required field and the validation message.
`value` is a state prop, so the input works in any document:

- With no binding, the input keeps what the user enters, for a form to send.
- Where the document binds `value` to its state, as an OpenUI `$variable` does, the input writes
  the state, and shows what the state holds. See
  [Run programs with state](../../../genui/openui/README.md#run-programs-with-state).

A text or number input writes its value when the user leaves it or presses Enter, as Hoist
commits it. A select, a checkbox, a switch, a segmented control and a radio input write on each
change. A slider writes once the user stops moving a handle for a quarter of a second, so that a
drag makes one write. A press or a click anywhere writes it at once, so that a button reads the
value shown. Each input shows only a value of its own type, whatever the state holds. A radio
input shows none selected for a value that is not among its choices.

**A slider** always shows a value, so it takes no rules. A value that is missing or outside the
range shows at the nearest end, and a form sends the value that the slider shows. A range written
backwards draws the right way round. `min` and `max` are from -1e12 to 1e12. Hoist's `Slider`
adjusts any other scale it cannot draw, and renders a range of no width disabled. With `range` it
has two handles, and its value is a list of the low and the high value. `format` sets how the
slider shows its values, as a [number format](#formats). A large value of the `number` format
shows in a compact form, such as `$150M`, so that the label at each end fits. Hoist's `Slider` has
no compact size, so a slider looks the same in a compact chat.

**Rules** are an object, such as `{required: true, email: true}`. They run as Hoist rules, and
their messages show under the input:

| Rule | Inputs | Hoist rule |
|------|--------|------------|
| `required` | All but the checkbox, the switch and the slider | `required` |
| `email` | Text input | `validEmail` |
| `minLength`, `maxLength` | Text input, text area | `lengthIs` |
| `min`, `max` | Number input | `numberIs` |
| `min`, `max`, as `YYYY-MM-DD` | Date input | `dateIs`, and the bounds of the calendar |

**The form** groups inputs and buttons in a Hoist `FormFieldSet`. Its children can be inputs,
buttons, and any layout around them, such as a stack in a row. The set shows the worst validation
problem in its header and keeps a neutral border.

**Sizing** follows Hoist: the container sets the width. The form fills the reply, and a field in
it fills the form, or its share of a row. Put fields in a row stack to use a wide form, or set a
`max-width` on `.xh-chat-ui-form`. Outside a form, a field is at most 360 px wide. A segmented
control keeps the width of its options, and a slider keeps the 190 px its track needs. A row that
cannot hold either wraps. A date input keeps its natural width inside its field, as a Hoist
`DateInput` does. A button keeps the size of its label. In a row, it sits at the bottom, level with the input of a field beside it.

**The button** runs one typed action. With no action, it sends its label as the user's next
message. Inside a form, a click first validates every field, and shows each message. If all are
valid, the action runs. A `send` then carries the value of each field in its `context`, by field
name, beside any context of its own:

```
Use these contact details.
email: ann@example.com, region: EMEA
```

The tooltip of the button shows the message and the values before the click, and the sent message
shows them after it. A select with `multi` sends its choices as one text, joined with commas. A
slider with `range` sends its two values the same way. An empty field sends nothing.

A `send` holds at most 8 values of at most 100 characters each, so that the user can read all of
it. The form keeps to that:

- Text in an input is at most 100 characters. A longer entry fails validation. Outside a form
  no button validates it, and a `@ToAssistant` that sends it cuts it to the cap.
- A form with more values than a send can hold cannot send. Its button is disabled, and its
  tooltip says why.

The button takes `send` and `state` actions by default. A `state` action acts on the state of
the document, as an OpenUI `@Set` does. Pass `actionTypes` to allow `openUrl`, `navigate`,
`callTool` or `app`.

A `state` action with a `disabledReason` is one that a format read and had to refuse, such as an
OpenUI action written as data. The button is then disabled, with the reason as its tooltip. It
does not fall back to sending its label.

### Render a component directly

The components also work outside a catalog, for example in a data renderer or a custom tool
renderer. Pass the props the model would write. A table or chart by reference takes a
`ChatDataLoadModel` as `load`: from `useChatDataLoad()` in a catalog component, or one the host
configures itself. See
[Load the rows of a reference prop](../../../genui/README.md#load-the-rows-of-a-reference-prop).
For a stat card strip, render Hoist's `statCardStrip()` and `statCard()` from
`@xh/hoist/cmp/statcard`:

```typescript
chatUiGrid({columns, rows});
chatUiGrid({load: useChatDataLoad(context, 'data', {view}), registry: context.artifacts, view});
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

For a card, a callout or a badge, render Hoist's `card()`, `callout()` and `badge()`.

## Properties/API Reference

### Formats

Every number and date a component shows takes a `format`: a Hoist format reference
(`FormatRef`). It is a name, or an object with a `name` and the options of that format. Hoist's
formatters render it, as for a grid column. See Named Formats in Hoist's `format/README.md` for
every name and option.

```json
"millions"
{"name": "millions", "precision": 1, "prefix": "$", "label": true}
{"name": "number", "withCommas": false}
{"name": "date", "fmt": "MMM D, YYYY"}
```

| Type | Names |
|------|-------|
| Number | Hoist's number formats, such as `number`, `thousands`, `millions`, `billions`, `quantity`, `price` and `percent`, and the app's number presets |
| Date | `date`, `dateTime`, `dateTimeSec`, `time`, `compactDate`, and the app's date presets |

`percent` takes a fraction: `0.125` shows as `12.50%`. `thousands`, `millions` and `billions`
scale the value, and `label: true` adds their unit, such as `m`. A grid column with no format takes
`number`, whole numbers for an `integer` column, `date`, or `dateTime` as `YYYY-MM-DD HH:mm`.
Any other value with no format takes `number`.

The schema the model reads, `chatUiFormatSchema()`, offers a short list of options: `precision`,
`prefix`, `label`, `withCommas`, `withPlusSign`, `ledger` and `colorSpec` for numbers, and `fmt`
for dates. The catalog accepts any valid Hoist reference, with Hoist's own check. See
[Format numbers and dates](../../../genui/README.md#format-numbers-and-dates) in the genui
README, which covers presets.

An empty value shows as nothing, whatever the format. A stat card, a progress bar, a slider and
an inline chart's axis show a large value of the `number` format in a compact form, such as
`$48.5B`. A `number` format with a `label`, or with `withCommas: false` for an id or a year, shows
in full, as does a preset.

### Factory options

All factories take `name`, the catalog name and the `show_<name>` tool of a standalone component,
and `description`, the text that tells the model when to use the component.

| Factory | Option | Type | Description |
|---------|--------|------|-------------|
| `chatUiGridSpec` | `maxRows` | `number` | Most rows the model may send inline. Default 100. |
| | `maxColumns` | `number` | Most columns inline. Default 12. |
| | `byReference` | `boolean` | Take an artifact and a view, not rows. Default false. |
| | `sourceSorts` | `boolean` | By reference, tell the model that a large result takes a sort. Overrides `ChatKit.defaults.sourceSorts` for this spec. Default that setting. |
| `chatUiChartSpec` | `maxSeries` | `number` | Most series inline. Default 8. |
| | `maxPoints` | `number` | Most points per series inline. Default 500. |
| | `height` | `number` | Chart body height, in pixels. Default the `--xh-chat-chart-height` variable. |
| | `byReference` | `boolean` | Take an artifact and a chart view, not series. Default false. |
| | `sourceSorts` | `boolean` | By reference, tell the model that a large result may take a sort with its top. Overrides `ChatKit.defaults.sourceSorts` for this spec. Default that setting. |
| `chatUiTimeSeriesChartSpec` | `maxRows` | `number` | Most rows inline, as from a `Query()`. Rows written out stop at `limits.maxInlineRows` if lower. A chart by reference loads up to `ChatUiChart.defaults.maxRows` instead. Default 5,000. |
| | `maxSeries` | `number` | Most series the model may declare. Default 8. |
| | `height` | `number` | Chart body height, in pixels. Default the `--xh-chat-chart-height` variable. |
| | `valueColors` | `ChatUiValueColors` | Colors by value for this spec's charts. Replaces `ChatUiChart.defaults.valueColors`. `{}` for none. |
| | `splitLimit` | `number` | Most series one `splitBy` draws, for this spec's charts. Replaces `ChatUiChart.defaults.splitLimit`. |
| | `chartConfig` | `ChatUiChartConfig` | Hoist config for this spec's charts. Replaces `ChatUiChart.defaults.timeSeriesChartConfig`. |
| | `showRebaseSwitch` | `boolean` | Show the rebase switch of the expanded chart. The model's prop wins. Default `ChatUiChart.defaults.showRebaseSwitch`. |
| `chatUiCategoryChartSpec` | `maxRows` | `number` | Most rows inline, as from a `Query()`. Rows written out stop at `limits.maxInlineRows` if lower. A chart by reference loads up to `ChatUiChart.defaults.maxRows` instead. Default 5,000. |
| | `maxSeries` | `number` | Most series the model may declare. Default 8. |
| | `seriesTypes` | `CategorySeriesType[]` | Series types the model may use, for a series and the chart. The chart's `type` also takes `bar` and `pie`. Without `column`, the default type is the first listed. Default the types the page's Highcharts can draw, or every type with no Highcharts. Lists at least one type, else the spec throws. See [Expecting a waterfall or a bubble without `highcharts-more`](#expecting-a-waterfall-or-a-bubble-without-highcharts-more). |
| | `height` | `number` | Chart body height, in pixels. Default the `--xh-chat-chart-height` variable. |
| | `valueColors` | `ChatUiValueColors` | Colors by value for this spec's charts. Replaces `ChatUiChart.defaults.valueColors`. `{}` for none. |
| | `splitLimit` | `number` | Most series one `splitBy` draws, for this spec's charts. Replaces `ChatUiChart.defaults.splitLimit`. |
| | `chartConfig` | `ChatUiChartConfig` | Hoist config for this spec's charts. Replaces `ChatUiChart.defaults.categoryChartConfig`. |
| | `showTypeSwitch`, `showStackingSwitch` | `boolean` | Show the type or stacking switch of the expanded chart. The model's prop wins. Default the setting of the same name in `ChatUiChart.defaults`. |
| `chatUiXYChartSpec` | `maxRows` | `number` | Most rows inline, as from a `Query()`. Rows written out stop at `limits.maxInlineRows` if lower. A chart by reference loads up to `ChatUiChart.defaults.maxRows` instead. Default 5,000. |
| | `maxSeries` | `number` | Most series the model may declare. Default 8. |
| | `seriesTypes` | `XYSeriesType[]` | Series types the model may use. Default the types the page's Highcharts can draw, or every type with no Highcharts. Lists at least one type, else the spec throws. See [Expecting a waterfall or a bubble without `highcharts-more`](#expecting-a-waterfall-or-a-bubble-without-highcharts-more). |
| | `height` | `number` | Chart body height, in pixels. Default the `--xh-chat-chart-height` variable. |
| | `valueColors` | `ChatUiValueColors` | Colors by value for this spec's charts. Replaces `ChatUiChart.defaults.valueColors`. `{}` for none. |
| | `splitLimit` | `number` | Most series one `splitBy` draws, for this spec's charts. Replaces `ChatUiChart.defaults.splitLimit`. |
| | `chartConfig` | `ChatUiChartConfig` | Hoist config for this spec's charts. Replaces `ChatUiChart.defaults.xyChartConfig`. |
| `chatUiStatCardStripSpec` | `maxItems` | `number` | Most figures. Default 4. |
| | `maxTrendPoints` | `number` | Most values in the trend of a figure. Default 60. |
| `chatUiRecordCardSpec` | `maxFields` | `number` | Most fields. Default 16. |
| | `maxActions` | `number` | Most actions. Default 4. |
| | `actionTypes` | `ChatUiActionType[]` | Kinds of action the model may put on the card. Default `['send']`. |
| `chatUiStackSpec` | - | - | No options beyond `name` and `description`. |
| `chatUiMarkdownSpec` | `maxLength` | `number` | Most characters of text the model may send. Default 2,000. |
| `chatUiButtonSpec` | `actionTypes` | `ChatUiActionType[]` | Kinds of action the model may put on the button. Default `['send', 'state']`. |
| `chatUiSelectSpec` | `maxOptions` | `number` | Most choices. Default 50. |
| `chatUiSegmentedControlSpec` | `maxOptions` | `number` | Most choices. Default 6. |
| `chatUiRadioInputSpec` | `maxOptions` | `number` | Most choices. Default 8. |
| `chatUiFormSpec` and the other inputs | - | - | No options beyond `name` and `description`. |
| `chatUiTabContainerSpec` | `maxTabs` | `number` | Most tabs. Default 6. |
| `chatUiCardSpec` | - | - | No options beyond `name` and `description`. |
| `chatUiCalloutSpec` | `maxLength` | `number` | Most characters of text. Default 500. |
| `chatUiBadgeSpec` | - | - | No options beyond `name` and `description`. |
| `chatUiIconSpec` | `names` | `string[]` | Icons the description offers the model, by name in Hoist's icon set. Any icon Hoist knows still renders. Default `CHAT_UI_ICON_NAMES`. |
| `chatUiSeparatorSpec` | - | - | No options beyond `name` and `description`. |
| `chatUiPropertyTableSpec` | `maxItems` | `number` | Most labeled values shown. Default 24. |
| `chatUiProgressBarSpec` | - | - | No options beyond `name` and `description`. |
| `chatUiTreeMapSpec` | `maxNodes` | `number` | Most boxes. Default 60. |
| | `height` | `number` | Treemap body height, in pixels. Default the `--xh-chat-chart-height` variable. |

### App-wide defaults

Set these once at startup, in the app's `AppModel` or `Bootstrap.ts`, as for Hoist's own
component defaults. Set `ChatUiGrid.defaults.maxRows` and `ChatUiChart.defaults.maxRows` before
you build the specs and the catalog. Each limit is written once into the prompt and the tool
descriptions, and into the largest `top` a spec's schema allows, as each is built. The load and the checks at `execute` read the limits live, so a later change
would leave the prompt stating the old one.

```typescript
ChatUiGrid.defaults.maxRows = 20_000;
ChatUiChart.defaults.maxRows = 2_000;
// With a data source that sets `sorts: true`.
ChatKit.defaults.sourceSorts = true;
const catalog = new ChatUiCatalog({components});
```

| Default | Value | Description |
|---------|-------|-------------|
| `ChatUiGrid.defaults.maxRows` | 50,000 | Most rows a table by reference loads, for its card and its full grid. A larger result previews, and pages from a source that sorts. Lower it for wide results. A grid's `top` can reach it. Set it before you build the specs and the catalog, which state it in the prompt and the schema. |
| `ChatUiGrid.defaults.previewRows` | 8 | Most rows the preview shows, and all a card by reference loads |
| `ChatUiGrid.defaults.previewColumns` | 6 | Most columns the preview shows. A card by reference loads the first this many of the view. |
| `ChatUiGrid.defaults.pageSize` | 1,000 | Rows per page of a full grid that pages a result over `maxRows` |
| `ChatUiGrid.defaults.fullGridConfig` | null | A partial Hoist `GridConfig` for the full grid, or a function of the request, the artifact and the plan that returns one, merged over the kit's own. See [Show a table by reference](#show-a-table-by-reference). |
| `ChatUiChart.defaults.maxRows` | 5,000 | Most rows a chart by reference loads, for the chart and the time series, category and XY charts, in the card and expanded. Set it before you build the catalog, which states it in its prompt. |
| `ChatUiChart.defaults.maxInlineSeries` | 5 | Most series an inline chart draws |
| `ChatUiChart.defaults.maxInlinePoints` | 500 | Most points per series an inline chart draws, sampled evenly |
| `ChatUiChart.defaults.splitLimit` | 20 | Most series one `splitBy` draws, for the time series, category and XY charts. The footer notes values past it. A spec's `splitLimit` option replaces it. |
| `ChatUiChart.defaults.valueColors` | null | Colors of the values of columns, by column and then value, for the time series, category and XY charts. See [Color values the same in every chart](#color-values-the-same-in-every-chart). |
| `ChatUiChart.defaults.timeSeriesChartConfig` | null | Hoist `TimeSeriesChartConfig` for every time series chart, or a function of the tier and the props that returns one. See [Set Hoist chart config for the app](#set-hoist-chart-config-for-the-app). |
| `ChatUiChart.defaults.categoryChartConfig` | null | Hoist `CategoryChartConfig` for every category chart, as above. |
| `ChatUiChart.defaults.xyChartConfig` | null | Hoist `XYChartConfig` for every XY chart, as above. |
| `ChatUiChart.defaults.showRebaseSwitch` | true | Show the rebase switch of an expanded time series chart |
| `ChatUiChart.defaults.showTypeSwitch` | true | Show the type switch of an expanded category chart |
| `ChatUiChart.defaults.showStackingSwitch` | true | Show the stacking switch of an expanded category chart, where its series stack |

### Component props

| Component | Props from the model | Other props |
|-----------|----------------------|-------------|
| `ChatUiGrid` | `title`, `columns`, `rows`, `sortBy` | `isPartial`, `dataHandle`, `registry`, `view` |
| `ChatUiChart` | `title`, `type`, `xAxis`, `yAxis`, `series`, `subtitle` | `isPartial`, `height`, `dataHandle`, `registry`, `view` |
| `ChatUiTableView` | - | `request`, `tbarItems`, `panelProps` |
| `ChatUiChartView` | - | `request`, `tbarItems`, `panelProps` |
| `ChatUiTimeSeriesChart` | `timeField`, `series`, `title`, `range`, `rebase` and the rest above | `rows`, `dataHandle`, `registry`, `isPartial`, `isLoading`, `height`, `onPropChange` |
| `ChatUiTimeSeriesChartView` | - | `request`, `tbarItems`, `panelProps` |
| `ChatUiCategoryChart` | `categoryField`, `series`, `title`, `type`, `stacking` and the rest above | `rows`, `dataHandle`, `registry`, `isPartial`, `isLoading`, `height`, `onPropChange` |
| `ChatUiCategoryChartView` | - | `request`, `tbarItems`, `panelProps` |
| `ChatUiRecordCard` | `title`, `subtitle`, `fields`, `actions` | `chatModel`, `runActionAsync`, `isPartial` |
| `ChatUiStack` | `direction`, `gap`, `title` | `children` |
| `ChatUiMarkdown` | `text` | `isPartial` |
| `ChatUiTabContainer` | `titles` | `children`, `isPartial` |
| `ChatUiTreeMap` | `title`, `nodes`, `format`, `heatLabel`, `heatFormat` | `height`, `isPartial` |

The card, callout, badge, separator, property table and progress bar specs render Hoist
components, and have no component of their own. Their props from the model:

| Spec | Props from the model |
|------|----------------------|
| `chatUiCardSpec` | `title`, `intent`, `collapsible`, `collapsed` |
| `chatUiCalloutSpec` | `intent`, `title`, `text` |
| `chatUiBadgeSpec` | `label`, then an optional `intent` |
| `chatUiIconSpec` | `name`, then an optional `intent`, `size` and `title` |
| `chatUiSeparatorSpec` | `label` |
| `chatUiPropertyTableSpec` | `entries`, each a `label` and an optional `value`, `format` and `intent`, then `columns` |
| `chatUiProgressBarSpec` | `label` and `value`, then an optional `max`, `format`, `intent` and `target` |

See the TSDoc in each source file for the full shape of the props.

### Form component props

Each input takes these props, in this order. `value` comes last, where lang-core's prompt tells
a model to bind a `$variable`.

| Component | Props |
|-----------|-------|
| `form` | `title` |
| `button` | `label`, `action`, `intent` |
| `textInput`, `textArea`, `numberInput` | `name`, `label`, `placeholder`, `rules`, `value` |
| `select` | `name`, `options`, `label`, `placeholder`, `multi`, `rules`, `value` |
| `dateInput` | `name`, `label`, `rules`, `value` |
| `checkbox`, `switchInput` | `name`, `label`, `value` |
| `segmentedControl`, `radioInput` | `name`, `options`, `label`, `rules`, `value` |
| `slider` | `name`, `min`, `max`, `label`, `step`, `format`, `range`, `value` |

An option is a value, or an object with a `value` and a `label`. `name` is the key of the field
among the values a form sends, so it must be unique in its form. See `ChatUiInput.ts` for the
shared types.

## Extension Points

- **Describe your data** - pass a `description` that names your app's records, so the model
  knows when a grid or chart fits.
- **Rename** - pass `name` to give a component a domain name, such as `positions`. This also
  renames its tool.
- **Limit** - lower `maxRows`, `maxPoints` and the other limits to keep replies small and fast.
- **Write your own** - a component bound to app data follows the same pattern. Write a spec
  with a props schema and a `render` that returns a Hoist component. See
  [`/genui/`](../../../genui/README.md). For data the model should not see, take an id in the
  props and load the data in the component.
- **Show the full tier elsewhere** - `ChatUiTableView` and `ChatUiChartView` take a table or
  chart request. Mount one in your own layout, or publish your own `ChatSidePanelModel`.
- **Expand your own component** - put `chatUiExpandButton` in a `chatUiFrame`'s `headerItems`,
  and open a `ChatContentRequest` that renders a larger view in the side panel. See
  [Side panel](../../../core/README.md#side-panel).
- **Match the look** - `chatUiFrame` draws the bordered surface, header strip and footer of the
  built-in components, and `chatUiSkeleton` their placeholder. `fmtChatUiValue()` formats a value
  with a format reference as they do, optionally `compact`. `chatUiFormatSchema()` declares the same
  format props in your own schemas. Both are in
  [`/genui/`](../../../genui/README.md#format-numbers-and-dates).

- **Write an input of your own** - list the prop that the user changes in `stateProps`, and
  write it with `context.setProp()`. See
  [Write a component the user changes](../../../genui/README.md#write-a-component-the-user-changes).

## Common Pitfalls

### Expecting an input to show outside a nested answer

The form, the button and the inputs have `standalone: false`. They have no tool and no tag of
their own, as an input alone has nothing to submit it. Add a container, and the `document` mode
or a text format whose program nests components.

### Asking for long text in a form

A form sends its values as the context of a message, which holds at most 100 characters per
value. A text area is for a short note. Ask the user to write a long answer as their own message.

### Sending fractions as percentages

The `percent` format multiplies by 100, as Excel does. The model must send `0.125` for 12.5%.
The format descriptions in each schema tell the model so.

### Expecting a chart without Highcharts

`ChatUiChart` renders a Hoist `Chart`, which shows a placeholder if the app has not installed
Highcharts. Install it in `Bootstrap.ts` with `installHighcharts()`.

### Expecting a time series chart without Highcharts Stock

`ChatUiTimeSeriesChart` renders Hoist's time series chart, which draws with Highcharts Stock. If
the app loaded base Highcharts only, the chart shows Hoist's error placeholder. See Hoist's
`cmp/chart` README for how to load Stock.

### Expecting a waterfall or a bubble without `highcharts-more`

`ChatUiCategoryChart` draws a waterfall, and `ChatUiXYChart` a bubble, with the Highcharts
`highcharts-more` module. Without it, a waterfall or a bubble shows Hoist's error placeholder.

So each spec offers the model only the series types the page can draw. It reads Highcharts'
`seriesTypes` as the spec is built, and drops `waterfall` or `bubble` from the schema and the
description where the module is missing. Build the catalog after `installHighcharts()`.

With no Highcharts installed at all, as in a build script or a test, a spec offers every type,
so that a catalog export matches a browser with every module. An app that installs only some
modules should set the spec's `seriesTypes` option. It wins over the check, so the browser and
the export agree.

### Expecting a treemap without its Highcharts modules

`ChatUiTreeMap` renders a Hoist `TreeMap`, which needs two Highcharts modules. Import them in
`Bootstrap.ts`, in this order, before the call to `installHighcharts()`:

```typescript
import 'highcharts/modules/heatmap';
import 'highcharts/modules/treemap';
```

The heatmap module holds the color axis that colors a box by its heat. The `coloraxis` module
does the same. With neither, the treemap draws, but every box takes one default color.

### Passing model text to a Hoist prop that reads markup

A Hoist component may read a string prop as markup. `Banner` renders a string `message` with
Hoist's markdown, which loads images, and Highcharts reads a label as HTML. `Callout` renders a
string body as plain text, so the callout spec passes rendered chat markdown to show markdown. Model text may come
from a prompt injection. The built-in specs pass it as rendered chat markdown, or escape it. Do
the same in a spec of your own.

### Keeping limits high

Every later step of a turn resends a component's props with the history. A grid of 100 rows
costs those tokens on each step after it. Lower `maxRows` and `maxPoints` to what a reader can
take in. For larger results, use a table by reference.

### Writing a filter over a large result

A table or chart by reference never runs a view over part of a result. A view that needs the whole
result, such as a filter, works only up to the component's `maxRows`. Over it, the component says
why it cannot show the view. Have the tool filter on the server and return a smaller result. Set
`sorts` on a source that can sort, with `ChatKit.defaults.sourceSorts` to match, so a large
result can take a sort and a top.

### Expecting the source and the browser to sort text alike

A source can order text by another collation or case rule than the browser. A sorted preview from
the source can then differ from the same view sorted in the full grid, on a text column. The kit
does not fix this known limit.

## Related Packages

- [`/genui/`](../../../genui/README.md) - `ChatUiCatalog`, `ChatUiComponentSpec`, and protocol
  adapters
- [`/desktop/cmp/chat/`](../chat/README.md) - the chat components that display tool calls,
  including inline generative UI, and `ChatSidePanel`, which shows the full tier
- [`/core/`](../../../core/README.md) - `ChatModel` and `ChatToolSpec`
- [Protocols](../../../docs/protocols.md) - how generative UI protocols relate to the kit
- hoist-react `/cmp/grid/` - `GridModel`, columns, and renderers
- hoist-react `/cmp/tab/` - `TabContainer` and `TabContainerModel`
- hoist-react `/cmp/card/`, `/cmp/callout/`, `/cmp/badge/` and `/cmp/treemap/` - `Card`,
  `Callout`, `Badge` and `TreeMap`
- hoist-react `/cmp/chart/` - `ChartModel`, and installing Highcharts
- hoist-react `/format/` - the number and date formatters
- hoist-react `/desktop/cmp/form/`, `/cmp/form/` and `/cmp/input/` - `FormField`, `FieldModel`,
  validation rules, and the change and commit cycle of an input
