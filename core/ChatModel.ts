import {
    cloneDeep,
    compact,
    countBy,
    findLast,
    findLastIndex,
    intersection,
    isArray,
    isEmpty,
    isEqual,
    isFunction,
    isString,
    keys,
    map,
    maxBy,
    omit,
    pick,
    pickBy,
    without
} from 'lodash';
import type {ReactNode} from 'react';
import type {PlainObject, TrackOptions} from '@xh/hoist/core';
import {HoistModel, managed, XH} from '@xh/hoist/core';
import {
    action,
    bindable,
    bindableRef,
    computed,
    observable,
    observableRef,
    runInAction
} from '@xh/hoist/mobx';
import {throwIf} from '@xh/hoist/utils/js';
import {
    ChatArtifactRegistry,
    type ChatArtifact,
    type ChatDataSource
} from '../genui/ChatArtifactRegistry';
import type {ChatUiCatalog} from '../genui/ChatUiCatalog';
import {CHAT_UI_DOCUMENT_DATA_TYPE} from '../genui/ChatUiDocument';
import {isChatArtifact, mergeArtifacts} from '../impl/ArtifactUtils';
import type {
    ChatEvent,
    ChatRunContext,
    ChatRunRef,
    ChatRunRequest,
    ChatRunTrigger,
    ChatTransport
} from '../transport';
import {ChatAbortError, type ChatAbortReason} from './ChatAbortError';
import type {ChatComposerHost} from './composer/ChatComposerHost';
import {ChatComposerModel, type ChatComposerConfig} from './composer/ChatComposerModel';
import {ChatKit} from './ChatKit';
import type {ChatContextProvider} from './ChatContextProvider';
import type {
    ChatFeedback,
    ChatFeedbackConfig,
    ChatFeedbackDraft,
    ChatFeedbackRating,
    ChatFeedbackSpec,
    ChatFeedbackSubmitter
} from './ChatFeedback';
import {ChatMessage, type ChatMessageSpec} from './message/ChatMessage';
import {
    type ChatDataPart,
    type ChatFilePart,
    type ChatPart,
    type ChatTextPart,
    type ChatToolCallPart,
    isToolCallFinal
} from './message/ChatPart';
import {ChatRunError} from './ChatRunError';
import {ChatToolResult} from './message/ChatToolResult';
import type {ChatActivitySpec} from './ChatActivitySpec';
import type {ChatToolSpec} from './ChatToolSpec';
import type {ChatTranscript} from './ChatTranscript';
import {isAbortError, raceAbort} from '../impl/AbortUtils';
import {ChatStreamReducer} from './ChatStreamReducer';
import type {ChatInterrupt, ChatInterruptResponse} from './message/ChatInterrupt';
import {getApprovalPayload, isApprovalSchema} from '../impl/InterruptUtils';
import {
    buildResume,
    createInterruptSet,
    declineRest,
    hasAllResponses,
    type InterruptSet,
    isExpired,
    markDelivered,
    restoreInterruptSet,
    withResponse,
    writeInterrupts
} from './impl/interrupts';
import type {Interrupt} from '@ag-ui/core';
import {genChatId} from '../impl/LangUtils';
import {toAgentState} from './impl/agentState';
import {
    createTextPart,
    getClientToolCalls,
    getEndTime,
    isDetachedReply,
    isReplyNotSent,
    isStoppedBySend,
    SETTLE_REASONS,
    settleOpenCalls,
    settleOpenParts,
    settleStreamingParts,
    updatePart
} from './impl/messageUtils';

/** Configuration for a {@link ChatModel}. */
export interface ChatModelConfig {
    /** Connection to the backend that runs the model or agent. */
    transport: ChatTransport;

    /**
     * Tools the model may call, and display config for tools the backend runs. Throws if two have
     * the same name.
     */
    tools?: ChatToolSpec[];

    /**
     * Returns how calls to a tool that `tools` does not list display, or null - for a backend
     * whose tools the app does not know ahead of time, such as tools from providers whose names
     * carry a prefix. Called once per name, and must be pure. Only the spec's display members
     * count: `displayName`, `icon`, `summary`, `renderer`, `display`, `approvalPrompt`, `preview`
     * and `captionItems`. The chat never sends, runs or answers a call through it. For example,
     * `name => ({name, display: 'timeline'})` shows each unlisted tool in the timeline. Default
     * none: such calls show as a call with no spec does - a card, or a row under the sub-agent
     * that made it.
     */
    getToolSpec?: (name: string) => ChatToolSpec;

    /**
     * Generative UI components the model can show - see `ChatUiCatalog`. The chat adds the
     * catalog's tools to its own, so the app lists only its own `tools`:
     *
     *  - In client mode, the component tools for the catalog's `tools` mode, and the document
     *    tool for its `document` mode.
     *  - In server mode, the catalog's display tools. The server registers the tools and answers
     *    their calls. The chat renders the calls, and never sends these tools to the model.
     *
     * Text in replies renders the UI of the catalog's text formats, data parts of type
     * `xh.chat.ui` render as documents, and each request carries the catalog's version - see
     * `ChatRunRequest.catalogVersion`. Throws if a catalog tool has the name of another tool in
     * `tools`. Default none.
     */
    catalog?: ChatUiCatalog;

    /**
     * Loads the rows of artifacts that are not yet in the browser - see
     * {@link ChatModel.artifacts}. It can also turn a reference the model wrote into an artifact.
     * Default none: components show only the rows sent inline.
     */
    dataSource?: ChatDataSource;

    /**
     * Live context to send with every step, such as the state of a component that the model's
     * tools act on. Each provider runs before each step, so the model sees changes made since the
     * last one, and the results travel as `ChatRunRequest.context`. Default none.
     */
    contextProviders?: ChatContextProvider[];

    /**
     * Maximum steps - model calls - in one assistant turn. Each round of client tool calls takes
     * one more. A turn that would go past it ends as `complete`, with a `metadata.finishReason` of
     * `max-steps`. A step that carries the user's answers to interrupts always goes. Default 10.
     */
    maxSteps?: number;

    /**
     * Messages to start with, such as a greeting or restored history. Messages left in progress
     * are closed, as with {@link ChatModel.loadMessages}.
     */
    initialMessages?: ChatMessageSpec[];

    /**
     * Identifies the conversation to the backend. Default a new UUID. An id given with
     * `initialMessages` that hold a user message is the backend's. Otherwise the thread is new,
     * even with a greeting, and in server mode the server may replace its id once - see
     * {@link ChatModel.threadId}.
     */
    threadId?: string;

    /**
     * Who owns the conversation history. Default 'client'.
     *
     *  - `client` - the browser holds the history, and each request carries all of it. Suits a
     *    helper agent whose backend keeps no state.
     *  - `server` - a backend agent service holds the history and the threads. Each request
     *    names its turn, and lists what the server has not seen in `newMessages`, apart from the
     *    whole history in `messages`. The codec picks which to send. The server's thread and
     *    message ids are recorded as they arrive. A stop asks the transport to cancel the run,
     *    while a clear, a load or a detach leaves it running on the server.
     */
    historyMode?: ChatHistoryMode;

    /** Initial value of {@link ChatModel.runOptions}. Default null. */
    runOptions?: PlainObject;

    /**
     * Initial value of {@link ChatModel.agentState}, such as the state that the backend holds for
     * a thread restored with `initialMessages`. It serves the chat's first thread only, as
     * `clear` and `loadMessages` reset the state. For a value that every run must carry, use
     * `prepareAgentState`. Default an empty object.
     */
    agentState?: any;

    /**
     * Prepares the agent's shared state for each request - for values of the app's own that
     * every run must carry, such as the current selection. Called before each step, with the
     * state the chat holds and the step's request. Its result becomes the chat's
     * {@link ChatModel.agentState}, and the request carries it, so the agent's deltas patch
     * what it was sent:
     *
     * ```ts
     * prepareAgentState: state => ({...state, selectedSector: this.selectedSector})
     * ```
     *
     * Return a new value, and never change the one given. Return the state given, or nothing,
     * to leave it as it is. Must be fast. A function that throws fails the turn.
     * Default none: each request carries the state as the chat holds it.
     */
    prepareAgentState?: (state: any, request: ChatRunRequest) => any;

    /**
     * Rewrites model text as it streams, before it is stored - for example to strip markup that
     * a model leaks, such as `<thinking>` tags. Called on each change to a text part of a reply,
     * with all of the part's text so far, and once more when the part is done. Must be pure and
     * fast. Not applied to user messages, or to messages loaded as history.
     */
    textTransform?: ChatTextTransform;

    /** Feedback on assistant messages - see {@link ChatModel.submitFeedbackAsync}. */
    feedback?: ChatFeedbackConfig;

    /**
     * Milliseconds without data from the server, heartbeats included, after which a reply shows
     * as stalled - see {@link ChatModel.lastActivityAt}. Default `ChatKit.defaults.stallAfterMs`.
     */
    stallAfterMs?: number;

    /**
     * True, or options, to record each finished turn with Hoist activity tracking. Each turn
     * tracks once, in category `Chat`, as `Turn complete`, `Turn failed` or `Turn stopped`. Its
     * data holds the turn's timing, step and tool call counts, finish reason, error code and ids,
     * and the count of parts from attempts that a retry replaced - never message text. A saved
     * rating tracks as `Feedback submitted`, without its comment. Default false.
     */
    track?: boolean | ChatTrackOptions;

    /** Config for the managed {@link ChatComposerModel}. The chat is its host. */
    composer?: Omit<ChatComposerConfig, 'host'>;

    /**
     * Decides whether the user may send now. Return the reason sending must wait - such as
     * 'Choose a document first.' - or null to allow it. Read as a computed value, so the composer
     * updates as the observables it reads change. While it returns a reason, the composer
     * disables Send and shows the reason, and `sendAsync`, `editMessageAsync`, `retryAsync` and
     * `regenerateAsync` do nothing. Blockers added with {@link ChatModel.addSendBlocker} work
     * the same way.
     */
    sendBlocker?: () => string;

    /**
     * What the composer does with a message the user sends while a reply is in progress. Default
     * 'wait'. See {@link ChatSendWhileBusy}.
     */
    sendWhileBusy?: ChatSendWhileBusy;

    /**
     * True to let the user edit a sent message and re-run the conversation from it. Default true.
     * Set false for a backend that cannot rewrite its history - see {@link ChatModel.allowEdit}.
     */
    allowEdit?: boolean;

    /**
     * True to let the user replace the last reply with a new one. Default true. Set false for a
     * backend that cannot replace a reply - see {@link ChatModel.allowRegenerate}.
     */
    allowRegenerate?: boolean;

    /**
     * True to let the user resend a failed turn, with Try Again. Default true. Set false for a
     * backend that cannot run a turn again - see {@link ChatModel.allowRetry}.
     */
    allowRetry?: boolean;

    /**
     * Renderers for data parts, keyed by `dataType`. Data parts carry app- and protocol-defined
     * content, such as generative UI. Parts without a renderer display as JSON.
     */
    dataRenderers?: Record<string, ChatDataRenderer>;

    /**
     * Renders the text of replies in place of the kit's markdown - for example for text written
     * in another generative UI language, drawn by that language's own renderer. Called for each
     * text part of a reply, including narration in the activity timeline. Return null to render
     * a part as markdown. Screen readers hear a finished reply's copy text in place of its source,
     * and no text without `getCopyText`, so give it in words there. The timeline's line shows no
     * narration, as it would show the source. Default none.
     */
    textRenderer?: ChatTextRenderer;

    /**
     * Returns the text that Copy copies from a message, or null to hide Copy on it. Called for
     * each message that offers Copy, as its action bar renders. Default the message's `text`, or
     * with a `catalog`, words for any UI in its text, from `ChatUiCatalog.toCopyText()`. A failed
     * reply's Copy Details is not affected.
     */
    getCopyText?: (message: ChatMessage) => string;

    /**
     * How data parts display, by `dataType` - for an agent's activity that is not a tool call,
     * such as a skill it loads, shown as a row in the activity timeline. A type with no spec
     * displays inline, through its data renderer.
     */
    activities?: ChatActivitySpec[];

    /**
     * Called when an assistant turn ends - complete, failed, or stopped - with its final message.
     * Not called when a turn pauses for the user, but called when a paused turn is later closed.
     * Also called for a turn that `clear`, `loadMessages`, `retryAsync`, `regenerateAsync` or
     * `editMessageAsync` stops or closes, just before its message is discarded.
     *
     * Runs before any reaction sees the chat go idle, so that a thread layer closes an idle chat
     * only after this returns. Read the chat's state before the first `await` of an async save.
     * Start a follow-up turn only after an `await`. A turn started before it hides the idle chat
     * from reactions, so a thread layer does not save or mark the turn that ended.
     *
     * An error it throws is logged, and does not affect the chat.
     */
    onTurnComplete?: (message: ChatMessage) => void;

