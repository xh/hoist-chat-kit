# Hoist Chat Kit v4 Upgrade Notes

> **From:** v3.x → v4.0.0 | **Released:** 2026-12-08 | **Difficulty:** 🟠 MEDIUM

## Overview

Hoist Chat Kit v4 moves the kit to `@xh/hoist` v92, which removes Blueprint, and grows its
generative UI layer with new components over Hoist's own. Every app takes Step 1. The other steps
apply only to apps that use the API they name.

- **Hoist v92 (required)** - upgrade the app to Hoist v92 first - see Prerequisites.
- **The kit version (required)** - see Step 1.
- **Thread list row menu offset (required if the app sets it)** - Hoist's `PopoverProps` take
  `offset` in place of Popper.js `modifiers` - see Step 2.
- **App CSS that overrides the kit (required if it targets `bp6-*` classes or sets
  `--xh-chat-mention-bg`)** - see Step 3.
- **Protocol adapters (required if used)** - `ChatUiAdapter.translate()` takes a context object,
  not the catalog - see Step 4.
- **Catalog exports for a server (required if used)** - regenerate the export - see Step 5.
- **Metrics component (required if used)** - the metrics spec is now the stat card strip spec,
  over Hoist's `StatCardStrip`, and the kit's own `ChatUiMetrics` is gone - see Step 6.
- **Agent state (required if used)** - `AgUiCodecConfig.state` is gone, as the chat now holds the
  agent's state - see Step 7.
- **Record card (required if used)** - the card spec is now the record card spec, with the
  catalog name `recordCard`. Stored replies that show a card or metrics need a migration - see
  Step 8.
- **URL allow list (required if an entry has a path)** - see Step 9.
- **Types built or switched on by hand (required if used)** - see Step 10.
- **Number formats (required if used)** - `format`, `decimals` and `units` give way to Hoist's
  format reference, `FormatRef`, for numbers and dates. Stored replies with the old props show as
  fallbacks - see Step 11.
- **Data by reference (required if used)** - components load their rows with `useChatDataLoad()`,
  the data source takes columns and a sort, and the handle API is gone - see Step 12.

## Prerequisites

Before starting, make sure:

- [ ] The app runs Hoist Chat Kit v3.x.
- [ ] The app runs `@xh/hoist` v92, with the hoist-react v92 upgrade notes complete.

## Upgrade Steps

### 1. Update the Kit

Set `@xh/hoist-chat-kit` to `^4.0.0` in the app's `package.json`, then install.

### 2. Set the Row Menu Offset with Hoist's `PopoverProps`

`ChatThreadListProps.rowMenuProps` passes its `popoverProps` to Hoist's `Popover`. Hoist's
`Popover` takes `offset` in place of Popper.js `modifiers`. Skip this step if the app does not set
`popoverProps` there.

v3's default was `offset: [0, 4]`, and v4's is `{mainAxis: 4}`. If the app set that default,
remove it.

Before:

```typescript
chatThreadList({
    rowMenuProps: {
        popoverProps: {modifiers: {offset: {enabled: true, options: {offset: [0, 4]}}}}
    }
});
```

After:

```typescript
chatThreadList({
    rowMenuProps: {
        popoverProps: {offset: {mainAxis: 4}}
    }
});
```

`ChatThreadListProps.newChatButtonProps`, `rowMenuProps` and `chatClearButton()` now take Hoist's
button props, from `@xh/hoist/cmp/button`, in place of Blueprint's. A Blueprint-only prop, such as
`small`, fails to compile. Map it as the button table in Hoist's v92 notes shows.

### 3. Update App CSS That Overrides the Kit

The kit's styles now target Hoist's `xh-*` classes, such as `xh-button__text` and
`xh-control__indicator`. App CSS that overrides the kit through a `bp6-*` class no longer applies.
Run hoist-react's v92 codemod, `codemod-bp6-classes.mjs`, as its upgrade notes describe. It also
renames the selectors that target the kit's markup. If you ran it for Hoist's notes, it already
covered this.

v4 removes `--xh-chat-mention-bg`. In v3, it fed only `--xh-chat-rated-bg`, the tint of the chosen
feedback thumb and of an active composer pill. Set `--xh-chat-rated-bg` in its place.

`--xh-chat-meta-font-size` and `--xh-chat-code-font-size` no longer follow `--xh-font-size`. They
are whole pixels, as Hoist 92's text sizes are. An app that changes Hoist's text sizes should set
them too.

