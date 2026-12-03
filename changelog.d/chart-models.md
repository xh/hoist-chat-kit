### 💥 Breaking Changes

* Requires `@xh/hoist` 92 or later, with its new chart models, for the desktop generative UI
  barrel (`desktop/cmp/genui`) and for `ChatSidePanel`. Both import `chatUiTimeSeriesChartSpec()`
  and `chatUiCategoryChartSpec()` with their expanded views, which draw Hoist's
  `TimeSeriesChartModel` and `CategoryChartModel`. An app that imports either needs that build,
  whether or not it shows these charts.
* `timeSeriesChart` needs Highcharts Stock, and a waterfall `categoryChart` needs the Highcharts
  `highcharts-more` module. The app installs both. Without them, the chart shows Hoist's error
  placeholder.

### 🎁 New Features

* Added `ChatUiComponentSpec.rowProps`, which sets a cap of its own on the inline items of an array
  prop, in place of the catalog's `maxInlineRows`. A cap above the catalog's is for rows from a
  data query, and applies in OpenUI Lang, whose prompt states it. Rows the model writes out in
  other modes stop at the catalog's cap. `validate()` and `validateDocument()` take `queryRows` to
  check a prop's own cap in full.
* Enhanced `ChatUiComponentSpec.dataProps` to take a prop typed as an `anyOf` with a string branch,
  so that one prop takes the id of an artifact or the rows themselves. The OpenUI Lang prompt names
  such props as ones that take the rows of a `Query()` result.
* Enhanced the OpenUI Lang gate to say that the data is too large to show, and to ask for fewer
  rows, where the state and query results of a program pass its cap on values.
* Added `chatUiTimeSeriesChartSpec()`, a `timeSeriesChart` component over Hoist's
  `TimeSeriesChartModel`. It takes an artifact id or rows, such as an OpenUI `Query()` result, with
  `range` and `rebase` as state props. Axes take the kit's `number`, `percent` and `currency`
  formats, scaled by `units`, and an axis can set `units` of its own, such as a volume pane in
  thousands beside prices in currency. A series can set `colorBy: 'sign'`, as for P&L bars, and
  `excludeFromRebase`, as for a volume pane. Expand opens `ChatUiTimeSeriesChartView`, with the
  navigator, range buttons and a rebase switch, through the new `ChatTimeSeriesChartRequest`. New
  rows from a `Query()` update the chart in place.
* Added `ChatUiElement.isLoading` and `ChatUiRenderContext.isLoading`, true while the data that an
  element's props read is still loading. The OpenUI Lang format sets it for an element that reads
  a `Query()` with no result yet, so a component can show that its rows are loading rather than an
  empty result. The catalog ignores the flag in a document that the model writes.
* Enhanced the fallback caption of an element whose inline rows pass their cap, to say how many
  rows it got and how many it takes.
* Added `chatUiCategoryChartSpec()`, a `categoryChart` component over Hoist's
  `CategoryChartModel`: values across named categories as columns, bars, lines, areas, a pie or a
  waterfall. It takes the same data, series shorthand, axes, value lines, filter and units as
  `timeSeriesChart`. A series can split by a column, set its own type and axis for a combo, and
  mark the total and subtotal rows of a waterfall. `type` and `stacking` are state props. Expand
  opens `ChatUiCategoryChartView`, with switches for the types that fit the series and for the
  stacking, through the new `ChatCategoryChartRequest`. Its description sends values over dates to
  a time series chart.
* Both new charts keep category and split values as written, so a code such as `00123` keeps its
  zeros. A card says what to fix when rows repeat a category or a time within one series, and
  notes split values past 20 that it does not draw.
