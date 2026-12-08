### 💥 Breaking Changes

* Generative UI components now take Hoist's `FormatRef` as their `format`, for numbers and dates,
  as grid columns and charts do. See the v4 upgrade notes.
* Removed `decimals`. Set `precision` in the format reference.
* Removed the `currency` and `none` formats. Use `{name: 'number', prefix: '$'}` and
  `{name: 'number', withCommas: false}`.
* Removed `units` from `ChatDataView`, from time series and category charts and from their axes.
  Use a scaled format, such as `millions`. A view no longer changes a value.
* `ChatDataColumn.format` now takes a `FormatRef`. Removed `ChatDataColumn.decimals` and `units`.
* Removed `ChatUiNumberFormat`, `ChatDataUnits`, `CHAT_UI_NUMBER_FORMAT_SCHEMA`,
  `CHAT_UI_DECIMALS_SCHEMA`, `fmtChatUiNumber()` and `getNumberFormatOptions()`.
* Replaced `CHAT_DATA_VIEW_PROPERTIES` and `CHAT_CHART_VIEW_PROPERTIES` with
  `chatDataViewProperties()` and `chatChartViewProperties()`. Their `maxTop` option sets the largest
  `top` the model may write.
* Result tables show negatives with a minus sign unless the format sets `ledger: true`.
* Stored replies that use `currency`, `none`, `decimals` or `units` fail validation and show as
  fallbacks.
* The OpenUI signatures in `toExport().formats.openui.components` name the format types
  `NumberFormat`, `DateFormat` and `Format`. A server that writes its own prompt from them must
  also write the definitions in `types`.

### 🎁 New Features

* Added `chatUiFormatSchema()`, the schema of a format prop. It offers the model a short list of
  options and the app's `Formats.register()` presets. The catalog checks a format with
  `Formats.validate()`, so any valid Hoist reference renders.
* Added `fmtChatUiValue()`, which formats a value with a `FormatRef` as the kit's components do.
* Grid date columns and artifact date columns now take a date format.
* A chart by reference, and the series of time series and category charts, now take a `format`.
* Date axes now take a date format: `timeFormat` and `timeAxisFormat` on time series charts,
  `categoryFormat` on category charts, and `xAxis.format` on the inline chart.
* Time series and category charts take the formats of their data's columns, as a table of the
  same result does. A series with no format, on an axis with none, takes its column's format.
  `timeFormat` and `categoryFormat` default to the format of their date column. A category
  column's format applies only if it keeps each date a category of its own. The model's own format
  wins, and a column format that is not valid is ignored. A category chart whose `categoryFormat`
  shows two dates as one category says so, and draws nothing.
* Time series, category and generic charts take a `subtitle`, shown in the chart under the title,
  in the card and in the expanded chart. `ChatChartRequest` adds `subtitle`.
* The OpenUI prompt names the type of a format prop, such as `NumberFormat`, and defines each name
  once, ahead of the signatures. The prompt of a catalog of every built-in component drops from
  30,854 to 27,770 characters. `OpenUiLibrary` and the format's export add `types`, the
  definition of each name.
