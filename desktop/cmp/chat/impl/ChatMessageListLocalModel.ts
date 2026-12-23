import {findLast, findLastIndex, isEqual, last} from 'lodash';
import type {KeyboardEvent, MouseEvent, WheelEvent} from 'react';
import {HoistModel, type PlainObject} from '@xh/hoist/core';
import {action, observable} from '@xh/hoist/mobx';
import {createObservableRef} from '@xh/hoist/utils/react';
import {
    chatAnnouncer,
    type ChatMessage,
    type ChatModel,
    type ChatTranscript,
    isChatModel
} from '../../../../core';
import {formatReplyAnnouncement} from './ReplyAnnouncement';
import {getCarriedReplies} from './StoppedReplies';

/**
 * Local model for a ChatMessageList: the stick-to-bottom scroll rules, the edit state, the keys
 * that move between messages and stop a reply, and the announcement of each reply that finishes
 * while the list shows it.
 *
 * While a reply streams, the list stays scrolled to the bottom, so the reply stays in view. A
 * scroll or wheel up releases it, so the user can read back. Scrolling back to within a few pixels
 * of the bottom, or sending a message, sticks it again. Content the user opens stays where it is,
 * unless it is in the last message of a list at the bottom - which then follows it down, so that
 * it opens into view rather than below the fold.
 *
 * @internal
 */
export class ChatMessageListLocalModel extends HoistModel {
    override xhImpl = true;

    /** The conversation the list shows - its `host` prop, else its `ChatModel`. */
    get host(): ChatTranscript {
        const {host, model} = this.componentProps as PlainObject;
        return host ?? model;
    }

    /** The chat the list shows, or null for a plain transcript. */
    get chatModel(): ChatModel {
        const {host} = this;
        return isChatModel(host) ? host : null;
    }

    readonly viewportRef = createObservableRef<HTMLDivElement>();

    /** False while the user has scrolled well away from the bottom. (observable) */
    @observable accessor isAtBottom = true;

    /** Id of the user message being edited, if any. (observable) */
    @observable accessor editingId: string = null;

    /** True while the list follows new content at the bottom. */
    get isSticky(): boolean {
        return this._isSticky;
    }

    override onLinked() {
        // Return to the bottom whenever the user sends a message, even if scrolled up. After the
        // list has drawn the new messages, so that a history load lands at its end too.
        this.addReaction({
            track: () => findLast(this.host?.messages, 'isUser')?.id,
            run: () => this.scrollToBottom(),
            debounce: 0
        });

        // Show the end of a finished reply - its action bar appears as the turn ends.
        this.addReaction({
            track: () => this.chatModel?.isBusy,
            run: isBusy => {
                if (!isBusy && this._isSticky) this.scrollToBottom();
            },
            debounce: 0
        });

        // Follow a reply the server writes, when a check shows it on its way or loads it in the
        // placeholder's place - with no turn here, nothing else moves the list.
        this.addReaction({
            track: () => [last(this.host?.messages)?.id, !!this.chatModel?.isRunningOnServer],
            run: () => {
                if (this._isSticky) this.scrollToBottom();
            },
            equals: 'structural',
            debounce: 0
        });

        // Read a reply once, as it finishes - never a reply loaded as history.
        this.addReaction({
            track: () => last(this.host?.messages),
            run: (message, prev) => this.announceFinished(message, prev)
        });
    }

    /**
     * The replies to show as part of a later one, by its id - see `getCarriedReplies()`. Empty
     * unless the list has `mergeStopAndSend`.
     */
    getCarriedReplies(): Map<string, ChatMessage[]> {
        const {mergeStopAndSend} = this.componentProps as PlainObject;
        if (!mergeStopAndSend) return NONE_CARRIED;

        // Keep each entry while the replies it holds stay, so that they skip render as the last
        // reply streams.
        const messages = this.host?.messages ?? [],
            stopped = messages.filter(it => it.isAssistant && it.status === 'aborted'),
            next = getCarriedReplies(messages),
            isSame =
                isEqual([...next.keys()], [...this.carriedReplies.keys()]) &&
                stopped.length === this.carriedFrom.length &&
                stopped.every((it, idx) => it === this.carriedFrom[idx]);
        if (!isSame) {
            this.carriedReplies = next;
            this.carriedFrom = stopped;
        }
        return this.carriedReplies;
    }

