### 💥 Breaking Changes

* `ChatUiAdapter.translate()` now takes `{catalog, isPartial}` as its second argument, in place of
  the catalog. See
  [Update Protocol Adapters](docs/upgrade-notes/v4-upgrade-notes.md#4-update-protocol-adapters).
* Renamed `chatUiMetricsSpec()` to `chatUiStatCardStripSpec()`, which renders Hoist's
  `StatCardStrip` with a `StatCard` per figure. Its catalog name is now `statCardStrip`, its tool
  `show_stat_card_strip` and its `metrics` prop `cards`. Renamed `ChatUiMetric` to `ChatUiStatCard`,
  and the spec's props and options types to match. Removed the `ChatUiMetrics` component,
  `chatUiMetrics()`, `ChatUiMetricsProps` and the `xh-chat-ui-metrics__*` classes, and the
  `--xh-chat-tile-min-width` and `--xh-chat-tile-value-font-size` variables. Set Hoist's
  `--xh-stat-card-*` variables instead. See
  [Move Metrics to the Stat Card Strip Spec](docs/upgrade-notes/v4-upgrade-notes.md#6-move-metrics-to-the-stat-card-strip-spec).
* Renamed `chatUiCardSpec()` to `chatUiRecordCardSpec()` and `ChatUiCard` to `ChatUiRecordCard`.
  Its catalog name is now `recordCard`, its tool `show_record_card` and its class
  `xh-chat-ui-record-card`. Renamed `ChatUiCardField` and the props and options types to match.
  The record card now renders a Hoist `Card` that holds a `PropertyTable`. Removed the
  `xh-chat-ui-card__fields`, `__field`, `__label` and `__value` classes and the
  `--xh-chat-card-section-pad` variable. Set Hoist's `--xh-card-*` and `--xh-property-table-*`
  variables under `.xh-chat-ui-record-card` instead. `chatUiCardSpec()`, `ChatUiCardSpecProps` and
  the catalog name `card` now belong to a container over Hoist's `Card`. Code that still calls
  `chatUiCardSpec()` compiles but loses the `show_card` tool, so search for each use. Stored
  replies that name `card` or `metrics` need a catalog migration. See
  [Rename the Card Spec](docs/upgrade-notes/v4-upgrade-notes.md#8-rename-the-card-spec).
* Removed `AgUiCodecConfig.state`. The chat now holds the agent's state, and `AgUiCodec` sends it
  with each run. Move a codec `state` to `ChatModelConfig.prepareAgentState`. A backend that
  emits `STATE_SNAPSHOT` now gets its state back with every run. See
  [Move the Agent State to the Chat](docs/upgrade-notes/v4-upgrade-notes.md#7-move-the-agent-state-to-the-chat).

### 🎁 New Features

* Added `ChatUiTextFormat`, a grammar for UI in reply text, and `ChatUiCatalogConfig.textFormats`.
  The tag grammar is now the first format, `chatUiTagFormat()`, and the default. `modes` take the
  name of a format, such as `tags`, to explain it to the model. `ChatUiCatalog.version` now covers
  any format other than the default, by name and by its optional `version`.
* Added `ChatUiCatalog.parseText()`, to split text with every text format, `toCopyText()`, to
  turn parsed text into words, and `toExport()`, to export the catalog for a server in one call.
* Added `ChatUiDocument.isPartial`, true while a document still grows, and
  `ChatUiElement.isPartial`, so that a format can mark each element of a partial document as
  complete. A complete element renders in full while the rest streams.
* `ChatUiCatalog.createDataRenderers()` now renders a document from an adapter or an `xh.chat.ui`
  data part as partial while it sets `isPartial`, with a placeholder for each element still to
  come. An adapter sets it from the `isPartial` of its context.
* Added `ChatUiComponentSpec.standalone`. A component that sets it to `false` shows only inside a
  nested answer, with no tool or tag of its own.
* Added `chatUiStackSpec()`, a column or row container for nested answers, and
  `chatUiMarkdownSpec()`, markdown text for the prose between their components. Neither is
  standalone.
* Added `chatUiTabContainerSpec()` and `chatUiCardSpec()`, containers for nested answers over
  Hoist's `TabContainer` and `Card`. A tab container shows one child at a time, named by
  `titles`. A card groups its children under a title, and the user can collapse it. Neither is
  standalone.
* Added `chatUiCalloutSpec()`, a note, success, warning or error message over Hoist's `Callout`,
  with the `show_callout` tool. Its text renders as chat markdown, which loads no image. In a
  `.xh-chat--compact` chat, it takes the callout's compact size.
* Added `chatUiBadgeSpec()`, a Hoist `Badge` with a short label, and `chatUiSeparatorSpec()`, a
  Hoist `Separator` between the parts of a nested answer, with an optional label. The model puts
  several badges in a row stack. Neither is standalone.
* Added `chatUiTreeMapSpec()`, boxes sized by one number and colored by another over Hoist's
  `TreeMap`, with the `show_tree_map` tool. The app imports two Highcharts modules in its
  `Bootstrap.ts`: `highcharts/modules/heatmap`, then `highcharts/modules/treemap`.
* Added `chatUiPropertyTableSpec()`, a list of labeled values over Hoist's `PropertyTable`. It
  formats each number, and shows its first `maxItems` entries with a count of the rest. A compact
  chat gives it Hoist's compact size. It is not standalone.
* Added `chatUiProgressBarSpec()`, a Hoist `ProgressBar` with a value against a maximum and an
  optional target. It formats the figure over the bar. The model puts several in a stack. Hoist's
  `ProgressBar` has no compact size, so a bar looks the same in a compact chat. It is not
  standalone.
* Added `trend` to a card of `chatUiStatCardStripSpec()`, the past values of that figure, which its
  `StatCard` draws as a Hoist `Sparkline` under the value. The `maxTrendPoints` option bounds it.
* Added `chatUiRadioInputSpec()`, a list of choices with one selected over Hoist's `RadioInput`.
  It keeps the type of each value, number or text. `chatUiInputSpecs()` returns it.
* Added `chatUiSliderSpec()`, a number in a range over Hoist's `Slider`. A slider with `range`
  holds a low and a high value. It writes its value once the user stops moving a handle, so a drag
  makes one write. `chatUiInputSpecs()` returns it.
* Added `ChatModel.streamingMessageId`, the id of the reply in progress. It changes only as a turn
  starts or ends, so a renderer that reads it does not re-render as the reply streams.
* Enhanced Copy and the announcement of a finished reply to read UI in the reply's text as words,
  from `toCopyText()`, not as its source. A host's `getCopyText` still wins for Copy.
* Added `openUiLangFormat()` in `/genui/openui/`, an experimental text format for OpenUI Lang. It
  renders each program in the reply text with catalog components, element by element as it
  streams, and keeps the prose around a fenced program as markdown. Its prompt section comes from
  lang-core's own generator, with the kit's rules.
* Added `openUiLangAdapter()`, which renders an OpenUI Lang program sent in a data part of type
  `openui`, element by element while the reply streams.
* Added `toOpenUiLibrary()`, which exports a catalog as an OpenUI library: the JSON Schema that
  OpenUI parsers read programs against, and a signature per component. The format's entry in
  `toExport().formats` carries it, for a server. `formatOpenUiProgram()` writes a document as a
  program, for prompt examples and scripted demos.
* Added `isChatUiActionSchema()`, true for a schema that `chatUiActionSchema()` returned. Formats
  use it to find action props, so place that schema in a props schema as is, not as a clone.
* Added support for AG-UI shared state. `ChatModel.agentState` holds the state an agent shares,
  such as the to-do list of a LangGraph deep agent, as an observable JSON value for the app to
  render. `STATE_SNAPSHOT` replaces it, `STATE_DELTA` patches it, and each run sends it back.
* Added `ChatModel.setAgentState()`, to change the agent's state while no turn runs, with
  `canSetAgentState` to say when. Added `ChatModelConfig.agentState`, for its first value.
  `clear()` and `loadMessages()` reset the state, and `loadMessages()` takes one in its new `opts`.
* Added `ChatModelConfig.prepareAgentState`, which sets the agent's state before each step, for
  values of the app's own that every run must carry, such as the current selection.
* Added `ChatMessagePage.agentState`, for a `ChatThreadStore` to return the state its backend
  holds for a thread. `ChatThreadsModel` also keeps the state of a closed thread in memory, and
  gives it to the thread's next chat.
* Added `ChatRunRequest.agentState` and `ChatStreamReducer.agentState`, for an app that runs a
  transport without `ChatModel`.
* Added state to generative UI documents. `ChatUiDocument.state` takes a `ChatUiStateSpec`, which
  creates the state of a rendered document and resolves the document for it. The catalog keeps
  the state while the document shows, and renders again when an observable it reads changes.
* Added `ChatUiComponentSpec.stateProps`, for the props that a user changes, and
  `context.setProp()` to write one. The write goes to the document's state where
  `ChatUiElement.bindings` ties the prop to it. Otherwise the catalog keeps the value.
* Added the `state` action, which runs steps on the state of its document and says what they do
  in its `summary`. `chatUiActionSchema()` allows it only where `types` lists `state`. A `state`
  action with a `disabledReason` never runs, and the built-in button shows the reason.
* Added form components to `/desktop/cmp/genui/`: `chatUiFormSpec()`, `chatUiButtonSpec()`, and
  input specs over Hoist's `TextInput`, `TextArea`, `NumberInput`, `Select`, `DateInput`,
  `Checkbox`, `SwitchInput` and `SegmentedControl`. `chatUiInputSpecs()` returns them all. Each
  input validates with Hoist rules, and a button in a form sends the field values with its
  message.
* Added `bindings` and `builtinFunctions` to `openUiLangFormat()` and `openUiLangAdapter()`. With
  `bindings`, a program runs `$variables`, expressions, `@Set` and `@Reset` on lang-core's own
  store and evaluator, and a state prop takes a `$variable` both ways. Both are off by default.
* Added `queryTools` to the same options. A program's `Query()` calls only the chat tools that
  the app lists there, and refuses a tool that needs approval. A program cannot change data: the
  kit runs no `Mutation()`, and the options throw for `mutationTools`.
* Added `maxCalls`, `maxCallsPerMinute` and `onToolCall` to the same options. A program holds at
  most 8 `Query()` statements by default, the programs of a chat start at most 60 calls a minute,
  and `onToolCall` reports each call that runs. Only the first three programs of a reply run
  queries, and a program in an older reply runs them only once the user acts in it.
* Added a gate in front of every evaluation of an OpenUI Lang program, from the parse on. A
  program past a limit on its length, its statements or the values it expands to shows as one
  fallback, in a few milliseconds. The fallback says why, in plain words.
  `/genui/openui/README.md` lists each limit.
* Added `caption` to `ChatUiFallbackSegment`, for a format to say why content cannot show.
* `toOpenUiLibrary()` now throws for a component that nests an action below the top level of a
  prop. Give the action a prop of its own, or a list prop whose items are actions.
* The OpenUI Lang prompt now takes only its grammar from lang-core. The kit writes the sections
  on actions, filters, forms and the data workflow from the catalog, with the catalog's own
  components in their examples. Its default `examples` are now at most two complete programs,
  each in a fence in inline mode, in place of one program per component.
* Added `computed` to the `openui` diagnostics of a document segment: the ids of the elements
  with a prop that the state computes.
* A `Query()` now runs a tool with no `parameters` schema only with no arguments.
* The built-in button now sizes to its label, and a field in a form fills the form's width.
* An OpenUI Lang action now comes only from action syntax, such as `@Set` and `@ToAssistant`.
  An action written as data, or one that the user could not review in full, renders as a
  disabled button that says why. The steps of an `Action([...])` evaluate in order when the
  button renders, so a step sees the values that a `@Set` before it sets.
* `openUiLangFormat()` now renders a statement still being written without the value that a
  chunk cut short, so a valid program shows no fallback as it streams. It reads one action where
  a prop takes a list, and shows an argument written by name as a fallback that names it.
* Added `isOpenUiDocumentSegment()`. The document segment of an OpenUI Lang program carries
  `openui`, with the parser's errors, the undefined names and the unused statements.
* The OpenUI Lang prompt now offers each action prop only the steps that its schema accepts, and
  says what lang-core's text names that the catalog lacks. The kit's rules sit with lang-core's
  own rules.
* The download button of `ChatUiGrid` and the Export button of `ChatUiTableView` now show a spinner
  while an export runs.

### 🐞 Bug Fixes

* Fixed `describeChatUiAction()` and `formatChatUiContext()` to show a character the user could
  not see, such as a zero-width space or a right-to-left override, as its code. The tooltip of a
  `send` action now shows its text and each context value as a JSON string, so text cannot pose
  as the words around it. The url of an `openUrl` action shows in quotes too.
* Fixed `ChatUiChart` and `ChatUiChartView` to escape the text they pass to Highcharts: series,
  slice and category names, axis titles, and the column labels and row text of a chart by
  reference. Highcharts reads such text as markup, so a model or a result could draw a link that
  skipped the chat's link checks, or an inline style that loads a URL.

### ⚙️ Typescript API Adjustments

* `ChatUiActionType` and `ChatUiAction` gained `state`. Add a case for it to a `switch` over
  action types that must cover every type.
* `ChatUiRenderContext` gained `setProp`. Add it to a render context built by hand, as in a spec
  that calls a component's `render` directly.

### ✨ Styles

* Added the `xh-chat-ui-form`, `xh-chat-ui-field` and `xh-chat-ui-button` classes, on the form
  components. They take their look from Hoist's `FormFieldSet`, `FormField` and `Button`.
* `ChatUiRecordCard` shows its subtitle beside the title in the card's header, and its actions in
  a row at the foot of the card. A compact chat gives its table Hoist's compact size.
* Added the `xh-chat-ui-stack--framed` class to a titled stack, which insets its children from
  the border of its frame.

### 📚 Libraries

* @openuidev/lang-core `1.1.0` - added as an optional peer dependency, at that exact
  version. Apps that use `/genui/openui/` install it with `zod`. Other apps never load it.
