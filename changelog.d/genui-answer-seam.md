### 💥 Breaking Changes

* `ChatUiCatalogConfig.urlAllowList` now matches each entry by its parsed origin and path prefix. An
  entry with a path, which counted as its origin, now allows only URLs under that path. Check any
  entry with a path, and widen it to its origin if needed.

### 🎁 New Features

* Added `ChatUiCatalogConfig.answers`, which takes a `ChatUiAnswerRenderer`. The renderer lays out
  each document in place of the catalog, and supplies the document tool. See
  [ChatUiAnswerRenderer](genui/README.md#chatuianswerrenderer).
* Added `ChatUiCatalog.renderComponent()` and `renderElementFallback()`, and made
  `renderPlaceholder()`, `renderFallback()`, `elementProblems()` and `artifactsOf()` public, so
  that an answer renderer draws each element as the catalog does.
* Added `ChatUiCatalog.documentsOf()`, which lists the documents in a reply, and `callBudgetOf()`,
  which gives the `ChatUiCallBudget` of tool calls that a chat's UI may start.
* Added `ChatToolSpec.allowActions`. Set it to `false` for a tool that only the model may call. A
  `callTool` action that names the tool fails before it asks the user.