    /**
     * Called when a turn pauses for the user - for tool calls to approve or answer, or for a
     * server agent's interrupts - with the paused message. Save the conversation here, as well as
     * in `onTurnComplete`, to keep a paused reply across a reload. An error it throws is logged.
     */
    onTurnPause?: (message: ChatMessage) => void;
}

/** What a thread layer knows of a thread's runs - see {@link ChatModel.setStatusRefresher}. */
export interface ChatStatusRefresherOptions {
    /**
     * Returns true while the thread layer refreshes the status on its own, so that the user need
     * not - see {@link ChatModel.isStatusRefreshAutomatic}. Default never.
     */
    isAutomatic?: () => boolean;

    /**
     * Returns true while the server runs a turn of the thread that the chat does not follow - see
     * {@link ChatModel.isRunningOnServer}. Default never.
     */
    isRunningOnServer?: () => boolean;
}

/** Options for {@link ChatModel.loadMessages}. */
export interface ChatLoadOptions {
    /**
     * The agent's shared state for the loaded thread, as the backend holds it - see
     * {@link ChatModel.agentState}. Default an empty object.
     */
    agentState?: any;
}

/**
 * What happens to a message sent while a reply is in progress - see
 * {@link ChatModelConfig.sendWhileBusy}.
 *
 *  - `wait` - the composer offers Stop in place of Send, and a send does nothing until the reply
 *    ends.
 *  - `stopAndSend` - the composer's Send stops the reply, as {@link ChatModel.stop} does, and
 *    starts the next turn at once. For a backend that can end a running turn to start another.
 *    The turn's requests name the run it stopped, as `ChatRunRequest.stoppedRunId`, and its user
 *    message carries `metadata.stopAndSend`. Other calls to `sendAsync()` still do nothing while
 *    a reply is in progress, unless they set {@link ChatSendSpec.stopAndSend}. Every send waits,
 *    as for `wait`, until {@link ChatModel.canStopAndSend} is true.
 */
export type ChatSendWhileBusy = 'wait' | 'stopAndSend';

/** Who owns the conversation history - see {@link ChatModelConfig.historyMode}. */
export type ChatHistoryMode = 'client' | 'server';

/** Rewrites model text before it is stored - see {@link ChatModelConfig.textTransform}. */
export type ChatTextTransform = (text: string, context: ChatTextTransformContext) => string;

/** Passed to a {@link ChatTextTransform}. */
export interface ChatTextTransformContext {
    /** The assistant message being built, as it was before the change. */
    message: ChatMessage;

    /** True while more text may arrive for the part, false for its final text. */
    isStreaming: boolean;
}

/** Activity tracking options for a chat - see {@link ChatModelConfig.track}. */
export interface ChatTrackOptions extends Pick<TrackOptions, 'category' | 'severity' | 'logData'> {}

/**
 * Renders a {@link ChatDataPart} - see {@link ChatModelConfig.dataRenderers}.
 *
 * The chat renders the result as the body of a component of its own, so the renderer may call
 * React hooks, such as `useLocalModel()` for a model it owns. It re-renders only when its part
 * changes, or when an observable it reads changes.
 */
export type ChatDataRenderer = (part: ChatDataPart, context: ChatPartRenderContext) => ReactNode;

/**
 * Renders a {@link ChatTextPart} of a reply - see {@link ChatModelConfig.textRenderer}. Return null
 * to render the part as markdown.
 *
 * The chat renders the result as the body of a component of its own, as for a
 * {@link ChatDataRenderer}, so the renderer may call React hooks. It re-renders when its part
 * changes - on each streamed change while `part.state` is `streaming` - or when an observable it
 * reads changes. Its output replaces all the kit draws for the part: markdown, the streaming
 * caret, citation chips and the catalog's component tags.
 */
export type ChatTextRenderer = (part: ChatTextPart, context: ChatPartRenderContext) => ReactNode;

/**
 * Passed to the renderers of a message's parts - {@link ChatToolSpec.renderer},
 * {@link ChatDataRenderer} and {@link ChatTextRenderer}.
 *
 * The context is stable for the life of its message, while the message itself is replaced on every
 * streamed change. A renderer that needs the whole message reads it with
 * `chatModel.getMessage(messageId)`, and then re-renders whenever the message changes.
 */
export interface ChatPartRenderContext {
    /**
     * The chat that shows the part - for example to send a message or answer a tool call. Null
     * when the message list shows a {@link ChatTranscript} that is not a `ChatModel`.
     */
    chatModel: ChatModel;

    /**
     * The conversation that shows the part - the `ChatModel`, or any other `ChatTranscript`. Null
     * if the view that renders the part has no host. Use `chatModel` for its actions.
     */
    host?: ChatTranscript;

    /** Id of the message that holds the part. */
    messageId: string;
}

/**
 * State of the conversation.
 *
 *  - `ready` - idle, and ready for the user's next message. A turn paused for the user is ready -
 *    see {@link ChatModel.isAwaitingUser}.
 *  - `submitted` - a turn has started and no content has arrived yet.
 *  - `streaming` - content is arriving, or client tools are running.
 *  - `error` - the last turn failed. See `lastError`.
 */
export type ChatStatus = 'ready' | 'submitted' | 'streaming' | 'error';

/** A user message to send - see {@link ChatModel.sendAsync}. */
export interface ChatSendSpec {
    /** Text of the message. Trimmed. */
    text?: string;

    /** Files to attach, sent ahead of the text. */
    files?: ChatFilePart[];

    /**
     * App data to record on the user message. A `context` key holds structured context for the
     * model, such as the record a button acted on. The kit's codecs send it beside the text.
     */
    metadata?: PlainObject;

    /**
     * True to stop a reply in progress and send at once, in a chat whose
     * {@link ChatModelConfig.sendWhileBusy} is 'stopAndSend'. The composer sets it. Without it, a
     * send does nothing while a reply is in progress. No effect while the chat is idle. See
     * {@link ChatModel.canStopAndSend}.
     */
    stopAndSend?: boolean;
}

/**
 * Model for one conversation with an LLM or agent: the message history, the status of the
 * current turn, and the run loop that streams responses and executes client tools.
 *
 * Each user message starts a turn, which builds one assistant message. A turn makes one or more
 * steps - model calls - through the {@link ChatTransport}. When a step ends with calls to client
 * tools - those with an `execute` function - the chat runs them in order and starts another step
 * with their results, up to `maxSteps`.
 *
 * A turn pauses while tool calls wait for the user: for approval (see
 * {@link ChatToolSpec.needsApproval}), or for the result of an interactive tool (see
 * {@link ChatToolSpec.interactive}), given via {@link addToolOutputAsync}. While paused, the chat
 * is `ready`, its last message is `paused`, and {@link waitingToolCalls} lists the calls to answer.
 * The turn resumes once every waiting call is answered. Sending a new message instead closes the
 * waiting calls, so that the history stays valid for the model.
 *
 * The chat serves two shapes of conversation - see {@link ChatModelConfig.historyMode}. In client
 * mode the browser owns the history. In server mode an agent service owns it, and the chat sends
 * each turn's new message and records the server's ids. Kit message ids never change: server ids
 * are kept in `metadata.serverId` and `metadata.runId`.
 *
 * Only one turn runs at a time. Render the model with a desktop `ChatPanel`, or with the
 * lower-level message list and composer components.
 */
export class ChatModel extends HoistModel implements ChatComposerHost, ChatTranscript {
    declare config: ChatModelConfig;

    //-----------------------
    // Immutable Properties
    //-----------------------
    /** Connection to the backend that runs the model or agent. */
    readonly transport: ChatTransport;

    /**
     * Tools the model may call, and display config for tools the backend runs. Includes the tools
     * of the `catalog`.
     */
    readonly tools: ChatToolSpec[];

    /** How data parts display, by `dataType` - see {@link ChatModelConfig.activities}. */
    readonly activities: ChatActivitySpec[];

    /** Generative UI components the model can show, or null. */
    readonly catalog: ChatUiCatalog;

    /**
     * Result sets that generative UI components show by reference, by id - see
     * `ChatArtifactRegistry`. Fed by each reply's `xh.chat.artifact` events and tool results, by
     * client tools that return artifacts with {@link chatToolResult}, and by the
     * `metadata.artifacts` of messages loaded as history. Cleared with the thread, by `clear` and
     * `loadMessages`. A reload of the same thread keeps the references its messages resolved.
     */
    @managed readonly artifacts: ChatArtifactRegistry;

    /** Live context to send with every step. */
    readonly contextProviders: ChatContextProvider[];

    /** Maximum steps - model calls - in one assistant turn. */
    readonly maxSteps: number;

    /** Who owns the conversation history. */
    readonly historyMode: ChatHistoryMode;

    /** Feedback config, with its defaults applied. */
    readonly feedback: ChatFeedbackConfig;

    /** Milliseconds without data from the server after which a reply shows as stalled. */
    readonly stallAfterMs: number;

    /** Renderers for data parts, keyed by `dataType`. */
    readonly dataRenderers: Record<string, ChatDataRenderer>;

    /** Renders the text of replies in place of the kit's markdown, or null. */
    readonly textRenderer: ChatTextRenderer;

    /**
     * The config's `getCopyText`, which returns the text Copy copies from a message - or null when
     * Copy copies each message's `text`, with words for any UI of the `catalog` in it.
     */
    readonly getCopyText: (message: ChatMessage) => string;

    /** What the composer does with a message sent while a reply is in progress. */
    readonly sendWhileBusy: ChatSendWhileBusy;

    /** Draft text and attachments for the next message. */
    @managed readonly composerModel: ChatComposerModel;

    //-----------------------
    // Observable State
    //-----------------------
    /**
     * Identifies the conversation to the backend. A new id is generated by `clear`, and by
     * `loadMessages` unless it is given one. In server mode, the first run of a new thread may
     * report the server's id for it on `RUN_STARTED`, which replaces this one, once. Set only by
     * the chat. (observable)
     */
    get threadId(): string {
        return this._threadId;
    }

    /** Conversation history, oldest first. Replaced, never mutated, on change. (observable) */
    @observableRef accessor messages: ChatMessage[] = [];

    /**
     * Options for the next turn that the user picks in the UI, such as a document scope, an agent
     * profile or tool toggles. `sendAsync` records a copy on the user message, as
     * `metadata.runOptions`, and every request of the turn carries that copy, so a change while a
     * turn runs never reaches it. A retry, regenerate or edit re-runs with the copy recorded on
     * its user message. Replace the value to change it. (bindable)
     */
    @bindableRef accessor runOptions: PlainObject;

    /**
     * The agent's shared state: a JSON value that the agent and the app both read and write, such
     * as an agent's to-do list or the status of its sub-agents. An empty object until either sets
     * it.
     *
     * The agent changes it as a turn runs. An AG-UI `STATE_SNAPSHOT` event replaces it, and a
     * `STATE_DELTA` event patches it. The app changes it with {@link setAgentState}, only while no
     * turn runs, and with the config's `prepareAgentState`, before each request. Every request
     * carries the state as it then stands, as `ChatRunRequest.agentState`, which `AgUiCodec`
     * sends as the run's `state`.
     *
     * Replaced, never mutated, on change, so a component that reads it renders again. A change
     * that leaves it equal keeps the value held. Never null: the chat holds an empty object for
     * a null state, from the app or from an agent's snapshot. `clear` and `loadMessages` reset it
     * to an empty object, as the chat does not store it. (observable)
     */
    get agentState(): any {
        return this._agentState;
    }

    /**
     * True if the user may edit a sent message and re-run from it. While false, the message views
     * hide Edit, Edit Prompt and Edit Question, and `editMessageAsync` does nothing. (bindable)
     */
    @bindable accessor allowEdit: boolean = true;

    /**
     * True if the user may replace the last reply with a new one. While false, the message views
     * hide Regenerate, and `regenerateAsync` does nothing. (bindable)
     */
    @bindable accessor allowRegenerate: boolean = true;

    /**
     * True if the user may resend a failed turn. While false, the composer offers no Try Again and
     * never retries on its own, and `retryAsync` does nothing. A failure that the server may still
     * be running offers Refresh Status, where the chat can refresh. (bindable)
     */
    @bindable accessor allowRetry: boolean = true;

    /** State of the conversation. (observable) */
    @observable accessor status: ChatStatus = 'ready';

    /**
     * Epoch millis of the last data from the server for the step in flight - an event, or any
     * record the transport read, heartbeats included - or null while no step is in flight. Set
     * when a step's request goes out, then updated to the nearest second as data arrives, so
     * that it changes at most once a second. Read it with `getChatReplyStatus()` to show a reply
     * as stalled after {@link stallAfterMs}. (observable)
     */
    get lastActivityAt(): number {
        return this._lastActivityAt;
    }

