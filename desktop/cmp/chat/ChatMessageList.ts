import {type ReactElement, type ReactNode, useContext} from 'react';
import {div, vbox} from '@xh/hoist/cmp/layout';
import {type BoxProps, hoistCmp, type HoistProps, useLocalModel, uses} from '@xh/hoist/core';
import {button} from '@xh/hoist/cmp/button';
import {Icon} from '@xh/hoist/icon';
import {throwIf} from '@xh/hoist/utils/js';
import {useComposedRefs, useOnResize} from '@xh/hoist/utils/react';
import type {
    ChatImagePolicy,
    ChatMarkdownComponents,
    ChatMarkdownPlugins
} from '../../../cmp/markdown';
import {type ChatMessage, ChatModel, type ChatTranscript, isChatModel} from '../../../core';
import {isReplyNotSent} from '../../../core/impl/messageUtils';
import '../../../styles/vars.scss';
import {chatEmptyState} from './ChatEmptyState';
import './ChatMessageList.scss';
import {
    type ChatMessageRenderFn,
    type ChatSourceClickHandler,
    chatMessageView
} from './ChatMessageView';
import type {ChatSuggestion} from './ChatSuggestions';
import {chatAnnouncerRegions} from './impl/ChatAnnouncerRegions';
import {chatErrorBoundary} from './ChatErrorBoundary';
import {chatStatusCue} from './ChatStatusCue';
import {ChatMessageListLocalModel} from './impl/ChatMessageListLocalModel';
import {FileDropZoneContext, refuseFileDrop} from './impl/FileDrop';
import {getFailureCause} from './impl/ReplyFailure';

/** Props for {@link ChatMessageList}. */
export interface ChatMessageListProps extends HoistProps<ChatModel>, BoxProps {
    /**
     * A read-only conversation to show in place of a `ChatModel` - an app's own
     * {@link ChatTranscript}. Default the list's `ChatModel`, from props or context.
     */
    host?: ChatTranscript;

    /** Content to show when the conversation has no messages, in place of the default. */
    emptyState?: ReactNode;

    /**
     * Suggested prompts for the default empty state. They fill the chat's composer, and show only
     * when the list shows a `ChatModel`.
     */
    suggestions?: Array<ChatSuggestion | string>;

    /** Name shown on assistant messages. Default 'Assistant'. */
    assistantName?: string;

    /** Icon shown on assistant messages. Default from `ChatKit.defaults.assistantIcon`. */
    assistantIcon?: ReactElement;

    /**
     * Components to render in place of standard markdown elements in assistant messages. Pass a
     * stable object.
     */
    markdownComponents?: ChatMarkdownComponents;

    /**
     * Images to load: those in the markdown of assistant messages, and file parts with an image at
     * a URL. Default false: a markdown image shows as a link and a file as a chip with an icon, as
     * loading one sends a request that could leak data. See {@link ChatMarkdownProps.allowImages}.
     */
    allowImages?: ChatImagePolicy;

    /**
     * True to render citation markers in assistant text, such as `[1]` and `[1, 2]`, as buttons for
     * the sources they cite. `[n]` cites the source with `marker` n, or the nth source when no
     * source has a marker. Default false.
     */
    citationMarkers?: boolean;

    /**
     * Called when the user clicks a source in a reply's source list, or a citation marker - for
     * example to open a document in the app's own viewer. By default a document opens in the side
     * panel when one is in reach - see `ChatSidePanelHost` - and a web page opens in a new tab. A
     * handler replaces the new tab, and opens a document that the side panel cannot show. To take
     * one source type alone, pass a handler per type, as `{document: fn}`. Pass a stable function
     * or object.
     */
    onSourceClick?: ChatSourceClickHandler;

    /**
     * Plugins to add to the markdown pipeline of assistant messages, after the kit's own - for
     * example `remark-math` and `rehype-katex` for math. Pass a stable object.
     */
    markdownPlugins?: ChatMarkdownPlugins;

    /**
     * Buttons to add to each message's action bar, after the built-in ones - Copy, Edit,
     * Regenerate and the feedback thumbs. Called for user and assistant messages, once a
     * reply's turn ends. Pass a stable function.
     */
    messageActions?: ChatMessageRenderFn;

    /**
     * Items to add to the header of each assistant message, after its name and time taken - for
     * example a model name or a cost. The header is one line that clips what runs past it, so size
     * an item to fit. Pass a stable function.
     */
    messageHeaderItems?: ChatMessageRenderFn;

    /**
     * False to leave out each reply's header line, and all it holds: the assistant's icon and
     * name, its live status, time and time taken, "Thought for", failed tools, "Retried", and any
     * `messageHeaderItems`. Until its first content arrives, a reply then shows its live status in
     * its body, or `ChatKit.defaults.workingCue`. Default true.
     */
    showMessageHeader?: boolean;

    /**
     * True to show a reply the user cut short with a follow-up as the start of the follow-up's
     * reply, for a server that carries on from the stopped run - see
     * `ChatModelConfig.sendWhileBusy`. Its finished steps and the text between them show there.
     * Calls and sub-agents cut short do not, nor does text after the last finished step. Copy,
     * feedback and the time taken are those of the follow-up's reply.
     *
     * Only the view changes. The stored messages stay apart, so a reopened conversation shows the
     * same, given the `metadata.stopAndSend` mark on its user messages. Default false: the stopped
     * reply shows on its own, as after Stop.
     */
    mergeStopAndSend?: boolean;
}

