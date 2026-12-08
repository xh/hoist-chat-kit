### 🎁 New Features

* Added `chatUiXYChartSpec()`, a generative UI chart over Hoist's `XYChartModel`. It draws one point
  per row as a scatter, a bubble or a line, with split series and point labels, by reference or
  inline. Expand opens `ChatUiXYChartView`, by a new `xyChart` side panel request. An app with its
  own `ChatSidePanelHost` must handle that request - see the v4 upgrade notes. A bubble needs the
  Highcharts `highcharts-more` module.
* Added `ChatUiChart.defaults.valueColors`, colors of the values of columns, such as `{sector:
  {Technology: '#1f77b4'}}`. The time series, category and XY charts color a series split by a
  listed column. A pie, and a chart with one series of columns or bars, color each category by its
  value. A spec's `valueColors` option replaces it.
* Added `ChatUiChart.defaults.splitLimit`, the most series one `splitBy` draws, default 20. It
  sets Hoist's `splitLimit` and the footer note that names the values past it. The time series,
  category and XY chart specs take a `splitLimit` option that replaces it.
* The category and XY chart specs offer the model a `waterfall` or a `bubble` only where the page's
  Highcharts has the `highcharts-more` module. With no Highcharts installed, as in a build script,
  they offer every type. A new `seriesTypes` option sets the types, for an app that installs only
  some modules.

### ⚙️ Technical

* Updated `@xh/hoist` to 92.0.0-SNAPSHOT.1796739431148, for `XYChartModel`,
  `BaseStoreChartModel`, split counts and category colors on column charts.
