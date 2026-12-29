import {
    compact,
    difference,
    differenceBy,
    find,
    findLastIndex,
    isEmpty,
    keyBy,
    keys,
    mapKeys,
    omit,
    pickBy,
    some,
    union,
    without
} from 'lodash';
import type {LoadSpec} from '@xh/hoist/core';
import {Timer} from '@xh/hoist/utils/async';
import {HoistModel, managed, TaskObserver, XH} from '@xh/hoist/core';
import {action, bindable, computed, observable, observableRef} from '@xh/hoist/mobx';
import {debounced, throwIf} from '@xh/hoist/utils/js';
import {
    ChatKit,
    type ChatModel,
    getChatReplyStatus,
    isChatRetrySafe,
    RUN_ON_SERVER_REASON,
    type ChatMessage
} from '../core';
import {isStoppedBySend} from '../core/impl/messageUtils';
import {genChatId} from '../impl/LangUtils';
import type {
    ChatConversation,
    ChatConversationEndedEarly,
    ChatConversationSpec,
    ChatSeedSpec
} from './ChatConversation';
import type {ChatThreadPage, ChatThreadStore, ChatThreadSummary} from './ChatThreadStore';
import {ChatModelConversation} from './impl/ChatModelConversation';
import {ChatModelDrafts} from './impl/ChatModelDrafts';
import {OpenThread} from './impl/OpenThread';
import {
    isRunningOnServer,
    isWatchAutomatic,
    type RunFacts,
    type RunHistory,
    type RunWatchEvent,
    stepRunWatch
} from './impl/RunWatch';
import {isNotFound, UNTITLED_THREAD} from './impl/threadUtils';

/** Configuration for a {@link ChatThreadsModel}. */
export interface ChatThreadsConfig {
    /** Adapter to the backend that stores the threads. */
    store: ChatThreadStore;

    /**
     * Create the chat for a thread. Pass `threadId` to the `ChatModel` config, and wire the
     * transport, tools and other config as for any chat. Called each time a thread opens: when
     * it is selected, or created with `newThread`. The threads model loads each thread's history
     * through the store's `loadMessagesAsync`, which this option requires. A new thread, with
     * `isNew` true, may start with a greeting in `initialMessages`.
     *
     * Give this or `createConversation`, not both.
     */
    createChatModel?: (spec: ChatConversationSpec) => ChatModel;

    /**
     * Create the conversation for a thread, for an app whose conversation runs on another
     * library rather than on a `ChatModel`. The conversation loads the thread's history itself -
     * see {@link ChatConversation}. Called each time a thread opens, as for `createChatModel`.
     *
     * Give this or `createChatModel`, not both.
     */
    createConversation?: (spec: ChatConversationSpec) => ChatConversation;

    /**
     * Write a title for a thread the user started on this page, such as a summary from a model.
     * The model calls it once for each such thread, as soon as the backend has the thread: when a
     * reply records its run id or starts to stream, or the store lists it. The reply never waits
     * for the title. A conversation of the app's own that leaves out `isSaved` counts as saved
     * when its first turn ends, so the model calls it then. It saves the title through the store's
     * `renameThreadAsync`, which this option requires, and the list and the workspace header show
     * it at once.
     *
     * The model does not call it for a thread opened from the list, or for a turn that never
     * reached the backend - it waits for one that does. A rename by the user on this page wins:
     * the title waits while one saves, and drops if one saved. A null title is dropped. A failure
     * is logged, and the thread keeps its title.
     */
    titleThreadAsync?: (spec: ChatThreadTitleSpec) => Promise<string>;

    /**
     * A route whose parameter holds the selected thread's id, for deep links. The selection and
     * the parameter then stay in sync both ways.
     */
    route?: ChatThreadsRoute;

    /**
     * Milliseconds between checks on a turn that runs on the server while its chat does not
     * follow it - in an open thread, or in any thread the list shows working - or null to check
     * only when the user clicks Refresh Status. Default
     * `ChatKit.defaults.statusRefreshMs`, 5,000. See the README's "A turn running on the server".
     */
    statusRefreshMs?: number;

    /**
     * Milliseconds after which the model stops checking on such a turn, and offers Refresh Status
     * instead. Default `ChatKit.defaults.statusRefreshTimeoutMs`, 30 minutes.
     */
    statusRefreshTimeoutMs?: number;
}

/** @deprecated - use {@link ChatConversationSpec}. */
export type ChatThreadChatSpec = ChatConversationSpec;

/** Passed to {@link ChatThreadsConfig.titleThreadAsync}. */
export interface ChatThreadTitleSpec {
    /** Id of the thread, as the backend knows it. */
    threadId: string;

    /**
     * Text of the user's first message. If an earlier turn failed before it reached the backend,
     * the text is from the message of the turn that did. Null for a conversation of the app's own,
     * from `createConversation` - read it from the conversation.
     */
    text: string;
}

/** A route that holds the selected thread - see {@link ChatThreadsConfig.route}. */
export interface ChatThreadsRoute {
    /** Fully qualified name of the route, such as 'default.chat'. */
    name: string;

    /** Name of the route parameter that holds the thread id, such as 'threadId'. */
    param: string;

    /**
     * Fully qualified name of the route that holds a thread, when it is a child of `name` with
     * the parameter in its path, such as 'default.chat.thread' with path '/:threadId'. The model
     * then navigates to it when a thread is selected, and back to `name` when none is. Default
     * none: the model stays on the current route and only sets or clears the parameter.
     */
    threadRoute?: string;
}

/** How a thread's last run ended early - see {@link ChatThreadsModel.endedEarlyThreads}. */
export interface ChatThreadEndedEarly {
    /** `failed` for a run that ended in an error, `interrupted` for one the server cut short. */
    runEnd: 'interrupted' | 'failed';

    /** Why the run ended so, for a tooltip, or null. */
    reason: string;
}

/**
 * Model for a user's threads - conversations stored by a backend - and the chats open on them.
 * The app implements a {@link ChatThreadStore} against its backend, and supplies a
 * `createChatModel` function that builds the chat for a thread. An app whose conversation runs on
 * another library supplies `createConversation` instead - see {@link ChatConversation}.
 *
 * The model lists the threads, with server-side search, and renames and deletes them at once,
 * rolling back with a toast if the store fails. It holds a conversation for each open thread: the
 * selected one, any other whose turn runs or waits for the user, and any whose turn ended early
 * in the background, until the user sees it. It destroys the rest. A turn therefore runs on in the
 * background when the user switches threads, and the list shows its thread as running. For a
 * `ChatModel`, the thread's draft, run options, unsent feedback comments and agent state are kept
 * for when it opens again.
 *
 * Every async result is checked before it is applied. A thread list applies only if no newer list
 * has, with pending renames and deletes laid over it. A thread's history applies only to the
 * chat that asked for it, while that chat is open. Each chat applies only its own run's events, as
 * the threads model never routes events itself.
 *
 * A new thread's id may change once, when its chat adopts the backend's id - see
 * {@link ChatModel.threadId}. The model then re-keys the thread, its summary, the selection and
 * the route.
 */
export class ChatThreadsModel extends HoistModel {
    declare config: ChatThreadsConfig;

    //-----------------------
    // Immutable Properties
    //-----------------------
    /** Adapter to the backend that stores the threads. */
    readonly store: ChatThreadStore;

    /** The route that holds the selected thread, or null. */
    readonly route: ChatThreadsRoute;

