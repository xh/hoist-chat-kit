# Hoist Chat Kit Documentation Index

This is the catalog of all Hoist Chat Kit documentation. It lists the package READMEs and the
concept docs, with a description and the key topics of each, for fast and targeted lookup.

## How to Use This Index

**AI coding agents:** Scan the tables below and match the **Key Topics** column against the
classes and patterns you work with. Use the [Quick Reference by Task](#quick-reference-by-task)
table to map a goal to the right doc.

**Application developers:** Install the kit and put a first chat on screen with the root
[README](../README.md#quick-start-add-a-chat-to-an-app). Next, read
[Architecture](./architecture.md) for how the parts fit together. Then read
[`/core/`](../core/README.md) for the chat model, and [`/transport/`](../transport/README.md) to
connect it to your server.

**Library developers:** See `AGENTS.md` at the root of the repository for the development guide,
[Documentation Conventions](./doc-conventions.md) before you write or change a doc,
[CHANGELOG Entry Format](./changelog-format.md) before you add a changelog entry, and
[Build and Publish](./build-and-publish.md) before you cut a release.

The kit builds on Hoist React. For Hoist's own APIs, use the hoist-react documentation index and
its tools.

## Quick Reference by Task

| If you need to... | Start here |
|---|---|
| Install the kit in an app | [README](../README.md#installation) |
| Upgrade an app to a new major version | The version's Breaking Changes in the [CHANGELOG](../CHANGELOG.md), which link its upgrade notes |
| Add a chat to an app | [README](../README.md#quick-start-add-a-chat-to-an-app) |
| Understand how the kit fits together | [Architecture](./architecture.md) |
| Configure a `ChatModel` and its composer | [`/core/`](../core/README.md) |
| Let the model act on the app with client tools | [`/core/`](../core/README.md#let-the-model-act-on-the-app-with-client-tools) |
| Ask the user to approve a tool call, with a question of your own | [`/core/`](../core/README.md#ask-for-approval-before-a-tool-runs) |
| Answer a server agent's questions and approvals (AG-UI interrupts) | [`/core/`](../core/README.md#answer-an-agents-questions) |
| Choose how tool calls display: cards, inline, a timeline or hidden | [`/core/`](../core/README.md#choose-how-tool-calls-display) |
| Let the user answer a tool call | [`/core/`](../core/README.md#let-the-user-answer-a-tool-call) |
| Show an agent's plan or to-do list | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#show-an-agents-plan) |
| Save and restore a conversation | [`/core/`](../core/README.md#persist-and-restore-a-conversation) |
| Handle errors, retries and finish reasons | [`/core/`](../core/README.md#handle-errors-and-finish-reasons) |
| Connect to an agent service that owns the history and threads | [`/core/`](../core/README.md#run-a-server-owned-conversation) |
| Send per-turn options, such as a document scope | [`/core/`](../core/README.md#pick-options-per-turn) |
| Let the user choose documents, agents, skills or tools for a question | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#choose-what-a-question-uses) |
| Add an agent, tools or other pill to the composer | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#add-a-pill-to-the-composer) |
| Offer Try Again or Refresh Status after a failed reply | [`/core/`](../core/README.md#recover-from-a-failed-reply) |
| Keep the user's unsent draft across reloads | [`/core/`](../core/README.md#keep-drafts) |
| Clear the kit's local data, such as drafts | [`/core/`](../core/README.md#clear-the-kits-local-data) |
| Stop a run, or leave it running on the server | [`/core/`](../core/README.md#stop-or-detach-a-turn) |
| Let the user send a message that stops the reply in progress | [`/core/`](../core/README.md#send-while-a-reply-runs) |
| Send ratings and comments on replies | [`/core/`](../core/README.md#rate-a-reply) |
| Describe the app's live state to the model at every step | [`/core/`](../core/README.md#send-live-context-with-every-step) |
| Render or change the state an agent shares, such as its to-do list | [`/core/`](../core/README.md#share-state-with-an-agent) |
| Hide Edit, Regenerate and Try Again for a backend that cannot rewrite or re-run its history | [`/core/`](../core/README.md#hide-edit-regenerate-and-try-again) |
| Connect to an OpenAI-compatible model gateway | [`/transport/`](../transport/README.md#bring-your-own-llm) |
| List a user's stored threads, and switch between them | [`/threads/`](../threads/README.md) |
| Implement a thread store for your backend | [`/threads/`](../threads/README.md#implement-a-thread-store) |
| Title new threads with a model or a function of your own | [`/threads/`](../threads/README.md#title-new-threads) |
| Rebuild a thread's history from the AG-UI events your backend stored | [`/threads/`](../threads/README.md#load-history-from-stored-events) |
| Run turns in the background while the user reads another thread | [`/threads/`](../threads/README.md#let-turns-run-in-the-background) |
| Link to a thread with a route parameter, and show a missing one as not found | [`/threads/`](../threads/README.md#link-to-a-thread) |
| Mark a reply that finishes while the chat is behind a tab or off its route | [`/threads/`](../threads/README.md#say-when-the-chat-is-hidden) |
| Group a thread list into Today, Yesterday and older | [`/threads/`](../threads/README.md#group-the-list-by-recency) |
| Show a user's threads in a sidebar, with rename and delete | [`/desktop/cmp/threads/`](../desktop/cmp/threads/README.md) |
| Keep the thread list or the workspace over a chat that runs on another library | [`/threads/`](../threads/README.md#use-a-conversation-of-the-apps-own) |
| Put a full-page chat on screen, with a thread sidebar and a side panel | [`/desktop/cmp/workspace/`](../desktop/cmp/workspace/README.md) |
| Fill the workspace's side panel, header or notice line | [`/desktop/cmp/workspace/`](../desktop/cmp/workspace/README.md#usage) |
| Open cited documents beside the chat, in the app's own viewer | [`/desktop/cmp/workspace/`](../desktop/cmp/workspace/README.md#open-cited-documents-in-the-side-panel) |
| Collect thumbs and comments on a reply without a `ChatModel` | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#collect-feedback-without-a-chatmodel) |
| Show the skills an agent loads in the activity timeline, beside its tool calls | [`/core/`](../core/README.md#show-an-agents-activities) |
| Show a fixed "not found" reply when a search matched nothing | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#fixed-not-found-replies) |
| Encode a request for a server-owned conversation | [`/transport/`](../transport/README.md#server-owned-conversations) |
| Choose between a direct call and a Hoist server relay | [`/transport/`](../transport/README.md#choose-where-requests-go) |
| Connect to a hoist-core server | [`/transport/`](../transport/README.md#relay-claude-through-a-hoist-server) |
| Write a Grails controller that streams a model reply | [`/transport/`](../transport/README.md#hoist-server-example) |
| Call Claude, with a system prompt and prompt caching | [`/transport/`](../transport/README.md#relay-claude-through-a-hoist-server) |
| Connect to an AG-UI agent server | [`/transport/`](../transport/README.md#connect-to-an-ag-ui-agent-server) |
| See which parts of the AG-UI spec the kit supports | [Protocols](./protocols.md#support-by-spec-area) |
| Build a demo or a unit test with no backend | [`/transport/`](../transport/README.md#script-a-demo-or-a-test) |
| Run a transport and fold its events into your own state, without `ChatModel` | [`/transport/`](../transport/README.md#use-a-transport-without-chatmodel) |
| Write a custom transport or codec | [`/transport/`](../transport/README.md#write-a-custom-transport) |
| Look up a `ChatEvent` or an `xh.chat.*` event | [`/transport/`](../transport/README.md#chatevent) |
| Render a catalog's documents your own way | [`/genui/`](../genui/README.md#answer-with-a-custom-renderer) |
| Let the model show Hoist components inline in its reply | [`/genui/`](../genui/README.md) |
| Write a catalog component of your own | [`/genui/`](../genui/README.md#write-a-component-spec) |
| Write the props schema of a catalog component | [`/genui/`](../genui/README.md#write-a-props-schema) |
| Adapt A2UI, OpenUI or another protocol's UI payload | [`/genui/`](../genui/README.md#adapt-a-protocols-ui-payload) |
| Show grids and charts over a result set by reference | [`/genui/`](../genui/README.md#show-data-by-reference) |
| Format numbers and dates in a component, or offer the app's format presets | [`/genui/`](../genui/README.md#format-numbers-and-dates) |
| Cite the sources that a component of the answer lists | [`/genui/`](../genui/README.md#list-the-sources-a-document-cites) |
| Put components in a markdown answer as tags | [`/genui/`](../genui/README.md#read-tags-in-a-markdown-answer) |
| Add a text format for a model-written UI language | [`/genui/`](../genui/README.md#add-a-text-format) |
| Render OpenUI Lang through the catalog | [`/genui/openui/`](../genui/openui/README.md) |
| Run OpenUI Lang state, forms and queries | [`/genui/openui/`](../genui/openui/README.md#run-programs-with-state) |
| Ask the user for input with a form in a reply | [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md#ask-the-user-for-input) |
| Give a generative UI document state | [`/genui/`](../genui/README.md#give-a-document-state) |
| Lay out components in a nested answer | [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md#lay-out-a-nested-answer) |
| Export a catalog for a server that runs the tool loop | [`/genui/`](../genui/README.md#export-the-catalog-for-a-server) |
| Render app content in the chat as a data part | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#render-data-parts) |
| Learn how AG-UI, A2UI, OpenUI or MCP Apps relate to the kit | [Protocols](./protocols.md) |
| Put a chat panel on screen, with a clear button | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#put-a-chat-on-screen) |
| Lay out the message list and the composer yourself | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#build-a-custom-layout) |
| Customize the composer | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#customize-the-composer) |
| Let the user attach files | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#let-the-user-attach-files) |
| Replace the empty state, or add suggestions | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#replace-the-empty-state) |
| Change the keyboard shortcuts | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#change-the-keyboard-shortcuts) |
| Theme the chat with CSS variables | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#theming) |
| Add feedback buttons or other message actions | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#add-message-actions-such-as-feedback) |
| Render a tool call as UI | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#render-a-tool-call-as-ui) |
| Show a stopped reply's work in the follow-up's reply | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#show-stopped-work-in-the-follow-ups-reply) |
| Allow markdown images in replies | [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md#allow-images) |
| Let the model show grids, charts, stat card strips and record cards | [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md) |
| Choose which charts to offer the model | [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md#choose-a-chart) |
| Let the model show tab containers, cards, callouts, badges and treemaps | [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md#group-tab-and-call-out-parts-of-an-answer) |
| Let the model show labeled values | [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md#show-labeled-values) |
| Let the model show progress bars | [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md#show-progress-bars) |
| Render streaming markdown | [`/cmp/markdown/`](../cmp/markdown/README.md) |
| Ask the kit's maintainers for a feature, an API change or a bug fix | [Request a Change](./requesting-changes.md) |

## Package Documentation

### Models and Transports

| Package | Description | Key Topics |
|---------|-------------|------------|
| [`/core/`](../core/README.md) | Platform-neutral chat models: conversation state, the turn loop, messages, parts, tools and the composer | ChatModel, ChatSidePanelModel, ChatSidePanelHost, xh.chat.noAnswer, ChatMessage, ChatPart, ChatToolSpec, captionItems, ChatActivitySpec, ChatFeedbackHost, ChatComposerModel, ChatComposerHost, ChatTranscript, isChatModel, ChatRunError, ChatContextProvider, contextProviders, chatToolResult, preview, turns, steps, approvals, interactive tools, persistence, finish reasons, historyMode, runOptions, stop and detach, sendWhileBusy, stopAndSend, detached replies, feedback, textTransform, activity tracking, allowEdit, allowRegenerate, allowRetry, interrupts, ChatInterrupt, answerInterrupt, submitInterruptsAsync, onTurnPause |
| [`/threads/`](../threads/README.md) | Platform-neutral thread layer: a store adapter, one chat per open thread, background turns, search, edits with rollback and deep links | ChatThreadsModel, ChatThreadStore, ChatThreadSummary, ChatConversation, createConversation, groupThreadsByRecency, background turns, runningThreadIds, server thread id, re-keying, optimistic rename and delete, search, route binding, concurrency rules, replayChatEvents, stored AG-UI events, sends blocked while a turn runs on the server |
| [`/transport/`](../transport/README.md) | Transports and codecs that turn a backend's stream into AG-UI events, with server contracts | ChatTransport, HoistChatTransport, SseChatTransport, ScriptedChatTransport, HttpChatTransport, AgUiCodec, AnthropicCodec, ChatCompletionsCodec, bring your own LLM, OpenAI chat completions, ChatRunContext, ChatEvent, xh.chat events, NDJSON, Grails controller, prompt caching, citationEvents, interruptEvents, resume, supportsInterrupts, AG-UI checks, malformed stream, server-owned conversations, whole history, turnId, stoppedRunId, newMessages, cancelUrl, fetchOpts, correlationId, CORS, credentials, createChatRunRequest, ChatStreamReducer |
| [`/genui/`](../genui/README.md) | Generative UI: a catalog of app components the model can show inline, as tools, UI in the reply text or nested documents, with data by reference, typed actions, state and a server export | ChatUiCatalog, ChatUiComponentSpec, ChatUiDocument, ChatUiRenderContext, ChatArtifactRegistry, ChatDataView, ChatUiAction, ChatUiAdapter, ChatUiAdapterContext, ChatUiTextFormat, ChatUiFormatContext, chatUiTagFormat, textFormats, ChatUiTextSegment, ChatUiDocumentSegment, chatUiFormatSchema, fmtChatUiValue, FormatRef, format presets, chatDataViewProperties, parseText, parseTags, toCopyText, toExport, show_ui, JSON Schema subset, partial props, element isPartial, streaming adapters, inline display, ChatUiStateSpec, ChatUiState, ChatUiBinding, stateProps, rowProps, maxInlineRows, setProp, bindings, state action, ChatUiAnswerRenderer, answers, captionItems, ChatUiCaptionAnswer, documentsOf, callBudgetOf, ChatUiCallBudget |
| [`/genui/openui/`](../genui/openui/README.md) | OpenUI Lang for the catalog: a text format and a data part adapter that render streaming OpenUI Lang programs with catalog components, and run their state and queries, on Thesys's headless core | openUiLangFormat, openUiLangAdapter, toOpenUiLibrary, OpenUiLibrary, OpenUiLangFormatOptions, OpenUiLibraryOptions, formatOpenUiProgram, openUiToDocument, openUiToAction, isChatUiActionSchema, OpenUI Lang, Thesys, @openuidev/lang-core, zod, inline mode, openui-lang fence, componentName, slotAccepts, library schema, generateSystemPrompt, streaming parser, ToAssistant, OpenUrl, telemetry, bindings, $variables, $binding, builtinFunctions, Set, Reset, Run, Query, Mutation, queryTools, maxCalls, maxCallsPerMinute, the gate and its limits, onToolCall, OpenUiToolCall, OpenUiToolSpec, isOpenUiDocumentSegment, OpenUiDiagnostics |

### Components

| Package | Description | Key Topics |
|---------|-------------|------------|
| [`/desktop/cmp/chat/`](../desktop/cmp/chat/README.md) | Desktop chat components: panel, message list, message view, composer, tool cards and more | ChatPanel, ChatMessageList, ChatMessageView, ChatComposer, ChatToolCall, ChatFeedbackControls, ChatClearButton, ChatReasoning, ChatSources, ChatSidePanel, ChatNoAnswer, ChatEmptyState, ChatSuggestions, ChatTranscript, read-only transcripts, render context, message actions, tool call groups, inline tool calls, detached replies, status region, citations, approvalPrompt, allowImages, theming |
| [`/desktop/cmp/threads/`](../desktop/cmp/threads/README.md) | Desktop thread list: recency groups, search, inline rename, delete with confirm, and row states | ChatThreadList, ChatThreadsModel, recency groups, inline rename, delete confirm, running, awaiting, finishedAwayThreadIds, endedEarlyThreads, lastRunEnd, tree grid, keyboard |
| [`/desktop/cmp/workspace/`](../desktop/cmp/workspace/README.md) | Desktop full-page chat: a thread sidebar and rail, the conversation, header and notice slots, and a side panel, laid out by its own width | ChatWorkspace, ChatWorkspaceModel, conversationView, sidebar, rail, side panel, header, notice, PanelModel, persistWith, ResizeObserver, breakpoints, compact density |
| [`/desktop/cmp/genui/`](../desktop/cmp/genui/README.md) | Built-in generative UI components for a ChatUiCatalog: a result grid, charts, cards, labeled values and progress bars, containers that lay out nested answers, and forms over Hoist's own inputs | chatUiGridSpec, chatUiChartSpec, chatUiTimeSeriesChartSpec, chatUiCategoryChartSpec, chatUiXYChartSpec, chatUiStatCardStripSpec, chatUiRecordCardSpec, chatUiStackSpec, chatUiMarkdownSpec, chatUiTabContainerSpec, chatUiCardSpec, chatUiCalloutSpec, chatUiBadgeSpec, chatUiIconSpec, CHAT_UI_ICON_NAMES, chatUiSeparatorSpec, chatUiTreeMapSpec, chatUiPropertyTableSpec, PropertyTable, chatUiProgressBarSpec, ProgressBar, ChatUiGrid, ChatUiChart, StatCard, Sparkline, ChatUiRecordCard, ChatUiStack, ChatUiMarkdown, nested answers, ChatUiTableView, ChatUiChartView, ChatUiFrame, fmtChatUiValue, FormatRef, preview table, byReference, number and date formats, compact numbers, streaming, chatUiInputSpecs, chatUiFormSpec, chatUiButtonSpec, chatUiTextInputSpec, chatUiTextAreaSpec, chatUiNumberInputSpec, chatUiSelectSpec, chatUiDateInputSpec, chatUiCheckboxSpec, chatUiSwitchInputSpec, chatUiSegmentedControlSpec, chatUiRadioInputSpec, chatUiSliderSpec, ChatUiForm, ChatUiButton, forms, inputs, validation rules, FormField |
| [`/cmp/markdown/`](../cmp/markdown/README.md) | Platform-neutral markdown renderer for streaming model output | ChatMarkdown, streaming, block memoization, markdown components, useChatMarkdownStreaming, image policy, links, trailingContent |

## Concepts

| Concept | Description | Key Topics |
|---------|-------------|------------|
| [Hoist Chat Kit](../README.md) | What the kit provides, a quick start that adds a chat to an app, and how to install the kit | features, quick start, installation, peer dependencies |
| [Architecture](./architecture.md) | The kit's layers, the flow of one turn, the two conversation shapes, render performance, extension seams and the platform split | layers, turn flow, conversation shapes, server mode, immutable messages, flush batching, memoization, extension points, desktop, mobile |
| [Protocols](./protocols.md) | How AG-UI, Anthropic, OpenAI, A2UI, OpenUI, MCP Apps and the Vercel AI SDK relate to the kit, with the kit's AG-UI support by spec area | AG-UI, AG-UI support, conformance, @ag-ui/core, @ag-ui/client, Anthropic, OpenAI, A2UI, OpenUI, MCP Apps, generative UI, data parts, Vercel AI SDK, tool states |
| [Request a Change](./requesting-changes.md) | How an app asks the kit's maintainers for a feature, an API change or a bug fix, and what the answer holds | feature request, bug report, API change, request template, workaround, theme contract |