    /**
     * Error from the last turn, or null. A {@link ChatRunError} for an error the run reported, else
     * the error thrown - such as a Hoist `FetchException`. (observable)
     */
    @observableRef accessor lastError: Error = null;

    /** True while a turn is in progress. A turn paused for the user is not busy. */
    @computed
    get isBusy(): boolean {
        return this.status === 'submitted' || this.status === 'streaming';
    }

    /**
     * True if a message sent now with {@link ChatSendSpec.stopAndSend} stops the reply in progress
     * and goes at once. In server mode, false until the server reports the running turn, with
     * `RUN_STARTED`, so that it never misses the message the turn answers. In client mode, false
     * until the turn's request has gone out, as each request sends every message again.
     */
    @computed
    get canStopAndSend(): boolean {
        return this.sendWhileBusy === 'stopAndSend' && this.isBusy && this.isTurnReceived;
    }

    /**
     * Why sending must wait - from the `sendBlocker` or a blocker added with
     * {@link addSendBlocker} - or null if the user may send.
     */
    @computed
    get sendBlockedReason(): string {
        for (const blocker of this.sendBlockers) {
            const reason = blocker();
            if (reason) return reason;
        }
        return null;
    }

    /** True if the conversation has no messages. */
    @computed
    get isEmpty(): boolean {
        return isEmpty(this.messages);
    }

    /** The most recent message, or null. */
    @computed
    get lastMessage(): ChatMessage {
        return this.messages[this.messages.length - 1] ?? null;
    }

    /**
     * Id of the message that awaits or receives content, or null. Changes only as a turn starts
     * or ends, so an observer of it does not re-render as the reply streams.
     */
    @computed
    get streamingMessageId(): string {
        return findLast(this.messages, it => it.isStreaming)?.id ?? null;
    }

    /**
     * Tool calls the paused turn is waiting on - calls to approve or deny, and calls to
     * interactive tools awaiting their result. Empty unless a turn is paused.
     */
    @computed
    get waitingToolCalls(): ChatToolCallPart[] {
        const {lastMessage} = this;
        // A detached reply's open calls wait on the server, not the user.
        if (this.isBusy || !lastMessage?.isAssistant || isDetachedReply(lastMessage)) return [];
        const isPausedOnInterrupts = !!this.pausedInterruptSet;
        return lastMessage.toolCalls.filter(
            it =>
                this.isWaitingToolCall(it) ||
                (isPausedOnInterrupts && it.awaitsResume && it.state === 'approval-requested')
        );
    }

    /**
     * True if a turn is paused, waiting for the user to answer its tool calls or a server
     * agent's interrupts.
     */
    @computed
    get isAwaitingUser(): boolean {
        return !isEmpty(this.waitingToolCalls) || !!this.pausedInterruptSet;
    }

    /**
     * The interrupts the paused reply holds - questions, or requests to run a server tool, that a
     * server agent raised by ending its run with AG-UI's `interrupt` outcome. Answered or not,
     * until the user submits them. Empty unless a turn is paused on them. See
     * {@link ChatInterrupt}.
     */
    @computed
    get pendingInterrupts(): ChatInterrupt[] {
        return this.pausedInterruptSet?.interrupts ?? [];
    }

    /**
     * The pending interrupts with no response yet and not past their `expiresAt` - see
     * {@link pendingInterrupts}. The user can submit once this is empty.
     */
    get openInterrupts(): ChatInterrupt[] {
        return this.pendingInterrupts.filter(it => it.response == null && !isExpired(it));
    }

    /**
     * True if the app may change the agent's shared state now, with {@link setAgentState}: no
     * turn runs, in the chat or on the server. A turn paused for the user is not running.
     */
    @computed
    get canSetAgentState(): boolean {
        return !this.isBusy && !this.isRunningOnServer;
    }

    /** Tool calls waiting for the user to approve or deny them - a subset of `waitingToolCalls`. */
    @computed
    get pendingApprovals(): ChatToolCallPart[] {
        return this.waitingToolCalls.filter(it => it.state === 'approval-requested');
    }

    /** True if the chat can submit feedback - from `feedback.submitAsync`, or the thread layer. */
    @computed
    get canSubmitFeedback(): boolean {
        return !!(this.feedback.submitAsync ?? this.feedbackSubmitter);
    }

    /**
     * True if the chat can reload its thread to learn how a run ended - once a thread layer
     * supplies a refresher, with {@link setStatusRefresher}. The composer's status region then
     * offers Refresh Status for a run the kit lost sight of.
     */
    @computed
    get canRefreshStatus(): boolean {
        return !!this.statusRefresher;
    }

    /**
     * True while the thread layer refreshes the status on its own - see
     * {@link setStatusRefresher}. The composer's status region then offers no Refresh Status for a
     * turn the chat does not follow.
     */
    @computed
    get isStatusRefreshAutomatic(): boolean {
        return !!this.statusRefresherOpts?.isAutomatic?.();
    }

    /**
     * True if the thread layer reports a turn that runs on the server while the chat does not
     * follow it, as after a page reload - see {@link setStatusRefresher}. Sends then wait, and an
     * empty chat shows that the reply is on its way rather than the empty state.
     */
    @computed
    get isRunningOnServer(): boolean {
        return !this.isBusy && !!this.statusRefresherOpts?.isRunningOnServer?.();
    }

    /**
     * Why the last feedback on a message failed to save, by message id - for the feedback form to
     * show inline. A message's entry clears when its feedback is submitted again. (observable)
     */
    @observableRef accessor feedbackErrors: Record<string, Error> = {};

    /**
     * Feedback comments typed and not yet sent, by message id, so that an open feedback form
     * keeps its comment when the message list draws again. A draft goes once its comment is sent,
     * when its message goes, and when the chat clears or loads a thread. (observable)
     */
    @observableRef accessor feedbackDrafts: Record<string, ChatFeedbackDraft> = {};

    /**
     * Names of the tools the user allowed for the rest of the conversation, from an approval card -
     * see {@link ChatToolSpec.canAllowForConversation}. Their calls run with no approval. Empties
     * when the chat clears or loads another thread. A reload of the same thread keeps them.
     * (observable)
     */
    @observableRef accessor allowedTools: string[] = [];

    constructor(config: ChatModelConfig) {
        super();
        const {
            transport,
            tools: appTools = [],
            getToolSpec = null,
            catalog = null,
            dataSource = null,
            contextProviders = [],
            maxSteps = 10,
            initialMessages = [],
            threadId,
            historyMode = 'client',
            runOptions = null,
            agentState = null,
            prepareAgentState = null,
            textTransform = null,
            feedback,
            stallAfterMs,
            track = false,
            composer,
            dataRenderers = {},
            textRenderer = null,
            getCopyText = null,
            activities = [],
            sendBlocker,
            sendWhileBusy = 'wait',
            allowEdit = true,
            allowRegenerate = true,
            allowRetry = true,
            onTurnComplete,
            onTurnPause
        } = config;
        throwIf(!transport, 'ChatModel requires a transport.');
        throwIf(!(maxSteps >= 1), 'ChatModel maxSteps must be at least 1.');
        throwIf(
            historyMode !== 'client' && historyMode !== 'server',
            `ChatModel historyMode must be 'client' or 'server' - got '${historyMode}'.`
        );
        throwIf(
            sendWhileBusy !== 'wait' && sendWhileBusy !== 'stopAndSend',
            `ChatModel sendWhileBusy must be 'wait' or 'stopAndSend' - got '${sendWhileBusy}'.`
        );
        // Catalog tools that the app also listed, by identity, are added once.
        const catalogTools = getCatalogTools(catalog, historyMode).filter(
                it => !appTools.includes(it)
            ),
            clashes = intersection(
                appTools.map(it => it.name),
                catalogTools.map(it => it.name)
            ),
            tools = [...appTools, ...catalogTools];
        throwIf(
            !isEmpty(clashes),
            `ChatModel tools ${clashes.join(', ')} have the names of catalog tools. Rename them, ` +
                'or leave catalog tools out of the tools config - the chat adds them.'
        );
        const dupeNames = keys(pickBy(countBy(tools, 'name'), count => count > 1));
        throwIf(
            !isEmpty(dupeNames),
            `ChatModel tool names must be unique - found ${dupeNames.join(', ')} more than once.`
        );
        const dupeTypes = keys(pickBy(countBy(activities, 'dataType'), count => count > 1));
        throwIf(
            !isEmpty(dupeTypes),
            `ChatModel activity types must be unique - found ${dupeTypes.join(', ')} more than once.`
        );

        this.transport = transport;
        this.tools = tools;
        this.toolSpecFn = getToolSpec;
        this.catalog = catalog;
        this.artifacts = new ChatArtifactRegistry({dataSource});
        this.contextProviders = contextProviders;
        this.maxSteps = maxSteps;
        this.historyMode = historyMode;
        this.feedback = {
            allowComment: true,
            requireComment: false,
            clearable: true,
            allowChange: true,
            maxCommentLength: 1000,
            ...feedback
        };
        this.stallAfterMs = stallAfterMs ?? ChatKit.defaults.stallAfterMs;
        this._threadId = threadId ?? genChatId();
        // An id given with history is the backend's. A new thread's may yet be replaced by it.
        this.isThreadIdProvisional = threadId == null || !hasHistory(initialMessages);
        this.runOptions = runOptions;
        this._agentState = toAgentState(agentState);
        this.agentStatePreparer = prepareAgentState;
        this.textTransform = textTransform;
        this.trackOptions = track === true ? {} : track || null;
        this.dataRenderers = {...catalog?.createDataRenderers(), ...dataRenderers};
        this.textRenderer = textRenderer;
        this.getCopyText = getCopyText;
        this.activities = activities;
        this.sendBlockers = sendBlocker ? [sendBlocker] : [];
        this.sendWhileBusy = sendWhileBusy;
        this.allowEdit = allowEdit;
        this.allowRegenerate = allowRegenerate;
        this.allowRetry = allowRetry;
        this.onTurnComplete = onTurnComplete;
        this.onTurnPause = onTurnPause;
        this.modelTools = tools.filter(
            it => it.sendToModel ?? (it.execute != null || !!it.interactive)
        );
        this.setRestoredMessages(initialMessages);
        this.addArtifactsOf(this.messages);
        tools.forEach(it => {
            if (it.interactive && !it.execute && !it.renderer) {
                this.logWarn(
                    `Interactive tool '${it.name}' has no renderer. The default tool call card ` +
                        'cannot answer it, so its calls wait with no way for the user to resume.'
                );
            }
        });
        this.composerModel = new ChatComposerModel({...composer, host: this});
    }

    override destroy() {
        const {turn} = this;
        if (turn) {
            turn.abortController.abort(new ChatAbortError('destroy'));
            clearTimeout(turn.flushTimer);
            this.turn = null;
        }
        super.destroy();
    }

    //------------------
    // Actions
    //------------------
    /**
     * Send a user message and stream the reply, running any client tools the model calls.
     * Defaults to the composer's draft, which is then cleared. Does nothing while the
     * `sendBlocker` gives a reason to wait, or if there is no text or file to send. Does nothing
     * while busy either, unless the send may stop the reply - see {@link ChatSendSpec.stopAndSend}
     * and {@link canStopAndSend}.
     *
     * Tool calls left waiting for the user by the previous turn - including one restored with
     * `loadMessages` - are closed, approvals as denied, so that the history stays valid for the
     * model.
     *
     * @returns a promise that resolves when the turn ends or pauses, however it ends.
     */
    async sendAsync(input?: string | ChatSendSpec): Promise<void> {
        const isStopping = this.isTurnRunning;
        if (this.isChangingTurn || (isStopping && !(this.canStopAndSend && isStopAndSend(input)))) {
            this.logDebug('Send ignored - a turn is already in progress.');
            return;
        }
        if (this.sendBlockedReason) {
            this.logDebug('Send ignored - blocked.', this.sendBlockedReason);
            return;
        }

        const {composerModel} = this,
            fromComposer = input == null,
            spec: ChatSendSpec = fromComposer
                ? {text: composerModel.text, files: composerModel.attachments}
                : isString(input)
                  ? {text: input}
                  : input,
            text = spec.text?.trim(),
            parts: ChatPart[] = [...(spec.files ?? [])];

        if (text) parts.push(createTextPart(text));
        if (isEmpty(parts)) return;

        const runOptions = cloneDeep(this.runOptions),
            unsent = this.getReturnedMessage(),
            metadata = {
                ...getInheritedMetadata(unsent, text, spec.files),
                ...spec.metadata,
                ...(runOptions != null ? {runOptions} : {}),
                ...(isStopping ? {stopAndSend: true} : {})
            },
            message = new ChatMessage({role: 'user', parts, metadata}),
            // One action, so that the chat never reads as idle between the two turns.
            turn = runInAction(() => {
                if (isStopping) this.stopForNextTurn();
                return this.startTurn(
                    'submit',
                    () => {
                        if (fromComposer) composerModel.clear();
                        // This message takes the place of one that went back to the composer.
                        const history = unsent ? this.messages.slice(0, -2) : this.messages;
                        return [...history, message];
                    },
                    null
                );
            });
        await this.runTurnAsync(turn, false);
    }