### 4. Update Protocol Adapters

`ChatUiAdapter.translate(payload, catalog)` is now `translate(payload, {catalog, isPartial})`. The
chat calls it again as a reply streams, with `isPartial` true until the reply ends, so an adapter
can return the document that has arrived so far. Set the document's `isPartial` from it, and the
catalog renders the document as partial, with a placeholder for each element still to come. A
document without `isPartial` renders complete, as in v3. A `translate()` that throws renders a
placeholder while the reply streams, and a fallback once it ends. Apps that register no adapter
need no change.

**Find affected code:**

```bash
grep -rnE "ChatUiAdapter|translate\(" client-app/src/
```

**Before:**

```typescript
const adapter: ChatUiAdapter = {
    dataType: 'myproto',
    translate: (payload, catalog) => toDocument(payload, catalog)
};
```

**After:**

```typescript
const adapter: ChatUiAdapter = {
    dataType: 'myproto',
    translate: (payload, {catalog, isPartial}) => ({
        ...toDocument(payload, catalog, isPartial),
        isPartial
    })
};
```

### 5. Regenerate the Catalog Export

If the app exports its catalog for a server, regenerate the export and deploy it with the
server. Skip this step if the app exports no catalog.

- The tools, schemas and prompt all changed. Most catalogs get a new `version`, as every built-in
  spec's schema changed. A catalog of only the app's own components may keep its version, but
  still needs the new prompt.
- A catalog with the metrics or card spec has a new `version` and new tool names. See Steps 6
  and 8.
