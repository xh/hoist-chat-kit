# Core Package

| Section | Description |
|---------|-------------|
| [Overview](#overview) | What the core models do, and the key features |
| [Architecture](#architecture) | `ChatModel`, `ChatMessage`, parts, tools, and the turn loop |
| [Configuration Pattern](#configuration-pattern) | Creating a `ChatModel` with a transport, tools, and a composer |
| [Common Usage Patterns](#common-usage-patterns) | Sending, tools, approvals, an agent's questions, live context, server-owned conversations, feedback, persistence, errors |
| [Properties/API Reference](#propertiesapi-reference) | Config, state, methods, statuses, parts, and metadata |
| [Extension Points](#extension-points) | Tools, data renderers, transports, the stream reducer, and app metadata |
| [Common Pitfalls](#common-pitfalls) | Mistakes that compile but misbehave |
| [Related Packages](#related-packages) | Transports, components, markdown, and Hoist packages |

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
- **Two conversation shapes** - the browser owns the history, or an agent service owns it and
  the chat sends only each new message. See [Run a server-owned
  conversation](#run-a-server-owned-conversation).
- **Conversation actions** - stop, detach, retry, regenerate, and edit a past message.
- **Feedback** - rate a reply, with an optional comment, through an app or thread layer submitter.
- **Persistence** - `getMessageSpecs()` returns the conversation as JSON, and `loadMessages()`
  restores it.
- **`ChatComposerModel`** - the draft text and file attachments of the next message.

## Architecture

```
ChatModel (HoistModel)
├── transport: ChatTransport          # Runs one model call per step - see /transport/
├── tools: ChatToolSpec[]             # Client, interactive and backend tools
├── composerModel: ChatComposerModel  # Draft text and attachments (@managed)
├── messages: ChatMessage[]           # History, oldest first - replaced on change (observable)
├── status: ChatStatus                # 'ready' | 'submitted' | 'streaming' | 'error'
├── lastError: Error                  # Error from the last turn, or null
├── threadId: string                  # Identifies the conversation to the backend
├── historyMode: ChatHistoryMode      # 'client' | 'server' - who owns the history
├── sendWhileBusy                     # 'wait' | 'stopAndSend' - a send while a reply runs
├── runOptions: PlainObject           # Options for the next turn (bindable)
├── agentState: any                   # The agent's shared state, a JSON value (observable)
├── allowEdit, allowRegenerate,       # Show Edit, Regenerate and Try Again (bindable)
│   allowRetry
├── Computed:
│   ├── isBusy                        # True while a turn runs - false while paused
│   ├── isAwaitingUser                # True while a turn waits on the user
│   ├── waitingToolCalls              # Calls the paused turn waits on
│   ├── pendingApprovals              # The subset that waits for approve or deny
│   ├── allowedTools                  # Tools the user allowed for the conversation
│   └── canSubmitFeedback             # True if a feedback submitter is set
└── Methods:
    ├── sendAsync()                   # Send a message and stream the reply
    ├── stop()                        # Stop the current turn, keep its content
    ├── detach()                      # Stop following the turn, leave it running on the server
    ├── retryAsync()                  # Re-run the last user message
    ├── regenerateAsync()             # Replace an assistant reply
    ├── editMessageAsync()            # Change a user message and re-run from it
    ├── approveToolCallAsync()        # Approve a waiting call
    ├── denyToolCallAsync()           # Deny a waiting call
    ├── resetAllowedTools()           # Ask again for tools allowed for the conversation
    ├── addToolOutputAsync()          # Answer a call to an interactive tool
    ├── submitFeedbackAsync()         # Rate a reply, or clear its rating
    ├── setAgentState()               # Replace the agent's shared state, while no turn runs
    ├── loadMessages() / clear()      # Replace the conversation, as a new thread
    └── getMessageSpecs()             # The conversation as JSON, for storage

ChatMessage (immutable)
├── id, role, status, createdAt, error, metadata
├── parts: ChatPart[]                 # Ordered content
└── text, toolCalls, isUser, isAssistant, isStreaming, isEmpty, withChanges(), toSpec()

ChatPart = ChatTextPart | ChatReasoningPart | ChatToolCallPart
         | ChatFilePart | ChatSourcePart | ChatDataPart

ChatStreamReducer                     # Folds the events of one step into the reply
├── apply(message, events)            # A new message for each batch of events
├── finish(message)                   # Close out the step when its stream ends
├── runId, runThreadId, userServerId  # Ids the step's events reported, or null
└── agentState                        # The agent's shared state after the step's events

replayChatEvents(records, opts)       # Rebuilds a reply from its turn's stored events
```

### Turns and steps

Each user message starts a **turn**. A turn builds one assistant message. It makes one or more
**steps**, and each step is one model call through the transport. Every part records the `step`
that produced it.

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

When a step would go past `maxSteps`, the turn ends as `complete`, with
`metadata.finishReason` set to `max-steps`.

### Statuses

`ChatModel.status` describes the conversation. `ChatMessage.status` describes one message.

| `ChatModel.status` | Meaning |
|--------------------|---------|
| `ready` | Idle. A paused turn is also `ready` - check `isAwaitingUser`. |
| `submitted` | A turn started, and no content has arrived yet. |
| `streaming` | Content is arriving, or client tools are running. |
| `error` | The last turn failed. See `lastError`. |

| `ChatMessage.status` | Meaning |
|----------------------|---------|
| `pending` | An assistant message that waits for its first content. |
| `streaming` | Content is arriving, or client tools are running. |
| `paused` | The turn waits for the user to answer its tool calls. Returns to `streaming` on resume. |
| `complete` | Finished normally. Also the default for a `ChatMessageSpec` with no status. |
| `error` | The turn failed. The text is in `error`, and any code is in `metadata.errorCode`. |
| `aborted` | The user stopped the turn, or it was interrupted. Content received so far stays. |

### Display status

`ChatReplyStatus` is what a reply shows as its status: one icon, one label and one color. It is a
reading of the message's status, its turn's activity and the clock. The kit never stores it.
`getChatReplyStatus()` derives it, as a pure function, so a component reads it again as the
clock ticks.

| `ChatReplyStatus` | Reads from |
|-------------------|------------|
| `idle` | A `complete` reply. No status shows. |
| `submitted` | A reply in progress with no answer text yet: before its first content, while it reasons, or after a tool call. |
| `streaming` | A reply in progress whose answer text arrives. |
| `recomposing` | A reply whose streamed text the server replaced with shorter text, while it is rewritten. Read from `ChatTextPart.revising`. |
| `runningTool` | A reply in progress with a tool call that is not done. |
| `paused` | A `paused` reply. |
| `waitingToRetry` | An `error` reply with `metadata.retryAfterSeconds`, while the wait runs from the end of the turn. |
| `detached` | An `aborted` reply with `metadata.detached`. |
| `stalled` | A reply in progress with no data from the server for `stallAfterMs`. |
| `interrupted` | An `error` reply with error code `interrupted`. |
| `cancelledByServer` | An `error` reply with error code `cancelled`. |
| `error` | Any other `error` reply. |
| `aborted` | Any other `aborted` reply. |

A stalled reply is a soft state. The reply keeps running, and the next byte clears the state. The
chat counts every byte, heartbeats included: `HttpChatTransport` reports each record it reads
through `ChatRunRequest.onActivity`, and `ChatModel.lastActivityAt` holds the time of the last
one. The time is null while no step waits on the server, so a slow client tool never stalls. The
transport's `idleTimeout` stays the hard failure. Set it longer than `stallAfterMs`.

```typescript
const {lastMessage, lastActivityAt, stallAfterMs} = chatModel,
    status = getChatReplyStatus({message: lastMessage, lastActivityAt, stallAfterMs});
```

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

## Configuration Pattern

Create a `ChatModel` in the constructor of the model that owns the chat, and mark it `@managed`.
The chat then stops any turn in progress when its owner is destroyed.

```typescript
import {ChatModel, type ChatToolSpec} from '@xh/hoist-chat-kit/core';
import {AnthropicCodec, HoistChatTransport} from '@xh/hoist-chat-kit/transport';
import {HoistModel, managed} from '@xh/hoist/core';
import {Icon} from '@xh/hoist/icon';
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
            tools: this.createTools(),
            composer: {enableAttachments: true, accept: ['image/*', '.csv']},
            onTurnComplete: message => this.logDebug('Turn done', message.metadata)
        });
    }

    private buildSystemPrompt(): string {
        const {selectedSector} = this.portfolioModel;
        return `You help users explore their portfolio. The selected sector is ${selectedSector}.`;
    }

    private createTools(): ChatToolSpec[] {
        return [
            {
                name: 'filter_sector',
                description: 'Filter the positions grid to one sector.',
                parameters: {
                    type: 'object',
                    properties: {sector: {type: 'string', description: 'Sector name, e.g. Energy.'}},
                    required: ['sector']
                },
                displayName: 'Filter grid',
                icon: Icon.filter(),
                summary: ({input}) => input?.sector,
                execute: ({sector}) => {
                    const {store} = this.portfolioModel.gridModel;
                    store.setFilter({field: 'sector', op: '=', value: sector});
                    return `The grid shows ${store.count} positions in ${sector}.`;
                }
            }
        ];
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

The Toolbox Weather V2 example builds its Dashboard Agent this way. See
`client-app/src/examples/weatherv2/harness/DashboardAgentModel.ts` in Toolbox.

### Kit-wide defaults

`ChatKit.defaults` holds the settings that span the kit's components, after the pattern of
Hoist's `GridModel.defaults`. Set fields once at startup, in your `AppModel` or `Bootstrap.ts`.
Instance config and component props always win.

```typescript
import {ChatKit} from '@xh/hoist-chat-kit/core';

ChatKit.defaults.assistantIcon = () => Icon.bolt();
ChatKit.defaults.stallAfterMs = 45_000;
ChatKit.defaults.reducedMotionSpinner = 'spin';
```

A setting that belongs to one component sits in that component's own `defaults`. See
[ChatKitDefaults](#chatkitdefaults) for each field.

## Common Usage Patterns

### Send messages

`sendAsync()` with no argument sends the composer's draft and clears it. Pass a string or a
`ChatSendSpec` to send from code, for example from a button or a grid context menu. Code that
sends a message leaves the draft alone.

```typescript
// Send the draft - what the composer's Enter key and Send button do.
await chatModel.sendAsync();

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
```

The returned promise resolves when the turn ends or pauses, however it ends. It does not reject
for a failed turn. Read `status` and `lastError` instead. A send while a turn runs does nothing.

### Stop, retry, regenerate and edit

```typescript
chatModel.stop();                                    // Keep the partial reply, as 'aborted'
await chatModel.retryAsync();                        // Re-run the last user message
await chatModel.regenerateAsync();                   // Replace the last assistant reply
await chatModel.regenerateAsync(message.id);         // Replace a given reply, drop later messages
await chatModel.editMessageAsync(message.id, text);  // New text, same files, re-run from there
```

`retryAsync()` suits a failed turn. `regenerateAsync()` suits a reply the user did not like.
Both discard the messages after the point they re-run from. The desktop components wire these
actions to the error banner and the message hover bar.

### Hide Edit, Regenerate and Try Again

Some agent services keep a history that only grows. They cannot re-run a thread from an edited
message, or replace a reply. For such a backend, set `allowEdit` or `allowRegenerate` to false.
The message views then hide Edit, Edit Prompt and Edit Question, or Regenerate, and
`editMessageAsync()` or `regenerateAsync()` does nothing.

```typescript
new ChatModel({transport, historyMode: 'server', allowEdit: false, allowRegenerate: false});
```

For a backend that cannot run a turn a second time, such as one that keys each run to its
request, set `allowRetry` to false. The composer then never offers Try Again, and
never retries on its own after a wait the server asked for. A failure the server may still be
running offers Refresh Status, where the chat can refresh and the thread layer does not check on
it by itself, and any other failure offers no action. `retryAsync()` does nothing.

A message that never reached the server shows as "Not sent", with Edit under it and Try Again in
the composer. If `allowEdit` and `allowRetry` are both false, neither shows, so its text and files
go back to the composer. The next send then takes the unsent message's place. A message that the
server may have does not go back, because a second send could run the turn twice.

All three are `@bindable`, so an app can change them at run time, for example when the user
picks an agent that supports none of them. With a thread layer, set them in `createChatModel`.

### Run a server-owned conversation

Set `historyMode: 'server'` when an agent service owns the history, the threads and the tool
loop. The browser then sends one message per turn and renders the stream. Client mode, the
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
  of it, as AG-UI requires. Its `newMessagesOnly` setting, outside the spec, sends only what the
  server has not seen. `newMessages` holds what the server has not seen, for a codec whose
  backend takes only that. The request also names the turn, with `turnId`, `trigger` and
  `stepIndex`. See [`/transport/`](../transport/README.md#server-owned-conversations).
- The chat records the server's ids, and never changes its own. `RUN_STARTED` sets the reply's
  `metadata.runId`. An `xh.chat.message` event, or `result.messageId` on `RUN_FINISHED`, sets
  `metadata.serverId` on the reply or the user message.
- The first run of a new thread may report the server's own thread id on `RUN_STARTED`. The
  chat adopts it, once, and `threadId` changes. A thread loaded with its id keeps that id.
- `stop()` asks the transport to cancel the run. `detach()`, `clear()` and `loadMessages()` leave
  it running on the server, and mark the reply `metadata.detached`. A reload of the thread later
  shows the server's answer.

`turnId` is the id of the user message the turn answers. A retry of the turn sends the same id,
with `trigger: 'retry'`, so a backend that keys runs by it can replay the result rather than
start a second run.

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

| Action | Message | Cancel sent | Server mode |
|--------|---------|-------------|-------------|
| `stop()` | `aborted` | Yes, while a step is in flight | The run should end |
| `detach()` | `aborted` | No | The run goes on. The reply gets `metadata.detached: true` |
| `clear()`, `loadMessages()` | Discarded | No | As for `detach()` |
| `destroy()` | Discarded | No | The run goes on |

A detached reply keeps the server's unfinished tool calls and sub-agents open, as the server may
still finish them. Calls to a tool of the chat with an `execute`, or an interactive one, close as
interrupted, as the turn that would run them is over. The same holds for the last reply of a
history loaded with `loadMessages()`, if it is detached.

When the next turn starts, the reply becomes `complete`, without `metadata.detached`. Its open work
closes as "No result - the conversation moved on", so that the history a request sends has a
result for every call. A reply that a stop ended closes its open work as cancelled.

The turn's signal aborts with a `ChatAbortError`. Its `name` is `AbortError`, and its `reason` is
`stop`, `detach`, `clear`, `load` or `destroy`. A client tool can read the reason from
`context.signal.reason`. In client mode, a detach and a clear only abort, as a stop does, with no
cancel.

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
still does nothing while a reply runs. To let a call of your own stop it, set `stopAndSend`:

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

`submitFeedbackAsync()` stores the rating on the message at once, as `metadata.feedback`, then
sends it. If the submit fails, the rating reverts and `feedbackErrors` records the error, with no
toast. A rating the user gave since then stays. History restores a rating from the same key.

```typescript
new ChatModel({
    transport,
    feedback: {
        submitAsync: spec => XH.postJson({url: 'chat/feedback', body: spec}),
        requireComment: true,
        clearable: false,
        maxCommentLength: 2000
    }
});

await chatModel.submitFeedbackAsync(message.id, 'negative', 'The rate is out of date.');
await chatModel.submitFeedbackAsync(message.id, null);  // Clear the rating
```

The submitter gets a `ChatFeedbackSpec`: the `threadId`, the kit `messageId`, the `serverId` and
`runId` from the message's metadata, the `rating` and the `comment`. The rated `ChatMessage` comes
as a second argument, for a backend that needs the answer's text. Post the spec, not the message,
as the request body. With no
`submitAsync`, the chat uses the submitter that a thread layer passes to `setFeedbackSubmitter()`.
`canSubmitFeedback` is false when there is neither, and `submitFeedbackAsync()` then throws.

| `ChatFeedbackConfig` | Default | Description |
|---|---|---|
| `submitAsync` | The thread layer's | Sends a `ChatFeedbackSpec` to the backend. |
| `canRate` | Every reply | Called with a reply. Return false for one that takes no feedback. That reply shows no thumbs, and no rating restored from history. |
| `allowComment` | true | True if the user can comment on a rating. A thumbs down opens the comment form at once. A thumbs up offers "Add a comment" after it saves. |
| `requireComment` | false | True if a thumbs down saves only with a non-blank comment. Applies only with `allowComment`. |
| `clearable` | true | True if a click on the chosen thumb clears the rating. Set false for a backend that cannot remove a rating. |
| `allowChange` | true | True if the user can change a saved rating. Set false for a backend that treats each rating as an event, such as one that sends a notification for each. The rating locks once it saves, and a comment can still follow. |
| `maxCommentLength` | 1,000 | Most characters the comment takes, or null for no limit. A counter shows from 90%. |

With `requireComment`, `submitFeedbackAsync()` throws for a thumbs down with no comment. With
`clearable` false, it throws for a null rating. With `allowChange` false, it throws for any
rating other than the saved one, and takes the saved rating again with a comment. With
`canRate`, it throws for a reply that `canRate` turns down. A backend that rejects a down vote
without a comment suits `{requireComment: true}`. See
[Collect feedback](../desktop/cmp/chat/README.md#collect-feedback) for the form.

A conversation that is not a `ChatModel` takes feedback through a `ChatFeedbackHost`: its
`threadId`, `getFeedback(message)` and `submitFeedbackAsync(spec)`, with optional
`feedbackSettings`, `feedbackDrafts`, `setFeedbackDraft` and `messages`. The desktop
`ChatFeedbackControls` render over one. See
[Collect feedback without a ChatModel](../desktop/cmp/chat/README.md#collect-feedback-without-a-chatmodel).

`feedbackDrafts` holds the comment typed in an open form, by message id, until it is sent. The form
writes it with `setFeedbackDraft()`, with `isSending` and the last `error`. A half-typed comment and
a send in progress then survive a redraw of the message list. A draft goes when its comment is sent,
when its message goes, and when the chat clears or loads a thread. `ChatThreadsModel` keeps the
unsent drafts of a thread the user leaves, and gives them back when the thread loads again.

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

Set `track: true`, or pass `{category, severity, logData}`, to record each finished turn with
Hoist activity tracking. Each turn tracks once, in category `Chat` by default, as `Turn
complete`, `Turn failed` or `Turn stopped`. Its data holds `elapsedMs`, `steps`, `toolCalls`,
`toolErrors`, `supersededParts`, `finishReason`, `errorCode`, `threadId`, `runId` and
`historyMode`. `supersededParts` counts the parts of attempts that a retry replaced. It never holds
message text. A submitted rating tracks as `Feedback submitted`, without its comment.

### Ask for approval before a tool runs

Set `needsApproval` on a client tool. Use a function to decide per call.

```typescript
{
    name: 'place_order',
    description: 'Place an order for a security.',
    parameters: ORDER_SCHEMA,
    needsApproval: input => input.quantity * input.price > 10_000,
    approvalPrompt: ({side, quantity, symbol}) =>
        `${side} ${fmtNumber(quantity, {asHtml: true})} ${symbol} at market?`,
    execute: input => this.orderService.placeOrderAsync(input)
}
```

The call moves to `approval-requested` and the turn pauses. The desktop tool call card asks the
tool's `approvalPrompt`, or a generic "Allow this action to run?". Its Approve and Deny buttons call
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

#### Let the user allow a tool for the conversation

For a tool whose calls are frequent and easy to undo, set `canAllowForConversation`. Its approval
card then offers Allow for this conversation beside Allow. That approves the call, and every
other call of the tool waiting in the same step. Later calls of the tool run with no approval.

```typescript
{
    name: 'move_widget',
    description: 'Move a widget on the dashboard.',
    parameters: MOVE_SCHEMA,
    needsApproval: true,
    canAllowForConversation: true,
    execute: input => this.dashModel.moveWidget(input)
}
```

The choice lasts until the chat clears or loads another thread, so a conversation loaded again
asks again. A reload of the same thread id, as the thread layer makes, keeps it.
`ChatModel.allowedTools` names the tools the user allowed, and `resetAllowedTools()` forgets them,
all or one by name. A tool without the setting asks on every call, so leave it off any tool whose
calls must always ask. Removing the setting from a spec makes its calls ask again at once.

An allowed tool skips `needsApproval` entirely, a function included. A tool that asks only for some
inputs, such as orders over a limit, would stop asking for those too. Leave the setting off such a
tool. A call that runs under the allowance carries no `approvalReason`.

The choice is the chat's alone. A server agent's approvals, through interrupts, ask call by call.
In code, `approveToolCallAsync(id, reason, {forConversation: true})` does what the button does.

### Send live context with every step

A model that acts on part of the app needs to see its current state. That includes the changes its
own tools made in the step before. Give the chat `contextProviders`. Each one runs before every step,
and its result travels as `ChatRunRequest.context`:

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
step. A provider that throws fails the turn, with Retry. Each codec sends the context in its own
format: an AG-UI `context` entry, or tagged text after the history. See
[`/transport/`](../transport/README.md).

Context leaves the browser on every step and counts toward the token budget. Describe structure,
such as columns, sorts and widgets, rather than row values, unless the app chooses to send data.

### Share state with an agent

An agent can share its state with the app: its to-do list, the status of its sub-agents, or any
other value. A LangGraph deep agent reports its plan this way, not through sub-agent events.
`ChatModel.agentState` holds that state, as a plain JSON value. It is an empty object until the
agent or the app sets it, and it is never null.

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
  [`/threads/`](../threads/README.md#restore-an-agents-shared-state).
- Without one, pass it to `loadMessages()` as `opts.agentState`, or as `agentState` in the
  config of a chat built with `initialMessages`. The config value serves the chat's first
  thread only.

`replayChatEvents()` rebuilds replies, and skips state events. A backend that stores only
events must still return the thread's state, through one of these paths.

**Avoid:** mutating the state in place. The chat and its observers compare values, so a change in
place renders nothing. Build a new value for each change.

### Return result sets from a tool

A client tool can wrap its result with `chatToolResult()`, to pass the chat options with it. Its
`artifacts` option holds the result sets the tool produced, for generative UI components to show
by reference. The model gets the plain result. See
[Show data by reference](../genui/README.md#show-data-by-reference).

### Let the user answer a tool call

An interactive tool has no `execute`. The user answers each call through the tool's `renderer`,
and the renderer passes the answer to `addToolOutputAsync()`. The answer becomes the tool
result for the model.

```typescript
import {div, hbox} from '@xh/hoist/cmp/layout';
import {button} from '@xh/hoist/cmp/button';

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
    [question] = chatModel.openInterrupts;

chatModel.answerInterrupt(question.id, {region: 'EU'}); // In the shape of its responseSchema
chatModel.declineInterrupt(otherId);                    // Abandon one
await chatModel.submitInterruptsAsync();                // Resume, once each has a response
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
decline. The chat never gives a server call a result of its own.

The transport must carry the `resume` list. `AgUiCodec` and `ScriptedChatTransport` do, and so
report `supportsInterrupts`. A run that ends with interrupts on any other transport fails, with
code `unsupported-interrupt`. A LangGraph agent emits the interrupt outcome only with its
adapter's `emitInterruptOutcome: true`.

The chat restores the open interrupts with a reloaded conversation, from the last reply. Save a
paused reply as well as a finished one, for example from `onTurnPause`, to keep the questions
across a reload. In server mode, the backend reports them in the history it loads, on a `paused`
reply with `metadata.interrupts`.

### Persist and restore a conversation

`getMessageSpecs()` returns the conversation as plain objects. `loadMessages()` restores it as a
new thread, or under the `threadId` you pass. Save from a reaction to the thread and its
messages that skips while a turn is busy. It then saves each finished or paused turn, and a
`clear()`, but not every streamed change.

```typescript
constructor() {
    super();
    const saved = XH.localStorageService.get(STORAGE_KEY);
    this.chatModel = new ChatModel({
        transport: this.createTransport(),
        threadId: saved?.threadId,
        initialMessages: saved?.messages ?? []
    });
    this.addReaction({
        track: () => [this.chatModel.threadId, this.chatModel.messages, this.chatModel.isBusy],
        run: ([threadId, messages, isBusy]) => {
            if (!isBusy) this.save();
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

`clear()` removes all messages and starts a new thread. Both `clear()` and `loadMessages()` stop
any turn in progress.

The message specs do not hold the agent's shared state. To keep it across a reload, see
[Share state with an agent](#share-state-with-an-agent).

### Handle errors and finish reasons

A run error is part of the conversation. The kit shows it in the message and in the desktop error
banner. It does not raise an exception dialog. The failed message gets status `error`, and the
chat sets `lastError` and status `error`.

```typescript
import {ChatRunError} from '@xh/hoist-chat-kit/core';

this.addReaction({
    track: () => this.chatModel.lastError,
    run: error => {
        if (error instanceof ChatRunError && error.code === 'overloaded_error') {
            XH.warningToast('The model is busy. Wait a moment, then press Retry.');
        }
    }
});
```

`lastError` holds one of these:

| Error | When |
|-------|------|
| `ChatRunError` with the backend's `code` | The run reported an error: an AG-UI `RUN_ERROR`, or an Anthropic `error` event such as `overloaded_error` |
| `ChatRunError` with code `incomplete-stream` | The stream ended with neither `RUN_FINISHED` nor `RUN_ERROR`, for example on a dropped connection |
| `ChatRunError` with code `empty-response` | The run finished with nothing in the reply |
| `ChatRunError` with code `stalled` | The server sent nothing for longer than the transport's `idleTimeout` |
| `ChatRunError` with code `unsupported-interrupt` | The run ended with interrupts, on a transport that cannot answer them |
| `ChatRunError` with code `invalid-stream` | An AG-UI stream broke the spec's rules, for example it did not open with `RUN_STARTED`, or an SSE stream sent an event longer than 10 MB. Hoist reports it too, as a backend bug. |
| `ChatRunError` with code `invalid-request` | An AG-UI request failed the spec's check before it went, for example a `context` value that is not a string |
| `ChatRunError` with a null code | The run reported an error with no code |
| `ChatRunError` with `retryAfterSeconds` | The run asked for a wait before a retry, through `metadata.retryAfterSeconds` on `RUN_ERROR` |
| Hoist `FetchException` | The request failed before or during the stream, for example a 500 from the server |
| Any other `Error` | A codec or transport threw, for example `AnthropicCodec` with a history that has no user content |

The kit records the backend's `code` as `metadata.errorCode` and shows it, but acts only on
`metadata.retrySafe` and `metadata.retryAfterSeconds`.

A thrown error that is not an abort also goes to `XH.handleException` with `showAlert: false`, so
Hoist logs it. A tool that throws does not fail the turn. Its error text becomes the tool result,
and the model can recover.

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
inline, whichever agent sent it, so a sub-agent's form or card never moves into a closed row. A
transcript that is not a `ChatModel` gives its specs through `getActivitySpec`.

The kit defines no activity types of its own. Skills and routes are the app's to name, so a
backend with its own event, such as a `skill_loaded`, translates it in its codec.

The `dataType` `xh.chat.noAnswer` is reserved for a fixed "not found" reply, sent when a search
matched nothing. Its `data` is a `ChatNoAnswerData`: the `documents` searched, by name, and a
`documentCount`. The desktop message view renders it from a fixed template, with no sources list
and no Regenerate. A renderer registered for the type replaces the template. A scripted transport
writes one with `noAnswerEvents()`.

Send it only when the backend reports that a search ran and found nothing. Some backends mark
every reply with no sources the same way, small talk included. A greeting would then read as "not
found". For such a backend, keep the backend's own text and send no fixed reply.

### Side panel

`ChatSidePanelModel` holds the one request that the side panel shows beside the chat: a document,
a table or a chart. Opening a request replaces the last. Close returns focus to the
element that opened it, such as a citation marker. The kit renders tables and charts itself, as
the full tier of a generative UI card. The kit has no document viewer. The app supplies one as
`documentRenderer`, and the kit draws the panel's frame and status around it.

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
| `opening` | A mask over the body, "Opening document…", then "Still opening (2.4 MB)…" after 10 s |
| `locating` | "Locating passage…" in the strip |
| `located` | No strip. A screen reader hears the page |
| `likelyPage` | "Opened the most likely page." with Copy Excerpt |
| `notLocated` | "Couldn't locate the passage. Showing from the start." with Copy Excerpt |
| `error` | Why, with only the actions that can work: Download if given, else Retry unless the status is a 4xx |
| `null` | The document as it is: no strip, no mask and nothing announced |

A viewer that never looks for the passage, such as the browser's own PDF viewer in an iframe,
reports `opening` while the file loads, then `null` once it shows. `notLocated` would read as a
failed search that never ran. Each new request starts with no status.
A table request renders as the full grid of a result table, and a chart request as the expanded
chart. The generative UI cards open both. See
[`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md).

### Use the composer without a ChatModel

`ChatModel` implements `ChatComposerHost`, the members a composer needs from its conversation.
Implement it yourself to use the composer over your own state, such as an "Ask the assistant"
box that sends elsewhere. See [ChatComposerHost](#chatcomposerhost) for its members.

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
Stop, per-thread drafts and the status region read the turn loop, so they work only when the
host is a `ChatModel` - see `ChatComposerModel.chatModel`. Render the model with a desktop
`chatComposer`. See
[`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#use-the-composer-without-a-chatmodel).

`ChatModel` also implements `ChatTranscript`, the read-only conversation the desktop message list
can show in its place. See [ChatTranscript](#chattranscript) and
[Show messages without a ChatModel](../desktop/cmp/chat/README.md#show-messages-without-a-chatmodel).

### Recover from a failed reply

The composer's status region holds the thread's next action. `ChatComposerModel.getStatus()`
reads it as a `ChatComposerStatus`: a `type`, the reply's display status, at most one `action`,
and the reason. `getChatComposerStatus()` is the same reading as a pure function. One status
shows at a time, in this order: blocked, offline, failed or detached, stalled, waiting to retry,
paused, busy, and a restored draft. A send that `ChatThreadsModel` blocks while the server runs the
turn - see `isRunningOnServer` - reads as detached when the last reply is. It offers Refresh
Status, or shows nothing while the thread layer checks on the turn by itself. A failure that is
not retry-safe still shows, but with no Refresh Status while the thread layer checks on it. The
desktop
`ChatStatusRegion` shows a line only for what stops a send or needs the user's action - see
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
Status, through `refreshStatusAsync()`, when the host can refresh. Without a thread layer, it
offers Try Again and says the run may still be running. `ChatThreadsModel` supplies the
refresher for each chat it opens. It reloads the thread, and first detaches a turn that is
still running. Supply one yourself with `setStatusRefresher()`:

```typescript
chatModel.setStatusRefresher(() => this.reloadConversationAsync());
```

For a retry-safe failure with `retryAfterSeconds`, the composer waits out the time the server
asked for, as `retryWait`, and disables Send meanwhile. The wait runs from the end of the turn,
`metadata.endedAt`, so time paused for the user does not count. A mounted status region counts
it down and retries at zero, through `retryDueAsync()`. A region that mounts after the wait ran
out retries then. Two regions on one composer retry once. `cancelRetry()` stops the wait, and the
region then offers Try Again. A chat with no status region never retries by itself.

The composer retries on its own at most 3 times in a row. After that, a failure offers Try Again
only. A send or a reply that completes starts the count again. A chat with `allowRetry` false
offers no Try Again and never retries on its own - see
[Hide Edit, Regenerate and Try Again](#hide-edit-regenerate-and-try-again).

### Keep drafts

With `ChatKit.defaults.drafts` set to `local`, the default, the composer saves its draft text
per thread through `XH.localStorageService`, which keys it by app and user. It saves after each
pause of 500 ms, and when it is destroyed. A composer whose host has no `threadId` keeps its
draft in memory.

- When the thread opens again, the composer restores the text, and `restoredDraft` holds it
  for the notice. The notice goes on the first change to the text, after 6 seconds, or on
  `discardDraft()`.
- When a chat moves to another thread outside a turn, as on `clear()` or `loadMessages()` with a
  new thread id, the composer keeps the old thread's draft. It then shows the new thread's draft,
  or empties. Attachments go with the move.
- The saved draft goes when its message sends, or when the draft is cleared.
- When a new thread adopts the id the backend gives it, the draft moves to that id.
- `ChatThreadsModel` removes the saved drafts of the threads it deletes.
- Attachments stay in memory only.

Set `composer: {drafts: 'memory'}` for a short-lived chat, such as a component helper. The
composer then keeps each thread's draft in memory, and saves nothing.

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

Polite announcements come at least 2 s apart, and those that wait meanwhile join into one.
Assertive ones never wait. Each announcement fills the regions of one component, the newest
visible one when it is made. A component that mounts later never reads it, so a thread switch
does not repeat the last thread's words. Use `assertive` for failures only. An app component in the chat can
speak through the same announcer, so its words keep their place in line:

```typescript
import {chatAnnouncer} from '@xh/hoist-chat-kit/core';

chatAnnouncer.announce('Approval needed: Insert 2 rows into risk_notes.');
chatAnnouncer.announce('Reply failed: model request timed out.', 'assertive');
```

Announce what the user must know once. Never announce tokens, status words, elapsed time or
countdown seconds.

`chatAnnouncer.withdraw(text)` takes back an announcement whose news no longer holds, such as a
status that has passed, so that a user who browses to the region does not read it. It empties a
region only if the region still shows exactly that text.

## Properties/API Reference

See `ChatModel.ts`, `ChatMessage.ts`, `ChatPart.ts`, `ChatToolSpec.ts`, `ChatComposerModel.ts` and
`ChatComposerHost.ts` for the full doc comments.

### ChatModelConfig

| Property | Type | Description |
|----------|------|-------------|
| `transport` | `ChatTransport` | Connection to the backend. Required. See [`/transport/`](../transport/README.md). |
| `tools` | `ChatToolSpec[]` | Tools the model can call, and display config for backend tools. Names must be unique. Default none. |
| `getToolSpec` | `(name) => ChatToolSpec` | How calls to a tool that `tools` does not list display, or null. Only the display members count, and the chat never runs or answers a call through it. Called once per name. For a backend whose tools the app does not know ahead of time. Default none. |
| `catalog` | `ChatUiCatalog` | Generative UI components the model can show. The chat adds the catalog's tools for its history mode, renders its tags and documents, and sends its version. See [`/genui/`](../genui/README.md#configuration-pattern). Default none. |
| `dataSource` | `ChatDataSource` | Loads the rows of artifacts not yet in the browser, for the `artifacts` registry. Can also resolve references the app turns into artifacts - see [Resolve references the app turns into artifacts](../genui/README.md#resolve-references-the-app-turns-into-artifacts). Default none. |
| `contextProviders` | `ChatContextProvider[]` | Live context to send with every step. See [Send live context with every step](#send-live-context-with-every-step). Default none. |
| `maxSteps` | `number` | Most model calls in one turn. Each round of client tool calls takes one more. Default 10. |
| `initialMessages` | `ChatMessageSpec[]` | Messages to start with, such as a greeting or restored history. Closed as by `loadMessages()`. |
| `threadId` | `string` | Identifies the conversation to the backend. Default a new UUID. |
| `historyMode` | `'client' \| 'server'` | Who owns the history. Default `client`. See [Run a server-owned conversation](#run-a-server-owned-conversation). |
| `sendWhileBusy` | `'wait' \| 'stopAndSend'` | What the composer does with a message sent while a reply runs. Default `wait`. See [Send while a reply runs](#send-while-a-reply-runs). |
| `runOptions` | `PlainObject` | Initial value of `runOptions`. Default null. |
| `agentState` | `any` | Initial value of `agentState`, such as the state the backend holds for a restored thread. Serves the chat's first thread only. Default an empty object. |
| `prepareAgentState` | `(state, request) => any` | Prepares the agent's shared state before each step. Its result becomes `agentState`, and the request carries it. For values of the app's own that every run must send. See [Share state with an agent](#send-the-apps-values-with-every-run). Default none. |
| `allowEdit` | `boolean` | Initial value of `allowEdit`. Default true. |
| `allowRegenerate` | `boolean` | Initial value of `allowRegenerate`. Default true. |
| `allowRetry` | `boolean` | Initial value of `allowRetry`. Default true. |
| `textTransform` | `(text, context) => string` | Rewrites reply text before it is stored. `context` holds the `message` and `isStreaming`. |
| `feedback` | `ChatFeedbackConfig` | `submitAsync`, `canRate`, `allowComment`, `requireComment`, `clearable`, `allowChange` and `maxCommentLength`. See [Rate a reply](#rate-a-reply). |
| `stallAfterMs` | `number` | Milliseconds with no data from the server, heartbeats included, before a reply shows as stalled. Default `ChatKit.defaults.stallAfterMs`. |
| `track` | `boolean \| ChatTrackOptions` | True, or `{category, severity, logData}`, to track each finished turn. Default false. |
| `composer` | `ChatComposerConfig` | Config for the managed `composerModel`, without `host`. The chat is the host. |
| `sendBlocker` | `() => string` | Returns why sending must wait, or null to allow it. Read as a computed value. While blocked, the composer disables Send and shows the reason, and `sendAsync`, `editMessageAsync`, `retryAsync` and `regenerateAsync` do nothing. Blockers added with `addSendBlocker()` work the same way. |
| `dataRenderers` | `Record<string, ChatDataRenderer>` | Renderers for data parts, keyed by `dataType`. A renderer is `(part, context) => ReactNode`, with a `ChatPartRenderContext`. |
| `textRenderer` | `ChatTextRenderer` | Renders reply text in place of the kit's markdown, as `(part, context) => ReactNode`. Return null for markdown. See [Render reply text yourself](../desktop/cmp/chat/README.md#render-reply-text-yourself). |
| `getCopyText` | `(message) => string` | The text Copy copies from a message, or null to hide Copy. Default the message's `text`. With a `catalog`, any UI in the text reads as words, from `toCopyText()`. |
| `activities` | `ChatActivitySpec[]` | How data parts display, by `dataType`, such as a skill the agent loads shown in the activity timeline. See [Show an agent's activities](#show-an-agents-activities). |
| `onTurnComplete` | `(message) => void` | Called when a turn ends - complete, failed or stopped - with its final message. Not called when a turn pauses. |
| `onTurnPause` | `(message) => void` | Called when a turn pauses for the user, with the paused message. Save here to keep a paused reply across a reload. |

`onTurnComplete` also runs for a turn that `clear()`, `loadMessages()`, `retryAsync()`,
`regenerateAsync()` or `editMessageAsync()` stops or closes, just before the chat discards its
message. An error thrown by the callback is logged and does not affect the chat. It runs before
any reaction sees the chat go idle, so `ChatThreadsModel` closes a background thread's chat only
after it returns. Read the chat's state before the first `await` of an async save. Start a
follow-up turn only after an `await`. A turn started before it hides the idle chat from reactions,
so `ChatThreadsModel` does not save or mark the turn that ended.

### ChatModel state

| Property | Type | Description |
|----------|------|-------------|
| `messages` | `ChatMessage[]` | History, oldest first. Observable. Replaced, never mutated. |
| `status` | `ChatStatus` | `ready`, `submitted`, `streaming` or `error`. Observable. |
| `lastError` | `Error` | Error from the last turn, or null. Observable. |
| `lastActivityAt` | `number` | Epoch millis of the last data from the server for the step in flight, heartbeats included. Null while no step is in flight. Changes at most once a second. Observable. |
| `threadId` | `string` | Current thread. Observable. `clear()` and `loadMessages()` change it. In server mode, the first run of a new thread can change it once. Read-only. |
| `runOptions` | `PlainObject` | Options for the next turn. `@bindableRef` - replace the value to change it. |
| `agentState` | `any` | The agent's shared state, a plain JSON value, never null. An empty object until the agent or the app sets it. Observable. Replaced, never mutated. `clear()` and `loadMessages()` reset it. Read-only: change it with `setAgentState()`. See [Share state with an agent](#share-state-with-an-agent). |
| `canSetAgentState` | `boolean` | True if `setAgentState()` takes a change now: no turn runs, in the chat or on the server. |
| `allowEdit` | `boolean` | True to show Edit, Edit Prompt and Edit Question. While false, `editMessageAsync()` does nothing. `@bindable`. |
| `allowRegenerate` | `boolean` | True to show Regenerate. While false, `regenerateAsync()` does nothing. `@bindable`. |
| `allowRetry` | `boolean` | True to offer Try Again for a failed turn, and to retry after a wait the server asked for. While false, `retryAsync()` does nothing. `@bindable`. |
| `canSubmitFeedback` | `boolean` | True if `feedback.submitAsync` or a thread layer submitter is set. |
| `feedbackErrors` | `Record<string, Error>` | Why the last feedback on a message failed to save, by message id, for the form to show. Cleared on the next submit. Observable. |
| `feedbackDrafts` | `Record<string, ChatFeedbackDraft>` | Comments typed in feedback forms and not yet sent, by message id, with their send state and last error. Observable. |
| `canRefreshStatus` | `boolean` | True once a refresher is set with `setStatusRefresher()`. |
| `isStatusRefreshAutomatic` | `boolean` | True while the thread layer refreshes the status on its own. The status region then offers no Refresh Status for a turn the chat does not follow. |
| `isRunningOnServer` | `boolean` | True while the thread layer reports a turn that runs on the server while the chat does not follow it, as after a page reload. The message list then shows "Still working on the server" in an empty chat or after the user's question, and the composer's start items breathe. |
| `isBusy` | `boolean` | True for `submitted` or `streaming`. False while a turn is paused. |
| `canStopAndSend` | `boolean` | True if a message sent now with `stopAndSend` stops the reply in progress. See [Send while a reply runs](#send-while-a-reply-runs). |
| `sendBlockedReason` | `string` | Why sending must wait, from the `sendBlocker` or an added blocker, or null. |
| `isEmpty` | `boolean` | True if there are no messages. |
| `lastMessage` | `ChatMessage` | The newest message, or null. |
| `streamingMessageId` | `string` | Id of the message that awaits or receives content, or null. Changes only as a turn starts or ends. |
| `waitingToolCalls` | `ChatToolCallPart[]` | Calls the paused turn waits on. Empty unless paused. |
| `isAwaitingUser` | `boolean` | True if a turn is paused for the user, on its tool calls or on a server agent's interrupts. |
| `pendingInterrupts` | `ChatInterrupt[]` | The interrupts the paused reply waits on, answered or not, until the user submits them. Empty unless paused on them. |
| `openInterrupts` | `ChatInterrupt[]` | The pending interrupts with no response and not expired. |
| `pendingApprovals` | `ChatToolCallPart[]` | The calls in `waitingToolCalls` that wait for approval. |
| `allowedTools` | `string[]` | Names of the tools the user allowed for the rest of the conversation. Their calls run with no approval. Empties when the chat clears or loads another thread. Observable. |
| `composerModel` | `ChatComposerModel` | Draft of the next message. |
| `artifacts` | `ChatArtifactRegistry` | Result sets that generative UI components show by reference. Fed by each reply and by loaded history. `clear()` and `loadMessages()` empty it. A reload of the same thread keeps the references its messages resolved. |
| `transport`, `tools`, `catalog`, `maxSteps`, `historyMode`, `feedback`, `stallAfterMs`, `dataRenderers`, `textRenderer`, `getCopyText`, `activities` | - | The config values, read-only. `tools` includes the catalog's tools, and `feedback` has its defaults applied. |

### ChatModel methods

| Method | Description |
|--------|-------------|
| `sendAsync(input?)` | Send a string, a `ChatSendSpec`, or the composer draft. Ignored while busy unless the send may stop the reply, while blocked by the `sendBlocker`, or when empty. |
| `stop()` | Stop the current turn, running or paused. Content stays, and the message becomes `aborted`. Asks the transport to cancel a step in flight. |
| `detach()` | Stop following the current turn, with no cancel. In server mode the reply gets `metadata.detached`. |
| `retryAsync()` | Re-run the last user message, replacing everything after it. |
| `regenerateAsync(messageId?)` | Replace an assistant reply, by default the last one. Ignored for a reply with no user message before it, and while `allowRegenerate` is false. |
| `editMessageAsync(messageId, text)` | Change the text of a user message, keep its files, and re-run from it. Ignored while `allowEdit` is false. |
| `approveToolCallAsync(toolCallId, reason?, opts?)` | Approve a call in `approval-requested`. The reason is recorded on the call as `approvalReason`. With `{forConversation: true}`, also allow the call's tool for the rest of the conversation, if its spec sets `canAllowForConversation`. For a server call an interrupt asks to approve, it answers the interrupt, and resumes the run if that interrupt is the only one. |
| `resetAllowedTools(toolName?)` | Forget the tools in `allowedTools`, or the one named. Their calls ask for approval again. |
| `denyToolCallAsync(toolCallId, reason?)` | Deny a call in `approval-requested`. The model sees the reason. For a server call, it answers the interrupt as for approve. |
| `answerInterrupt(interruptId, payload?)` | Answer a pending interrupt, or change the answer. |
| `declineInterrupt(interruptId)` | Decline a pending interrupt, which abandons it. |
| `submitInterruptsAsync()` | Send the responses and resume the run, once every pending interrupt has one or has expired, and no client call waits. |
| `addToolOutputAsync(toolCallId, output)` | Give the result of a call to an interactive tool. |
| `setAgentState(state)` | Replace the agent's shared state, for the next request to carry. The chat holds a plain JSON copy. Null resets it to an empty object. While `canSetAgentState` is false, logs a warning and does nothing. |
| `clear()` | Remove all messages and start a new thread, with an empty `agentState`. |
| `loadMessages(specs, threadId?, opts?)` | Replace the conversation. Default a new thread id. Sets `agentState` to `opts.agentState`, or else to an empty object. |
| `submitFeedbackAsync(messageId, rating, comment?)` | Rate a reply, or clear its rating with null. Shows at once. If the submit fails, it reverts and records the error in `feedbackErrors`, with no toast. |
| `setFeedbackDraft(messageId, draft)` | Keep the comment typed in a message's feedback form, or remove it with null. For the feedback form. |
| `setStatusRefresher(refreshAsync, opts?)` | Set the function that reloads the thread, for Refresh Status. `opts` holds `isAutomatic` and `isRunningOnServer`, functions that report what the thread layer knows of the thread's runs. For a thread layer. |
| `refreshStatusAsync()` | Reload the thread to learn how a run ended. Does nothing without a refresher. |
| `setFeedbackSubmitter(submitAsync)` | Set the submitter to use when `feedback.submitAsync` is not configured. For a thread layer. |
| `addSendBlocker(blocker)` | Add a reason for sends to wait, checked after the `sendBlocker`. For a thread layer. |
| `getMessageSpecs()` | The conversation as `ChatMessageSpec[]`, for storage. |
| `getMessage(id)` | A message by id, as it is now, or null. |
| `getToolSpec(name)` | The spec for a tool, or null: the one in `tools`, else the display spec from the config's `getToolSpec`. |
| `getActivitySpec(dataType)` | The spec for a type of data part, or null. |

The tool call methods log a warning and do nothing if the call does not wait on the user.

### ChatSendSpec

| Property | Type | Description |
|----------|------|-------------|
| `text` | `string` | Message text. Trimmed. |
| `files` | `ChatFilePart[]` | Files to attach, sent ahead of the text. |
| `metadata` | `PlainObject` | App data to record on the user message. A `context` key holds structured context for the model, such as the record a button acted on. Codecs send it beside the text. |

### ChatMessage

| Property | Type | Description |
|----------|------|-------------|
| `id` | `string` | Unique id. Stable across the instances that replace the message. |
| `role` | `ChatRole` | `user`, `assistant` or `system`. |
| `parts` | `ChatPart[]` | Ordered content. |
| `status` | `ChatMessageStatus` | See [Statuses](#statuses). |
| `createdAt` | `number` | Epoch millis. For a reply, when its turn started. |
| `error` | `string` | Error text for status `error`, else null. |
| `metadata` | `PlainObject` | Open-ended data. See the keys below. |
| `text` | `string` | Text of all text parts, joined with blank lines. |
| `toolCalls` | `ChatToolCallPart[]` | Tool call parts, in call order. |
| `isUser`, `isAssistant` | `boolean` | Role tests. |
| `isStreaming` | `boolean` | True for `pending` or `streaming`. False for `paused`. |
| `isEmpty` | `boolean` | True if the message has no parts. |
| `withChanges(changes)` | `ChatMessage` | A copy with changes applied. |
| `toSpec()` | `ChatMessageSpec` | The message as a plain object, safe for JSON. |

A `ChatMessageSpec` has the same fields as plain JSON, plus `content`, a shorthand for one text
part: `{role: 'assistant', content: 'Hi! How can I help?'}`.

The kit records these keys in the `metadata` of an assistant message:

| Key | Description |
|-----|-------------|
| `elapsedMs` | Time the turn ran, from its start to its end, less any time it spent paused for the user. Set on a paused message too. |
| `finishReason` | Why the model stopped. See [Handle errors and finish reasons](#handle-errors-and-finish-reasons). |
| `stopReason` | The provider's own stop reason, when the codec reports it. |
| `usage` | `ChatTokenUsage[]`, one entry per step that reported token counts. |
| `model` | The model that served the call, when the codec reports it. |
| `errorCode` | Code of a failed run. |
| `retryAfterSeconds` | Wait the backend asked for before a retry, on a failed run. |
| `runId` | Id of the latest run, from `RUN_STARTED`. A reply that a follow-up stopped before its latest run reported that event has the `runId` of its request. |
| `serverId` | The server's id for the message, from `xh.chat.message` or `RUN_FINISHED`. Also set on a user message. |
| `detached` | True on a reply left running on the server by `detach()`, `clear()` or `loadMessages()`, in server mode. Its unfinished tool calls and sub-agents stay open - see [Stop or detach a turn](#stop-or-detach-a-turn). |
| `feedback` | The user's rating, as `{rating, comment?}`. History usually restores the rating alone. |
| `artifacts` | `ChatArtifact[]` that the reply's tools produced, for generative UI. Restored to `artifacts` with the history. |
| `catalogVersion` | Version of the chat's catalog, on a reply that shows its UI. |

A user message records `runOptions`, the copy of the options it was sent with, and `serverId`
when the server reports one. It records `stopAndSend: true` if it stopped a reply in progress. See
[Send while a reply runs](#send-while-a-reply-runs). A message sent by a generative UI `send` action records its
structured `context`.

A backend can add its own keys through the `metadata` of its `RUN_FINISHED` event. The chat
merges them into the message.

### Parts

Every part has an `id`, unique within its message, and a `step`. User message parts have no
`step`. The kit mints the `id` of a text or reasoning part. The server's ids for the AG-UI
messages that the parts streamed as stay in the `serverId` fields, which `AgUiCodec` sends back
with the history. A thread store that loads a reply should keep them, so that a backend that
merges its history by id finds its own messages.

| Type | Key fields | Notes |
|------|------------|-------|
| `text` | `text`, `state`, `citations?`, `serverId?`, `metadata?` | Markdown. `state` is `streaming`, then `done`. `serverId` is the server's id for the message the text streamed as. `metadata` is the server's metadata for that message. |
| `reasoning` | `text`, `state`, `startedAt`, `endedAt`, `encryptedValue?`, `providerData?`, `serverId?`, `metadata?` | The model's thinking. `encryptedValue` holds a signature that goes back with the history. `serverId` is the server's id for the reasoning message, and `metadata` its metadata. |
| `toolCall` | `toolName`, `state`, `inputText`, `input`, `output`, `errorText`, `providerExecuted?`, `startedAt?`, `endedAt?`, `subagentRunId?`, `spawnedSubagentRunId?`, `cancelled?`, `awaitsResume?`, `parentServerId?`, `resultServerId?`, `metadata?`, `resultMetadata?` | The `id` is the provider's tool call id. `subagentRunId` names the sub-agent that made the call, and `spawnedSubagentRunId` the one it started. `metadata` is the server's metadata for the call, and `resultMetadata` for its result, less `error`, `isError` and `artifacts`. `cancelled` marks a call that was open when the user stopped the turn. `awaitsResume` marks a server call that an interrupted run left open, which gets its result from the server. `parentServerId` and `resultServerId` are the server's ids for the messages that hold the call and its result. |
| `file` | `name`, `mediaType`, `size?`, `url?`, `data?` | `data` is base64. |
| `source` | `sourceType?`, `url?`, `title?`, `snippet?`, `marker?`, `metadata?` | A source the model consulted. `marker` is the number that cites it in the text, as in `[1]`. `sourceType` is `url` or `document`, by default `url` for a source with a `url`. The kit reads `metadata.excerpt`, `fileName` and `page`. |
| `data` | `dataType`, `data`, `subagentRunId?` | App or protocol content, drawn by `dataRenderers`. `subagentRunId` names the sub-agent it came from. |

A sub-agent is a data part of type `xh.chat.subagent` (`CHAT_SUBAGENT_DATA_TYPE`), with the
sub-agent's run id as its `id`. The stream reducer adds one for each AG-UI `SUBAGENT_STARTED`
event and ends it on `SUBAGENT_FINISHED` or `SUBAGENT_ERROR`. Its `data` is a `ChatSubagentData`:
`name`, `description?`, `parentSubagentRunId?`, `parentToolCallId?`, `status`, `result?`,
`error?`, `startedAt` and `endedAt`. Outside an activity timeline, the part renders nothing.

A sub-agent's `parentToolCallId` names the call that started it, such as a `task` call. The
reducer records the sub-agent on that call, as `spawnedSubagentRunId`, and the call then hides:
the sub-agent's row stands for it, with the sub-agent's `description` as its line. If it fails, it
displays as its tool's spec says. It also shows while it waits for the user, and else counts in
no summary. It shows on its own until the
sub-agent starts, so give the tool `display: 'timeline'` to keep it out of a card meanwhile.

A sub-agent's `status` is `running`, `complete`, `error` or `cancelled`. A sub-agent still
running when its run ends, with no end event, ends with the run. It completes if the run
finished, and fails if the run failed or the stream dropped. A turn that ends early fails it, as
does history restored mid-run. A stop cancels it.

The `state` of a tool call follows the Vercel AI SDK names, plus `running`:

| State | Meaning |
|-------|---------|
| `input-streaming` | The model is writing the arguments. `input` holds a best-effort parse. |
| `input-available` | The arguments are complete. The call has not run. |
| `approval-requested` | The call waits for approve or deny. |
| `running` | A client tool is running. |
| `output-available` | Finished, with the result in `output`. |
| `output-error` | Failed, with the text in `errorText`. |
| `output-denied` | The user denied the call. |

`isToolCallFinal(part)` returns true for the last three.

A stop closes each open call as `output-error`, or as `output-denied` if it waited for approval,
so that the history still gives the model a result. The call also gets `cancelled: true`, and
views show it as cancelled, not failed. `isToolCallCancelled(part)` tests for it, and
`isToolCallFailed(part)` is true for an `output-error` call that was not cancelled.

### ChatToolSpec

| Property | Type | Description |
|----------|------|-------------|
| `name` | `string` | Name the model calls the tool by. Required. |
| `description` | `string` | What the tool does and when to use it. Sent to the model. |
| `parameters` | `PlainObject` | JSON Schema for the input object. Sent to the model. Default an empty object schema. |
| `execute` | `(input, context) => Awaitable<any>` | Runs a client tool. Strings go to the model as is, anything else as JSON. A thrown error becomes an error result. Return `chatToolResult(output, {artifacts})` to pass result sets for generative UI. |
| `interactive` | `boolean` | True for a tool the user answers. Ignored if `execute` is set. Default false. |
| `needsApproval` | `boolean \| (input) => boolean` | True, or a function, to ask the user before each call runs. Client tools only. Default false. |
| `canAllowForConversation` | `boolean` | True to let the user allow the tool for the rest of the conversation, from its approval card. Default false. |
| `approvalPrompt` | `string \| (input) => ReactNode` | The question that asks for approval, in place of the generic one. |
| `allowActions` | `boolean` | False to refuse calls from a generative UI `callTool` action, so that only the model calls the tool. Default true. |
| `preview` | `boolean \| (input) => ReactNode` | What a call will change, shown under its approval prompt. True renders an inline call's own output while it waits. Default none. |
| `sendToModel` | `boolean` | True to send the tool to the model. Default true for client and interactive tools, false for backend tools. |
| `displayName` | `string` | Title of the tool call card. Default the name, humanized. |
| `icon` | `ReactElement` | Icon of the tool call card. |
| `summary` | `(part) => string` | One-line summary next to the title, for example the city looked up. |
| `renderer` | `(part, context) => ReactNode` | Custom body for the card, in place of the input and output JSON. Required for an interactive tool. |
| `display` | `ChatToolDisplay` | How calls show in a reply. See [Tool display](#tool-display). Default `card`. |
| `captionItems` | `(part, context) => ReactNode[]` | Items for the quiet caption row under an inline call, before View input, such as a minimal button that acts on what it showed. Only a call that shows its output, in state `output-available`, gets them. They show with the row, on hover or focus. Inline display only. |

#### Tool display

`display` takes one of four values. Each tool sets its own, and a reply can mix them.

| Value | Shows each call as | Use it for |
|-------|--------------------|------------|
| `card` | A quiet row with title, summary and status, that opens to the input and output, or to the `renderer` output. Two or more calls of one step fold into one "Used 3 tools" row. | Replies with a few calls. The default. |
| `inline` | The `renderer` output alone, in the reply. With no `renderer`, the output itself once the call has one, as markdown if it is text. A status shows only while the input streams, while the call waits for approval, or once it fails or is denied. A denied call renders no output. | Tools that show UI, such as the tools of a `ChatUiCatalog`. A tool whose result is the answer. |
| `timeline` | A row in the reply's activity timeline, one compact block for the whole run. Text between two timeline calls folds into the block as narration. A call that waits for an answer shows as its card under the block's line. | Agents that make many calls per reply. See [Activity timeline](../desktop/cmp/chat/README.md#activity-timeline). |
| `hidden` | Nothing, unless the call waits for the user to approve or answer it. Hidden calls count in no summary. | Bookkeeping calls the user has no use for. |

A call that a sub-agent makes defaults to `timeline`, where it nests under the sub-agent. A call
that started a sub-agent is hidden, whatever its spec says, as the sub-agent's row stands for it,
unless it fails.
Calls to tools that `tools` does not list show as cards, unless the config's `getToolSpec` gives
them a display.

To show an agent's plan, give a plan tool `display: 'inline'` and a `renderer`, or render an
AG-UI activity with a data renderer. See
[Show an agent's plan](../desktop/cmp/chat/README.md#show-an-agents-plan).

The `context` of `execute` is a `ChatToolContext`: `chatModel`, `toolCallId`, and a `signal`
that aborts when the user stops the turn.

The `context` of `renderer`, and of a data renderer, is a `ChatPartRenderContext`: `chatModel`,
the `host` and the `messageId` of the message that holds the part. `host` is a `ChatModel` or a
read-only `ChatTranscript`, and `chatModel` is null unless the host is a `ChatModel`. The context
stays the same object while the message streams, so a part re-renders only when it changes. A renderer that needs the whole
message reads `chatModel.getMessage(messageId)`, and then re-renders on every change to it.

The chat renders each renderer as a component of its own, so a renderer may call hooks, such as
`useLocalModel()` for a model it owns. A card's renderer mounts only while the card is open. See
[`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#render-a-tool-call-as-ui).

### ChatComposerConfig and ChatComposerModel

Pass the config as `ChatModelConfig.composer`, without `host`. The `ChatModel` creates and
manages the composer, as its host. Presentation settings, such as `placeholder` and `maxRows`,
are props of the `ChatComposer` component. See [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#customize-the-composer).

| Property | Type | Description |
|----------|------|-------------|
| `host` | `ChatComposerHost` | The conversation the composer sends to. Required for a composer you create. |
| `enableAttachments` | `boolean` | True to let the user attach files. Default false. |
| `accept` | `string[]` | MIME types (`image/*`, `application/pdf`) or extensions (`.csv`). Default any. |
| `acceptLabel` | `string` | A user-friendly description of the accepted types, such as `'Images, PDF or CSV'`, shown in `attachmentTip`. Default built from `accept`. |
| `maxFiles` | `number` | Most files per message. Default 10. |
| `maxFileSize` | `number` | Largest file, in bytes. Default 10 MB. |
| `drafts` | `'local' \| 'memory'` | Where to keep the draft text. Default `ChatKit.defaults.drafts`. See [Keep drafts](#keep-drafts). |

The five file settings are also `@bindable` members of the model, so an app can change them after
construction, for example to allow files only while an agent that reads them is selected.

| Member | Description |
|--------|-------------|
| `text` | Draft text. `@bindable` - assign it directly. |
| `attachments` | Files attached to the draft, as `ChatFilePart[]`. |
| `attachmentTip` | A user-friendly summary of the attachment rules, such as "Images, PDF or CSV. Up to 4 files, 5 MB each." |
| `isEmpty` | True if the draft has no text and no files. |
| `host` | The `ChatComposerHost` the composer sends to. |
| `chatModel` | The host when it is a `ChatModel`, else null. Stop, per-thread drafts and the status region need one. |
| `canStopAndSend` | True if a send while a reply runs stops the reply, and goes at once. |
| `canSend` | True if the draft is not empty, the host is not busy or `canStopAndSend` is true, and nothing in `sendDisabledReason` blocks it. |
| `sendDisabledReason` | The host's `sendBlockedReason`, `"You're offline"`, or `'Waiting to retry'`, or null. |
| `isOffline` | True while the browser reports it is offline. The draft stays, and nothing queues. |
| `restoredDraft` | The saved draft the composer restored, `{text, savedAt}`, while its notice shows. |
| `retryWait` | The wait before a retry that the server asked for, `{messageId, endsAt}`, while it runs. |
| `retryDueId` | Id of the failed reply whose wait just ran out. A status region retries it. |
| `getStatus(now?)` | The status for the status region - see [Recover from a failed reply](#recover-from-a-failed-reply). |
| `retryDueAsync()` | Resend the turn whose wait ran out, once. A status region calls it. |
| `cancelRetry()` | Stop the wait before a retry. |
| `discardDraft()` | Clear a restored draft and its notice. |
| `submitAsync()` | Send the draft through `host.sendAsync()` and clear it, if it can be sent. |
| `addFilesAsync(files)` | Read files into base64 parts. Files that break the rules are left out, and `attachmentErrors` names them. Throws if attachments are off. |
| `removeAttachment(id)` | Remove one attachment. |
| `clear()` | Clear the text and the attachments, and remove the saved draft. |
| `recallLastMessage()` | Put the text of the last user message into an empty draft. |
| `focus()` | Focus the input, through `inputRef`. A composer component sets the ref. |

### ChatComposerHost

The members a composer reads. Make them observable, so that the composer updates as they
change. Stop, per-thread drafts, and the stall, retry and refresh states of the status region
need the turn loop, so they work only when the host is a `ChatModel`.

| Member | Type | Description |
|--------|------|-------------|
| `isBusy` | `boolean` | True while a reply is in progress. The composer cannot send while busy, unless the host is a `ChatModel` whose `sendWhileBusy` is `stopAndSend`. |
| `sendAsync(spec)` | `(ChatSendSpec) => Promise<void>` | Send a user message. The composer passes its trimmed draft as `{text, files}`. |
| `sendBlockedReason` | `string` | Optional. Why sending must wait, or null. |
| `messages` | `{isUser, text}[]` | Optional. The conversation, oldest first, for `recallLastMessage()`. |

### ChatTranscript

A read-only conversation, for the desktop message list to show without a `ChatModel`.
`ChatModel` implements it. Make the members observable, so that the views update as they change.
`isChatModel(host)` tells a `ChatModel` from a plain transcript.

| Member | Type | Description |
|--------|------|-------------|
| `messages` | `ChatMessage[]` | The conversation, oldest first. |
| `dataRenderers` | `Record<string, ChatDataRenderer>` | Optional. Renderers for data parts, by `dataType`. |
| `textRenderer` | `ChatTextRenderer` | Optional. Renders reply text in place of the kit's markdown. Return null for markdown. |
| `getCopyText(message)` | `string` | Optional. The text Copy copies from a message, or null to hide Copy. Without it, Copy copies the message's `text`, with any UI of the `catalog` in it read as words. |
| `catalog` | `ChatUiCatalog` | Optional. The catalog whose components render in replies, for its text formats and for calls to its tools. |
| `getToolSpec(name)` | `ChatToolSpec` | Optional. The spec of a tool, for how its calls display: title, icon, summary and display mode. Without it, a call shows under its tool's name. |
| `getActivitySpec(dataType)` | `ChatActivitySpec` | Optional. The spec of a type of data part, for how its parts display. Without it, every data part shows inline. |

### ChatSidePanelHost

What a component needs to open content in the side panel. `ChatSidePanelModel` implements it.

| Member | Type | Description |
|--------|------|-------------|
| `isChatSidePanelHost` | `true` | Marks the host, for lookup in model context. |
| `request` | `ChatSidePanelRequest` | The open request, or null. |
| `hasRoom` | `boolean` | True if the panel has room beside the chat now. |
| `canRender(request)`, `canOpen(request)` | `boolean` | True if the panel can render the request, and if it can also show it now. |
| `open(request, opener?)` | `void` | Show a request in place of the last. Close focuses `opener`. |
| `close()` | `void` | Close the panel. |

A document request is `{type: 'document', source, page?, passage?, citation?, messageId?}`. A
table request is `{type: 'table', artifactId, view?, registry?, title?}`, a chart request is
`{type: 'chart', artifactId, view, registry?, title?}`, a time series chart request is
`{type: 'timeSeriesChart', artifactId, props, registry?, title?, onStateChange?}`, a category
chart request is `{type: 'categoryChart', artifactId, props, registry?, title?, onStateChange?}`,
and an XY chart request is `{type: 'xyChart', artifactId, props, registry?, title?}`.
The `registry` holds the artifact. Without it, the panel cannot render a table or a chart.
`ChatSidePanelModel` adds `documentRenderer`, `documentStatus` and `setDocumentStatus()`.

### ChatKitDefaults

Fields of `ChatKit.defaults`. See `ChatKit.ts`.

| Field | Type | Description |
|-------|------|-------------|
| `assistantIcon` | `() => ReactElement` | Returns the icon that marks the assistant. A component's `assistantIcon` prop overrides it. Default `() => Icon.ai()`. |
| `reducedMotionSpinner` | `'static' \| 'spin'` | Under reduced motion, `static` swaps the chat's spinners for a static icon, and `spin` keeps Hoist's spinner. Default `static`. |
| `stallAfterMs` | `number` | Milliseconds with no data from the server before a reply shows as stalled. `ChatModelConfig.stallAfterMs` overrides it. Default 30,000. |
| `statusRefreshMs` | `number` | Milliseconds between the checks `ChatThreadsModel` makes on a turn that runs on the server while its chat does not follow it. Null to check only on Refresh Status. `ChatThreadsConfig.statusRefreshMs` overrides it. Default 5,000. See [A turn running on the server](../threads/README.md#a-turn-running-on-the-server). |
| `statusRefreshTimeoutMs` | `number` | Milliseconds after which `ChatThreadsModel` stops those checks and offers Refresh Status. `ChatThreadsConfig.statusRefreshTimeoutMs` overrides it. Default 1,800,000, 30 minutes. |
| `drafts` | `'local' \| 'memory'` | Where the composer keeps its unsent draft text: local storage, per thread, or memory only. Default `local`. See [Keep drafts](#keep-drafts). |
| `compactMaxWidth` | `number` | Widest chat, in pixels, that shows at compact density. `ChatPanel` and `ChatWorkspace` add `xh-chat--compact` at this width or less. Null to never add it. Default 380. See [Compact density](../desktop/cmp/chat/README.md#compact-density). |
| `shortcuts` | `ChatShortcuts` | Key combos in the format of Hoist's `useHotkeys`, by action: `newChat`, `focusComposer`, `cycleRegions` and `toggleSidebar`. Null drops a shortcut. See [Keyboard](../desktop/cmp/chat/README.md#keyboard). |
| `markdownTableMaxRows` | `number` | Most body rows a markdown table shows in full, in a reply, its reasoning or a tool's output. A longer table shows that many in a card, with Show All. Default 100. |
| `workingCue` | `({message, chatModel}) => ReactNode` | The cue a reply shows while it waits for its first content, in a list with `showMessageHeader: false`. May call hooks. Null for the kit's own, the reply's live status. Default null. |
| `sourceSorts` | `boolean` | True if the app's data source sorts. Set it to match `ChatDataSource.sorts`, before you build the catalog. The table and chart specs by reference then tell the model that a large result may take a sort. A spec's own `sourceSorts` overrides it. Default false. See [Show data by reference](../genui/README.md#show-data-by-reference). |

The kit reads `drafts` and `shortcuts` from the components that use them. Set `shortcuts` before
the chat components render.

`ChatKit.clearLocalData()` removes all of the kit's local data for the current user.
`ChatKit.clearLocalData(threadIds)` removes the drafts of those threads only. See
[Clear the kit's local data](#clear-the-kits-local-data).

### chatAnnouncer

| Member | Type | Description |
|--------|------|-------------|
| `announce(text, politeness?)` | `(string, 'polite' \| 'assertive') => void` | Read text to screen reader users. Default `polite`. |
| `clear()` | `() => void` | Drop waiting announcements and empty both regions. |
| `polite`, `assertive` | `ChatAnnouncement` | The `{id, text}` of each region, or null. Observable. |

## Extension Points

- **Tools** - add client, interactive and backend tools with `ChatToolSpec`. Customize their
  cards with `displayName`, `icon`, `summary` and `renderer`.
- **Data renderers** - draw app content and generative UI from data parts with
  `dataRenderers`. See [Protocols](../docs/protocols.md).
- **Transports and codecs** - connect to any backend. See [`/transport/`](../transport/README.md).
- **Live context** - build the system prompt or the agent context per step, with a function on
  the codec. The function runs before every step, so it sees changes that tools made earlier in
  the turn.
- **Metadata** - record app data on a user message through `ChatSendSpec.metadata`. A backend
  adds keys to an assistant message through the `metadata` of `RUN_FINISHED`.
- **Text transform** - rewrite model text before it is stored, with `textTransform`.
- **Feedback** - send ratings to your backend with `feedback.submitAsync`.
- **Message records** - build history in code with `ChatMessageSpec` and `loadMessages()`, for
  example a greeting, or a thread loaded from your server.
- **Stream reducer** - run a transport without `ChatModel`, and fold its events into your own
  `ChatMessage` with `ChatStreamReducer`. `ChatModel` uses the same reducer for every step. The
  reducer's `agentState` holds the agent's shared state after the step's events. See
  [Use a transport without ChatModel](../transport/README.md#use-a-transport-without-chatmodel).
- **Stored events** - rebuild a thread's replies from the AG-UI events a backend stored, with
  `replayChatEvents`. See
  [Load history from stored events](../threads/README.md#load-history-from-stored-events).

## Common Pitfalls

### Mutating messages or parts

Messages and parts are immutable. The components rely on new objects to know what changed.

```typescript
// ✅ Do: Replace the conversation through the model
const {threadId} = chatModel;
chatModel.loadMessages([...chatModel.getMessageSpecs(), {role: 'assistant', content: 'Noted.'}], threadId);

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

A send while a turn runs does nothing, and logs at debug level. The exception is a send with
`stopAndSend`, which stops the turn. See [Send while a reply runs](#send-while-a-reply-runs). Wait for the promise from the
previous call, or check `isBusy`, before you send from code.

## Related Packages

- [`/transport/`](../transport/README.md) - transports, codecs, `ChatEvent`, and server contracts
- [`/threads/`](../threads/README.md) - the thread layer: a store adapter and one chat per open
  thread
- [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md) - desktop components that render a
  `ChatModel`
- [`/genui/`](../genui/README.md) - the generative UI catalog, whose components are inline tools
- [`/cmp/markdown/`](../cmp/markdown/README.md) - the streaming markdown renderer
- [Architecture](../docs/architecture.md) - layers, the flow of one turn, and render performance
- [Protocols](../docs/protocols.md) - AG-UI, Anthropic, generative UI, and the Vercel AI SDK
  vocabulary
- hoist-react `/core/` - `HoistModel`, `@managed`, and element factories
- hoist-react `/mobx/` - `@bindable` and observable state
