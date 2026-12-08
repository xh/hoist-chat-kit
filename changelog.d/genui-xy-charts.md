### 🎁 New Features

* Added `chatUiXYChartSpec()`, a generative UI chart over Hoist's `XYChartModel`. It draws one point
  per row as a scatter, a bubble or a line, with split series and point labels, by reference or
  inline. Expand opens `ChatUiXYChartView`, by a new `xyChart` side panel request. A bubble needs
  the Highcharts `highcharts-more` module.
* Added `ChatUiChart.defaults.valueColors`, colors of the values of columns, such as `{sector:
  {Technology: '#1f77b4'}}`. The time series, category and XY charts color a series split by a
  listed column, and a pie's slices by its category column. A spec's `valueColors` option replaces
  it.

### ⚙️ Technical

* Updated `@xh/hoist` to 92.0.0-SNAPSHOT.1796712677192, for `XYChartModel` and
  `BaseStoreChartModel`.
