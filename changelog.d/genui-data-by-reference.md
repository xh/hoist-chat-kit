### 💥 Breaking Changes

* Components by reference load their rows with `useChatDataLoad()`. Removed `ChatDataHandle`,
  `registry.getHandle()`, `loadRangeAsync()` and `ChatUiRenderContext.data`. See the v4 upgrade
  notes.
* A `dataProps` entry takes a `consumer` and a `maxRows`, which `useChatDataLoad()` requires, and
  drops `pageSize`.
* `ChatDataLoadSpec` adds `columns`, `sortBy` and `artifact`, the artifact with its `metadata`. A
  source must return every requested column and exactly the rows requested, or the load fails.
* A view that its result is too large for now fails with the reason, where it used to run over the
  rows loaded so far.
* `chatUiGrid()` and the chart cards take `load` in place of `dataHandle`. Removed
  `ChatUiGrid.defaults.exportConfirmAbove`.
* `chatUiChartSpec()` no longer takes `maxRows`. Set `ChatUiChart.defaults.maxRows`, which every
  chart by reference reads. The time series and category charts' `maxRows` now caps inline rows
  only.

### 🎁 New Features

* Added `planLoad()`, the one rule for every load by reference, and `registry.lease()`, which keeps
  rows while a component shows them and drops them after.
* Added `useChatDataLoad()` and `ChatDataLoadModel`. A component loads only the rows it shows, once
  its props complete and it scrolls into view.
* A table by reference loads its preview rows only. Its full grid loads a result within
  `ChatUiGrid.defaults.maxRows` whole, and pages a larger one from a source that `sorts`.
* Charts by reference load only the columns they plot, up to `ChatUiChart.defaults.maxRows`, and
  can plot a top of any result. The expanded chart drops its silent cap of 10,000 rows.
* Added `ChatUiGrid.defaults.maxRows`, `ChatUiChart.defaults.maxRows`, `ChatDataSource.sorts` and
  `describeDataViewProblems()`.
* The table and chart specs by reference state the views a large result allows in their description,
  with their `maxRows` filled in. Their `top` can reach that limit. Added `ChatKit.defaults.sourceSorts`, for a source that sorts,
  and a `sourceSorts` spec option that overrides it.
* Added `describeArtifact()`, the line a client tool returns to tell the model an artifact's
  columns, row count and the views it allows.
* A component or document call whose view of an artifact cannot show now fails at `execute` with the
  reason, so the model can correct it.
* Added `ChatUiGrid.defaults.fullGridConfig`, a partial Hoist `GridConfig` or a function that
  returns one, merged over the full grid's own config, such as its context menu and export options.
* Added `ChatLoadPlan.reasonCode`, a `ChatLoadReasonCode` beside `reason` for each refusal, so a
  component can word its own message.