/**
 * The scrolling list of messages in a conversation, in a centered column.
 *
 * Shows a `ChatModel`, from props or context, or any {@link ChatTranscript} passed as `host`.
 * A transcript renders read-only: its parts show, but actions such as Edit, Regenerate, feedback
 * and approvals need a `ChatModel`.
 *
 * Follows a streaming reply by staying scrolled to the bottom, until the user scrolls up to read.
 * A button then offers a way back down. Sending a message always returns to the bottom.
 *
 * Shows an empty state when the conversation has no messages. A failed reply shows what happened
 * inline, with Edit Prompt, and a message whose turn never started shows "Not sent". The thread's
 * next action, such as Try Again, belongs to the composer's status region.
 *
 * Each message is a focusable `article`. With one focused, Up and Down move between messages.
 * Escape stops a reply in progress while focus is in the list, then focuses the composer.
 *
 * The list is a `role="log"` region with `aria-live="off"`, so screen readers never hear tokens.
 * It renders the regions of the kit's announcer instead, which read each reply once as it
 * finishes: the assistant's name, its tool count and time, then its first paragraph. Steps that
 * fail while a reply runs are read too.
 */
export const [ChatMessageList, chatMessageList] = hoistCmp.withFactory<ChatMessageListProps>({
    displayName: 'ChatMessageList',
    model: uses(ChatModel, {optional: true}),
    className: 'xh-chat-message-list',

    render(
        {
            model,
            host: hostProp,
            className,
            emptyState,
            suggestions,
            assistantName,
            assistantIcon,
            markdownComponents,
            allowImages,
            citationMarkers,
            onSourceClick,
            markdownPlugins,
            messageActions,
            messageHeaderItems,
            showMessageHeader,
            mergeStopAndSend,
            ...rest
        },
        ref
    ) {
        // In a drop zone such as a ChatPanel, the zone takes or refuses dragged files.
        const inFileDropZone = useContext(FileDropZoneContext),
            impl = useLocalModel(ChatMessageListLocalModel),
            viewportRef = useComposedRefs<HTMLDivElement>(
                useOnResize(impl.onViewportResize),
                impl.viewportRef
            ),
            contentRef = useOnResize(impl.onContentResize),
            host: ChatTranscript = hostProp ?? model;
        throwIf(!host, 'ChatMessageList needs a ChatModel, or a host.');

        const {messages} = host,
            chatModel = isChatModel(host) ? host : null,
            lastIdx = messages.length - 1,
            carriedReplies = impl.getCarriedReplies(),
            carriedIds = new Set([...carriedReplies.values()].flat().map(it => it.id)),
            // A reply the server still writes, after a page reload, shows that it is on its way.
            isAwaiting =
                !!chatModel?.isRunningOnServer && (!messages.length || messages[lastIdx].isUser);

        const renderMessage = (message: ChatMessage, idx: number) => {
            if (carriedIds.has(message.id)) return null;
            return chatErrorBoundary({
                key: message.id,
                subject: 'message',
                resetKey: message.status,
                children: chatMessageView({
                    message,
                    host,
                    isLast: idx === lastIdx,
                    notSentReason: getNotSentReason(message, messages[idx + 1]),
                    assistantName,
                    assistantIcon,
                    markdownComponents,
                    allowImages,
                    citationMarkers,
                    onSourceClick,
                    markdownPlugins,
                    messageActions,
                    messageHeaderItems,
                    showHeader: showMessageHeader,
                    isEditing: impl.editingId === message.id,
                    onEditingChange: impl.onEditingChange,
                    onEditPrompt: impl.onEditPrompt,
                    carriedReplies: carriedReplies.get(message.id)
                })
            });
        };

        return vbox({
            ref,
            className,
            ...(inFileDropZone ? {} : {onDragOver: refuseFileDrop, onDrop: refuseFileDrop}),
            ...rest,
            children: [
                div({
                    ref: viewportRef,
                    className: 'xh-chat-message-list__viewport',
                    // A log for structure and navigation, which never speaks: the announcer's
                    // regions read finished replies, and never tokens.
                    role: 'log',
                    'aria-live': 'off',
                    'aria-label': 'Conversation',
                    'aria-busy': !!chatModel?.isBusy,
                    onScroll: impl.onScroll,
                    onWheel: impl.onWheel,
                    onClickCapture: impl.onClickCapture,
                    onLoadCapture: impl.onLoadCapture,
                    onKeyDown: impl.onKeyDown,
                    children: div({
                        ref: contentRef,
                        className: 'xh-chat-message-list__content',
                        children: isAwaiting
                            ? [...messages.map(renderMessage), awaitingReply()]
                            : !messages.length
                              ? [
                                    emptyState ??
                                        chatEmptyState({
                                            suggestions,
                                            composerModel: chatModel?.composerModel
                                        })
                                ]
                              : messages.map(renderMessage)
                    })
                }),
                chatAnnouncerRegions(),
                impl.isAtBottom
                    ? null
                    : div({
                          className: 'xh-chat-message-list__scroll-button',
                          children: button({
                              icon: Icon.arrowDown(),
                              tooltip: 'Scroll to bottom',
                              'aria-label': 'Scroll to bottom',
                              onClick: () => impl.scrollToBottom(true)
                          })
                      })
            ]
        });
    }
});

//------------------
// Implementation
//------------------
// Why a user message was never sent - the cause of the failed reply after it - or null.
function getNotSentReason(message: ChatMessage, next: ChatMessage): string {
    return message.isUser && isReplyNotSent(next) ? getFailureCause(next) : null;
}

/** The cue for a reply that the server still writes, in place of one the chat streams. */
function awaitingReply(): ReactNode {
    return div({
        key: 'awaitingReply',
        className: 'xh-chat-message-list__awaiting-reply',
        children: chatStatusCue({status: 'detached', label: 'Still working on the server'})
    });
}