    /** Milliseconds between checks on a turn that runs on the server, or null - see config. */
    readonly statusRefreshMs: number;

    /** Milliseconds after which the model stops checking on such a turn - see config. */
    readonly statusRefreshTimeoutMs: number;

    /** Tracks loads of the thread list, but not auto-refreshes or the checks on a server turn. */
    @managed readonly listTask = TaskObserver.trackLast();

    /** Tracks the load of the selected thread's history, but not a quiet reload for a check. */
    @managed readonly loadTask = TaskObserver.trackLast();

    //-----------------------
    // Observable State
    //-----------------------
    /** Id of the selected thread, or null before the first selection. (observable) */
    @observable accessor selectedThreadId: string = null;

    /** Text to search the threads for. The list reloads, debounced, when it changes. (bindable) */
    @bindable accessor search: string = null;

    /**
     * True while the app shows its chat. Default true. (bindable)
     *
     * The selection outlives the view that shows it. An app that keeps its chat behind a tab or
     * in a collapsed panel sets this false while the chat is out of view, and true as it shows
     * again. An app that always shows its chat leaves it alone. A route binding adds a condition
     * of its own - see {@link isSelectionShown}, which the model and the list read.
     *
     * The thread shown a tick after this turns true counts as seen. An app that shows its chat
     * and then selects a thread does both in one tick, with no await between, or selects first.
     */
    @bindable accessor isChatShown: boolean = true;

    /**
     * True while the user can see the selected thread: the app shows its chat, and with a
     * `route`, the router is on that route or a child of it.
     *
     * While false, a turn that ends in the selected thread counts as away - the list marks a new
     * reply, or a turn that ended early - and the list shows no selection. When it turns true,
     * the thread then shown counts as seen a moment later, and its marks clear. A selection made
     * as the chat shows, by the app or by the route binding, is the one that counts, and a thread
     * left while hidden keeps its marks.
     */
    @computed
    get isSelectionShown(): boolean {
        return this.isChatShown && (!this.route || this.isOnRoute);
    }

    /** Id of the thread the user is looking at: the selected thread while shown, else null. */
    @computed
    get shownThreadId(): string {
        return this.isSelectionShown ? this.selectedThreadId : null;
    }

    /** Error from the last load of the thread list, or null. The list keeps its threads. */
    @observableRef accessor listError: Error = null;

    /**
     * The threads to list, in the store's order. Threads started here that the store has not yet
     * listed come first, unless a search is active. Pending renames and deletes show at once.
     */
    @computed
    get threads(): ChatThreadSummary[] {
        const {listedThreads, localThreads, listedSearch, pendingChanges} = this,
            all = listedSearch == null ? [...localThreads, ...listedThreads] : listedThreads;
        return compact(all.map(thread => applyChanges(thread, pendingChanges)));
    }

    /**
     * The selected thread's chat, or null. Always null for conversations of the app's own, from
     * `createConversation` - read {@link conversation} for those.
     */
    @computed
    get chatModel(): ChatModel {
        return this.selectedThread?.chatModel ?? null;
    }

    /**
     * The selected thread's conversation, or null: the conversation `createConversation` made, or
     * the kit's own conversation around the `ChatModel` that `createChatModel` made.
     */
    @computed
    get conversation(): ChatConversation {
        return this.selectedThread?.conversation ?? null;
    }

    /** The selected thread's summary, or null if it is not in the list. */
    @computed
    get selectedSummary(): ChatThreadSummary {
        return this.threads.find(it => it.id === this.selectedThreadId) ?? null;
    }

    /**
     * Ids of the threads with a turn running: those running here, and those the store reports as
     * running, such as a turn that runs on after its chat was closed. The model checks on the
     * store's report every `statusRefreshMs`, so that a thread drops out soon after its run ends.
     */
    @computed
    get runningThreadIds(): string[] {
        const local = Object.values(this.openThreads)
                .filter(it => it.conversation.isBusy)
                .map(it => it.conversation.threadId),
            remote = this.threads.filter(it => it.isRunning).map(it => it.id);
        return union(local, remote);
    }

    /**
     * Ids of the threads whose turn is paused, waiting for the user to approve a tool call or
     * answer an interactive tool. Their chats stay open in the background until the user does.
     */
    @computed
    get awaitingThreadIds(): string[] {
        return Object.values(this.openThreads)
            .filter(it => it.conversation.isAwaitingUser)
            .map(it => it.conversation.threadId);
    }

    /**
     * Ids of the threads whose turn finished while the user was not looking at them: another
     * thread was selected, or the selected thread was hidden. A thread leaves it when the user
     * sees it. Held for the session only. A thread list shows each as having a new reply.
     */
    @computed
    get finishedAwayThreadIds(): string[] {
        return without(this.finishedAwayHere, this.shownThreadId);
    }

    /**
     * Threads whose last run ended early, by thread id: failed, or cut short by the server. A
     * thread list marks each row. Two sources feed it:
     *
     *  - A turn that ended early while the user was not looking, in this session. The mark holds
     *    until the user sees the thread, or a new turn starts in it.
     *  - The store's `lastRunEnd` and `lastRunReason`, for a thread the user is not looking at,
     *    and whose turn neither runs nor waits here, unless the user has seen the thread since
     *    its last activity in this session.
     */
    @computed
    get endedEarlyThreads(): Record<string, ChatThreadEndedEarly> {
        const ret: Record<string, ChatThreadEndedEarly> = {},
            {shownThreadId, openThreads, seenActivityAt} = this;
        this.threads.forEach(({id, lastRunEnd, lastRunReason, lastActivityAt}) => {
            if (!isEndedEarlyRunEnd(lastRunEnd)) return;
            // Not for a thread whose turn runs or waits here: the store's mark is of an earlier
            // run. A hidden selection, idle, keeps it.
            const conversation = openThreads[id]?.conversation;
            if (conversation?.isBusy || conversation?.isAwaitingUser) return;
            if (lastActivityAt <= (seenActivityAt[id] ?? -Infinity)) return;
            ret[id] = {runEnd: lastRunEnd, reason: lastRunReason ?? null};
        });
        return omit({...ret, ...this.endedEarlyHere}, shownThreadId);
    }

    /**
     * Why the selected thread's history failed to load, or null. Sends wait in that thread - and
     * only that thread - until {@link reloadThreadAsync} succeeds.
     */
    @computed
    get loadError(): Error {
        return this.selectedThread?.loadError ?? null;
    }

    /**
     * True if the store reported the selected thread missing, with a 404. A deep link to a
     * deleted thread is the usual cause. A workspace shows "Thread not found" in place of its
     * chat.
     */
    @computed
    get isThreadNotFound(): boolean {
        return this.selectedThread?.loadState === 'notFound';
    }

    /**
     * True while the selected thread's history loads. Its chat holds no messages until the load
     * ends, so a layout shows a plain placeholder in its place, rather than a new chat's empty
     * state. A workspace does.
     */
    @computed
    get isThreadLoading(): boolean {
        return this.selectedThread?.loadState === 'loading';
    }

    /** True if the store can rename threads. */
    get canRename(): boolean {
        return !!this.store.renameThreadAsync;
    }

    /** True if the store can delete threads. */
    get canDelete(): boolean {
        return !!this.store.deleteThreadsAsync;
    }