    /**
     * Stop the current turn, running or paused. Content received so far is kept, with status
     * 'aborted'. If a step is in flight, the chat also asks the transport to cancel the run - see
     * {@link ChatTransport.cancelAsync}.
     */
    stop() {
        this.abortTurn('stop');
    }

    /**
     * Stop following the current turn, without cancelling it. The message is kept as 'aborted',
     * as with `stop`. In server mode, a turn with a step in flight is marked `metadata.detached`,
     * as the server finishes it on its own, and a reload of the thread later shows its answer. Its
     * unfinished tool calls and sub-agents stay open, where a stop closes them as cancelled.
     */
    detach() {
        this.abortTurn('detach');
    }

    /**
     * Re-run the last user message, replacing everything after it - typically the reply that
     * failed. Does nothing while busy, while a send blocker gives a reason to wait, or while
     * {@link allowRetry} is false. See `onTurnComplete` for a turn this closes.
     */
    async retryAsync(): Promise<void> {
        if (this.isTurnRunning || this.isChangingTurn || this.sendBlockedReason) return;
        if (!this.allowRetry) {
            this.logWarn('Retry ignored - this chat does not allow it.');
            return;
        }

        const {messages} = this,
            idx = findLastIndex(messages, it => it.isUser);
        if (idx === -1) return;
        const replaced = messages.slice(idx + 1).find(it => it.isAssistant);
        await this.runNewTurnAsync(
            'retry',
            () => this.messages.slice(0, idx + 1),
            replaced?.id ?? null
        );
    }

    /**
     * Replace an assistant reply with a new one, discarding any later messages. Ignored while
     * busy, while a send blocker gives a reason to wait, while {@link allowRegenerate} is false,
     * and for a reply with no user message before it, such as a greeting.
     *
     * @param messageId - default the last assistant message.
     */
    async regenerateAsync(messageId?: string): Promise<void> {
        if (this.isTurnRunning || this.isChangingTurn || this.sendBlockedReason) return;
        if (!this.allowRegenerate) {
            this.logWarn('Regenerate ignored - this chat does not allow it.');
            return;
        }

        const {messages} = this,
            idx = findLastIndex(messages, it =>
                messageId != null ? it.id === messageId : it.isAssistant
            );
        if (!messages[idx]?.isAssistant) {
            this.logWarn('Regenerate ignored - no such assistant message.', messageId);
            return;
        }
        if (!messages.slice(0, idx).some(it => it.isUser)) {
            this.logDebug('Regenerate ignored - no user message before the reply.');
            return;
        }
        await this.runNewTurnAsync(
            'regenerate',
            () => this.messages.slice(0, idx),
            messages[idx].id
        );
    }

    /**
     * Change the text of a user message and re-run from it, discarding later messages. Files
     * attached to the message are kept. Ignored while busy, while a send blocker gives a reason
     * to wait, and while {@link allowEdit} is false.
     */
    async editMessageAsync(messageId: string, text: string): Promise<void> {
        if (this.isTurnRunning || this.isChangingTurn || this.sendBlockedReason) return;
        if (!this.allowEdit) {
            this.logWarn('Edit ignored - this chat does not allow it.');
            return;
        }

        const idx = findLastIndex(this.messages, it => it.id === messageId),
            message = this.messages[idx];
        if (!message?.isUser) {
            this.logWarn('Edit ignored - no such user message.', messageId);
            return;
        }

        const parts: ChatPart[] = message.parts.filter(it => it.type !== 'text');
        if (text?.trim()) parts.push(createTextPart(text.trim()));
        if (isEmpty(parts)) return;
        await this.runNewTurnAsync('edit', () => [
            ...this.messages.slice(0, idx),
            message.withChanges({parts})
        ]);
    }

    /**
     * Approve a tool call that is waiting for approval. The turn continues - running the tool -
     * once no other call is waiting. For a server call that an interrupt asks to run, it answers
     * the interrupt, in the shape its `responseSchema` asks for. The run resumes at once if that
     * interrupt is the only one. For a call that does not wait for approval, it logs a warning and
     * does nothing.
     *
     * @param reason - the user's words with the approval, recorded on the call as
     *      `approvalReason`.
     * @param opts.forConversation - true to also allow the call's tool for the rest of the
     *      conversation, if its spec sets {@link ChatToolSpec.canAllowForConversation}. Other calls
     *      of the tool that wait for approval in the same step are approved too. Ignored for a
     *      server call, and for a tool that does not opt in, whose call is approved alone.
     */
    async approveToolCallAsync(
        toolCallId: string,
        reason?: string,
        opts?: {forConversation?: boolean}
    ): Promise<void> {
        if (this.isServerApproval(toolCallId)) {
            return this.respondToApprovalAsync(toolCallId, true, reason);
        }
        const turn = this.getPausedTurn(toolCallId, it => it.state === 'approval-requested');
        if (!turn) return;

        const toolName = this.lastMessage.toolCalls.find(it => it.id === toolCallId)?.toolName,
            allowTool =
                opts?.forConversation && !!this.getOwnToolSpec(toolName)?.canAllowForConversation;
        if (allowTool) this.allowTool(toolName);

        this.lastMessage.toolCalls.forEach(call => {
            const isTarget = call.id === toolCallId;
            if (!isTarget && !(allowTool && call.toolName === toolName)) return;
            // A server call is the server's to approve, through its interrupt.
            if (call.state !== 'approval-requested' || call.awaitsResume) return;
            turn.approvedIds.add(call.id);
            this.updateToolCall(turn, call.id, {
                state: 'input-available',
                ...(isTarget && reason?.trim() ? {approvalReason: reason.trim()} : {})
            });
        });
        await this.resumeTurnAsync(turn);
    }

    /**
     * Forget the tools the user allowed for the rest of the conversation - see
     * {@link allowedTools}. Their calls ask for approval again.
     *
     * @param toolName - the one tool to forget. Default all.
     */
    @action
    resetAllowedTools(toolName?: string) {
        this.allowedTools = toolName ? without(this.allowedTools, toolName) : [];
    }

    /**
     * Deny a tool call that is waiting for approval. The model is told of the denial, with the
     * given reason, once no other call is waiting. For a server call that an interrupt asks to
     * run, it answers the interrupt, as for {@link approveToolCallAsync}. For a call that does not
     * wait for approval, it logs a warning and does nothing.
     */
    async denyToolCallAsync(toolCallId: string, reason?: string): Promise<void> {
        if (this.isServerApproval(toolCallId)) {
            return this.respondToApprovalAsync(toolCallId, false, reason);
        }
        const turn = this.getPausedTurn(toolCallId, it => it.state === 'approval-requested');
        if (!turn) return;

        this.updateToolCall(turn, toolCallId, {
            state: 'output-denied',
            errorText: reason ?? 'The user denied this tool call.'
        });
        await this.resumeTurnAsync(turn);
    }

    /**
     * Provide the result of a call to an interactive tool - one the user answers through its
     * renderer, declared with {@link ChatToolSpec.interactive}. The turn continues once no other
     * call is waiting. For a call that does not wait for a result, it logs a warning and does
     * nothing.
     */
    async addToolOutputAsync(toolCallId: string, output: any): Promise<void> {
        const turn = this.getPausedTurn(
            toolCallId,
            it => it.state === 'input-available' && this.isInteractive(it)
        );
        if (!turn) return;

        this.updateToolCall(turn, toolCallId, {state: 'output-available', output});
        await this.resumeTurnAsync(turn);
    }

    /**
     * Answer an interrupt of the paused reply - see {@link pendingInterrupts}. Call it again to
     * change the answer. The run resumes on {@link submitInterruptsAsync}. Never blocked by a
     * `sendBlocker`.
     *
     * @param payload - the answer, in the shape of the interrupt's `responseSchema`. Omit it for
     *      a question the user answered with nothing.
     */
    answerInterrupt(interruptId: string, payload?: unknown) {
        this.respondToInterrupt(interruptId, {
            status: 'resolved',
            ...(payload !== undefined ? {payload} : {})
        });
    }

    /**
     * Decline an interrupt of the paused reply, which tells the agent the user abandoned it. Call
     * {@link answerInterrupt} to change it back. Never blocked by a `sendBlocker`.
     */
    declineInterrupt(interruptId: string) {
        this.respondToInterrupt(interruptId, {status: 'cancelled'});
    }

    /**
     * Send the responses to the paused reply's interrupts, and resume its run - once every one
     * has a response, or has expired, and no client tool call waits. An expired interrupt goes as
     * declined. Never blocked by a `sendBlocker`.
     */
    async submitInterruptsAsync(): Promise<void> {
        const set = this.pausedInterruptSet,
            turn = set && hasAllResponses(set) ? this.getOrRestoreTurn() : null;
        if (!turn || this.hasWaitingToolCalls(turn)) {
            this.logWarn('Interrupts not submitted - the user still has to answer.');
            return;
        }
        this.setInterruptSet({...set, isSubmitted: true});
        await this.resumeTurnAsync(turn);
    }

    /**
     * Rate an assistant message, or clear its rating. The rating shows at once, as
     * `metadata.feedback`, and is then sent through `feedback.submitAsync`, or else the thread
     * layer's submitter. If the submit fails, the rating reverts - unless the user has rated the
     * message again since - and {@link feedbackErrors} records the error for the feedback form to
     * show. History restores a rating from the same key. Throws for a message that
     * `feedback.canRate` turns down.
     *
     * @param rating - the rating, or null to clear it.
     * @param comment - the user's comment. Required for a thumbs down if
     *      `feedback.requireComment` is set. A sent comment removes the message's draft.
     * @returns a promise that resolves once the submit ends, whether or not it succeeded.
     */
    async submitFeedbackAsync(
        messageId: string,
        rating: ChatFeedbackRating,
        comment?: string
    ): Promise<void> {
        const message = this.getMessage(messageId);
        if (!message?.isAssistant) {
            this.logWarn('Feedback ignored - no such assistant message.', messageId);
            return;
        }

        const submitAsync = this.feedback.submitAsync ?? this.feedbackSubmitter,
            {canRate, requireComment, allowComment, clearable, allowChange} = this.feedback,
            prior: ChatFeedback = message.metadata.feedback ?? null;
        comment = comment?.trim() || null;
        throwIf(
            !submitAsync,
            'ChatModel cannot submit feedback - configure feedback.submitAsync, or use the chat ' +
                'in a thread layer that supplies a submitter.'
        );
        throwIf(
            canRate && !canRate(message),
            'This message takes no feedback - see feedback.canRate.'
        );
        throwIf(
            rating === 'negative' && allowComment && requireComment && !comment,
            `A comment is required with ${rating} feedback.`
        );
        throwIf(!rating && !clearable, 'This chat cannot clear a rating - see feedback.clearable.');
        throwIf(
            !allowChange && prior && rating !== prior.rating,
            'This chat cannot change a saved rating - see feedback.allowChange.'
        );

        const feedback: ChatFeedback = rating ? {rating, ...(comment ? {comment} : {})} : null,
            {threadId} = this,
            spec: ChatFeedbackSpec = {
                threadId,
                messageId,
                serverId: message.metadata.serverId ?? null,
                runId: message.metadata.runId ?? null,
                rating: rating ?? null,
                comment
            };

        // Numbered, so that a failure reverts only if no later submit for the message started.
        const submitNumber = (this.feedbackSubmits.get(messageId) ?? 0) + 1;
        this.feedbackSubmits.set(messageId, submitNumber);
        this.setFeedback(messageId, feedback);
        this.setFeedbackError(messageId, null);
        try {
            await submitAsync(spec, message);
        } catch (e) {
            if (this.feedbackSubmits.get(messageId) === submitNumber) {
                this.setFeedback(messageId, prior);
                this.setFeedbackError(messageId, e);
            }
            XH.handleException(e, {
                message: 'Your feedback was not saved.',
                showAlert: false
            });
            return;
        }
        if (comment) this.setFeedbackDraft(messageId, null);

        this.trackActivity('Feedback submitted', {
            rating: spec.rating,
            hasComment: !!comment,
            threadId,
            messageId,
            serverId: spec.serverId,
            runId: spec.runId,
            historyMode: this.historyMode
        });
    }

