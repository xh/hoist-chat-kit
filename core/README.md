# Core Package

| Section | Description |
|---------|-------------|
| [Overview](#overview) | What the core models do, and the key features |
| [Architecture](#architecture) | The key classes, the turn loop, statuses and the kinds of tool |
| [Usage](#usage) | Setup, sending, tools, approvals, an agent's questions, shared state, feedback, persistence, errors, the side panel and the composer |
| [Extension Points](#extension-points) | Tools, renderers, transports, interfaces to implement and the stream reducer |
| [Common Pitfalls](#common-pitfalls) | Mistakes that compile but misbehave |
| [Related Packages](#related-packages) | Transports, threads, components, markdown and Hoist packages |

## Overview

The `/core/` package holds the platform-neutral models and types for a chat with an LLM or an
agent. It owns the conversation state and the run loop. It knows nothing about any wire format,
and it imports nothing from `@xh/hoist/desktop`, so a mobile UI can render the same models.

Import from `@xh/hoist-chat-kit/core`.

Key features:

- **`ChatModel`** - a `HoistModel` that holds the message history, streams each reply through a
  `ChatTransport`, and runs the tools that the model calls.
- **Immutable messages** - each `ChatMessage` is a plain record with an ordered list of typed
  parts: text, reasoning, tool calls, files, sources and app data. A change makes a new message,
  so memoized components re-render only what changed.
- **A client-side tool loop** - the model can call a tool that has an `execute` function. The
  chat runs it in the browser, sends the result back, and continues, up to `maxSteps`.
- **Human in the loop** - tool calls can wait for the user to approve them, or for the user to
  answer them. The turn pauses and resumes when the user responds.
- **Live context** - context providers describe the app's state to the model at every step.
- **Shared state** - the chat holds the state that an agent shares, such as its to-do list, for
  the app to render and to change between turns.
- **Two conversation shapes** - the browser owns the history, or an agent service owns it. See
  [Run a server-owned conversation](#run-a-server-owned-conversation).
- **Conversation actions** - stop, detach, retry, regenerate, and edit a past message.
- **Feedback** - rate a reply, with an optional comment, through an app or thread layer submitter.
- **Persistence** - `getMessageSpecs()` returns the conversation as JSON, and `loadMessages()`
  restores it.
- **`ChatComposerModel`** - the draft text and file attachments of the next message.

## Architecture

| Class or type | What it is for |
|---------------|----------------|
| `ChatModel` | One conversation: its history, its status and its turn loop. |
| `ChatMessage`, `ChatPart` | One immutable message, and the typed pieces of its content. |
| `ChatToolSpec` | A tool the model can call, and how its calls display. |
| `ChatComposerModel` | The draft of the next message. Each `ChatModel` creates and manages one. |
| `ChatSidePanelModel` | The one document, table or chart that shows beside the chat. |
| `ChatStreamReducer` | Folds the events of one step into the reply. `ChatModel` uses one per step. |
| `ChatKit` | The kit-wide settings, as `ChatKit.defaults`. |
| `chatAnnouncer` | The kit's one voice for screen readers. |

Components depend on narrow interfaces where an app can supply its own conversation:
`ChatTranscript` for the message list, `ChatComposerHost` for the composer, `ChatFeedbackHost` for
the feedback controls and `ChatSidePanelHost` for the side panel. `ChatModel` implements the first
two, and the desktop components take it for the third.

The doc comments in each class's file are its API reference.

### Turns and steps

Each user message starts a **turn**. A turn builds one assistant message. It makes one or more
**steps**, and each step is one model call through the transport. Every part of a reply records the
`step` that produced it.

```
sendAsync('Compare Paris and Tokyo')
│
├── Append the user message and an empty assistant message ('pending')
│   status: 'submitted'
│
├── Step 0: transport.run(request)
│   ├── Events stream into the assistant message ('streaming')
│   │   status: 'streaming'
│   └── The step ends with two calls to the client tool getWeather
│
├── Run the client tools in order: 'running', then 'output-available' or 'output-error'
│
├── Step 1: transport.run(request)    # The request carries the tool results
│   └── The model answers with text, and calls no tools
│
└── The turn ends: message 'complete', status 'ready', onTurnComplete(message)
```

After each step, the chat looks at the tool calls of that step that the backend did not run:

- No such calls: the turn is complete.
- A call to a tool with no spec fails with the error result `No handler for tool '<name>'.`. The
  turn continues, so the model can recover.
- A call to a backend tool that arrived with no result also fails with an error result.
- A call that needs approval moves to `approval-requested`, and a call to an interactive tool
  stays at `input-available`. If any call waits on the user, the turn **pauses**.
- Otherwise the chat runs each client tool in order and starts the next step.

A turn also pauses when a server agent ends its run with questions for the user. See
[Answer an agent's questions](#answer-an-agents-questions).

When a step would go past `maxSteps`, the turn ends as `complete`, with
`metadata.finishReason` set to `max-steps`.

### Statuses

`ChatModel.status` describes the conversation. `ChatMessage.status` describes one message. See
`ChatStatus` and `ChatMessageStatus` for each value.

While a turn is paused, the chat is `ready` and its last message is `paused`. Read
`isAwaitingUser` to tell a paused chat from an idle one. After a failed turn, the chat's status and
the message's status are both `error`. The text of the failure is in the message's `error`.

### Display status

`ChatReplyStatus` is what a reply shows as its status: one icon, one label and one color. It is a
reading of the message's status, its turn's activity and the clock. The kit never stores it.
`getChatReplyStatus()` derives it, as a pure function, so a component reads it again as the
clock ticks. See `ChatReplyStatus` for each value and what it means.

```typescript
const {lastMessage, lastActivityAt, stallAfterMs} = chatModel,
    status = getChatReplyStatus({message: lastMessage, lastActivityAt, stallAfterMs});
```

A `stalled` reply is one with no data from the server for `stallAfterMs`. It is a soft state. The
reply keeps running, and the next byte clears the state. The chat counts every byte, heartbeats
included: `HttpChatTransport` reports each record it reads through `ChatRunRequest.onActivity`,
and `ChatModel.lastActivityAt` holds the time of the last one. The time is null while no step waits
on the server, so a slow client tool never stalls. The transport's `idleTimeout` is the hard
failure. Set it longer than `stallAfterMs`.

The desktop kit draws each status with `ChatStatusCue`. See
[Show a reply's status](../desktop/cmp/chat/README.md#show-a-replys-status).

### Three kinds of tool

A `ChatToolSpec` describes one of three kinds of tool:

| Kind | Declared with | Who answers each call |
|------|---------------|-----------------------|
| Client tool | `execute` | The chat runs `execute` in the browser and sends the result to the model. |
| Interactive tool | `interactive: true` | The user, through a `renderer`. The app passes the answer to `addToolOutputAsync()`. |
| Backend tool | Neither | The backend runs it and streams the result. The spec only configures display. |

Client tools are how a model acts on the app: it changes a dashboard, opens a view, or filters a
grid. Only the browser can do these things, so the kit runs the tool loop on the client. A
server-side agent loop still works, because its backend sends both the calls and the results.

## Usage

### Configure a chat model

Create a `ChatModel` in the constructor of the model that owns the chat, and mark it `@managed`.
The chat then stops any turn in progress when its owner is destroyed. Only `transport` is
required. See `ChatModelConfig` for every option.

```typescript
import {ChatModel} from '@xh/hoist-chat-kit/core';
import {AnthropicCodec, HoistChatTransport} from '@xh/hoist-chat-kit/transport';
import {HoistModel, managed} from '@xh/hoist/core';
import type {PortfolioModel} from './PortfolioModel';

export class AssistantModel extends HoistModel {
    @managed readonly chatModel: ChatModel;

    private readonly portfolioModel: PortfolioModel;

    constructor(portfolioModel: PortfolioModel) {
        super();
        this.portfolioModel = portfolioModel;
        this.chatModel = new ChatModel({
            transport: new HoistChatTransport({
                url: 'chat/stream',
                // Built before each step, so the model sees the app's current state.
                codec: new AnthropicCodec({system: () => this.buildSystemPrompt()})
            }),
            composer: {enableAttachments: true, accept: ['image/*', '.csv']},
            onTurnComplete: message => this.logDebug('Turn done', message.metadata)
        });
    }

    private buildSystemPrompt(): string {
        const {selectedSector} = this.portfolioModel;
        return `You help users explore their portfolio. The selected sector is ${selectedSector}.`;
    }
}
```

Render it with the desktop `chatPanel`, which takes the `ChatModel` as its `model`:

```typescript
import {chatPanel} from '@xh/hoist-chat-kit/desktop/cmp/chat';
import {hoistCmp, uses} from '@xh/hoist/core';
import {AssistantModel} from './AssistantModel';

export const assistantPanel = hoistCmp.factory({
    model: uses(AssistantModel),
    render({model}) {
        return chatPanel({model: model.chatModel, title: 'Assistant', flex: 1});
    }
});
```

`ChatModelConfig.composer` configures the draft: which files it accepts, and where it keeps
unsent text. See `ChatComposerConfig`. The file settings are also bindable on
`ChatModel.composerModel`, so an app can allow files only while an agent that reads them is
selected. Presentation settings, such as `placeholder` and `maxRows`, are props of the desktop
`ChatComposer`. See
[Customize the composer](../desktop/cmp/chat/README.md#customize-the-composer).

The Live Model page of Toolbox connects a chat to a real model this way. See
`client-app/src/desktop/tabs/chatkit/integrations/LiveModelPanel.ts`.

### Let the model act on the app with client tools

Give the chat a `ChatToolSpec` with an `execute` function for each action the model can take. The
`description` and `parameters` tell the model when and how to call it. The rest says how the call
displays.

```typescript
new ChatModel({
    transport,
    tools: [
        {
            name: 'filter_sector',
            description: 'Filter the positions grid to one sector.',
            parameters: {
                type: 'object',
                properties: {sector: {type: 'string', description: 'Sector name, such as Energy.'}},
                required: ['sector']
            },
            displayName: 'Filter grid',
            icon: Icon.filter(),
            summary: ({input}) => input?.sector,
            execute: ({sector}) => {
                const {store} = gridModel;
                store.setFilter({field: 'sector', op: '=', value: sector});
                return `The grid shows ${store.count} positions in ${sector}.`;
            }
        }
    ]
});
```

- `execute` can be async. A string goes to the model as is, and anything else as JSON.
- If `execute` throws, the error text becomes the result, and the turn goes on. The model can then
  correct its call.
- The second argument, a `ChatToolContext`, holds the `chatModel`, the `toolCallId` and a `signal`
  that aborts when the user stops the turn.
- The kit does not send a backend tool to the model, as the backend declares its own. Set
  `sendToModel` to change that for one tool.

For a backend whose tools the app does not know ahead of time, set `ChatModelConfig.getToolSpec`.
It returns how the calls of an unlisted tool display. The chat never runs a call through it.

To show app components in a reply, give the chat a `catalog`. See [`/genui/`](../genui/README.md).

### Set kit-wide defaults

`ChatKit.defaults` holds the settings that span the kit's components, after the pattern of
Hoist's `GridModel.defaults`. Set fields once at startup, in your `AppModel` or `Bootstrap.ts`.
Instance config and component props always win.

```typescript
ChatKit.defaults.assistantIcon = () => Icon.bolt();
ChatKit.defaults.stallAfterMs = 45_000;
ChatKit.defaults.reducedMotionSpinner = 'spin';
```

See `ChatKitDefaults` for each field. A setting that belongs to one component sits in that
component's own `defaults`.

### Send messages

`sendAsync()` with no argument sends the composer's draft and clears it. Pass a string or a
`ChatSendSpec` to send from code, for example from a button or a grid context menu. Code that
sends a message leaves the draft alone.

```typescript
// Send a prompt from code.
await chatModel.sendAsync('Summarize the selected positions.');

// Send text with files and app metadata. Files go ahead of the text.
await chatModel.sendAsync({
    text: 'What changed in this report?',
    files: [reportFilePart],
    metadata: {source: 'report-viewer'}
});

// Prefill the draft for the user to edit, then focus the input.
chatModel.composerModel.text = 'Explain the change in ';
chatModel.composerModel.focus();

// Send the draft, as the composer's Enter key and Send button do.
await chatModel.composerModel.submitAsync();
```

The returned promise resolves when the turn ends or pauses, however it ends. It does not reject
for a failed turn. Read `status` and `lastError` instead.

A send does nothing while a turn runs, or while the chat's `sendBlocker` gives a reason to wait.
`submitAsync()` also waits while the browser is offline, and while the composer waits to retry a
failed turn. A direct `sendAsync()` checks neither.

### Stop, retry, regenerate and edit

```typescript
chatModel.stop();                                    // Keep the partial reply, as 'aborted'
await chatModel.retryAsync();                        // Re-run the last user message
await chatModel.regenerateAsync();                   // Replace the last assistant reply
await chatModel.regenerateAsync(message.id);         // Replace a given reply, drop later messages
await chatModel.editMessageAsync(message.id, text);  // New text, same files, re-run from there
```

`retryAsync()` suits a failed turn. `regenerateAsync()` suits a reply the user did not like. Each
one discards the messages after the point it re-runs from. In the desktop components, Stop and Try
Again show at the composer, and Edit and Regenerate show in a message's action bar.

### Hide Edit, Regenerate and Try Again

Some agent services keep a history that only grows. They cannot re-run a thread from an edited
message, or replace a reply. For such a backend, set `allowEdit` or `allowRegenerate` to false.
The message views then hide Edit, Edit Prompt and Edit Question, or Regenerate, and
`editMessageAsync()` or `regenerateAsync()` does nothing.

```typescript
new ChatModel({transport, historyMode: 'server', allowEdit: false, allowRegenerate: false});
```

For a backend that cannot run a turn a second time, such as one that keys each run to its
request, set `allowRetry` to false. The composer then never offers Try Again, and never retries on
its own after a wait the server asked for. `retryAsync()` does nothing. A failure the server may
still be running can offer Refresh Status, as [Recover from a failed
reply](#recover-from-a-failed-reply) describes. Any other failure offers no action.

A message that never reached the server shows as "Not sent", with Edit under it and Try Again in
the composer. If `allowEdit` and `allowRetry` are both false, neither shows, so its text and files
go back to the composer. The next send then takes the unsent message's place. A message that the
server may have does not go back, because a second send could run the turn twice.

All three are `@bindable`, so an app can change them at run time, for example when the user
picks an agent that supports none of them. With a thread layer, set them in `createChatModel`.

### Run a server-owned conversation

Set `historyMode: 'server'` when an agent service owns the history, the threads and the tool
loop. The chat then sends each turn to the service and renders the stream. Client mode, the
default, suits a helper agent whose backend keeps no state.

```typescript
this.chatModel = new ChatModel({
    transport: new SseChatTransport({
        url: 'https://agents.example.com/runs',
        cancelUrl: 'https://agents.example.com/runs/cancel'
    }),
    historyMode: 'server'
});
```

In server mode:

- Each `ChatRunRequest` still holds the whole history in `messages`, and `AgUiCodec` sends all
  of it, as AG-UI requires. `newMessages` holds only what the server has not seen, for a codec
  whose backend takes only that. The request also names the turn, with `turnId`, `trigger` and
  `stepIndex`. See
  [Server-owned conversations](../transport/README.md#server-owned-conversations).
- The chat records the server's ids, and never changes its own message ids. `RUN_STARTED` sets the
  reply's `metadata.runId`. An `xh.chat.message` event, or `result.messageId` on `RUN_FINISHED`,
  sets `metadata.serverId`.
- The first run of a new thread may report the server's own thread id on `RUN_STARTED`. The
  chat adopts it, once, and `threadId` changes. A thread loaded with its id keeps that id.
- `stop()` asks the transport to cancel the run. Other ways to leave a turn do not. See
  [Stop or detach a turn](#stop-or-detach-a-turn).

`turnId` is the id of the user message the turn answers. A retry of the turn sends the same id,
with `trigger: 'retry'`, so a backend that keys runs by it can replay the result rather than
start a second run.

Parts keep the server's ids for the AG-UI messages they streamed as, such as `serverId` on a text
part. `AgUiCodec` sends them back with the history. A thread store that loads a reply should keep
them, so that a backend that merges its history by id finds its own messages.

### Pick options per turn

`runOptions` holds what the user picks for the next turn, such as a document scope or an agent
profile. Bind a picker to it. Each send records a copy on the user message, as
`metadata.runOptions`, and every request of the turn carries that copy. A change in the picker
while a turn runs therefore never reaches it. A retry, regenerate or edit uses the copy recorded
on its user message.

```typescript
// Replace the value - the chat reads it once per send.
chatModel.runOptions = {documentIds: selectedIds, profile: 'thorough'};
```

### Stop or detach a turn

| Action | The reply | The run on the server |
|--------|-----------|-----------------------|
| `stop()` | Kept, as `aborted` | The chat asks the transport to cancel it, if a step is in flight |
| `detach()` | Kept, as `aborted` | In server mode it goes on, and the reply gets `metadata.detached: true` |
| `clear()`, `loadMessages()` | Discarded | In server mode it goes on |
| `destroy()` | Discarded | In server mode it goes on |

In client mode, there is no run to leave behind. A detach, a clear and a load only close the
connection, and the chat asks for no cancel.

A detached reply keeps the server's unfinished tool calls and sub-agents open, as the server may
still finish them. Calls to a tool of the chat with an `execute`, or an interactive one, close as
interrupted, as the turn that would run them is over. The same holds for the last reply of a
history loaded with `loadMessages()`, if it is detached. A reload of the thread later shows the
server's answer.

When the next turn starts, a detached reply becomes `complete`, without `metadata.detached`. Its
open work closes as "No result - the conversation moved on", so that the history a request sends
has a result for every call.

A stop closes the open work as cancelled. Each open call becomes `output-error`, or
`output-denied` if it waited for approval, and gets `cancelled: true`. Views then show it as
cancelled, not failed. Use `isToolCallCancelled()` and `isToolCallFailed()` to tell the two apart.

The turn's signal aborts with a `ChatAbortError`. Its `name` is `AbortError`, and its `reason` says
what ended the turn, such as `stop` or `detach`. A client tool can read it from
`context.signal.reason`.

### Send while a reply runs

By default the composer shows Stop in place of Send while a reply runs, and a send waits for the
reply to end. If your backend can end a running turn to start another, set `sendWhileBusy`:

```typescript
new ChatModel({transport, historyMode: 'server', sendWhileBusy: 'stopAndSend'});
```

Once the draft has content, Enter and Send then stop the reply and start the next turn at once. The
stopped reply ends as after `stop()`: `aborted`, with its finished work kept and its open calls
cancelled. `onTurnComplete` runs for it first, and a send from there does nothing, because the
user's message is next. `isBusy` stays true throughout. A draft that cannot go, such as while a send
blocker gives a reason, never stops a reply.

In server mode, a send can stop a reply only once the server reports the turn, with `RUN_STARTED`.
Until then the composer shows Stop and keeps the draft, so that the server never misses a message.
Report `RUN_STARTED` as soon as your backend has saved the user's message. In client mode each
request holds the whole conversation, so a send waits only for the turn's request to go out.
`canStopAndSend` on the `ChatModel` says when a send can stop the reply.

Only the composer stops a reply. A follow-up chip, a generative UI button or your own `sendAsync()`
still does nothing while a reply runs. To let a call of your own stop it, set `stopAndSend`. It
works only in a chat with `sendWhileBusy: 'stopAndSend'`:

```typescript
await chatModel.sendAsync({text: 'Only look at 2026', stopAndSend: true});
```

The chat records the link between the two turns in two places:

- **The request** names the run that the message stopped, as `stoppedRunId`. A server can carry on
  from that run's work. See
  [Carry on from a stopped run](../transport/README.md#carry-on-from-a-stopped-run).
- **The user message** gets `metadata.stopAndSend: true`. Save it with your history, and set it as
  you load. A message sent after a plain Stop, or after a reply failed, gets no mark.

By default the stopped reply shows on its own, above the follow-up. If your server carries on from
its work, the message list can show both as one reply. See
[Show stopped work in the follow-up's reply](../desktop/cmp/chat/README.md#show-stopped-work-in-the-follow-ups-reply).

### Rate a reply

Give the chat a `feedback.submitAsync` to send ratings to your backend. `submitFeedbackAsync()`
stores the rating on the message at once, as `metadata.feedback`, then sends it. If the submit
fails, the rating reverts and `feedbackErrors` records the error, with no toast. A rating the user
gave since then stays. History restores a rating from the same key.

```typescript
new ChatModel({
    transport,
    feedback: {
        submitAsync: spec => XH.postJson({url: 'chat/feedback', body: spec}),
        requireComment: true
    }
});

await chatModel.submitFeedbackAsync(message.id, 'negative', 'The rate is out of date.');
await chatModel.submitFeedbackAsync(message.id, null); // Clear the rating
```

The submitter gets a `ChatFeedbackSpec`, which names the thread, the message and the run, with the
rating and the comment. The rated `ChatMessage` comes as a second argument, for a backend that
needs the answer's text. Post the spec, not the message, as the request body. `XH.postJson()` fails
unless the endpoint returns a JSON body or a 204 status.

With no `submitAsync`, the chat uses the submitter that a thread layer passes to
`setFeedbackSubmitter()`. `canSubmitFeedback` is false when there is neither, and
`submitFeedbackAsync()` then throws.

By default the user can rate every reply, change or clear a rating, and add a comment. Match the
options to what your backend accepts. `submitFeedbackAsync()` throws for a rating they refuse. See
`ChatFeedbackConfig` for all of them.

| If the backend... | Set | Effect |
|---|---|---|
| Takes no comments | `allowComment: false` | The thumbs offer no comment form. |
| Rejects a thumbs down with no comment | `requireComment: true` | A thumbs down saves only with a comment. Applies only with `allowComment`. |
| Cannot remove a rating | `clearable: false` | A click on the chosen thumb does not clear it. |
| Treats each rating as an event, such as one that sends a notification | `allowChange: false` | The rating locks once it saves. A comment can still follow. |
| Cannot rate some replies, such as those with no server id | `canRate` | A reply it turns down shows no thumbs, and no rating from history. |

See [Collect feedback](../desktop/cmp/chat/README.md#collect-feedback) for the form.

A conversation that is not a `ChatModel` takes feedback through a `ChatFeedbackHost`, which the
desktop `ChatFeedbackControls` render over. See
[Collect feedback without a ChatModel](../desktop/cmp/chat/README.md#collect-feedback-without-a-chatmodel).

`feedbackDrafts` holds the comment typed in an open form, by message id, until it is sent. A
half-typed comment and a send in progress then survive a redraw of the message list.
`ChatThreadsModel` keeps the unsent drafts of a thread the user leaves, and gives them back when
the thread loads again.

### Clean up model text

`textTransform` rewrites the text of a reply before the chat stores it, for example to strip
markup that a model leaks. It gets all of a part's text so far on each change, and the final text
once more with `isStreaming: false`. Keep it pure and fast, because it runs on every flush.

```typescript
new ChatModel({
    transport,
    textTransform: text => text.replace(/<thinking>[\s\S]*?(<\/thinking>|$)/g, '')
});
```

It does not apply to user messages, or to messages loaded as history.

### Track turns

Set `track: true` to record each finished turn with Hoist activity tracking. Pass
`{category, severity, logData}` in its place to change how the entries are recorded. Each turn
tracks once, with its timing, counts, finish reason and ids. A saved rating tracks too. An entry
never holds message or comment text.

```typescript
new ChatModel({transport, track: {category: 'Portfolio Assistant'}});
```

See `ChatModelConfig.track` for what an entry holds.

### Ask for approval before a tool runs

Set `needsApproval` on a client tool. Use a function to decide per call.

```typescript
const placeOrder: ChatToolSpec = {
    name: 'place_order',
    description: 'Place an order for a security.',
    parameters: ORDER_SCHEMA,
    needsApproval: input => input.quantity * input.price > 10_000,
    approvalPrompt: ({side, quantity, symbol}) =>
        `${side} ${fmtNumber(quantity, {asHtml: true})} ${symbol} at market?`,
    execute: input => this.orderService.placeOrderAsync(input)
};
```

The call moves to `approval-requested` and the turn pauses. The desktop tool call card asks the
tool's `approvalPrompt`, or a generic "Allow this action to run?". Its Allow and Deny buttons call
`approveToolCallAsync()` and `denyToolCallAsync()`. When no call waits any longer, the turn resumes.
The chat runs approved calls and tells the model about denied ones, with the reason given to
`denyToolCallAsync()` or a default text.

Write `approvalPrompt` in the user's terms. Say what the call does, and name any work it
discards, such as "Discard unsaved changes and reset the dashboard?". A function of the input
may return rich content, such as an order ticket. A `renderer` on the tool also shows in the
card while it waits, under the prompt.

To show what a call will change, set `preview` to a function of the input. Its result shows under
the prompt, such as "Will remove 3 widgets: Map, News and Chart." For a tool with
`display: 'inline'`, `preview: true` renders the call's own output while it waits.

The time a turn waits for the user does not count toward the reply's `metadata.elapsedMs`.

The Approval page of Toolbox asks for approval of an order, and shows it as a ticket. See
`client-app/src/desktop/tabs/chatkit/conversations/approvalDemo.ts`.

#### Let the user allow a tool for the conversation

For a tool whose calls are frequent and easy to undo, set `canAllowForConversation`. Its approval
card then offers Allow for this conversation beside Allow. That approves the call, and every
other call of the tool waiting in the same step. Later calls of the tool run with no approval.

```typescript
const moveWidget: ChatToolSpec = {
    name: 'move_widget',
    description: 'Move a widget on the dashboard.',
    parameters: MOVE_SCHEMA,
    needsApproval: true,
    canAllowForConversation: true,
    execute: input => this.dashModel.moveWidget(input)
};
```

The choice lasts until the chat clears or loads another thread, so a conversation loaded again
asks again. A reload of the same thread id, as the thread layer makes, keeps it.
`ChatModel.allowedTools` names the tools the user allowed, and `resetAllowedTools()` forgets them,
all or one by name. Removing the setting from a spec makes its calls ask again at once.

An allowed tool skips `needsApproval` entirely, a function included. A tool that asks only for some
inputs, such as orders over a limit, would stop asking for those too. Leave the setting off such a
tool. A call that runs under the allowance carries no `approvalReason`.

The choice is the chat's alone. A server agent's approvals, through interrupts, ask call by call.
In code, `approveToolCallAsync(id, reason, {forConversation: true})` does what the button does.

### Send live context with every step

A model that acts on part of the app needs to see its current state. That includes the changes its
own tools made in the step before. Give the chat a `ChatContextProvider` for each part of the app.
Each one runs before every step, and its result travels as `ChatRunRequest.context`:

```typescript
new ChatModel({
    transport,
    tools,
    contextProviders: [
        {
            name: 'grid',
            description: 'Current state of the Positions grid.',
            getContext: () => ({
                columns: map(gridModel.getVisibleLeafColumns(), 'colId'),
                sortBy: gridModel.sortBy.map(it => it.toString())
            })
        }
    ]
});
```

`getContext` returns text or an object, and it may be async. Return null to send nothing for a
step. A provider that throws fails the turn. Each codec sends the context in its own format: an
AG-UI `context` entry, or tagged text after the history. See
[`/transport/`](../transport/README.md).

Context leaves the browser on every step and counts toward the token budget. Describe structure,
such as columns, sorts and widgets, rather than row values, unless the app chooses to send data.

### Share state with an agent

An agent can share its state with the app: its to-do list, the status of its sub-agents, or any
other value. `ChatModel.agentState` holds that state, as a plain JSON value. It is an empty object
until the agent or the app sets it, and it is never null.

The agent changes the state as a turn runs. An AG-UI `STATE_SNAPSHOT` event replaces it. A
`STATE_DELTA` event patches it, with a JSON Patch on the state the chat holds. A patch applies
whole or not at all. One that does not apply changes nothing, with a console warning, and the
turn goes on. Every request carries the state as it then stands, as `ChatRunRequest.agentState`,
and `AgUiCodec` sends it as the run's `state`. A backend that sends snapshots therefore gets its
whole state back with every run, and with every step of a tool loop.

`agentState` is observable, and each change replaces the value. A change that leaves it equal
keeps the value held, so text that streams does not render its readers again. A component of the
app can render it beside the chat:

```typescript
const todoPanel = hoistCmp.factory<TodoPanelModel>(({model}) => {
    const todos = model.chatModel.agentState.todos ?? [];
    return panel({
        title: 'Plan',
        children: todos.map(it => div({key: it.id, children: `${it.status} - ${it.content}`}))
    });
});
```

The kit does not read the state, so its shape is the agent's own. Check the shape before you
render it, because the agent can set any JSON value. For an agent's null snapshot, the chat holds
an empty object, and sends that with the next run.

The Shared State page of Toolbox shows a plan that both the agent and the user edit. See
`client-app/src/desktop/tabs/chatkit/conversations/sharedStateDemo.ts`.

#### Change the state between turns

The app changes the state with `setAgentState()`. The chat holds a plain JSON copy of the value
given, so a MobX observable in it is safe. The next request carries the change, and the agent's
later patches apply to it.

```typescript
removeTodo(id: string) {
    const {chatModel} = this,
        state = chatModel.agentState;
    if (!chatModel.canSetAgentState) return;
    chatModel.setAgentState({...state, todos: state.todos.filter(it => it.id !== id)});
}
```

`setAgentState()` works only while no turn runs, so that the agent and the app never write at
the same time. Read `canSetAgentState` first, for example to disable an editor. Otherwise the
call logs a warning and does nothing:

- **While a turn runs in the chat.** That includes a client tool's `execute`, which runs within
  its turn. A tool tells the agent of a change through its result.
- **While a turn runs on the server** that the chat does not follow, as after a page reload.
  The chat cannot send then, and the load that follows the turn would discard the change.

A turn paused for the user is not running, so the app can change the state before the user
answers. The chat sends the state as it stands on a retry, a regenerate or an edit, and never
rolls it back.

**Avoid:** mutating the state in place. The chat and its observers compare values, so a change in
place renders nothing. Build a new value for each change.

#### Send the app's values with every run

Some values are the app's own, and every run must carry them, such as the current selection.
Give the chat a `prepareAgentState` function. It runs before each step, with the state the chat
holds and the step's request. Its result becomes the chat's state, and the request carries it:

```typescript
new ChatModel({
    transport,
    prepareAgentState: state => ({...state, selectedSector: this.selectedSector})
});
```

The function runs for every thread and after every `clear()`, so the values are never missing.
Return a new value, and never change the one given. Use it for values the agent reads from its
state. Send a value that only informs the agent as `context`, and one for the server alone as
the codec's `forwardedProps`.

#### Keep the state across a reload

The chat does not store the state. `clear()` and `loadMessages()` reset it to an empty object,
and so discard a change that no request carried. The backend owns the state. For a backend that
sends a snapshot at the start of each run, nothing more is needed. Other backends need the state
back from the app:

- **To show it as soon as a thread opens.** Until the agent's next snapshot, the chat holds an
  empty object.
- **For a backend that takes the request's `state` as its base.** An empty state then starts
  the agent from nothing.

Give the state back where the history loads:

- With a thread layer, return it from the store as `agentState`, with the messages. See
  [Restore an agent's shared state](../threads/README.md#restore-an-agents-shared-state).
- Without one, pass it to `loadMessages()` as `opts.agentState`. For a chat built with
  `initialMessages`, pass it as `agentState` in the config. The config value serves the chat's
  first thread only.

`replayChatEvents()` rebuilds replies, and skips state events. A backend that stores only
events must still return the thread's state, through one of these paths.

### Return result sets from a tool

A client tool can wrap its result with `chatToolResult()`, to pass the chat options with it. Its
`artifacts` option holds the result sets the tool produced, for generative UI components to show
by reference. The model gets the plain result.

```typescript
const queryTrades: ChatToolSpec = {
    name: 'query_trades',
    description: 'Run a query over the trades. Returns the id of its result.',
    parameters: QUERY_SCHEMA,
    execute: async ({query}) => {
        const {id, columns, totalRows} = await this.tradeService.runQueryAsync(query);
        return chatToolResult(`Saved ${totalRows} rows as ${id}.`, {
            artifacts: [{id, columns, totalRows}]
        });
    }
};
```

See [Show data by reference](../genui/README.md#show-data-by-reference).

### Choose how tool calls display

Set `display` on a `ChatToolSpec`. Each tool sets its own, and a reply can mix them.

| `display` | Shows each call as | Use it for |
|-----------|--------------------|------------|
| `card` | A quiet row with title, summary and status, that opens to the input and output, or to the `renderer` output. Consecutive calls of one step fold into one row, such as "Used 3 tools". | Replies with a few calls. The default. |
| `inline` | The `renderer` output alone, in the reply. With no `renderer`, the output itself once the call has one, as markdown if it is text. A status shows only while the input streams, or once the call fails, is denied or is cancelled. A call that waits for approval shows the approval panel. | Tools that show UI, such as the tools of a `ChatUiCatalog`. A tool whose result is the answer. |
| `timeline` | A row in the reply's activity timeline, one compact block for the whole run. Text between two timeline calls folds into the block as narration. A call that waits for an answer shows as its card under the block's line. | Agents that make many calls per reply. |
| `hidden` | Nothing, unless the call waits for the user to approve or answer it. Hidden calls count in no summary. | Bookkeeping calls the user has no use for. |

```typescript
const searchFilings: ChatToolSpec = {
    name: 'search_filings',
    displayName: 'Search filings',
    display: 'timeline',
    summary: ({input}) => input?.query
};
```

That spec declares a backend tool, for display only. An inline call can also show quiet buttons
under its output, with `captionItems`. See
[Activity timeline](../desktop/cmp/chat/README.md#activity-timeline) for the timeline, and
[Render a tool call as UI](../desktop/cmp/chat/README.md#render-a-tool-call-as-ui) for renderers.

A backend reports each sub-agent it starts with AG-UI's `SUBAGENT_STARTED` event. The chat holds
it as a data part, with a `ChatSubagentData`, and the timeline gives it a row:

- A call that a sub-agent makes defaults to `timeline`, and nests under the sub-agent's row.
- The call that started a sub-agent, such as a `task` call, hides. The sub-agent's row stands for
  it, unless the call fails.
- Until the sub-agent starts, that call shows on its own. Give its tool `display: 'timeline'` to
  keep it out of a card meanwhile.

To show an agent's plan, see
[Show an agent's plan](../desktop/cmp/chat/README.md#show-an-agents-plan).

### Let the user answer a tool call

An interactive tool has no `execute`. The user answers each call through the tool's `renderer`,
and the renderer passes the answer to `addToolOutputAsync()`. The answer becomes the tool
result for the model.

```typescript
const askUser: ChatToolSpec = {
    name: 'ask_user',
    description: 'Ask the user to choose one of several options. Returns the chosen option.',
    parameters: {
        type: 'object',
        properties: {
            question: {type: 'string'},
            options: {type: 'array', items: {type: 'string'}}
        },
        required: ['question', 'options']
    },
    interactive: true,
    displayName: 'Question',
    // Renders as a component of its own, with the call and a stable render context.
    renderer: (part, {chatModel}) => {
        const {question, options} = part.input ?? {};
        if (part.state === 'output-available') return div(`You chose: ${part.output}`);
        if (part.state !== 'input-available') return div(part.errorText ?? question);
        return div(
            div(question),
            hbox(
                (options ?? []).map(option =>
                    button({
                        key: option,
                        text: option,
                        onClick: () => chatModel.addToolOutputAsync(part.id, option).catchDefault()
                    })
                )
            )
        );
    }
};
```

**Avoid:** an interactive tool with no `renderer`. The default tool call card has no controls
for an answer, so the turn waits with no way for the user to resume it. `ChatModel` logs a
warning for such a tool when it is created.

### Answer an agent's questions

A server agent asks the user a question, or asks to run a tool, by ending its run with the AG-UI
1.0 `interrupt` outcome. The chat pauses the reply, and answers in the next run's `resume` list.
`chatPanel` and `chatMessageList` render the questions at the foot of the reply. An approval shows
on its tool call. Most apps write no code for this.

Each interrupt is a `ChatInterrupt`, kept in the reply's `metadata.interrupts` with the user's
response. While the reply waits, `pendingInterrupts` lists them, and `openInterrupts` lists those
with no response yet. To answer from your own UI:

```typescript
const {chatModel} = this,
    [region, budget] = chatModel.openInterrupts;

chatModel.answerInterrupt(region.id, {region: 'EU'}); // In the shape of its responseSchema
chatModel.declineInterrupt(budget.id); // Abandon one
await chatModel.submitInterruptsAsync(); // Resume, once each has a response
```

AG-UI requires the next run to cover every interrupt of the last interrupted run. The chat makes
sure it does:

- A new message, retry, regenerate or edit declines the open interrupts, in its first request.
- `stop()` declines them, and the next request carries the declines. A stop during the resumed
  run declines its answers too, so an answer that may have reached the server never goes twice.
- An interrupt past its `expiresAt` goes as declined, whatever the user answered.
- A resumed run that fails keeps the answers, and Try Again sends them again.

A server tool call that an interrupt asks to approve waits in `approval-requested`, marked
`awaitsResume`. `approveToolCallAsync()` and `denyToolCallAsync()` answer it, in the shape its
`responseSchema` asks for, or as `{approved}` when it has none. A denial is an answer, not a
decline. The result of an approved call comes from the server, once the run resumes.

The transport must carry the `resume` list. `AgUiCodec` and `ScriptedChatTransport` do, and so
report `supportsInterrupts`. A run that ends with interrupts on any other transport fails, with
code `unsupported-interrupt`. A LangGraph agent emits the interrupt outcome only with its
AG-UI adapter's `emitInterruptOutcome: true`.

`loadMessages()` restores the open interrupts of a reloaded conversation, from its last reply. Save
a paused reply as well as a finished one, for example from `onTurnPause`, to keep the questions
across a reload. In server mode, the backend reports them in the history it loads, on a `paused`
reply with `metadata.interrupts`.

The Agent Questions page of Toolbox shows questions with several response schemas. See
`client-app/src/desktop/tabs/chatkit/conversations/interruptsDemo.ts`.

### Persist and restore a conversation

`getMessageSpecs()` returns the conversation as plain objects. `loadMessages()` restores it as a
new thread, or under the `threadId` you pass. Save from a reaction to the thread and its
messages that skips while a turn is busy. It then saves each finished or paused turn, and a
`clear()`, but not every streamed change.

```typescript
constructor() {
    super();
    this.chatModel = new ChatModel({transport: this.createTransport()});

    const saved = XH.localStorageService.get(STORAGE_KEY);
    if (saved) this.chatModel.loadMessages(saved.messages, saved.threadId);

    this.addReaction({
        track: () => [this.chatModel.threadId, this.chatModel.messages, this.chatModel.isBusy],
        run: () => {
            if (!this.chatModel.isBusy) this.save();
        }
    });
}

private save() {
    const {threadId} = this.chatModel;
    XH.localStorageService.set(STORAGE_KEY, {threadId, messages: this.chatModel.getMessageSpecs()});
}
```

**Avoid:** saving only in `onTurnComplete`. A `clear()` with no turn running fires no turn, so a
reload restores the cleared chat. A `clear()` during a turn fires `onTurnComplete` just before
the wipe, so it saves the old messages.

A restored message that was still `pending` or `streaming` becomes `aborted`, and its unfinished
tool calls fail. A turn paused at the end of the history stays paused, so the user can still
answer it. If the user sends a new message instead, the chat closes the waiting calls. It denies
the approvals and fails the rest, so the history stays valid for the model.

Use `initialMessages` in the config for a greeting, or for history built in code. A
`ChatMessageSpec` takes `content` as a shorthand for one text part:
`{role: 'assistant', content: 'Hi! How can I help?'}`. The config does not restore an agent's open
questions, so load a saved conversation with `loadMessages()`.

`clear()` removes all messages and starts a new thread. Both `clear()` and `loadMessages()` stop
any turn in progress.

The message specs do not hold the agent's shared state. See
[Keep the state across a reload](#keep-the-state-across-a-reload).

### Handle errors and finish reasons

A run error is part of the conversation. The failed message gets status `error`, and the chat sets
`lastError` and status `error`. The desktop kit shows the failure in the reply, and offers the next
action above the composer. It does not raise an exception dialog.

```typescript
this.addReaction({
    track: () => this.chatModel.lastError,
    run: error => {
        if (error instanceof ChatRunError && error.code === 'overloaded_error') {
            XH.warningToast('The model is busy. Wait a moment, then click Try Again.');
        }
    }
});
```

`lastError` is a `ChatRunError` for an error that the run reported, or that the kit raised itself.
Its `code` is the backend's own, one of the kit's, or null. See `ChatRunError.code` for the kit's
codes, such as `incomplete-stream` for a stream that ended early. Any other error is the one
thrown, such as a Hoist `FetchException` for a 500 from the server.

The failed message records the code as `metadata.errorCode`. The code, with `metadata.retrySafe`
and `metadata.retryAfterSeconds`, decides what the chat shows and which action it offers. See
[Recover from a failed reply](#recover-from-a-failed-reply). Two codes that a backend can send have
a display status of their own: `interrupted`, for a run that the server lost, and `cancelled`, for
one that it ended on purpose.

A thrown error that is not an abort also goes to `XH.handleException` with `showAlert: false`, so
Hoist logs it. A tool that throws does not fail the turn.

A finished assistant message records why the model stopped, as `metadata.finishReason`:

| `finishReason` | Meaning |
|----------------|---------|
| `stop` | The model finished its answer. |
| `length` | The reply hit the token limit or the context window. |
| `tool-calls` | The step ended to call tools. The final step of a turn rarely ends this way. |
| `content-filter` | The model refused, or a filter stopped it. |
| `cancelled` | The server cancelled the run. The reply ends as stopped. |
| `other` | Any other reason the backend gave. |
| `max-steps` | The turn hit `maxSteps`. The kit sets this value itself. |

The codec maps the provider's own reason to these values, and keeps the raw value as
`metadata.stopReason`. Check them in `onTurnComplete`:

```typescript
onTurnComplete: message => {
    if (message.metadata.finishReason === 'length') {
        XH.warningToast('The reply was cut off. Ask the assistant to continue.');
    }
}
```

See `ChatMessageSpec.metadata` for the other keys the kit records, such as `elapsedMs` and `usage`.

### Render data parts

A data part carries content that the app or a protocol defines, keyed by `dataType`. The backend
sends one as an `xh.chat.data` event or an AG-UI `ACTIVITY_SNAPSHOT`. Register a renderer per
`dataType`. A part with no renderer shows as JSON.

```typescript
new ChatModel({
    transport,
    dataRenderers: {
        'price-chart': (part, context) => priceChart({symbol: part.data.symbol})
    }
});
```

The chat renders each renderer as a component of its own, so a renderer may call hooks, such as
`useLocalModel()` for a model it owns. Its `context` stays the same object while the message
streams, so a part re-renders only when it changes. See `ChatPartRenderContext`.

See [Protocols](../docs/protocols.md) for how data parts carry generative UI.

### Show an agent's activities

An agent does more than call tools. It may load a skill, or pick a route. A backend sends such an
activity as an AG-UI `ACTIVITY_SNAPSHOT`, whose `activityType` becomes a data part's `dataType`.
Give the chat a `ChatActivitySpec` for the type to show each one as a row in the activity
timeline, as a peer of the tool calls there:

```typescript
new ChatModel({
    transport,
    activities: [
        {
            dataType: 'skill',
            display: 'timeline',
            displayName: 'Loaded skill',
            icon: Icon.book(),
            summary: part => part.data.skillName,
            noun: 'skill'
        }
    ]
});
```

The row shows the icon, the `displayName` and the `summary`. Like `summary`, `icon` can be a
function of the part, for an icon per part, such as one for each skill. It has no status or time,
as an activity happens at one moment. It opens to the data renderer registered for the type, else to
the part's data as JSON. The `noun` counts the type in the timeline's done line and the reply's
announcement, as in "Used 5 tools, 2 skills and 1 agent". A type with no `noun` shows rows but
counts in no summary.

`display` takes one of three values:

| Value | Shows each part as |
|-------|--------------------|
| `inline` | The output of its data renderer, in the reply, else its data as JSON. The default, and how every data part shows with no spec. |
| `timeline` | A row in the reply's activity timeline, among its tool calls. |
| `hidden` | Nothing. Hidden parts count in no summary. |

A `timeline` activity with a `subagentRunId` nests under that sub-agent's row. AG-UI carries the
field on `ACTIVITY_SNAPSHOT`, and `xh.chat.data` takes it too. A data part with no spec stays
inline, whichever agent sent it, so a sub-agent's form or card never moves into a closed row.

The kit defines no activity types of its own. Skills and routes are the app's to name, so a
backend with its own event, such as a `skill_loaded`, translates it in its codec.

### Send a fixed "not found" reply

A backend whose search matched nothing can send a data part of type `xh.chat.noAnswer` in place of
an answer. Its `data` is a `ChatNoAnswerData`, which names the documents searched. The desktop
message view renders it from a fixed template, with no sources list and no Regenerate, so that it
never reads as a generated answer. A renderer registered for the type replaces the template.

```typescript
// In a scripted transport, for a demo or a test.
noAnswerEvents({documents: [{name: 'Q3 Credit Policy'}, {name: 'Collateral Schedule'}]});
```

Send it only when the backend reports that a search ran and found nothing. Some backends mark
every reply with no sources the same way, small talk included. A greeting would then read as "not
found". For such a backend, keep the backend's own text and send no fixed reply.

### Side panel

`ChatSidePanelModel` holds the one request that the side panel shows beside the chat: a document,
a table or a chart. See `ChatSidePanelRequest` for each kind. Opening a request replaces the last.
Close returns focus to the element that opened it, such as a citation marker. The kit renders
tables and charts itself, as the full tier of a generative UI card. See
[`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md). The kit has no document viewer. The app
supplies one as `documentRenderer`, and the kit draws the panel's frame and status around it.

```typescript
const sidePanel = new ChatSidePanelModel({
    documentRenderer: (request, panel) =>
        documentViewer({
            documentId: request.source.metadata.documentId,
            page: request.page,
            passage: request.passage,
            onStatus: status => panel.setDocumentStatus(status)
        })
});
```

A component reaches the panel through `ChatSidePanelHost`, a narrow interface, found in Hoist's
model context with `isChatSidePanelHost`. `ChatWorkspace` publishes its model's `sidePanel`. In a
layout of the app's own, hold a `ChatSidePanelModel` on a model above the chat, and render it with
the desktop `ChatSidePanel`.

The viewer reports its progress with `setDocumentStatus()`. The panel shows it in a strip under
its toolbar, never over the document:

| `state` | The panel shows |
|---|---|
| `opening` | A mask over the body, "Opening document…". If it takes long, "Still opening…", with the size if the status gives it |
| `locating` | "Locating passage…" in the strip |
| `located` | No strip. A screen reader hears the page, if the status gives it |
| `likelyPage` | "Opened the most likely page." with Copy Excerpt |
| `notLocated` | "Couldn't locate the passage. Showing from the start." with Copy Excerpt |
| `error` | Why, with only the actions that can work. Download if the viewer gives it. Retry if the viewer gives it and the status is not a 4xx |
| `null` | The document as it is: no strip, no mask and nothing announced |

A viewer that never looks for the passage, such as the browser's own PDF viewer in an iframe,
reports `opening` while the file loads, then `null` once it shows. `notLocated` would read as a
failed search that never ran. Each new request starts with no status.

### Use the composer without a ChatModel

`ChatModel` implements `ChatComposerHost`, the members a composer needs from its conversation.
Implement it yourself to use the composer over your own state, such as an "Ask the assistant"
box that sends elsewhere. Only `isBusy` and `sendAsync()` are required.

```typescript
class NotesModel extends HoistModel implements ChatComposerHost {
    @bindable accessor isBusy = false;

    @managed readonly composerModel = new ChatComposerModel({host: this});

    async sendAsync({text}: ChatSendSpec) {
        this.isBusy = true;
        try {
            await this.saveNoteAsync(text);
        } finally {
            this.isBusy = false;
        }
    }
}
```

The composer calls `sendAsync()` only when `canSend` is true, and clears its draft as it calls.
Stop, saved drafts and the desktop status region need the turn loop, so they work only when the
host is a `ChatModel`. Render the model with a desktop `chatComposer`. See
[Use the composer without a ChatModel](../desktop/cmp/chat/README.md#use-the-composer-without-a-chatmodel).

`ChatModel` also implements `ChatTranscript`, the read-only conversation that the desktop message
list can show in its place. Only `messages` is required. Its optional members, such as `getToolSpec`
and `getActivitySpec`, say how calls and activities display. `isChatModel()` tells a `ChatModel`
from a plain transcript. See
[Show messages without a ChatModel](../desktop/cmp/chat/README.md#show-messages-without-a-chatmodel).

### Recover from a failed reply

The composer's status region holds the thread's next action. `ChatComposerModel.getStatus()`
reads it as a `ChatComposerStatus`, with a `type`, a `reason` and at most one `action`.
`getChatComposerStatus()` is the same reading as a pure function, and its doc comment gives the
order in which one status wins over another. The desktop `ChatStatusRegion` shows a line only for
what stops a send or needs the user's action. See
[Recover from a failed reply](../desktop/cmp/chat/README.md#recover-from-a-failed-reply).

The action for a failure depends on whether a resend is safe. `isChatRetrySafe(message,
historyMode)` decides it:

- A reply's `metadata.retrySafe`, when set, decides: the server's `RUN_ERROR` sets it, or an app
  that rebuilt the reply. Otherwise a failure is retry-safe, but for the rules below.
- In server mode, the kit's own `stalled`, `incomplete-stream` and `invalid-stream` errors are
  not retry-safe, because the server may still be running the turn.
- In server mode, a stream that throws, such as on a network reset or a gateway timeout, records
  `metadata.errorCode: 'connection-lost'`, which is not retry-safe either. A 4xx response is the
  exception: the server refused the request, so nothing ran. So is a failure before the request
  went, such as a `headers` function that could not get a token: the kit's HTTP transports report
  when they send, with `ChatRunRequest.onRequestSent`. A custom transport opts in with
  `reportsRequestSent`.

A retry-safe failure offers Try Again, through `retryAsync()`. One that is not offers Refresh
Status, through `refreshStatusAsync()`, when the host can refresh. Without a refresher, it
offers Try Again and says the run may still be running.

`ChatThreadsModel` supplies the refresher for each chat it opens. It reloads the thread, and first
detaches a turn that is still running. While it checks on a turn by itself, a failure that is not
retry-safe offers no action. Without a thread layer, supply a refresher with
`setStatusRefresher()`:

```typescript
chatModel.setStatusRefresher(() => this.reloadConversationAsync());
```

For a retry-safe failure with `retryAfterSeconds`, the composer waits out the time the server
asked for, as `retryWait`, and disables Send meanwhile. The wait runs from the end of the turn,
`metadata.endedAt`, so time paused for the user does not count. A mounted status region counts
it down and retries at zero, through `retryDueAsync()`. A region that mounts after the wait ran
out retries then. Two regions on one composer retry once. `cancelRetry()` stops the wait, and the
region then offers Try Again. A chat with no status region never retries by itself.

The composer retries on its own only a few times in a row. After that, a failure offers Try Again
only. A send or a reply that completes starts the count again. A chat with `allowRetry` false
offers no Try Again and never retries on its own - see
[Hide Edit, Regenerate and Try Again](#hide-edit-regenerate-and-try-again).

### Keep drafts

By default the composer saves its draft text per thread through `XH.localStorageService`, which
keys it by app and user. It saves after each pause in typing, and when it is destroyed. Saved
drafts need a thread, so only the composer of a `ChatModel` has them.

- When the thread opens again, the composer restores the text, and `restoredDraft` holds it
  for the notice. The notice goes on the first change to the text, after a few seconds, or on
  `discardDraft()`.
- When a chat moves to another thread outside a turn, as on `clear()` or `loadMessages()` with a
  new thread id, the composer keeps the old thread's draft. It then shows the new thread's draft,
  or empties. Attachments go with the move.
- The saved draft goes when its message sends, or when the draft is cleared.
- When a new thread adopts the id the backend gives it, the draft moves to that id.
- `ChatThreadsModel` removes the saved drafts of the threads it deletes.
- Attachments stay in memory only.

Set `drafts: 'memory'` for a short-lived chat, such as a component helper. The composer then keeps
each thread's draft in memory, and saves nothing. To make it the default for the app, set
`ChatKit.defaults.drafts`.

```typescript
new ChatModel({transport, composer: {drafts: 'memory'}});
```

### Clear the kit's local data

`ChatKit.clearLocalData()` removes all of the kit's local data for the current user, such as
every composer draft. `ChatKit.clearLocalData(threadIds)` removes the drafts of those threads
only. `XH.localStorageService` keys each draft by app and user, so another user never sees it.
An app therefore need not call this on logout.

Call it when the app itself should forget drafts:

- A "Forget my drafts" action in the app's settings.
- Threads the app deletes outside `ChatThreadsModel`, which clears the drafts of its own deletes.

```typescript
// The app deleted these threads through its own service.
ChatKit.clearLocalData(deletedThreadIds);
```

### Announce to screen readers

The kit speaks to screen readers through one announcer, `chatAnnouncer`. The desktop message list
is a `role="log"` region with `aria-live="off"`, so tokens never reach a screen reader. The list
renders the announcer's two hidden live regions instead, one polite and one assertive, and reads
each reply once as it finishes. The composer renders them too, so that a layout with no list
still speaks:

> Credit Analyst replied after 7 tools, 42 seconds. HY Credit is the only desk over 90% of its
> limit. Continues in the message.

An app component in the chat can speak through the same announcer, so its words keep their place
in line:

```typescript
chatAnnouncer.announce('Approval needed: Insert 2 rows into risk_notes.');
chatAnnouncer.announce('Reply failed: model request timed out.', 'assertive');
```

Polite announcements keep a short gap between them, and those that wait meanwhile join into one.
Assertive ones never wait. Use `assertive` for failures only. Announce what the user must know
once. Never announce tokens, status words, elapsed time or countdown seconds.

Each announcement fills the regions of one component, the newest visible one when it is made. A
component that mounts later never reads it, so a thread switch does not repeat the last thread's
words.

`chatAnnouncer.withdraw(text)` takes back an announcement whose news no longer holds, such as a
status that has passed. A user who browses to the region then does not read it.

## Extension Points

- **Tools** - add client, interactive and backend tools with `ChatToolSpec`. See
  [Let the model act on the app with client tools](#let-the-model-act-on-the-app-with-client-tools),
  [Let the user answer a tool call](#let-the-user-answer-a-tool-call) and
  [Choose how tool calls display](#choose-how-tool-calls-display).
- **Data renderers** - draw app content and generative UI from data parts with `dataRenderers`. See
  [Render data parts](#render-data-parts).
- **Text renderer** - draw reply text yourself, in place of the kit's markdown, with
  `textRenderer`. See
  [Render reply text yourself](../desktop/cmp/chat/README.md#render-reply-text-yourself).
- **Activities** - show an agent's own events in the timeline with `activities`. See
  [Show an agent's activities](#show-an-agents-activities).
- **Transports and codecs** - connect to any backend. See [`/transport/`](../transport/README.md).
- **Live context** - describe the app to the model with `contextProviders`, or with a system prompt
  function on the codec. Both run before every step, so they see changes that tools made earlier in
  the turn. See [Send live context with every step](#send-live-context-with-every-step).
- **Agent state** - add the app's values to the state an agent shares, with `prepareAgentState`. See
  [Send the app's values with every run](#send-the-apps-values-with-every-run).
- **Metadata** - record app data on a user message through `ChatSendSpec.metadata`. A backend
  adds keys to an assistant message through the `metadata` of `RUN_FINISHED`. See
  [Send messages](#send-messages).
- **Text transform** - rewrite model text before it is stored, with `textTransform`. See
  [Clean up model text](#clean-up-model-text).
- **Feedback** - send ratings to your backend with `feedback.submitAsync`. See
  [Rate a reply](#rate-a-reply).
- **Your own conversation** - implement `ChatComposerHost` or `ChatTranscript` to use the kit's
  components over the app's own state. See
  [Use the composer without a ChatModel](#use-the-composer-without-a-chatmodel).
- **Stream reducer** - run a transport without `ChatModel`, and fold its events into your own
  `ChatMessage` with `ChatStreamReducer`. The reducer's `agentState` holds the agent's shared state
  after the step's events. See
  [Use a transport without ChatModel](../transport/README.md#use-a-transport-without-chatmodel).
- **Stored events** - rebuild a thread's replies from the AG-UI events a backend stored, with
  `replayChatEvents()`. See
  [Load history from stored events](../threads/README.md#load-history-from-stored-events).

## Common Pitfalls

### Mutating messages or parts

Messages and parts are immutable. The components rely on new objects to know what changed.

```typescript
// ✅ Do: Replace the conversation through the model
const {threadId, agentState} = chatModel,
    note: ChatMessageSpec = {role: 'assistant', content: 'Noted.'};
chatModel.loadMessages([...chatModel.getMessageSpecs(), note], threadId, {agentState});

// ❌ Don't: Change a message in place - nothing re-renders, and the history is corrupt
chatModel.lastMessage.parts.push(myPart);
```

### Tracking a message by identity

Each streamed change replaces the message object. Compare messages by `id`.

```typescript
// ✅ Do
const isSelected = message.id === this.selectedMessageId;

// ❌ Don't: The reference goes stale with the next streamed token
const isSelected = message === this.selectedMessage;
```

### Treating a paused turn as busy

While a turn waits for an approval or an answer, `isBusy` is false and `status` is `ready`. Use
`isAwaitingUser` to show that the chat waits on the user. A new message closes the waiting calls.

### Forgetting `execute` on a client tool

A spec with no `execute` and no `interactive` flag is a backend tool. The kit does not send it to
the model, and a call to it with no streamed result fails with
`No result for tool '<name>' - the backend runs it, and sent none.`

### Returning large results from tools

Every tool result goes back to the model, and stays in the history for every later step. Return a
short summary that the model needs, not a full dataset. Throw an `Error` with a message written
for the model when the input is wrong, so it can correct the call.

### Ignoring the abort signal in long tools

`stop()` ends the turn at once, even while a tool runs. The tool's own work goes on unless it
honors `context.signal`. Pass the signal to any fetch the tool makes, through
`fetchOpts: {signal}`.

### Storing attachments with the history

`getMessageSpecs()` keeps the base64 `data` of every attached file. A stored conversation with
images or PDFs can be large. Strip or move file data before you save to a size-limited store,
such as local storage.

### Expecting `sendAsync()` to queue

A send while a turn runs does nothing, and logs at debug level. Wait for the promise from the
previous call, or check `isBusy`, before you send from code. To stop the turn instead, see
[Send while a reply runs](#send-while-a-reply-runs).

## Related Packages

- [`/transport/`](../transport/README.md) - transports, codecs, `ChatEvent`, and server contracts
- [`/threads/`](../threads/README.md) - the thread layer: a store adapter and one chat per open
  thread
- [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md) - desktop components that render a
  `ChatModel`
- [`/desktop/cmp/workspace/`](../desktop/cmp/workspace/README.md) - a full-page chat, with a thread
  sidebar and a side panel
- [`/genui/`](../genui/README.md) - the generative UI catalog, whose components are inline tools
- [`/cmp/markdown/`](../cmp/markdown/README.md) - the streaming markdown renderer
- [Architecture](../docs/architecture.md) - layers, the flow of one turn, and render performance
- [Protocols](../docs/protocols.md) - AG-UI, Anthropic, generative UI, and the Vercel AI SDK
  vocabulary
- hoist-react `/core/` - `HoistModel`, `@managed`, and element factories
- hoist-react `/mobx/` - `@bindable` and observable state