    constructor(config: ChatThreadsConfig) {
        super();
        const {store, createChatModel, createConversation, route = null} = config;
        throwIf(!store, 'ChatThreadsModel requires a store.');
        throwIf(
            !createChatModel === !createConversation,
            'ChatThreadsModel requires a createChatModel or a createConversation function, not both.'
        );
        throwIf(
            createChatModel && !store.loadMessagesAsync,
            'ChatThreadsModel with createChatModel requires a store with loadMessagesAsync.'
        );
        throwIf(
            config.titleThreadAsync && !store.renameThreadAsync,
            'ChatThreadsModel with titleThreadAsync requires a store with renameThreadAsync.'
        );

        this.store = store;
        this.createChatModel = createChatModel ?? null;
        this.createConversation = createConversation ?? null;
        this.titleThreadFn = config.titleThreadAsync ?? null;
        this.route = route;
        this.statusRefreshMs =
            config.statusRefreshMs !== undefined
                ? config.statusRefreshMs
                : ChatKit.defaults.statusRefreshMs;
        this.statusRefreshTimeoutMs =
            config.statusRefreshTimeoutMs ?? ChatKit.defaults.statusRefreshTimeoutMs;
        if (this.isCheckingOn) {
            this.statusTimer = Timer.create({
                runFn: () => this.checkStatusAsync(),
                interval: this.statusRefreshMs
            });
            // A page that shows again checks at once, as its checks paused while it was hidden.
            this.addReaction({
                track: () => XH.pageIsVisible,
                run: isVisible => {
                    if (isVisible) this.checkStatusAsync();
                }
            });
        }

        this.addReaction({
            track: () => this.searchQuery,
            run: () => this.loadAsync(),
            debounce: SEARCH_DEBOUNCE_MS
        });
        // The one place a thread counts as seen: the thread the user looks at, as it changes. It
        // follows by a tick, so that a selection made as the chat shows - by the app in its next
        // statement, or by the route binding - is the one that counts, and a thread selected
        // while hidden keeps its marks until it shows.
        this.addReaction({
            track: () => this.shownThreadId,
            run: () => {
                // The thread looked at until now is the one last marked shown here - not the
                // reaction's previous value, which under the debounce may be a thread shown for
                // less than the tick. It keeps any mark that came since, as a turn may end in the
                // tick after the chat hides. The thread looked at now has no marks.
                const {lastShownId, shownThreadId} = this;
                if (!this.hasUnseenMark(lastShownId)) this.noteSeen(lastShownId);
                this.markSeen(shownThreadId);
                this.lastShownId = shownThreadId;
            },
            debounce: SEEN_ON_SHOW_MS
        });
        if (route) {
            this.addReaction(
                {
                    track: () => XH.routerState,
                    run: () => this.syncFromRoute(),
                    fireImmediately: true
                },
                {
                    track: () => this.routeThreadId,
                    run: () => this.syncToRoute()
                }
            );
        }
    }

    /** Load the threads, for the current search. */
    override async doLoadAsync(loadSpec: LoadSpec) {
        // Ordered by a count of our own rather than `loadSpec.isStale`, as a list applies unless a
        // newer list has already applied.
        const search = this.searchQuery,
            listNumber = this.listCount++;

        try {
            // A check on a turn running on the server reloads the list quietly.
            const request = this.store.listThreadsAsync({search}),
                page = await (loadSpec.isAutoRefresh ? request : request.linkTo(this.listTask));
            if (this.isListCurrent(listNumber, search)) this.applyThreadPage(page, listNumber);
        } catch (e) {
            if (!this.isListCurrent(listNumber, search)) return;
            // A check on a turn running on the server fails quietly, and the next one tries again.
            if (loadSpec.isAutoRefresh) {
                this.logWarn('Failed to check the thread list', e);
                return;
            }
            this.setListError(e);
            XH.handleException(e, {showAlert: false});
        }
    }

    override destroy() {
        XH.safeDestroy(Object.values(this.openThreads));
        super.destroy();
    }

    //------------------
    // Actions
    //------------------
    /**
     * Start a new thread, and select it. The thread exists only here until its first turn, when
     * the backend creates it. A backend that mints its own id reports it on `RUN_STARTED`.
     *
     * @param seed - a draft and run options to start the thread with. Default none.
     * @returns the new thread's chat, or null for a conversation of the app's own - see
     *      {@link conversation}.
     */
    newThread(seed: ChatSeedSpec = {}): ChatModel {
        const thread = this.openThread(genChatId(), true, seed),
            {chatModel} = thread;
        if (chatModel) {
            if (seed.draft != null) chatModel.composerModel.text = seed.draft;
            if (seed.runOptions !== undefined) chatModel.runOptions = seed.runOptions;
        }
        this.setSelectedThreadId(thread.conversation.threadId);
        return chatModel;
    }

    /**
     * Select a thread, opening its chat and loading its history if it is not open already. A
     * thread that the store reports missing opens empty - see {@link isThreadNotFound}.
     *
     * @returns a promise that resolves once the history has loaded, or failed to - see
     *      {@link loadError}.
     */
    async selectThreadAsync(threadId: string): Promise<void> {
        throwIf(threadId == null, 'selectThreadAsync requires a thread id.');
        if (threadId === this.selectedThreadId) return;

        const isOpen = !!this.openThreads[threadId],
            thread = this.openThreads[threadId] ?? this.openThread(threadId, false);
        this.setSelectedThreadId(threadId);
        if (!isOpen) await this.loadHistoryAsync(thread);
    }

    /**
     * Reload the selected thread's history - after a failed load, or to catch up on a turn the
     * backend finished on its own. Ignored while the thread's turn runs.
     */
    async reloadThreadAsync(): Promise<void> {
        const thread = this.selectedThread;
        if (!thread || thread.conversation.isBusy) return;
        await this.loadHistoryAsync(thread);
    }

    /**
     * Rename a thread. The new title shows at once, and reverts with a toast if the store fails.
     * Rejects for an empty title. Requires the store's `renameThreadAsync` - see {@link canRename}.
     */
    async renameThreadAsync(threadId: string, title: string): Promise<void> {
        throwIf(!this.canRename, 'The thread store cannot rename threads.');
        title = title?.trim();
        throwIf(!title, 'A thread title cannot be empty.');

        // A title from `titleThreadAsync` waits while the rename saves, and drops if it saved. A
        // title already saving goes first, so that the backend takes the rename last.
        const wait = this.titleWaits.get(threadId),
            titleSaving = wait?.titleSaving,
            saving = this.changeThreadsAsync(
                [threadId],
                {title},
                'The conversation was not renamed.',
                () => {
                    const save = () => this.store.renameThreadAsync(threadId, title);
                    return titleSaving ? titleSaving.then(save) : save();
                }
            );
        if (wait) wait.renaming = saving;
        const isSaved = await saving;
        if (wait) {
            if (isSaved) wait.isRenamed = true;
            if (wait.renaming === saving) wait.renaming = null;
        }
    }

    /**
     * Show a title that the backend already holds for a thread, such as one it wrote in the
     * background. The list and the workspace header show it at once. Unlike
     * {@link renameThreadAsync}, the model does not call the store, and does not reload the list.
     *
     * The title holds until a list requested after this call applies. That list's title then
     * shows, as for any other row. A thread that is neither in the store's list nor started
     * here, or an empty title, is ignored.
     */
    @action
    showThreadTitle(threadId: string, title: string) {
        title = title?.trim();
        if (!title || !this.hasThread(threadId)) return;

        const change: PendingChange = {threadId, changes: {title}, doneBefore: Infinity};
        this.addPendingChanges([change]);
        this.commitPendingChanges([change]);
    }