    /**
     * Keep the comment typed in a message's feedback form, or remove it with null - see
     * {@link feedbackDrafts}. The feedback form calls this as the user types and as it sends.
     * The kit's form keeps one draft open per chat at a time.
     */
    @action
    setFeedbackDraft(messageId: string, draft: ChatFeedbackDraft) {
        this.feedbackDrafts = withEntry(this.feedbackDrafts, messageId, draft);
    }

    /**
     * Supply the feedback submitter to use when `feedback.submitAsync` is not configured. A
     * thread layer calls this when it creates the chat, with its store's submitter.
     */
    @action
    setFeedbackSubmitter(submitAsync: ChatFeedbackSubmitter) {
        this.feedbackSubmitter = submitAsync;
    }

    /**
     * Add a reason for sending to wait, checked after the configured `sendBlocker`. It blocks
     * sends just as the `sendBlocker` does. A thread layer calls this when it creates the chat,
     * for example to block sends until the thread's history has loaded.
     */
    @action
    addSendBlocker(blocker: () => string) {
        this.sendBlockers = [...this.sendBlockers, blocker];
    }

    /**
     * Supply the function that reloads the thread from the backend, for
     * {@link refreshStatusAsync}. A thread layer calls this when it creates the chat.
     *
     * @param opts - what the thread layer knows of the thread's runs, read as observable state.
     */
    @action
    setStatusRefresher(refreshAsync: () => Promise<void>, opts: ChatStatusRefresherOptions = {}) {
        this.statusRefresher = refreshAsync;
        this.statusRefresherOpts = opts;
    }

    /**
     * Reload the thread, to learn how a run ended that the chat lost sight of - one that stalled,
     * dropped, or was left running on the server. Calls the refresher of
     * {@link setStatusRefresher}, and does nothing without one.
     */
    async refreshStatusAsync(): Promise<void> {
        await this.statusRefresher?.();
    }

    /**
     * Replace the agent's shared state - see {@link agentState}. The next request carries the new
     * state, and the agent's later changes apply to it.
     *
     * Works only while no turn runs, so that the agent and the app never write the state at the
     * same time. A turn paused for the user is not running. While a turn runs, the call logs a
     * warning and does nothing, so read {@link canSetAgentState} first. That holds for a client
     * tool's `execute` too, which runs within its turn, and for a turn that runs on the server
     * while the chat does not follow it - see {@link isRunningOnServer}. Such a turn blocks
     * sends, and the reload that follows it would discard the change.
     *
     * @param state - a JSON value. The chat holds a plain copy of it, so a MobX observable or a
     *      later change to the value given never reaches the state. Null resets the state to an
     *      empty object. Throws for a value with no JSON form, such as a function.
     */
    @action
    setAgentState(state: any) {
        if (this.isTurnRunning || this.isRunningOnServer) {
            this.logWarn(
                this.isTurnRunning
                    ? 'Agent state not set - a turn is in progress.'
                    : 'Agent state not set - a turn runs on the server.'
            );
            return;
        }
        this.applyAgentState(toAgentState(state));
    }

    /**
     * Remove all messages and start a new thread, with an empty {@link agentState}. Stops any
     * turn in progress.
     */
    clear() {
        this.replaceThread([], null, 'clear', null);
    }

    /**
     * Replace the conversation with the given messages, as a new thread. Stops any turn in
     * progress.
     *
     * Messages saved while in progress are closed, so the conversation can continue: a message
     * that was pending or streaming becomes 'aborted', with its unfinished tool calls failed. A
     * paused turn at the end of the history stays paused, so the user can still answer its tool
     * calls - or send a new message, which closes them. A paused turn earlier in the history is
     * closed. So is a detached reply - see {@link detach} - except at the end of the history,
     * where its unfinished tool calls and sub-agents stay open.
     *
     * In server mode, a turn still running on the server is detached rather than cancelled - see
     * {@link detach}.
     *
     * The load resets {@link agentState} to an empty object, and so discards a change the app
     * made that no request carried. To restore the state the backend holds for the thread, pass
     * it as `opts.agentState`.
     *
     * @param threadId - id of the loaded conversation, to send to the backend. Default a new id.
     * @param opts.agentState - the agent's shared state for the loaded thread. Default an empty
     *      object.
     */
    loadMessages(specs: ChatMessageSpec[], threadId?: string, opts: ChatLoadOptions = {}) {
        this.replaceThread(specs, threadId, 'load', opts.agentState);
    }

    /** The conversation as plain objects, for storage. */
    getMessageSpecs(): ChatMessageSpec[] {
        return this.messages.map(it => it.toSpec());
    }

    /** A message in the conversation, by id, or null. Reads the observable `messages`. */
    getMessage(id: string): ChatMessage {
        return findLast(this.messages, it => it.id === id) ?? null;
    }

    /**
     * The spec for a tool, by name, or null: the one in `tools`, else the display spec that the
     * config's `getToolSpec` returns for it. Only a spec in `tools` runs or answers a call.
     */
    getToolSpec(name: string): ChatToolSpec {
        return this.getOwnToolSpec(name) ?? this.resolveToolSpec(name);
    }

    /** The spec for a type of data part, by `dataType`, or null. */
    getActivitySpec(dataType: string): ChatActivitySpec {
        return this.activities.find(it => it.dataType === dataType) ?? null;
    }

    //------------------
    // Implementation
    //------------------
    private readonly onTurnComplete: (message: ChatMessage) => void;
    private readonly onTurnPause: (message: ChatMessage) => void;

    /** The interrupts the next request must cover - see `openInterrupts`. */
    @observableRef private accessor interruptSet: InterruptSet = null;
    private readonly modelTools: ChatToolSpec[];
    private readonly textTransform: ChatTextTransform;
    private readonly agentStatePreparer: ChatModelConfig['prepareAgentState'];
    private readonly toolSpecFn: (name: string) => ChatToolSpec;
    /** Display specs from `toolSpecFn`, by tool name, null for none. */
    private readonly resolvedToolSpecs = new Map<string, ChatToolSpec>();
    private readonly trackOptions: ChatTrackOptions;

    @observable private accessor _threadId: string;
    @observableRef private accessor _agentState: any = {};
    @observable private accessor _lastActivityAt: number = null;
    @observableRef private accessor feedbackSubmitter: ChatFeedbackSubmitter = null;
    @observableRef private accessor sendBlockers: Array<() => string>;
    @observableRef private accessor statusRefresher: () => Promise<void> = null;
    @observableRef private accessor statusRefresherOpts: ChatStatusRefresherOptions = null;

    // The latest feedback submit for each message, by count - see `submitFeedbackAsync`.
    private readonly feedbackSubmits = new Map<string, number>();

    // True until the first run of a new thread, whose server may report its own id for it.
    private isThreadIdProvisional: boolean;

    // Current turn - running or paused. Not observable, so it can guard against a second send in
    // the same tick, before any MobX state could change.
    private turn: ChatTurn = null;

    // The last message that went back to the composer - see returnUnsent().
    private returnedMessageId: string = null;

    // True once a send can stop the running turn and lose no message - see canStopAndSend.
    @observable private accessor isTurnReceived = false;

    // True while a turn stops for the one that takes its place.
    private isChangingTurn = false;

    private get isTurnRunning(): boolean {
        return !!this.turn?.isRunning;
    }

    private isCurrent(turn: ChatTurn): boolean {
        return this.turn === turn;
    }

    /** The interrupt set, while the reply that holds it is paused on it. */
    @computed
    private get pausedInterruptSet(): InterruptSet {
        const {interruptSet: set, lastMessage} = this;
        return set &&
            !set.isSubmitted &&
            !this.isBusy &&
            lastMessage?.id === set.messageId &&
            lastMessage.status === 'paused'
            ? set
            : null;
    }

    /** Record a response on the interrupt set, and on the reply that holds it. */
    private respondToInterrupt(interruptId: string, response: ChatInterruptResponse) {
        const set = this.isTurnRunning ? null : this.pausedInterruptSet,
            interrupt = set?.interrupts.find(it => it.id === interruptId);
        if (!interrupt || isExpired(interrupt)) {
            this.logWarn(`Response ignored - interrupt '${interruptId}' is not open.`);
            return;
        }
        this.setInterruptSet(withResponse(set, interruptId, response));
    }

    @action
    private setInterruptSet(set: InterruptSet) {
        const previous = this.interruptSet,
            message = this.getMessage(set?.messageId ?? previous?.messageId);
        this.interruptSet = set;
        if (message && set) this.replaceMessage(writeInterrupts(message, set));
    }

    @action
    private allowTool(toolName: string) {
        if (!this.allowedTools.includes(toolName)) {
            this.allowedTools = [...this.allowedTools, toolName];
        }
    }

    /** True if the user allowed the tool for the conversation, and its spec still lets them. */
    private isToolAllowed(spec: ChatToolSpec): boolean {
        return !!spec.canAllowForConversation && this.allowedTools.includes(spec.name);
    }

    /** True if a call is a server call that an interrupt asks the user to approve. */
    private isServerApproval(toolCallId: string): boolean {
        return !!this.lastMessage?.toolCalls.find(it => it.id === toolCallId)?.awaitsResume;
    }

    /** Approve or deny a server call, answering the interrupt that asks to run it. */
    private async respondToApprovalAsync(toolCallId: string, isApproved: boolean, reason: string) {
        const set = this.isTurnRunning ? null : this.pausedInterruptSet,
            interrupt = set?.interrupts.find(it => it.toolCallId === toolCallId),
            {lastMessage} = this,
            call = lastMessage.toolCalls.find(it => it.id === toolCallId);
        if (!interrupt || call.state !== 'approval-requested' || isExpired(interrupt)) {
            this.logWarn(`Tool call ignored - '${toolCallId}' is not waiting for the user.`);
            return;
        }

        const note = reason?.trim() || null,
            payload = getApprovalPayload(interrupt.responseSchema, isApproved, note);
        this.updateMessagePart<ChatToolCallPart>(
            lastMessage,
            toolCallId,
            isApproved
                ? {state: 'input-available', ...(note ? {approvalReason: note} : {})}
                : {
                      state: 'output-denied',
                      errorText: note ?? 'The user denied this tool call.',
                      endedAt: getEndTime(
                          lastMessage.toolCalls.find(it => it.id === toolCallId)?.startedAt
                      )
                  }
        );
        this.answerInterrupt(interrupt.id, payload);
        if (set.interrupts.length === 1) await this.submitInterruptsAsync();
    }

    /**
     * After a step's run finishes: a resume it carried is delivered, and an interrupt outcome
     * opens a new set. Any other outcome clears the set.
     */
    @action
    private noteRunOutcome(turn: ChatTurn, request: ChatRunRequest) {
        const {reducer} = turn;
        if (!reducer.isRunFinished) return;

        const previous = this.interruptSet;
        if (previous && !isEmpty(request.resume)) this.setInterruptSet(markDelivered(previous));

        const {outcome} = reducer;
        if (outcome?.type !== 'interrupt') {
            this.interruptSet = null;
            return;
        }
        if (!this.transport.supportsInterrupts) {
            this.interruptSet = null;
            this.updateTurnMessage(turn, message =>
                message.withChanges({
                    status: 'error',
                    error: 'The agent asked a question this chat cannot answer.',
                    metadata: {...message.metadata, errorCode: 'unsupported-interrupt'}
                })
            );
            return;
        }

        // A run that failed after its interrupts shows no answer panels. Its set still goes out
        // declined, on the next request.
        const message = this.getTurnMessage(turn);
        if (message.status !== 'error') {
            this.updateTurnMessage(turn, it =>
                this.withServerCalls(it, turn.step, outcome.interrupts)
            );
        }
        this.interruptSet = createInterruptSet(this.getTurnMessage(turn), reducer.finishedRunId);
    }

    /**
     * A reply with the calls an interrupted step left open that the chat cannot run - those that
     * name no tool of the chat - marked as the server's. One that an interrupt asks to approve
     * waits for the user. Calls already marked are left as they are.
     */
    private withServerCalls(
        message: ChatMessage,
        step: number,
        interrupts: Interrupt[]
    ): ChatMessage {
        let ret = message;
        message.toolCalls.forEach(call => {
            if (call.step !== step || call.providerExecuted || isToolCallFinal(call)) return;
            if (this.getOwnToolSpec(call.toolName)) return;

            const approval = interrupts.find(
                it => it.toolCallId === call.id && isApprovalSchema(it.responseSchema)
            );
            ret = updatePart<ChatToolCallPart>(ret, call.id, {
                providerExecuted: true,
                awaitsResume: true,
                ...(approval ? {state: 'approval-requested'} : {})
            });
        });
        return ret;
    }

    private isInteractive(call: ChatToolCallPart): boolean {
        const spec = this.getOwnToolSpec(call.toolName);
        return !!spec?.interactive && !spec.execute;
    }