    scrollToBottom(smooth: boolean = false) {
        const el = this.viewportRef.current;
        if (!el) return;
        this._isSticky = true;
        el.scrollTo({top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto'});
        this.setIsAtBottom(true);
    }

    onScroll = () => {
        const el = this.viewportRef.current;
        if (!el) return;

        // Content that shrinks while at the bottom also lowers scrollTop, so test distance first.
        const {scrollTop} = el,
            distance = el.scrollHeight - scrollTop - el.clientHeight;
        if (distance <= STICK_THRESHOLD_PX) {
            this._isSticky = true;
        } else if (scrollTop < this.lastScrollTop) {
            this._isSticky = false;
        }
        this.lastScrollTop = scrollTop;
        this.setIsAtBottom(this._isSticky || distance <= BUTTON_THRESHOLD_PX);
    };

    // A wheel up escapes at once, before the scroll it causes lands - but only once the content
    // overflows. Before that the wheel scrolls nothing, and no scroll would ever re-stick the list.
    onWheel = (e: WheelEvent) => {
        const el = this.viewportRef.current;
        if (e.deltaY < 0 && el && el.scrollHeight > el.clientHeight) this._isSticky = false;
    };

    // Content grows below the fold as a reply streams, so follow it then. Otherwise content grows
    // because the user opened something - a tool call, say - which must stay where it is, unless
    // it is in the last message, which would otherwise open out of view.
    onContentResize = () => {
        const isOpeningLast = this.lastClickAt > Date.now() - OPEN_FOLLOW_MS;
        this.followContent(!!this.chatModel?.isBusy || isOpeningLast);
    };

    onClickCapture = (e: MouseEvent) => {
        const isInLast = !!(e.target as Element).closest?.('.xh-chat-message--last');
        this.lastClickAt = isInLast ? Date.now() : 0;
    };
    onViewportResize = () => this.followContent(true);

    // An image that loads after its message drew grows the content with no user action behind
    // it. Follow it, so that an image at the end of a finished reply does not land out of view.
    onLoadCapture = () => this.followContent(true);

    onEditingChange = (message: ChatMessage, isEditing: boolean) => {
        this.setEditingId(isEditing ? message.id : null);
    };

    /** Edit the user message that asked for a reply - Edit Prompt on a failed reply. */
    onEditPrompt = (reply: ChatMessage) => {
        const {messages} = this.host,
            idx = findLastIndex(messages, it => it.isUser, messages.indexOf(reply));
        if (idx >= 0) this.setEditingId(messages[idx].id);
    };

    // Escape stops a reply in progress, unless an element within took the key - a popup, an edit
    // box or a feedback form, which close or cancel instead. Focus then goes to the composer, as
    // after a click on Stop. With a message focused, Up and Down move to the one before or after.
    onKeyDown = (e: KeyboardEvent) => {
        if (e.defaultPrevented) return;
        const {chatModel} = this;
        if (e.key === 'Escape' && chatModel?.isBusy) {
            e.preventDefault();
            chatModel.stop();
            chatModel.composerModel.focus();
            return;
        }

        const target = e.target as HTMLElement;
        if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || !isMessageElement(target)) return;
        const articles = Array.from(
                this.viewportRef.current?.querySelectorAll<HTMLElement>(MESSAGE_SELECTOR) ?? []
            ),
            next = articles[articles.indexOf(target) + (e.key === 'ArrowUp' ? -1 : 1)];
        if (next) {
            e.preventDefault();
            next.focus();
        }
    };

    //------------------
    // Implementation
    //------------------
    private _isSticky = true;
    private carriedReplies: Map<string, ChatMessage[]> = NONE_CARRIED;

    /** The stopped replies that `carriedReplies` was built from. */
    private carriedFrom: ChatMessage[] = [];
    private lastScrollTop = 0;

    /** When the user last clicked in the last message, or 0. */
    private lastClickAt = 0;

    private announceFinished(message: ChatMessage, prev: ChatMessage) {
        if (!message?.isAssistant || message.id !== prev?.id || !prev.isStreaming) return;

        if (message.status === 'complete') {
            const name = (this.componentProps as PlainObject).assistantName ?? 'Assistant';
            const carried = this.getCarriedReplies().get(message.id);
            chatAnnouncer.announce(formatReplyAnnouncement(message, name, this.host, carried));
        } else if (message.status === 'aborted' && !message.metadata.detached) {
            chatAnnouncer.announce('Reply stopped.');
        }
    }

    @action
    private setEditingId(id: string) {
        this.editingId = id;
    }

    @action
    private setIsAtBottom(isAtBottom: boolean) {
        this.isAtBottom = isAtBottom;
    }

    private followContent(follow: boolean) {
        if (this._isSticky && follow) {
            this.scrollToBottom();
        } else {
            this.onScroll();
        }
    }
}

const NONE_CARRIED: Map<string, ChatMessage[]> = new Map();

// A message, as the focusable article its view renders.
const MESSAGE_SELECTOR = '.xh-chat-message[role="article"]';

function isMessageElement(el: HTMLElement): boolean {
    return !!el?.matches?.(MESSAGE_SELECTOR);
}

// Within this distance of the bottom, the list sticks to the bottom as content grows.
const STICK_THRESHOLD_PX = 8;

// Content that grows this soon after a click in the last message is content the user opened.
const OPEN_FOLLOW_MS = 1000;

// Beyond this distance from the bottom, the scroll-to-bottom button shows.
const BUTTON_THRESHOLD_PX = 80;