- Optionally, switch the export script to `catalog.toExport()`, which returns the version, tools
  and prompt in one call. See
  [Export the catalog for a server](../../genui/README.md#export-the-catalog-for-a-server).

### 6. Move Metrics to the Stat Card Strip Spec

`chatUiMetricsSpec()` is now `chatUiStatCardStripSpec()`, named for the Hoist `StatCardStrip` it
renders, with a `StatCard` per figure. Its catalog name is now `statCardStrip`, its tool
`show_stat_card_strip`, and its `metrics` prop is now `cards`. The kit's own
`ChatUiMetrics` component, its `chatUiMetrics()` factory, the `ChatUiMetricsProps` type, and the
`xh-chat-ui-metrics` class with its `__*` children are gone.

**Find affected code:**

```bash
grep -rnE "chatUiMetrics|ChatUiMetric|xh-chat-ui-metrics|show_metrics|xh-chat-tile" client-app/src/
```

- Rename `chatUiMetricsSpec()` to `chatUiStatCardStripSpec()`. Rename the types `ChatUiMetric`,
  `ChatUiMetricsSpecProps` and `ChatUiMetricsSpecOptions` to `ChatUiStatCard`,
  `ChatUiStatCardStripSpecProps` and `ChatUiStatCardStripSpecOptions`.
- Update prompts, documents and adapters that name the `metrics` component, the `show_metrics`
  tool or the `metrics` prop. Use `statCardStrip`, `show_stat_card_strip` and `cards`.
- Regenerate a catalog export for a server, as the tool name changed - see Step 5.
- Replace a direct `chatUiMetrics()` call with Hoist's `statCardStrip()` and `statCard()`, from
  `@xh/hoist/cmp/statcard`. Format each value with `fmtChatUiValue()` to match the chat.
- Move style overrides of the `xh-chat-ui-metrics__*` classes to Hoist's `--xh-stat-card-*`
  variables, set under `.xh-chat-ui-stat-card-strip`.
- Move an override of `--xh-chat-tile-min-width` or `--xh-chat-tile-value-font-size`, both
  removed, to `--xh-stat-card-min-content-width` or `--xh-stat-card-value-font-size`, set under
  `.xh-chat-ui-stat-card-strip`.
- Add a migration for stored replies that name `metrics`, or they show as a fallback - see
  [Render stored v3 replies](#render-stored-v3-replies).

**Before:**

```typescript
chatUiMetrics({metrics: [{label: 'Revenue', value: 1250000, format: 'currency'}]});
```

**After:**

```typescript
statCardStrip(
    statCard({
        title: 'Revenue',
        value: fmtChatUiValue(1250000, {name: 'number', prefix: '$'}, {compact: true})
    })
);
```

### 7. Move the Agent State to the Chat

The chat now holds the state that an AG-UI agent shares, as `ChatModel.agentState`. The agent
patches that state as it runs, and `AgUiCodec` sends it back with each run. The codec's own
`state` option sent a state that the chat could not see, so v4 removes it, with the codec's
`state` property. Passing it fails to compile. From untyped config, the codec ignores it and logs
a warning.

Apps that never set `state` send the same `{}` as before, with one exception. If the backend
already emits `STATE_SNAPSHOT` or `STATE_DELTA`, the chat now holds that state. It sends the
whole of it back with every run, and with every step of a tool loop. Check that the backend
accepts its own state as the `state` of a request.

**Find affected code:**

```bash
grep -rnE "AgUiCodec\(" client-app/src/
```

- Move a `state` that the agent reads to the chat's config, as `prepareAgentState`. It runs
  before each step, as the codec's function did. It gets the state the chat holds, so spread
  that state to keep what the agent wrote.
- Move a fixed `state` the same way. `ChatModelConfig.agentState` sets only the first state of
  the chat's first thread, so it is not a replacement.
- If the value only informs the agent, send it as `context`. If only the server reads it, send
  it as `forwardedProps`. The codec still builds both for each step.

**Before:**

```typescript
new ChatModel({
    transport: new SseChatTransport({
        url,
        codec: new AgUiCodec({state: () => ({selectedSector: this.selectedSector})})
    })
});
```

**After:**

```typescript
new ChatModel({
    transport: new SseChatTransport({url}),
    prepareAgentState: state => ({...state, selectedSector: this.selectedSector})
});
```

See [Share state with an agent](../../core/README.md#share-state-with-an-agent).

### 8. Rename the Card Spec

`chatUiCardSpec()` is now `chatUiRecordCardSpec()`, and `ChatUiCard` is now `ChatUiRecordCard`.
Its catalog name is now `recordCard`, its tool `show_record_card`, and its class
`xh-chat-ui-record-card`. Its props are the same, except as Step 11 describes: a field's `format`
takes a Hoist `FormatRef`, and `decimals` is gone. It now renders a Hoist `Card` that holds a
`PropertyTable`, so the kit's own field markup is gone.

`chatUiCardSpec()`, `ChatUiCardSpecProps`, the catalog name `card` and the class
`xh-chat-ui-card` still exist, with a new meaning. They are a container over Hoist's `Card`, which
groups other components under a title. A call with record card options, such as `maxFields`,
fails to compile. But a bare `chatUiCardSpec()`, or one with only `name` or `description`,
compiles and builds that container. The catalog then loses its `show_card` tool with no error, so
find each use with the search below.

**Find affected code:**

```bash
grep -rnE "chatUiCard|ChatUiCard|xh-chat-ui-card|show_card|xh-chat-card-section-pad" client-app/src/
```

- Rename `chatUiCardSpec()` to `chatUiRecordCardSpec()`, and `chatUiCard()` to
  `chatUiRecordCard()`. Rename the types `ChatUiCardField`, `ChatUiCardSpecProps`,
  `ChatUiCardSpecOptions` and `ChatUiCardProps` to `ChatUiRecordCardField`,
  `ChatUiRecordCardSpecProps`, `ChatUiRecordCardSpecOptions` and `ChatUiRecordCardProps`.
- Update prompts, documents and adapters that name the `card` component or the `show_card` tool.
  Use `recordCard` and `show_record_card`. The new `card` refuses the props of a record.
- Regenerate a catalog export for a server, as the tool name changed - see Step 5.
- Move style overrides of `.xh-chat-ui-card` and its `xh-chat-ui-card__*` classes to
  `.xh-chat-ui-record-card` and `xh-chat-ui-record-card__*`.
- Move an override of `--xh-chat-card-section-pad` or of the `xh-chat-ui-card__fields`, `__field`,
  `__label` and `__value` classes, all removed, to Hoist's `--xh-card-*` and
  `--xh-property-table-*` variables, set under `.xh-chat-ui-record-card`.

**Before:**

```typescript
new ChatUiCatalog({components: [chatUiCardSpec({maxFields: 8})]});
```

**After:**

```typescript
new ChatUiCatalog({components: [chatUiRecordCardSpec({maxFields: 8})]});
```

#### Render stored v3 replies

A reply stored under v3 still names `card` or `metrics`, and may use the v3 formats `currency` and
`none`, `decimals` and `units` - see Step 11. Each fails validation and shows as a fallback. The
catalog's `migrations` option upgrades a stored document from the `catalogVersion` its reply
records in `metadata.catalogVersion`. Add an entry keyed by the `catalog.version` of the app's v3
catalog. If that catalog changed while on v3, add an entry for each version.

```typescript
import type {PlainObject} from '@xh/hoist/core';
import type {FormatRef} from '@xh/hoist/format';
import {isPlainObject, mapValues} from 'lodash';
import {ChatUiCatalog, type ChatUiElement} from '@xh/hoist-chat-kit/genui';

// The `catalog.version` of the app's v3 catalog, as its stored replies record it.
const V3_VERSION = 'd41c7e2a';

// A v3 `format` and `decimals` pair as one Hoist format reference, with v3's default decimals.
function toFormatRef(format: string, decimals: number): FormatRef {
    const ref: PlainObject =
        format === 'currency'
            ? {name: 'number', prefix: '$', precision: 2}
            : format === 'none'
              ? {name: 'number', withCommas: false}
              : format === 'percent'
                ? {name: 'percent', precision: 1}
                : {name: 'number'};
    return (decimals == null ? ref : {...ref, precision: decimals}) as FormatRef;
}

// Move the `format` and `decimals` of a field, metric, column or axis into one reference.
function migrateFormat(it: unknown): unknown {
    if (!isPlainObject(it)) return it;
    const {format, decimals, deltaFormat, ...rest} = it as PlainObject;
    return {
        ...rest,
        ...(format != null || decimals != null ? {format: toFormatRef(format, decimals)} : {}),
        ...(deltaFormat != null ? {deltaFormat: toFormatRef(deltaFormat, null)} : {})
    };
}

function mapItems(props: PlainObject, key: string, fn: (it: unknown) => unknown): PlainObject {
    return Array.isArray(props[key]) ? {...props, [key]: props[key].map(fn)} : props;
}

// The kit's default component names. Use the app's own if it set `name` on a spec.
function migrateElement(el: ChatUiElement): ChatUiElement {
    const props = el.props ?? {};
    switch (el.component) {
        case 'card':
            return {...el, component: 'recordCard', props: mapItems(props, 'fields', migrateFormat)};
        case 'metrics': {
            const {metrics, ...rest} = props;
            return {
                ...el,
                component: 'statCardStrip',
                props: mapItems({...rest, cards: metrics}, 'cards', migrateFormat)
            };
        }
        case 'grid': {
            // A view no longer scales values, so `units` goes and values show unscaled.
            const {units, ...rest} = props;
            return {...el, props: mapItems(rest, 'columns', migrateFormat)};
        }
        case 'chart': {
            const {units, ...rest} = props;
            return {...el, props: rest.yAxis ? {...rest, yAxis: migrateFormat(rest.yAxis)} : rest};
        }
        default:
            return el;
    }
}

new ChatUiCatalog({
    components,
    migrations: {
        [V3_VERSION]: doc => ({
            ...doc,
            catalogVersion: null,
            elements: mapValues(doc.elements, migrateElement)
        })
    }
});
```

A `null` version ends the chain of migrations. The entry upgrades `card`, `metrics`, `grid` and
`chart` elements in a `show_ui` document or an `xh.chat.ui` data part, and `<ui-card/>` and
`<ui-metrics/>` tags in the text of a reply. It does not reach a stored call to the `show_card` or
`show_metrics` tool. The v4 catalog has no such tool. The chat shows that call as it shows any tool
with no spec: a quiet row that opens to its input and output.

### 9. Check URL Allow List Entries with a Path

`ChatUiCatalogConfig.urlAllowList` now matches each entry by its origin and path prefix. In v3, an
entry with a path, such as `https://example.com/reports`, allowed its whole origin. In v4, it
allows only URLs under `/reports`. Skip this step if every entry is a bare origin.

- Find each entry with a path.
- If `openUrl` actions or links open other paths on that origin, widen the entry to its origin,
  or add an entry for each path.

### 10. Update Types Built or Switched On by Hand

Some kit types gained members. Code that builds one by hand, or that covers every case in a
`switch`, fails to compile until it adds them. `tsc` reports each one.

- `ChatUiRenderContext` gained `isLoading` and `setProp`. Add both to a render context built by
  hand, as in a spec that calls a component's `render` directly.
- `ChatUiActionType` and `ChatUiAction` gained `state`. Add a case for it to an exhaustive `switch`
  over action types.
- `ChatUiTextSegment` gained `ChatUiDocumentSegment`, of type `document`. Add a case for it to an
  exhaustive `switch` over segment types.
- `ChatSidePanelRequest` gained `timeSeriesChart`, `categoryChart` and `xyChart` requests, which
  those charts open when the user expands a card. An app that shows the kit's `ChatSidePanel`
  needs no change. An app with its own `ChatSidePanelHost` view must draw each new type with
  `chatUiTimeSeriesChartView({request})`, `chatUiCategoryChartView({request})` or
  `chatUiXYChartView({request})`, from `@xh/hoist-chat-kit/desktop/cmp/genui`. Or make
  `canRender()` return false for a type it does not draw, so the chart expands in a dialog. A host
  whose `canRender()` accepts any request with a `registry`, as `ChatSidePanelModel` does, shows
  an empty panel for a type its view does not draw. `tsc` flags only an exhaustive `switch`.

### 11. Move Formats to Hoist's `FormatRef`

Every component now takes Hoist's format reference, `FormatRef`, as its `format`, for numbers and
dates alike. It is the same format that Hoist grid columns and chart axes take: a name, or an
object with a `name` and options. See Named Formats in Hoist's `format/README.md`. The kit's own
format concepts are gone:

- The kit's `format` names `currency` and `none` are gone. `number` and `percent` stay, and Hoist's
  `thousands`, `millions`, `billions`, `quantity` and `price` join them. `percent` still takes a
  fraction, and now shows two decimals by default.
- `decimals` is gone. Set `precision` in the reference.
- `units` is gone from `ChatDataView` and `ChatChartView`, the views of a table or chart by
  reference. A scaled format takes its place, such as `millions`. A view no longer changes a value,
  and `ChatDataColumn` no longer has `units`.
- `ChatDataColumn.format` takes a reference, and its `decimals` is gone. A column format that is
  not valid for the column's type shows in the default format of the type.
- A grid date column takes a date format, default `date`, and a `datetime` column defaults to
  `dateTime` as `YYYY-MM-DD HH:mm`, as before. A grid shows negatives with a minus sign unless the
  format sets `ledger: true`.
- A chart by reference takes a number `format` for its values.
- `ChatUiNumberFormat`, `ChatUiNumberFormatOptions`, `CHAT_UI_NUMBER_FORMAT_SCHEMA`,
  `CHAT_UI_DECIMALS_SCHEMA`, `fmtChatUiNumber()`, `getNumberFormatOptions()` and `ChatDataUnits` are
  gone, with no aliases. Use `chatUiFormatSchema()` and `fmtChatUiValue()`, now in
  `@xh/hoist-chat-kit/genui`. The old ones were in `@xh/hoist-chat-kit/desktop/cmp/genui`. For
  example, `fmtChatUiNumber(v, 'currency', 0, {compact: true})` becomes `fmtChatUiValue(v, {name:
  'number', prefix: '$', precision: 0}, {compact: true})`. For an app grid column built with
  `getNumberFormatOptions()`, set the Hoist column's `format` to the same reference.
- `CHAT_DATA_VIEW_PROPERTIES` and `CHAT_CHART_VIEW_PROPERTIES` are now the functions
  `chatDataViewProperties()` and `chatChartViewProperties()`. Call them after
  `Formats.register()`, as a column format takes the names registered then. Spread the result into
  `properties` as is. The catalog reads a view prop only from the object these return, so a copied
  or rebuilt `top` or `columns` is not part of the view. Pass `maxTop` with the component's row
  limit. Default 10,000, as in v3.

**Find affected code:**

```bash
grep -rnE "ChatUiNumberFormat|CHAT_UI_(NUMBER_FORMAT|DECIMALS)_SCHEMA|fmtChatUiNumber|getNumberFormatOptions|ChatDataUnits|CHAT_(DATA|CHART)_VIEW_PROPERTIES|decimals|units|'currency'" client-app/src/
```

- Replace each `format` and `decimals` pair with one reference. `currency` becomes
  `{name: 'number', prefix: '$', precision: 2}`, and `none` becomes
  `{name: 'number', withCommas: false}`.
- Replace `units: 'millions'` with a `millions` format on each column, axis or chart view that
  showed scaled values. Add `label: true` for the unit label, or put the unit in the header.
- Give each schema of your own components `chatUiFormatSchema({type: 'number'})` in place of the
  old schema constants. Place the returned object as is.
- Register any format presets, with `Formats.register()`, before you build the catalog.
- Update prompts, examples and stored programs that write the old props.
- Regenerate a catalog export for a server, as every format schema changed - see Step 5.

**Before:**

```typescript
chatUiGrid({
    columns: [
        {field: 'pnl', type: 'number', format: 'currency', decimals: 0},
        {field: 'weight', type: 'number', format: 'percent'}
    ],
    rows
});
// Props of a table by reference, scaled to millions.
const tableProps = {data: 'positions-1', columns: ['symbol', 'gross'], units: 'millions'};
```

**After:**

```typescript
chatUiGrid({
    columns: [
        {field: 'pnl', type: 'number', format: {name: 'number', prefix: '$', precision: 0}},
        {field: 'weight', type: 'number', format: {name: 'percent', precision: 1}}
    ],
    rows
});
// Props of a table by reference, with the column in millions.
const tableProps = {data: 'positions-1', columns: ['symbol', {name: 'gross', format: 'millions'}]};
```

Stored v1 to v3 replies that use `currency`, `none`, `decimals` or `units` fail validation, and
show as fallbacks. To show them, add a migration that rewrites the old props into references, as
in [Render stored v3 replies](#render-stored-v3-replies).

### 12. Load Data by Reference with `useChatDataLoad()`

Components that show an artifact now load only the rows they show, and show an exact result or
say why they cannot. One rule, `planLoad()`, decides every load. See
[Show data by reference](../../genui/README.md#show-data-by-reference) and
[Load the rows of a reference prop](../../genui/README.md#load-the-rows-of-a-reference-prop).

- `ChatDataHandle`, `ChatDataHandleState`, `ChatDataHandleOptions`, `registry.getHandle()`,
  `registry.loadRangeAsync()` and `ChatUiRenderContext.data` are gone. A component calls
  `useChatDataLoad(context, prop, opts)` in `render`. Lower-level code takes rows with
  `registry.lease(request)`.
- A `dataProps` entry takes a `consumer` (`previewGrid`, `fullGrid` or `chart`) and a `maxRows`,
  which `useChatDataLoad()` requires. `pageSize` is gone. A bare name, such as `'data'`, still
  compiles, but `useChatDataLoad()` throws at render.
- A host with no render context, such as a side panel view, creates a `ChatDataLoadModel`, calls
  `configure()`, then calls `noteMounted()` in `afterLinked()`.
- The catalog no longer loads a reference itself.
- `ChatDataLoadSpec` adds `columns`, `sortBy` and `artifact`, the artifact with its `metadata`. A
  source must return every requested column, in a frame that lists its columns. A missing column
  fails the load, and the registry drops any other. A source must return exactly the rows requested.
  A different count fails the load.
- A source that applies `sortBy` sets `sorts: true`. A source that ignores both new fields still
  loads, but a result over the limit then takes no sort, and the full grid never pages it.
- A view that its plan refuses now fails with the reason, where it used to run over the rows
  loaded so far. Over the limit, a view takes a sort from a source that sorts, a top within the
  limit, or both, and never a filter.
- The full grid loads a result within `ChatUiGrid.defaults.maxRows`, default 50,000, whole. Load
  Next shows only when it pages a larger result. `ChatUiGrid.defaults.exportConfirmAbove` is gone,
  as a whole grid is capped at `maxRows` and a paged grid does not export.
- `chatUiGrid()` and the chart cards take `load`, a `ChatDataLoadModel`, in place of `dataHandle`.
- Charts by reference load up to one app-wide limit, `ChatUiChart.defaults.maxRows`, default
  5,000, in the card and expanded.
  The expanded chart's silent cap of 10,000 rows is gone. A chart request with no `maxRows` takes
  the default.
- `chatUiChartSpec()` no longer takes `maxRows`. Set `ChatUiChart.defaults.maxRows` at startup,
  before you build the catalog.
- A table or chart by reference with no data behind it says "The data for this table is not
  available", not "no longer available". Update any test that asserts the old text.
- Give each version of a result its own id. A changed artifact added under the same id drops the
  rows loaded for it, and changes what every earlier reply that names it shows.

**Find affected code:**

```bash
grep -rnE "ChatDataHandle|getHandle|loadRangeAsync|dataHandle|context\.data|exportConfirmAbove|ChatDataSource|dataSource:" client-app/src/
```

- Replace each read of `context.data` with `useChatDataLoad()`, and render by `load.state`.
- Give each `dataProps` entry a `consumer` and a `maxRows`, and drop its `pageSize`. Turn a bare
  name, such as `'data'`, into an object.
- Have the data source read `columns` and `sortBy`, return the requested columns, and set
  `sorts: true` if it sorts. A source that holds results in column form can return them through
  `fromColumnar()`.
- Remove any setting of `ChatUiGrid.defaults.exportConfirmAbove`.
- When the source sorts, set `ChatKit.defaults.sourceSorts = true` at startup, before you build
  the catalog. The table and chart specs by reference then tell the model that a large result
  can take a sort. A spec's own `sourceSorts` option overrides it.
- Regenerate a catalog export for a server. The table and chart specs by reference now add the
  view rule to their description, even to one the app gives, so the catalog version changes -
  see Step 5.
- In client mode, a component or document call whose view of an artifact cannot show now fails
  back to the model at `execute`, with the reason, where it used to render. The model then
  corrects the view. This covers unknown columns and views the result is too large for.
- A client tool that returns an artifact can tell the model what views it allows with
  `describeArtifact()`.

**Before:**

```typescript
const resultsSpec: ChatUiComponentSpec<{data: string} & ChatDataView> = {
    // ...
    dataProps: [{name: 'data', pageSize: 200, maxRows: 100_000}],
    render: ({data, ...view}, {data: handles}) => resultTable({handle: handles.data, view})
};

const dataSource: ChatDataSource = {
    loadAsync: ({artifactId, offset, limit, signal}) => loadRowsAsync({artifactId, offset, limit, signal})
};
```

**After:**

```typescript
const resultsSpec: ChatUiComponentSpec<{data: string} & ChatDataView> = {
    // ...
    dataProps: [{name: 'data', consumer: 'fullGrid', maxRows: 5_000}],
    render: ({data, ...view}, context) => {
        const load = useChatDataLoad(context, 'data', {view});
        return box({
            ref: load.ref,
            // dataNote() is the app's own component for the other states.
            item: load.state === 'ready' ? resultTable({frame: load.frame}) : dataNote({load})
        });
    }
};

const dataSource: ChatDataSource = {
    sorts: true,
    loadAsync: async ({artifactId, columns, offset, limit, sortBy, signal}) =>
        fromColumnar(await loadColumnsAsync({artifactId, columns, offset, limit, sortBy, signal}))
};
```

## Verification Checklist

- [ ] The chat shows its usual spacing, frames and colors in light and dark themes.
- [ ] Composer pills, the scope chip and the thread list row menu open their popovers in place.
- [ ] Tooltips show on hover and on keyboard focus.
- [ ] The expanded table and chart dialog opens and closes.
- [ ] `tsc` passes, and each `ChatUiAdapter` takes the context object.
- [ ] A search finds no `chatUiCardSpec`, `ChatUiCardSpecProps`, `card` component or
      `xh-chat-ui-card` class left from v3. `tsc` reports only some of them.
- [ ] A reply that shows a stat card strip draws a row of Hoist `StatCard`s, with deltas in color.
- [ ] A reply that shows a record card draws a Hoist `Card` with its fields in a `PropertyTable`.
- [ ] A server that loads the catalog export reports no version drift for the current client.
- [ ] If the app set `state` on an `AgUiCodec`, the agent still receives it, as the `state` of
      each run.
- [ ] If `urlAllowList` has an entry with a path, each `openUrl` action and link the app relies
      on still opens.
- [ ] A search finds no `decimals`, `units`, `currency` or `none` format left in the app's
      components, prompts or examples.
- [ ] Grids, stat cards and charts show numbers and dates in the formats the model chose.
- [ ] A search finds no `ChatDataHandle`, `getHandle`, `loadRangeAsync`, `dataHandle` or
      `context.data` left in the app.
- [ ] A table by reference over a large result previews in the model's sort. From a source that
      sorts, its full grid pages through the result, and a header sort loads again from row 1.
- [ ] A chart by reference over a result larger than its `maxRows` says why it cannot chart it.
- [ ] In client mode, a call that names an unknown column of an artifact fails back to the model
      with the reason, and the model's next call renders.