    /** True for a call that a paused turn waits on - for approval, or for the user's result. */
    private isWaitingToolCall(call: ChatToolCallPart): boolean {
        return (
            !call.providerExecuted &&
            (call.state === 'approval-requested' ||
                (call.state === 'input-available' && this.isInteractive(call)))
        );
    }

    /**
     * Start a turn on the history built by `getHistory`, run once the previous turn - if paused -
     * is closed.
     */
    private async runNewTurnAsync(
        trigger: ChatRunTrigger,
        getHistory: () => ChatMessage[],
        replacedMessageId: string = null
    ) {
        const turn = this.startTurn(trigger, getHistory, replacedMessageId);
        await this.runTurnAsync(turn, false);
    }

    private async resumeTurnAsync(turn: ChatTurn) {
        if (this.hasWaitingToolCalls(turn)) return;
        await this.runTurnAsync(turn, true);
    }

    /** Run a turn's steps until it ends or pauses. A resumed turn starts with its tool calls. */
    private async runTurnAsync(turn: ChatTurn, isResume: boolean) {
        turn.isRunning = true;
        if (isResume) this.markResumed(turn);

        try {
            if (!isResume) await this.runStepAsync(turn);

            while (this.isCurrent(turn)) {
                const {status, error, metadata} = this.getTurnMessage(turn);
                // An error the backend reported in the stream - or a stream that ended early - is
                // conversation state, shown with Retry, not an exception to report.
                if (status === 'error') {
                    const runError = new ChatRunError(
                        error,
                        metadata.errorCode ?? null,
                        metadata.retryAfterSeconds ?? null
                    );
                    this.logWarn('Turn failed', runError);
                    this.endTurn(turn, 'error', runError);
                    return;
                }

                // A run cancelled on the server ends the turn as a stop does. None of its calls run.
                if (turn.reducer?.outcome?.type === 'cancelled') {
                    this.updateTurnMessage(turn, message =>
                        settleOpenParts(message, SETTLE_REASONS.cancelled, true)
                    );
                    this.endTurn(turn, 'aborted');
                    return;
                }

                const outcome = await this.runToolCallsAsync(turn);
                if (!this.isCurrent(turn)) return;

                // A server agent's interrupts wait for the user, after any client calls ran.
                const set = this.interruptSet,
                    isAwaitingInterrupts = set?.messageId === turn.messageId && !set.isSubmitted;
                if (outcome === 'paused' || isAwaitingInterrupts) {
                    this.pauseTurn(turn);
                    return;
                }
                // Submitted responses still need a step to carry them.
                if (outcome === 'done' && !set?.isSubmitted) {
                    this.endTurn(turn, 'complete');
                    return;
                }
                // A step that carries submitted responses always goes, as AG-UI requires them.
                if (turn.step + 1 >= this.maxSteps && !set?.isSubmitted) {
                    this.logWarn(`Turn ended at the limit of ${this.maxSteps} steps.`);
                    this.updateTurnMessage(turn, message =>
                        message.withChanges({
                            metadata: {...message.metadata, finishReason: 'max-steps'}
                        })
                    );
                    this.endTurn(turn, 'complete');
                    return;
                }

                turn.step++;
                turn.isStepSent = false;
                await this.runStepAsync(turn);
            }
        } catch (e) {
            if (!this.isCurrent(turn)) return;
            // Hoist's handler logs a routine exception - such as a rate limit - quietly, and
            // reports the rest as client errors. The chat shows the error itself.
            if (!isAbortError(e)) XH.handleException(e, {showAlert: false});
            this.endTurn(turn, 'error', e);
        }
    }

    /** Run the context providers for a step, in order, skipping any that return null. */
    private async getContextAsync(request: ChatRunRequest): Promise<ChatRunContext[]> {
        const {contextProviders} = this,
            values = await raceAbort(
                Promise.all(contextProviders.map(it => it.getContext(request))),
                request.signal
            );
        return compact(
            contextProviders.map(({name, description}, idx) =>
                values[idx] != null
                    ? {name, description: description ?? null, value: values[idx]}
                    : null
            )
        );
    }

    /** Make one step - one model call - streaming its events into the turn's message. */
    private async runStepAsync(turn: ChatTurn) {
        // Whether the server may have seen the request. A transport that reports when it sends
        // says so itself, else the request counts as sent.
        let isRequestSent = !this.transport.reportsRequestSent;
        const {step, turnId} = turn,
            isFirstStep = step === 0,
            request: ChatRunRequest = {
                threadId: this.threadId,
                runId: genChatId(),
                historyMode: this.historyMode,
                trigger: isFirstStep ? turn.trigger : 'continue',
                turnId,
                stepIndex: step,
                messages: this.messages,
                newMessages: [this.getMessage(isFirstStep ? turnId : turn.messageId)],
                replacedMessageId: turn.replacedMessageId,
                stoppedRunId: this.getStoppedRunId(turnId),
                runOptions: turn.runOptions,
                catalogVersion: this.catalog?.version ?? null,
                resume: this.interruptSet?.isSubmitted ? buildResume(this.interruptSet) : null,
                agentState: this.agentState,
                tools: this.modelTools,
                context: [],
                signal: turn.abortController.signal,
                onActivity: () => {
                    if (this.isCurrent(turn) && turn.request === request) this.noteActivity();
                },
                onRequestSent: () => {
                    isRequestSent = true;
                    this.noteRequestSent(turn, request);
                }
            };
        // The app's values go into the state first, so that the request carries what the chat
        // then holds, and the step's deltas patch it.
        if (this.agentStatePreparer) {
            const prepared = this.agentStatePreparer(request.agentState, request);
            if (prepared !== undefined) this.applyAgentState(toAgentState(prepared));
            request.agentState = this.agentState;
        }
        if (!isEmpty(this.contextProviders)) {
            request.context = await this.getContextAsync(request);
            if (!this.isCurrent(turn)) return;
        }

        // The step's state events change the state from the one its request carries.
        turn.reducer = new ChatStreamReducer(step, {
            textTransform: this.textTransform,
            agentState: request.agentState
        });
        turn.request = request;
        turn.isStepSent = true;
        if (isRequestSent) this.noteRequestSent(turn, request);
        this.setLastActivityAt(Date.now());

        try {
            // Batch events, so a fast stream re-renders at most once per STREAM_FLUSH_MS.
            for await (const event of this.transport.run(request)) {
                if (!this.isCurrent(turn)) return;
                this.noteActivity();
                turn.pendingEvents.push(event);
                turn.flushTimer ??= setTimeout(() => this.flush(turn), STREAM_FLUSH_MS);
            }
        } catch (e) {
            // In server mode, the request may have reached the server, which can go on to run the
            // turn - unless it never went, or the server refused it.
            if (
                this.historyMode === 'server' &&
                isRequestSent &&
                !isAbortError(e) &&
                !isRefusedRequest(e)
            ) {
                turn.isConnectionLost = true;
            }
            // A run that finished before the stream failed delivered any resume it carried.
            if (this.isCurrent(turn)) {
                this.flush(turn);
                this.noteRunOutcome(turn, request);
            }
            throw e;
        } finally {
            turn.request = null;
            if (this.isCurrent(turn)) this.setLastActivityAt(null);
        }

        if (!this.isCurrent(turn)) return;
        this.flush(turn);
        this.updateTurnMessage(turn, message => turn.reducer.finish(message));
        this.noteRunOutcome(turn, request);
    }

    /**
     * Resolve the client tool calls of the turn's current step: fail calls that nothing will
     * answer, ask for approval where required, then run the rest in order.
     *
     * @returns 'done' if the step made no client tool calls, 'paused' if calls wait on the user,
     *      else 'continue' - the results go back to the model in another step.
     */
    private async runToolCallsAsync(turn: ChatTurn): Promise<'done' | 'paused' | 'continue'> {
        const calls = getClientToolCalls(this.getTurnMessage(turn), turn.step);
        if (isEmpty(calls)) return 'done';

        calls.forEach(call => {
            if (call.state !== 'input-available') return;
            const spec = this.getOwnToolSpec(call.toolName);
            if (!spec) {
                this.updateToolCall(turn, call.id, {
                    state: 'output-error',
                    errorText: `No handler for tool '${call.toolName}'.`
                });
            } else if (spec.execute) {
                if (
                    !turn.approvedIds.has(call.id) &&
                    !this.isToolAllowed(spec) &&
                    needsApproval(spec, call)
                ) {
                    this.updateToolCall(turn, call.id, {state: 'approval-requested'});
                }
            } else if (!spec.interactive) {
                this.updateToolCall(turn, call.id, {
                    state: 'output-error',
                    errorText: `No result for tool '${call.toolName}' - the backend runs it, and sent none.`
                });
            }
        });
        if (this.hasWaitingToolCalls(turn)) return 'paused';

        for (const call of getClientToolCalls(this.getTurnMessage(turn), turn.step)) {
            if (call.state === 'input-available') await this.executeToolAsync(turn, call);
            if (!this.isCurrent(turn)) break;
        }
        return 'continue';
    }

    private async executeToolAsync(turn: ChatTurn, call: ChatToolCallPart) {
        const {execute} = this.getOwnToolSpec(call.toolName),
            {signal} = turn.abortController,
            context = {chatModel: this, toolCallId: call.id, signal};

        this.updateToolCall(turn, call.id, {state: 'running'});
        try {
            const pending = Promise.resolve(execute(call.input ?? {}, context));

            // Race the abort, so that stop() ends the turn even if the tool ignores the signal.
            const result = await raceAbort(pending, signal),
                output = result instanceof ChatToolResult ? result.output : result;
            if (this.isCurrent(turn)) {
                if (result instanceof ChatToolResult && result.artifacts) {
                    this.recordArtifacts(turn, result.artifacts);
                }
                this.updateToolCall(turn, call.id, {
                    state: 'output-available',
                    output: output ?? null
                });
            }
        } catch (e) {
            if (this.isCurrent(turn)) {
                this.logWarn(`Tool '${call.toolName}' failed`, e);
                this.updateToolCall(turn, call.id, {
                    state: 'output-error',
                    errorText: errorText(e)
                });
            }
        }
    }

    /** True if any tool call in the turn's current step waits for the user. */
    private hasWaitingToolCalls(turn: ChatTurn): boolean {
        return getClientToolCalls(this.getTurnMessage(turn), turn.step).some(it =>
            this.isWaitingToolCall(it)
        );
    }

    /**
     * The paused turn holding the given tool call, if the call is in the expected state. Restores
     * the turn of a paused message loaded with the history.
     */
    private getPausedTurn(
        toolCallId: string,
        isExpected: (call: ChatToolCallPart) => boolean
    ): ChatTurn {
        const call = this.lastMessage?.toolCalls.find(it => it.id === toolCallId),
            turn = !this.isTurnRunning && call && isExpected(call) ? this.getOrRestoreTurn() : null;

        if (!turn) {
            this.logWarn(`Tool call ignored - '${toolCallId}' is not waiting for the user.`);
        }
        return turn;
    }

    /** The current turn, or one rebuilt for a paused message at the end of the history. */
    private getOrRestoreTurn(): ChatTurn {
        if (this.turn) return this.turn;

        const {lastMessage, messages} = this;
        if (lastMessage?.status !== 'paused') return null;

        const userMessage = findLast(messages, it => it.isUser) ?? null;
        this.turn = createTurn(lastMessage, maxBy(lastMessage.parts, 'step')?.step ?? 0, false, {
            trigger: 'continue',
            turnId: userMessage?.id ?? null,
            replacedMessageId: null,
            runOptions: this.getTurnRunOptions(userMessage)
        });
        return this.turn;
    }

    /** End a paused turn because the user moved on. Its waiting tool calls are closed. */
    private closePausedTurn() {
        const turn = this.getOrRestoreTurn();
        if (turn) this.endTurn(turn, 'complete');
    }

    /**
     * End the current turn early. A stop cancels a step in flight. In server mode, any other
     * reason leaves a step in flight to finish on the server, and marks its message detached.
     */
    private abortTurn(reason: ChatAbortReason) {
        const {turn} = this;
        if (!turn) return;

        // Apply events already received, so the run ref holds any server ids they reported.
        this.flush(turn);
        const run = reason === 'stop' ? this.getRunRef(turn) : null,
            detached = reason !== 'stop' && !!turn.request && this.historyMode === 'server';

        // A stop declines the open interrupts. A stopped resume declines its answers too, so an
        // answer that may have reached the server never goes twice.
        const set = this.interruptSet,
            isResuming = !isEmpty(turn.request?.resume);
        if (set && reason === 'detach' && isResuming && this.historyMode === 'server') {
            // The run goes on with the answers on the server, which holds them now.
            this.interruptSet = null;
        } else if (set && (reason === 'stop' || reason === 'detach')) {
            this.setInterruptSet(declineRest(set, isResuming));
        }

        turn.abortController.abort(new ChatAbortError(reason));
        this.endTurn(turn, 'aborted', null, detached);
        if (run) this.cancelRun(run);
    }

