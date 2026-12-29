# Generative UI

> **Experimental.** The APIs of this package can change in a minor release while they settle. A
> chat needs no catalog.

| Section | Description |
|---------|-------------|
| [Overview](#overview) | What the catalog does, and the key features |
| [Architecture](#architecture) | The key classes, the document model, the delivery modes, the cost of a render, and the safety model |
| [Usage](#usage) | Components, schemas, tags, text formats, custom renderers, data by reference, formats, actions, export, adapters, and state |
| [Extension Points](#extension-points) | Your own components, text formats, fallbacks, action handlers and adapters |
| [Common Pitfalls](#common-pitfalls) | Mistakes that compile but misbehave |
| [Related Packages](#related-packages) | The built-in components, the core models, and the chat components |

## Overview

The `/genui/` package lets a model show real Hoist components inline in its reply, such as a
grid of positions or a chart of a time series. The app decides which components exist
and what props they take. The model picks a component and writes its props. The kit checks the
props, and renders the component as the model writes them.

Import from `@xh/hoist-chat-kit/genui`. The package is platform-neutral. The built-in desktop
components live in [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md).

Key features:

- **A catalog the app controls** - `ChatUiCatalog` holds the components the model may show. The
  model can name only a catalog component, and pass only props that pass validation.
- **One document model** - every answer is a `ChatUiDocument`, a flat map of elements keyed by
  id. A tool call is a one-element document, and a nested answer is a tree of ids.
- **Several delivery modes** - component tools, display tools for a server-run loop, UI in the
  answer text, and a `show_ui` tool that takes a whole document.
- **Text formats** - a `ChatUiTextFormat` reads UI from the answer text as it streams. The tag
  format, `<ui-grid .../>` in markdown, is the default. The kit also ships a format for OpenUI
  Lang, and an app can add its own.
- **Streaming** - a component renders while the model writes its props. A document renders what
  has arrived, with a placeholder for the rest.
- **Errors the model can fix** - in a client-run loop, invalid props fail the call with a list of
  problems, each with the path of the prop at fault. The model can correct the props and call
  again.
- **Data by reference** - the model names a result set that a tool produced, and never writes
  its rows. Each component loads only the rows it needs, through the app's `ChatDataSource`. It
  shows an exact result, or says why it cannot.
- **Typed actions** - buttons run checked actions, such as sending a message or opening an
  allowed URL.
- **State** - a component can hold a value that the user changes, such as the text of an input.
  A format or an adapter can also give a document state, and bind props to it.
- **A server export** - the catalog exports its tool schemas, its prompt and a version hash, so
  a server agent can register it.
- **Fallbacks** - an element that fails its checks, or throws, renders as a caption with a "View
  input" disclosure. The rest of the answer still renders.
- **Protocol adapters** - a `ChatUiAdapter` translates the UI payload of a protocol, such as
  OpenUI or A2UI, into a document. The protocol's UI then draws with Hoist components.
- **Answer renderers** - a `ChatUiAnswerRenderer` lays out each document its own way, and
  supplies the document tool.

The Toolbox Chat Kit tab has a page for most of these features. See
`client-app/src/desktop/tabs/chatkit/conversations/` in Toolbox, and start with `genUiDemo.ts`.

## Architecture

The key types, and what each is for:

| Type | Role |
|------|------|
| `ChatUiCatalog` | The set of components a model may show. It makes the tools and the prompt, and checks, parses and renders each answer. |
| `ChatUiComponentSpec` | Declares one component: its name, its description for the model, the schema of its props, and its `render`. |
| `ChatUiDocument` | One answer: a map of elements, each with a component, props and child ids. |
| `ChatUiTextFormat` | A grammar for UI in the answer text. |
| `ChatUiAdapter` | Translates a protocol's data part into a document. |
| `ChatUiAnswerRenderer` | Renders documents in place of the catalog. |
| `ChatArtifactRegistry` | The result sets of one chat, and the rows loaded for them. |
| `ChatDataSource` | Loads the rows of a result set from the app's server. The app writes it. |
| `ChatDataLoadModel` | Loads the rows behind one reference prop, by the load rule. |

One catalog can serve many chats. Each `ChatModel` has its own artifact registry, and the catalog
reads the registry of the chat it renders for.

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
the rest of the document arrives. In a complete document, every element runs the full checks,
whatever its own `isPartial` says.

An element sets `isLoading: true` while the data its props read is still loading. The component
gets it as `context.isLoading`, and can show that its data is loading rather than an empty result.
The OpenUI Lang format sets it for an element that reads a `Query()` with no result yet. Only code
that runs queries should set it. The catalog drops it from a document that the model writes through
the document tool, or that arrives in an `xh.chat.ui` data part. No card then waits for rows that
never come.

A document can have `state`: values that the user changes, with props that follow them. See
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
| Display tools | The same tools, registered by the server | The server, with an acknowledgment | A server-run loop. The kit renders from the call's input. |
| A text format | UI in the answer text, such as `<ui-grid data="sales" title="Q3"/>` for the tag format | No one, as the text is the answer | A server agent whose answer is markdown |
| UI document | The `show_ui` tool, or an `xh.chat.ui` data part | Either | Nested answers, and the target of protocol adapters |

With component tools, the model sees one small schema per component. The document tool takes a
union of every component, so use it for answers that nest.

A text format is a grammar for UI in the answer text. The catalog's `textFormats` default to the
tag format, `chatUiTagFormat()`, named `tags`. `parseText()` runs each format over the text as it
streams, and splits it into markdown and UI segments. A format returns a `component` segment for
one component, or a `document` segment for a nested answer. The catalog's `modes` take the name
of a format, such as `tags`, to explain its grammar to the model.

An `xh.chat.ui` data part renders as partial only while its reply streams and its document sets
`isPartial: true`. A complete document sent mid-reply renders complete at once. A document still
partial when its reply ends renders complete.

A component with `standalone: false` shows only inside a nested answer: a document, or the
program of a text format. The catalog gives it no tool and no tag of its own. The document tool
and the `document` prompt section keep it. The built-in stack is one such component.

### How a call becomes a component

1. The catalog turns each standalone spec into a `ChatToolSpec`. The tool's `parameters` is the
   props schema, and its `display` is `inline`.
2. The model calls the tool, `show_grid` for example, and streams the props as the tool input.
3. While the input streams, the tool's renderer checks the partial props. It skips the checks
   that more input could still satisfy. If the props could still become valid, it renders them as
   a one-element document, with `isPartial: true`.
4. Once the input is complete, the chat runs the tool. Its `execute` checks the props in full,
   then runs the spec's `validate`. Valid props return the spec's `result` to the model, or a
   default line that names the component. Invalid props throw an error that lists each problem.
5. The renderer draws the complete props with `isPartial: false`. A failed call draws no
   component. A call that has a result but invalid props renders a fallback, such as a call
   stored before the catalog changed.

### Inline display

A tool with `display: 'inline'` shows its rendered output as part of the reply, with no card around
it. The output is the progress, so the caption row under it shows a status only when there is one
to tell. Examples are "Rendering…" while the input streams, and a note for a call that failed, was
denied or was stopped.

A failed call shows a short message for the user, such as "Could not show the chart.". The error
text is written for the model, so it shows behind the "View input" toggle, with the input. Under a
component that rendered, the toggle appears on hover or focus.

A denied call renders no component. Neither does a call that waits for approval, unless its tool
sets `preview: true`.

### Each render is a model call

A catalog tool is a client tool, so a step that shows a component ends with its calls. The chat
then sends the results back to the model in a new step, for the model to go on writing. One step
can hold several calls. Each step that shows components costs:

- **Latency** - one more model call before the reply goes on.
- **A step** - one of the chat's `maxSteps`.
- **Tokens** - the props stay in the history, and every later step sends them again.

Keep row and point limits as low as the use allows. Raise `maxSteps` for a chat that shows
components in several steps of a reply. With `cacheControl` on, `AnthropicCodec` lets the provider
read the repeated history from its prompt cache. Tags and data by reference avoid most of this
cost. A tag needs no tool call, and a reference is only an id.

### Safety model

- The model can show only components the app put in the catalog, with props that pass the
  schema and `validate`. With `additionalProperties: false`, a prop the schema does not declare
  fails.
- The model writes data, never code that the kit runs in the browser. Tag attributes are read by the
  browser's XML parser from an escaped copy, never by a regular expression over the raw markup.
- A view over data uses a closed set of filter operators, and holds no expressions. OpenUI Lang
  has expressions of its own. See
  [The gate and its limits](./openui/README.md#the-gate-and-its-limits).
- Caps bound each answer: elements per document, levels of nesting, and items per inline array
  prop. See `ChatUiLimits`. Schema limits, such as `maxItems` and `maxLength`, bound each prop.
- Each action is checked before it runs. `openUrl` opens only `http` and `https` URLs that
  `urlAllowList` allows, and no URL by default. An action with `confirm` asks the user first.
- For data the model should not see, a component takes a reference in its props and loads the
  data itself.
- A `send` action shows exactly what it sends. The message shows in the chat as the user's own.
  Any structured context shows under it, and never goes inside its text. The kit caps the length of
  the text, and the number and length of the context values.
- `describeChatUiAction()` writes the tooltip for a button. It puts the text of a `send`, its
  context values and the URL of an `openUrl` in quotes, as JSON strings. A character the user could
  not see, such as a zero-width space, shows as its code. So text cannot hide, or pose as the words
  around it.
- A `state` action says what it does in its `summary`, which a button shows before the click.
  The state of the document holds the steps, so a model cannot write them.
- State and bindings hold functions, so only code sets them. The catalog drops both from a
  document read from JSON.
- Tag names, action names and data types are looked up as own properties only. A name such as
  `constructor` is unknown, never a member that every object inherits.
- Tags in fenced and inline code stay text. Tags in an indented code block render, so tell the
  model to fence code.

## Usage

### Add a catalog to a chat

Create the catalog once, for example on the model that owns the chat. Pass it to the `ChatModel`
as `catalog`, and pass its `instructions` to the model with the system prompt:

```typescript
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
        // Each step that shows components takes one of these.
        maxSteps: 16
    });
}
```

The built-in specs come from `@xh/hoist-chat-kit/desktop/cmp/genui`. See `ChatUiCatalogConfig` for
every option.

The chat adds the catalog's tools to its own, by its history mode:

- **`client`** - the component tools for the `tools` mode, and `show_ui` for the `document` mode.
  The browser runs them.
- **`server`** - the `displayTools`. The server registers the tools and answers their calls. The
  chat renders each call, and never sends these tools to the model.

A catalog tool must not share its name with an app tool. The `ChatModel` constructor throws if
one does. A catalog tool that the app also lists in `tools` is added once.

The catalog's `modes` set how the model delivers UI. They select the tools a client-mode chat
sends, and the default modes of `instructions`, `toPrompt()`, `toToolSchemas()` and `toExport()`:

```typescript
const catalog = new ChatUiCatalog({
    components,
    modes: ['tools', 'tags', 'document']
});

// For the system prompt, with the modes above and a rule of the app's own.
const prompt = catalog.toPrompt({rules: ['Show at most three components.']});
```

The chat also does the rest of the wiring:

- Each chat manages its own artifact registry, `chatModel.artifacts`, which the catalog reads by
  default. Give the chat a `dataSource` for rows not yet in the browser.
- The desktop message view renders UI in the text of a reply through the catalog's text formats,
  and data parts of type `xh.chat.ui` as documents.
- Copy, and the announcement of a finished reply, read the UI in its text as words, from
  `toCopyText()`. A host's `getCopyText` still wins for Copy.
- Each request carries `catalog.version`, as `ChatRunRequest.catalogVersion`.
- A reply that shows catalog UI records the catalog's version as `metadata.catalogVersion`. A
  stored reply renders through the catalog's `migrations` from that version.

### Write a component spec

A spec pairs a tight schema with a `render` that returns a Hoist component. This one shows the
detail of one position, by symbol:

```typescript
interface PositionCardProps {
    symbol: string;
    note?: string;
}

export const positionCardSpec: ChatUiComponentSpec<PositionCardProps> = {
    name: 'position',
    description:
        'The detail of one position in the book, by symbol. Use it when the user asks about a ' +
        'single holding.',
    props: {
        type: 'object',
        required: ['symbol'],
        additionalProperties: false,
        properties: {
            symbol: {
                type: 'string',
                pattern: '^[A-Z.]{1,8}$',
                maxLength: 8,
                description: 'Ticker symbol.'
            },
            note: {type: 'string', maxLength: 200, description: 'One line of context.'}
        }
    },
    validate: ({symbol}) =>
        XH.portfolioService.hasPosition(symbol) ? [] : [`symbol: no position in ${symbol}`],
    render: ({symbol, note}, {isPartial}) =>
        isPartial ? null : chatUiFrame({title: symbol, children: positionDetail({symbol, note})}),
    result: ({symbol}) => `Showed the position in ${symbol}.`,
    example: {symbol: 'NVDA', note: 'Largest detractor today.'}
};
```

The model calls this component as the tool `show_position`, or writes it as the tag
`<ui-position .../>`. `result` tells the model what the user sees.

`render` runs as a component of its own, so it may call React hooks, such as `useLocalModel()`
for a `GridModel` the component owns.

Give a small component that sits beside text, such as an icon, `compactFallback: true`. Its
fallback is then a small mark, with the caption on hover.

Toolbox has a full example, a liquidity ladder, in
`client-app/src/desktop/tabs/chatkit/conversations/liquidityLadder.ts`.

### Write a props schema

The catalog checks props with a subset of JSON Schema. See `ChatUiComponentSpec.props` for the
keywords it supports. The constructor throws for a schema it cannot check in full, and names each
keyword and where it sits. Put a rule that the subset cannot express in `validate`:

```typescript
props: {
    type: 'object',
    required: ['trades'],
    additionalProperties: false,
    properties: {
        trades: {
            type: 'array',
            minItems: 1,
            maxItems: 40,
            items: {
                type: 'object',
                required: ['id', 'side', 'quantity'],
                additionalProperties: false,
                properties: {
                    id: {type: 'string', maxLength: 20},
                    side: {type: 'string', enum: ['Buy', 'Sell']},
                    quantity: {type: 'integer', minimum: 1}
                }
            }
        }
    }
},
// The subset has no `uniqueItems`.
validate: ({trades}) =>
    uniqBy(trades, 'id').length < trades.length ? ['trades: ids must be unique'] : [],
```

- **Bound every array and every free-text string.** A schema with no `maxItems` or `maxLength`
  lets the model send as much as it likes, and every later step sends it again. Pass large data by
  reference.
- **Inline shared types.** Schema generators emit `$ref` and `$defs` for them, which the catalog
  refuses.
- **Describe each prop.** The model reads the `description` of each property.

Each problem is a message that starts with the path of the prop at fault, such as
`rows[3].value: expected number, got string`. In a document, the path starts at the element, as
in `elements.chart.props.rows[3].value`. Return problems from `validate` in the same form.

### Render props as they stream

While the props stream, `context.isPartial` is true and any prop may be missing or cut short. The
catalog has skipped each check that more input could still satisfy, `validate` included.

```typescript
render: ({title, positions}, {isPartial}) =>
    chatUiFrame({
        title,
        children: positions?.length
            ? // The last position may still be missing values.
              positionList({positions: isPartial ? initial(positions) : positions})
            : chatUiSkeleton(120)
    });
```

The rules for a component that streams well:

- Render what is there, or a placeholder. `chatUiSkeleton(height)` draws a pulsing one.
- Leave out the last item of an array while partial, as it may still be missing values.
- Build an expensive model only once the props it depends on are complete. A grid's columns, for
  example, are complete once its rows begin, if the schema lists the columns first. Load later
  props into the same model.
- Order the schema to suit. The generated instructions ask the model to write props in the order
  the schema lists them, so list the props a component needs first, first.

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
[Ask the user for input](../desktop/cmp/genui/README.md#ask-the-user-for-input).

### Write a container

The kit ships containers that stack, tab and group their children. See
[Lay out a nested answer](../desktop/cmp/genui/README.md#lay-out-a-nested-answer). Write a container
of your own for any other layout. A container lists its child lists in `slots`: `default` for its
`children`, and other names for named slots. It renders the children it receives:

```typescript
const groupSpec: ChatUiComponentSpec<{gap?: number}> = {
    name: 'group',
    description: 'A group of components, with an optional header over them.',
    props: {
        type: 'object',
        additionalProperties: false,
        properties: {gap: {type: 'integer', minimum: 0, maximum: 32}}
    },
    slots: ['default', 'header'],
    // A container shows only in a nested answer, so it needs no tool or tag of its own.
    standalone: false,
    render: ({gap = 8}, {children, slots}) =>
        vbox({style: {gap}, items: [...(slots.header ?? []), ...children]})
};
```

The model nests components with the `show_ui` tool, or a server sends a document as an
`xh.chat.ui` data part. A chat with a catalog renders that part.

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
list after the text counts. Each component gets them as `context.sources`. With the chat panel's
`citationMarkers` on, markers in the built-in markdown component and the callout's text cite them.
See [Citation markers](../cmp/markdown/README.md#citation-markers) for which source a number cites.
The marker's card shows the source's `snippet` and its `metadata.meta` line.

- **Only a complete, valid element lists sources.** While the reply streams, a marker waits as a
  muted chip until its list is complete, then turns into a citation. A list that renders as a
  fallback, such as one with an entry its schema rejects, lists none. A marker that cites no
  source once the reply ends shows as written.
- **The sources come from props.** Read data the props do not hold from the context's `host`, the
  conversation that shows the document, such as an earlier tool result in `host.messages`. Do not
  rely on `chatModel`, which is null in a saved conversation that the app shows through a
  `ChatTranscript` of its own.
- **A document cites its own lists.** A list in another document of the same reply does not
  count, so set `standalone: false` on the list's spec. The reply's own sources list shows only its
  source parts.
- **Source parts win.** In a reply that has source parts, markers cite those, so that all of its
  markers share one set of numbers.

### Keep a component out of the prompt

An app that replaces a component may still hold replies that use the old one. Set
`sendToModel: false` on the old spec. Those replies keep rendering, and the model learns only of
the others:

```typescript
const catalog = new ChatUiCatalog({
    components: [kpiStripSpec, {...oldKpisSpec, sendToModel: false}],
    modes: ['tools', 'tags']
});
```

No prompt, tool schema, document tool or example names the component. The catalog still parses,
checks and renders it, in a tool call, a tag, a document or an OpenUI program.

- **Its tool stays, with `sendToModel: false`.** A client-mode chat adds the tool, so that a
  stored `show_<name>` call renders, but never sends it. `toToolSchemas()` leaves it out.
- **Stored replies stay in the history.** As with a tool's `sendToModel`, the flag covers the spec
  only. The model still sees a past reply that used the component.
- **One component must reach the model.** The catalog throws if every component sets
  `sendToModel: false`. The OpenUI root must reach the model too.
- **OpenUI reads it as it reads an alias.** The format's `schema` defines it, and slots accept it,
  but no signature or example shows it. An alias may name it. See
  [Read old names with aliases](./openui/README.md#read-old-names-with-aliases).

### Read tags in a markdown answer

A server agent can place components in its answer text, where they belong. The desktop message
view renders the UI in each reply of a chat with a catalog. A custom text renderer splits a text
part with `parseText()`, which runs the catalog's text formats, and renders each segment:

```typescript
const segments = catalog.parseText(part.text, {
    isStreaming: part.state === 'streaming',
    messageId,
    partId: part.id
});

return fragment(
    segments.map((segment, idx) =>
        segment.type === 'markdown'
            ? chatMarkdown({key: idx, content: segment.text})
            : fragment({
                  key: idx,
                  children: catalog.renderSegment(segment, {chatModel, messageId, part})
              })
    )
);
```

The grammar is a self-closing tag: `<ui-NAME prop="text" prop='JSON'/>`. Text that starts with
`[` or `{` parses as JSON, and so does a number or boolean for a prop that takes no text. Every
value is checked against the props schema.

- While the text streams, a tag cut off at the end becomes a placeholder segment, and renders as
  "Building chart…".
- An unknown tag name, invalid props, or broken markup becomes a fallback segment.
- Tags in fenced or inline code, and tags escaped with a backslash, stay markdown.

Set `tagPrefix` to change the `ui-` prefix. `parseTags()` runs the tag format alone, whatever the
catalog's `textFormats`. `toPrompt({modes: ['tags']})` explains the grammar to the model, and lists
each standalone component with its props.

`toCopyText(segments)` turns parsed text into plain words, to copy or to read aloud. Each
component, and each element of a document, becomes a line: its spec's `result()`, or
`Showed <name>.`. A blank result adds no line. Text with no UI comes back unchanged.

### Add a text format

A `ChatUiTextFormat` teaches the catalog another grammar for UI in the answer text, such as a
model-written UI language. It has a `name`, a `parse()` that splits text into segments, and a
`toPrompt()` that explains the grammar to the model. This one reads a fenced `ui` block that holds
a document as JSON:

```typescript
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
    toPrompt: ({catalog}) => {
        const names = catalog.components.filter(it => it.sendToModel !== false).map(it => it.name);
        return (
            'For a nested answer, write a ```ui fenced block that holds a document as JSON. ' +
            `Components: ${names.join(', ')}.`
        );
    }
};

function toSegment(source: string, json: string): ChatUiTextSegment {
    try {
        const document = JSON.parse(json);
        // The model runs no queries, so it must not say that an element is loading.
        Object.values<ChatUiElement>(document.elements).forEach(it => delete it.isLoading);
        return {type: 'document', document, isPartial: false, source};
    } catch (e) {
        const errors = [(e as Error).message];
        return {type: 'fallback', component: null, name: 'ui', props: null, errors, source};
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
- **Drop `isLoading` from a document the model wrote.** Only a format that runs queries sets it.
- **Leave hidden components out of the prompt.** `toPrompt()` must not name a component with
  `sendToModel: false`.
- **Give equal elements for equal sources.** The catalog reuses the component segment of an
  earlier parse with the same format and `source`, so the component keeps its props object as the
  text streams.
- **Keep state per part, if you must.** Key it by the `messageId`, `partId` and `index` of the
  `ChatUiFormatContext`. Either id can be null, for example for text outside a chat, so a parser
  must not rely on them.
- **Set a `version` when options change the format.** The catalog's `version` covers it.

A format's optional `toExport()` adds its own entry to the catalog's `toExport().formats`, for a
server.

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
default. See [`/genui/openui/`](./openui/README.md) for the install, the prompt and every option.

### Answer with a custom renderer

A catalog renders a document element by element. Pass a `ChatUiAnswerRenderer` as `answers` to
render each document another way, such as a board of the app's own tiles. The renderer also
supplies the document tool that goes with it. It can keep the catalog's own tool, wrap it, or give
`show_ui` a schema of its own.

This one draws each child of the root in a tile, with the catalog's components:

```typescript
const boardRenderer: ChatUiAnswerRenderer = {
    documentTool: (catalog, defaultTool) => ({
        ...defaultTool,
        description: `${defaultTool.description}\n\nEach child of the root shows as a tile.`
    }),
    renderDocument: (catalog, doc, context) =>
        board((doc.elements[doc.root]?.children ?? []).map(id => renderTile(catalog, doc, id, context)))
};

function renderTile(
    catalog: ChatUiCatalog,
    doc: ChatUiDocument,
    id: string,
    context: ChatUiDocumentContext
): ReactNode {
    const element = doc.elements[id];
    if (!element) {
        return context.isPartial
            ? catalog.renderPlaceholder(null, id)
            : catalog.renderElementFallback(id, {}, context, id);
    }

    const isPartial = context.isPartial && element.isPartial !== false;
    if (catalog.elementProblems(id, element, isPartial).length) {
        return catalog.renderElementFallback(id, {element}, context, id);
    }

    const spec = catalog.getComponent(element.component);
    if (!spec) return catalog.renderPlaceholder(null, id);
    return tile({
        key: id,
        item: catalog.renderComponent(
            spec,
            {...element, id},
            {...context, isPartial},
            {children: [], slots: {}}
        )
    });
}

const catalog = new ChatUiCatalog({components, answers: boardRenderer, modes: ['document']});
```

The catalog migrates and repairs each document, and checks its structure, before it calls
`renderDocument()`. A document that fails that check shows the catalog's fallback, and never
reaches the renderer.

`captionItems()` is optional. It puts the same items, such as a button that acts on the answer,
under every answer in a reply:

- **A tool call** - the items show in the caption row of the call, once it has its output. They
  apply to the component tools and to the document tool, unless `documentTool()` returns a tool with
  its own `captionItems`.
- **UI in the text** - the desktop message list draws a row of them under each component or
  document of a text part, on hover or focus. UI still streaming gets no row. Neither does an
  answer that renders as one fallback.

The items follow the observables that the function reads. A Hoist button in either row takes the
look of the call's View input toggle.

Other methods of the catalog help a renderer that acts on its answers:

- `documentsOf(message)` lists the documents in a reply, in order.
- `artifactsOf(chatModel)` returns the artifact registry of a chat.
- `callBudgetOf(chatModel)` returns a `ChatUiCallBudget`, which bounds the tool calls that the
  chat's UI starts. Call `take(maxPerMinute)` before each data load, and skip the load if it
  returns false. OpenUI Lang programs draw on the same budget.

A renderer that treats a kit component in its own way, such as a grid, can read
`ChatUiComponentSpec.kitComponent`. An app can give a kit component another name, so do not go by
the name. Not every kit spec sets it.

### Show data by reference

A server tool stores its result and returns an artifact: an id, the columns, the total row count,
and perhaps the first rows. The model names the artifact in a reference prop, and never copies
the rows. The component loads the rows it shows, from the browser or from the app's data source.

The built-in table and charts take data this way, and need no spec of their own. See
[Show a table by reference](../desktop/cmp/genui/README.md#show-a-table-by-reference).

Each `ChatModel` keeps the artifacts of its thread in `chatModel.artifacts`. The chat adds them
as they arrive:

- An `xh.chat.artifact` event, with the artifact as its value.
- A backend tool result with `metadata.artifacts`, a list of artifacts.
- A client tool that returns `chatToolResult(output, {artifacts})`.
- Stored messages, which keep the artifacts of each reply in `metadata.artifacts`.

`clear()` and `loadMessages()` empty the registry. Give each version of a result its own id. An
artifact added again under the same id replaces the old one, and changes what every earlier reply
that names it shows. An equal artifact added again changes nothing.

A client tool tells the model the id of each artifact it returns, and the views it allows. See
[Tell the model what a result allows](#tell-the-model-what-a-result-allows):

```typescript
execute: async ({query}, {chatModel}) => {
    const {id, columns, rows, totalRows} = await runQueryAsync(query),
        artifact: ChatArtifact = {id, columns, rows: rows.slice(0, 200), totalRows},
        text = describeArtifact(artifact, {
            dataSource: chatModel.artifacts.dataSource,
            maxRows: ChatUiGrid.defaults.maxRows
        });
    return chatToolResult(text, {artifacts: [artifact]});
}
```

Toolbox shows each way a grid and a chart load, in
`client-app/src/desktop/tabs/chatkit/conversations/dataByReferenceDemo.ts`.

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
                    params: {
                        artifactId,
                        columns: columns.join(','),
                        offset,
                        limit,
                        sortBy: sortBy.join(',')
                    },
                    fetchOpts: {signal}
                })
            )
    }
});
```

The source must keep to this contract. The registry checks the columns and the row count of each
response, and fails a load that breaks it:

- **Columns.** Return every column the request names, and list them in `columns`. The registry
  drops any other column.
- **Rows.** Return exactly `limit` rows. The registry never asks past the artifact's `totalRows`,
  so any other count means that the result has changed. The frame's own `totalRows` is ignored.
- **Whole results.** A load of a whole result is one request. The source may split it for its
  backend.
- **Sort.** Set `sorts: true` only if the source applies `sortBy`, Hoist sorter strings such as
  `pnl|desc`, first sorter first. Sort by `asc` or `desc` only. Put empty values last in both
  directions. Break ties by the result's own order, so that pages never repeat or skip a row.
- **Abort.** Pass `signal` on. It aborts once no component still wants the rows.

Without `sorts`, the registry never sends a sort, and a large result cannot take one. A source
and the browser can order text differently, by collation and case. A sorted preview from the
source and the same view sorted in the full grid can then disagree on a text column.

Send whole results in column form, and convert them with `fromColumnar()`. Row JSON repeats each
column name in every row. The full grid loads every column, so a wide result costs more. An app
can lower `ChatUiGrid.defaults.maxRows`.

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
    loadAsync: async ({artifact, columns, offset, limit, sortBy, signal}) => {
        const {version} = artifact.metadata;
        return fromColumnar(
            await fetchRowsAsync({version, columns, offset, limit, sortBy, signal})
        );
    },
    resolveAsync: async ({ref, message, signal}) => {
        const result = await findResultAsync(ref, message.metadata.runId, signal);
        if (!result) return null;
        const {columns, totalRows, version} = result;
        return {id: ref, columns, totalRows, metadata: {version}};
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
  reference show their own rows, even under one id. Resolved artifacts never meet announced ones.
- **Loads.** A resolved artifact then loads as an announced one does. Each request carries the
  artifact in `artifact`, with the `metadata` the source set.
- **The message.** `resolveAsync()` gets the message that holds the reference. Pin a version by
  what the server wrote on it, such as a run id in `metadata`. The kit gives a message its id in
  the browser, so the id survives a reload only if the app's store saves it.
- **Announced first.** A reference that names an announced artifact loads it, with no resolve.
- **No correction.** The check at a tool's `execute` needs the artifact, which does not exist
  while the reply streams. A view that does not fit the result reaches the user, with the reason,
  and not the model. Give the model the columns and the row count in the tool's result where it
  can.

`clear()` and `loadMessages()` of another thread forget resolved references, so a reopened thread
resolves each one again as it shows. A reload of the same thread keeps those of the messages it
still holds, if their status has not changed. That needs a store that saves the kit's message ids.

#### Inline rows

Inline data suits small components, such as stat card strips and record cards, under schema
`maxItems`. The catalog also caps every array prop at `limits.maxInlineRows`. A prop that must
take more rows inline, such as the points of a time series from an OpenUI `Query()`, sets a cap of
its own in `rowProps`:

```typescript
rowProps: [{name: 'rows', maxInlineRows: 5000}]
```

A cap in `rowProps` is for rows that arrive from a data query at run time. How far it applies
depends on the delivery mode:

- **OpenUI Lang.** A program's rows can come from a `Query()`, so the prop's own cap applies in
  full. The OpenUI Lang prompt states each such cap.
- **Tools, documents and tags.** The model writes the rows out itself, so the cap is the lesser of
  the prop's cap and `limits.maxInlineRows`. The prompt states the catalog's cap. Do not state a
  larger one in the prop's schema.

A call over the cap fails with the prop's path and its cap, as in `rows: expected at most 500 items
inline, got 520`. The message tells the model to pass large data by reference. `validate()` and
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
        properties: {
            data: {type: 'string', maxLength: 64},
            ...chatDataViewProperties({maxTop: 5_000})
        }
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
states, such as `load.refusal` for a refused view. See `ChatDataLoadState` for each state.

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

`ChatDataLoadOptions` sets which columns to load and what to keep. With `hold`, the model keeps
the rows as loaded in `loaded`, so a full grid can clear the model's filter. Without it, the model
keeps only what it shows, and releases the rest at once. The defaults for the size of a preview
and of a page do not follow `ChatUiGrid.defaults`. A component that should follow the app's grid
settings passes them.

For a large result in a `fullGrid`, the model can page. Call `loadNextAsync()` for the next page,
and `setSortBy()` to load again from the first row in another sort.

#### The load rule

`planLoad(view, artifact, {source, maxRows, consumer})` decides every load. It is a pure function,
and returns a `ChatLoadPlan`. The views a result allows follow from its size and its source:

| Result | Views that show |
|--------|-----------------|
| All rows inline | Any view. A chart over its row limit also needs a top within the limit. |
| Within the row limit, with a data source | Any view |
| Over the limit, from a source that sorts | A sort, and a top up to the limit. No filter. A chart needs the top. |
| Over the limit, from a source that cannot sort | A top up to the limit, in the result's own order. No sort or filter. |
| Some rows inline, no data source | A top within the inline rows, in the result's own order. No sort or filter. |

The plan refuses a view that its row of the table does not allow. With no view:

- A grid card previews the first rows it can get.
- A full grid shows a result within the limit whole. Over the limit, it pages through rows up to
  the limit from a source that sorts, and is refused from any other.
- A chart shows a result within the limit whole, and is refused over it.
- With no data source, a full grid and a chart are refused unless every row is inline.

A refused plan carries the kit's words in `reason`, and a `ChatLoadReasonCode` in `reasonCode`, so
that a component can word its own message. A load's refused plan is in `load.plan`.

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
`isStale` when its artifact changes: plan again, and take another lease.

#### Tell the model what a result allows

The model learns [the load rule](#the-load-rule) three ways:

- **The specs state it.** The built-in table and chart specs by reference put the rule in their
  description, with the limit filled in. It travels with the prompt and the catalog's export, so a
  server agent gets it with no code. Before you build the catalog, set
  `ChatUiGrid.defaults.maxRows`, `ChatUiChart.defaults.maxRows` and
  `ChatKit.defaults.sourceSorts`. A spec's own `sourceSorts` option overrides the default for that
  spec.
- **A client tool states it per result.** `describeArtifact()` writes the line a tool returns: the
  id, the row count, the columns, and the views the result allows. The line covers one
  consumer's limit. An app that offers charts too should return a line for each consumer, or
  pass the lower limit. A server tool states the row count and the columns, which it knows.
- **The call is checked.** At `execute`, a component or document tool call that names an artifact
  in the chat's registry is checked for unknown columns, and against `planLoad()` for the consumer
  its spec declares. A view that cannot show fails the call with the reason, and the model can
  correct it.

The check has limits:

- It reads the view only from props whose schemas came from `chatDataViewProperties()` or
  `chatChartViewProperties()`. A component's own prop of the same name is not misread.
- The built-in grid declares `previewGrid`, so a card that previews but cannot expand is still a
  valid answer.
- It skips a reference to an artifact that is not in the registry.
- Text formats and server mode have no such check, so the user sees the reason in place of the
  data.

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

See `ChatDataFilterOp` for the filter operators. A value converts to its column's type, so `"2024"`
matches 2024. A view never changes a value. A column of the view takes a `format` of its type, and
a chart view takes one number `format` for its values. See
[Format numbers and dates](#format-numbers-and-dates).

A view that names an unknown column throws. Check it first with `findDataViewProblems()`, and word
its problems for the user and the model with `describeDataViewProblems()`.

To offer the grammar to the model, merge `chatDataViewProperties()` or `chatChartViewProperties()`
into a component's props schema. Call them as you build the spec, after the app registers its
format presets. Pass `maxTop`, the most rows your component loads, so that the model may write any
`top` the component can show, and no larger one.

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

Give a format prop of your own component the schema of `chatUiFormatSchema()`. Pass a `type` of
`number` or `date` to offer the names of that type only, and `description` to describe the prop:

```typescript
properties: {
    pnl: {type: 'number'},
    format: chatUiFormatSchema({type: 'number', description: 'Format of the P&L.'})
}
```

The schema is what the model reads, so it stays short. It lists the names of the type and only a
few options. Validation stays Hoist's. For a complete prop, the catalog checks the value with
`Formats.validate()` and the type of the schema, in place of the schema. So any valid Hoist
reference of the type passes, such as one with `zeroPad`. While the prop streams, any name or
object passes, as a name or an option may be cut short.

The catalog knows the schema by the object that `chatUiFormatSchema()` returned. Place that object
in the props schema as is. A copy of it, such as `{...chatUiFormatSchema(), description}`, is plain
JSON Schema to the catalog.

**Presets.** An app registers its own formats with `Formats.register()`, such as a `pnl` preset.
The schema lists every preset of its type that is registered when it is built, so register presets
before you build the catalog and its component specs. The catalog's `version` changes when the
list of presets changes. Describe each preset in the catalog's `instructions`, as the schema
gives only its name.

```typescript
Formats.register({name: 'pnl', base: 'number', precision: 0, ledger: true, colorSpec: true});

const catalog = new ChatUiCatalog({
    components: [chatUiGridSpec(), chatUiStatCardStripSpec()],
    instructions: 'Show P&L with the pnl format.'
});
```

In `render`, format a value with `fmtChatUiValue()`, as the kit's components do. It shows an empty
value as an empty string. It shows a value plainly while its format still streams in, or if the
format does not fit the value. Pass `output: 'text'` for a tooltip, an export or a result for the
model:

```typescript
render: ({pnl, format}) => span(fmtChatUiValue(pnl, format)),
result: ({pnl, format}) => `Showed a P&L of ${fmtChatUiValue(pnl, format, {output: 'text'})}.`
```

See `ChatUiValueFormatOptions` for the rest, such as `compact` for large values.

### Run actions

A component that offers buttons takes typed actions in its props, with `chatUiActionSchema()` in
its schema:

```typescript
properties: {
    actions: {
        type: 'array',
        maxItems: 4,
        items: chatUiActionSchema({types: ['send', 'navigate'], requireLabel: true})
    }
}
```

It runs them with `context.runActionAsync()`:

```typescript
render: ({actions = []}, context) =>
    hbox(
        actions.map((action, idx) =>
            button({
                key: idx,
                text: action.label,
                tooltip: describeChatUiAction(action),
                disabled: context.isPartial,
                onClick: () => context.runActionAsync(action).catchDefault()
            })
        )
    );
```

| Type | Does |
|------|------|
| `send` | Sends `text` as the user's message, with a flat `context` of a few short values on its `metadata.context`. Does nothing while the chat is busy. |
| `openUrl` | Opens `url` in another tab, if `urlAllowList` allows it. |
| `navigate` | Routes the app to `route`, with `params`, through `XH.navigate()`. |
| `callTool` | Runs a client tool of the chat with `input`, once the input passes the tool's schema. Refused while the chat is busy. The call is not part of the history. |
| `app` | Runs the handler in the catalog's `actionHandlers` for `name`, with `params`. |
| `state` | Runs steps on the state of the document, such as setting a value. See [Give a document state](#give-a-document-state). |

- **Confirmation.** An action may add a `confirm: {title, message}`. The catalog then asks the user
  with `XH.confirm()` first, and does nothing if they cancel. A `callTool` action for a tool with
  `needsApproval` asks first too, with the tool's `approvalPrompt`.
- **Tools that only the model may call.** Set `allowActions: false` on the tool, and `callTool`
  refuses it. Do so where a button's own wording could misstate what the user approves.
- **Tool schemas.** `callTool` refuses a tool whose schema uses keywords the catalog cannot check.
- **Lists without a `ChatModel`.** `send` and `callTool` need the render context's `chatModel`,
  which is null in a message list over a host that is not a `ChatModel`.
  `isChatUiMessagingAction()` tells a component which actions to hide there.
- **State actions.** `chatUiActionSchema()` allows one only where `types` lists `state`.

`runActionAsync()` rejects an action that fails its checks. Treat every payload as untrusted, also
in an `app` handler.

### Export the catalog for a server

A server that runs the tool loop registers the catalog's tools and prompt itself. It must not take a
prompt from the browser. Write the export to a file as part of the build, for the server to load.

The catalog's components import Hoist, which needs the app's compiler settings and a browser-like
environment. A plain Node script cannot load them. A Vitest spec can, with `configureVitest()`
from `@xh/hoist-dev-utils`:

```typescript
// client-app/src/chat/catalogExport.spec.ts
import {writeFileSync} from 'node:fs';
import {expect, it} from 'vitest';
import {catalog} from './catalog';

it('exports the chat catalog for the server', () => {
    const json = catalog.toExport({modes: ['tools', 'tags', 'document']});
    expect(json.tools).not.toHaveLength(0);
    writeFileSync('../grails-app/conf/chatCatalog.json', JSON.stringify(json, null, 2));
});
```

The path is relative to the folder that runs Vitest, `client-app` here. Each test run writes the
file again, so a catalog change shows as a change to a file in the repo. Set format presets,
`ChatKit.defaults` and the kit's component defaults in the module that builds the catalog. The
export then matches the catalog in the browser. For the parts of the export, see
`ChatUiCatalog.toExport()`.

In the browser, give the server-mode `ChatModel` the same catalog. The chat adds the catalog's
`displayTools`, which render each call as the client tools do.

The browser sends only `catalog.version`. `AgUiCodec` sends it in `forwardedProps`, with the
turn's ids. The server compares it with the version in its export to detect drift. See
`ChatUiCatalog.version` for what the hash covers. Render functions do not count.

A document keeps the `catalogVersion` it was written against. The catalog's `migrations` upgrade a
stored document from an older version.

### Adapt a protocol's UI payload

A `ChatUiAdapter` translates a protocol's payload into a `ChatUiDocument`. The payload arrives in
a data part: an AG-UI `ACTIVITY_SNAPSHOT` event, or an `xh.chat.data` event, with the adapter's
`dataType`. Register the adapters as the chat's data renderers:

```typescript
// A payload of the shape {root, components: [{id, type: 'Column' | 'Stat', ...}]}.
const reportAdapter: ChatUiAdapter = {
    dataType: 'report-ui',
    translate: (payload, {isPartial}) => ({
        root: payload.root,
        elements: Object.fromEntries(payload.components.map(it => [it.id, toElement(it)])),
        isPartial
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

The context's `isPartial` is true while the reply that holds the data part still streams. A
protocol that sends a growing document gets each snapshot in turn. Return the part that has
arrived, and set the document's `isPartial` from the context. The catalog renders the result as
partial only while the document says so, with a placeholder for each element still to come. A
`translate()` that throws renders a placeholder while the reply streams, and a fallback once it
ends.

An adapter for a payload that the model writes must not copy an `isLoading` flag from it.

`createDataRenderers()` also returns the renderer for documents sent as they are, with the
`dataType` `xh.chat.ui`. A chat with a catalog adds that renderer itself. For a list of messages
with no `ChatModel`, pass the renderers in the `dataRenderers` of its `ChatTranscript`.

### Give a document state

A protocol with a data model, such as OpenUI Lang with its `$variables`, needs props that follow
what the user does. A format or an adapter gives its document a `state`: a `ChatUiStateSpec` that
creates the state, and resolves the document for it.

```typescript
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

- It calls `create()` once, when the document first renders. A reply that streams gives another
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

Toolbox has a trade ticket with state and actions, in
`client-app/src/desktop/tabs/chatkit/conversations/tradeTicket.ts`.

## Extension Points

- **Your own components** - write a `ChatUiComponentSpec` for any Hoist component. See
  [Write a component spec](#write-a-component-spec). The built-in `chatUiFrame()`,
  `fmtChatUiValue()` and `chatUiFormatSchema()` give your components the same look and formats as
  the built-in ones.
- **The built-in components** - each comes from a spec factory, with options for names,
  descriptions and limits. See [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md).
- **Text formats** - implement `ChatUiTextFormat` for a grammar of UI in the answer text. See
  [Add a text format](#add-a-text-format).
- **Instructions and rules** - pass `instructions` to say which component suits which question,
  and `rules` to `toPrompt()` to add to its list of rules. See
  [Add a catalog to a chat](#add-a-catalog-to-a-chat).
- **Fallbacks and placeholders** - pass `fallback` and `placeholder` to the catalog to draw them
  with the app's own components. A custom `fallback` can call `chatUiFallback()` for the cases it
  does not handle.
- **App actions** - register `actionHandlers`, and allow `app` actions in a component's schema. See
  [Run actions](#run-actions).
- **Data sources** - implement `ChatDataSource` to load rows from the app's server. See
  [Give the chat a data source](#give-the-chat-a-data-source).
- **Adapters** - implement `ChatUiAdapter` for a protocol. See
  [Adapt a protocol's UI payload](#adapt-a-protocols-ui-payload).
- **Answer renderers** - implement `ChatUiAnswerRenderer` to lay out documents your own way. See
  [Answer with a custom renderer](#answer-with-a-custom-renderer).
- **State** - give a document a `ChatUiStateSpec`, for a protocol with a data model. See
  [Give a document state](#give-a-document-state). List `stateProps` on a component that the user
  changes. See [Write a component the user changes](#write-a-component-the-user-changes).

## Common Pitfalls

### Leaving the instructions out of the system prompt

The tool descriptions alone do not hold the catalog's rules, such as when to prefer a component
over text, and what to do after an error. Add `catalog.instructions`, or `toPrompt()` for other
modes, to the system prompt.

### Reading props as if they were complete

While `isPartial` is true, any prop may be missing. See
[Render props as they stream](#render-props-as-they-stream).

```typescript
// ✅ Do: Wait for the props a model depends on
render: ({rows}, {isPartial}) => (isPartial ? chatUiSkeleton(120) : myGrid({rows}));

// ❌ Don't: Index into props that may not exist yet
render: ({rows}) => myGrid({firstSymbol: rows[0].symbol, rows});
```

### Rendering a load as if it were ready

The `frame` of a load is null until its first rows are ready.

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
list keeps every reply mounted. The `fullGrid` consumer holds its rows by default. Keep `hold` off
for a card, or keep its `maxRows` small. Open a large result in the side panel, which releases its
rows when it closes.

### Trusting the value of a state prop

The catalog does not check a bound prop against the schema, as the user writes its value. The
state can hold any value: a program can declare a default of the wrong type.

```typescript
// ✅ Do: Show a value only if it is of the right type
render: ({value}, {setProp}) =>
    numberInput({value: isFinite(value) ? value : null, onCommit: v => setProp('value', v)});

// ❌ Don't: Pass the value on as if the schema had checked it
render: ({value}, {setProp}) => numberInput({value, onCommit: v => setProp('value', v)});
```

### Changing state while a document resolves

`resolve()` runs as a component renders. A change to an observable there renders the document
again while it renders. Read state in `resolve()`, and change it in a binding's `set()`, in
`runActionAsync()`, or in the state's own reactions.

### Too few steps

Each step that shows components takes one of the chat's `maxSteps`, as does each step that calls an
app tool. A model that shows its components one at a time uses a step for each. Raise `maxSteps` to
suit.

### Trusting an action payload

The model writes every action, and a prompt injection can steer what it writes. Do not run an
action's payload outside `runActionAsync()`. In an `app` handler, check the params as you would
check user input.

### Expecting a tool or tag for a component that is not standalone

A component with `standalone: false`, such as the built-in stack, has no tool and no tag. A tag
that names one renders as a fallback, with the error `'<name>' shows only inside a document`. Add
the `document` mode, or a text format whose program nests components, so the model can show it.

### Sending the prompt from the browser

A server that takes its prompt from the browser lets any user rewrite it. Load the exported
prompt on the server, and send only `catalog.version` from the browser.

## Related Packages

- [`/genui/openui/`](./openui/README.md) - the OpenUI Lang format and adapter
- [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md) - the built-in components, and the frame
  for your own
- [`/core/`](../core/README.md) - `ChatModel`, `ChatToolSpec` and data renderers
- [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md) - the chat components that display tool
  calls, including inline ones
- [Protocols](../docs/protocols.md) - how A2UI, OpenUI and MCP Apps relate to the catalog
- hoist-react `/cmp/grid/` and `/cmp/chart/` - the Hoist components that the grid and chart wrap
