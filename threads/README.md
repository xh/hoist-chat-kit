# Threads Package

| Section | Description |
|---------|-------------|
| [Overview](#overview) | What the thread layer does, and the key features |
| [Architecture](#architecture) | The key types, open chats, thread ids and the concurrency rules |
| [Usage](#usage) | Implementing a store, creating the model, selecting, background turns, history, search, edits, titles, server turns, deep links, grouping, a conversation of the app's own |
| [Extension Points](#extension-points) | Stores, chat creation, conversations, titles, and the chat seams the layer uses |
| [Common Pitfalls](#common-pitfalls) | Mistakes that compile but misbehave |
| [Related Packages](#related-packages) | Core models, transports, and Hoist packages |

## Overview

The `/threads/` package holds the thread layer: the models for a user's list of conversations
that a backend stores. An app implements a `ChatThreadStore` against its backend, and a
`ChatThreadsModel` does the rest. It lists the threads, opens a `ChatModel` for the selected
one, and keeps every async result where it belongs. The package is platform-neutral and has no
UI. The desktop [thread list](../desktop/cmp/threads/README.md) and
[workspace](../desktop/cmp/workspace/README.md) build on it.

Import from `@xh/hoist-chat-kit/threads`.

Key features:

- **A store adapter** - methods to list threads and to load a thread's history. Rename, delete and
  feedback are optional.
- **Any conversation** - a `ChatModel`, or an adapter to a chat on another library. See
  [Use a conversation of the app's own](#use-a-conversation-of-the-apps-own).
- **One chat per open thread** - a turn runs on in the background when the user switches threads,
  and the list shows its thread as running.
- **Both kinds of thread id** - ids the browser mints, for a backend that creates the thread on its
  first run, or ids the backend mints and reports on `RUN_STARTED`.
- **Server-side search** - debounced, through the store's query.
- **Edits that show at once** - rename and delete apply before the store answers, and roll
  back with a toast if it fails.
- **Deep links** - the selected thread and a route parameter stay in sync both ways.
- **Recency groups** - `groupThreadsByRecency()` sorts threads into Today, Yesterday and older
  groups for a list UI.

## Architecture

| Type | What it is for |
|------|----------------|
| `ChatThreadsModel` | Holds the thread list, the selection and the open conversations. An app creates one, and the list and workspace components render it. |
| `ChatThreadStore` | The adapter to the backend. The app implements it, and the threads model calls it. |
| `ChatConversation` | One open thread, as the threads model sees it. The kit wraps each `ChatModel` from `createChatModel` in one. An app over another library implements it. |

`ChatThreadsConfig` takes the store, and either `createChatModel` or `createConversation`. The
doc comments of these types hold every option and member.

### Open chats

The threads model holds a `ChatModel` for each open thread. It keeps a chat open while one of these
holds, and destroys it otherwise:

- Its thread is selected.
- Its turn runs, or is paused for the user.
- Its turn failed or was interrupted in the background, and the user has not seen that yet.

A turn therefore keeps running after the user switches away, and a turn that waits for an
approval keeps its question. When a turn ends, the model also reloads the list, because the
backend may have titled the thread.

The model keeps some state of a closed thread, in memory for the session, and gives it back when
the thread opens again:

- **The draft**, and any run options the user changed. With no such change, the thread opens with
  the run options of its last question.
- **Unsent feedback comments.** A comment finds its message in the reloaded history by the id it
  streamed under, or by the server's ids that the reply recorded. A comment that was sending as
  the chat closed does not come back. A reload of an open thread keeps its comments too.
- **The agent's shared state** - see
  [Restore an agent's shared state](#restore-an-agents-shared-state).

A new thread that the backend never saw leaves the list when its chat closes, and its drafts go,
in memory and in local storage. No list can bring it back.

The model sees each open thread through the `ChatConversation` contract. A conversation from
`createConversation` gets the same open and close rules. It gets no drafts, feedback or send
blockers, as the model has no `ChatModel` to wire.

The app builds each chat with `createChatModel`. The threads model then wires three seams on
it:

- `setFeedbackSubmitter()`, with the store's `submitFeedbackAsync`, unless the chat has its own
  `feedback.submitAsync`.
- `addSendBlocker()`, which holds back sends while the history loads, after it fails, and
  while the server runs a turn the chat does not follow. See
  [A turn running on the server](#a-turn-running-on-the-server).
- `setStatusRefresher()`, which reloads the thread's history and the thread list for Refresh
  Status.

### Thread ids

A new thread starts with an id the browser mints. It can change once, on its first turn. In
server mode, the first `RUN_STARTED` can report the backend's id, and the chat adopts it. A
backend that mints its own ids creates the thread on that first request. See
[Server-owned conversations](../transport/README.md#server-owned-conversations).

The threads model then re-keys the thread: its chat, its summary, any pending edit, the
selection and the route parameter. The composer moves the thread's draft. A chat that changes
its id while idle, after `clear()` or `loadMessages()`, holds a new thread. The old thread stays
in the list.

A delete during a new thread's first turn, before `RUN_STARTED`, stops the turn and deletes the
browser's id from the store. A backend that mints its own ids may already have created the
thread under its id, which the kit never learned. That thread comes back on the next list, and
the user can delete it again.

### Concurrency rules

The model applies each async result only where it still belongs. These rules are the model's
spec, and each has a unit test.

| # | Rule | How the model keeps it |
|---|------|------------------------|
| 1 | A list applies only if no newer list has. Pending renames and deletes lay over it by id. | Each list request takes a number. A response applies only if its number beats the last applied one and its search is still current. An edit stays laid over the list until a list requested after the store call ended applies, so a list already in flight cannot undo it. |
| 2 | A history load for thread B is discarded if the user has since selected C. Its failure is logged, never shown in C. | Each load takes a key from its open thread. Leaving B closes its chat, and a load applies only while its thread is open and its key is the latest. |
| 3 | A new thread opened during a load never shows the old thread's messages. | A new thread gets a new chat. A load writes only to the chat that asked for it. |
| 4 | Events from a run apply only to that run's chat. | The threads model never routes events. Each chat guards its own turn. |
| 5 | Run options and drafts never leak into another thread. | Each thread has its own chat. A closed thread's draft is kept under its id. |
| 6 | A 404 is a missing thread, which blocks sends, and an empty page an empty one. Any other failure blocks sends on that thread only, with an error and a reload. | The thread's load state feeds `isThreadNotFound`, its own send blocker and `loadError`. |
| 7 | A turn that ends with no content is an error. | `ChatModel` fails a run that finishes with an empty reply, with code `empty-response`. |

## Usage

### Implement a thread store

Implement `ChatThreadStore` against your backend. Map the backend's records to `ChatThreadSummary`
and `ChatMessageSpec`. Here `toMessageSpecs` is the app's own mapping function:

```typescript
export class AssistantThreadStore implements ChatThreadStore {
    async listThreadsAsync({search}: ChatThreadQuery) {
        const chats = await XH.fetchJson({url: 'assistant/chats', params: {search, limit: 100}});
        return {
            threads: chats.map(it => ({
                id: it.sessionId,
                title: it.title,
                lastActivityAt: it.lastActivityAt * 1000 // This backend sends seconds
            }))
        };
    }

    async loadMessagesAsync({threadId}: ChatMessageQuery) {
        const messages = await XH.fetchJson({url: `assistant/chats/${threadId}/messages`});
        return {messages: messages.flatMap(toMessageSpecs)};
    }

    async renameThreadAsync(threadId: string, title: string) {
        await XH.fetchService.patchJson({url: `assistant/chats/${threadId}`, body: {title}});
    }

    async deleteThreadsAsync(threadIds: string[]) {
        await Promise.all(
            threadIds.map(id => XH.fetchService.deleteJson({url: `assistant/chats/${id}`}))
        );
    }
}
```

- **Order** - return threads most recently active first, and messages oldest first.
- **A missing thread** - throw an error with `httpStatus` 404, as Hoist's `FetchService` does for
  a 404 response.
- **An empty thread** - return an empty page for a thread with no messages yet.
- **A delete of a missing thread** - succeed.
- **Optional methods** - leave out a method the backend cannot serve. `canRename` and `canDelete`
  on the model are then false, and the kit's thread list hides the action.

The Toolbox Chat Kit example has a store that keeps its threads in the browser. See
`client-app/src/desktop/tabs/chatkit/integrations/LocalThreadStore.ts` in Toolbox, and
`WorkspacePanel.ts` beside it for the model.

### Create a threads model

Create the model with the store and a `createChatModel` function. Pass `threadId` to each
`ChatModel`.

```typescript
export class AssistantModel extends HoistModel {
    @managed threadsModel = new ChatThreadsModel({
        store: new AssistantThreadStore(),
        createChatModel: ({threadId}) =>
            new ChatModel({
                threadId,
                historyMode: 'server',
                transport: new SseChatTransport({url: 'assistant/query'})
            }),
        route: {name: 'default.assistant', param: 'threadId'}
    });

    override async doLoadAsync(loadSpec: LoadSpec) {
        await this.threadsModel.loadAsync(loadSpec);
    }
}
```

A `ChatThreadsModel` that a component creates, with `creates()` or `useLocalModel()`, loads its
list when the component mounts, as any Hoist model with `doLoadAsync()` does.

`createChatModel` runs each time a thread opens. It also gets `isNew`, which is false for a thread
whose history is about to load. Use it to give new threads a greeting, in `initialMessages`.

Some backends cannot re-run a thread from an edited message, replace a reply or resend a failed
turn. For those, pass `allowEdit`, `allowRegenerate` or `allowRetry` as false to each `ChatModel`.
See [`/core/`](../core/README.md#hide-edit-regenerate-and-try-again).

### Select a thread, or start one

```typescript
await threadsModel.selectThreadAsync(threadId);   // Opens the chat and loads its history
const chatModel = threadsModel.newThread();       // A new, empty thread, selected

// Start from a suggestion, with the user's current picks
threadsModel.newThread({draft: 'Summarize the guidelines', runOptions: {documentIds}});
```

Render `threadsModel.chatModel` with a chat panel. It changes with the selection, so bind the
panel to it in a component that observes the threads model.

### Say when the chat is hidden

The selection outlives the view that shows it. A route binding keeps it while the user is on
another page. An app may also keep its chat behind a tab or in a collapsed panel. The model needs
to know, so that a reply that finishes meanwhile gets the new-reply mark, and the list shows no
selection. With a `route`, the model knows from the router. If the app hides the chat some other
way, set `isChatShown`:

```typescript
// In the app's model, as the chat tab opens and closes
this.addReaction({
    track: () => this.tabModel.activeTabId === 'chat',
    run: isShown => (this.threadsModel.isChatShown = isShown),
    fireImmediately: true
});
```

An app that always shows its chat leaves `isChatShown` alone. `isSelectionShown` combines it with
the route, and is what the model and the list read. When it turns true, the thread then shown
counts as seen a moment later, as when the user opens a thread.

A selection made as the chat shows, by the app or by the route binding, is the one that counts. A
thread left while hidden keeps its marks. To show the chat and select a thread, do both in one
tick, with no await between, or select first.

### Let turns run in the background

Turns run in the background, in as many threads at once as the user starts. The model reports the
state of each thread for a list to show:

- **Running** - `runningThreadIds` holds each thread with a turn running here. It also holds each
  thread whose summary has `isRunning` from the store, such as a turn that runs on after a page
  reload.
- **Waiting for the user** - `awaitingThreadIds` holds each thread whose turn is paused for an
  approval, or for the answer to an interactive tool. Its chat stays open until the user answers.
- **A new reply** - `finishedAwayThreadIds` holds each thread whose turn ended while the user was
  not looking at it: another thread was selected, or the selection was hidden. The thread leaves
  it once the user looks at it, or a new turn starts in it.
- **Ended early** - `endedEarlyThreads` holds each thread whose background turn failed, or was
  cut short by the server, with its error as the reason. The mark holds until the user looks at
  the thread, or a new turn starts in it.

The chat of a turn that ended early stays open until the user looks at it. The user then sees the
failed turn with its error, even from a backend that does not store failed turns.

The store's `lastRunEnd` and `lastRunReason` also feed `endedEarlyThreads`, for a thread whose turn
neither runs nor waits here. The model skips them if the user has seen the thread, in this
session, since its last activity. Neither mark shows on the thread the user is looking at.

### Cap the list and the history

The threads model does not page. It shows the threads that `listThreadsAsync` returns, and the
messages that `loadMessagesAsync` returns. A store over a large backend caps each, as the
[example store](#implement-a-thread-store) caps its list with a `limit` parameter.

A store whose backend returns history a page at a time can set `nextCursor` on the page. The
kit ignores it, and shows the messages the page holds.

### Load history from stored events

A backend that stores each turn's AG-UI events can return them for the store to replay.
`replayChatEvents` from `/core/` runs a turn's events through the same reducer as a live
stream. The reply then loads with its tool calls, sub-agents and activity. Pass a new decoder for
each turn, so that stored events pass the same AG-UI checks as a live stream. Pass the chat's
`textTransform` too, if it has one.

```typescript
export class AssistantThreadStore implements ChatThreadStore {
    private codec = new AgUiCodec();

    async loadMessagesAsync({threadId}: ChatMessageQuery) {
        const turns = await XH.fetchJson({url: `assistant/chats/${threadId}/turns`});
        return {
            messages: turns.flatMap(turn => {
                const reply = replayChatEvents(turn.events, {
                        decoder: this.codec.createDecoder(),
                        id: turn.answerId,
                        status: turn.status === 'cancelled' ? 'aborted' : null,
                        metadata: {serverId: turn.answerId}
                    }),
                    user: ChatMessageSpec = {
                        id: turn.requestId,
                        role: 'user',
                        content: turn.userMessage,
                        createdAt: turn.createdAt ?? reply.createdAt
                    };
                return [user, reply];
            })
        };
    }

    // ...listThreadsAsync and the rest, as above
}
```

- **Times** come from the events' `timestamp`s, not from the load. The reply starts at its first
  event, and each part ends at the event that ends it. Stamp every event as the agent emits it.
- **Status** follows from how the events end. `RUN_FINISHED` completes the reply, pauses it if the
  run ended on interrupts for the user, or stops it with a `cancelled` outcome. `RUN_ERROR` fails
  it. With neither, the turn is still running on the server, and the reply loads detached.
- **A status of your own** - pass `status` when the backend records the outcome its own way. An
  example is a turn the user stopped that it stores as a `RUN_ERROR`.
- **A failed reply** shows as failed, with its error, and not as "Not sent", even with no
  events. The backend has the turn, so its message was sent. A reply whose events end in
  `RUN_ERROR` keeps that event's code and retry safety.
- **A failure with no closing event** - if you pass `status: 'error'` and the events end in neither
  `RUN_FINISHED` nor `RUN_ERROR`, the reply gets error code `incomplete-stream`. In server mode
  that is not retry-safe, since the backend may have run some of the turn's tools. The model reloads
  the thread once to check on it. The chat then offers Refresh Status, and not Try Again. Pass
  `metadata: {retrySafe: true}` if you know a resend is safe, or your own `errorCode`.
- **A cut stream** should end with a `RUN_ERROR` as it is stored. AG-UI's checks reject a
  `RUN_FINISHED` while a message or tool call is still open, and a second `RUN_STARTED` or
  `RUN_FINISHED` for one run. A reply whose events fail the checks loads failed, with what came
  before the bad event. The rest of the thread loads as normal.
- **The user's message** is not among AG-UI events. Build it from the backend's own record. If
  that record has no time, give it the reply's, so that it does not read as sent just now.
- **Superseded attempts** drop, as they do live.
- **Shared state** is not part of a reply, so the replay skips `STATE_SNAPSHOT` and `STATE_DELTA`
  events. See [Restore an agent's shared state](#restore-an-agents-shared-state).

### Restore a stopped reply and its follow-up

In a chat with `sendWhileBusy: 'stopAndSend'`, a user's message can stop the reply before it. To
show such a turn as it showed live, give the kit two facts from the backend's record:

- `status: 'aborted'` on the stopped reply. Pass it to `replayChatEvents()` too. Work saved with no
  result then shows as cancelled.
- `metadata: {stopAndSend: true}` on the user message that stopped it.

```typescript
const user: ChatMessageSpec = {
    id: turn.requestId,
    role: 'user',
    content: turn.userMessage,
    metadata: turn.isInterrupting ? {stopAndSend: true} : {}
};
```

A list with `mergeStopAndSend` needs both to show the two replies as one. See
[Send while a reply runs](../core/README.md#send-while-a-reply-runs).

### Restore an agent's shared state

A chat holds the state that its agent shares, as `ChatModel.agentState`, and sends it back with
every run. The kit does not store it. Each time a thread's history loads, the model sets the
chat's state from the first of these that applies:

1. The `agentState` that the store returns with the messages.
2. The state the thread last had on this page, if its chat saw the thread's last run end. The
   model keeps the state of a closed thread in memory, as it keeps drafts, so a switch to another
   thread and back loses nothing.
3. The `agentState` from the chat's config, as the thread opens with no turn running in it.
4. An empty object.

Step 2 needs a run that completed, paused for the user, or ended with a `cancelled` outcome. It does
not hold for a run that failed or that the user stopped. Nor does it hold for one that the server
finished without the chat, as after a detach. After a page reload, or in another tab, the model has
no state to keep.

The next run then starts from the config's state or an empty one. That is fine for a backend that
keeps its own state and sends a snapshot at the start of each run. A backend that takes the
request's `state` as its base loses the agent's state. For such a backend, return the state from
the store:

```typescript
async loadMessagesAsync({threadId}: ChatMessageQuery) {
    const thread = await XH.fetchJson({url: `assistant/chats/${threadId}`});
    return {messages: thread.messages, agentState: thread.state};
}
```

Return the state the backend holds for the thread, such as the values of a LangGraph checkpoint.
The store's state replaces the chat's on every load, a reload and Refresh Status included. It
therefore discards a change the app made that no run carried. A store that replays stored events
returns it too, as `replayChatEvents` skips state events.

While a turn runs on the server that the chat does not follow, `setAgentState()` takes no
change, and `canSetAgentState` is false. See
[Share state with an agent](../core/README.md#share-state-with-an-agent).

### Search

Bind a text input to `search`. The list reloads a moment after the text stops changing, with
the trimmed text as `query.search`. A response for an older search is dropped. While a search is
active, the list shows only what the store returned for it.

```typescript
textInput({bind: 'search', model: threadsModel, placeholder: 'Search conversations'});
```

### Rename and delete

```typescript
await threadsModel.renameThreadAsync(threadId, 'Q3 budget');
await threadsModel.deleteThreadsAsync([threadId, otherThreadId]);
```

Each change shows at once. If the store fails, the change rolls back and a toast says so. Check
`canRename` and `canDelete` before you show each action. A call that the store has no method for
rejects, as does a rename to an empty title.

A delete closes the threads' chats, and stops any turn running in one. It also removes their
drafts, in memory and in local storage, and a rollback does not bring those back. If it deletes the
selected thread, the model selects a new one.

A title that the backend already holds, such as one it wrote in the background, needs no rename.
Show it with `showThreadTitle()`, which neither calls the store nor reloads the list:

```typescript
threadsModel.showThreadTitle(threadId, title);
```

The title shows in the list and the workspace header at once, including for a new thread on its
first turn. It holds until a list requested after the call applies, and that list's title then
shows. The model ignores a thread that is neither in the store's list nor started on this page.

### Title new threads

A new thread shows the start of its first message as its title until the store lists one. For a
better title, such as a summary that a model writes, give `titleThreadAsync`. It returns the
title, and the model saves it:

```typescript
new ChatThreadsModel({
    store,
    createChatModel,
    titleThreadAsync: ({text}) =>
        XH.fetchService.postJson({url: 'assistant/summarizeTitle', body: {text}})
});
```

**When it runs.** The model calls it once for each thread the user starts on this page, as soon as
the backend has the thread. That is when the first of these happens:

- A reply records its run id from `RUN_STARTED`. A backend that plans before it answers therefore
  gets the call at the start of the run, not at its first content.
- A reply starts to stream.
- The store lists the thread.

The reply streams as usual and never waits for the title. The model does not call the function for
a thread opened from the list or after a reload. Nor does it title a thread whose chat closes
before a turn reaches the backend.

**The text.** `text` is the user's first message, unless an earlier turn failed before it reached
the backend. It is then the message of the turn that did.

**The save.** The model saves the title through the store's `renameThreadAsync`, which this option
requires. The list and the workspace header show it at once. With a store that cannot rename, title
threads in your app and call `showThreadTitle()`.

**Avoid:** both `titleThreadAsync` and `showThreadTitle()` for one thread. A title the app shows
does not stop the model from saving a later one from `titleThreadAsync`.

**A rename by the user** on this page wins. The title waits while a rename saves, and is dropped if
the rename saved. A rename made while the title saves goes to the store after it.

**A failure** of your function or of the save, or a null title, leaves the thread's title as it
was. The model logs a failure, and the user sees no error.

**With `createConversation`**, `text` is null, so read the message from the conversation. A
conversation that leaves out `isSaved` counts as saved when its first turn ends, so the model
makes the call then. If it changes its thread id while idle, the model takes the thread as one the
backend has, and does not title it. Report `isSaved` false for a thread the user clears into a new
one.

### Recover from a failed load

If a thread's history fails to load, `loadError` holds the error. The thread's chat blocks sends
with "The conversation did not load. Reload it to continue." Other threads are not affected.
Show the error with a button that calls `reloadThreadAsync()`. The same method catches up on a
turn that the backend finished on its own.

### A turn running on the server

A thread can hold a turn that runs on the server while its chat does not follow it, as after a
page reload. The model then blocks sends to the thread, checks on the turn, and loads the reply once
the turn ends. It does so for a chat from `createChatModel` only.

The block applies while the store lists the thread with `isRunning`, and the history has no settled
reply to the turn yet. A store that does not report `isRunning` gets no block, and no wait on the
run. The history has no settled reply if it:

- is empty, before the backend saves the turn.
- ends with the user's message.
- ends with a reply left running - see the `detached` metadata in
  [`/core/`](../core/README.md#stop-or-detach-a-turn).
- ends with a reply that failed in a way that is not retry-safe, such as a dropped connection in
  server mode.

A list that holds the thread shows the backend holds it, even if its first turn dropped before any
event reached the chat.

While the turn runs:

- The thread blocks sends with "Wait for the reply to finish.", so that a send never starts a
  second run. Send shows the reason as its tooltip, once the draft has content.
- The message list shows "Still working on the server" in place of the empty state of a new chat,
  or after the user's question. The composer's start items breathe. See
  `ChatModel.isRunningOnServer`.
- The status region shows nothing for the block while the model checks on the turn. Once the model
  stops, the region offers Refresh Status.

#### How the model checks on the turn

The model checks every `statusRefreshMs`. Each check reloads the thread list quietly, with no busy
state. A hidden page makes no checks, as Hoist's auto-refresh makes none, and checks at once when
it shows again. A thread with no messages yet also reloads its history on each check, so that the
turn shows once the backend saves it.

Once a list shows the run done, the thread reloads its history at once, and reads as waiting
until the reply lands. A reload that fails leaves the reply due, for the next check. So does one
that lands before the backend saved the reply, for a few reloads. If none brings a reply, the
run died: the block lifts, and the model stops. A history load for a check shows no load state, and
never applies over a turn the user started meanwhile.

The model also checks on a reply that may still change while no list shows its run going. That is a
detached reply, or one that failed in a way that is not retry-safe. It reloads the history at a
check. If that reload leaves the reply as it was, the run died, and the model stops.

The model does not check on a thread the backend never saw, as when its first turn fails before
reaching it. Refresh Status there reloads the list, and the history only once the list holds the
thread.

#### How the model checks on the thread list

The thread list gets the same checks, with either kind of conversation. While the list shows a
thread as working, and no chat on the page streams its turn, each check reloads the list. The
thread stops showing as working within a check of its run's end, whether the user has it open or
not.

The checks stop once no thread shows as working. They stop for each thread after
`statusRefreshTimeoutMs`, counted from the first list that showed it working. The row then keeps
the last state the list reported.

#### When the checks stop

The model makes no checks of its own on an open thread in these cases, and the status region
offers Refresh Status:

- **The wait times out**, after `statusRefreshTimeoutMs`. Sends still wait, and a list that shows
  the run done still brings the reply.
- **The run died.** The thread takes sends again. The region offers Refresh Status only if the
  history ends with a reply left running or failed. A list that shows the thread running again
  wakes the checks.
- **A search leaves the thread out of the list.** The search does not lift the block, as the
  model keeps the `isRunning` of the last list that held the thread.
- **`statusRefreshMs` is null.** A list that shows the run done still reloads the thread's
  history. The first reload that lands decides if the run died.

A stalled reply, whose stream is still open, offers Refresh Status either way.

`ChatKit.defaults` holds the default of both options. `ChatThreadsConfig` overrides them for one
model.

### Link to a thread

Set `route` to a route with a parameter for the thread id. An optional query parameter suits
it, because a new thread has no id in the URL until the backend has it.

```typescript
// AppModel.getRoutes()
{name: 'default', path: '/app', children: [{name: 'assistant', path: '/assistant?threadId'}]}

// ChatThreadsConfig
route: {name: 'default.assistant', param: 'threadId'}
```

A deep link selects its thread. A selection replaces the parameter, with no new history entry.
On the route with no parameter, the model writes the current selection into it. The model
ignores other routes.

A thread can instead have its own path, as a child route with the id in its path. Set
`threadRoute` to that route. The model navigates to it when a thread is selected, and back to
`name` for a new thread.

```typescript
// AppModel.getRoutes()
{
    name: 'default',
    path: '/app',
    children: [{name: 'chat', path: '/chat', children: [{name: 'thread', path: '/:threadId'}]}]
}

// ChatThreadsConfig
route: {name: 'default.chat', param: 'threadId', threadRoute: 'default.chat.thread'}
```

A new thread stays out of the route until the backend has it. That is when its first reply records
its run id from `RUN_STARTED` or starts to stream, or when the store lists it. A turn that fails
before any response, or that the user stops before its run starts, leaves the thread out. The route
stays on its base path until then, so a reload or a bookmark before the first send opens a new
chat. A thread that adopts the backend's id goes into the route under that id.

A deep link to a thread that the store reports missing, with a 404, sets `isThreadNotFound`. The
thread then blocks sends, so that a send never recreates a deleted id. The workspace shows
"Thread not found" with New Chat, in place of the chat. An app with its own layout reads the flag
the same way.

Off the route, the selection stays, so that a return restores it, and `isSelectionShown` is
false. A list shown on every page then marks a reply that finishes in the selected thread as
new, and shows the thread as not selected. A click on a row there selects the thread, and does
not navigate. Bring the router to the chat in the list's `onThreadClick`. On return the
thread counts as seen. See [Say when the chat is hidden](#say-when-the-chat-is-hidden).

### Group the list by recency

```typescript
const groups = groupThreadsByRecency(threadsModel.threads);
// [{key: 'today', label: 'Today', threads}, {key: 'yesterday', label: 'Yesterday', threads}, ...]
```

Threads group by the calendar day of `lastActivityAt` in the browser's time zone. Each group is
sorted most recent first, and empty groups are left out. See `ChatThreadGroupKey` for the groups.

### Use a conversation of the app's own

An app whose conversation runs on another library can still show the kit's thread list, or the
whole [workspace](../desktop/cmp/workspace/README.md#show-the-apps-own-conversation). Implement
`ChatConversation` as a small adapter to that library's state for one thread, and pass
`createConversation` in place of `createChatModel`. The store then needs no `loadMessagesAsync`,
because each conversation loads its own history.

```typescript
/** One thread of the app's chat model, which runs on another library. */
export class AppConversation extends HoistBase implements ChatConversation {
    readonly threadId: string;
    private readonly isNew: boolean;

    constructor(
        private readonly chat: AppChatModel,
        {threadId, isNew}: ChatConversationSpec
    ) {
        super();
        this.threadId = threadId;
        this.isNew = isNew;
        if (isNew) chat.startThread(threadId);
    }

    get isBusy(): boolean {
        return this.chat.runningThreadIds.includes(this.threadId);
    }

    get isSaved(): boolean {
        return !this.isNew || this.chat.savedThreadIds.includes(this.threadId);
    }

    async loadAsync() {
        await this.chat.openThreadAsync(this.threadId);
    }

    stop() {
        this.chat.stopThread(this.threadId);
    }
}

// In the app's model
@managed threadsModel = new ChatThreadsModel({
    store: new AssistantThreadStore(),
    createConversation: spec => new AppConversation(this.chatModel, spec)
});
```

Mark each member that changes as observable, or compute it from observables, so that the threads
model sees the change. See `ChatConversation` for the contract of each member. The threads model
then drives the app's chat:

- **Select** - a click on a thread opens a conversation for it and calls `loadAsync()`. Open the
  thread in the other library there. `isThreadLoading`, `loadError` and `isThreadNotFound` follow
  the load, as for a `ChatModel`.
- **New Chat** - opens a conversation with `isNew` true and a thread id the browser minted. Start a
  new thread in the other library under that id, and apply the `seed` if there is one. A library
  that takes its ids from the backend instead changes `threadId` once, during the first turn, and
  the model re-keys the thread.
- **Turns** - the list shows a thread as running while its conversation is `isBusy`. The
  conversation stays open while its turn runs, so give each one the state of its own thread.
  When a turn ends, the list reloads, for a title the backend set.
- **Marks** - a turn that ends in the background shows as a new reply, unless `endedEarly` says it
  failed, was interrupted, or was cancelled.
- **Saved** - a new thread goes into the route, and stays in the list when it closes, once
  `isSaved` is true or the store lists it. Without `isSaved`, the end of a turn that the user did
  not cancel counts.
- **Delete** - calls `stop()`, then destroys the conversation. A delete of the selected thread
  opens a new one.
- **Show** - a library that shows one thread at a time must follow `selectedThreadId`, not
  `loadAsync()`. A user who returns to a thread whose turn still runs finds its conversation open,
  and the model does not load it again.

```typescript
// In the app's model
this.addReaction({
    track: () => this.threadsModel.selectedThreadId,
    run: threadId => this.chatModel.showThread(threadId),
    fireImmediately: true
});
```

Call `selectThreadAsync()` when the user opens a thread from inside the other library. Call
`refreshAsync()` when that library creates or changes a thread on its own. The model ignores a
selection of the thread already selected, so the two sides cannot loop.

`chatModel` and the return of `newThread()` are null with `createConversation`. Read
`conversation` instead. The row states are only as good as the conversation's members: a
conversation that leaves out `isAwaitingUser` and `endedEarly` never shows those marks.

## Extension Points

- **Stores** - implement `ChatThreadStore` for any backend. See
  [Implement a thread store](#implement-a-thread-store).
- **Chat creation** - `createChatModel` configures each chat as usual: transport, tools,
  renderers, `feedback`, `track` and a `sendBlocker` of the app's own. See
  [Create a threads model](#create-a-threads-model).
- **Conversations** - `createConversation` puts a chat that runs on another library behind the
  same thread layer. See [Use a conversation of the app's own](#use-a-conversation-of-the-apps-own).
- **Titles** - `titleThreadAsync` writes a title for each new thread. See
  [Title new threads](#title-new-threads).
- **Chat seams** - `ChatModel.addSendBlocker()`, `setFeedbackSubmitter()` and
  `setStatusRefresher()` are public, so a custom thread layer can use them too. See
  [Open chats](#open-chats) for how this one does.

## Common Pitfalls

### Ignoring the thread id in `createChatModel`

The model checks that each chat takes the id it passes, and throws if not.

```typescript
// ✅ Do
createChatModel: ({threadId}) => new ChatModel({threadId, transport})

// ❌ Don't: The chat mints its own id, which the threads model cannot track
createChatModel: () => new ChatModel({transport})
```

### Expecting a failed list to stay quiet

A failed list sets `listError` and goes to `XH.handleException` with no alert, which logs a console
error of the form `[ExceptionHandler] | <message>`. A test that fails on console errors should
expect it, or mock `XH.handleException`. An auto-refresh that fails logs a warning only.

### Holding on to a chat

The model destroys a chat once its thread closes - see [Open chats](#open-chats). Read
`threadsModel.chatModel` when you need it, rather than keep a reference. The same holds for
`threadsModel.conversation`.

### Ending a turn before its work is done

When a conversation's `isBusy` turns false while the user reads another thread, the threads model
destroys it at once. Save the turn's messages, and anything else the turn needs, before `isBusy`
turns false. Otherwise a `destroy()` that drops the conversation's state can lose them.

```typescript
// ✅ Do: Save, then end the turn
await backend.saveMessagesAsync(threadId, messages);
setRunning(threadId, false);

// ❌ Don't: The conversation may be gone before the save reads its messages
setRunning(threadId, false);
await backend.saveMessagesAsync(threadId, messages);
```

### Ending a turn with isBusy alone when the user switches threads

The threads model keeps a busy conversation open, and lists its thread as running. A library that
cancels the reply when the user opens another thread must say so. A conversation whose `isBusy`
turns false with `endedEarly` null counts as a finished turn, and its row shows a new reply that
does not exist. Set `endedEarly` first, or in the same action. `cancelled` leaves the row as it
was. `interrupted` marks it, with the reason as a tooltip, for a reply the user should know was
cut short.

```typescript
// ✅ Do: Report the cancel, then end the turn
@action
onThreadCancelled(threadId: string) {
    this.endedEarly = {runEnd: 'cancelled', reason: null};
    this.isBusy = false;
}

// ❌ Don't: The row shows a new reply
this.isBusy = false;
```

A library that stops following a turn that goes on running on the server does the same. Have the
store report `isRunning` for that thread, so that the list still shows it running.

### Reporting a missing thread without a 404

The model marks a thread not found only for a 404, and shows an empty page as an empty thread.
Any other error blocks sends on the thread. A store whose backend reports a missing thread some
other way should map it to an error with `httpStatus` 404.

A conversation of the app's own may choose the empty thread on purpose, such as for a deep link to
a thread the backend has not saved yet. Resolve `loadAsync()`, and the thread opens empty. It counts
as saved, so its id stays in the route, the workspace's header says "New chat", and the first turn
creates it. Reject with a 404 to show "Thread not found" instead.

```typescript
// ✅ Do: Report a missing thread as a 404
if (!chat) throw XH.exception({message: 'Chat not found.', httpStatus: 404});

// ❌ Don't: An empty page reads as an empty thread, never "Thread not found"
if (!chat) return {messages: []};
```

## Related Packages

- [`/core/`](../core/README.md) - `ChatModel`, feedback and server mode
- [`/transport/`](../transport/README.md) - transports, `ScriptedChatTransport`, and server ids
- [Architecture](../docs/architecture.md) - the two conversation shapes
- hoist-react `/core/` - `HoistModel`, `loadAsync()`, and `TaskObserver`
- hoist-react routing doc - `XH.routerState`, `XH.navigate()` and route parameters
