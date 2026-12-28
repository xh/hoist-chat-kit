# Desktop Thread List

| Section | Description |
|---------|-------------|
| [Overview](#overview) | What the thread list does, and the key features |
| [Architecture](#architecture) | `ChatThreadList`, its model, the row states and the keyboard |
| [Usage](#usage) | A list in a sidebar, more buttons, deep links, search focus |
| [Extension Points](#extension-points) | The theme variables |
| [Common Pitfalls](#common-pitfalls) | Mistakes that compile but misbehave |
| [Related Packages](#related-packages) | The thread layer, the workspace and Hoist packages |

## Overview

The `/desktop/cmp/threads/` package holds `ChatThreadList`, the desktop list of a user's
threads. It renders the threads of a [`ChatThreadsModel`](../../../threads/README.md). The two
are a pair. The [workspace](../workspace/README.md) shows the list in its sidebar. An app can also
place it on its own.

Import from `@xh/hoist-chat-kit/desktop/cmp/threads`. The package also holds
`ChatThreadStatus`, which shows the selected thread's loading, "not found" and failed states in a
frame of the app's own. See `ChatThreadListProps` and `ChatThreadStatusProps` for every prop.

Key features:

- **Recency groups** - Today, Yesterday and older groups, from `groupThreadsByRecency()`. A search
  shows one group of results instead. With `groupByRecency: false`, the list has no groups.
- **Two row sizes** - by default, each row shows its title over the time of its last activity. With
  `compact`, the title and a short time share one line. See [Row times](#row-times).
- **Row actions** - Rename and a More menu show on hover or focus. In a compact row they take the
  time's place. More holds Rename, Copy Thread ID and Delete. The list hides Rename and Delete when
  the store cannot take them.
- **Inline rename** - Enter or a blur saves, and Escape keeps the old title.
- **Delete with confirm** - the list always asks first, with focus on Cancel. If the open thread
  goes, the thread below it opens, or else the one above. `selectNextOnDelete: false` opens a new
  chat instead. The workspace's Thread actions menu deletes the same way.
- **Row states** - a spinner and "Working" for a running turn, a pause icon for a turn that
  waits for the user, a dot for a reply the user has not seen, and a warning for a run that
  ended early.
- **List states** - a static skeleton while the first list loads, an empty message, no search
  results, and a failed first load with Retry, through Hoist's `ErrorMessage`. A failed refresh
  keeps the threads, under a line with Retry.
- **Keyboard and screen reader support** - a tree grid named "Threads", one level deep, with
  arrow keys between rows. A grid, not a listbox, because each row holds buttons.

## Architecture

```
ChatThreadList (hoistCmp)
├── model: ChatThreadsModel          # The threads to list
├── New Chat, topItems               # Top row
├── Search input                     # Bound to model.search
└── Tree grid "Threads"
    └── Group per recency bucket
        └── Row per thread            # Icon, title, time and actions
```

The list takes a `ChatThreadsModel` from the platform-neutral
[`/threads/`](../../../threads/README.md) package. The model loads, edits and routes the threads.
The list renders them, and calls the model for each action.

### Row states

A row shows at most one unusual state, in this order:

| State | Source | Icon | Read after the title |
|---|---|---|---|
| Running | `runningThreadIds` | Spinner, and "Working" in place of the time | "working" |
| Awaiting | `awaitingThreadIds` | Pause | "waiting for you" |
| New reply | `finishedAwayThreadIds`, unless selected and shown | Dot, and a bold title | "new reply" |
| Interrupted | `endedEarlyThreads`, with `runEnd: 'interrupted'`, unless selected and shown | Warning | "last reply interrupted" |
| Failed | `endedEarlyThreads`, with `runEnd: 'failed'`, unless selected and shown | Warning, in the error color | "last reply failed" |

The tooltip of a warning gives the reason, if the threads model knows it. A Running row from the
store's `isRunning` clears soon after the run ends. The threads model reloads the list every
`statusRefreshMs` while a row shows working - see [A turn running on the
server](../../../threads/README.md#a-turn-running-on-the-server).

Interrupted and Failed are the two looks of "ended early". The threads model sets them from a
background turn that failed or that the server cut short, and from the store's `lastRunEnd` for a
thread the user is not looking at. A thread the user has seen since its last activity shows no
mark, and nor does the selected row while the user can see it.

A row in no unusual state shows no icon.

The selected row is highlighted, and announced as selected, only while the threads model's
`isSelectionShown` is true. Off the thread route, or while the app says its chat is hidden with
`isChatShown`, the row looks like any other, and can show a new reply.

### Row times

A row shows the time of its thread's last activity, in Hoist's date formats:

| Row | Under Today or Yesterday | Elsewhere |
|---|---|---|
| Default | The time of day | The date and time, such as "Oct 10, 8:09am", with the year if it is not this year |
| `compact` | The time of day | The time of day for today, the weekday within a week, else the date |

Search results, and a list with `groupByRecency: false`, have no day heading. A thread from
yesterday then shows its date, or its weekday in a compact row. `showTime: false` hides the time.
A row still says when its thread works.

### Keyboard

| Key | Where | Action |
|-----|-------|--------|
| Up, Down, Home, End | Row | Move between rows |
| Enter, Space | Row | Open the thread |
| F2 | Row | Rename |
| Delete, Backspace | Row | Delete, after a confirm. Backspace is the delete key of a Mac laptop. |
| Right, Left | Row and its buttons | Step through the row's buttons and back |
| Enter, Escape | Rename input | Save, or keep the old title |
| Escape | Search input | Clear the search |

App-wide shortcuts, such as New Chat, belong to the kit's keyboard map in
`ChatKit.defaults.shortcuts`. The list does not bind them.

## Usage

### Show the thread list in a sidebar

Pass a `ChatThreadsModel` as the list's model, in a container of a set width.

```typescript
export const assistantPage = hoistCmp.factory<AssistantModel>(({model}) => {
    const {threadsModel} = model,
        {chatModel} = threadsModel;
    return panel({
        hotkeys: getChatHotkeys({newChat: () => model.newChat()}),
        children: hframe(
            panel({
                modelConfig: {side: 'left', defaultSize: 260, minSize: 200, maxSize: 400},
                children: chatThreadList({model: threadsModel})
            }),
            chatThreadStatus({
                model: threadsModel,
                children: chatModel
                    ? chatPanel({
                          key: chatModel.xhId,
                          model: chatModel,
                          mask: threadsModel.loadTask
                      })
                    : null
            })
        )
    });
});
```

Key the chat panel by the chat, so that the pane never shows the last thread's messages.
`chatThreadStatus` shows the selected thread's state in the chat's place: a plain pane while its
history loads, "Thread not found" with New Chat, or a failed load with Retry. Otherwise it shows the
chat. A state unmounts the chat, which a chat keyed by its model never minds. A thread that reloads
with messages on screen stays there, so pass the threads model's `loadTask` as the chat's `mask`.

`getChatHotkeys()` binds the kit's New Chat shortcut - see [Keyboard](../chat/README.md#keyboard).
Here `model.newChat()` calls `threadsModel.newThread()`, then focuses the new chat's composer once
it renders, as the workspace's shortcut does. For a complete page with these parts, use
[`chatWorkspace`](../workspace/README.md) instead.

The list works the same over a chat that runs on another library. Give the threads model a
`createConversation` function, and show the app's own view where the chat panel would be - see
[Use a conversation of the app's own](../../../threads/README.md#use-a-conversation-of-the-apps-own).

### Add a button beside New Chat

`topItems` go after New Chat. To offer New Chat elsewhere, set `enableNewChat: false`. To change its
look, pass `newChatButtonProps`. `ChatWorkspace` applies both to its own New Chat buttons too.

```typescript
chatThreadList({
    model: threadsModel,
    topItems: [button({icon: Icon.chevronLeft(), onClick: () => sidebarModel.setCollapsed(true)})]
});
```

### Link rows to a route

Give `getThreadHref` the thread's deep link. Each row's title is then a link, so that a middle or
modifier click opens the thread in a new tab. A plain click still selects it in place.

```typescript
chatThreadList({
    model: threadsModel,
    getThreadHref: thread => XH.router.buildUrl('default.chat.thread', {threadId: thread.id})
});
```

### Focus the search input from elsewhere

Pass `searchInputRef`, as the workspace does from its rail's search button.

## Extension Points

- **`topItems`** - your own buttons in the top row. See
  [Add a button beside New Chat](#add-a-button-beside-new-chat).
- **`onThreadClick`** - your own step before a click selects a thread. See
  [Expecting a click off the thread route to open the chat](#expecting-a-click-off-the-thread-route-to-open-the-chat).
- **`rowMenuProps`** - props for each row's More menu, to match the app's other menus.
- **Theme variables** - the list reads the `--xh-chat-sidebar-*` variables, among others. See
  [Theming](../chat/README.md#theming).

## Common Pitfalls

### Expecting a click off the thread route to open the chat

A click selects the thread. With a route binding, the selection goes into the route only while
the router is on that route. A list shown on other pages opens the chat in `onThreadClick`:

```typescript
chatThreadList({model, onThreadClick: thread => XH.navigate('default.chat', {threadId: thread.id})});
```

### Hiding the list with a class

The list is a Hoist box, which lays itself out with an inline `display: flex`. A class cannot
hide it without `!important`. Pass `display: 'none'` as a prop instead, as for any Hoist box.

```typescript
chatThreadList({model, display: isRailCollapsed ? 'none' : undefined});
```

### Expecting a failed rename to show under its row

A `ChatThreadsModel` rolls back a failed rename or delete with a toast. The list shows the
old title again, and says nothing of its own.

## Related Packages

- [`/threads/`](../../../threads/README.md) - `ChatThreadsModel` and `groupThreadsByRecency()`
- [`/desktop/cmp/workspace/`](../workspace/README.md) - the full-page shell around the list
- [`/desktop/cmp/chat/`](../chat/README.md) - the chat panel and the theme variables
- hoist-react `/cmp/input/` - `TextInput`, for the search and rename inputs
- hoist-react `/cmp/button/` - `MenuButton`, for the More menu
