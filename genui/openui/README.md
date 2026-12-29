# OpenUI Lang

> **Experimental.** The APIs of this package can change in a minor release.

| Section | Description |
|---------|-------------|
| [Overview](#overview) | What the format does, and when to use it |
| [Architecture](#architecture) | Catalog to library to parser to document, what lang-core does, state, actions, the gate and its limits, inline mode, streaming, the pin on lang-core |
| [Usage](#usage) | Set the format up, then the prompt, state and forms, queries, the export, names and aliases, slots, data parts and examples |
| [Extension Points](#extension-points) | Names, slots, prompt text, and formats of your own |
| [Common Pitfalls](#common-pitfalls) | Mistakes that compile but misbehave |
| [Related Packages](#related-packages) | The catalog, the built-in components, and the protocols doc |

## Overview

The `/genui/openui/` package lets a model write UI in OpenUI Lang, the streaming UI language of
Thesys OpenUI. The kit renders it with the app's own catalog components. A program streams in as
reply text or in a data part. The kit parses it as it arrives, turns it into a
`ChatUiDocument`, and renders each element once its statement completes.

```
root = Stack([lead, rev, mar], "column", "medium")
lead = Markdown("Q3 at a glance.")
rev = StatCardStrip([{label: "Revenue", value: 1250000}])
mar = StatCardStrip([{label: "Margin", value: 0.184}])
```

Each statement assigns a component call to a name. The root statement holds the rest by name.
Arguments are positional, in the order of the component's signature. A container takes its
children first, as in OpenUI's own components.

Import from `@xh/hoist-chat-kit/genui/openui`. The package needs the optional peer dependency
`@openuidev/lang-core`. Apps that never import the package never load it.

Key features:

- **One catalog** - the format reads OpenUI Lang into the same `ChatUiCatalog` that serves tools,
  tags and documents. The catalog keeps its schemas, checks, actions, data by reference and
  rendering.
- **Streaming per element** - each element renders, and passes its full checks, as soon as its
  statement completes.
- **Prose around UI** - in inline mode, the default, fenced programs render in place and the text
  around them stays markdown.
- **A prompt from the catalog** - lang-core writes the grammar. The kit writes each section that
  names components, with examples from the catalog. A server can load the prompt, or the library
  schema, from the catalog's export.
- **Two ways in** - `openUiLangFormat()` reads programs from reply text. `openUiLangAdapter()`
  reads one from a data part.
- **Fallbacks** - a statement that cannot render shows as a fallback with the parser's errors.
  The rest of the program still renders.
- **State, on request** - with `bindings`, a program has `$variables` that inputs write and
  expressions read, and buttons that run `@Set` and `@Reset`.
- **Live data, for tools the app lists** - `Query()` reads through the chat's tools, and only
  those named in `queryTools`. A program cannot change data.

Use this format when a backend, prompt or eval set already speaks OpenUI Lang. For a new app,
component tools or tags need no extra dependency. See
[Delivery modes](../README.md#delivery-modes).

## Architecture

```
ChatUiCatalog
└── textFormats: [openUiLangFormat({root})]
    ├── toOpenUiLibrary()          # Catalog -> OpenUI library: JSON Schema and signatures
    ├── parse()                    # Text -> markdown and document segments, as it streams
    │   ├── parseOpenUiProgram()   # The gate, then lang-core: program -> element tree
    │   ├── openUiToDocument()     # Element tree -> ChatUiDocument
    │   │   └── openUiToAction()   # Action expression -> ChatUiAction
    │   └── document.state         # With state: lang-core's store, evaluator and query manager
    ├── toPrompt()                 # lang-core's grammar, the kit's sections and rules
    └── toExport()                 # The library and the prompt, for a server
```

The format works in four steps:

1. **Catalog to library.** `toOpenUiLibrary()` gives each component a JSON Schema definition, a
   signature and a description. A component's arguments are its `default` slot as `children`,
   then its props in the order of its props schema, then its named slots. A slot is an array of
   the components it accepts.
2. **Library to parser.** The gate checks the program - see
   [The gate and its limits](#the-gate-and-its-limits). lang-core's parser then reads it against
   the library schema, and returns an element tree with a statement id per element.
3. **Parser to document.** `openUiToDocument()` turns the tree into a `ChatUiDocument`. Each
   statement becomes the element of its id. An inline call becomes an element with an id from its
   parent and position, such as `root.children[2]`. Action expressions become `ChatUiAction`
   values - see [Actions](#actions).
4. **Document to components.** The catalog repairs, checks and renders the document, as it does
   any other.

A signature types a prop by its schema:

- A prop typed with `chatUiActionSchema()` takes an OpenUI action expression. The signature lists
  the steps that the schema accepts, such as `@ToAssistant`, or `@ToAssistant[]` for a list. A
  prop that takes every step on offer is an `ActionExpression`.
- A prop typed with `chatUiFormatSchema()` shows a type name: `NumberFormat`, `DateFormat`, or
  `Format` for either. The prompt defines each name in use once, ahead of the signatures.
- A number with bounds shows its range, such as `number(0.1..10)` or `number(>=1)`.
- An object nested deeply inside a prop shows as `object`, with no fields.

The description of a component ends with a `Props:` line of guidance, taken from the first line
of each prop description.

### What lang-core does here

`@openuidev/lang-core` is the headless core of OpenUI. The kit uses its tokenizer and parser, its
prompt generator, and the store, evaluator and query manager that run a program with state. The
kit has no evaluator of its own. It does not use `@openuidev/react-lang` or the Zod library
helpers, as it builds the library from the catalog as plain JSON Schema. So the app writes no Zod
schemas.

By default the kit runs none of OpenUI state. `bindings` is the one switch for lang-core's
evaluator:

| Part of OpenUI Lang | Runs with |
|---------------------|-----------|
| `$variables`, expressions on them, `@Set`, `@Reset` | `bindings` |
| Built-in functions, such as `@Count` and `@Each` | `bindings`. `builtinFunctions` only lists them in the prompt, or leaves them out |
| `Query()`, and `@Run` of a query | `bindings`, for a tool in `queryTools` |
| `Mutation()`, and `@Run` of a mutation | Never - see [A program cannot change data](#a-program-cannot-change-data) |

Listing a tool in `queryTools` turns `bindings` on. The format throws for `queryTools` with
`bindings` set to false, and for `builtinFunctions` set to true with `bindings` off.

The prompt tells the model not to use a part that is off. If the model does, the kit drops a prop
that is an expression. An element that requires the prop, or that holds an expression deeper in a
prop, shows as a fallback. The kit disables an action that needs a part that is off. For example,
with `bindings` off a button with `@Set(...)` renders disabled, with a tooltip.

The kit also leaves out OpenUI's message markers, and its edit mode, in which a later reply
patches an earlier program.

### State

With `bindings`, the document that the format returns has a `state`, which the catalog creates
once per rendered program. See [Give a document state](../README.md#give-a-document-state).

```
ChatUiDocument.state                  # ChatUiStateSpec, one per parse
├── create()   -> OpenUiRuntime       # Once per rendered program, kept while it streams
│   ├── createStore()                 # lang-core: the $variables
│   └── createQueryManager()          # lang-core: runs each Query through the tool gate
└── resolve()                         # On each render, in a MobX observer
    ├── store.initialize(defaults)    # Declares the $variables of the newest parse
    ├── evaluateRoot()                # lang-core: props for the current state
    └── openUiToDocument()            # Evaluated tree -> plain ChatUiDocument
```

The state belongs to one rendered program:

- It survives each new parse while the reply streams. A value the user set stays, and a default
  that arrives later replaces only a default.
- It survives each render. Two programs in one reply have a state each.
- The catalog destroys it when the message goes away. A reply loaded from history starts again
  from its defaults.

The component that resolves the document is a MobX observer, so it renders again when a
`$variable` or a query result changes. The whole program evaluates again. An expression can
therefore add or remove components, as `@Each` and a ternary do.

The catalog checks each resolved document as any other. A value that evaluates to the wrong type
renders its element as a fallback. The caps on elements and depth count the components that an
`@Each` builds.

### Actions

The kit turns each OpenUI action into a `ChatUiAction`, which the catalog checks before it runs:

| OpenUI Lang | Kit action |
|-------------|------------|
| `@ToAssistant(message, context)` | `send`. The kit cuts the message and each context value to the caps of a `send`. |
| `@OpenUrl(url)` | `openUrl`. The catalog's `urlAllowList` still applies. |
| `@Set`, `@Reset`, `@Run` | With state on, a `state` action. With state off, a disabled action. |
| `Action([...])` with several steps | With state on, one `state` action that runs every step in order. With state off, the first `send`, or else the first step it can run. The kit drops the rest with a warning. |

`openUiToAction()` documents the details of a `send`.

**A click runs exactly what the tooltip says.** With state on, the kit evaluates the steps in
order when the button renders, and fixes every value. A step sees the values that the steps before
it set. The `summary` of a `state` action states each value in full, such as
`Sets $step to 2, then sends: "Next"`. A character the user could not see shows as its code. So no
step can change what a later step does after the user read the tooltip.

**The kit takes an action only from action syntax.** An action prop reads `Action([...])` or an
`@` step. With state on, a condition can also choose between them. Anything else is data, and
gives no action that runs. Examples are an object such as `{steps: [...]}`, a `$variable`, and a
field of a query result.

**The kit disables an action that the user could not review, or that it cannot run:**

- Data in place of action syntax, or a `@Set` target that is not a `$variable`.
- Too many steps, or a summary too long to show in full.
- Two messages in one action.
- A message with no text, such as the value of an input that the user has not filled in.
- A long run of whitespace, which can push the rest of a tooltip out of view.
- A `@Run` of a `Mutation()`.
- An action that the prop's schema refuses, by its type or its url.
- With state off, any action that the kit cannot run, a condition included.

A disabled action is a `state` action with a `disabledReason`, and the catalog refuses to run it.
The built-in button shows it disabled, with the reason as its tooltip. Where the prop takes no
`state` action, the kit drops the action with a warning instead. The element keeps its other
actions either way.

Before the first step of an action runs, the kit checks that the chat is free for a message, and
that each url is allowed. An action that cannot finish changes nothing.

Where a prop's action schema requires a `label`, the kit fills one from the message or the host of
the url. The built-in record card has such a prop.

### The gate and its limits

A model writes each program, and a short program can ask lang-core for a very large amount of work.
lang-core puts each statement in place of each reference to it. So a chain such as
`a = Stack([b, b])`, `b = Stack([c, c])` doubles with each line. It evaluates the default of each
`$variable` as it parses. Its evaluator runs the template of an `@Each` once per item. So **nothing
that lang-core parses or evaluates runs before the kit has measured it.** This holds for the text
format and for the adapter, with `bindings` on or off.

Before the parse, the gate:

1. Refuses a program that is too long, before it reads any of it.
2. Reads the statements with lang-core's own tokenizer, and refuses a program with too many
   statements, or with brackets nested too deep. It then writes the statements out in a plain
   form. lang-core parses that text, so it sees the statements that the gate measured and no
   others.
3. Replaces with null a statement that writes an object with the shape of a lang-core node, an
   element or a two-way binding. lang-core would run such an object as code. For the text format,
   the segment's `openui.errors` names each one.
4. Counts what each statement expands to, on the graph of references.
5. Refuses statements that refer to each other in a circle. It also refuses an `@Each` whose
   variable is not a plain name in quotes, or has the name of a statement.
6. Measures the default of each `$variable` before lang-core evaluates it. With `bindings` off, it
   replaces each declaration with null, so lang-core evaluates nothing at all.

As a program runs, the gate measures again before each render, before a two-way binding writes, and
before the queries run. The measure evaluates nothing itself. It counts each value that an
evaluation would visit:

- Each read of a `$variable` or a query costs the size of the value it holds.
- The template of an `@Each` costs once per item.
- `@Filter` costs once per item, and `@Sort` once per compare.

A value that a `$variable` or a query holds reads as a safe copy. An object inside it with the
shape of a lang-core node, an element or a two-way binding reads as null.

Each limit has one of these effects:

| Past the limit on | The kit |
|-------------------|---------|
| Characters, statements, nested brackets, nested `@Each`, or the values that a program expands to | Refuses the program |
| Components, with each shared statement counted at each use | Refuses the program before the parse at a multiple of the catalog's `limits.maxElements`. The catalog refuses a smaller document past `maxElements` itself |
| Values that one evaluation costs, or that the state and query results hold | Shows one fallback in place of the program. Its queries keep their last result |
| Steps in one action, or characters in its summary | Disables the action |
| `Query()` statements in one program, set by `maxCalls` | Runs none of them |
| Programs of one reply that run queries | Shows the defaults of a later program |
| Runs of one query on arguments that query results changed, with no action by the user | Holds the query at the arguments it last ran with until a window of `minRefreshSeconds` ends |
| Tool calls that a chat's programs start in a minute, set by `maxCallsPerMinute` | Fails the call. Its query keeps its last result |

A refused program shows as one fallback. Its caption gives the reason in plain words, such as the
limit that the program is past. The app sets the limits that name an option. The rest are
constants. See `impl/programGate.ts` and `impl/programSize.ts` for the size limits.

**Size tables with these limits in mind.** A program can sort and filter a table of 2,000 rows of 8
fields by one field. Each read of a table counts its size, so a program that reads a large table in
many places reaches the limit sooner.

### Inline and whole-reply modes

With `inline: true`, the default, the format reads fenced code blocks tagged `openui-lang` or
`openui` as programs. Each program becomes a `document` segment, and the text around it stays
markdown. The prompt tells the model to tag each fence `openui-lang`.

A reply can also be one bare program, with no prose. Its first line is then `root = ...`, or a
statement that calls a component of the library, such as `rev = StatCardStrip(...)`. Prose such as
`Total = revenue - cost` stays markdown. While the reply streams, a first line that can still
start a program shows as a placeholder. So does a fence opener still being written.

The kit does not use lang-core's inline mode. Its prompt text describes a persistent dashboard,
which the model patches with changed statements. Each kit program stands alone in its reply, so
the kit writes its own inline rules.

With `inline: false`, the whole reply is one program, and the prompt tells the model to write only
the program. That text is the default `preamble`, so a `preamble` of your own must say it too.

### Streaming and errors

While a program streams, only the elements of the statement still being written are partial. The
rest render complete and pass their full checks. A statement is complete once a newline closes it,
or once the parenthesis that ends its call arrives.

A chunk can cut a statement anywhere: inside a key, a number, a string or a name. lang-core closes
what is open. The kit then leaves out the last item of a list at the end of that statement, and a
key with no value yet. So the element renders what has arrived, and never shows a fallback for a
value that is only half-written.

An unclosed fence is a program still streaming. A fence that has closed is a complete program, even
while the rest of the reply streams. A program cut off when the reply ends counts as complete, as
nothing more will arrive.

A program whose root has not arrived shows as a placeholder. Where a complete program has no
statement named `root`, the outcome depends on what it holds:

- With a statement that calls the root component, that statement becomes the root, and the segment
  reports the missing `root`.
- With no such statement, a fenced program shows as a fallback.
- With no such statement, a bare program renders as markdown with a warning in the console, as the
  model likely wrote prose.

lang-core drops a statement it cannot render, such as a call to an unknown component. The kit puts
a stand-in for it at the end of the root's children, which renders as a fallback with the parser's
errors. It does not render in the place where the model wrote it. For a statement lang-core keeps,
it drops only the bad prop or inline call, and the catalog then checks what remains. The format
logs those errors once per message, once the program is complete.

lang-core also drops a reference to a statement that the program has not written. So an element
still to come is absent from the document, not a placeholder, until its statement arrives.

### Slips the format corrects or reports

A text format gets no retry. What the model writes is what the user sees. So the kit reads a slip
that has one clear meaning, and shows an error where a slip would render wrong:

| The model writes | The kit does |
|------------------|--------------|
| One action where a prop takes a list, such as `RecordCard(..., @ToAssistant("More"))` | Reads it as a list of one. |
| An argument by name, such as `Stack([a], direction: "row")` | Renders the element as a fallback that names the argument. lang-core reads the name as a reference and shifts the arguments after it, so the element would render with the wrong props. |
| An action that the kit cannot run, or that the prop's schema refuses | Disables or drops it - see [Actions](#actions). |
| A reference to a name the program never defines | Drops the reference, logs it once the program is complete, and reports it on the segment. |

The adapter for data parts returns only a document, with none of the parser's errors. An argument
by name renders there with shifted props, and a stand-in renders with the catalog's own messages.

### The program cache

The gate keeps the result of each program text that it checked and parsed most recently. So a
complete program is not parsed again as the text after it streams, or as the message renders. A
program that still streams is checked and parsed on each chunk.

### The pin on lang-core

The kit takes exactly one version of lang-core. The gate is a model of how that version reads and
evaluates a program. It relies on what lang-core shares between references, how it scopes the
variable of a loop, and what each built-in function does per item. A patch release can change any of
these, and so reopen the evaluation budget, with no change to lang-core's types.

To move the kit to another version, read lang-core's parser and evaluator for what changed. Then
run `OpenUiGate.spec.ts`, `OpenUiSafety.spec.ts` and `OpenUiLangCore.spec.ts` against it. The first
two hold the attacks that the gate must refuse. The third pins the parts of lang-core that the kit
builds on. The version in `package.json` moves only once all three pass.

## Usage

Toolbox runs the format over live and scripted replies in its Chat Kit tab. See
`client-app/src/desktop/tabs/chatkit/openui/` in the Toolbox repo.

### Add OpenUI Lang to a catalog

Install lang-core, and Zod, which lang-core imports as it loads:

```bash
pnpm add @openuidev/lang-core@<version> zod
```

Take the exact version from `peerDependencies` in the kit's `package.json`. See
[The pin on lang-core](#the-pin-on-lang-core). lang-core runs a telemetry script when it installs.
See [Letting lang-core send install telemetry](#letting-lang-core-send-install-telemetry).

Add the format to the catalog's `textFormats`, and name it in `modes`. Its root must be a
container. The built-in `chatUiStackSpec()` is one, and `chatUiMarkdownSpec()` gives a program text
of its own:

```typescript
const catalog = new ChatUiCatalog({
    components: [
        chatUiStackSpec(),
        chatUiMarkdownSpec(),
        chatUiStatCardStripSpec(),
        chatUiGridSpec({maxRows: 50}),
        chatUiChartSpec(),
        chatUiTimeSeriesChartSpec(),
        chatUiCategoryChartSpec()
    ],
    textFormats: [openUiLangFormat({root: 'stack'})],
    modes: ['openui'],
    instructions: 'Use a grid for positions and trades, and a chart for performance.'
});

const chatModel = new ChatModel({
    transport: new HoistChatTransport({
        url: 'llm/stream',
        codec: new AnthropicCodec({system: `${APP_PROMPT}\n\n${catalog.instructions}`})
    }),
    catalog
});
```

The format's name is `openui`. With only `openui` in `modes`, the chat sends no catalog tools. The
model writes UI in its reply, and the message view renders it in place as the reply streams. Copy
and the announcement of a finished reply read each program as words.

`textFormats` replaces the default tag format. List `chatUiTagFormat()` too, to read tags as well.

Every component of the catalog is a component of the program. For more variety, add the built-in
specs over Hoist's containers and displays. A program can then write calls such as these:

```
views = TabContainer([chart, table], ["Chart", "Data"])
breach = Callout("warning", "Limit breach", "VaR is over its limit.")
```

See [Group, tab and call out parts of an answer](../../desktop/cmp/genui/README.md#group-tab-and-call-out-parts-of-an-answer).

### Put the OpenUI prompt in the system prompt

`catalog.instructions` holds the prompt for the catalog's `modes`. With `openui` in `modes`, it
holds the format's section. Print it to see what the model reads.

**lang-core writes the grammar, and the kit writes anything that names components.** lang-core's
own sections on actions, filters, forms and data show the components of Thesys's library, with that
library's argument order. They also teach steps that the catalog may not take. So the kit writes
these sections from the catalog:

| Section | The kit writes | Included when |
|---------|----------------|---------------|
| Action | The steps that some component accepts, with examples on the catalog's own button | A component takes an action |
| Interactive Filters | How to bind a `$variable` to an input, and pass it to a `Query()` | A tool is listed, and an input has an example |
| Forms | A form with an input and a button | A tool is listed, and the catalog has a `form`, an input and a button that sends |
| Data Workflow | How to use `Query()`. With a component that has `dataProps`, also when to call a tool and show its result by id instead | A tool is listed |

The kit writes no section on `Mutation()`, and the prompt never names it.

**Give each component an `example`.** The kit writes its sections and its example programs from
them. An input is a component with `stateProps` and no `dataProps`. The filter section takes the
first input whose example gives its state prop a value, as the default of its `$variable`.

The prompt shows at most two example programs. Your own `examples` replace both:

- **A brief** - the root with a few components that only show data.
- **A view that the user changes**, with `bindings` on - an input bound to a `$variable`, and a
  component that reads it. A `Query()` feeds that component where a listed tool takes the value and
  a component takes rows of any shape, as the built-in grid does. For that, list the tool as a spec
  with `parameters`.

The kit adds rules to lang-core's own list, ahead of its final checks. They cover the parts of
OpenUI Lang that are off, and the catalog's `limits` and `rowProps`. They also say how to mix
programs with prose, and that a program cannot change data. Your `additionalRules` follow them. Say
which component suits which question with the catalog's `instructions`:

```typescript
openUiLangFormat({
    root: 'stack',
    additionalRules: ['Lead each program with a Markdown that states the answer.']
});
```

The kit replaces single lines of lang-core's other sections too. It finds each line by lang-core's
exact text. If a version of lang-core changes one, the prompt keeps the changed line, and the kit
logs a warning that names it.

### Run programs with state

Turn `bindings` on, and add components that the user can change. The built-in form components are
such components:

```typescript
const catalog = new ChatUiCatalog({
    components: [
        chatUiStackSpec(),
        chatUiMarkdownSpec(),
        chatUiStatCardStripSpec(),
        ...chatUiInputSpecs()
    ],
    textFormats: [openUiLangFormat({root: 'stack', bindings: true})],
    modes: ['openui']
});
```

The model can then write a program such as this one:

```
root = Stack([region, note, form])
$region = "emea"
region = Select("region", [{value: "emea", label: "EMEA"}, {value: "apac", label: "APAC"}], "Region", null, null, null, $region)
note = Markdown("Showing " + ($region == "apac" ? "Asia Pacific" : "Europe"))
form = Form([name, submit], "Details")
name = TextInput("name", "Name", null, {required: true}, $name)
submit = Button("Submit", @ToAssistant("Use these details", {name: $name, region: $region}), "primary")
```

- `$region = "emea"` declares a variable with a default. A variable with no declaration starts
  as null.
- A prop that a component lists in its `stateProps` binds both ways. Its signature marks it
  `$binding<type>`. Here the select writes `$region`, and the text input writes `$name`.
- Any other prop reads a variable, alone or in an expression. The text renders again when the
  select changes.
- A `@ToAssistant` sends the values that the state holds when its button renders. The button's
  tooltip shows the same ones.
- The kit cuts each context value to the cap of a send. Put inputs in a form to check them first.
- `@Set($x, value)` and `@Reset($x)` change the state on a click. Several steps go in an
  `Action([...])`, and run in order. See [Actions](#actions).
- A step sees the values that the steps before it set. So
  `Action([@Set($id, row.id), @ToAssistant("Open " + $id)])` in an `@Each` sends the id of its
  own row.

The prompt then also teaches `$variables`, expressions, the built-in functions, `@Set` and `@Reset`.
It teaches forms only with a tool listed. Without one, pass `examples` of your own to show the
model a whole form.

A component needs a prop that takes `state` actions to run a `@Set`. The built-in button takes
them by default. For a component of your own, list `state` in its action types:

```typescript
properties: {action: chatUiActionSchema({types: ['send', 'state']})}
```

### Let a program read through the chat's tools

`Query()` reads data through a tool, and reads it again when a `$variable` in its arguments
changes. A model writes the program, so the kit runs only the tools that the app lists:

```typescript
openUiLangFormat({
    root: 'stack',
    queryTools: [salesTool]
});
```

Each entry is the name of a client tool in the chat's `tools`, or a spec that also describes the
tool in the prompt. A `ChatToolSpec` serves as one: the prompt then shows its `description` and
its `parameters`. Add `returns`, the JSON Schema of the result, so the model can write the
defaults of a query. Listing a tool turns `bindings` on.

```
root = Stack([region, total, refresh])
$region = "emea"
region = Select("region", ["emea", "apac"], "Region", null, null, null, $region)
sales = Query("get_sales", {region: $region}, {total: 0})
total = StatCardStrip([{label: "Sales", value: sales.total, format: {name: "number", prefix: "$"}}])
refresh = Button("Refresh", @Run(sales))
```

**A listed query tool gets arguments that the model chose, with no action by the user.** A prompt
injection can steer what the model writes. List only a tool that reads, that has no side effects,
and that sends its arguments to no third party. A web search is not such a tool, as its query text
leaves the app. The result of one query can flow into the arguments of another, so judge the listed
tools together.

The kit runs a query only where the app would allow the call:

- The tool is in `queryTools`, and is a client tool of the chat with an `execute`. A program cannot
  call a tool that the server runs.
- The arguments pass the tool's `parameters` schema, and the kit can check that schema in full. A
  tool with no schema runs only with no arguments.
- The tool needs no approval for the arguments, as a query runs with no click.

A query shows its defaults until its first result. A query that fails keeps what it last showed,
and the kit logs why. The kit bounds how often queries run:

- A query runs when its program completes, whether or not a component reads its result. It runs
  again when a `$variable` in its arguments changes. A program in a data part runs its queries once
  the reply ends.
- Only the first few programs of a reply that hold queries run them. A program takes a place even
  if it then holds too many queries. `maxCalls` caps the queries of one program.
- A program in an older reply waits for the user. Its queries run once the user changes a value
  or clicks a button in it. So a thread that loads again runs the queries of its last reply only.
  A program whose message the chat does not hold waits too.
- Only the latest reply refreshes on a timer. `minRefreshSeconds` sets the shortest interval. The
  refreshes stop when the message goes away.
- `maxCallsPerMinute` caps the calls that all the programs of one chat start.

A call from a program is not part of the history. The model does not see its result, unless a
`@ToAssistant` sends it. Pass `onToolCall` to log or audit each call that passed its checks:

```typescript
openUiLangFormat({
    root: 'stack',
    queryTools: ['get_sales'],
    onToolCall: ({toolName, args, messageId}) =>
        XH.track({category: 'Chat', message: `OpenUI query: ${toolName}`, data: {args, messageId}})
});
```

Arguments reach a tool as plain JSON, and a result reaches the program as plain JSON. A tool that
returns a live object exposes only its data. The kit drops the artifacts that a tool returns with
`chatToolResult(output, {artifacts})`. So a component that takes only a result id cannot show the
result of a `Query()`. For that, have the assistant call the tool.

A data prop that also takes rows, such as `data` of the built-in `timeSeriesChart` and
`categoryChart`, takes a query result as it is:

```
root = Stack([chart])
prices = Query("get_prices", {symbol: "AAPL"}, {rows: []})
chart = TimeSeriesChart(prices.rows, "date", ["close"], "AAPL", "1y")
```

Until the query has a result, the element's props hold its defaults. The component then gets
`context.isLoading`, so it can show that its data is loading rather than empty.

The rows count toward the caps of [the gate](#the-gate-and-its-limits) at each place that reads
them. See [Show a time series chart](../../desktop/cmp/genui/README.md#show-a-time-series-chart) for
the sizes that fit.

**Avoid:** listing a tool that changes data in `queryTools`. A query runs with no click, as often
as its arguments change.

### A program cannot change data

The kit runs no `Mutation()`, and has no option that turns one on. Passing `mutationTools`
throws, so no app can believe it is on. A program asks the assistant to act instead:

```
save = Button("Save filter", @ToAssistant("Save this filter", {region: $region}))
```

The message goes through the chat as the user's own. The assistant then calls the tool, under
the chat's approval rules, and the call is part of the history.

A program that holds a `Mutation()` still renders. With state on, a read of it such as
`saved.status` gives `idle`. A button whose action runs it is disabled, and its tooltip says why.

### Read what the parser found

lang-core drops what it cannot use and renders the rest. The document segment of a program
carries what it found, for an inspector, a log or an eval:

```typescript
catalog.parseText(text, {messageId, partId}).forEach(segment => {
    if (!isOpenUiDocumentSegment(segment)) return;
    const {errors, unresolved, orphaned, computed} = segment.openui;
    // errors: props and inline calls that the parser dropped, and statements the gate replaced
    // unresolved: names the program refers to and does not define
    // orphaned: statements that nothing under the root refers to
    // computed: ids of the elements with a prop that the state computes
});
```

Problems with whole statements are in the segment's `elementErrors`, by element id. Each such
element renders as a fallback.

With state on, the segment's `document.elements` holds no final value for a prop that an
expression or a `$variable` gives. `computed` names each element with such a prop. Do not check
one of these with `catalog.validate()`: the check would report a value as missing that the rendered
document has.

### Export the OpenUI library for a server

A server that runs the loop loads the prompt from a build-time export, as for other modes. See
[Export the catalog for a server](../README.md#export-the-catalog-for-a-server). The format adds
its own entry to the export, under `formats.openui`:

```typescript
const json = catalog.toExport({modes: ['openui']});
// json.formats.openui: {root, schema, components, types, prompt}
```

A server that checks programs with Thesys's own parser loads `schema` and `root`. A server that
writes its own prompt reads the signatures in `components`, and the format types they name in
`types`. Do not read the names from `schema`. It also lists each alias, and each component with
`sendToModel: false`.

The build script that writes the export needs lang-core installed where it runs.

### Map component names for a client's prompts

By default, each OpenUI name is the catalog name with its first letter in uppercase, such as
`Stack` for `stack`. The kit's `xyChart` is `XYChart`. A client whose prompts and evals use other
names can map them. This one keeps the names `Table` and `BarChart`:

```typescript
const NAMES: Record<string, string> = {grid: 'Table', chart: 'BarChart'};

openUiLangFormat({
    root: 'stack',
    componentName: spec => NAMES[spec.name] ?? upperFirst(spec.name)
});
```

The model writes `Table(...)`, and the kit renders the catalog's `grid`. The function gives the name
of every component, so return one for each. Each name must be unique, start with an uppercase
letter, and hold only letters, digits and `_`. It cannot be a call of OpenUI Lang itself, such as
`Filter` or `Query`.

**The catalog's `version` does not cover this function.** The format's own `version` covers its
data options, such as `slotAccepts` and `componentAliases`, but no callback. So rebuild a server's
export when the names change.

### Read old names with aliases

A component can have more than one OpenUI name. `componentAliases` maps more names to catalog
components, by OpenUI name. Use it to keep stored replies readable after a component's name
changes, or to read programs written against another library's names:

```typescript
openUiLangFormat({
    root: 'stack',
    componentAliases: {TextContent: 'markdown', DataTable: 'grid'}
});
```

The kit renders `TextContent("...")` as the catalog's `markdown`. An alias takes the component's
arguments in the same order, and goes in any slot that accepts the component. The prompt and
the signatures show only the component's own name, so the model writes that. An alias follows the
same naming rules as a name.

An alias may name a component with `sendToModel: false`, which the model is never told about.
Old replies then read both the old name and the old component, and the prompt shows neither. See
[Keep a component out of the prompt](../README.md#keep-a-component-out-of-the-prompt).

An alias renames a call, and nothing more. It cannot reorder arguments, or turn one library's
structure into another's, such as columns written as `Col(...)` calls.

### Narrow what a slot accepts

By default, every slot accepts every catalog component. `slotAccepts` narrows a slot, by catalog
name: component, then slot, then the components it accepts. The schema and the signature then
list only those:

```typescript
openUiLangFormat({
    root: 'stack',
    slotAccepts: {stack: {default: ['markdown', 'statCardStrip', 'grid', 'chart']}}
});
```

The default examples follow the root's `default` slot. A component that the slot does not accept
goes in no example.

### Render a program sent in a data part

A server that sends UI apart from the reply's text can send the program in a data part. It sends an
`xh.chat.data` event or an AG-UI `ACTIVITY_SNAPSHOT`. Register `openUiLangAdapter()` with the
catalog's data renderers:

```typescript
const chatModel = new ChatModel({
    transport,
    catalog,
    dataRenderers: catalog.createDataRenderers([openUiLangAdapter({root: 'stack'})])
});
```

The part's `dataType` is `openui` by default. Its `data` is the program as a string, or an object
with the program in `program`. The program renders element by element while the reply streams.
Pass the same library, state and tool options as the format, so both read programs the same way.

### Write prompt examples with `formatOpenUiProgram()`

`formatOpenUiProgram()` writes a document as a program, in the form the model writes. Use it for
examples of your own, and for scripted demos and specs:

```typescript
const library = toOpenUiLibrary(catalog, {root: 'stack'}),
    program = formatOpenUiProgram(catalog, library, {
        root: 'root',
        elements: {
            root: {component: 'stack', props: {direction: 'column'}, children: ['rev']},
            rev: {component: 'statCardStrip', props: {cards: [{label: 'Revenue', value: 1250000}]}}
        }
    });
// root = Stack([rev], "column")
// rev = StatCardStrip([{label: "Revenue", value: 1250000}])

const format = openUiLangFormat({
    root: 'stack',
    examples: ['```openui-lang\n' + program + '\n```']
});
```

Build the library with the same library options as the format. In inline mode, put each example in
an `openui-lang` fence, as the model is to write it. The kit adds a fence to its own examples only.

The function writes `send` and `openUrl` actions, and skips the rest. OpenUI Lang has no syntax for
some of them, and a `state` action keeps its steps in the state of its program.

## Extension Points

- **Names** - `componentName` maps catalog names to the names a client's prompts use. See
  [Map component names for a client's prompts](#map-component-names-for-a-clients-prompts).
  `componentAliases` reads more names as a component. See
  [Read old names with aliases](#read-old-names-with-aliases).
- **Slots** - `slotAccepts` narrows what each slot accepts, in the schema and the prompt. See
  [Narrow what a slot accepts](#narrow-what-a-slot-accepts).
- **Prompt text** - `preamble`, `examples` and `additionalRules` change the format's section. See
  [Put the OpenUI prompt in the system prompt](#put-the-openui-prompt-in-the-system-prompt).
- **A format of your own** - build the library with `toOpenUiLibrary()`, parse with lang-core,
  and translate with `openUiToDocument()`. Wrap them in a `ChatUiTextFormat` for another way to
  find programs in text. See [Add a text format](../README.md#add-a-text-format). The gate is
  internal, so a parser of your own runs without
  [its limits](#the-gate-and-its-limits).
- **Fallbacks and placeholders** - the catalog's `fallback` and `placeholder` draw them for
  OpenUI programs too.

## Common Pitfalls

### Cloning the action schema

The library finds an action prop by the exact object that `chatUiActionSchema()` returned. A
clone, such as one from `cloneDeep()` or a spread, is a plain object prop to the library. The
prompt then does not teach the model to write `@ToAssistant(...)` in that prop.

```typescript
// ✅ Do: Place the schema as the helper returns it
properties: {action: chatUiActionSchema({types: ['send']})}

// ❌ Don't: Clone it, which hides it from the OpenUI library
properties: {action: {...chatUiActionSchema({types: ['send']}), description: 'On click.'}}
```

A second copy of the kit in the app's bundle has its own set of action schemas, with the same
result.

### An action inside a list of objects

An action is a prop of its own, or an item of a list prop. `toOpenUiLibrary()` throws for a
component whose props schema holds an action below that, such as in each row of a list of objects.
Such an action would come from data, which the format cannot check.

### A root with no default slot

The root holds the rest of the program as its children, so it must list `default` in `slots`.
`toOpenUiLibrary()` throws for a root without one. It also throws for a root that is not in the
catalog, or that sets `sendToModel: false`.

### Lowercase OpenUI names

lang-core reads a lowercase call, such as `stack(...)`, as a reference to a variable. A
`componentName` that returns a lowercase name throws. Keep the default, or return names that
start with an uppercase letter.

### Teaching `$state` in an app prompt with state off

By default the kit does not run OpenUI state or queries, and its rules tell the model not to use
them. An app prompt or eval set that teaches `$state` or `Query()` contradicts those rules. Elements
then lose props or show as fallbacks, and buttons are disabled. Turn on `bindings`, and list the
tools, to run them. Never teach `Mutation()`.

### Binding a `$variable` to a prop that is not a state prop

A `$variable` binds both ways only in a prop that its component lists in `stateProps`. In any
other prop it is read. A component of your own that shows an input must list the prop, and write
it with `context.setProp()`.

```typescript
// ✅ Do: List the prop, so that a $variable binds to it
stateProps: ['value'],
render: ({value}, {setProp}) => select({value, options, onChange: v => setProp('value', v)})

// ❌ Don't: Leave the prop out of stateProps - the input then never writes the $variable
render: ({value}) => select({value, options})
```

### Expecting a state action to run on a prop that does not take one

A `@Set`, `@Reset` or `@Run` becomes a `state` action. A prop runs it only if its schema lists
`state` among its action types. The built-in record card takes `send` by default, so the kit
drops a `@Set` there, with a warning. The prompt offers each prop only the steps it accepts.

### Expecting a reply loaded from history to keep its state

The state of a program lives with the component that shows it. A thread that loads again shows
each program from its declared defaults. Queries follow the rules of
[Let a program read through the chat's tools](#let-a-program-read-through-the-chats-tools).

### Letting lang-core send install telemetry

lang-core runs a script that sends telemetry when it installs. Set `OPENUI_TELEMETRY_DISABLED` or
`DO_NOT_TRACK` to `1` in the environment of every install, CI included. With pnpm, also refuse the
package's build script, so it never runs:

```yaml
# pnpm-workspace.yaml
allowBuilds:
  '@openuidev/lang-core': false
```

## Related Packages

- [`/genui/`](../README.md) - the catalog, text formats, the document model and adapters
- [`/desktop/cmp/genui/`](../../desktop/cmp/genui/README.md) - the built-in components, including
  the stack and text that suit a program's root and prose
- [Protocols](../../docs/protocols.md#openui-thesys) - how OpenUI relates to the kit