    /**
     * Stop the running turn for a message that takes its place. Its reply keeps the id of its last
     * run - the kit's own id, if the server had not named one - for the next turn's requests.
     */
    private stopForNextTurn() {
        const {turn} = this;
        this.flush(turn);
        const {lastRunId} = turn;
        if (lastRunId != null) {
            this.updateTurnMessage(turn, message =>
                message.withChanges({metadata: {...message.metadata, runId: lastRunId}})
            );
        }
        // The user's message is next, so a send from the app's `onTurnComplete` is ignored.
        this.isChangingTurn = true;
        try {
            this.stop();
        } finally {
            this.isChangingTurn = false;
        }
    }

    /** The last run of the reply that a turn's user message stopped, or null if it stopped none. */
    private getStoppedRunId(turnId: string): string {
        const idx = findLastIndex(this.messages, it => it.id === turnId);
        return isStoppedBySend(this.messages[idx - 1], this.messages[idx])
            ? (this.messages[idx - 1].metadata.runId ?? null)
            : null;
    }

    /** Note that a step's request went out. Only the server's own events say that it arrived. */
    @action
    private noteRequestSent(turn: ChatTurn, request: ChatRunRequest) {
        turn.lastRunId = request.runId;
        if (this.isCurrent(turn) && this.historyMode === 'client') this.isTurnReceived = true;
    }

    /** The run of the step in flight, or null if no step is in flight. */
    private getRunRef(turn: ChatTurn): ChatRunRef {
        const {request, reducer, turnId} = turn;
        if (!request) return null;
        return {threadId: this.threadId, runId: reducer.runId ?? request.runId, turnId, request};
    }

    private cancelRun(run: ChatRunRef) {
        const {transport} = this;
        if (!transport.cancelAsync) return;
        // A promise of its own, so that a cancel which throws at once is logged the same way.
        new Promise(resolve => resolve(transport.cancelAsync(run))).catch(e =>
            this.logWarn('Failed to cancel the run', run.runId, e)
        );
    }

    // One action with onTurnComplete, so that a reaction to the chat going idle, such as a thread
    // layer closing it, runs only after the app has saved the turn.
    @action
    private endTurn(
        turn: ChatTurn,
        status: 'complete' | 'error' | 'aborted',
        error: any = null,
        detached: boolean = false
    ) {
        this.flush(turn);
        if (error && !(error instanceof Error)) error = new Error(String(error));

        const message = this.settleTurn(turn, status, error, detached);
        if (!message) return;
        this.trackTurn(turn, message);
        this.returnUnsent(turn, message);
        try {
            this.onTurnComplete?.(message);
        } catch (e) {
            this.logError('Error in onTurnComplete', e);
        }
    }

    /**
     * Put the text and files of a message that never reached the server back in the composer, if
     * the chat offers no way to resend it from the transcript. The message stays there, to say why
     * it failed, until the next send takes its place.
     */
    private returnUnsent(turn: ChatTurn, reply: ChatMessage) {
        if (this.allowRetry || this.allowEdit) return;
        if (turn.trigger !== 'submit' || !isReplyNotSent(reply)) return;
        const message = this.messages.find(it => it.id === turn.turnId);
        this.composerModel.returnToDraft(message);
        this.returnedMessageId = message.id;
    }

    /** The message in the last turn that went back to the composer, or null if since sent. */
    private getReturnedMessage(): ChatMessage {
        const {messages, returnedMessageId} = this,
            message = messages[messages.length - 2];
        return message?.id === returnedMessageId && isReplyNotSent(this.lastMessage)
            ? message
            : null;
    }

    /** Messages from stored specs, closed as `loadMessages` describes. */
    private restore(specs: ChatMessageSpec[]): ChatMessage[] {
        const messages = restoreMessages(specs),
            last = messages[messages.length - 1];
        if (isDetachedReply(last)) messages[messages.length - 1] = this.closeClientCalls(last);
        return messages;
    }

    /**
     * A detached reply with the open calls that the browser would run or answer closed - those to
     * a tool of the chat with an `execute`, or an interactive one. The turn that would run them
     * is over, and the server never does. Calls the server runs, display tools included, stay open.
     */
    private closeClientCalls(message: ChatMessage): ChatMessage {
        return settleOpenCalls(
            message,
            it => {
                const spec = it.providerExecuted ? null : this.getOwnToolSpec(it.toolName);
                return !!(spec?.execute || spec?.interactive);
            },
            SETTLE_REASONS.interrupted
        );
    }

    /** The spec for a tool in `tools`, or null - the only kind that runs or answers a call. */
    private getOwnToolSpec(name: string): ChatToolSpec {
        return this.tools.find(it => it.name === name) ?? null;
    }

    /** The display spec the config's `getToolSpec` returns for an unlisted tool, or null. */
    private resolveToolSpec(name: string): ChatToolSpec {
        const {toolSpecFn, resolvedToolSpecs} = this;
        if (!toolSpecFn || name == null) return null;
        if (!resolvedToolSpecs.has(name)) {
            const spec = toolSpecFn(name);
            resolvedToolSpecs.set(name, spec ? {...pick(spec, TOOL_DISPLAY_KEYS), name} : null);
        }
        return resolvedToolSpecs.get(name);
    }

    private trackTurn(turn: ChatTurn, message: ChatMessage) {
        const {toolCalls, metadata, status} = message;
        this.trackActivity(
            TURN_TRACK_MESSAGES[status],
            {
                elapsedMs: metadata.elapsedMs,
                steps: turn.step + (turn.isStepSent ? 1 : 0),
                toolCalls: toolCalls.length,
                toolErrors: toolCalls.filter(it => it.state === 'output-error').length,
                supersededParts: metadata.supersededCount ?? 0,
                finishReason: metadata.finishReason ?? null,
                errorCode: metadata.errorCode ?? null,
                threadId: this.threadId,
                runId: metadata.runId ?? null,
                historyMode: this.historyMode
            },
            metadata.elapsedMs
        );
    }

    private trackActivity(message: string, data: PlainObject, elapsed?: number) {
        const {trackOptions} = this;
        if (!trackOptions) return;
        XH.track({category: 'Chat', ...trackOptions, message, data, elapsed});
    }

    //------------------------
    // Observable state changes
    //------------------------
    @action
    private replaceThread(
        specs: ChatMessageSpec[],
        threadId: string,
        reason: ChatAbortReason,
        agentState: any
    ) {
        this.abortTurn(reason);
        // A reload of the same thread, such as the thread layer's check on a server turn, is
        // still the same conversation.
        const isSameThread = reason !== 'clear' && threadId != null && threadId === this._threadId;
        if (!isSameThread) this.allowedTools = [];
        this._threadId = threadId ?? genChatId();
        this.isThreadIdProvisional = threadId == null || !hasHistory(specs);
        this.setRestoredMessages(specs);
        // A reload of the same thread keeps what its replies resolved, as a side panel may show it.
        this.artifacts.clear(isSameThread ? {keepResolvedIn: this.messages} : {});
        this.addArtifactsOf(this.messages);
        this._agentState = toAgentState(agentState);
        this.feedbackDrafts = {};
        this.status = 'ready';
        this.lastError = null;
    }

    /** Set the messages from stored specs, with the interrupts that a paused reply waits on. */
    @action
    private setRestoredMessages(specs: ChatMessageSpec[]) {
        this.messages = this.restore(specs);
        this.interruptSet = restoreInterruptSet(this.messages);
        // A history rebuilt from events, rather than saved by the chat, has no marks on the
        // server calls that a paused reply's interrupts wait on.
        const set = this.interruptSet,
            paused = set ? this.getMessage(set.messageId) : null;
        if (paused?.status === 'paused') {
            this.replaceMessage(
                this.withServerCalls(paused, set.interrupts[0].step, set.interrupts)
            );
        }
    }

    /** Close any paused turn, then start a new one on the history from `getHistory`. */
    @action
    private startTurn(
        trigger: ChatRunTrigger,
        getHistory: () => ChatMessage[],
        replacedMessageId: string
    ): ChatTurn {
        // A new turn declines the open interrupts, in its first request, as AG-UI requires.
        if (this.interruptSet) this.setInterruptSet(declineRest(this.interruptSet));
        this.closePausedTurn();

        // A detached reply the conversation moves past gets no more results.
        const history = getHistory().map(it => (isDetachedReply(it) ? closeMovedPast(it) : it)),
            userMessage = findLast(history, it => it.isUser),
            message = new ChatMessage({role: 'assistant', status: 'pending'}),
            turn = createTurn(message, 0, true, {
                trigger,
                turnId: userMessage.id,
                replacedMessageId,
                runOptions: this.getTurnRunOptions(userMessage)
            });
        this.turn = turn;
        this.messages = [...history, message];
        // Replies discarded by a retry, regenerate or edit take their feedback drafts with them.
        const historyIds = history.map(it => it.id);
        this.feedbackDrafts = pick(this.feedbackDrafts, historyIds);
        this.status = 'submitted';
        this.isTurnReceived = false;
        this.lastError = null;
        return turn;
    }

    @action
    private markResumed(turn: ChatTurn) {
        turn.runningSince = Date.now();
        this.isTurnReceived = true;
        this.status = 'streaming';
        this.updateTurnMessage(turn, message =>
            message.status === 'streaming' ? message : message.withChanges({status: 'streaming'})
        );
    }

    @action
    private pauseTurn(turn: ChatTurn) {
        turn.isRunning = false;
        this.status = 'ready';
        // Time spent waiting for the user is not time taken by the reply.
        const elapsedMs = stopTurnClock(turn);
        this.updateTurnMessage(turn, message =>
            settleStreamingParts(message).withChanges({
                status: 'paused',
                metadata: {...message.metadata, elapsedMs}
            })
        );
        try {
            this.onTurnPause?.(this.getTurnMessage(turn));
        } catch (e) {
            this.logError('Error in onTurnPause', e);
        }
    }

    @action
    private settleTurn(
        turn: ChatTurn,
        status: 'complete' | 'error' | 'aborted',
        error: Error,
        detached: boolean
    ): ChatMessage {
        clearTimeout(turn.flushTimer);
        this.turn = null;
        this._lastActivityAt = null;
        this.status = status === 'error' ? 'error' : 'ready';
        this.lastError = error;

        let message = this.getTurnMessage(turn);
        if (!message) return null;

        // A turn that ends before its stream does gives the text transform its final call.
        if (turn.reducer) message = turn.reducer.settleText(message);
        const metadata: PlainObject = {
            ...message.metadata,
            elapsedMs: stopTurnClock(turn),
            endedAt: Date.now()
        };
        if (detached) metadata.detached = true;
        // A thrown ChatRunError, such as for a stream the codec rejected, names its own failure.
        if (status === 'error' && error instanceof ChatRunError && error.code != null) {
            metadata.errorCode ??= error.code;
        }
        if (status === 'error' && turn.isConnectionLost) metadata.errorCode ??= 'connection-lost';
        // Stored with the reply, so that its UI can migrate once the catalog changes.
        try {
            if (this.showsCatalogUi(message)) metadata.catalogVersion = this.catalog.version;
        } catch (e) {
            this.logError('Could not check the reply for catalog UI', e);
        }

        // A detached reply's work goes on on the server, so its open calls and sub-agents stay
        // open.
        const settled = (
            detached
                ? this.closeClientCalls(settleStreamingParts(message))
                : settleOpenParts(message, SETTLE_REASONS[status], status === 'aborted')
        ).withChanges({
            status,
            error: error ? errorText(error) : null,
            metadata
        });
        this.replaceMessage(settled);
        return settled;
    }

    @action
    private flush(turn: ChatTurn) {
        clearTimeout(turn.flushTimer);
        turn.flushTimer = null;

        const events = turn.pendingEvents;
        if (isEmpty(events) || !this.isCurrent(turn)) return;
        turn.pendingEvents = [];

        const message = turn.reducer.apply(this.getTurnMessage(turn), events);
        turn.lastRunId = turn.reducer.runId ?? turn.lastRunId;
        if (message.metadata.runStarted) this.isTurnReceived = true;
        this.replaceMessage(message);
        this.addArtifactsOf([message]);
        this.applyServerIds(turn);
        this.applyAgentState(turn.reducer.agentState);
        if (message.status === 'streaming' && this.status === 'submitted') {
            this.status = 'streaming';
        }
    }

