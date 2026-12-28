import type {ReactElement, ReactNode} from 'react';
import type {ChatMessage} from './message/ChatMessage';
import type {ChatModel} from './ChatModel';
import {XH} from '@xh/hoist/core';
import {Icon} from '@xh/hoist/icon';
import {CHAT_STORAGE_PREFIX, chatDraftKey} from './impl/localData';

/**
 * Kit-wide settings - see {@link ChatKit.defaults}. A setting that belongs to one component sits
 * in that component's own `defaults` instead.
 */
export interface ChatKitDefaults {
    /**
     * Returns the icon that marks the assistant - in a reply's header and the empty state.
     * Called for each use, so that each gets its own element. A component's
     * `assistantIcon` prop overrides it. Default `() => Icon.ai()`, Hoist's sparkles.
     */
    assistantIcon: () => ReactElement;

    /**
     * What a chat spinner does under reduced motion - when the browser reports
     * `prefers-reduced-motion: reduce`, or inside an element with class `xh-chat--reduced-motion`.
     *
     *  - `static` - a static icon replaces the spinner, inside chat only. The words and the
     *    ticking elapsed time still say the reply is busy.
     *  - `spin` - the spinner keeps spinning, as Hoist's own spinner always does. Suits apps used
     *    over Citrix, where sessions often report reduced motion. To keep every cue moving, the
     *    caret and the shimmer too, add `xh-chat--motion` to an ancestor of the chat instead.
     *
     * Default 'static'.
     */
    reducedMotionSpinner: 'static' | 'spin';

    /**
     * Milliseconds without data from the server - heartbeats included - after which a reply in
     * progress shows as stalled. A soft state: the reply keeps running, and the next byte clears
     * it. Set the transport's `idleTimeout`, the hard failure, longer than this.
     * `ChatModelConfig.stallAfterMs` overrides it for one chat. Default 30,000.
     */
    stallAfterMs: number;

    /**
     * Milliseconds between the checks that `ChatThreadsModel` makes on a turn that runs on the
     * server while its chat does not follow it, as after a page reload. It makes them for an open
     * thread, and for any thread the list shows working. Each check reloads the thread list, and
     * an open thread's history once the list shows its run done. Null to check only when the user
     * clicks Refresh Status. `ChatThreadsConfig.statusRefreshMs` overrides it for one model.
     * Default 5,000.
     */
    statusRefreshMs: number;

    /**
     * Milliseconds after which `ChatThreadsModel` stops checking on a turn that runs on the
     * server, and offers Refresh Status instead. A thread the list shows working counts from the
     * first list that showed it so. `ChatThreadsConfig.statusRefreshTimeoutMs`
     * overrides it for one model. Default 1,800,000 - 30 minutes.
     */
    statusRefreshTimeoutMs: number;

    /**
     * Where the composer keeps its unsent draft text.
     *
     *  - `local` - in local storage, per thread, through `XH.localStorageService`, which keys it
     *    by app and user, so no other user sees it. A draft survives a reload, and shows "Draft
     *    from 10:31 restored" when it comes back.
     *  - `memory` - in the composer only, lost with the page.
     *
     * Attachments always stay in memory. `ChatComposerConfig.drafts` overrides it for one
     * composer. Default 'local'.
     */
    drafts: 'local' | 'memory';

    /**
     * Widest chat, in pixels, that shows at compact density, as when docked at the side of an app.
     * `ChatPanel` and `ChatWorkspace` measure their own width and add `xh-chat--compact` at this
     * width or less. Null to never add it - an app can still add the class itself. Read as each
     * chat resizes. Default 380.
     */
    compactMaxWidth: number;

    /**
     * Key combos for the chat's keyboard shortcuts - see {@link ChatShortcuts}. Set them before the
     * chat components render.
     */
    shortcuts: ChatShortcuts;

