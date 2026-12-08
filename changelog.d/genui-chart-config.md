### 🎁 New Features

* Added `ChatUiChart.defaults.timeSeriesChartConfig`, `categoryChartConfig` and `xyChartConfig`,
  and a `chartConfig` option on each chart spec. Each takes a partial Hoist chart config, or a
  function of the tier and the props that returns one. Use them for any key but `store`, such as
  `legend`, `showNavigator`, `rangePresets`, `seriesDefaults`, `contextMenu`, `onPointClick` or
  `highchartsConfig`. The model's props win over the app's config.
* Added `showRebaseSwitch`, `showTypeSwitch` and `showStackingSwitch`, to hide the switches of an
  expanded time series or category chart. Each is a model prop, a spec option and a
  `ChatUiChart.defaults` setting.