    /** Adopt a new thread's server id, and record the server id of the turn's user message. */
    private applyServerIds(turn: ChatTurn) {
        const {runThreadId, userServerId} = turn.reducer;
        if (this.historyMode === 'server' && this.isThreadIdProvisional && runThreadId != null) {
            this.adoptThreadId(runThreadId);
        }

        const userMessage = userServerId != null ? this.getMessage(turn.turnId) : null;
        if (userMessage && userMessage.metadata.serverId !== userServerId) {
            this.replaceMessage(
                userMessage.withChanges({
                    metadata: {...userMessage.metadata, serverId: userServerId}
                })
            );
        }
    }

    /** Replace a new thread's provisional id with the backend's, which is then fixed. */
    @action
    private adoptThreadId(threadId: string) {
        this.isThreadIdProvisional = false;
        if (threadId !== this.threadId) {
            this.logDebug('Adopted the server thread id', threadId);
            this._threadId = threadId;
        }
    }

    /**
     * Hold a state, unless it equals the one held, so that readers render only on a change. The
     * chat holds an empty object for null, such as from an agent's null snapshot.
     */
    @action
    private applyAgentState(state: any) {
        state ??= {};
        if (state !== this._agentState && !isEqual(state, this._agentState)) {
            this._agentState = state;
        }
    }

    /** Note data from the server for the step in flight, to the nearest second. */
    private noteActivity() {
        const now = Date.now();
        if (now - (this._lastActivityAt ?? 0) >= ACTIVITY_RESOLUTION_MS) {
            this.setLastActivityAt(now);
        }
    }

    @action
    private setLastActivityAt(time: number) {
        this._lastActivityAt = time;
    }

    /** Record artifacts that a client tool produced on the turn's reply, and in the registry. */
    @action
    private recordArtifacts(turn: ChatTurn, artifacts: ChatArtifact[]) {
        this.updateTurnMessage(turn, message => {
            const current = message.metadata.artifacts,
                merged = mergeArtifacts(current, artifacts);
            return merged === current || isEmpty(merged)
                ? message
                : message.withChanges({metadata: {...message.metadata, artifacts: merged}});
        });
        const message = this.getTurnMessage(turn);
        if (message) this.addArtifactsOf([message]);
    }

    /** Add the artifacts recorded on messages to the registry, skipping those it holds already. */
    private addArtifactsOf(messages: ChatMessage[]) {
        const added = messages
            .flatMap(it => (isArray(it.metadata.artifacts) ? it.metadata.artifacts : []))
            .filter(it => isChatArtifact(it) && this.artifacts.get(it.id) !== it);
        if (!isEmpty(added)) this.artifacts.add(added);
    }

    /** True if a message shows UI from the chat's catalog - a call to its tools, a tag or a document. */
    private showsCatalogUi(message: ChatMessage): boolean {
        const {catalog} = this;
        if (!catalog) return false;

        return message.parts.some(part => {
            switch (part.type) {
                case 'toolCall':
                    return catalog.displayTools.some(it => it.name === part.toolName);
                case 'data':
                    return part.dataType === CHAT_UI_DOCUMENT_DATA_TYPE;
                case 'text':
                    return catalog.parseText(part.text).some(it => it.type !== 'markdown');
                default:
                    return false;
            }
        });
    }

    @action
    private setFeedbackError(messageId: string, error: Error) {
        this.feedbackErrors = withEntry(this.feedbackErrors, messageId, error);
    }

    @action
    private setFeedback(messageId: string, feedback: ChatFeedback) {
        const message = this.getMessage(messageId);
        if (!message) return;
        const {metadata} = message;
        this.replaceMessage(
            message.withChanges({
                metadata: feedback ? {...metadata, feedback} : omit(metadata, 'feedback')
            })
        );
    }

    @action
    private updateToolCall(turn: ChatTurn, toolCallId: string, changes: Partial<ChatToolCallPart>) {
        // A call that ends here - run in the browser, denied or answered - records when.
        const isEnd = changes.state && isToolCallFinal(changes as ChatToolCallPart);
        this.updateTurnMessage(turn, message => {
            const startedAt = message.toolCalls.find(it => it.id === toolCallId)?.startedAt;
            return updatePart(
                message,
                toolCallId,
                isEnd ? {endedAt: getEndTime(startedAt), ...changes} : changes
            );
        });
    }

    @action
    private updateMessagePart<T extends ChatPart>(
        message: ChatMessage,
        partId: string,
        changes: Partial<T>
    ) {
        this.replaceMessage(updatePart<T>(message, partId, changes));
    }

    @action
    private updateTurnMessage(turn: ChatTurn, fn: (message: ChatMessage) => ChatMessage) {
        const message = this.getTurnMessage(turn);
        if (message) this.replaceMessage(fn(message));
    }

    private replaceMessage(message: ChatMessage) {
        const idx = findLastIndex(this.messages, it => it.id === message.id);
        if (idx === -1 || this.messages[idx] === message) return;

        const messages = [...this.messages];
        messages[idx] = message;
        this.messages = messages;
    }

    private getTurnMessage(turn: ChatTurn): ChatMessage {
        return this.getMessage(turn.messageId);
    }

    /** The options a turn runs with - those recorded on its user message, or the current ones. */
    private getTurnRunOptions(userMessage: ChatMessage): PlainObject {
        return userMessage?.metadata.runOptions ?? cloneDeep(this.runOptions) ?? null;
    }
}

//------------------
// Implementation
//------------------
/** Longest wait before streamed events are applied to the message. */
const STREAM_FLUSH_MS = 32;

/** Resolution of `lastActivityAt`, which changes at most this often. */
const ACTIVITY_RESOLUTION_MS = 1000;

/** The members of a tool spec that only shape how its calls display. */
const TOOL_DISPLAY_KEYS: Array<keyof ChatToolSpec> = [
    'displayName',
    'icon',
    'summary',
    'renderer',
    'display',
    'approvalPrompt',
    'preview',
    'captionItems'
];

/** Activity tracking message for a finished turn, by how it ended. */
const TURN_TRACK_MESSAGES = {
    complete: 'Turn complete',
    error: 'Turn failed',
    aborted: 'Turn stopped'
};

/** State of one assistant turn, from its first step to its last. */
interface ChatTurn {
    /** The assistant message the turn builds. */
    messageId: string;

    /** Id of the user message the turn answers - see `ChatRunRequest.turnId`. */
    turnId: string;

    /** What started the turn. Steps after the first are sent as `continue`. */
    trigger: ChatRunTrigger;

    /** The assistant message the turn replaces, for a retry or regenerate. */
    replacedMessageId: string;

    /** Copy of the run options the turn was sent with. */
    runOptions: PlainObject;

    /** Request of the step in flight, or null between steps. */
    request: ChatRunRequest;

    /**
     * Id of the last run whose request went out - the server's own id, once it reports one. Null
     * until the first goes out.
     */
    lastRunId: string;

    /** Index of the current step. */
    step: number;

    /** True once the current step's request has gone to the transport. */
    isStepSent: boolean;

    /**
     * Time the turn has run, in milliseconds, up to `runningSince`. Excludes time paused for the
     * user, so that it measures the reply alone.
     */
    activeMs: number;

    /** When the turn last started or resumed running, or null while paused. */
    runningSince: number;

    abortController: AbortController;

    /** False while paused for the user. */
    isRunning: boolean;

    /** Tool calls the user has approved, which must not be sent for approval again. */
    approvedIds: Set<string>;

    /** True once a step's request failed with no word on whether the server runs the turn. */
    isConnectionLost: boolean;

    reducer: ChatStreamReducer;
    pendingEvents: ChatEvent[];
    flushTimer: ReturnType<typeof setTimeout>;
}

function createTurn(
    message: ChatMessage,
    step: number,
    isRunning: boolean,
    context: Pick<ChatTurn, 'turnId' | 'trigger' | 'replacedMessageId' | 'runOptions'>
): ChatTurn {
    return {
        ...context,
        messageId: message.id,
        request: null,
        lastRunId: null,
        step,
        // A restored turn pauses after a step that ran.
        isStepSent: !isRunning,
        // A turn restored while paused resumes from the time recorded when it paused.
        activeMs: isRunning ? 0 : (message.metadata?.elapsedMs ?? 0),
        runningSince: isRunning ? message.createdAt : null,
        abortController: new AbortController(),
        isRunning,
        approvedIds: new Set(),
        isConnectionLost: false,
        reducer: null,
        pendingEvents: [],
        flushTimer: null
    };
}

/** Stop the clock of a turn, and return the time it has run. */
function stopTurnClock(turn: ChatTurn): number {
    if (turn.runningSince != null) {
        turn.activeMs += Date.now() - turn.runningSince;
        turn.runningSince = null;
    }
    return turn.activeMs;
}

/**
 * Messages from stored specs, with anything left in progress closed - see `loadMessages`. A
 * paused turn at the end of the specs stays paused. So does the open work of a detached reply at
 * the end, which the server may still finish.
 */
function restoreMessages(specs: ChatMessageSpec[]): ChatMessage[] {
    const messages = specs.map(it => new ChatMessage(it)),
        lastIdx = messages.length - 1;

    return messages.map((message, idx) => {
        switch (message.status) {
            case 'paused':
                return idx === lastIdx && message.isAssistant
                    ? settleStreamingParts(message)
                    : settleOpenParts(message, SETTLE_REASONS.complete).withChanges({
                          status: 'complete'
                      });
            case 'pending':
            case 'streaming':
                return settleOpenParts(message, SETTLE_REASONS.interrupted).withChanges({
                    status: 'aborted'
                });
            default:
                if (!isDetachedReply(message)) {
                    // A stopped reply's open work was cancelled, as a live stop closes it.
                    return message.status === 'aborted'
                        ? settleOpenParts(message, SETTLE_REASONS.aborted, true)
                        : settleOpenParts(message, SETTLE_REASONS.interrupted);
                }
                return idx === lastIdx ? settleStreamingParts(message) : closeMovedPast(message);
        }
    });
}

/**
 * A detached reply that the conversation moved past, as complete, with its open work closed - as
 * for a paused reply the user moved past. The chat will not learn how its run ended.
 */
function closeMovedPast(message: ChatMessage): ChatMessage {
    // A call approved for a resume gets no result either, once nothing follows the reply.
    const parts = message.parts.map(it =>
        it.type === 'toolCall' && it.awaitsResume ? {...it, awaitsResume: false} : it
    );
    return settleOpenParts(message.withChanges({parts}), SETTLE_REASONS.complete).withChanges({
        status: 'complete',
        metadata: omit(message.metadata, 'detached')
    });
}

/** The tools a catalog adds to a chat - see {@link ChatModelConfig.catalog}. */
function getCatalogTools(catalog: ChatUiCatalog, historyMode: ChatHistoryMode): ChatToolSpec[] {
    if (!catalog) return [];
    if (historyMode === 'server') return catalog.displayTools;

    const {modes} = catalog;
    return [
        ...(modes.includes('tools') ? catalog.tools : []),
        ...(modes.includes('document') ? [catalog.documentTool] : [])
    ];
}

/**
 * True if messages hold a conversation that the backend has seen - one with a user message. A
 * greeting alone does not make a thread the backend's.
 */
function hasHistory(specs: ChatMessageSpec[]): boolean {
    return specs.some(it => it.role === 'user');
}

function needsApproval(spec: ChatToolSpec, call: ChatToolCallPart): boolean {
    const {needsApproval} = spec;
    return isFunction(needsApproval) ? needsApproval(call.input ?? {}) : !!needsApproval;
}

/**
 * Metadata that a message takes from the unsent one it replaces. It still follows any reply that
 * one stopped. The app's own data describes the content, so it carries over only if that is the
 * same.
 */
function getInheritedMetadata(
    unsent: ChatMessage,
    text: string,
    files: ChatFilePart[] = []
): PlainObject {
    if (!unsent) return {};
    const {metadata, parts} = unsent,
        unsentFiles = parts.filter(it => it.type === 'file'),
        isSame = unsent.text === (text ?? '') && isEqual(map(unsentFiles, 'id'), map(files, 'id'));
    return isSame ? omit(metadata, 'runOptions') : pick(metadata, 'stopAndSend');
}

function isStopAndSend(input: string | ChatSendSpec): boolean {
    return !isString(input) && !!input?.stopAndSend;
}

/** True for an HTTP error that says the server refused the request - a 4xx response. */
function isRefusedRequest(e: any): boolean {
    return e?.httpStatus >= 400 && e.httpStatus < 500;
}

function errorText(e: any): string {
    return e?.message ?? String(e);
}

/** A copy of a record, with an entry set - or removed, for null. */
function withEntry<T>(record: Record<string, T>, key: string, value: T): Record<string, T> {
    if (value == null) return key in record ? omit(record, key) : record;
    return {...record, [key]: value};
}