    /**
     * Delete threads. They leave the list at once, and return with a toast if the store fails.
     * Their chats close, a turn running in one is stopped, and their drafts are removed - from
     * memory and from local storage. A failed delete does not bring back the drafts. If the
     * selected thread is deleted, a new thread is selected. Requires the store's
     * `deleteThreadsAsync` - see {@link canDelete}.
     */
    async deleteThreadsAsync(threadIds: string[]): Promise<void> {
        throwIf(!this.canDelete, 'The thread store cannot delete threads.');
        if (isEmpty(threadIds)) return;

        this.closeThreads(threadIds);
        if (threadIds.includes(this.selectedThreadId)) this.newThread();

        await this.changeThreadsAsync(
            threadIds,
            null,
            threadIds.length > 1
                ? 'The conversations were not deleted.'
                : 'The conversation was not deleted.',
            () => this.store.deleteThreadsAsync(threadIds)
        );
    }

    //------------------
    // Implementation
    //------------------
    private readonly createChatModel: (spec: ChatConversationSpec) => ChatModel;
    private readonly createConversation: (spec: ChatConversationSpec) => ChatConversation;
    private readonly titleThreadFn: (spec: ChatThreadTitleSpec) => Promise<string>;

    // Threads started here that wait for a title from `titleThreadAsync`, or for the one on its
    // way, by thread id.
    private readonly titleWaits = new Map<string, TitleWait>();

    // Threads with an open chat, by thread id.
    @observableRef private accessor openThreads: Record<string, OpenThread> = {};

    // Threads from the store's applied list, as the store sent them.
    @observableRef private accessor listedThreads: ChatThreadSummary[] = [];

    // Threads started here that the store has not listed yet, newest first.
    @observableRef private accessor localThreads: ChatThreadSummary[] = [];

    // When the user last saw each thread, in this session, by id - see `endedEarlyThreads`.
    @observableRef private accessor seenActivityAt: Record<string, number> = {};

    // Threads whose turn ended here, or that the user saw before a list had them, to take the
    // listed activity as seen once the user has seen the turn end, as a server clock that runs
    // ahead may date the activity after the seen time.
    // By thread id: the number of the first list request that can report the turn, and the
    // activity a list reported before the user saw the turn end.
    private readonly seenOnNextList = new Map<string, TurnEndWait>();

    // Threads whose turn ended early in the background, in this session - see `endedEarlyThreads`.
    @observableRef private accessor endedEarlyHere: Record<string, ChatThreadEndedEarly> = {};

    // Checks on the turns that run on the server - see `statusRefreshMs`.
    @managed private statusTimer: Timer = null;

    // When a list first showed each thread running, by thread id, for the checks on the threads
    // the list shows working. Holds the threads of the last list that applied.
    private listedRunningSince: Record<string, number> = {};

    // Threads whose turn finished in the background, in this session - see `finishedAwayThreadIds`.
    @observableRef private accessor finishedAwayHere: string[] = [];

    // The thread last counted as seen for being shown - the one the user looked at until now.
    private lastShownId: string = null;

    // Renames and deletes, laid over the threads until a list requested after they ended.
    @observableRef private accessor pendingChanges: PendingChange[] = [];

    // Search of the applied list.
    @observable private accessor listedSearch: string = null;

    // Lists requested, and the number of the last one applied - see `isListCurrent`.
    private listCount = 0;
    private appliedListNumber = -1;

    // Drafts, run options and feedback comments of closed chats, for when they open again.
    private readonly drafts = new ChatModelDrafts();

    @computed
    private get selectedThread(): OpenThread {
        return this.openThreads[this.selectedThreadId] ?? null;
    }

    @computed
    private get searchQuery(): string {
        return this.search?.trim() || null;
    }

    /** True if a list result may apply: no newer list has, and its search is still current. */
    private isListCurrent(listNumber: number, search: string): boolean {
        return (
            !this.isDestroyed && listNumber > this.appliedListNumber && search === this.searchQuery
        );
    }

    //------------------------
    // Open threads
    //------------------------
    /** Create the conversation for a thread, and wire it to this model. */
    private openThread(threadId: string, isNew: boolean, seed: ChatSeedSpec = null): OpenThread {
        // Before the thread opens, as a conversation may count as saved from the start.
        if (isNew) this.waitForTitle(threadId);
        const spec = {threadId, isNew, seed};
        let conversation: ChatConversation;
        if (this.createChatModel) {
            conversation = this.createChatModelConversation(spec, () => thread);
        } else {
            conversation = this.createConversation(spec);
            throwIf(
                conversation?.threadId !== threadId,
                'ChatThreadsConfig.createConversation must give the conversation the given threadId.'
            );
        }

        const thread = new OpenThread({
            conversation,
            isLoaded: isNew,
            onThreadIdChange: (it, prevThreadId) => this.onThreadIdChange(it, prevThreadId),
            onBusyChange: it => this.onBusyChange(it),
            onSaved: it => this.requestTitleIfReady(it)
        });
        this.putOpenThread(threadId, thread);
        const summary = find(this.threads, {id: threadId});
        if (summary) this.noteListing(thread, !!summary.isRunning);
        return thread;
    }

    /**
     * Create the chat for a thread with `createChatModel`, as the kit's own conversation.
     * @param getThread - the open thread the conversation will belong to, once it exists.
     */
    private createChatModelConversation(
        spec: ChatConversationSpec,
        getThread: () => OpenThread
    ): ChatModelConversation {
        const chatModel = this.createChatModel(spec);
        throwIf(
            chatModel?.threadId !== spec.threadId,
            'ChatThreadsConfig.createChatModel must pass the given threadId to the ChatModel.'
        );

        return new ChatModelConversation({
            chatModel,
            store: this.store,
            drafts: this.drafts,
            getSendBlockedReason: () => this.getSendBlockedReason(getThread()),
            refreshStatusAsync: () => this.refreshStatusAsync(getThread()),
            statusRefresherOpts: {
                isAutomatic: () => this.isStatusWatched(getThread()),
                isRunningOnServer: () => this.isRunningElsewhere(getThread())
            }
        });
    }

    /**
     * Reload a thread's history, to learn how a run ended that its chat lost sight of, and the
     * thread list, whose row for the thread may still show the run. A turn still running here -
     * one that stalled - is detached first, as the server may finish it.
     */
    private async refreshStatusAsync(thread: OpenThread): Promise<void> {
        if (thread.loadState === 'loading') return;
        const conversation = thread.conversation as ChatModelConversation;
        if (conversation.isBusy) conversation.detach();
        if (thread.isSaved) {
            await Promise.all([this.loadHistoryAsync(thread), this.refreshAsync()]);
            return;
        }
        // A thread the backend never saw has no history to load: a load would find it missing.
        // Load it only if the list now holds it, as when its first turn reached the backend.
        await this.refreshAsync();
        if (some(this.listedThreads, {id: conversation.threadId})) {
            thread.setSaved(true);
            await this.loadHistoryAsync(thread);
        }
    }

    private getSendBlockedReason(thread: OpenThread): string {
        switch (thread.loadState) {
            case 'loading':
                return 'Wait for the conversation to load.';
            case 'failed':
                return 'The conversation did not load. Reload it to continue.';
            case 'notFound':
                return 'This conversation does not exist. Start a new chat.';
        }
        return this.isRunningElsewhere(thread) ? RUN_ON_SERVER_REASON : null;
    }