    /**
     * Most body rows a markdown table shows in full - in a reply, its reasoning or a tool's
     * output. A longer table shows this many rows in a card, with a row count and Show All. Read
     * as each table renders. Default 100.
     */
    markdownTableMaxRows: number;

    /**
     * Renders the cue that a reply shows while it waits for its first content, when its list
     * leaves out reply headers - `ChatMessageListProps.showMessageHeader`. Null for the kit's
     * own: the reply's live status, as "Thinking 3s" with a spinner. Called as the body of a
     * component of its own, so it may call React hooks. Its output sits in the reply's body, in
     * `.xh-chat-message__working`, with no kit styles. Add no live region to it: the chat's
     * announcer already reads a reply's progress. Default null.
     */
    workingCue: (context: ChatWorkingCueContext) => ReactNode;

    /**
     * True if the app's data source sorts - set it to match `ChatDataSource.sorts`. The table and
     * chart specs by reference then tell the model that a result over their row limit may take a
     * sort. The catalog cannot see the source, which each chat holds, so this tells its prompt
     * which views a large result allows. The catalog writes it into its prompt once, as it is
     * built, so set it first. A spec's own `sourceSorts` overrides it. Default false.
     */
    sourceSorts: boolean;
}

/** Passed to `ChatKit.defaults.workingCue`. */
export interface ChatWorkingCueContext {
    /** The reply that waits for its first content. */
    message: ChatMessage;

    /** The chat that runs it. */
    chatModel: ChatModel;
}

/**
 * Key combos for the chat's keyboard shortcuts, in the format of Hoist's `useHotkeys`, such as
 * `mod+shift+o`. Set an action to null to drop its shortcut.
 */
export interface ChatShortcuts {
    /** Start a new chat, in a workspace. Default `mod+shift+o`. */
    newChat: string;

    /** Focus the composer, when focus is not in a text field. Default `/`. */
    focusComposer: string;

    /** Move focus to the next region, with Shift to go back. Default `f6`. */
    cycleRegions: string;

    /** Show or hide the thread sidebar of a workspace. Default null. */
    toggleSidebar: string;
}

/**
 * Settings that span the kit's components, as `static defaults`, after the pattern of Hoist's
 * `GridModel.defaults`. Set fields once at startup, in the app's `AppModel` or `Bootstrap.ts`:
 *
 * ```ts
 * ChatKit.defaults.stallAfterMs = 45_000;
 * ChatKit.defaults.shortcuts.newChat = null;
 * ```
 *
 * Instance config and component props always win over these defaults.
 */
export class ChatKit {
    /** Kit-wide settings - see {@link ChatKitDefaults}. */
    static defaults: ChatKitDefaults = {
        assistantIcon: () => Icon.ai(),
        reducedMotionSpinner: 'static',
        stallAfterMs: 30_000,
        statusRefreshMs: 5_000,
        statusRefreshTimeoutMs: 1_800_000,
        drafts: 'local',
        compactMaxWidth: 380,
        shortcuts: {
            newChat: 'mod+shift+o',
            focusComposer: '/',
            cycleRegions: 'f6',
            toggleSidebar: null
        },
        markdownTableMaxRows: 100,
        workingCue: null,
        sourceSorts: false
    };

    /**
     * Remove the kit's local data for the current user: all of it, such as every composer draft,
     * or the drafts of the given threads. `XH.localStorageService` keys the data by app and user,
     * so an app need not call this on logout. Call it for a "forget my drafts" action, or for
     * threads the app deletes outside a `ChatThreadsModel`, which clears its own.
     *
     * @param threadIds - threads to remove the drafts of. Default all of the kit's data.
     */
    static clearLocalData(threadIds: string[] = null) {
        const storage = XH.localStorageService;
        if (!storage) return;
        if (threadIds) {
            threadIds.forEach(id => storage.remove(chatDraftKey(id)));
        } else {
            storage.removeIf(key => key.startsWith(CHAT_STORAGE_PREFIX));
        }
    }
}
