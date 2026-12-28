# Desktop Workspace

| Section | Description |
|---------|-------------|
| [Overview](#overview) | What the workspace does, and the key features |
| [Architecture](#architecture) | `ChatWorkspaceModel`, its panels, the layout by width, and focus |
| [Usage](#usage) | A workspace over a `ChatThreadsModel`, its slots, side panel and chat options |
| [Extension Points](#extension-points) | Slots and theme variables |
| [Common Pitfalls](#common-pitfalls) | Mistakes that compile but misbehave |
| [Related Packages](#related-packages) | The thread layer, the thread list and Hoist packages |

## Overview

The `/desktop/cmp/workspace/` package holds `ChatWorkspace`, a full-page chat. It lays out a
thread sidebar, the selected thread's conversation, a header and a notice line above it, and an
optional side panel. It fills its parent and sizes itself by its own width, never the
viewport's. The app keeps its own AppBar, navigation and user menu.

Import from `@xh/hoist-chat-kit/desktop/cmp/workspace`. See `ChatWorkspaceConfig` and
`ChatWorkspaceProps` for every option.

Key features:

- **A thread sidebar** - a Hoist `Panel` with the [thread list](../threads/README.md), which the
  user can resize, or collapse to a rail.
- **A rail** - expand, New Chat, search, and a spinner while any thread works.
- **The conversation** - a `ChatPanel` for the selected thread's chat. It clears the moment the
  selection changes, masks while history loads, and shows a failed load with Retry. A thread the
  store reports missing shows "Thread not found" with New Chat. An app can show its own
  conversation view in its place.
- **Slots** - a header with the thread's title and actions by default, a notice line, and a side
  panel that the app fills.
- **Documents beside the chat** - with a `documentRenderer`, a cited document opens in the side
  panel, in the app's own viewer.
- **Layout by width** - the sidebar turns to its rail and then hides, the side panel shows only
  where there is room, each panel keeps one saved width, cut so the conversation stays readable,
  and the chat turns compact at `ChatKit.defaults.compactMaxWidth` or less.
- **Persistence** - the sidebar's width and collapsed state, and the side panel's width, persist
  per user through `persistWith`.
- **Keyboard** - shortcuts start a new chat, focus the composer, and move between regions. Escape
  in the side panel closes it. See [Keyboard](../chat/README.md#keyboard).

## Architecture

`ChatWorkspaceModel` holds the state of the page. The app gives it a `ChatThreadsModel`, and it
creates the rest:

- **Two `PanelModel`s**, `sidebarModel` and `sidePanelModel`. They hold the widths the user drags to,
  and the sidebar's collapsed state.
- **A `ChatSidePanelModel`**, as `sidePanel`. It holds the open request, such as a cited document.
  Components in the conversation find it in model context, and open their sources in it.

The model picks the layout from the measured width of the page. Its methods open, close and toggle
the sidebar and the side panel.

`ChatWorkspace` renders that model:

```
ChatWorkspace
├── Sidebar                           # A Panel with a ChatThreadList, or the rail
├── main
│   ├── Header slot                   # Title and thread actions by default
│   ├── Notice slot
│   └── ChatPanel                     # The selected thread's chat, or the app's own view
└── Side panel                        # A ChatSidePanel for a request, else the app's content
```

### Layout by width

The workspace measures its own element as it mounts, before the first paint, and then with a
`ResizeObserver`. As it narrows, it gives up room in this order:

1. The sidebar turns to its rail while the side panel shows.
2. The sidebar stays a rail, unless the user expands it.
3. The sidebar and the side panel both hide. The header offers the thread list in a popover.

The doc comment on `ChatWorkspaceModel` gives the width for each step, and the least width that the
conversation keeps.

Each panel has one saved width, which the user drags. It applies at every workspace width, and to
every kind of side panel content. Each panel shows at that width, cut where needed so that the
conversation keeps its minimum. The sidebar is cut first, against the conversation alone. Then the
side panel takes what is left, below its drag minimum if it must. The model's `sidebarWidth` and
`sidePanelWidth` give the widths that show.

The layout never changes the user's saved state. A collapse the user makes holds at every width
that shows a sidebar. Below the widest layout, an expand from the rail closes the side panel first.
It holds until the width crosses into another layout, or the side panel opens.

### Landmarks and focus

The sidebar and the rail are a `navigation` landmark named "Threads", or for the list's
`threadNoun`. The conversation column is `main`. The side panel is `complementary`, named by its
title.

F6 and Shift+F6 move focus through the thread list, the conversation, the composer and the side
panel. New Chat on the rail, in the header, or by shortcut focuses the new chat's composer. New
Chat in the open sidebar does not move focus.

## Usage

### Put a workspace on screen

Create the workspace model over a `ChatThreadsModel`, and load it.

```typescript
export class AssistantModel extends HoistModel {
    @managed threadsModel = new ChatThreadsModel({
        store: new AssistantThreadStore(),
        createChatModel: ({threadId}) =>
            new ChatModel({
                threadId,
                historyMode: 'server',
                transport: new HoistChatTransport({url: 'assistant/stream'})
            })
    });

    @managed workspaceModel = new ChatWorkspaceModel({
        threadsModel: this.threadsModel,
        persistWith: {localStorageKey: 'assistant'}
    });

    override async doLoadAsync(loadSpec) {
        await this.workspaceModel.loadAsync(loadSpec);
    }
}
```

Render it in a box that has a size. It fills its parent.

```typescript
chatWorkspace({model: model.workspaceModel});
```

The workspace model loads the thread list. If nothing is selected when it is created, it starts a
new thread, so that the conversation pane always holds a chat. A reload therefore opens a new chat.
A deep link through the threads model's `route` opens its thread instead. If the store reports that
thread missing, the conversation pane shows "Thread not found", with New Chat in place of the
composer. While a thread's history loads, the pane shows only the loading mask, not a new chat's
empty state.

The Toolbox page `chatkit/integrations/WorkspacePanel.ts` holds a complete example.

### Add a notice and header actions

```typescript
chatWorkspace({
    model: workspaceModel,
    notice: 'This assistant sees loan data as of 06:00.',
    headerItems: [button({icon: Icon.link(), tooltip: 'Copy link', onClick: copyLink})]
});
```

The notice is one line of context, not an alert. Use a Hoist `Banner` for alerts. Pass `header`
to replace the default header, or `header: null` to hide it.

### Fill the side panel

Pass the content as `sidePanel`, and open it from the model.

```typescript
chatWorkspace({
    model: workspaceModel,
    sidePanel: () => sourceViewer({model: viewerModel}),
    sidePanelProps: {title: 'Sources', icon: Icon.fileText()}
});

workspaceModel.openSidePanel();
```

The panel has a close button, its own splitter, and a persisted width. Its content renders only
while the panel shows.

### Open cited documents in the side panel

Give the model a `documentRenderer`, the app's document viewer. A click on a document's citation
or source row then opens it in the side panel, with the cited passage in the request. The kit draws
the panel's title, Close and the viewer's status. Close returns focus to the citation. The viewer
reports its progress with `setDocumentStatus()`. See [the side panel](../../../core/README.md#side-panel).

```typescript
new ChatWorkspaceModel({
    threadsModel,
    documentRenderer: (request, panel) =>
        documentViewer({
            documentId: request.source.metadata.documentId,
            passage: request.passage,
            onStatus: status => panel.setDocumentStatus(status)
        })
});
```

A request shows in place of the app's own `sidePanel` content, which returns when it closes. A
request closes when the selected thread changes.

In a narrow workspace, there is no room for the panel. A document then goes to the chat's
`onSourceClick`, if the app gives one. Otherwise it opens at its URL in a new tab, with a toast. A
document with no web URL shows only the toast.

### Configure the chat and the list

`chatPanelProps` go to the conversation's `ChatPanel`, for example `suggestions` or
`composerProps`. `threadListProps` go to the sidebar's `ChatThreadList`. Its `enableNewChat`,
`newChatButtonProps`, `threadNoun`, `enableCopyId`, `enableDeleteRunning` and `selectNextOnDelete`
apply to the workspace's own New Chat buttons, header and messages too.

```typescript
chatWorkspace({
    model: workspaceModel,
    chatPanelProps: {
        suggestions: ['Which loans are past due?', 'Summarize the largest exposures']
    },
    threadListProps: {threadNoun: 'chat', compact: true}
});
```

The workspace puts its Collapse button in the list's `topItems`. If you pass `topItems` in
`threadListProps`, they replace it, so include a button that calls the model's `collapseSidebar()`.

### Show the app's own conversation

An app whose conversation runs on another library gives the threads model a `createConversation`
function - see [Use a conversation of the app's own](../../../threads/README.md#use-a-conversation-of-the-apps-own).
Pass the app's view of that conversation as `conversationView`, in place of the `ChatPanel`. The
workspace throws without one, because it has no `ChatModel` to show.

```typescript
chatWorkspace({
    model: model.workspaceModel,
    conversationView: researchChatView({model: model.researchChatModel})
});
```

The workspace keeps its sidebar, rail, header, notice and side panel. It masks the view while a
thread loads. For a missing thread or a failed load, it shows "Thread not found" or the error
with Retry, and hides the view. The view stays mounted through all of this and as the selection
changes. It must follow the selected thread itself, from the threads model's `conversation` or
from the app's own state.

## Extension Points

- **Header and notice** - your own items, or a header of your own. See
  [Add a notice and header actions](#add-a-notice-and-header-actions).
- **Side panel** - your own content, or your own document viewer. See
  [Fill the side panel](#fill-the-side-panel) and
  [Open cited documents in the side panel](#open-cited-documents-in-the-side-panel).
- **`conversationView`** - a chat that runs on another library. See
  [Show the app's own conversation](#show-the-apps-own-conversation).
- **Theme variables** - the workspace reads the `--xh-chat-sidebar-*` variables, and
  `--xh-chat-column-max-width` caps the conversation. See [Theming](../chat/README.md#theming).

## Common Pitfalls

### Rendering the workspace in a box with no height

The workspace is 100% of its parent's width and height. In a parent with no height, it renders
with none. Give it a `Panel`, a `frame` or another box that flexes.

### Holding the workspace's chat

`threadsModel.chatModel` changes with the selection, and the threads model destroys chats it
closes. Read it when you need it, rather than keep a reference.

### Expecting composer shortcuts over the app's own view

`/` and F6 look for the kit's composer and message list. Over a `conversationView`, they find
neither, and skip the conversation. New Chat starts the thread, but focuses nothing.

## Related Packages

- [`/threads/`](../../../threads/README.md) - `ChatThreadsModel` and the store adapter
- [`/desktop/cmp/threads/`](../threads/README.md) - the thread list in the sidebar
- [`/desktop/cmp/chat/`](../chat/README.md) - `ChatPanel` and the theme variables
- hoist-react `/desktop/cmp/panel/` - `Panel` and `PanelModel`, for the sidebar and side panel
- hoist-react `/core/` - `persistWith` and `PersistOptions`