    //------------------------
    // Turns running on the server - see `RunWatch`
    //------------------------
    /**
     * True if the server runs a turn of the thread that its chat does not follow, with no reply
     * to it yet - see `RunWatch`. Sends then wait, as one would start a second run.
     */
    private isRunningElsewhere(thread: OpenThread): boolean {
        return !!thread?.chatModel && isRunningOnServer(thread.runWatch, this.getRunFacts(thread));
    }

    /** True while the model checks on a thread's turn on its own - see `statusRefreshMs`. */
    private isStatusWatched(thread: OpenThread): boolean {
        return !!thread?.chatModel && isWatchAutomatic(thread.runWatch, this.getRunFacts(thread));
    }

    /** True if the model checks on turns running on the server on its own. */
    private get isCheckingOn(): boolean {
        return this.statusRefreshMs > 0;
    }

    /** What the run watch reads from a thread - see `RunFacts`. */
    private getRunFacts(thread: OpenThread): RunFacts {
        const {chatModel, loadState} = thread;
        return {
            isBusy: chatModel.isBusy,
            isSaved: thread.isSaved,
            isLoaded: loadState === 'loaded',
            isLoadFailed: loadState === 'failed' || loadState === 'notFound',
            // A thread the current list leaves out, as under a search, has no run a check can see.
            isChecked: this.isCheckingOn && some(this.threads, {id: chatModel.threadId}),
            listedRunning: thread.isListedRunning,
            history: getRunHistory(chatModel),
            loadKey: thread.loadKey,
            now: Date.now()
        };
    }

    /**
     * Step a thread's run watch on an event - the one place it changes - and reload the thread's
     * history quietly if the step asks.
     */
    private stepRun(thread: OpenThread, event: RunWatchEvent) {
        if (!thread?.chatModel || thread.isDestroyed) return;
        const {watch, reload} = stepRunWatch(
            thread.runWatch,
            this.getRunFacts(thread),
            event,
            this.statusRefreshTimeoutMs
        );
        thread.setRunWatch(watch);
        if (reload) this.loadHistoryAsync(thread, true);
    }

    /** Record what a list says of a thread's run, and step its watch on it. */
    private noteListing(thread: OpenThread, isRunning: boolean) {
        // A list that holds the thread proves the backend does, as for a first turn that dropped
        // before any event.
        thread.setSaved(true);
        thread.setListedRunning(isRunning);
        this.stepRun(thread, {type: 'listed'});
    }

    /**
     * Check on the turns that run on the server: reload the thread list, if the model checks on
     * any open thread or on any thread the list shows running, then step each thread's watch on
     * the check. A hidden page makes no checks, as Hoist's auto-refresh makes none.
     */
    private async checkStatusAsync() {
        if (!XH.pageIsVisible) return;
        if (
            Object.values(this.openThreads).some(it => this.isStatusWatched(it)) ||
            this.isListedRunChecked()
        ) {
            await this.autoRefreshAsync();
        }
        Object.values(this.openThreads).forEach(it => this.stepRun(it, {type: 'tick'}));
    }

    /**
     * True if the last list shows a thread running that no chat here streams, and that the list
     * first showed running less than `statusRefreshTimeoutMs` ago. A check then reloads the list,
     * so that the thread stops showing as working soon after its run ends, open or not.
     */
    private isListedRunChecked(): boolean {
        const now = Date.now();
        return Object.entries(this.listedRunningSince).some(
            ([id, since]) =>
                !this.openThreads[id]?.conversation.isBusy &&
                now - since < this.statusRefreshTimeoutMs
        );
    }

    @action
    private onThreadIdChange(thread: OpenThread, prevThreadId: string) {
        const {conversation, chatModel} = thread,
            {threadId, isBusy} = conversation;
        if (this.openThreads[prevThreadId] !== thread) return;

        // A conversation changes its thread id mid-turn only to adopt the backend's id for the
        // same thread. Otherwise the app cleared it, or loaded other messages into it, and it
        // holds a new thread.
        if (isBusy) {
            this.rekeyThread(prevThreadId, threadId);
        } else {
            thread.resetLoad();
            // The listing of the thread it held says nothing of the one it holds now.
            thread.setListedRunning(find(this.threads, {id: threadId})?.isRunning ?? null);
            // A cleared chat holds a thread the backend has not seen. Loaded history with a user
            // message is saved - a greeting alone is not. A conversation of the app's own says
            // through its `isSaved`, or holds a loaded thread if it leaves that out. A thread
            // the backend has not seen was started here, and waits for a title. The thread it
            // held keeps only a title already on its way.
            const isSaved = chatModel
                ? some(chatModel.messages, 'isUser')
                : (conversation.isSaved ?? true);
            if (!this.titleWaits.get(prevThreadId)?.isRequested) {
                this.titleWaits.delete(prevThreadId);
            }
            if (!isSaved) this.waitForTitle(threadId);
            thread.setSaved(isSaved);
            this.stepRun(thread, {type: 'reset'});
        }
        this.openThreads = {...omit(this.openThreads, prevThreadId), [threadId]: thread};
        if (this.selectedThreadId === prevThreadId) this.selectedThreadId = threadId;
    }

    /** Note a thread started here as waiting for a title, if the app gives them. */
    private waitForTitle(threadId: string) {
        if (!this.titleThreadFn) return;
        this.titleWaits.set(threadId, {
            threadId,
            isRequested: false,
            renaming: null,
            isRenamed: false,
            titleSaving: null
        });
    }

    /**
     * Ask the app to title a thread started here, once the backend has it and a turn has started
     * in it - a conversation of the app's own may count as saved before either.
     */
    private requestTitleIfReady(thread: OpenThread) {
        const {threadId} = thread.conversation,
            wait = this.titleWaits.get(threadId);
        if (!wait || wait.isRequested || !thread.isSaved || !this.hasThread(threadId)) return;
        wait.isRequested = true;
        this.requestTitleAsync(thread, wait);
    }

    /**
     * Get a title from the app, and save it through the store. A rename by the user wins: the
     * title waits while one saves, and drops if one saved. A failure is logged, with no toast.
     */
    private async requestTitleAsync(thread: OpenThread, wait: TitleWait) {
        const {chatModel} = thread;
        try {
            if (wait.isRenamed) return;
            const text = chatModel ? getTitleText(chatModel.messages) : null,
                title = (await this.titleThreadFn({threadId: wait.threadId, text}))?.trim();
            while (wait.renaming) await wait.renaming;
            // A thread deleted meanwhile drops its wait. One a search hides keeps it. The wait
            // holds the thread's id, which may have changed meanwhile.
            if (!title || this.isDestroyed || wait.isRenamed || !this.isTitleWaiting(wait)) return;

            const {threadId} = wait;
            wait.titleSaving = this.changeThreadsAsync([threadId], {title}, null, () =>
                this.store.renameThreadAsync(threadId, title)
            );
            await wait.titleSaving;
        } catch (e) {
            this.logWarn(`Failed to title thread ${wait.threadId}`, e);
        } finally {
            if (this.isTitleWaiting(wait)) this.titleWaits.delete(wait.threadId);
        }
    }

    /** True if a title wait is still held, not dropped with its thread. */
    private isTitleWaiting(wait: TitleWait): boolean {
        return this.titleWaits.get(wait.threadId) === wait;
    }

