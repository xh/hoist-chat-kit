# Generative UI

> **Experimental.** Generative UI is the newest layer of the kit, and the first app integrations
> have not yet exercised it. Its APIs can change in a minor release while they settle. The rest
> of the kit does not depend on it.

| Section | Description |
|---------|-------------|
| [Overview](#overview) | What the catalog does, and the key features |
| [Architecture](#architecture) | The catalog, the document model, the delivery modes and text formats, and the cost of a render |
| [Configuration Pattern](#configuration-pattern) | Creating a catalog and wiring it to a `ChatModel` |
| [Common Usage Patterns](#common-usage-patterns) | Components, partial props, state props, nested answers, tags, text formats, OpenUI Lang, data by reference, views, number and date formats, actions, export, adapters, documents with state |
| [Properties/API Reference](#propertiesapi-reference) | Catalog config and methods, component spec, render context, document, state, text formats and segments, adapters, limits, and the schema subset |
| [Extension Points](#extension-points) | Your own components, text formats, fallbacks, action handlers and adapters |
| [Common Pitfalls](#common-pitfalls) | Mistakes that compile but misbehave |
| [Related Packages](#related-packages) | The built-in components, the core models, and the chat components |

## Overview

The `/genui/` package lets a model show real Hoist components inline in its reply, such as a
grid of positions or a chart of a time series. The app decides which components exist
and what props they take. The model picks a component and writes its props. The kit checks the
props, renders the component, and streams it in as the model writes.

Import from `@xh/hoist-chat-kit/genui`. The package is platform-neutral. The built-in desktop
components live in [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md).

Key features:

- **A catalog the app controls** - `ChatUiCatalog` holds the components the model may show. The
  model can name only a catalog component and pass only props that pass validation. Nothing it
  writes runs as code.
- **One document model** - every answer is a `ChatUiDocument`, a flat map of elements keyed by
  id. A tool call is a one-element document, and a nested answer is a tree of ids.
- **Several delivery modes** - component tools, display tools for a server-run loop, UI in the
  answer text, and a `show_ui` tool that takes a whole document.
- **Text formats** - a `ChatUiTextFormat` reads UI from the answer text as it streams. The tag
  format, `<ui-grid .../>` in markdown, is the default. The kit also ships a format for OpenUI
  Lang, and an app can add its own.
- **Streaming** - a component renders while the model writes its props. A document renders what
  has arrived, with a placeholder for the rest.
- **Errors the model can fix** - invalid props fail the call with a list of problems, each with
  the path of the prop at fault. The model corrects the props and calls again.
- **Data by reference** - the model names a result set that a tool produced, and never writes
  its rows. Each component loads only the rows it shows, through the app's `ChatDataSource`, and
  shows an exact result or says why it cannot.
- **Typed actions** - buttons run checked actions, such as sending a message or opening an
  allowed URL, never code.
- **State** - a component can hold a value that the user changes, such as the text of an input.
  A format or an adapter can give a document state, and bind props to it, so that the document
  renders again as the user works.
- **A server export** - the catalog exports its tool schemas, its prompt and a version hash, so
  a server agent can register it.
- **Fallbacks** - an element that fails its checks, or throws, renders as a caption with a "View
  input" disclosure. The rest of the answer still renders.
- **Protocol adapters** - a `ChatUiAdapter` translates the UI payload of a protocol, such as
  OpenUI or A2UI, into a document. The protocol's UI then draws with Hoist components, and
  renders as it streams.
- **Answer renderers** - a `ChatUiAnswerRenderer` lays out each document its own way, and
  supplies the document tool.

## Architecture

```
ChatUiCatalog
├── components: ChatUiComponentSpec[]   # What the model may show
├── tools: ChatToolSpec[]               # One inline client tool per component
├── documentTool: ChatToolSpec          # The show_ui tool, for nested documents
├── displayTools: ChatToolSpec[]        # Display-only specs, for a server-run loop
├── textFormats: ChatUiTextFormat[]     # Grammars for UI in the answer text
├── answers: ChatUiAnswerRenderer       # Another renderer for documents, or null
├── instructions: string                # System prompt text for the tools mode
├── version: string                     # Content hash, to detect drift
└── Methods:
    ├── validate()                      # Check props against a spec
    ├── validateDocument()              # Check a document's structure and elements
    ├── repairDocument()                # Make lossless fixes to a document
    ├── renderDocument()                # Render a document, with placeholders and fallbacks
    ├── parseText()                     # Split text into markdown and UI, with the text formats
    ├── parseTags()                     # Split text with the tag format alone
    ├── renderSegment()                 # Render a UI segment of parsed text
    ├── documentsOf()                   # List the documents in a reply
    ├── toCopyText()                    # Words for parsed text, to copy or read aloud
    ├── runActionAsync()                # Check and run a typed action
    ├── isUrlAllowed()                  # Check a URL against urlAllowList
    ├── toToolSchemas()                 # Export the tools as JSON
    ├── toPrompt()                      # Export the prompt, per delivery mode
    ├── toExport()                      # Export the tools, prompt, version and formats
    └── createDataRenderers()           # Data renderers for documents and adapters
```

A `ChatUiComponentSpec` declares one component. It has a `name`, a `description` for the
model, and a JSON Schema for its `props`. It can add a `validate` function, for checks the
schema cannot express, an `example`, and a `result` that tells the model what it showed. A
container lists its `slots`, and a component that shows an artifact lists its `dataProps`. Its
`render` function returns the component.

### The document model

```json
{
    "root": "summary",
    "elements": {
        "summary": {"component": "stack", "props": {}, "children": ["kpis", "trend"]},
        "kpis": {"component": "kpis", "props": {"data": "q3_totals"}},
        "trend": {"component": "trendChart", "props": {"data": "q3_sales", "x": "day", "y": ["revenue"]}}
    }
}
```

`stack` here is the built-in container from `chatUiStackSpec()`. `kpis` and `trendChart` are app
components that take data by reference. Elements refer to their children by id, so a document
can stream in any order. Each element has a `component`, its `props`, and the ids of its
`children` or of the elements in each named slot. An element has at most one parent.

A document sets `isPartial: true` while its sender still adds to it. A format or an adapter that
streams sets it. Unset, the document is complete. Inside a partial document, an element can set
`isPartial: false` to say it is complete. It then renders, and passes its full checks, before
the rest of the document arrives. A text format that knows when each element completes sets it.
In a complete document, every element runs the full checks, whatever its own `isPartial` says.

An element sets `isLoading: true` while the data its props read is still loading, so that they
hold placeholders. The OpenUI Lang format sets it for an element that reads a `Query()` with no
result yet. The component gets it as `context.isLoading`, and can show that its data is loading
rather than an empty result. Only code that runs queries sets it. The catalog drops it from a
document that the model writes, through the document tool or an `xh.chat.ui` data part, so that
no card waits for rows that never come. A text format or an adapter of your own that parses a
document the model writes must drop it too.

A document can have `state`: values that the user changes, with props that follow them. A format
or an adapter for a protocol with a data model sets it, in code. The catalog then renders what the
state resolves to, and renders again when the state changes. See
[Give a document state](#give-a-document-state).

`renderDocument()` takes each document through the same steps:

1. `migrateDocument()` upgrades a document from an older `catalogVersion`.
2. `repairDocument()` makes lossless fixes, such as dropping unknown keys.
3. The structure check refuses a document with a cycle, an element under two parents, or too many
   elements or levels. Such a document renders as one fallback.
4. Each element renders inside its own error boundary. An element that has not arrived renders as
   a placeholder while the document streams. An element with an unknown component or invalid
   props renders as a fallback, and logs a warning once.

### Delivery modes

| Mode | Wire | Who answers | Use |
|------|------|-------------|-----|
| Component tools | `show_<name>` tool calls | The browser, whose `execute` checks the props | A client-run loop |
| Display tools | The same tools, registered by the server | The server, with an acknowledgment | A server-run loop. The kit renders from the call's input |
| A text format | UI in the answer text, such as `<ui-grid data="sales" title="Q3"/>` for the tag format | No one, as the text is the answer | A server agent whose answer is markdown. Cheapest in tokens |
| UI document | The `show_ui` tool, or an `xh.chat.ui` data part | Either | Nested answers, and the target of protocol adapters |

Per-component tools are more reliable than one tool that takes a union of every component. The
model sees one small schema per tool, and the provider can enforce it. Use `show_ui` only for
answers that nest.

A text format is a grammar for UI in the answer text. The catalog's `textFormats` default to the
tag format, `chatUiTagFormat()`, named `tags`. `parseText()` runs each format over the text as it
streams, and splits it into markdown and UI segments. A format returns a `component` segment for
one component, or a `document` segment for a nested answer. The catalog's `modes` take the name
of a format, as `tags`, to explain its grammar to the model. See
[Add a text format](#add-a-text-format).

An `xh.chat.ui` data part renders as partial only while its reply streams and its document sets
`isPartial: true`. A server that sends a complete document mid-reply sees it render complete at
once. A reply that ends with the document still partial renders it complete.

A component with `standalone: false` shows only inside a nested answer: a document, or the
program of a text format. The catalog gives it no tool and no tag of its own, but the document
tool and the `document` prompt section keep it. The built-in stack, markdown, tab container, card,
badge, separator, property table and progress bar components are not standalone.

### How a call becomes a component

1. The catalog turns each spec into a `ChatToolSpec`. The tool's `parameters` is the props
   schema, so the model gets an exact schema per component. Its `display` is `inline`.
2. The model calls the tool, `show_grid` for example, and streams the props as the tool input.
3. While the input streams, the tool's renderer checks the partial props with the checks that
   streaming props could still pass. If they could still become valid, it renders them as a
   one-element document, with `isPartial: true`.
4. Once the input is complete, the chat runs the tool. Its `execute` checks the props in full,
   then the spec's `validate`. Valid props return the spec's `result` to the model, or by
   default "Rendered grid for the user.". Invalid props throw an error that lists each problem.
5. The renderer draws the complete props with `isPartial: false`. Invalid props render nothing.

### Inline display

A tool with `display: 'inline'` shows its rendered output as part of the reply, with no card around
it. The output is the progress, so the quiet status line under it is mostly empty. It shows
"Rendering…" while the input streams, and a note while the call waits for approval or after it fails
or is denied. A failed call shows a short message for the user, such as "Could not show the chart.".
The error text, which is written for the model, shows behind the "View input" toggle, with the
input. The toggle appears when the user hovers over or focuses the component. A denied call renders
no component, nor does a call that waits for approval, unless its tool sets `preview: true`.

### Each render is a model call

A catalog tool is a client tool, so a step that shows a component ends at the call. The chat
then sends the result back to the model in a new step, for the model to go on writing. Each
component a reply shows costs:

- **Latency** - one more model call before the reply goes on.
- **A step** - one of the chat's `maxSteps`, which defaults to 10.
- **Tokens** - the props stay in the history. Every later step resends them, up to the limits
  of the schema - for example 100 rows of a grid.

Keep row and point limits as low as the use allows, and raise `maxSteps` for a chat that shows
several components per reply. Prompt caching in `AnthropicCodec` reads the resent history from
the cache, which cuts the cost of the tokens but not of the call. Tags and data by reference
avoid most of this cost: a tag costs no call, and a reference costs a few tokens.

### Safety model

- The model can show only components the app put in the catalog, with props that pass the
  schema and `validate`. A prop the schema does not declare fails with `additionalProperties:
  false`.
- Nothing the model writes runs as code or loads as HTML. Tag attributes are read by the
  browser's XML parser from an escaped copy, never by a regular expression over the raw markup.
- A view over data uses a closed set of filter operators. The kit never evaluates an expression
  the model wrote.
- Caps bound each answer: elements per document, levels of nesting, and items per inline array
  prop. Schema limits, such as `maxItems` and `maxLength`, bound each prop.
- Each action is checked before it runs. `openUrl` opens only `http` and `https` URLs that
  `urlAllowList` allows, and no URL by default. An action with `confirm` asks the user first.
- For data the model should not see, a component takes a reference in its props and loads the
  data itself.
- A `send` action shows exactly what it sends. The built-in record card shows each action in
  its tooltip, and a sent message as the user's own, capped at 200 characters. Structured
  context is a flat object of at most 8 short values, such as record ids. It goes on the message's
  `metadata.context`, never inside its text, and shows under the sent message and in the tooltip.
- `describeChatUiAction()` writes the tooltip. It shows the text of a `send`, each context value
  and the url of an `openUrl` as a JSON string, in quotes. A character the user could not see, such as a zero-width
  space or a right-to-left override, shows as its code. So text cannot hide, or pose as the words
  around it.
- A `state` action says what it does in its `summary`, which a button shows before the click.
  The state of the document holds the steps, so a model cannot write them. A document read from
  JSON has no state, and refuses the action.
- A `state` action with a `disabledReason` never runs. A format writes one for an action that
  it read and had to refuse, so that a button can say why in place of doing something else.
- State and bindings hold functions, so only code sets them. The catalog drops both from a
  document read from JSON.
- Tag names, action names and data types are looked up as own properties only, so a name such as
  `constructor` is unknown, never a member that every object inherits.
- Tags in fenced and inline code stay text. Tags in an indented code block render, so tell the
  model to fence code.

## Configuration Pattern

Create the catalog once, for example on the model that owns the chat. Pass it to the `ChatModel`
as `catalog`, and pass its `instructions` to the model with the system prompt:

```typescript
import {ChatModel} from '@xh/hoist-chat-kit/core';
import {chatUiChartSpec, chatUiGridSpec} from '@xh/hoist-chat-kit/desktop/cmp/genui';
import {ChatArtifactRegistry, ChatUiCatalog} from '@xh/hoist-chat-kit/genui';
import {AnthropicCodec, HoistChatTransport} from '@xh/hoist-chat-kit/transport';
import {HoistModel, managed} from '@xh/hoist/core';

export class AnalystModel extends HoistModel {
    readonly catalog = new ChatUiCatalog({
        components: [chatUiGridSpec({maxRows: 50}), chatUiChartSpec(), positionCardSpec],
        instructions: 'Use a grid for positions and trades, and a chart for performance.',
        urlAllowList: ['https://research.example.com']
    });

    @managed readonly chatModel = new ChatModel({
        transport: new HoistChatTransport({
            url: 'llm/stream',
            codec: new AnthropicCodec({
                system: `${APP_PROMPT}\n\n${this.catalog.instructions}`,
                cacheControl: true
            })
        }),
        tools: appTools,
        catalog: this.catalog,
        dataSource: resultSetSource,
        // Each component a reply shows takes a step.
        maxSteps: 16
    });
}
```

The chat adds the catalog's tools to its own, by its history mode:

| History mode | Tools the chat adds |
|--------------|---------------------|
| `client` | The component tools for the `tools` mode, and `show_ui` for the `document` mode. The browser runs them. |
| `server` | The `displayTools`. The server registers the tools and answers their calls. The chat renders each call, and never sends these tools to the model. |

A catalog tool must not share its name with an app tool. The `ChatModel` constructor throws if
one does. A catalog tool that the app also lists in `tools` is added once.

The catalog's `modes` set how the model delivers UI. They select the tools the chat sends, and
the default modes of `instructions`, `toPrompt()` and `toToolSchemas()`:

```typescript
const catalog = new ChatUiCatalog({
    components,
    modes: ['tools', 'tags', 'document']
});
// in the system prompt, with the modes above
catalog.toPrompt({rules: ['Show at most three components.']})
```

The chat also does the rest of the wiring:

- Each chat manages its own artifact registry, `chatModel.artifacts`, which the catalog reads by
  default. Give the chat a `dataSource` for rows not yet in the browser.
- The desktop message view renders UI in the text of a reply through the catalog's text formats,
  and data parts of type `xh.chat.ui` as documents. A data part renders as partial while its
  reply streams.
- Copy and the announcement of a finished reply read the UI in its text as words, from
  `toCopyText()`. A host's `getCopyText` still wins for Copy.
- Each request carries `catalog.version`, as `ChatRunRequest.catalogVersion`.
- A reply that shows catalog UI, from any text format, records the catalog's version as
  `metadata.catalogVersion`. A stored reply renders through the catalog's `migrations` from that
  version.

## Common Usage Patterns

### Write a component spec

A spec pairs a tight schema with a `render` that returns a Hoist component. This one shows the
detail of one position, by symbol:

```typescript
import type {ChatUiComponentSpec} from '@xh/hoist-chat-kit/genui';
import {chatUiFrame} from '@xh/hoist-chat-kit/desktop/cmp/genui';

interface PositionCardProps {
    symbol: string;
    note?: string;
}

export const positionCardSpec: ChatUiComponentSpec<PositionCardProps> = {
    name: 'position',
    description: 'The detail of one position in the book, by symbol. Use it when the user asks about a single holding.',
    props: {
        type: 'object',
        required: ['symbol'],
        additionalProperties: false,
        properties: {
            symbol: {type: 'string', pattern: '^[A-Z.]{1,8}$', description: 'Ticker symbol.'},
            note: {type: 'string', maxLength: 200, description: 'One line of context.'}
        }
    },
    validate: ({symbol}) =>
        XH.portfolioService.hasPosition(symbol) ? [] : [`symbol: no position in ${symbol}`],
    render: ({symbol, note}, {isPartial}) =>
        isPartial ? null : chatUiFrame({title: symbol, children: positionDetail({symbol, note})}),
    example: {symbol: 'NVDA', note: 'Largest detractor today.'}
};
```

`render` runs as a component of its own, so it may call React hooks, such as `useLocalModel()`
for a `GridModel` the component owns. The catalog renders it with any model in context, as
`useLocalModel()` needs.

### Render props as they stream

While the props stream, `context.isPartial` is true and any prop may be missing or cut short.
The rules for a component that streams well:

- Render what is there, or a placeholder. `chatUiSkeleton(height)` draws a pulsing one.
- Leave out the last item of an array while partial, as it may still be missing values.
- Build an expensive model only once the props it depends on are complete. A grid's columns,
  for example, are complete once its rows begin. Load later props into the same model.

Schema order matters. The generated instructions ask the model to write props in the order the
schema lists them, so list the props a component needs first, first.

### Write a component the user changes

A component that holds a value the user changes, such as an input, lists the prop in `stateProps`.
`props` holds the current value, and `context.setProp()` writes a new one:

```typescript
const ratingSpec: ChatUiComponentSpec<{label: string; value?: number}> = {
    name: 'rating',
    description: 'A rating from 1 to 5 that the user sets.',
    props: {
        type: 'object',
        required: ['label'],
        additionalProperties: false,
        properties: {
            label: {type: 'string', maxLength: 80},
            value: {type: 'integer', minimum: 1, maximum: 5}
        }
    },
    stateProps: ['value'],
    render: ({label, value}, {setProp}) =>
        hbox(
            label,
            slider({
                value: isFinite(value) ? value : 1,
                min: 1,
                max: 5,
                onChange: v => setProp('value', v)
            })
        )
};
```

The component does not need to know where the value lives:

- Where the document binds the prop to its state, the write goes to the state. The document then
  resolves again, with the value in `props`.
- Otherwise the catalog keeps the value for as long as the component shows.

The catalog checks the value the model wrote against the schema. It does not check a bound value,
as the user writes it, so `render` must accept any value for a state prop. `setProp()` throws for a
prop that is not in `stateProps`. The built-in inputs are specs of this kind. See
[`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md#ask-the-user-for-input).

### Write a container

The built-in `chatUiStackSpec()` lays its children out in a column or a row,
`chatUiTabContainerSpec()` shows one at a time, and `chatUiCardSpec()` groups them under a
title. See [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md#lay-out-a-nested-answer). Write
a container of your own for any other layout. A container lists its child lists in `slots`:
`default` for its `children`, and other names for named slots. It renders the children it
receives:

```typescript
const groupSpec: ChatUiComponentSpec<{gap?: number}> = {
    name: 'group',
    description: 'A group of components, with an optional header over them.',
    props: {type: 'object', additionalProperties: false, properties: {gap: {type: 'integer', maximum: 32}}},
    slots: ['default', 'header'],
    render: ({gap = 8}, {children, slots}) => vbox({style: {gap}, children: [...(slots.header ?? []), ...children]})
};
```

The model nests components with the `show_ui` tool, or a server sends a document as an
`xh.chat.ui` data part. A chat with a catalog renders that part. Without one, register the data
renderer with `createDataRenderers()`.

### List the sources a document cites

A model can write its sources as a component of the answer, such as a list at its end, and cite
them in the text above with markers such as `[1]`. Give that component's spec `sources`, which
reads the sources from its props:

```typescript
const sourceListSpec: ChatUiComponentSpec<SourceListProps> = {
    name: 'sourceList',
    description: 'The sources of the answer, at its end.',
    props: SOURCE_LIST_SCHEMA,
    // Part of a document, with the text that cites it - never a tool or tag of its own.
    standalone: false,
    render: props => sourceList(props),
    sources: ({items}, {host}) =>
        items.map(it => ({
            type: 'source',
            id: it.url,
            title: it.title,
            url: it.url,
            snippet: findBlurb(host?.messages, it),
            metadata: {meta: it.date}
        }))
};
```

The catalog collects the sources of every element in a document before it renders any of them, so a
list after the text counts. Each component gets them as `context.sources`. With the chat's
`citationMarkers` on, markers in the built-in markdown component and the callout's text cite them.
`[n]` cites the source whose `marker` is n, or the nth source when none has a `marker`. A range such
as `[2-3]` cites each number in it. The marker opens the source's card, which shows its `snippet`
and its `metadata.meta` line.

- **Only a complete, valid element lists sources.** While the reply streams, a marker waits as a
  muted chip until its list is complete, then turns into a citation. A list that renders as a
  fallback, such as one with an entry its schema rejects, lists none. A marker that cites no
  source once the reply ends shows as written.
- **The sources come from props.** The second argument is the document's context. Read data the
  props do not hold from `host`, the conversation that shows the document, such as an earlier
  tool result in `host.messages`. Do not rely on `chatModel`, which is null in a saved
  conversation that the app shows through a `ChatTranscript` of its own. The catalog calls
  `sources` on each render, so keep it cheap. A `sources` that throws lists none, and logs a
  warning.
- **A document cites its own lists.** A list in another document of the same reply does not
  count, so set `standalone: false` on the list's spec. A standalone list gets a tool or tag of
  its own, and the model can show it as a document apart from the text. The reply's sources list shows only the reply's source parts.
- **Source parts win.** In a reply that has source parts, markers cite those, as before, so that
  all of its markers share one set of numbers.

### Keep a component out of the prompt

An app that replaces a component may still hold replies that use the old one. Set
`sendToModel: false` on the old spec. Those replies keep rendering, and new replies use only the
current components:

```typescript
const catalog = new ChatUiCatalog({
    components: [kpiStripSpec, {...oldKpisSpec, sendToModel: false}],
    modes: ['tools', 'tags']
});
```

The model is never told about the component. No prompt, tool schema, document tool or example
names it, and neither does `toExport()`. The catalog still parses, checks and renders it, in a
tool call, a tag, a document or an OpenUI program.

- **Its tool stays, with `sendToModel: false`.** A client-mode chat adds the tool, so that a
  stored `show_<name>` call renders, but never sends it. `toToolSchemas()` leaves it out.
- **Stored replies stay in the history.** As with a tool's `sendToModel`, the flag covers the spec
  only. The model still sees a past reply that used the component.
- **One component must reach the model.** The catalog throws if every component sets
  `sendToModel: false`. The OpenUI root must reach the model too.
- **OpenUI reads it as it reads an alias.** The format's `schema` defines it, and slots accept it,
  but no signature or example shows it. An alias may name it - see the
  [OpenUI README](./openui/README.md#read-old-names-with-aliases).

### Read tags in a markdown answer

A server agent can place components in its answer text, where they belong. The desktop message
view renders the UI in each reply in a chat with a catalog. A custom text renderer splits a text
part with `parseText()`, which runs the catalog's text formats, and renders each segment:

```typescript
const segments = catalog.parseText(part.text, {
    isStreaming: part.state === 'streaming',
    messageId,
    partId: part.id
});

segments.map((segment, idx) =>
    segment.type === 'markdown'
        ? chatMarkdown({key: idx, content: segment.text})
        : fragment({key: idx, children: catalog.renderSegment(segment, {chatModel, messageId, part})})
);
```

The grammar is a self-closing tag: `<ui-NAME prop="text" prop='JSON'/>`. Text that starts with
`[` or `{` parses as JSON, and so does a number or boolean for a prop that takes no text. Every
value is checked against the props schema. While the text streams, a tag cut off at the end
becomes a placeholder segment, and renders as "Building chart…". An unknown tag name, invalid
props, or broken markup becomes a fallback segment. Tags in fenced or inline code, and tags
escaped with a backslash, stay markdown. Set `tagPrefix` to change the `ui-` prefix.
`parseTags()` runs the tag format alone, whatever the catalog's `textFormats`.

`toPrompt({modes: ['tags']})` explains the grammar to the model, and lists each component with its
props. The prompt and the parser come from one catalog, so they always agree.

`toCopyText(segments)` turns parsed text into plain words, to copy or to read aloud. Each
component, and each element of a document, becomes a line: its spec's `result()`, or
`Showed <name>.`. A blank result adds no line. A document lists each named slot of an element
before its children, as a header draws first. The catalog trims each markdown piece and each
block of lines, and joins them with blank lines. Text with no UI comes back unchanged. The
desktop message view uses it for Copy and for the announcement of a finished reply.

### Add a text format

A `ChatUiTextFormat` teaches the catalog a new grammar for UI in the answer text, such as a
model-written UI language. It has a `name`, a `parse()` that splits text into segments, and a
`toPrompt()` that explains the grammar to the model. This one reads a fenced `ui` block that holds
a document as JSON:

```typescript
import type {ChatUiTextFormat, ChatUiTextSegment} from '@xh/hoist-chat-kit/genui';

const FENCE = /```ui\n([\s\S]*?)```/g;

export const fencedUiFormat: ChatUiTextFormat = {
    name: 'fenced-ui',
    parse(text, {isStreaming}) {
        const ret: ChatUiTextSegment[] = [];
        let last = 0;
        for (const match of text.matchAll(FENCE)) {
            if (match.index > last) ret.push({type: 'markdown', text: text.slice(last, match.index)});
            ret.push(toSegment(match[0], match[1]));
            last = match.index + match[0].length;
        }

        // A block still being written shows as a placeholder.
        const rest = text.slice(last),
            open = isStreaming ? rest.indexOf('```ui') : -1;
        if (open >= 0) {
            if (open > 0) ret.push({type: 'markdown', text: rest.slice(0, open)});
            ret.push({type: 'placeholder', component: null, source: rest.slice(open)});
        } else if (rest) {
            ret.push({type: 'markdown', text: rest});
        }
        return ret;
    },
    toPrompt: ({catalog}) =>
        'For a nested answer, write a ```ui fenced block that holds a document as JSON. ' +
        `Components: ${catalog.components.map(it => it.name).join(', ')}.`
};

function toSegment(source: string, json: string): ChatUiTextSegment {
    try {
        return {type: 'document', document: JSON.parse(json), isPartial: false, source};
    } catch (e) {
        return {type: 'fallback', component: null, name: 'ui', props: null, errors: [(e as Error).message], source};
    }
}
```

Add the format to the catalog, and name it in `modes` to add its `toPrompt()` to the prompt:

```typescript
const catalog = new ChatUiCatalog({
    components: [chatUiStackSpec(), chatUiMarkdownSpec(), chatUiGridSpec(), chatUiChartSpec()],
    textFormats: [chatUiTagFormat(), fencedUiFormat],
    modes: ['tools', 'fenced-ui']
});
```

`parseText()` runs the formats in order. The first parses the whole text, and each later one
parses the markdown segments that the earlier ones left. List `chatUiTagFormat()` too, to keep the
tag format. Format names must be unique, and must not be `tools` or `document`.

The rules for a format:

- **Return UI that cannot render as a fallback segment.** If `parse()` throws, the text it was
  given stays markdown: the whole text for the first format, or one markdown segment for a later
  one. The catalog logs a warning once per message.
- **Hold back UI still being written.** While `isStreaming` is true, the text may end inside the
  format's markup. Return a placeholder segment for it, or a `document` segment with `isPartial:
  true`. The catalog renders each element still to come as a placeholder.
- **Mark each element that is complete.** A format that streams a document can set
  `isPartial: false` on each `ChatUiElement` it knows is complete. The element then renders in
  full, and passes its full checks, while the rest streams.
- **Give equal elements for equal sources.** The catalog reuses the component segment of an
  earlier parse with the same format and `source`, so the component keeps its props object as the
  text streams.
- **Keep state per part, if you must.** The context passes `messageId`, `partId` and `index`,
  for a streaming parser that keeps state between calls. `index` counts the markdown pieces that
  a later format parses, from 0. Key the state by all three. Either id can be null, for example
  for text outside a chat or from `parseTags()`, so a parser must not rely on them.
- **Set a `version` when options change the format.** The catalog's `version` covers each format's
  name, and its `version` when set. A catalog with only the default tag format keeps the version
  it would have with no text formats.

A format's optional `toExport()` adds its own entry to `toExport().formats`, for a server.

### Render OpenUI Lang

`openUiLangFormat()`, in `@xh/hoist-chat-kit/genui/openui`, reads OpenUI Lang, the streaming UI
language of Thesys OpenUI. It renders each program with the catalog's components, element by
element as the reply streams. `openUiLangAdapter()` does the same for a program sent in a data
part. Both need the optional peer `@openuidev/lang-core`, with `zod`:

```typescript
const catalog = new ChatUiCatalog({
    components: [chatUiStackSpec(), chatUiMarkdownSpec(), chatUiStatCardStripSpec(), chatUiGridSpec()],
    textFormats: [openUiLangFormat({root: 'stack'})],
    modes: ['openui']
});
```

With `bindings`, a program has state: `$variables` that inputs write and expressions read. With
`queryTools`, it reads live data through the chat tools that the app lists. Both are off by
default.

See [`/genui/openui/`](./openui/README.md) for the install, the prompt, the export, name
mapping, state, queries and the parts of OpenUI Lang the kit does not run.

### Answer with a custom renderer

`answers` takes a `ChatUiAnswerRenderer`. It renders each document in place of the catalog, and
supplies the document tool that goes with it. Without it, a document renders element by element.

An app can use it to answer in a generative UI format of its own. The renderer can give `show_ui`
its own schema, such as a layout of the app's components over its data. It can still draw each
element with the catalog's components. To write one, see
[ChatUiAnswerRenderer](#chatuianswerrenderer).

### Show data by reference

A server tool stores its result and returns an artifact: an id, the columns, the total row count,
and perhaps the first rows. The model names the artifact in a reference prop, and never copies
the rows. The component loads the rows it shows, from the browser or from the app's data source.

The built-in table and charts take data this way, and need no spec of their own:
`chatUiGridSpec({byReference: true})`, `chatUiChartSpec({byReference: true})`,
`chatUiTimeSeriesChartSpec()`, `chatUiCategoryChartSpec()` and `chatUiXYChartSpec()`. See
[`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md#show-a-table-by-reference).

Each `ChatModel` keeps the artifacts of its thread in `chatModel.artifacts`. The chat adds them
as they arrive:

- An `xh.chat.artifact` event, with the artifact as its value.
- A backend tool result with `metadata.artifacts`, a list of artifacts.
- A client tool that returns `chatToolResult(output, {artifacts})`.
- Stored messages, which keep the artifacts of each reply in `metadata.artifacts`.

`clear()` and `loadMessages()` empty the registry. Give each version of a result its own id. An
artifact added again under the same id replaces the old one, and changes what every earlier reply
that names it shows. An equal artifact added again, as a stored message restores it, changes
nothing.

A client tool tells the model the id of each artifact it returns, and the views it allows - see
[Tell the model what a result allows](#tell-the-model-what-a-result-allows):

```typescript
execute: async ({query}, {chatModel}) => {
    const result = await runQueryAsync(query),
        artifact = {id: result.id, columns: result.columns, rows: result.rows.slice(0, 200), totalRows: result.totalRows},
        text = describeArtifact(artifact, {dataSource: chatModel.artifacts.dataSource, maxRows: ChatUiGrid.defaults.maxRows});
    return chatToolResult(text, {artifacts: [artifact]});
}
```

#### Give the chat a data source

Rows not yet in the browser load through the chat's `ChatDataSource`. Each request names the
artifact, the columns, the range, and a sort. A source that sorts sets `sorts: true`, and the app
sets `ChatKit.defaults.sourceSorts` to match, at startup, before it builds the catalog:

```typescript
// The catalog cannot see the source, so this tells its prompt that a large result can sort.
ChatKit.defaults.sourceSorts = true;

const chatModel = new ChatModel({
    transport,
    catalog,
    dataSource: {
        sorts: true,
        loadAsync: async ({artifactId, columns, offset, limit, sortBy, signal}) =>
            fromColumnar(
                await XH.fetchJson({
                    url: 'results/rows',
                    params: {artifactId, columns: columns.join(','), offset, limit, sortBy: sortBy.join(',')},
                    signal
                })
            )
    }
});
```

The source must keep to this contract. The registry checks each response, and fails a load that
breaks it:

- **Columns.** Return every column the request names. A missing column fails the load. The
  registry drops any other column. A frame must list its columns, so a frame with rows and no
  columns fails.
- **Rows.** Return exactly `limit` rows, or fewer only at the end of the result. Any other count
  fails the load, as the result has changed. The frame's own `totalRows` is ignored, as the
  artifact's count stands.
- **Whole results.** A load of a whole result is one request. The source may split it for its
  backend.
- **Sort.** Set `sorts: true` only if the source applies `sortBy`, Hoist sorter strings such as
  `pnl|desc`, first sorter first. Sort by `asc` or `desc` only, put empty values last in both
  directions, and break ties by the result's own order, so pages never repeat or skip a row.
  Without `sorts`, the registry never sends a sort, and a large result cannot take one. A source
  and the browser can order text differently, by collation and case. A sorted preview from the
  source and the same view sorted in the full grid can then disagree on a text column. This is a
  known limit, which the kit does not fix.
- **Abort.** Pass `signal` on. It aborts once no component still wants the rows.

Send whole results in column form, and convert them with `fromColumnar()`. Row JSON repeats each
column name in every row. On one Mac, a result of 50,000 rows by 30 columns took 25.1 MB raw and
4.87 MB gzipped as row JSON, and 11.3 MB raw and 2.96 MB gzipped in column form. The full grid
loads every column, so a wide result costs more. An app can lower `ChatUiGrid.defaults.maxRows`.

Each row gets a synthetic id in `CHAT_DATA_ROW_ID`: its position in the order its rows were
requested in. Use it as a store's `idSpec`, so a result with duplicate values in its own `id`
column cannot break the store.

#### Resolve references the app turns into artifacts

Some backends announce no artifact. A tool stores its result and returns only a reference, such as
a file path, and the result is final only when the reply ends. Give the data source
`resolveAsync()`, and the kit asks it to turn each such reference into an artifact:

```typescript
dataSource: {
    sorts: true,
    loadAsync: async ({artifact, columns, offset, limit, sortBy, signal}) =>
        fromColumnar(await fetchRowsAsync(artifact.metadata.version, columns, offset, limit, sortBy, signal)),
    resolveAsync: async ({ref, message, signal}) => {
        const result = await findResultAsync(ref, message.metadata.runId, signal);
        return result
            ? {id: ref, columns: result.columns, totalRows: result.totalRows, metadata: {version: result.version}}
            : null;
    }
}
```

- **When.** A component waits while its reply streams, and the source gets no request. Once the
  reply has ended - complete, failed or stopped - the kit asks once for each reference in each
  message, as a component that shows it first scrolls into view. A paused reply and one the user
  left running on the server have not ended.
- **What to return.** An artifact with an id, the columns and the row count, and any
  `metadata` the source needs to load it. Return null if the reference names nothing, and the
  component shows `missing`. A rejected resolve shows `failed`, and `retry()` asks again.
- **Ids.** The registry keeps each message's artifact apart, so two replies that name one
  reference show their own rows, even under one id. Put the version in `metadata`, or in the id.
  Resolved artifacts never meet announced ones.
- **Loads.** A resolved artifact then loads as an announced one does, with the same plan, row
  limits, previews, full grid and leases. Each request carries the artifact in `artifact`, with
  the `metadata` the source set.
- **The message.** `resolveAsync()` gets the message that holds the reference. Pin a version by
  what the server wrote on it, such as a run id in `metadata`. The kit gives a message its id in
  the browser, so the id survives a reload only if the app's store saves it.
- **Announced first.** A reference that names an announced artifact loads it, with no resolve.
  Apps that announce their artifacts see no change.
- **No correction.** The checks at a tool's `execute` and `describeArtifact()` need the artifact,
  which does not exist while the reply streams. A view that does not fit the result reaches the
  user, with the reason, and not the model. Give the model the columns and the row count in the
  tool's result where it can.

`clear()` and `loadMessages()` of another thread forget resolved references, so a reopened thread
resolves each one again as it shows. A reload of the same thread, such as the thread layer's check
on a server turn, keeps those of the messages it still holds, if their status has not changed.
That needs a store that saves the kit's message ids.

#### Inline rows

Inline data stays fine for small components, such as stat card strips and record cards, under schema
`maxItems`. The catalog caps every array prop at `limits.maxInlineRows`, 500 by default. A prop
that must take more rows inline, such as the points of a time series from an OpenUI `Query()`,
sets a cap of its own in `rowProps`:

```typescript
rowProps: [{name: 'rows', maxInlineRows: 5000}]
```

A cap in `rowProps` is for rows that arrive from a data query at run time. How far it applies
depends on the delivery mode:

- **OpenUI Lang.** A program's rows come from a `Query()`, so the prop's own cap applies in full.
  The OpenUI Lang prompt states each such cap.
- **Tools, documents and tags.** The model writes the rows out itself, so the cap is the lesser of
  the prop's cap and `limits.maxInlineRows`. The prompt states the catalog cap, and the schema of
  a prop names no larger one. Larger data goes by reference.

A cap may be lower than the catalog's in every mode. A call over the cap fails with the prop's
path and its cap, as in `rows: expected at most 500 items inline, got 520`. `validate()` and
`validateDocument()` check the cap on written rows. Pass `queryRows: true` to check a prop's own
cap in full. Rendering applies each prop's own cap, as rows may come from a query.

One prop can take either form. Type it as an `anyOf` with a string branch and a list branch,
and list it in both `dataProps` and `rowProps`. Call `useChatDataLoad()` for it on every render.
A list loads nothing, so use the list as it is. The OpenUI Lang prompt tells the model that such
a prop takes the rows of a `Query()` result.

### Load the rows of a reference prop

A component loads the rows behind a reference prop with `useChatDataLoad()`. Declare the prop in
`dataProps`, with its consumer and its row limit:

```typescript
const resultGridSpec: ChatUiComponentSpec<{data: string} & ChatDataView> = {
    name: 'results',
    description: 'A table over a result a tool returned. Pass its id as data.',
    props: {
        type: 'object',
        required: ['data'],
        additionalProperties: false,
        properties: {data: {type: 'string', maxLength: 64}, ...chatDataViewProperties()}
    },
    dataProps: [{name: 'data', consumer: 'fullGrid', maxRows: 5_000}],
    render: ({data, ...view}, context) => {
        const load = useChatDataLoad(context, 'data', {view});
        return box({
            ref: load.ref,
            item: load.state === 'ready' ? resultTable({frame: load.frame}) : dataNote({load})
        });
    }
};
```

`resultTable()` and `dataNote()` stand for the app's own components. `dataNote()` shows the other
states, such as `load.refusal` for a refused view.

The hook reads the consumer and `maxRows` from the spec's `dataProps`, and throws if either is
missing. The consumer says what shows the rows:

- `previewGrid` - a grid's card in the reply, which shows its first rows.
- `fullGrid` - a whole grid, such as the one the side panel opens.
- `chart` - a chart, in its card or expanded.

The hook returns a `ChatDataLoadModel`, which owns the rules:

- It waits until the element's props are complete, so a streaming view never starts a load.
- It waits until the element first scrolls into view. Give `load.ref` to the element. If no
  element takes it, the model loads on mount.
- It plans the load with `planLoad()`, leases the rows, and applies the view in the browser
  where the plan says so.
- It releases its rows when the component unmounts.

Render by `load.state`:

- `waiting` - for the props to complete, for the artifact while the reply streams, for the reply
  to end before a reference resolves, or for the element to scroll into view.
- `loading` - the reference is resolving, or the rows are loading.
- `ready` - the rows to show, with the view applied, are in `frame`.
- `refused` - the plan refused the view. `refusal` says why, for the user.
- `missing` - no artifact has that id, and the reply is over. Or the data source resolved the
  reference to nothing.
- `failed` - the resolve or the load failed, with the reason in `error`. `retry()` runs it again.

Options are `view`, `columns`, `maxColumns`, `hold`, `previewRows` and `pageSize`. `columns` names
the columns to load: by default every column with `hold`, else the view's. The load leaves out
columns the result lacks, and takes the default if it has none of them. `maxColumns` loads only
the first columns where neither `columns` nor the view names any, as a grid card does. With `hold`, the model keeps the
rows as loaded in `loaded`, so a full grid can clear the model's filter. Without it, the model
keeps only what it shows, and releases the rest at once. `hold` defaults to true for `fullGrid`
only. `previewRows` and `pageSize` default to 8 and 1,000, not to `ChatUiGrid.defaults`. A
component that should follow the app's grid settings passes them.

A component in the reply that holds its rows keeps them until the thread closes. Keep its limit
small, or open a large result in the side panel.

#### The load rule

`planLoad(view, artifact, {source, maxRows, consumer})` decides every load. It is a pure function.
A plan is one of:

| Plan | Rows | Where the view runs |
|------|------|---------------------|
| `inline` | The artifact's inline rows, which hold the whole result | In the browser |
| `preview` | A grid card's first rows, in the view's sort if it has one | Nothing left to run |
| `complete` | Every row, in one request | In the browser |
| `top` | The first rows of the view's top, in its sort if it has one | Nothing left to run |
| `paged` | Pages of a full grid, in a sort the source applies | Sort only, by the source |
| `refused` | None | Not shown. `reason` says why. |

A result within `maxRows` loads whole, and any view runs in the browser. A larger result takes a
sort that the source applies, a top within the limit, or both, and never a filter. A grid card
previews its first rows. A full grid pages a larger result from a source that `sorts`. A chart
refuses it. With no data source, only the inline rows show.

A refused plan carries the kit's words in `reason`, and a `ChatLoadReasonCode` in `reasonCode`, so
a component can word its own message: `tooLarge`, `unavailable`, `filterTooLarge`, `topTooLarge`,
`cannotSort`, or `invalidView` for a view that does not fit the result. A load's refused plan is
in `load.plan`.

#### Load outside a catalog component

A host with no render context, such as a side panel view, creates the model itself. Call
`configure()` with the registry, the artifact and the consumer, then `noteMounted()` once the
host is linked. In a Hoist model, call `noteMounted()` in `afterLinked()`:

```typescript
class ResultViewModel extends HoistModel {
    @managed readonly load = new ChatDataLoadModel();

    override onLinked() {
        const {registry, artifactId} = this.componentProps;
        this.load.configure({
            registry,
            artifactId,
            consumer: 'fullGrid',
            maxRows: 50_000,
            isComplete: true,
            isStreaming: false
        });
    }

    override afterLinked() {
        this.load.noteMounted();
    }
}
```

Call `configure()` again on any change. A config equal to the current one changes nothing.

For full control, take rows straight from the registry with `registry.lease(request)`. A lease
holds the rows while it lives. Leases of the same request share one load, and the load aborts if
every lease goes before it settles. Destroy a lease once its rows no longer show. A lease turns
`isStale` when its artifact changes: plan again, and take a new lease.

#### Tell the model what a result allows

What views a result allows follows from its size and its source:

| Result | The rule says |
|--------|---------------|
| All rows inline, or rows within the limit | Any view |
| Over the limit, from a source that sorts | Sort, and top up to the limit. No filter. |
| Over the limit, from a plain source | Top up to the limit, in the result's own order. No sort or filter. |
| Some rows inline, no data source | No view. A preview of the first rows only. |

The model learns the rule three ways:

- **The specs state it.** The built-in table and chart specs by reference put the rule in their
  description, with the limit filled in. The catalog reads it once, as it is built, so set
  `ChatUiGrid.defaults.maxRows` and `ChatUiChart.defaults.maxRows` first, as for
  `Formats.register()`. It travels with the prompt and the catalog's export, so a server agent
  gets it with no code. Set `ChatKit.defaults.sourceSorts` to match `sorts` on the data source,
  also before you build the catalog. The catalog builds one prompt for every chat, so it cannot
  read the source. A spec's own `sourceSorts` option overrides the default for that spec.
- **A client tool states it per result.** `describeArtifact(artifact, {dataSource, maxRows})`
  writes the line a tool returns: the id, the row count, the columns, and the views the result
  allows, by `planLoad()`. For example, "Artifact 'positions-1': 85,000 rows. Columns: symbol
  (string), pnl (number). Views: sort, and top up to 50,000. No filter." The line covers one
  consumer's limit. An app that offers charts too should pass the lower limit, such as
  `ChatUiChart.defaults.maxRows`, or return a line for each. A server tool states the row count
  and the columns, which it knows.
- **The call is checked.** At `execute`, a component or document tool call that names an artifact
  in the chat's registry is checked for unknown columns and against `planLoad()` for the consumer
  its spec declares. It reads the view only from props whose schemas came from
  `chatDataViewProperties()` or `chatChartViewProperties()`, so a component's own prop of the
  same name is not misread. A view that cannot show fails the call with the reason, and the model
  corrects it. The built-in grid declares `previewGrid`, so a card that previews but cannot expand
  is still a valid answer. A reference to an artifact not in the registry is not checked. Text
  formats and server mode have no such check, so the user sees the reason in place of the data.

Have tools filter on the server. A view's filter is for small results.

### Slice data with a view

A view is the closed grammar the model uses to ask for a slice of an artifact. `applyDataView()`
filters, sorts, keeps the top rows, and selects columns with their labels and formats, in that
order:

```typescript
const view: ChatChartView = {
    type: 'bar',
    x: 'region',
    y: ['sales'],
    filter: [{field: 'year', op: 'eq', value: 2024}],
    sortBy: 'sales|desc',
    top: 10,
    format: {name: 'millions', precision: 1, label: true}
};
const sliced = applyDataView(completeFrame, view);
```

`useChatDataLoad()` applies the view for you. To apply one yourself, give it a complete frame,
one that holds every row of the result. Over part of the rows, the filter, the sort and `top`
work on that part alone.

Filters take `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `in` and `notNull`, and nothing else. A value
converts to its column's type, so `"2024"` matches 2024. A view never changes a value. A column
of the view takes a `format`, a Hoist format reference of its type, such as `millions`. A chart
view takes one number `format` for its values. See
[Format numbers and dates](#format-numbers-and-dates). A view that names an unknown column throws.
Check it first with `findDataViewProblems()`, and describe its problems for the user and the
model with `describeDataViewProblems()`. Merge `chatDataViewProperties()` or
`chatChartViewProperties()` into a component's props schema to offer the grammar to the model.
Call them as you build the spec, after the app registers its format presets. Pass `maxTop`, the
most rows your component loads, so that the model may write any `top` the component can show.
It defaults to 10,000. A chart and a table
can show different views of one artifact.

### Format numbers and dates

The kit formats numbers and dates with Hoist's named formats, as grid columns and charts do. A
format is a Hoist format reference, `FormatRef`: a name, or an object with a `name` and the
options of that format. See Named Formats in Hoist's `format/README.md` for every name and
option.

```typescript
'millions'
{name: 'millions', precision: 1, prefix: '$', label: true}
{name: 'number', withCommas: false}
{name: 'date', fmt: 'MMM D, YYYY'}
```

Give a format prop of your own component the schema of `chatUiFormatSchema()`. Pass `type:
'number'` or `type: 'date'` to offer the names of that type only, and `description` to describe
the prop:

```typescript
properties: {
    pnl: {type: 'number'},
    format: chatUiFormatSchema({type: 'number', description: 'Format of the P&L.'})
}
```

The schema is what the model reads, so it stays short. It lists the names of the type and a few
options:

| Type | Options the schema offers |
|------|---------------------------|
| Number | `precision`, `prefix`, `label`, `withCommas`, `withPlusSign`, `ledger`, `colorSpec` (true only) |
| Date | `fmt`, a Moment.js format string |

Validation stays Hoist's. For a complete prop, the catalog checks the value with
`Formats.validate()` and the type of the schema, in place of the schema. So any valid Hoist
reference of the type passes, such as one with `zeroPad` or a `colorSpec` of class names. A hand
written or stored reference renders as Hoist would render it. While the prop streams, any name or
object passes, as a name or an option may be cut short. The catalog knows the schema by the object
that `chatUiFormatSchema()` returned. Place that object in the props schema as is. A copy of it,
such as `{...chatUiFormatSchema(), description}`, is plain JSON Schema to the catalog.

**Presets.** An app registers its own formats with `Formats.register()`, such as a `pnl` preset.
The schema lists every preset of its type that is registered when it is built. The kit's spec
factories build their schemas when they run, so register presets before you build the catalog
and its component specs. The catalog's `version` hashes the props schemas, so it changes when the
list of presets changes. Describe each preset in the catalog's `instructions`, as the schema
gives only its name.

```typescript
Formats.register({name: 'pnl', base: 'number', precision: 0, ledger: true, colorSpec: true});

const catalog = new ChatUiCatalog({
    components: [chatUiGridSpec(), chatUiStatCardStripSpec()],
    instructions: 'Show P&L with the pnl format.'
});
```

`fmtChatUiValue()` formats a value with a reference as the kit's components do. It shows an empty
value as an empty string, whatever the format. It uses a format only if `Formats.validate()` accepts
it for the type of the value. Otherwise a number takes `number`, and any other value shows as plain
text, with no warning. So a format still streaming in shows the value plainly. Pass `type: 'date'`
for a date as epoch milliseconds, and `options` for Hoist options over the format's, such as
`withSignGlyph`. With `compact`, a large value of the `number` format shows as `$48.5b`, unless the
format sets a `label` or `withCommas: false`. Its `output` is `node`, `html` or `text`, as for
`Formats.format()`. Use `text` for a tooltip, an export or a result for the model.

### Run actions

A component that offers buttons takes typed actions in its props, with `chatUiActionSchema()` in
its schema, and runs them with `context.runActionAsync()`:

```typescript
properties: {
    actions: {type: 'array', maxItems: 4, items: chatUiActionSchema({types: ['send', 'navigate'], requireLabel: true})}
}

// in render
button({
    text: action.label,
    tooltip: describeChatUiAction(action),
    onClick: () => context.runActionAsync(action).catchDefault()
});
```

| Type | Does |
|------|------|
| `send` | Sends `text` as the user's message, with a flat `context` of at most 8 short values on its `metadata.context` |
| `openUrl` | Opens `url` in a new tab, if `urlAllowList` allows it |
| `navigate` | Routes the app to `route`, with `params`, through `XH.navigate()` |
| `callTool` | Runs a client tool of the chat with `input`, once the input passes the tool's schema |
| `app` | Runs the handler in `actionHandlers` for `name`, with `params` |
| `state` | Runs steps on the state of the document, such as setting a value. `summary` says what they do. With a `disabledReason`, it cannot run, and a button shows the reason |

Each action may add a `label` and a `confirm: {title, message}`. An action with `confirm` asks the
user with `XH.confirm()` first, and does nothing if they cancel. A `callTool` action for a tool
with `needsApproval` asks first, with the tool's `approvalPrompt`. A `callTool` action waits while
the chat is busy, and refuses a tool whose schema uses keywords the catalog cannot check. It also
refuses a tool with `allowActions: false`, before it asks the user. Set that on a tool that only
the model may call, such as one whose approval a button's own wording could misstate. Its call
is not part of the history. A format with state writes a `state` action, in code. `chatUiActionSchema()` allows one only
where `types` lists `state`, and a document with no state refuses it. `send` and `callTool` need
the render context's `chatModel`, which is
null in a message list over a host that is not a `ChatModel`. `isChatUiMessagingAction()` tells a
component which actions to hide there. `runActionAsync()` rejects an action that fails its checks.
Treat every payload as untrusted, also in an `app` handler.

### Export the catalog for a server

A server that runs the tool loop registers the catalog's tools and prompt itself. It never takes a
prompt from the browser. Write the export to a file at build time, for the server to load:

```typescript
// scripts/exportCatalog.ts - run with your TypeScript runner as part of the build
import {writeFileSync} from 'node:fs';
import {catalog} from '../client-app/src/chat/catalog';

const json = catalog.toExport({modes: ['tools', 'tags', 'document']});
writeFileSync('grails-app/conf/chatCatalog.json', JSON.stringify(json, null, 2));
```

`toExport()` returns the catalog's `version`, its `tools` from `toToolSchemas()`, its `prompt`
from `toPrompt()`, and in `formats` the export of each text format that has one, by name.

The browser sends only `catalog.version`. `AgUiCodec` sends it in `forwardedProps`, with the
turn's ids. The server compares it with the version in its export to detect drift. In the
browser, give a server-mode `ChatModel` the catalog. The chat adds the catalog's `displayTools`,
which render each call as the client tools do, with no `execute`, and are not sent to the model.

`version` is an FNV-1a hash of the catalog's content: the names, descriptions, schemas, examples,
slots, data props, and `standalone` and `sendToModel` flags of its components, its modes, its
instructions, its tag prefix and its limits. It covers the names and versions of the text formats
too, unless they are the default tag format alone. Render functions do not count. A document keeps
the `catalogVersion` it was written against. `migrations` upgrade a stored document from an older
version.

### Adapt a protocol's UI payload

A `ChatUiAdapter` translates a protocol's payload into a `ChatUiDocument`. The payload arrives in
a data part: an AG-UI `ACTIVITY_SNAPSHOT` event, or an `xh.chat.data` event, with the adapter's
`dataType`. Register the adapters as the chat's data renderers:

```typescript
import type {ChatUiAdapter, ChatUiDocument, ChatUiElement} from '@xh/hoist-chat-kit/genui';

// A payload of the shape {root, components: [{id, type: 'Column' | 'Stat', ...}]}.
const reportAdapter: ChatUiAdapter = {
    dataType: 'report-ui',
    translate: (payload): ChatUiDocument => ({
        root: payload.root,
        elements: Object.fromEntries(payload.components.map(it => [it.id, toElement(it)]))
    })
};

function toElement(c: PlainObject): ChatUiElement {
    switch (c.type) {
        case 'Column':
            return {component: 'stack', props: {}, children: c.childIds};
        case 'Stat':
            return {component: 'statCardStrip', props: {cards: [{label: c.label, value: c.value}]}};
        default:
            return {component: c.type, props: {}}; // Renders as a fallback.
    }
}

const chatModel = new ChatModel({
    transport,
    catalog,
    dataRenderers: catalog.createDataRenderers([reportAdapter])
});
```

The chat calls `translate(payload, {catalog, isPartial})`. `isPartial` is true while the reply
that holds the data part still streams. A protocol that sends a growing document, as one
`ACTIVITY_SNAPSHOT` after another, gets each snapshot in turn. Return the part that has arrived,
and set the document's `isPartial` from the context. The catalog renders the result as partial
only while the document says so, with a placeholder for each element still to come. A
`translate()` that throws renders a placeholder while the reply streams, and a fallback once it
ends.

`createDataRenderers()` also returns a renderer for documents sent as they are, with the
`dataType` `xh.chat.ui`. A chat with a catalog adds that renderer itself. It too renders a
document as partial only while its reply streams and the document sets `isPartial: true`. The catalog repairs and
checks each document before it renders.

### Give a document state

A protocol with a data model, such as OpenUI Lang with its `$variables`, needs props that follow
what the user does. A format or an adapter gives its document a `state`: a `ChatUiStateSpec` that
creates the state, and resolves the document for it.

```typescript
import {HoistBase} from '@xh/hoist/core';
import {bindable} from '@xh/hoist/mobx';
import type {ChatUiAdapter, ChatUiState} from '@xh/hoist-chat-kit/genui';

class OrderState extends HoistBase implements ChatUiState {
    @bindable accessor quantity: number = 1;
}

// A payload of the shape {price: number}.
const orderAdapter: ChatUiAdapter = {
    dataType: 'order-ui',
    translate: payload => ({
        root: null,
        elements: {},
        state: {
            create: () => new OrderState(),
            resolve: (order: OrderState) => ({
                root: 'root',
                elements: {
                    root: {component: 'stack', props: {}, children: ['quantity', 'total']},
                    quantity: {
                        component: 'numberInput',
                        props: {name: 'quantity', label: 'Quantity', value: order.quantity},
                        bindings: {value: {set: value => (order.quantity = value as number)}}
                    },
                    total: {
                        component: 'markdown',
                        props: {text: `Total: ${order.quantity * payload.price}`}
                    }
                }
            })
        }
    })
};
```

The catalog owns the life of the state:

- It calls `create()` once, when the document first renders. A reply that streams gives a new
  spec with each parse, and the catalog keeps the state that the first one created.
- It calls `resolve()` on each render, inside a MobX observer. The document renders again when an
  observable that `resolve()` reads changes.
- It destroys the state when the document goes away with its message, through the state's
  `destroy()`. A state that extends `HoistBase` has one.

`resolve()` returns a plain document: the current value in `props`, and a `ChatUiBinding` in
`bindings` for each state prop that the component may write. The catalog repairs, checks and
renders it as any other document, so its caps and fallbacks apply to each state. A change of state
can add or remove elements. An element keeps its component, and so its focus, while its id stays
the same.

The `elements` beside `state` stand for the document where nothing renders it, such as in copied
text. A state that fails while the reply streams shows a placeholder, and a fallback once it ends.

A state can run actions of its own. Write a `state` action into a prop from `resolve()`, with an
`id` that names its steps and a `summary` that says what they do. The catalog checks the action,
then calls the state's `runActionAsync()`. Keep the steps in the state, never in the action, so
that a model cannot write them. For an action that the state read and cannot run, set a
`disabledReason`. The catalog then refuses the action, and the built-in button renders disabled
with the reason as its tooltip.

## Properties/API Reference

### ChatUiCatalogConfig

| Property | Type | Description |
|----------|------|-------------|
| `components` | `ChatUiComponentSpec[]` | Components the model can show. Names and tool names must be unique. Required. |
| `modes` | `ChatUiDeliveryMode[]` | How the model delivers UI: `tools`, `document`, or the name of a text format, such as `tags`. Sets the tools a client-mode chat sends, and the default modes of the prompt and the export. Default `['tools']`. |
| `textFormats` | `ChatUiTextFormat[]` | Grammars for UI in the answer text, which `parseText()` runs in order. Names must be unique. Default `[chatUiTagFormat()]`. |
| `instructions` | `string` | Guidance for the model, added to the end of the generated prompt. |
| `tagPrefix` | `string` | Prefix of component tags in markdown. Default `ui-`. |
| `documentToolName` | `string` | Name of the document tool. Default `show_ui`. |
| `limits` | `ChatUiLimits` | Caps on elements, depth and inline rows. |
| `artifacts` | `(chatModel) => ChatArtifactRegistry` | The artifact registry of a chat, for reference props. Default `chatModel.artifacts`. |
| `actionHandlers` | `Record<string, ChatUiActionHandler>` | Handlers for `app` actions, by name. |
| `answers` | `ChatUiAnswerRenderer` | Another way to render documents, with its document tool. Default none, so a document renders element by element. See [Answer with a custom renderer](#answer-with-a-custom-renderer). |
| `urlAllowList` | `string[] \| (url: URL) => boolean` | Origins, each with an optional path, or a check, for URLs that actions and components may open. An entry with a path allows only URLs under that path. Only http and https URLs open. Default none. |
| `migrations` | `Record<string, (doc) => ChatUiDocument>` | Upgrades for stored documents, keyed by the version they upgrade from. |
| `fallback` | `(spec: ChatUiFallbackSpec) => ReactNode` | Renders an element that cannot render. Default `chatUiFallback`, a caption with a "View input" disclosure, which a custom fallback can call for the cases it does not handle. The spec's `compact` is true for a component that sets `compactFallback`. The default then draws a mark with the caption on hover. |
| `placeholder` | `(spec: ChatUiPlaceholderSpec) => ReactNode` | Renders an element still streaming in. Default "Building chart…". |

### ChatUiCatalog methods for text and export

| Method | Returns | Description |
|--------|---------|-------------|
| `parseText(text, opts)` | `ChatUiTextSegment[]` | Split a text part into markdown and UI with the `textFormats`. `opts` is a `ChatUiParseTextOptions`: `isStreaming`, `messageId` and `partId`. |
| `parseTags(text, {isStreaming})` | `ChatUiTextSegment[]` | Split a text part with the tag format alone. |
| `renderSegment(segment, context)` | `ReactNode` | Render a UI segment: a component, a document, a placeholder or a fallback. Nothing for markdown. |
| `toCopyText(segments)` | `string` | Plain words for parsed text: trimmed markdown pieces and a line per component or element, joined with blank lines. |
| `toPrompt({modes, rules})` | `string` | System prompt text for the given modes, with each named format's section. |
| `toToolSchemas({modes})` | `ChatUiToolSchema[]` | The tools for the given modes, as JSON. |
| `toExport({modes})` | `PlainObject` | `version`, `tools`, `prompt` and each format's export in `formats`, for a server. |

`toPrompt()`, `toToolSchemas()` and `toExport()` throw for a mode that is not `tools`,
`document` or the name of a configured text format, as the constructor does.

### ChatUiAnswerRenderer

| Method | Returns | Description |
|--------|---------|-------------|
| `documentTool(catalog, defaultTool)` | `ChatToolSpec` | The catalog's document tool. It gets the catalog's own, to wrap or replace. |
| `renderDocument(catalog, doc, context)` | `ReactNode` | Render a document. The catalog first migrates and repairs it, and checks its structure. A document that fails shows the catalog's fallback, and never reaches the renderer. |
| `captionItems(catalog, answer, context)` | `ReactNode[]` | Optional. Items for a quiet caption row under each answer, shown on hover or focus. See below. |

`captionItems` puts the same items under every answer in a reply, whatever its form:

- **A tool call** - the catalog sets them as `captionItems` on every tool it makes, its component
  tools and its document tool, unless `documentTool()` returns one with its own. They show before
  the call's View input. `answer` is `{part}`.
- **UI in the text** - the message list draws a row of them under each component or document of a
  text part, and no row for no items. `answer` is `{part, segment, index}`, where `index` counts
  the part's components and documents only, in order, as `documentsOf()` does. UI still streaming
  in as a placeholder, and UI that fell back, get no row.

A Hoist button in either row takes the look of the call's View input. The function runs as the
answer renders, so its items follow the observables they read.

A renderer draws and reads with these methods of the catalog:

| Method | Returns | Description |
|--------|---------|-------------|
| `renderComponent(spec, node, context, rendered)` | `ReactNode` | One component for an element, inside an error boundary. `rendered` holds its `children` and `slots`, already rendered. |
| `renderPlaceholder(name, key)` | `ReactNode` | The stand-in for an element still streaming in. |
| `renderElementFallback(id, stood, context, key)` | `ReactNode` | The fallback for an element, with the catalog's words for its problems. `stood` holds the `element`, or the `input` that stood for it, and `errors` to show if the catalog finds none. |
| `renderFallback(spec, context, key)` | `ReactNode` | The fallback for a `ChatUiFallbackSpec`. Logs its problems once. |
| `elementProblems(id, element, isPartial)` | `string[]` | The problems of one element, as `validateDocument()` words them, with the row caps the catalog renders with. |
| `artifactsOf(chatModel)` | `ChatArtifactRegistry` | The artifact registry of a chat. |
| `documentsOf(message)` | `ChatUiDocumentOf[]` | The documents in a reply, in order: each document tool call, each component's tool call, and the UI in its text. |
| `callBudgetOf(chatModel)` | `ChatUiCallBudget` | The tool calls that the chat's UI may start. Call `take(maxPerMinute)` before each data load, and skip the load if it returns false. OpenUI Lang programs draw on the same budget. |

Each built-in spec factory sets `ChatUiComponentSpec.kitComponent`, such as `grid` or `statCardStrip`.
An app can give a component another name, so read `kitComponent` to know a kit component.

### ChatUiComponentSpec

| Property | Type | Description |
|----------|------|-------------|
| `name` | `string` | Name, unique in the catalog. The tool is `show_<name>`. Required. |
| `toolName` | `string` | Tool name, in place of `show_<name>`. |
| `description` | `string` | What the component shows and when to use it, for the model. Required. |
| `props` | `PlainObject` | JSON Schema for the props - the tool's input schema. Required. |
| `validate` | `(props) => string[]` | Checks the schema cannot express. Runs on complete props only. |
| `render` | `(props, context) => ReactNode` | Render the component. May use hooks. Required. |
| `result` | `(props) => string` | The result sent to the model once the component shows. Default "Rendered `<name>` for the user." |
| `example` | `P` | Example props, shown to the model in the prompt. |
| `slots` | `string[]` | Child lists of a container: `default` for `children`, other names for named slots. Default none. |
| `dataProps` | `(string \| ChatUiDataPropSpec)[]` | Props that name an artifact, typed as strings, or as an `anyOf` with a string branch for a prop that also takes the rows. Give each a `consumer` and a `maxRows`, which `useChatDataLoad()` needs. See [Load the rows of a reference prop](#load-the-rows-of-a-reference-prop). |
| `rowProps` | `ChatUiRowPropSpec[]` | Array props with a cap of their own on inline items: each a `name` and a `maxInlineRows`, in place of the catalog's. A cap above the catalog's applies only to rows from a query. Default none. |
| `stateProps` | `string[]` | Props that hold a value the user changes. `props` holds the current value, and `context.setProp()` writes one. Default none. |
| `standalone` | `boolean` | False for a component that shows only inside a nested answer, with no tool or tag of its own. Default true. |
| `sendToModel` | `boolean` | False for a component that the model is never told about. It still parses, checks and renders, for stored replies. See [Keep a component out of the prompt](#keep-a-component-out-of-the-prompt). Default true. |
| `sources` | `(props, context) => ChatSourcePart[]` | The sources an element lists, read from its props, for citation markers in the same document. See [List the sources a document cites](#list-the-sources-a-document-cites). Default none. |
| `compactFallback` | `boolean` | True for a small component that sits beside text, such as an icon. Its fallback is then a mark with the caption on hover, about the size of the component. Default false. |

### ChatUiRenderContext

Passed to `render`. Extends the chat's `ChatPartRenderContext`, which holds `chatModel` and
`messageId`.

| Property | Type | Description |
|----------|------|-------------|
| `part` | `ChatToolCallPart \| ChatDataPart \| ChatTextPart` | The tool call, data part or text part that holds the component. |
| `isPartial` | `boolean` | True while the answer streams. |
| `catalog` | `ChatUiCatalog` | The catalog, for example to check a URL. |
| `element` | `ChatUiNode` | The element the component renders for, with its id. |
| `children` | `ReactNode[]` | Rendered `children`, for a container. |
| `slots` | `Record<string, ReactNode[]>` | Rendered named slots, for a container. |
| `artifacts` | `ChatArtifactRegistry` | The registry of the chat's artifacts, which `useChatDataLoad()` reads, for a side panel request. |
| `runActionAsync` | `(action) => Promise<unknown>` | Check and run a typed action. |
| `setProp` | `(name, value) => void` | Write a new value for one of the spec's `stateProps`. |
| `state` | `ChatUiState` | The state of the document, for one that has it. Null otherwise. |
| `sources` | `ChatSourcePart[]` | The sources that the document's elements list, through their spec's `sources`. Null for none. |

### ChatUiDocument and ChatUiElement

| Property | Type | Description |
|----------|------|-------------|
| `root` | `string` | Id of the top element. |
| `elements` | `Record<string, ChatUiElement>` | Each element, by id. |
| `catalogVersion` | `string` | The catalog version the document was written against. |
| `isPartial` | `boolean` | Document: true while the sender still adds to it. Unset, the document is complete. |
| `state` | `ChatUiStateSpec` | Document: state that its props follow. Set in code by a format or an adapter. |
| `component` | `string` | Element: name of a catalog component. |
| `props` | `PlainObject` | Element: props for the component. |
| `children` | `string[]` | Element: ids of the child elements. |
| `slots` | `Record<string, string[]>` | Element: ids of the elements in each named slot. |
| `isPartial` | `boolean` | Element: `false` for an element complete inside a partial document, to run its full checks early. Ignored in a complete document. Unset, the document's state applies. |
| `bindings` | `Record<string, ChatUiBinding>` | Element: the state props tied to the document's state, by prop name. Set by a `ChatUiStateSpec`. The catalog does not check a bound prop against the schema. |

### ChatUiStateSpec, ChatUiState and ChatUiBinding

| Member | Type | Description |
|--------|------|-------------|
| `create` | `(context) => ChatUiState` | Spec: create the state. Called once, when the document first renders. Required. |
| `resolve` | `(state, context) => ChatUiDocument` | Spec: the plain document for the current state. Runs in a MobX observer on each render, and must not change observable state. Required. |
| `runActionAsync` | `(action, context) => Promise<unknown>` | State: run a `state` action of the document. A state without it refuses every one. Optional. |
| `destroy` | `() => void` | State: release what the state holds. Called when the document goes away. Optional. |
| `set` | `(value) => void` | Binding: write a new value to the state. Required. |

`isChatUiStateSpec()` and `isChatUiBindings()` tell a value that can serve as each. A value read
from JSON cannot, as it holds no functions.

### ChatUiTextFormat

| Member | Type | Description |
|--------|------|-------------|
| `name` | `string` | Name of the format, and its delivery mode in `modes`. Required. |
| `version` | `string` | Changes when the format's options change the prompt or the parse. Hashed into the catalog's version when set. Optional. |
| `parse` | `(text, ctx) => ChatUiTextSegment[]` | Split text into markdown and UI segments, in order. Runs on every change while the text streams. Required. |
| `toPrompt` | `({catalog}, opts) => string` | The prompt section for the format: its grammar and its components. Leave out each component with `sendToModel: false`. Required. |
| `toExport` | `({catalog}) => PlainObject` | The format's entry in `toExport().formats`, for a server. Optional. |

`ctx` is a `ChatUiFormatContext`: the `catalog`, `isStreaming`, the `messageId` and `partId` of
the text, null outside a chat, and the `index` of the markdown piece the call parses, 0 for the
first. A parser that keeps state per part keys it by all three.

### ChatUiTextSegment

| Type | Fields | Description |
|------|--------|-------------|
| `markdown` | `text` | Markdown text between UI. |
| `component` | `element`, `source` | One complete component with valid props. Equal sources must give equal elements. |
| `document` | `document`, `isPartial`, `source` | A nested answer, a `ChatUiDocumentSegment`. While partial, elements still to come render as placeholders. |
| `placeholder` | `component`, `source` | UI still being written at the end of streaming text. |
| `fallback` | `component`, `name`, `props`, `errors`, `source`, `caption` | UI that cannot render: an unknown component, invalid props, or broken markup. An optional `caption` is a line for the user that says why, in place of the catalog's general line. |

### ChatUiAdapter

| Member | Type | Description |
|--------|------|-------------|
| `dataType` | `string` | The `dataType` of the data parts the adapter handles. Required. |
| `translate` | `(payload, context: ChatUiAdapterContext) => ChatUiDocument` | Translate a payload into a document of catalog components. The context holds the `catalog`, and `isPartial`, true while the reply streams. Set the document's `isPartial` from it to render the result as partial. Required. |

### ChatUiLimits

| Property | Type | Description |
|----------|------|-------------|
| `maxElements` | `number` | Most elements in one document. Default 50. |
| `maxDepth` | `number` | Most levels of nesting, counting the root. Default 8. |
| `maxInlineRows` | `number` | Most items in any array prop of one element, unless the component's `rowProps` sets a cap for the prop. Default 500. |

### ChatUiDataPropSpec

| Property | Type | Description |
|----------|------|-------------|
| `name` | `string` | Name of the prop. Required. |
| `consumer` | `ChatDataConsumer` | What shows the rows: `previewGrid`, `fullGrid` or `chart`. `useChatDataLoad()` plans for it. |
| `maxRows` | `number` | Most rows the component loads. A larger result takes only the views the load rule allows. |

### ChatDataLoadModel

| Property | Type | Description |
|----------|------|-------------|
| `ref` | `RefObject<HTMLElement>` | Give it to the element that shows the rows. The model loads once the element first scrolls into view. |
| `state` | `ChatDataLoadState` | `waiting`, `loading`, `ready`, `refused`, `missing` or `failed`. |
| `plan` | `ChatLoadPlan` | The plan of the current load. Null before one. |
| `frame` | `ChatDataFrame` | The rows to show, with the view applied, once `ready`. Its `totalRows` counts the rows that match the filter. |
| `loaded` | `ChatDataFrame` | With `hold`, the rows as loaded, before the view. Else null. |
| `totalRows` | `number` | Rows in the whole result, once the artifact is known. |
| `matchingRows` | `number` | Rows that match the view's filter. A top the source applied counts as its rows. |
| `refusal` | `string` | Why the plan was refused, for the user, if `refused`. `plan.reasonCode` codes it. |
| `artifact` | `ChatArtifact` | The artifact, once known. A resolved artifact has the id the registry gave it, which a side panel opens it by. |
| `error` | `unknown` | Why the resolve or the load failed, if `failed`. |
| `retry()` | `() => void` | Resolve or load again after a failure. |
| `canLoadNext` | `boolean` | True if a `paged` plan has more rows to load, up to its limit. |
| `loadNextAsync()` | `() => Promise<void>` | For a `paged` plan, load the next page. |
| `setSortBy()` | `(sortBy: string[]) => void` | For a `paged` plan, load again from the first row in a new sort. |
| `configure()` | `(config: ChatDataLoadConfig) => void` | Set what to load. The hook calls it after each render. A host with no render context calls it itself. |
| `noteMounted()` | `() => void` | Note that the host has mounted. The hook calls it. A host with no render context calls it in `afterLinked()`. |

### Number formats

`ChatUiNumberFormat` names how a number displays: `number`, `percent`, `currency` or `none`. The
built-in components take it as their `format` prop, with `decimals` - see
[Number formats](../desktop/cmp/genui/README.md#number-formats) of `/desktop/cmp/genui/`. These
helpers are platform-neutral:

| Export | Use |
|--------|-----|
| `fmtChatUiNumber(value, format, decimals, opts)` | Formats a number as the kit's components do. `compact` scales a large value, as in `$48.5B`. `asHtml` and `asText` return a string |
| `toFormatRef(format, decimals, units)` | The Hoist format reference of a format, for a grid column, chart or formatter of the app's own |
| `getNumberFormatOptions(format, decimals)` | The Hoist number format options of a format |
| `CHAT_UI_NUMBER_FORMAT_SCHEMA`, `CHAT_UI_DECIMALS_SCHEMA` | JSON Schemas for the same props in a component of your own |

Each format renders through Hoist's `Formats`, so an app preset that replaces a built-in name, such
as `number`, applies to it. `compact` is the kit's own.

### Supported JSON Schema keywords

The catalog checks props with a built-in subset of JSON Schema, and adds no validator
dependency. Its constructor walks each props schema and throws on any keyword that affects
validity but that it does not check, such as `$ref`, `$defs`, `allOf`, `not`, `if`,
`exclusiveMinimum`, `uniqueItems`, `multipleOf`, `minProperties`, `prefixItems`, array-form
`items` or `patternProperties`. The error names each keyword and where it sits. The catalog
sends annotations, such as `title`, `description`, `default` and `format`, to the model, and does
not check them.
The constructor also compiles each `pattern` with the `u` flag, and throws on one that does not
compile. Pair a `pattern` with a `maxLength`, as a long string makes a costly match.

| Keyword | Checked | While partial |
|---------|---------|---------------|
| `type`, including a list of types | Always | Checked |
| `required` | Always | Skipped - a property may not be written yet |
| `properties`, `additionalProperties` | Always | Checked |
| `enum`, `const` | Always | A string passes if it starts an allowed value |
| `items`, `maxItems` | Always | Checked |
| `minItems` | Always | Skipped |
| `maxLength` | Always | Checked |
| `minLength`, `pattern` | Always | Skipped - the last string may be cut short |
| `minimum` | Always | Skipped for a positive number, which more digits may raise |
| `maximum` | Always | Skipped for a negative number, which more digits may lower |
| `anyOf`, `oneOf` | Always | `oneOf` may match more than one branch |

Each problem is a message prefixed with the path of the prop at fault, such as
`rows[3].value: expected number, got string`. In a document, the path starts at the element, as
in `elements.chart.props.rows[3].value`. See `impl/validateSchema.ts` for the details.

## Extension Points

- **Your own components** - write a `ChatUiComponentSpec` for any Hoist component, as above. The
  built-in `chatUiFrame`, `fmtChatUiValue()` and `chatUiFormatSchema()` give your components the
  same look and formats as the built-in ones.
- **The built-in components** - `chatUiGridSpec()`, `chatUiChartSpec()`, `chatUiStatCardStripSpec()`,
  `chatUiRecordCardSpec()`, `chatUiStackSpec()`, `chatUiMarkdownSpec()`, `chatUiTabContainerSpec()`,
  `chatUiCardSpec()`, `chatUiCalloutSpec()`, `chatUiBadgeSpec()`, `chatUiIconSpec()`,
  `chatUiSeparatorSpec()`, `chatUiTreeMapSpec()`, `chatUiPropertyTableSpec()` and
  `chatUiProgressBarSpec()` return specs with options for names, descriptions and limits. See
  [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md).
- **Text formats** - implement `ChatUiTextFormat` for a grammar of UI in the answer text, and add
  it to `textFormats`. See [Add a text format](#add-a-text-format).
- **Instructions and rules** - pass `instructions` to say which component suits which question,
  and `rules` to `toPrompt()` to add to its list of rules.
- **Fallbacks and placeholders** - pass `fallback` and `placeholder` to draw them with the app's
  own components.
- **App actions** - register `actionHandlers`, and allow `app` actions in a component's schema.
- **Data sources** - implement `ChatDataSource` to page rows from the app's server.
- **Adapters** - implement `ChatUiAdapter` for a protocol, and register it with
  `createDataRenderers()`.
- **Answer renderers** - implement `ChatUiAnswerRenderer` to lay out documents your own way, and
  pass it as `answers`. See [ChatUiAnswerRenderer](#chatuianswerrenderer).
- **State** - give a document a `ChatUiStateSpec`, for a protocol with a data model. List
  `stateProps` on a component that the user changes.

## Common Pitfalls

### Leaving the instructions out of the system prompt

The tool descriptions alone do not tell the model when to prefer a component over text, or the
rules for limits and errors. Add `catalog.instructions`, or `toPrompt()` for other modes, to the
system prompt.

### Reading props as if they were complete

While `isPartial` is true, any prop may be missing, and the last array item or string may be
cut short. `validate` has not run.

```typescript
// ✅ Do: Wait for the props a model depends on
render: ({rows}, {isPartial}) => (isPartial ? chatUiSkeleton(120) : myGrid({rows}));

// ❌ Don't: Index into props that may not exist yet
render: ({rows}) => myGrid({firstSymbol: rows[0].symbol, rows});
```

### Rendering a load as if it were ready

A load is in any of six states. Its `frame` is null until `ready`.

```typescript
// ✅ Do: Render by state
render: (props, context) => {
    const load = useChatDataLoad(context, 'data');
    // dataNote() is the app's own component for the other states.
    return load.state === 'ready' ? resultTable({frame: load.frame}) : dataNote({load});
};

// ❌ Don't: Read the rows straight away
render: (props, context) => resultTable({frame: useChatDataLoad(context, 'data').frame});
```

### Holding rows in a reply

A component in the reply that holds its rows keeps them until the thread closes, as the message
list keeps every reply mounted. Keep `hold` off for a card, or keep its `maxRows` small. Open a
large result in the side panel, which releases its rows when it closes.

### Trusting the value of a state prop

The catalog does not check a bound prop against the schema, as the user writes its value. The
state can hold any value: a program can declare a default of the wrong type.

```typescript
// ✅ Do: Show a value only if it is of the right type
render: ({value}, {setProp}) =>
    numberInput({value: isFinite(value) ? value : null, onCommit: v => setProp('value', v)})

// ❌ Don't: Pass the value on as if the schema had checked it
render: ({value}) => numberInput({value})
```

### Changing state while a document resolves

`resolve()` runs as a component renders. A change to an observable there renders the document
again while it renders. Read state in `resolve()`, and change it in a binding's `set()`, in
`runActionAsync()`, or in the state's own reactions.

### Loose schemas

A schema with no `maxItems` or `maxLength` lets the model send as much as it likes, and every
later step resends it. Bound every array and every free-text string. Pass large data by
reference.

### Too few steps

Each component a reply shows takes one of the chat's `maxSteps`. A reply that shows four
components and calls two app tools needs at least seven steps. Raise `maxSteps` to suit.

### Using schema keywords the catalog does not check

The catalog throws on a schema keyword it cannot check, rather than let invalid props through.
Schema generators emit `$ref` and `$defs` for shared types. Inline those types, and move any
rule the subset cannot express, such as unique items, to `validate`.

### Trusting an action payload

The model writes every action, and a prompt injection can steer what it writes. Do not run an
action's payload outside `runActionAsync()`. In an `app` handler, check the params as you would
check user input.

### Expecting a tool or tag for a component that is not standalone

A component with `standalone: false`, such as the built-in stack, markdown, tab container and card, has no
tool and no tag. A tag that names one renders as a fallback, with the error `'<name>' shows only inside a
document`. Add the `document` mode, or a text format whose program nests components, so the model
can show it.

### Sending the prompt from the browser

A server that takes its prompt from the browser lets any user rewrite it. Load the exported
prompt on the server, and send only `catalog.version` from the browser.

## Related Packages

- [`/genui/openui/`](./openui/README.md) - the OpenUI Lang format and adapter
- [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md) - the built-in grid, chart, stat card
  strip, record card, stack and markdown components, the form, button and inputs, and the frame
  for your own
- [`/core/`](../core/README.md) - `ChatModel`, `ChatToolSpec` and data renderers
- [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md) - the chat components that display tool
  calls, including inline ones
- [Protocols](../docs/protocols.md) - how A2UI, OpenUI and MCP Apps relate to the catalog
- hoist-react `/cmp/grid/` and `/cmp/chart/` - the Hoist components most catalog components wrap
