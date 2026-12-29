# Desktop Chat Components

| Section | Description |
|---------|-------------|
| [Overview](#overview) | What the components do, and the key features |
| [Architecture](#architecture) | The component tree, scroll, live cues, keyboard, citations, the timeline |
| [Usage](#usage) | Chat model, composer, feedback, approvals, renderers, sources, markdown, layout |
| [Theming](#theming) | The `--xh-chat-*` CSS variables, compact density, reduced motion and motion |
| [Extension Points](#extension-points) | Slots, renderers, source clicks and markdown |
| [Common Pitfalls](#common-pitfalls) | Mistakes that compile but misbehave |
| [Related Packages](#related-packages) | Models, transports, markdown and Hoist packages |

## Overview

The `/desktop/cmp/chat/` package holds the desktop components that render a
[`ChatModel`](../../../core/README.md). They draw the conversation, the composer, and every
part of a reply: markdown text, reasoning, tool calls, files, sources and app data. They read
the model and never see a wire format.

Import from `@xh/hoist-chat-kit/desktop/cmp/chat`. The doc comments on each component and its props
type give every option.

Key features:

- **`ChatPanel`** - a complete chat in one Hoist `Panel`: the message list above the composer.
- **Streaming that stays cheap** - each part renders as a memoized component. A part re-renders
  only when it changes, not on every streamed change to its message.
- **Quiet process rows** - reasoning and tool calls stack as one-line rows, at a tighter gap than
  the reply's output. Two or more consecutive tool calls of one step fold into one row, such as
  "Used 3 tools". A call that waits for the user stays in view.
- **An agent's questions** - a server agent's AG-UI interrupts show in a framed panel in the
  reply, with an answer control for each question, and Decline.
- **Inline generative UI** - a tool with `display: 'inline'` shows its rendered output as part
  of the reply.
- **Activity timeline** - calls to tools with `display: 'timeline'` gather into one line that sums
  up an agent's run. It opens to a tree of rows, with sub-agents, batches and narration.
- **Citations in place** - numbered markers sit in the text, or at the end of the paragraph they
  support. The sources list under the reply shares the numbers.
- **Documents beside the chat** - a document's citation opens in the side panel, in the app's
  own viewer, when one is in reach.
- **Renderers as components** - a tool `renderer` or a data renderer renders as a component of
  its own, so it can use hooks such as `useLocalModel()`.
- **Contained render errors** - a renderer that throws shows a short note in place of its part, and
  the rest of the conversation still renders.
- **Safe markdown** - raw HTML renders as text, and model-written images do not load unless the
  app allows them.
- **Failures inline** - a failed reply shows what happened in the reply, with Edit Prompt and
  Copy Details. A message whose turn never started shows "Not sent". The thread's next action,
  such as Try Again, sits in the composer's status region.
- **Feedback** - thumbs on each reply, with a comment form, when the chat takes feedback.
- **Transcripts** - the message list shows a `ChatModel`, or read-only any app model that
  implements `ChatTranscript`, such as a saved conversation.
- **App slots** - items in and around the composer, an empty state with suggestions, message
  actions and message header items.
- **Screen reader announcements** - the list never reads tokens. It reads each reply once, as it
  finishes.

## Architecture

```
ChatPanel (Panel)                       # Renders a ChatModel
├── ChatMessageList                     # Scrolls, sticks to the bottom while a reply streams
│   ├── ChatEmptyState                  # For a list with no messages, outside a ChatPanel
│   │   └── ChatSuggestions             # Prompt cards that fill the composer
│   ├── ChatMessageView (per message)   # A user bubble, or an assistant reply
│   │   ├── header                      # Name, status, time, time taken, Retried, header items
│   │   ├── parts, in order:
│   │   │   ├── process block           # Reasoning and tool rows, at the process gap
│   │   │   │   ├── ChatReasoning       # "Thought for 12s" disclosure
│   │   │   │   ├── ChatToolCall        # A row that opens
│   │   │   │   └── tool call group     # "Used 3 tools", opens to show each call
│   │   │   ├── ChatTimeline            # Calls and activities with display 'timeline'
│   │   │   ├── text                    # Markdown with citation markers, or textRenderer
│   │   │   ├── ChatToolCall (inline)   # Renderer output, as part of the reply
│   │   │   ├── files                   # ChatFileChip row
│   │   │   ├── data                    # dataRenderers, or ChatNoAnswer
│   │   │   └── questions               # An agent's questions, after the step that asked
│   │   ├── how it ended                # Failed row, "Stopped", or the length cut
│   │   ├── ChatSources                 # Sources list, in marker order
│   │   ├── action bar                  # Copy, Regenerate, thumbs, messageActions
│   │   └── feedback form               # Under the action bar, for a comment
│   └── announcer regions               # Hidden live regions that read finished replies
├── ChatStatusRegion                    # One line: the thread's next action, such as Try Again
└── ChatComposer                        # Edits a ChatComposerModel, by default the chat's own
    ├── topItems                        # A row of its own above the input
    ├── attachment tray                 # File chips, then any files left out
    ├── input                           # startItems, then text that grows as the user types
    ├── bar                             # leftItems pills, then rightItems, attach, Send or Stop
    └── bottomItems                     # A row of its own under the input, in both layouts
```

An empty conversation renders no message list. `ChatPanel` shows the `ChatEmptyState` heading,
then the status region and composer, then the suggestions, centered as one group. The first send
moves the composer to the bottom in one frame, and focus stays in it.

`ChatSources`, `ChatCodeBlock`, `ChatCopyButton`, `ChatFeedbackControls`, `ChatErrorBoundary` and a
closed `ChatReasoning` need no model in context, so they render inside another library's
components. `chatMarkdown`, and an open `ChatReasoning` that shows its text through it, need a Hoist
model above them. Hoist's `Markdown` renders each block, and it looks for one.

### Render context

`ChatModel` replaces a message with a new object on every streamed change. If a part received the
message, every part would re-render on every flush. So `ChatMessageView` gives each part a
`ChatPartRenderContext` instead: `{chatModel, host, messageId}`. The view builds the context once
per message id, so it stays the same object while the message streams.

Tool renderers, data renderers, `messageActions` and `messageHeaderItems` all receive this
context. `chatModel` is null in a transcript. A renderer that needs the whole message reads
`chatModel.getMessage(messageId)`. It then re-renders whenever the message changes, so do this only
when you need to.

### Render errors

Every message, and every part within it, renders inside Hoist's `ErrorBoundary`. If a tool
renderer, a data renderer or the markdown of one part throws, only that part fails. It shows "This
part could not be displayed." with Try Again, which renders the part once more, and the error
message in a Details disclosure. Hoist's exception handler logs the error, with no alert. A
streaming part that failed renders again when its state changes, for example when its input
completes. A data part renders again when it is replaced.

The boundary is `ChatErrorBoundary`. An app that hosts a kit component outside the message list can
wrap it the same way.

### Scroll behavior

`ChatMessageList` follows a streaming reply by staying scrolled to the bottom. A wheel or scroll
up releases the list, so the user can read back while the reply streams. A round button then
offers a way back down. Scrolling back to the bottom, or sending a message, sticks the list
again. Content that grows when no reply streams, such as a tool card the user opens, stays in
place. In the last message of a list scrolled to the bottom, the list follows it down instead,
so that it opens into view.

### Live cues

While a turn runs, the reply's header shows its status and the time taken so far, as "Thinking 1s",
"Writing 6s" or "Running tools 12s". A list with `showMessageHeader: false` has no header, so it
shows no "Retried" and no count of failed tools. Until its first content arrives, the reply then
shows its live status in its body. Set `ChatKit.defaults.workingCue` to show a cue of your own
there, such as a brand loader. The status comes from `getChatReplyStatus()` in
[`/core/`](../../../core/README.md#display-status), read again each second.

- **Spinner** - Hoist's `Spinner`, sized to its line. A reply shows one spinner at most: while
  a tool call runs, the call's row shows it and the header drops its own.
- **Caret** - a bar at the end of streaming text. It blinks while text arrives, rests dimmed when
  the text pauses, and goes when the text is done.
- **Stalled** - after `stallAfterMs` with no data from the server, heartbeats included, the
  spinner gives way to "No response for 30s" in the warning color. The next byte clears it.
- **Skeleton shimmer** - a generative UI placeholder that stays on screen shimmers for a moment,
  then holds still.

No cue moves without a live stream behind it. See [Reduced motion](#reduced-motion) for the
static twins.

### Screen readers

The list's viewport is a `role="log"` region with `aria-live="off"`. It gives screen reader
users structure and navigation, and never reads tokens as they stream. The list also renders the
two hidden live regions of `chatAnnouncer`, the kit's one voice for screen readers. When a reply
finishes while the list shows it, the announcer reads it once:

> Analyst replied after 2 tools, 12 seconds. HY Credit is the only desk over its limit.
> Continues in the message.

The announcement names the assistant with `assistantName`, then says what the reply used, how long
it took, and what failed. It ends with the first paragraph as plain words, cut short if it is long.
A reply the user stops reads "Reply stopped." History loaded into the list is never announced. The
composer renders the regions too. When a page mounts several, each announcement fills only the
newest visible set, and a list that mounts later never reads it. See
[Announce to screen readers](../../../core/README.md#announce-to-screen-readers).

### Keyboard

The kit's shortcuts come from `ChatKit.defaults.shortcuts`. To remap one, or to bind them in a frame
of the app's own, see [Change the keyboard shortcuts](#change-the-keyboard-shortcuts).

| Action | Default | Where | Does |
|---|---|---|---|
| `newChat` | `mod+shift+o` | Focus in a workspace | Starts a new chat, and focuses its composer. |
| `focusComposer` | `/` | Focus in a `ChatPanel` or workspace, outside a text field | Focuses the composer. |
| `cycleRegions` | `f6`, with Shift to go back | Focus in a workspace | Moves focus through the thread list, the conversation, the composer and the side panel. |
| `toggleSidebar` | None | Focus in a workspace | Collapses or expands the thread sidebar. |

`mod` is Cmd on a Mac and Ctrl elsewhere. No shortcut ever approves, applies or deletes.

Escape does one thing per press, in the region with focus:

1. A popup closes, such as a popover or a citation card.
2. Else, with focus in the side panel, the panel closes. After a document, a table or a chart, focus
   returns to the control that opened it. After the app's own content in a workspace, it moves to
   the composer.
3. Else an inline edit or a feedback form cancels.
4. Else a reply in progress stops, with focus in the conversation or the composer. Focus then sits
   in the composer.

In the composer, Enter sends and Shift+Enter starts a new line. An Enter that confirms an IME
candidate does not send. Up arrow in an empty input recalls the last user message. Focus returns to
the input after Stop. A disabled Send with a reason, such as a blocked or offline chat, keeps a tab
stop, so keyboard users reach the tooltip that states it.

In the list, each message is a focusable `article`, named for its author and time. With a message
focused, Up and Down move to the one before or after. Its action bar is a group named "Message
actions", with each action a tab stop. Regenerate moves focus to the composer.

### Citations

A text part's citations show as numbered markers at the end of its last paragraph or list item. A
part that ends in a code block, a table, a quote or a heading puts them on the last paragraph
before it. With no paragraph, they show on a line of their own.

Numbers run across the whole reply. A source that states a number takes it first: its `marker`, or
its position when `citationMarkers` is on and no source has a marker. Every other cited source takes
the next free number, in order of first citation. A source that arrives after the text takes the
number its citations already show, so numbers hold while a reply streams. One case can renumber.
With `citationMarkers` on and no `marker`, a source that arrives after its citation can move it to
the source's position.

Some backends cite inline instead, as `[1]`, `[1, 3]`, `[1-3]` or `[1][3]` in the text. With
`citationMarkers` on, each number renders as a small marker for the source it cites, and a range
cites each number in it. A marker for four or more sources collapses to one marker. It shows
the range when the numbers are consecutive, and "4 sources" when they are not. Its card lists each
source. See [Citation markers](../../../cmp/markdown/README.md#citation-markers) for how markers
match sources.

Sources often arrive after the text, at the end of a reply. While the reply streams, a marker
waits for its source as a muted chip of the same size, which is not a button. It turns into the
live marker when its source arrives, so the text does not reflow. Once the reply ends, a marker
that still cites no source shows as written, as in a saved reply.

A marker opens its source's card after a short hover, or at once on focus. The card shows the
number, the icon, the title, the file name and page or the host, and the excerpt. Its buttons are
Open Passage or Open Link, and Copy Excerpt. It shows only what the source carries. Tab moves
into the card's buttons and on to the next marker. Escape closes the card and keeps focus on the
marker.

A click on a marker for one source opens the source, as a click on its row in the sources list does.
A click pins the card instead when nothing can open the source, or when the marker stands for
several. Each row of that card opens its own source.

### Sources list

`ChatSources` lists the sources under the reply's text, in the order of their numbers. It never
renumbers them, so `[2]`, its marker and the row numbered 2 agree even when the numbers skip. When a
reply cites some sources, one that it never cites and that states no number takes no row.

The first rows show, and the rest sit behind "Show N More". The heading opens and closes the list,
as a tool call's row does. Closed, it still gives the count, such as "Sources · 4". A citation
marker still opens its source while the list is closed. To change either, see
[Change how sources lists look](#change-how-sources-lists-look).

A source's `sourceType` sets its icon, its meta line and what a click on the title does:

| `sourceType` | Icon and meta | Title click |
|---|---|---|
| `document` | File-type icon, then `metadata.fileName` and `metadata.page` | Opens the side panel when one is in reach, else calls `onSourceClick`, else opens its URL in a new tab |
| `url` | Globe, then the host | Calls `onSourceClick`, else opens a new tab |

A source with `metadata.meta`, a string or an array of strings, shows that as its meta line instead.
A row's title and meta line carry their full text as a tooltip, for when either is cut short.

A row that opens a new tab shows an external-link icon just before its host. Its title tells screen
readers "(opens in a new tab)". A document that opens in the side panel, and any row an
`onSourceClick` handles, shows no icon.

A row with an excerpt expands to show it on a click on its chevron, or anywhere else on the row
outside the title. For the keyboard, the title and the chevron are the row's controls.

A Ctrl or Cmd click on a title opens the source's URL in a new tab. Only `http` and `https` URLs
open. The list loads no image, so it sends no request of its own.

### Side panel

A document's marker or row opens in the side panel when a `ChatSidePanelHost` is in reach. The
message view looks for one in Hoist's model context. `ChatWorkspace` publishes one, with the
`documentRenderer` from its config. An app with its own layout can publish a
`ChatSidePanelModel` above the chat and render it with `ChatSidePanel`. See
[the side panel](../../../core/README.md#side-panel).

A result card's Expand opens its table or chart in the same panel. See
[the two tiers](../genui/README.md#two-tiers).

The marker whose passage the panel shows stays active, with `aria-pressed`. Without a host, or
without room, a document opens with `onSourceClick`, else at its URL in a new tab. When the panel
has a viewer but no room, a toast says so. A document that nothing can open shows a toast too,
"This document can't be opened here."

### Activity timeline

`ChatTimeline` sums up an agent's run in one block. The message view renders one for calls to
tools with `display: 'timeline'`, and for activities with `display: 'timeline'`, such as skills
the agent loads, in place of their rows. A sub-agent's calls join the block unless their tool sets
another `display`. Calls to `card` tools, and reasoning alone, keep the process rows. `ChatToolSpec`
and `ChatToolDisplay` describe each display.

The block is one line. Its height never changes, and it changes only its words and its icon:

| State | Line | Meta |
|-------|------|------|
| Running | The latest finished sentence of narration, else the running call. "Running 3 steps" while calls run at once. | Step count |
| Quiet | "Waiting on" the running step, or "Waiting for a response", once the chat has had no data for its `stallAfterMs`. The spinner stays. | "no update for 34s", then the step count |
| Waiting | "Waiting for approval" or "Waiting for your answer", in the attention color | Step count |
| Paused | "Paused", when the reply waits on the user for something outside the block | Step count |
| Done | "Used 7 tools and 1 agent" | - |
| Stopped | "Stopped after 5 tools". Calls open at the stop show as cancelled, not failed. | Cancelled count |
| Detached | "So far: 5 tools done", or "Nothing finished yet", for a reply left running on the server. Its open calls and sub-agents show as "Not finished yet", with no spinner. | - |
| Failed | "Ended at step 5". The reply's failed row says why. | Tool count |

In every state, the meta ends with the time taken so far, when known, and any failures. Time holds
still while the turn is paused for the user. Failures show in the warning color, as "1 failed", and
as "1 failed, retried" once every failed call was retried with success. A retry is a later call with
the same tool, input and sub-agent. To leave failures out of the done line, see
[Leave the failure count out of the timeline](#leave-the-failure-count-out-of-the-timeline).

The line swaps to its done summary in place once no call runs and the answer starts below the block.

The block starts collapsed, and never opens or closes by itself. The one exception is a call that
waits for the user. It shows under the line whether or not the block is open, and the block frames
itself in the attention color:

- **Approval** - the approval panel, with Allow and Deny. A transcript shows no approval panel.
- **An answer** - a call to an interactive tool shows as its tool call card, with the tool's
  `renderer` open. The user answers through the renderer, which passes the answer to the chat's
  `addToolOutputAsync()`. The call's row in the tree does not open while the card shows. Once
  answered, the card leaves, focus inside it moves to the reply, and the row opens to the renderer
  like any other call.

The timeline has no controls of its own for a question. A browser tool asks through its
`renderer`. A server agent asks through AG-UI interrupts, in a panel of the reply. See
[Answer an agent's questions](#answer-an-agents-questions).

Open, the block shows a tree of rows:

- **Calls** - status or kind icon, title, a one-line summary of the input, and the time taken.
  Status words replace the summary when a call fails, waits or is denied. A row opens to its
  Input, Output and Error panes, or to the tool's `renderer`. Panes mount on open, scroll, cut a
  long value short, and offer Copy.
- **Batches** - three or more calls of one tool in a row merge into one row with a count and the
  time they span. Narration or any other row between them ends the batch, and a call that waits for
  the user never joins one.
- **Sub-agents** - the calls of a sub-agent nest under its row, and its result closes the group. A
  sub-agent row starts open while it runs and closed once done. A deeply nested row names its parent
  in place of more indent. A sub-agent runs only while its reply streams. One left running when its
  run ends, as on an error or a dropped stream, shows as failed, and one open at a stop shows as
  cancelled.
- **Activities** - an activity that is not a tool call, such as a skill the agent loads, shows
  as a row with its icon, title and summary, and no time. It opens to the type's data renderer,
  or to its data. See [Show an agent's skills](#show-an-agents-skills).
- **Narration and reasoning** - text between two timeline calls. Text after the last call stays
  below the block, as the answer, until another timeline call starts. Then it moves into the block.

The line is a button with `aria-expanded`. The tree is `role="tree"` with one tab stop. Up and
Down move between rows, and Home and End jump to the ends. Right opens a row or enters its first
child. Left closes it or goes to its parent. Enter and Space toggle a row. Escape inside a row's
details returns to the row.

The timeline announces a step that fails while the reply runs. The message list announces a
failed call shown as a card the same way. After a long wait with no data, the timeline announces
once what it waits on. It never announces its done summary. The reply's announcement says it
instead, as "Analyst replied after 7 tools and 1 agent, 42 seconds, 1 failed."

A narrow block takes the `xh-chat-timeline--narrow` class. It drops the step count first, shows
failures as a count beside the warning icon, and shortens its words.

A backend shows sub-agents with AG-UI's `SUBAGENT_STARTED`, `SUBAGENT_FINISHED` and
`SUBAGENT_ERROR` events, and marks a sub-agent's calls with `subagentRunId` on `TOOL_CALL_START`.
`subagentEvents()` scripts the same events for `ScriptedChatTransport`.

### Fixed "not found" replies

A `data` part with the `dataType` `xh.chat.noAnswer` renders as `ChatNoAnswer`: a fixed template
in a dotted frame, tagged "Fixed reply", that lists the documents searched. Its wording never
comes from the model. The reply shows no sources list and no Regenerate. Its only thumb is the
thumbs down, labeled "It is in these documents". Register a renderer for the type in
`dataRenderers` to replace the template. A renderer of your own can show the same template with
`chatNoAnswer({part, onEditQuestion})`.

## Usage

The Toolbox Chat Kit tab shows each feature in a demo of its own, in
`client-app/src/desktop/tabs/chatkit`. Tasks below name the matching page.

### Put a chat on screen

Create the `ChatModel` in your own model, and render it with `chatPanel`. Pass any Panel props
for the chrome around it.

```typescript
import {chatClearButton, chatPanel} from '@xh/hoist-chat-kit/desktop/cmp/chat';
import {hoistCmp, uses} from '@xh/hoist/core';
import {Icon} from '@xh/hoist/icon';
import {AssistantModel} from './AssistantModel';

export const assistantPanel = hoistCmp.factory({
    displayName: 'AssistantPanel',
    model: uses(AssistantModel),

    render({model}) {
        const {chatModel} = model;
        return chatPanel({
            model: chatModel,
            title: 'Assistant',
            icon: Icon.ai(),
            compactHeader: true,
            headerItems: [chatClearButton({chatModel})],
            suggestions: ['What can you do?', 'Summarize my portfolio'],
            composerProps: {placeholder: 'Ask about your portfolio...'},
            messageListProps: {assistantName: 'Portfolio Analyst'}
        });
    }
});
```

`chatClearButton` clears the conversation and starts a new thread. It is disabled while the
conversation is empty, and asks the user to confirm while a reply streams. Pass `onClick` to do
more, such as to discard saved history too.

For a full-page chat with a list of past threads, use
[`ChatWorkspace`](../workspace/README.md#put-a-workspace-on-screen). See `ChatPanelPanel.ts` in the
Toolbox tab for the panel's options.

### Make the chat collapsible or resizable

`ChatPanel` does not take a `modelConfig`, because its model is the `ChatModel`. Wrap it in a
panel that owns a `PanelModel`:

```typescript
panel({
    modelConfig: {side: 'right', defaultSize: 420, minSize: 320},
    children: chatPanel({model: chatModel, flex: 1})
});
```

### Build a custom layout

For a layout of your own, compose `chatMessageList`, `chatStatusRegion` and `chatComposer`. The list
takes the `ChatModel`. The other two take its `composerModel`. With no `model`, each finds the
`ChatModel` in context.

```typescript
vframe({
    className: 'loan-assistant',
    children: [
        chatMessageList({model: chatModel, assistantName: 'Loan Analyst'}),
        chatStatusRegion({model: chatModel.composerModel}),
        chatComposer({model: chatModel.composerModel})
    ]
});
```

Do not leave the status region out. It offers Try Again after a failure, and it runs the retry that
a server asks the chat to wait for.

With `layout: 'inline'`, the composer is one row that fits a standard Hoist toolbar. It is taller
than a `compact` toolbar, which clips it.

```typescript
toolbar(chatComposer({model: chatModel.composerModel, layout: 'inline', flex: 1}));
```

A custom layout does not measure its width. See [Compact density](#compact-density) for the class to
add when it is narrow.

### Change the keyboard shortcuts

Remap an action in `ChatKit.defaults.shortcuts`, or set it to null to drop it, before the chat
renders. Combos take the format of Hoist's `useHotkeys`. Browsers bind some of these keys, so test
the defaults in the browsers your users run.

```typescript
// In the app's AppModel or Bootstrap.ts.
ChatKit.defaults.shortcuts.newChat = 'alt+n';
ChatKit.defaults.shortcuts.toggleSidebar = 'mod+b';
```

A frame of the app's own binds the workspace's shortcuts with `getChatHotkeys()`. It returns
hotkeys for the actions given, keyed from `ChatKit.defaults.shortcuts`, for a Panel's `hotkeys`
or Hoist's `useHotkeys`. A `ChatPanel` inside the frame still binds `focusComposer` itself.

```typescript
panel({
    hotkeys: getChatHotkeys({
        newChat: () => threadsModel.newThread(),
        toggleSidebar: () => sidebarModel.toggleCollapsed()
    }),
    children: [loanSidebar(), loanConversation()]
});
```

See [Keyboard](#keyboard) for each action.

### Customize the composer

Pass `composerProps` to `ChatPanel`, or props to `chatComposer` directly.

```typescript
chatPanel({
    model: chatModel,
    composerProps: {
        placeholder: 'Ask about this dashboard...',
        maxRows: 6,
        leftItems: [
            agentPill(),
            chatScopeChip({options: documents, noun: 'document', runOption: 'documentIds'})
        ],
        topItems: contextChips()
    }
});
```

Choose a slot by where the content belongs:

| Slot | Place | Suits |
|------|-------|-------|
| `topItems` | A row of its own above the input's box | Context chips |
| `startItems` | Leads the input row, before the text | A brand mark |
| `leftItems` | The left of the composer's bar | Pills |
| `rightItems` | The right of the bar, before the attach and Send buttons | A context meter |
| `bottomItems` | A row of its own below the input's box | A model picker |

`layout: 'inline'` puts the bar after the text, in the same row, for a one-row composer. As the text
grows, start items and the bar stay level with its last line. In a narrow composer, pills give way
before the text.

The input grows to `maxRows` rows, or to `--xh-chat-composer-input-max-height`, whichever is less.
Raise both for a taller input.

`startItems` breathe while a reply runs, here or on the server after a page reload - see
[Motion](#motion). To animate them yourself, pass `breatheStartItems: false`, and style them under
the composer's `xh-chat-composer--busy` class.

While a reply is in progress, Send becomes a Stop button with the word "Stop", if the host is a
`ChatModel`. The user can type the next message, and Enter does nothing until the reply ends. To let
a send stop the reply, see
[Send while a reply runs](../../../core/README.md#send-while-a-reply-runs). `sendButtonProps` and
`stopButtonProps` change how the buttons look.

See `ComposerPanel.ts` in the Toolbox tab.

### Let the user attach files

Attachments are a setting of the composer model. The user can then attach files with the paperclip
button, a paste, or a drop. A paste that carries text stays a paste, even when the clipboard also
holds an image of the copied cells.

```typescript
new ChatModel({
    transport,
    composer: {
        enableAttachments: true,
        accept: ['.csv', '.xlsx'],
        acceptLabel: 'Loan tapes as CSV or Excel'
    }
});
```

A `ChatPanel` takes a file dropped anywhere on it: the message list, the empty state, the header
or the composer. While files are over the panel, a hint covers its body, and the panel takes
the `xh-chat-panel--dragging` class. A drop adds the files to the composer and focuses the input.

Under its heading, the hint states the attachment rules in plain language, from the composer
model's `attachmentTip`: "Images, PDF or CSV. Up to 4 files, 5 MB each." The kit names the types
from `accept`: a family such as `image/*`, an extension such as `.csv`, and the common MIME types.
Types it has no name for read as "other files" after those it can name. Set `acceptLabel` to
describe the types yourself. The `--xh-chat-drop-hint-*` variables style the hint - see
[Theming](#theming).

The composer names any file it cannot attach, such as one of the wrong type, too large, or over the
limit. The names stay until the user dismisses them or adds more files.

A `ChatComposer` on its own, in a custom layout, takes a drop on the composer only. A drag with
no files, such as one of selected text, is left to the browser.

Content beside the panel, such as a thread sidebar, takes no drop. The kit's own surfaces refuse
a dropped file they do not take, so that the browser does not open it in place of the app: a
`ChatPanel` with attachments off, a `ChatMessageList`, a `ChatThreadList` and a `ChatWorkspace`.
The rest of the page is the app's.

See `attachmentsDemo.ts` in the Toolbox tab.

### Hold a send until the app is ready

Set `sendBlocker` on the chat's config. It returns the reason sending must wait, or null. The
composer disables Send and shows the reason as the button's tooltip. The status region above the
composer states the reason too.

```typescript
new ChatModel({
    transport,
    sendBlocker: () => (this.documentId ? null : 'Choose a document first.')
});
```

### Add a pill to the composer

`chatComposerPill` is a small chip for the left slot or the composer's `bottomItems`. It shows an
icon, its words, a count and a chevron, and opens a menu or a popover. Bind its choices to
`chatModel.runOptions`, so that each turn records them and a change never reaches a reply in
progress.

```typescript
chatComposerPill({
    icon: Icon.tools(),
    text: 'Tools',
    count: enabledTools.length,
    content: toolList()
});
```

Pass `menuItems` for a single choice, or `content` for a list of checkboxes. A pill with neither
opens nothing. In a compact host, a pill shows only its icon and count.

The menu opens upward, over the thread. While `ChatPanel` shows the composer centered in an empty
chat, the menu opens downward, so that it does not cover the composer. A menu with no room on its
side opens on the other. The menu lines up with the pill's start edge. For a pill at the end of
its row, such as a model picker on the right of `bottomItems`, set `popoverAlign: 'end'`.

Set `active` to show a setting that is on, such as a tool the user turned on. Set `disabled` for a
setting that cannot change now, with a `tooltip` that says why. A disabled pill keeps its tab stop,
so keyboard users reach the tooltip, and it opens nothing.

`onOpenChange` is called as the menu or popover opens and closes, the place to load fresh choices.
`content` as a function runs on each render, so it is no place for a fetch. `popoverClassName`
adds to the popover's own class, for example for a type scale.

### Choose what a question uses

`chatScopeChip` lets the user choose some of a set of options for the next question, such as the
documents to search, or the agents, skills or tools to use. The app supplies the `options`, each
with an `id`, a `name` and an optional `icon`, and names their kind with `noun`. The popover lists
the options as checkboxes, with a search box for a long list, Select All and Clear. A name too long
for the popover ends in an ellipsis, with the full name in a tooltip. To widen the popover, set the
CSS variable `--xh-chat-scope-popover-width`.

```typescript
chatPanel({
    model: chatModel,
    composerProps: {
        leftItems: chatScopeChip({
            options: this.tools,
            noun: 'tool',
            icon: Icon.tools(),
            runOption: 'toolIds'
        })
    }
});
```

The selection is the checked options, and an empty selection means none. To start with every
option on, pass every id. The chip reads "All tools" with every option checked, "No tools" with
none, and else "Tools" with the count.

An option can carry more on its row:

- `secondaryText` - short text at the end of the row, such as "Required for skill".
- `info` - content of a tooltip on an info icon at the end of the row.
- `disabled` - true to lock the option as it is, checked or not. Select All and Clear leave it
  alone. Put a required option's id in the selection to show it checked.

The chip writes the checked ids to `chatModel.runOptions` under `runOption`. Each question records
a copy as `metadata.runOptions`, and a retry, regenerate or edit re-runs with that copy. Under
`ChatThreadsModel`, the selection belongs to the thread, and a thread opens with the selection of
its last question. To keep the selection in your own state, pass `value` and `onChange` instead
of `runOption`.

The chip takes the pill's `disabled`, `onOpenChange`, `popoverClassName` and `popoverAlign`, and
they work as they do on `chatComposerPill`. For example, disable the chip while its options load,
and refresh them in `onOpenChange`.

Add your own content to the panel with `topItems`, above the list, and `bottomItems`, below it and
above Select All and Clear. Each takes content, or a function that gets a `close` function. Close
the popover before a link navigates:

```typescript
chatScopeChip({
    options: skills,
    noun: 'skill',
    value: model.skillIds,
    onChange: ids => model.setSkillIds(ids),
    topItems: model.providerSkillsDown ? 'Provider skills unavailable' : null,
    bottomItems: close =>
        button({
            text: 'Manage Skills',
            minimal: true,
            onClick: () => {
                close();
                model.openSkillSettings();
            }
        })
});
```

### Recover from a failed reply

`ChatPanel` renders a `ChatStatusRegion` above the composer. It shows one line, the most urgent
status of the thread, with at most one action. It holds only what stops a send or needs the
user's action. A reply's progress shows in the reply itself, so a reply in progress or waiting for
the user's answer shows no line. Render it above the composer of a
[custom layout](#build-a-custom-layout) too:

```typescript
chatStatusRegion({model: chatModel.composerModel});
```

| Status | Shows | Action |
|---|---|---|
| Sending blocked | The `sendBlockedReason`. A block while the server runs the turn shows as the detached reply, if there is one, and shows nothing while the thread layer checks on the turn by itself. | Refresh Status, for a block while the server runs the turn |
| Offline | "Offline. Your draft is kept; send it when you're back online." | None |
| Failed, retry-safe | "The reply failed." and the cause | Try Again |
| Failed, not retry-safe | The cause, and "It may still be running." | Refresh Status, else Try Again. None while the thread layer refreshes on its own. |
| Interrupted or cancelled by the server | The server's reason | Try Again, or Refresh Status |
| Left running on the server | "Still working on the server.", only when the chat can refresh and the thread layer does not refresh on its own | Refresh Status |
| Stalled | "No response for 34s.", only when the chat can refresh | Refresh Status |
| Server asked for a wait | "Waiting to retry, 42 s." The turn retries at zero. After a few waits in a row, it shows as failed instead. | Cancel |
| Draft restored | "Draft from 10:31am restored." | Discard |

Screen readers hear each status, a turn that pauses for the user's answer included. The status a
thread already has when the region mounts, or when the thread opens, is not announced.

A chat with `allowRetry` false never offers Try Again, and never retries on its own. See
[Hide Edit, Regenerate and Try Again](../../../core/README.md#hide-edit-regenerate-and-try-again).

Refresh Status shows only when the chat can reload the thread. `ChatThreadsModel` supplies that for
its chats. See [Recover from a failed reply](../../../core/README.md#recover-from-a-failed-reply)
for what makes a failure retry-safe.

See `StatusPanel.ts` and `errorsDemo.ts` in the Toolbox tab.

### Keep drafts

The composer saves its draft text per thread as the user types. When the thread opens again, the
composer restores the text, and the status region says so with Discard. A chat that moves to a
thread with no draft empties its composer. The draft goes when its message sends, or when the user
clears the text. Attachments stay in memory only.

Drafts sit in `XH.localStorageService`, which keys each by app and user, so another user never sees
them. To keep them in memory instead, set `drafts`:

```typescript
new ChatModel({transport, composer: {drafts: 'memory'}});
```

See [Keep drafts](../../../core/README.md#keep-drafts) for the settings.

### Use the composer without a ChatModel

The composer needs only a `ChatComposerHost`: `isBusy` and `sendAsync()`, plus optional
`messages` and `sendBlockedReason`. Create a `ChatComposerModel` with that host, and render it
with `chatComposer`. On send, the composer passes the draft to `sendAsync()` and clears it. Stop,
per-thread drafts and the status region need a `ChatModel`, so they do not show. See
[Use the composer without a ChatModel](../../../core/README.md#use-the-composer-without-a-chatmodel)
for the host and an example.

```typescript
chatComposer({model: notesModel.composerModel, placeholder: 'Add a note...'});
```

### Show messages without a ChatModel

To show a conversation read-only, such as an admin's chat log or a saved conversation, pass a
`ChatTranscript` as `host`. Only its `messages` are required.

```typescript
export class ChatLogModel extends HoistModel implements ChatTranscript {
    @observableRef accessor messages: ChatMessage[] = [];
}

chatMessageList({host: chatLogModel});
```

The list renders every part, with Copy and any `messageActions`. Optional members of the transcript
make it look like the live chat:

- `getToolSpec` gives a call its tool's title, icon and summary. Without it, the call shows the
  tool's name.
- `catalog` shows calls to the catalog's tools as their components.
- `getActivitySpec` shows an activity such as a skill as a timeline row. Without it, every data part
  shows inline.
- `dataRenderers`, `textRenderer` and `getCopyText` draw content as they do in a `ChatModel`.

Edit, Regenerate, feedback, approvals and Stop need the turn loop, so they show only for a
`ChatModel`. Part renderers receive a context whose `chatModel` is null.

### Replace the empty state

`emptyStateProps` sets the heading, supporting text and icon of the default empty state.
`suggestions` adds prompt cards under the centered composer, each with an optional icon and
`description`. A click on a suggestion fills the composer and focuses it, and never sends. The cards
hide while the composer has text.

```typescript
chatPanel({
    model: chatModel,
    emptyStateProps: {
        title: 'What should we build?',
        text: 'Describe a dashboard and the agent will build it.'
    },
    suggestions: [
        {
            text: 'Compare two desks',
            description: 'Exposure side by side',
            prompt: 'Compare the exposure of the HY Credit and Rates desks'
        },
        'What can you help me do?'
    ]
});
```

Three more members of `emptyStateProps` take content of the app's own, with no kit styles:

- `header` shows above the heading, such as a product logo.
- `belowComposer` shows right under the centered composer, above the suggestions, such as a line of
  help.
- `footer` shows at the foot of the space under the composer, such as a note on what the assistant
  can see.

To act on a click yourself, render `chatSuggestions` with `onSelect`, which replaces the fill.

To show other content instead, pass it as `emptyState`. The message list shows it, and the
composer stays at the bottom.

A thread whose turn runs on the server while the chat does not follow it, as after a page reload,
shows no empty state. The list shows "Still working on the server" instead. It shows the same after
the user's question when that is all the history holds. See `ChatModel.isRunningOnServer`.

See `EmptyStatePanel.ts` in the Toolbox tab.

### Show stopped work in the follow-up's reply

With `sendWhileBusy: 'stopAndSend'` on the chat, a user can cut a reply short with a follow-up. See
[Send while a reply runs](../../../core/README.md#send-while-a-reply-runs). By default the
stopped reply stays on its own, marked "Stopped". That is right for a server that starts fresh. If
your server carries on from the stopped run, show its work where it is used:

```typescript
chatPanel({
    model: chatModel,
    messageListProps: {mergeStopAndSend: true},
    composerProps: {showStopWithDraft: false}
});
```

The list then shows both questions, and one reply after them:

- **What carries over:** finished steps, the text and reasoning between them, sources, and answers
  that the user gave to the agent's questions. A call that failed on its own is a finished step.
- **What does not:** calls and sub-agents that the stop cut short, with all that nests under them,
  and any text after the last finished step. That text leaves the view even if the user saw it.
- **What stays with the follow-up's reply:** Copy, feedback, Regenerate and the time taken. The
  count of steps and the screen reader summary include the carried steps.
- **Sources** list the follow-up's own first, so that `[1]` in its answer keeps its meaning.

Only the view changes. `ChatModel.messages` and the history sent keep both replies. Several
follow-ups in a row merge into the last reply. A reply that the user stopped with Stop never
merges, and neither does one that failed. While a follow-up shows "Not sent", the stopped reply
stays on its own.

A renderer of carried work gets the stopped reply's id as `context.messageId`.

`showStopWithDraft: false` is a separate choice. It shows one button at a time in the composer, so a
user with no keyboard cannot stop a reply and keep the draft. While Send stops the reply, its
tooltip says so. Set `stopAndSendTooltip` for your own wording.

### Collect feedback

Each reply shows thumbs up and down once its turn ends, if the chat can submit feedback. Set the
rules in `ChatModelConfig.feedback` - see
[Rate a reply](../../../core/README.md#rate-a-reply). A failed reply shows no thumbs.

```typescript
// A backend that rejects a down vote without a comment, and cannot clear a rating.
new ChatModel({
    transport,
    feedback: {
        submitAsync: async spec => {
            await XH.postJson({url: 'chat/feedback', body: spec});
        },
        requireComment: true,
        clearable: false,
        maxCommentLength: 2000
    }
});
```

Some replies cannot take feedback, such as a reply with no server id to attach a rating to. Pass
`canRate` to decide for each reply. A reply for which it returns false shows no thumbs, and hides
any rating it already has. The function cannot add thumbs to a reply that the kit leaves without
them.

```typescript
feedback: {
    submitAsync,
    canRate: message => message.metadata.serverId != null
}
```

A thumbs up saves on click and says "Thanks". An "Add a comment" link then stays until the next
send, and opens an optional form. A thumbs down opens the comment form inline, under the action bar,
with focus in the comment. The form never opens in a popover, so an outside click cannot lose the
comment. With `allowComment: false`, both thumbs save on click and offer no comment.

| Config | A thumbs down |
|---|---|
| `requireComment: true` | Saves nothing until the user sends a non-blank comment. The thumb shows pressed meanwhile. Cancel or Escape restores the earlier rating. |
| `requireComment: false` | Saves at once, and opens an optional form. The comment follows as an update. Cancel or Escape keeps the rating. |

With `allowChange: false`, a rating locks once it saves. The chosen thumb stays pressed, the other
disables, and "Add a comment" or the thumbs down form still sends a comment with the same rating.
A rating restored from history locks too. Until a save succeeds, the user can switch thumbs.

In the form, Enter adds a new line, and Ctrl/Cmd+Enter sends. Send enables once the comment has
text. A counter shows as the comment nears `maxCommentLength`. While the form sends, the thumbs and
the form disable, and Cancel goes, as the request is already on its way.

Failures show inline, never as a toast. A rating that fails to save un-presses, and "Couldn't save
rating" shows beside the thumbs for a moment, with Retry. A form that fails to send keeps the
comment, with Retry. A server that refuses the comment itself, with a 400, 413 or 422 status, has
its reason shown under the field, with no Retry, as resending the same comment cannot work. After a
send, the form closes and focus returns to the thumb.

One form is open per chat. A thumb on another reply closes an empty form, but waits while the
open form has a draft. The chat holds the draft in `feedbackDrafts`, so it survives a scroll or a
new view of the message list. A `ChatThreadsModel` keeps it while the user is in another thread,
for the session. It goes when the comment is sent, when the form is cancelled, and when the chat
clears or loads another thread. Regenerate closes the form of the reply it replaces.

After a reload, the chosen thumb shows alone, from `metadata.feedback`. The comment does not come
back, so the reply shows no comment mark.

See `FeedbackPanel.ts` in the Toolbox tab.

### Collect feedback without a ChatModel

`ChatFeedbackControls` shows the same thumbs and comment form on their own, for a reply that the
app lays out itself. They behave as above. Pass the `message` and a `host`: a `ChatModel`, or a
`ChatFeedbackHost` of the app's own, for a conversation that runs elsewhere. The host gives the
conversation's id, the feedback saved on a message, and a submit that takes a `ChatFeedbackSpec`:

```typescript
class AnswerFeedbackModel extends HoistModel implements ChatFeedbackHost {
    @observableRef accessor ratings: Record<string, ChatFeedback> = {};

    constructor(readonly threadId: string) {
        super();
    }

    getFeedback(message: ChatMessage): ChatFeedback {
        return this.ratings[message.id] ?? null;
    }

    async submitFeedbackAsync(spec: ChatFeedbackSpec) {
        await XH.postJson({url: 'chat/feedback', body: spec});
        this.setRating(spec);
    }

    @action
    private setRating({messageId, rating, comment}: ChatFeedbackSpec) {
        this.ratings = {...this.ratings, [messageId]: rating ? {rating, comment} : null};
    }
}

chatFeedbackControls({message, host: answerFeedbackModel});
```

The controls show a rating while it saves. Resolve the submit once saved, with `getFeedback` then
returning it, and reject if the save fails. The controls then show the saved rating again, with
Retry. A rejection with an `httpStatus` of 400, 413 or 422 counts as refused, as above. The submit
takes the rated message as a second argument, for a backend that needs the answer's text.

Optional members add to the host:

- `feedbackSettings` takes the rules of `ChatModelConfig.feedback`, less its submit.
- `feedbackDrafts` with `setFeedbackDraft` keep the drafts in the app, so a half-typed comment
  survives a new mount of its controls. Remove the drafts of messages that go, as `ChatModel` does.
  Without them, the kit keeps a draft while its controls are mounted. Either way, one form is open
  per host.
- `messages` hides "Add a comment" once the user sends again. Without it, the link stays until the
  next rating.

To put the app's own actions in the same bar, pass them as `children`. They lead the bar, with a
divider before the thumbs. They take the bar's quiet button style, and they show even while the
reply cannot be rated, such as while it streams.

```typescript
chatFeedbackControls({
    message,
    host: answerFeedbackModel,
    children: [chatCopyButton({getCopyText: () => message.text})]
});
```

### Approve a tool call

A call that waits for approval frames its row in the attention color and shows the approval
panel: the prompt, from the tool's `approvalPrompt`, and any `preview`. Below them sit Allow,
Deny and an optional reason, which goes to the agent with either decision.

```typescript
const cancelOrderTool: ChatToolSpec = {
    name: 'cancel_order',
    description: 'Cancel an open order.',
    parameters: {type: 'object', properties: {orderId: {type: 'string'}}, required: ['orderId']},
    needsApproval: true,
    approvalPrompt: ({orderId}) => `Cancel order ${orderId}?`,
    execute: ({orderId}) => XH.postJson({url: 'orders/cancel', body: {orderId}})
};
```

Allow comes first, as in a form. Enter in the reason sends nothing, and no shortcut ever allows a
call. When a request arrives, focus moves to Allow only if focus was in the conversation and the
composer is empty. A user who is typing keeps the keyboard. Allow and Deny move focus to the reply,
as the panel goes once the call is decided.

A tool that sets `canAllowForConversation` also offers Allow for this conversation, between Allow
and Deny. Later calls of the tool then run with no approval, until the conversation is cleared or
another thread loads. See
[Let the user allow a tool for the conversation](../../../core/README.md#let-the-user-allow-a-tool-for-the-conversation).

See `approvalDemo.ts` in the Toolbox tab.

### Answer an agent's questions

A server agent's questions, from AG-UI interrupts, show in one framed panel in the reply, after the
step whose run asked. It names who asks, the assistant or a sub-agent, then shows the question and
an answer control chosen from its `responseSchema`:

| Schema | Control |
|--------|---------|
| None | A text box, with Send |
| A boolean | Yes and No |
| One choice of three options or fewer | Large rows, one per option, with its description. A click answers. |
| A string enum of more options | A select, with Send |
| A flat object of simple fields | A Hoist form, with Send |
| Anything else | The question, with "This question cannot be answered here." |

Every question offers Decline. A lone question resumes the run as soon as the user answers it.
Several show one at a time, then a review step that lists each answer, with Change and Submit.
A question past its `expiresAt` shows as expired and goes back declined. Once the run resumes,
each question shrinks to one line with its answer, such as "How often? - Weekly".

A server tool call that an interrupt asks to approve shows the approval panel on its call, in
the agent's words. When it waits with other questions, the review step lists it too.

The panel needs no setup in a list over a `ChatModel`. To script questions for a demo or a test, see
`interruptsDemo.ts` in the Toolbox tab. See
[Answer an agent's questions](../../../core/README.md#answer-an-agents-questions) for the model
API.

### Show an agent's skills

A skill the agent loads, or any other activity that is not a tool call, shows in the
[activity timeline](#activity-timeline) as a peer of the calls. The backend sends it as an AG-UI
`ACTIVITY_SNAPSHOT`, with an `activityType` of the app's own, and a `subagentRunId` when a sub-agent
loaded it. The app gives the chat a `ChatActivitySpec` for the type, with `display: 'timeline'`:

```typescript
new ChatModel({
    transport,
    activities: [
        {
            dataType: 'skill',
            display: 'timeline',
            displayName: 'Loaded skill',
            summary: part => part.data.skillName,
            noun: 'skill'
        }
    ]
});
```

The done line then reads "Used 5 tools, 2 skills and 1 agent". A skill with a `subagentRunId`
nests under its sub-agent's row. One whose sub-agent is unknown stays at the top level. A
transcript gives its specs through `getActivitySpec`. `activityEvents()` scripts an activity for
`ScriptedChatTransport`. See
[Show an agent's activities](../../../core/README.md#show-an-agents-activities), and
`timelineDemo.ts` in the Toolbox tab.

### Show an agent's plan

The timeline does not read a plan or a to-do list from a tool's data. No protocol defines one.
An app that shows a plan renders it in one of two ways:

- **A plan tool** - give the tool `display: 'inline'` and a `renderer` that draws the plan from
  the call's input or output. The plan then shows in the reply, in the app's own design.
- **An AG-UI activity** - have the agent send the plan as an `ACTIVITY_SNAPSHOT`, and register a
  data renderer for its `activityType`. See [Render data parts](#render-data-parts).

```typescript
const planTool: ChatToolSpec = {
    name: 'update_plan',
    description: 'Record the plan, and the state of each step.',
    parameters: {
        type: 'object',
        properties: {steps: {type: 'array', items: {type: 'string'}}},
        required: ['steps']
    },
    display: 'inline',
    renderer: ({input}) => planList({steps: input?.steps ?? []}),
    execute: () => 'Plan recorded.'
};
```

Leave out `execute` when a server agent runs the tool.

### Leave the failure count out of the timeline

An agent that recovers from failed calls on its way to an answer can leave the count out of the done
line. Set this once at startup:

```typescript
ChatTimeline.defaults.showSummaryFailureCount = false;
```

The done line then shows no failure count, open or closed, and the reply's announcement leaves it
out too. In the open block, each failed step still shows as failed, with its error. A running,
stopped or failed line still counts failures.

### Add message actions, such as feedback

`messageActions` adds buttons to each message's action bar, after the built-in ones: Copy, Edit,
Regenerate and the thumbs. The function receives the message and its render context, and returns
elements. For the kit's own thumbs, see [Collect feedback](#collect-feedback). For feedback buttons
of your own, leave `ChatModelConfig.feedback` unset, so the built-in thumbs stay hidden. Keep the
feedback state in your own model, so it survives a re-render and can go to your server.

```typescript
export class AssistantModel extends HoistModel {
    @managed readonly chatModel: ChatModel = new ChatModel({transport});

    /** Feedback by message id. (observable) */
    @observableRef accessor feedback: Record<string, 'up' | 'down'> = {};

    // An arrow function field, so the prop stays stable across renders.
    renderActions = (message: ChatMessage): ReactNode[] => {
        if (!message.isAssistant) return [];
        const value = this.feedback[message.id];
        return [
            button({
                key: 'up',
                icon: Icon.thumbsUp({prefix: value === 'up' ? 'fas' : 'far'}),
                tooltip: 'Helpful',
                onClick: () => this.setFeedback(message.id, 'up')
            }),
            button({
                key: 'down',
                icon: Icon.thumbsDown({prefix: value === 'down' ? 'fas' : 'far'}),
                tooltip: 'Not helpful',
                onClick: () => this.setFeedback(message.id, 'down')
            })
        ];
    };

    @action
    setFeedback(messageId: string, value: 'up' | 'down') {
        this.feedback = {...this.feedback, [messageId]: value};
        // Send it to your server here.
    }
}

chatPanel({model: model.chatModel, messageListProps: {messageActions: model.renderActions}});
```

`messageHeaderItems` works the same way. Its items show in an assistant message's header, after
the name and the time taken, for example the model that answered. The header is one line that clips
what runs past it, so size an item, such as a badge, to fit that line.

### Render a tool call as UI

A tool's `renderer` replaces the default input and output JSON in its card. It receives the call
and the render context. The renderer renders as a component of its own, and mounts only while
the card is open. So it can use hooks, and a model it creates with `useLocalModel()` lives as
long as the card shows. A card with a renderer starts open.

```typescript
const forecastTool: ChatToolSpec = {
    name: 'get_forecast',
    description: 'Get the 5-day forecast for a city.',
    parameters: {type: 'object', properties: {city: {type: 'string'}}, required: ['city']},
    displayName: 'Forecast',
    icon: Icon.sun(),
    summary: ({input}) => input?.city,
    execute: ({city}) => XH.fetchJson({url: 'weather/forecast', params: {city}}),
    renderer: part =>
        part.state === 'output-available' ? forecastChart({data: part.output}) : null
};

// A component of your own, with a model it owns.
interface ForecastChartProps extends HoistProps {
    data: PlainObject[];
}

const forecastChart = hoistCmp.factory<ForecastChartProps>(({data}) => {
    const impl = useLocalModel(() => new ForecastChartModel(data));
    return chart({model: impl.chartModel});
});
```

A tool with `display: 'inline'` shows its renderer's output as part of the reply, with no card. The
output is the call's progress. A quiet status line shows under it only while the input streams, or
after the call fails, is denied or is cancelled. A failed call shows a short message for the user,
with the error for the model behind a "View input" toggle. With no status to show, that toggle
appears on hover or focus. A denied call renders no output. A call that waits for approval shows the
approval panel, and no output unless the tool sets `preview: true`. A `ChatUiCatalog` declares its
tools this way - see [`/genui/`](../../../genui/README.md).

An inline tool with no `renderer` shows the call's output itself, once it has one. Text renders
as markdown, and any other value as JSON. This suits a tool whose result is the answer.

The tool's `captionItems` add the app's own items to that quiet row, before View input, such as a
minimal button that acts on what the call showed. Only a call that shows its output, in state
`output-available`, gets them. They show with the row, on hover or focus. A Hoist
button in the row takes View input's look: muted text with no chrome, underlined on hover. The
function runs as the call renders, so a button can read `chatModel.isBusy` and stay current:

```typescript
captionItems: (part, {chatModel}) => [
    button({
        key: 'pin',
        text: 'Pin',
        disabled: chatModel?.isBusy,
        onClick: () => pinAnswer(part.id)
    })
]
```

An interactive tool needs a renderer, because the default card has no controls for an answer.
While a call waits for its answer, the card shows "Waiting for you". See
[Let the user answer a tool call](../../../core/README.md#let-the-user-answer-a-tool-call) for the
full pattern.

### Render data parts

A data renderer receives the data part and the same render context, and renders as the part's
own component. Register it by `dataType` in `ChatModelConfig.dataRenderers`.

```typescript
new ChatModel({
    transport,
    dataRenderers: {
        'price-chart': (part, {chatModel}) =>
            priceChart({symbol: part.data.symbol, onAsk: q => chatModel.sendAsync(q)})
    }
});
```

A renderer that returns null takes no space in the reply. For a type that never shows, such as
state a codec reads back on the next request, give it an activity spec with `display: 'hidden'`
in place of a renderer. The part then stays in the conversation and never renders:

```typescript
new ChatModel({
    transport,
    activities: [{dataType: 'app.state', display: 'hidden'}]
});
```

See [Show an agent's activities](../../../core/README.md#show-an-agents-activities) for activity
specs, and `richContentDemo.ts` in the Toolbox tab.

### Render reply text yourself

A model may write its reply in another language, such as OpenUI Lang, that the app draws with
that language's own renderer. Set `ChatModelConfig.textRenderer`. It renders each text part of a
reply, and narration in the activity timeline, in place of the kit's markdown. Return null to
render a part as markdown. Its output replaces the caret, citation markers and catalog tags too.

```typescript
new ChatModel({
    transport,
    textRenderer: part =>
        isAppUi(part.text)
            ? appUiRenderer({source: part.text, isStreaming: part.state === 'streaming'})
            : null,
    getCopyText: message => (message.isAssistant ? toReadableText(message) : message.text)
});
```

A text renderer runs as its part's own component, as a data renderer does, so it may call hooks.
Read `part.state` to tell streaming text from final text. Give Copy words with `getCopyText`, or
it copies the language's source. Return null from it to hide Copy. Screen readers hear a finished
reply's copy text, and no text without `getCopyText`. The activity timeline's line shows the
running step in place of the latest narration, as narration would show as source there.

A `ChatTranscript` takes the same `textRenderer` and `getCopyText`, so a read-only list draws
its text the same way.

### Allow images

Markdown images in a reply do not load by default. Each shows as a link with its alt text, and
the user can open it. Loading an image sends a request to its URL. A reply that a prompt
injection wrote can hide data in that URL, so the request leaks the data the moment the image
renders. A link needs a click, so the user sees the URL first.

Allow images that you trust with a function, or all images with `true`:

```typescript
// ✅ Do: Allow images from your own server only
chatPanel({model: chatModel, allowImages: src => src.startsWith('/api/charts/')});

// ❌ Don't: Allow every image in a chat that reads untrusted content
chatPanel({model: chatModel, allowImages: true});
```

The same setting covers file parts with an image at a URL, such as a file a backend sends with
`xh.chat.file`. Their chips show an icon in place of a thumbnail until allowed. An image with
inline `data`, such as the user's own attachment, always shows, as it loads nothing.

`ChatPanel` passes `allowImages` to the message list. On a custom layout, set it on
`chatMessageList`.

### Show citation markers and open sources in the app

Turn on `citationMarkers` when the backend writes `[n]` markers in its text. Give each source a
`marker` if the numbers do not follow the order of the sources, and a `sourceType`. A source's
`marker` does not mean the text cites it: a backend may number its sources and write no markers.
The sources list then shows the numbers, and the option renders nothing inline.

In a `ChatWorkspace`, give the workspace a `documentRenderer`, and a document's marker opens it in
the side panel. See
[Open cited documents in the side panel](../workspace/README.md#open-cited-documents-in-the-side-panel).

Outside a workspace, pass `onSourceClick` to open a source in the app. A document with no `url`
is then clickable too.

```typescript
chatPanel({
    model: chatModel,
    citationMarkers: true,
    onSourceClick: this.openSource
});

// An arrow function field, so that it stays the same function.
openSource = (source: ChatSourcePart) => {
    this.documentViewerModel.open(source.metadata.documentId, source.metadata.page);
};
```

A handler takes every source. To take documents alone, and leave web pages their new tab and
external-link icon, pass a handler per source type. A type with no handler keeps the default. Create
the object once, not on each render.

```typescript
sourceHandlers = {document: this.openSource};

chatPanel({
    model: chatModel,
    citationMarkers: true,
    onSourceClick: this.sourceHandlers
});
```

See `SourcesPanel.ts` in the Toolbox tab.

### Change how sources lists look

Set `ChatSources.defaults` once at startup, for the lists in every reply:

```typescript
// Start each list closed, and show every row once one opens
ChatSources.defaults.startCollapsed = true;
ChatSources.defaults.visibleRows = null;

// Use the roomy layout
ChatSources.defaults.compact = false;
```

A list the app renders itself takes the same options as props:

```typescript
chatSources({sources: webResults, title: 'Web results', compact: false});
```

| Option | Use it to |
|--------|-----------|
| `compact` | Choose the layout. True, the default, gives each source one line, with the meta line beside the title. False gives a roomier list in a frame, with an icon tile and the meta line under the title. A long title then wraps. |
| `visibleRows` | Show more rows before "Show N More", or null for every row. |
| `startCollapsed` | Start the lists closed. |
| `showNumbers` | Set false for replies whose text cites no sources. |
| `showExternalIcon` | Set false to leave out the external-link icon. |

The `--xh-chat-source-list-*`, `--xh-chat-source-row-padding` and `--xh-chat-source-icon-*`
variables in `styles/vars.scss` style the roomy list. `--xh-chat-source-icon-color` colors a row's
globe or plain file icon in both layouts. File types that Hoist colors, such as PDF and Word, keep
Hoist's colors.

### Render math and other markdown extensions

`markdownPlugins` adds remark and rehype plugins to the markdown of assistant text and
reasoning, after the kit's own. The kit takes no math dependency. To render math with KaTeX, add
`remark-math`, `rehype-katex` and `katex` to the app:

```typescript
import {type ChatMarkdownPlugins} from '@xh/hoist-chat-kit/cmp/markdown';
import {chatPanel} from '@xh/hoist-chat-kit/desktop/cmp/chat';
import rehypeKatex from 'rehype-katex';
import remarkMath from 'remark-math';
import 'katex/dist/katex.min.css';

const MATH_PLUGINS: ChatMarkdownPlugins = {remark: [remarkMath], rehype: [rehypeKatex]};

chatPanel({model: chatModel, markdownPlugins: MATH_PLUGINS});
```

Define the object once, at module level, so the markdown blocks stay memoized.

### Replace markdown elements

`markdownComponents` swaps how markdown elements render in assistant messages, keyed by tag
name. Pass a module-level constant, so the markdown blocks stay memoized.

```typescript
const MARKDOWN_COMPONENTS: ChatMarkdownComponents = {
    table: ({children}) => div({className: 'loan-table', children})
};

chatPanel({model: chatModel, messageListProps: {markdownComponents: MARKDOWN_COMPONENTS}});
```

Your entries merge over the kit's own map, `CHAT_MARKDOWN_COMPONENTS`, which you can also pass to a
`chatMarkdown` of your own outside the message list. It supplies two elements:

- **Fenced code** renders with `ChatCodeBlock`: a card with a copy button. A long finished block
  shows its first lines, with a button for the rest.
- **`table`** renders a long table as a card with its first rows, a row count such as "Showing 100
  of 240 rows", and Show All. Set `ChatKit.defaults.markdownTableMaxRows` to change the limit. The
  card has no side panel view, because a markdown table carries no result set. A `table` entry
  replaces it.

### Show a reply's status

`ChatStatusCue` draws a status in the kit's words, icon and color. `ChatElapsed` ticks the time
taken. Use them to show a reply's status in a layout of your own, such as a docked header.

```typescript
interface LoanReplyStatusProps extends HoistProps {
    chatModel: ChatModel;
}

const loanReplyStatus = hoistCmp.factory<LoanReplyStatusProps>(({chatModel}) => {
    const {lastMessage: message, lastActivityAt, stallAfterMs} = chatModel;
    if (!message?.isStreaming) return null;

    const status = getChatReplyStatus({message, lastActivityAt, stallAfterMs});
    return hbox(chatStatusCue({status}), chatElapsed({startedAt: message.createdAt}));
});
```

`getChatReplyStatus()` reads the clock at each call. Nothing observable changes while a reply is
quiet, so to show a stall, render the component again each second, for example from a
`useEffect` interval. `ChatElapsed` ticks on its own.

`label` on `ChatStatusCue` replaces its words, for example with a tool's verb. Set
`showSpinner: false` when another element nearby shows a spinner.

## Theming

The `--xh-chat-*` CSS variables style the chat. [`styles/vars.scss`](../../../styles/vars.scss)
declares them, with their defaults and a comment on each group. Colors default to Hoist's theme
variables, so the chat follows the app's light or dark theme.

To change a variable, set it on `body.xh-app`, as with Hoist's own variables. A size or a time
carries its unit.

```scss
// ✅ Do: Override the --xh-chat-* variable on body.xh-app, with its unit
body.xh-app {
  --xh-chat-turn-gap: 32px;
  --xh-chat-user-bg: var(--xh-bg-alt);
}

// ❌ Don't: Leave off the unit
body.xh-app {
  --xh-chat-turn-gap: 32;
}

// ❌ Don't: Set a variable that other variables derive from on a descendant
.loan-assistant {
  --xh-chat-chip-height: 28px;
}
```

A variable set on a descendant reaches only the CSS that reads it directly. Variables derived from
it keep the values computed on `body`. Set leaf variables there, such as colors, and set sizes
that others derive from on `body.xh-app`.

A theme that changes sizes or chips must choose the right variable:

- **Text size.** `--xh-chat-font-size` follows Hoist's `--xh-font-size`, but the code and meta sizes
  are fixed. An app that changes Hoist's text sizes should also set `--xh-chat-code-font-size` and
  `--xh-chat-meta-font-size`.
- **A container with another text size**, such as a sidebar with larger text than its page. The
  sizes resolve once, on `body`, so set the kit's own type variables inside the container:
  `--xh-chat-font-size`, `--xh-chat-heading-font-size`, `--xh-chat-code-font-size`,
  `--xh-chat-meta-font-size` and `--xh-chat-citation-font-size`. The list and the composer read
  those directly.
- **Width.** `--xh-chat-column-max-width` caps the thread, the cards and the composer, side padding
  included. Set `--xh-chat-prose-max-width` for markdown text narrower than that column.
- **Chips.** Composer pills, file chips and follow-up chips share the `--xh-chat-chip-*` variables.
  Set a chip size on `body.xh-app` to change every kind, or a kind's own variable, such as
  `--xh-chat-composer-pill-height`, to change one. A pill keeps its own padding.
- **Chip font and colors.** `--xh-chat-chip-font-size`, `--xh-chat-chip-bg` and
  `--xh-chat-chip-border-color` are unset by default. A chip falls back to
  `--xh-chat-meta-font-size`, `--xh-chat-bg` and `--xh-chat-part-border-color`, so it follows those
  when a container restates them.

Layout widths are not CSS variables. The workspace sets the widths of its sidebar and side panel
by breakpoint, and the user can resize both. These widths feed the layout math, so they live in
code.

Many gaps and paddings read Hoist's `--xh-spacing`, so a denser app gets a denser chat. Class names
follow BEM under `xh-chat-`, for example `xh-chat-message__bubble`.

See `ThemingPanel.ts` in the Toolbox tab.

### Compact density

Compact density fits the chat to a narrow host, such as a panel docked at the side of an app. It is
a width mode, not a density choice for a chat of any size. `ChatPanel` and `ChatWorkspace` measure
their own width and add the `xh-chat--compact` class at `ChatKit.defaults.compactMaxWidth` or less.
Set that width at startup, or set it to null to never add the class from the width. In a layout of
its own, built from `ChatMessageList` and `ChatComposer`, an app adds the class to a parent of the
chat when it is that narrow. An app can also add the class to a chat of any width.

At compact density:

| Part | Change |
|------|--------|
| Side padding | Smaller. |
| User bubble | Takes more of the column. |
| Suggestions | One column. |
| Composer pills | Icon and count only. The words show in the tooltip. |
| Tool call rows | The tool's own name gives way to its title. The name shows in the title's tooltip. |
| Not found reply | A count of the documents searched, in place of their names. The names show in a tooltip. |
| Charts | Shorter. |
| Table previews | Fewer columns, with a shorter footer. A narrow card does the same at any density. |

Text that compact density hides has a tooltip, and its full form shows in a wider chat.

### Reduced motion

Every moving cue in chat has a static twin. The twins apply when the browser reports
`prefers-reduced-motion: reduce`, or inside an element with the `xh-chat--reduced-motion` class.
Add that class to a parent of the chat to show the twins whatever the browser reports.

| Cue | Static twin |
|-----|-------------|
| Spinner | A static stopwatch icon. The words and the ticking time still say the reply is busy. |
| Caret | Solid while text arrives, then the same dimmed rest. |
| Skeleton shimmer | No band. |
| Settle | A short fade, with no rise and no sequence. |
| Composer growth | The field takes its new height at once. |
| Start items breathing | No breathing. |

Citrix sessions often report reduced motion whether or not the user wants it. An app whose users run
over Citrix adds `xh-chat--motion` to an ancestor of the chat, `body` say, to keep every cue moving
whatever the browser reports. The `xh-chat--reduced-motion` class on a container still forces the
twins there, so the app decides for itself. Hoist's own `Spinner` keeps spinning under reduced
motion for the same reason. To keep only the chat spinner spinning, set
`ChatKit.defaults.reducedMotionSpinner` to `'spin'`.

### Motion

Beyond its live cues, the chat moves little, and calmly. Its motion animates only opacity and
transform, apart from the composer's height, and none makes input wait. Its one loop runs only while
a reply runs. The `--xh-chat-motion-*` variables hold the timings and curves.

- **Settle.** A new chat's empty state arrives in sequence: the heading, the supporting text, the
  composer, then everything below it, as one. Each fades in while it rises a little. It plays once
  as the layout mounts, on New Chat too, and never as it re-renders. The composer settles only while
  centered, never as it docks. To settle content of your own, such as an intro in a layout of your
  own, add the class `xh-chat-settle`, and `xh-chat-settle--1` to `--5` for its place in the
  sequence.
- **Composer growth.** As lines come and go, the composer eases to its new height. The input keeps
  resizing at once inside a field that clips it and holds it to its bottom, so the line being typed
  never moves.
- **Start items breathe.** While a reply runs, the composer's `startItems` slowly fade and shrink
  a little. The loop starts after a short delay, so a quick reply never blinks. When the reply
  ends, however it ends, they ease back to rest rather than snap. This suits a mark, not a control.
  Pass `breatheStartItems: false` to keep them still.

To turn off the settle, set `--xh-chat-motion-enter` and `--xh-chat-motion-stagger` to `0ms`. To
turn off composer growth, set `--xh-chat-motion-grow` to `0ms`.

Every one of these gives way to reduced motion, as above. Script motion checks reduced motion as
it starts, so a change mid-loop applies from the next reply.

## Extension Points

- **Composer slots** - content in and around the composer. See
  [Customize the composer](#customize-the-composer),
  [Add a pill to the composer](#add-a-pill-to-the-composer) and
  [Choose what a question uses](#choose-what-a-question-uses).
- **Empty state** - `emptyState`, `emptyStateProps` and `suggestions`. See
  [Replace the empty state](#replace-the-empty-state).
- **Message actions and header items** - `messageActions` and `messageHeaderItems`. See
  [Add message actions, such as feedback](#add-message-actions-such-as-feedback).
- **Tool display** - `displayName`, `icon`, `summary`, `renderer` and `display` on
  `ChatToolSpec`. See [Render a tool call as UI](#render-a-tool-call-as-ui).
- **Data renderers** - `ChatModelConfig.dataRenderers`. See [Render data parts](#render-data-parts).
- **Text renderer** - `ChatModelConfig.textRenderer`, with `getCopyText` for what Copy copies. See
  [Render reply text yourself](#render-reply-text-yourself).
- **Sources** - `citationMarkers`, `onSourceClick` and a `ChatSidePanelHost`. See
  [Show citation markers and open sources in the app](#show-citation-markers-and-open-sources-in-the-app)
  and [Side panel](#side-panel).
- **Markdown** - `markdownComponents`, `markdownPlugins` and `allowImages`. See
  [Replace markdown elements](#replace-markdown-elements),
  [Render math and other markdown extensions](#render-math-and-other-markdown-extensions) and
  [Allow images](#allow-images).
- **Feedback** - a `ChatFeedbackHost` of the app's own. See
  [Collect feedback without a ChatModel](#collect-feedback-without-a-chatmodel).
- **Shortcuts** - `ChatKit.defaults.shortcuts` and `getChatHotkeys()`. See
  [Change the keyboard shortcuts](#change-the-keyboard-shortcuts).
- **Theme** - the `--xh-chat-*` variables, and the `xh-chat--compact`, `xh-chat--reduced-motion` and
  `xh-chat--motion` classes. See [Theming](#theming).

## Common Pitfalls

### Passing a new function or object on every render

`messageActions`, `messageHeaderItems`, `onSourceClick`, `markdownComponents` and
`markdownPlugins` are props of memoized components. A new value on each render re-renders every
message. A new `markdownComponents` or `markdownPlugins` also re-parses every markdown block.

```typescript
// ✅ Do: An arrow function field on your model, or a module-level constant
messageListProps: {messageActions: model.renderActions}

// ❌ Don't: An inline function, new on every render
messageListProps: {messageActions: message => [pinButton({message})]}
```

### Reading the message in a renderer that does not need it

`chatModel.getMessage(messageId)` returns the latest message, and the renderer then re-renders
on every streamed change. Read the `part` you are given. Read the message only for data the part
does not hold.

### Breaking the rules of hooks in a renderer

A renderer that calls hooks must call the same hooks on every render. Do not return early
before a hook. Put a renderer with state into a component of its own, as `forecastChart` does in
[Render a tool call as UI](#render-a-tool-call-as-ui), and return that component from the renderer.

### Creating a model inside a renderer

A renderer runs on each render of its part. A model created with `new` in the renderer leaks
one instance per render. Create it with `useLocalModel()` in a component, so Hoist destroys it
when the part unmounts.

### Expecting a collapsed card to keep its renderer's state

The body of a tool card mounts only while the card is open. Closing the card unmounts the
renderer, along with any local state. Keep state that must survive in a model outside the
renderer.

## Related Packages

- [`/core/`](../../../core/README.md) - `ChatModel`, messages, parts, tools and the composer model
- [`/cmp/markdown/`](../../../cmp/markdown/README.md) - the streaming markdown renderer
- [`/genui/`](../../../genui/README.md) - the generative UI catalog, shown as inline tool calls
- [`/desktop/cmp/genui/`](../genui/README.md) - the built-in grid, chart, stat card
  strip, record card and other components
- [`/desktop/cmp/threads/`](../threads/README.md) - the list of past threads
- [`/desktop/cmp/workspace/`](../workspace/README.md) - the full-page chat around a `ChatPanel`
- [Protocols](../../../docs/protocols.md) - generative UI protocols and data parts
- [`/transport/`](../../../transport/README.md) - transports and codecs
- [Architecture](../../../docs/architecture.md) - layers, the flow of a turn, render performance
- Hoist `Panel` (`@xh/hoist/desktop/cmp/panel`) - the chrome around `ChatPanel`