    private onBusyChange(thread: OpenThread) {
        const {conversation} = thread,
            {threadId} = conversation;
        this.noteActivity(conversation);
        if (conversation.isBusy) {
            // A new turn: its reply is the one to see now, and the one to check on if it drops.
            this.clearMarks(threadId);
            this.requestTitleIfReady(thread);
            this.stepRun(thread, {type: 'turn'});
            return;
        }
        // The backend has seen the thread once a run of it started. A turn that failed before
        // any response, or stopped before the run started, leaves it unsaved. A conversation of
        // the app's own that does not report `isSaved` counts as saved once a turn ends, unless
        // the turn was cancelled - the store's list decides then.
        const endedEarly = conversation.endedEarly ?? null;
        if (conversation instanceof ChatModelConversation) {
            if (conversation.hasRunStarted) thread.setSaved(true);
        } else if (conversation.isSaved == null && endedEarly?.runEnd !== 'cancelled') {
            thread.setSaved(true);
        }
        // A turn that ended may have left a reply to check on.
        this.stepRun(thread, {type: 'turn'});
        // A turn that pauses for the user has not finished - the thread lists as awaiting.
        if (!conversation.isAwaitingUser) this.noteTurnEnd(threadId, endedEarly);
        // The backend may have set a title, or the thread's place in the list may change.
        this.refreshThreadsSoon();
        // Before the thread closes, which drops a title wait not yet asked - a turn's end may
        // have just saved the thread.
        this.requestTitleIfReady(thread);
        this.closeIdleThreads();
    }

    // Turns that end close together reload the list once.
    @debounced(1000)
    private refreshThreadsSoon() {
        if (!this.isDestroyed) this.refreshAsync();
    }

    /**
     * Mark a thread whose turn ended while the user was not looking at it - another thread was
     * selected, or the selected thread was hidden: as ended early if it did, else as finished
     * away. A turn the user cancelled leaves no mark, as there is no reply to see.
     */
    @action
    private noteTurnEnd(threadId: string, endedEarly: ChatConversationEndedEarly) {
        const isShown = threadId === this.shownThreadId,
            isCancelled = endedEarly?.runEnd === 'cancelled';
        // A cancelled turn the user did not watch leaves no mark, and no wait.
        if (!isShown && isCancelled) return;
        this.seenOnNextList.set(threadId, {listNumber: this.listCount, reportedActivityAt: null});
        if (isShown) {
            this.markSeen(threadId);
            return;
        }
        if (isThreadEndedEarly(endedEarly)) {
            this.endedEarlyHere = {...this.endedEarlyHere, [threadId]: endedEarly};
        } else {
            this.finishedAwayHere = union(this.finishedAwayHere, [threadId]);
        }
    }

    /**
     * Record that the user has seen a thread as of now, or as of its listed activity if that is
     * later - a server's clock may run ahead.
     */
    @action
    private noteSeen(threadId: string, atLeast: number = 0) {
        if (threadId == null) return;
        const listed = find(this.threads, {id: threadId})?.lastActivityAt ?? 0;
        this.raiseSeen(threadId, Math.max(Date.now(), listed, atLeast));
    }

    /**
     * Raise the seen activity of threads whose turn ended here, once the user has seen it end, to
     * the activity the store lists for them - see `seenOnNextList`. Only a list requested after
     * the turn ended counts, and a thread the user has not seen keeps waiting. An unfiltered list
     * that leaves a thread out ends its wait.
     */
    @action
    private noteSeenFromList(threads: ChatThreadSummary[], listNumber: number, search: string) {
        const byId = keyBy(threads, 'id');
        this.seenOnNextList.forEach((wait, id) => {
            if (listNumber < wait.listNumber) return;
            const listed = byId[id];
            if (!listed && search != null) return;
            if (!listed) {
                this.seenOnNextList.delete(id);
                return;
            }
            // Not until the user has seen the turn end. The seeing then takes the latest
            // reported activity - even if a search hides the thread by then.
            if (this.hasUnseenMark(id)) {
                wait.reportedActivityAt = listed.lastActivityAt ?? 0;
                return;
            }
            this.seenOnNextList.delete(id);
            this.raiseSeen(id, listed.lastActivityAt ?? 0);
        });
    }

    /** Raise a thread's seen activity to a time, if later. */
    @action
    private raiseSeen(threadId: string, activityAt: number) {
        if (activityAt <= (this.seenActivityAt[threadId] ?? -Infinity)) return;
        this.seenActivityAt = {...this.seenActivityAt, [threadId]: activityAt};
    }

    @action
    private setSelectedThreadId(threadId: string) {
        // Seen follows the shown thread, in its reaction.
        this.selectedThreadId = threadId;
        this.loadTask.clear();
        this.closeIdleThreads();
    }

    /**
     * Record that the user has seen a thread as of now, and clear its marks. A turn that ended
     * here and that a list has reported meanwhile counts as seen at the activity it reported.
     * One not yet reported keeps its wait - see `seenOnNextList`.
     */
    @action
    private markSeen(threadId: string) {
        if (threadId == null) return;
        const wait = this.seenOnNextList.get(threadId);
        this.noteSeen(threadId, wait?.reportedActivityAt ?? 0);
        if (wait?.reportedActivityAt != null) {
            this.seenOnNextList.delete(threadId);
        } else if (!wait && !this.hasThread(threadId)) {
            // Seen before its first list, as from a deep link: that list may date its activity
            // after now, by a server clock that runs ahead.
            this.seenOnNextList.set(threadId, {
                listNumber: this.listCount,
                reportedActivityAt: null
            });
        }
        this.clearMarks(threadId);
    }

    /** Clear a thread's new-reply and ended-early marks. */
    @action
    private clearMarks(threadId: string) {
        if (this.finishedAwayHere.includes(threadId)) {
            this.finishedAwayHere = without(this.finishedAwayHere, threadId);
        }
        if (this.endedEarlyHere[threadId]) {
            this.endedEarlyHere = omit(this.endedEarlyHere, threadId);
        }
    }

    /** True if a thread carries a mark for a turn the user has not seen end. */
    private hasUnseenMark(threadId: string): boolean {
        return this.finishedAwayHere.includes(threadId) || !!this.endedEarlyHere[threadId];
    }

    @action
    private putOpenThread(threadId: string, thread: OpenThread) {
        this.openThreads = {...this.openThreads, [threadId]: thread};
    }

    /**
     * Close the chats that are not selected, and neither run a turn nor wait for the user, keeping
     * their drafts. A chat whose turn ended early in the background stays open until the user has
     * seen it, as a backend may not store a failed turn, and the chat holds its error and Retry.
     */
    @action
    private closeIdleThreads() {
        const idle = pickBy(
            this.openThreads,
            (thread, id) =>
                id !== this.selectedThreadId &&
                !thread.conversation.isBusy &&
                !thread.conversation.isAwaitingUser &&
                !this.endedEarlyHere[id]
        );
        if (isEmpty(idle)) return;

        // A thread the backend never saw can never be listed or opened again, so its drafts go.
        const unsavedIds: string[] = [];
        Object.entries(idle).forEach(([id, thread]) => {
            // A thread left before it was asked for a title never gets one: it opens from the
            // list next time.
            if (!this.titleWaits.get(id)?.isRequested) this.titleWaits.delete(id);
            if (this.isThreadSaved(thread)) {
                const {conversation} = thread;
                if (conversation instanceof ChatModelConversation) conversation.saveDraft(id);
            } else {
                unsavedIds.push(id);
            }
            thread.destroy();
        });
        // After the chats close, as a composer saves its draft when destroyed. The row of an
        // unsaved thread goes too: no list can bring the thread back, and no store can open it.
        if (!isEmpty(unsavedIds)) {
            ChatKit.clearLocalData(unsavedIds);
            this.localThreads = this.localThreads.filter(it => !unsavedIds.includes(it.id));
            unsavedIds.forEach(id => {
                this.seenOnNextList.delete(id);
                this.titleWaits.delete(id);
            });
        }
        this.openThreads = omit(this.openThreads, keys(idle));
    }

