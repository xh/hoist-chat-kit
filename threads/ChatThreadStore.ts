import type {PlainObject} from '@xh/hoist/core';
import type {ChatFeedbackSpec, ChatMessage, ChatMessageSpec} from '../core';

/**
 * Adapter between a {@link ChatThreadsModel} and the backend that stores an app's threads. The app
 * implements it against its own API, mapping the backend's records to and from the kit's shapes.
 *
 * Only `listThreadsAsync` is always required. `loadMessagesAsync` is required for chats from
 * `createChatModel`, and unused for conversations from `createConversation`, which load their own
 * history. The threads model hides each action whose method the store leaves out - for example, it
 * cannot rename a thread without `renameThreadAsync`.
 *
 * A store reports a thread that does not exist by throwing an error with `httpStatus` 404, as
 * Hoist's `FetchService` does. The threads model then marks the thread not found. A thread with
 * no messages yet returns an empty page. Any other error fails the load.
 */
export interface ChatThreadStore {
    /**
     * The user's threads, most recently active first. The store decides how many to return, such
     * as the most recent 100.
     */
    listThreadsAsync(query: ChatThreadQuery): Promise<ChatThreadPage>;

    /**
     * A thread's messages, oldest first. Required for chats from `createChatModel`. Conversations
     * from `createConversation` load their own history, and the threads model never calls it.
     */
    loadMessagesAsync?(query: ChatMessageQuery): Promise<ChatMessagePage>;

    /** Rename a thread. */
    renameThreadAsync?(threadId: string, title: string): Promise<void>;

    /** Delete threads. Deleting a thread that does not exist succeeds. */
    deleteThreadsAsync?(threadIds: string[]): Promise<void>;

    /**
     * Save a user's rating of a message, which comes with the spec. The threads model gives it to
     * each chat it creates, unless the chat has a `feedback.submitAsync` of its own.
     */
    submitFeedbackAsync?(spec: ChatFeedbackSpec, message: ChatMessage): Promise<void>;
}

/** One thread, as shown in a thread list. */
export interface ChatThreadSummary {
    /** The thread's id. */
    id: string;

    /** Title to show for the thread. */
    title: string;

    /** When the thread last changed, in epoch milliseconds. Drives sorting and recency groups. */
    lastActivityAt: number;

    /** When the thread was created, in epoch milliseconds. */
    createdAt?: number;

    /**
     * True if the backend reports a run in progress in the thread. While it is, the threads model
     * blocks sends to the thread if its history has no settled reply to that run yet: it is empty,
     * ends with the user's message, ends with a reply left running, or ends with one that failed in
     * a way that is not retry-safe.
     */
    isRunning?: boolean;

    /**
     * How the thread's last run ended, if the backend reports it. A thread list marks a run the
     * server cut short as `interrupted`, and one that ended in an error as `failed`.
     */
    lastRunEnd?: 'complete' | 'interrupted' | 'failed';

    /** Why the last run ended as it did, for a thread list to show in a tooltip. */
    lastRunReason?: string;

    /** App data about the thread. */
    metadata?: PlainObject;
}

/** Query for {@link ChatThreadStore.listThreadsAsync}. */
export interface ChatThreadQuery {
    /** Text to search for, or null for all threads. */
    search?: string;
}

/** The threads that {@link ChatThreadStore.listThreadsAsync} returns. */
export interface ChatThreadPage {
    /** The threads, most recently active first. */
    threads: ChatThreadSummary[];
}

/** Query for {@link ChatThreadStore.loadMessagesAsync}. */
export interface ChatMessageQuery {
    /** Id of the thread to load. */
    threadId: string;
}

/** A thread's messages, oldest first. */
export interface ChatMessagePage {
    /** The messages, oldest first. Empty for a thread with no messages yet. */
    messages: ChatMessageSpec[];

    /**
     * The agent's shared state for the thread, as the backend holds it - see
     * `ChatModel.agentState`. The chat takes it on each load of the history, in place of the
     * state it held, and sends it with the next run.
     *
     * Leave it out, or null, for a backend that keeps its own state whatever a request sends.
     * The chat then keeps the state the thread last had on this page, if it saw the thread's last
     * run end. After a page reload, or a run that the server finished without the chat, it starts
     * from its configured `agentState` or an empty object. A backend that takes the request's
     * state as its base needs this, or its agent loses the state.
     */
    agentState?: any;

    /**
     * Cursor for older messages, for a backend that returns history a page at a time, or null if
     * there are none. The kit ignores it, and shows the messages returned.
     */
    nextCursor?: string;
}
