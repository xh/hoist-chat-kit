### 💥 Breaking Changes

* Components by reference load their rows with `useChatDataLoad()`. Removed `ChatDataHandle`,
  `registry.getHandle()`, `loadRangeAsync()` and `ChatUiRenderContext.data`. See the v4 upgrade
  notes.
* A `dataProps` entry takes a `consumer` and a `maxRows`, which `useChatDataLoad()` requires, and
  drops `pageSize`.
* `ChatDataLoadSpec` adds `columns` and `sortBy`. A source must return every requested column and
  exactly the rows requested, or the load fails.
* A view that its result is too large for now fails with the reason, where it used to run over the
  rows loaded so far.
* `chatUiGrid()` and the chart cards take `load` in place of `dataHandle`. Removed
  `ChatUiGrid.defaults.exportConfirmAbove`.

### 🎁 New Features

* Added `planLoad()`, the one rule for every load by reference, and `registry.lease()`, which keeps
  rows while a component shows them and drops them after.
* Added `useChatDataLoad()` and `ChatDataLoadModel`. A component loads only the rows it shows, once
  its props complete and it scrolls into view.
* A table by reference loads its preview rows only. Its full grid loads a result within
  `ChatUiGrid.defaults.maxRows` whole, and pages a larger one from a source that `sorts`.
* Charts by reference load only the columns they plot, up to the spec's `maxRows`, and can plot a
  top of any result. The expanded chart drops its silent cap of 10,000 rows.
* Added `ChatUiGrid.defaults.maxRows`, `ChatDataSource.sorts` and `describeDataViewProblems()`.