    /** True if the backend may have a thread: saved by its chat, or listed by the store. */
    private isThreadSaved(thread: OpenThread): boolean {
        const {threadId} = thread.conversation;
        return thread.isSaved || some(this.listedThreads, {id: threadId});
    }

    /**
     * Close the chats of threads being deleted, stopping any turn, and drop their drafts - from
     * memory and from local storage.
     */
    @action
    private closeThreads(threadIds: string[]) {
        threadIds.forEach(id => {
            const thread = this.openThreads[id];
            thread?.conversation.stop();
            thread?.destroy();
            this.drafts.remove(id);
            this.seenOnNextList.delete(id);
            this.titleWaits.delete(id);
            if (this.lastShownId === id) this.lastShownId = null;
        });
        // After the chats close, as a composer saves its draft when destroyed.
        ChatKit.clearLocalData(threadIds);
        this.openThreads = omit(this.openThreads, threadIds);
        this.finishedAwayHere = difference(this.finishedAwayHere, threadIds);
        this.endedEarlyHere = omit(this.endedEarlyHere, threadIds);
    }

    //------------------------
    // History
    //------------------------
    /**
     * Load a thread's history. Each load ends with an event for the thread's run watch, whether
     * it applied or not.
     *
     * @param isQuiet - true for a reload the run watch asked for. The thread shows no load in
     *      progress, and a failed reload is logged, leaving the thread as it was.
     */
    private async loadHistoryAsync(thread: OpenThread, isQuiet: boolean = false) {
        const {threadId} = thread.conversation,
            loadKey = thread.beginLoad(isQuiet);
        if (isQuiet) this.stepRun(thread, {type: 'reloadStarted', key: loadKey});

        try {
            const {conversation} = thread,
                isApplied = isQuiet
                    ? await (conversation as ChatModelConversation).checkAsync()
                    : await conversation.loadAsync().linkTo(this.loadTask),
                isCurrent = thread.isLoadCurrent(loadKey);
            if (isCurrent && !isQuiet) thread.endLoad();
            // An app's own conversation reports nothing, and applies what it loads.
            this.stepRun(thread, {
                type: 'loaded',
                key: loadKey,
                isApplied: isCurrent && isApplied !== false
            });
        } catch (e) {
            const isCurrent = thread.isLoadCurrent(loadKey);
            if (!isCurrent) {
                this.logWarn(`Discarded a failed load of thread ${threadId}, no longer open`, e);
            } else if (isNotFound(e)) {
                thread.endLoadNotFound();
            } else if (isQuiet) {
                this.logWarn(`Failed to check on the run of thread ${threadId}`, e);
            } else {
                thread.endLoad(e);
                XH.handleException(e, {showAlert: false});
            }
            this.stepRun(thread, {type: 'loadFailed', key: loadKey});
        }
    }

    //------------------------
    // Thread list
    //------------------------
    @action
    private setListError(e: Error) {
        this.listError = e;
    }

    @action
    private applyThreadPage(page: ChatThreadPage, listNumber: number) {
        const threads = page.threads ?? [];
        this.appliedListNumber = listNumber;
        this.listedSearch = this.searchQuery;
        this.listedThreads = threads;
        const now = Date.now(),
            since = this.listedRunningSince;
        this.listedRunningSince = Object.fromEntries(
            threads.filter(it => it.isRunning).map(it => [it.id, since[it.id] ?? now])
        );
        threads.forEach(it => {
            const thread = this.openThreads[it.id];
            if (!thread) return;
            this.noteListing(thread, !!it.isRunning);
        });
        this.localThreads = differenceBy(this.localThreads, threads, 'id');
        this.noteSeenFromList(threads, listNumber, this.listedSearch);
        this.pendingChanges = this.pendingChanges.filter(it => listNumber < it.doneBefore);
        this.listError = null;
    }

    /**
     * Change threads at once, then in the store. The change shows until a list requested after
     * the store call ended applies - so a list already in flight cannot undo it - and is dropped
     * at once if the call fails.
     *
     * @param changes - fields to change, or null to delete the threads.
     * @param failureMessage - toast for a failure, or null to log it only.
     * @returns true if the store saved the change.
     */
    private async changeThreadsAsync(
        threadIds: string[],
        changes: Partial<ChatThreadSummary>,
        failureMessage: string,
        saveAsync: () => Promise<void>
    ): Promise<boolean> {
        const pending = threadIds.map(threadId => ({threadId, changes, doneBefore: Infinity}));
        this.addPendingChanges(pending);
        try {
            await saveAsync();
            this.commitPendingChanges(pending);
            return true;
        } catch (e) {
            this.dropPendingChanges(pending);
            if (failureMessage) {
                XH.handleException(e, {message: failureMessage, alertType: 'toast'});
            } else {
                this.logWarn('Failed to save a change to threads', threadIds, e);
            }
            return false;
        }
    }

    @action
    private addPendingChanges(changes: PendingChange[]) {
        this.pendingChanges = [...this.pendingChanges, ...changes];
    }

    /** Apply succeeded changes to the threads, and keep them only until the next list. */
    @action
    private commitPendingChanges(changes: PendingChange[]) {
        changes.forEach(change => {
            change.doneBefore = this.listCount;
            this.listedThreads = compact(this.listedThreads.map(it => applyChange(it, change)));
            this.localThreads = compact(this.localThreads.map(it => applyChange(it, change)));
        });
    }

    @action
    private dropPendingChanges(changes: PendingChange[]) {
        this.pendingChanges = difference(this.pendingChanges, changes);
    }

    /**
     * Record activity in a conversation's thread, adding a summary for a thread not listed yet.
     * A turn that starts makes the store's last run end stale, until the next list.
     */
    @action
    private noteActivity(conversation: ChatConversation) {
        const {threadId, isBusy} = conversation,
            lastActivityAt = Date.now();
        if (this.hasThread(threadId)) {
            this.updateThread(
                threadId,
                isBusy ? {lastActivityAt, lastRunEnd: null, lastRunReason: null} : {lastActivityAt}
            );
            return;
        }

        const title = conversation.title || UNTITLED_THREAD;
        this.localThreads = [
            {id: threadId, title, lastActivityAt, createdAt: lastActivityAt},
            ...this.localThreads
        ];
    }

    private hasThread(threadId: string): boolean {
        return some(this.listedThreads, {id: threadId}) || some(this.localThreads, {id: threadId});
    }

    @action
    private updateThread(threadId: string, changes: Partial<ChatThreadSummary>) {
        const update = (thread: ChatThreadSummary) =>
            thread.id === threadId ? {...thread, ...changes} : thread;
        this.listedThreads = this.listedThreads.map(update);
        this.localThreads = this.localThreads.map(update);
    }

    /** Give a thread the id its chat adopted, merging it into any summary listed under that id. */
    @action
    private rekeyThread(prevThreadId: string, threadId: string) {
        // What this model holds by thread id. A conversation may adopt its id and start its
        // turn in one action, so a mark may still sit under the old id. A seen time under the
        // new id, for a thread the store already listed, stays if later.
        if (this.lastShownId === prevThreadId) this.lastShownId = threadId;
        const seen = this.seenActivityAt[prevThreadId];
        if (seen != null) {
            this.seenActivityAt = omit(this.seenActivityAt, prevThreadId);
            this.raiseSeen(threadId, seen);
        }
        if (this.finishedAwayHere.includes(prevThreadId)) {
            this.finishedAwayHere = union(without(this.finishedAwayHere, prevThreadId), [threadId]);
        }
        this.endedEarlyHere = rekeyRecord(this.endedEarlyHere, prevThreadId, threadId);
        if (this.seenOnNextList.has(prevThreadId)) {
            this.seenOnNextList.set(threadId, this.seenOnNextList.get(prevThreadId));
            this.seenOnNextList.delete(prevThreadId);
        }
        const titleWait = this.titleWaits.get(prevThreadId);
        if (titleWait) {
            titleWait.threadId = threadId;
            this.titleWaits.set(threadId, titleWait);
            this.titleWaits.delete(prevThreadId);
        }
        const isListed = this.hasThread(threadId),
            rekey = (thread: ChatThreadSummary) =>
                thread.id === prevThreadId ? {...thread, id: threadId} : thread,
            keep = (thread: ChatThreadSummary) => !isListed || thread.id !== prevThreadId;

        this.listedThreads = this.listedThreads.filter(keep).map(rekey);
        this.localThreads = this.localThreads.filter(keep).map(rekey);
        // Changed in place, so that the store call that made a change still ends it.
        this.pendingChanges.forEach(it => {
            if (it.threadId === prevThreadId) it.threadId = threadId;
        });
        this.pendingChanges = [...this.pendingChanges];
    }

    //------------------------
    // Route binding
    //------------------------
    /** The thread id in the route's parameter, or null - with a `route`, on it or not. */
    private get routeThreadIdParam(): string {
        return this.route ? (XH.routerState?.params?.[this.route.param] ?? null) : null;
    }

    @computed
    private get isOnRoute(): boolean {
        const name = XH.routerState?.name,
            routeName = this.route.name;
        return name === routeName || !!name?.startsWith(routeName + '.');
    }

    /**
     * Select the thread in the route. A route with no thread takes the selection. Off the route,
     * the selection stays, hidden, for the user's return.
     */
    private syncFromRoute() {
        if (!this.isOnRoute) return;

        const threadId = this.routeThreadIdParam;
        if (threadId == null) {
            this.syncToRoute();
        } else if (threadId !== this.selectedThreadId) {
            this.selectThreadAsync(threadId);
        }
    }

    /**
     * The thread id for the route: the selected thread's, once the backend may have it - see
     * `OpenThread.isSaved` - else null, which leaves the route on its base path.
     */
    @computed
    private get routeThreadId(): string {
        const {selectedThreadId: threadId, selectedThread: thread} = this;
        return thread && this.isThreadSaved(thread) ? threadId : null;
    }

    /** Put the selected thread in the route, replacing the current history entry. */
    private syncToRoute() {
        if (!this.isOnRoute) return;

        const {name, params} = XH.routerState,
            {param, threadRoute} = this.route,
            threadId = this.routeThreadId;
        if (this.routeThreadIdParam === threadId) return;

        const target = threadRoute ? (threadId ? threadRoute : this.route.name) : name;
        XH.navigate(
            target,
            {...omit(params, param), ...(threadId ? {[param]: threadId} : {})},
            {replace: true}
        );
    }
}

//------------------
// Implementation
//------------------
/** Wait after the search changes before the list reloads. */
const SEARCH_DEBOUNCE_MS = 300;

/** Wait after the selection shows before it counts as seen - the next tick. */
const SEEN_ON_SHOW_MS = 0;

/** A record with one key moved to another, or the same record if it has no such key. */
function rekeyRecord<T>(
    record: Record<string, T>,
    prevKey: string,
    key: string
): Record<string, T> {
    return prevKey in record ? mapKeys(record, (_, k) => (k === prevKey ? key : k)) : record;
}

/** True for a turn that failed or was interrupted - the ends a thread list marks. */
function isThreadEndedEarly(
    endedEarly: ChatConversationEndedEarly
): endedEarly is ChatThreadEndedEarly {
    return isEndedEarlyRunEnd(endedEarly?.runEnd);
}

/** True for a run end a thread list marks. */
function isEndedEarlyRunEnd(runEnd: string): runEnd is ChatThreadEndedEarly['runEnd'] {
    return runEnd === 'failed' || runEnd === 'interrupted';
}

/** A turn that ended here, waiting to count as seen at the activity a list gives it. */
interface TurnEndWait {
    /** Number of the first list request that can report the turn. */
    listNumber: number;

    /** The activity a list reported for the turn before the user saw it end, or null. */
    reportedActivityAt: number;
}

/** A thread started here, waiting for a title from `titleThreadAsync` - see `titleWaits`. */
interface TitleWait {
    /** Id of the thread, which moves with the thread's id - see `rekeyThread`. */
    threadId: string;

    /** True once the model asked the app for the title. */
    isRequested: boolean;

    /** The latest rename by the user while it saves, resolving true if the store saved it. */
    renaming: Promise<boolean>;

    /** True once the store saved a rename by the user. The title then drops. */
    isRenamed: boolean;

    /** The save of the title from `titleThreadAsync`, while the store saves it. */
    titleSaving: Promise<boolean>;
}

/** A rename or delete, laid over the threads - see `changeThreadsAsync`. */
interface PendingChange {
    threadId: string;

    /** Fields changed, or null for a delete. */
    changes: Partial<ChatThreadSummary>;

    /** Number of the first list requested after the store call succeeded, or Infinity. */
    doneBefore: number;
}

/** A thread with a change applied, or null if the change deletes it. */
function applyChange(thread: ChatThreadSummary, change: PendingChange): ChatThreadSummary {
    if (thread.id !== change.threadId) return thread;
    return change.changes ? {...thread, ...change.changes} : null;
}

function applyChanges(thread: ChatThreadSummary, changes: PendingChange[]): ChatThreadSummary {
    return changes.reduce((ret, change) => ret && applyChange(ret, change), thread);
}

/** What a chat's history ends with, as the run watch reads it - see `RunHistory`. */
function getRunHistory(chatModel: ChatModel): RunHistory {
    const {lastMessage} = chatModel;
    if (!lastMessage) return 'empty';
    if (lastMessage.isUser) return 'question';
    if (getChatReplyStatus({message: lastMessage}) === 'detached') return 'detached';
    if (lastMessage.status === 'error' && !isChatRetrySafe(lastMessage, chatModel.historyMode)) {
        return 'unsafeFailure';
    }
    return 'replied';
}

/**
 * The text to title a new thread from, once the backend has it, or null. It is the user's first
 * message, unless an earlier turn failed before it reached the backend. A message that stopped the
 * reply to another follows on from that one.
 */
function getTitleText(messages: ChatMessage[]): string {
    let idx = findLastIndex(messages, it => it.isUser);
    while (isStoppedBySend(messages[idx - 1], messages[idx])) idx -= 2;
    return messages[idx]?.text ?? null;
}
