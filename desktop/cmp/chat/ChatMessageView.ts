import {findLastIndex, isEmpty, isEqual, isFunction, mapValues, minBy, sumBy} from 'lodash';
import {type ReactElement, type ReactNode, useEffect, useLayoutEffect, useMemo} from 'react';
import {getRelativeTimestamp, relativeTimestamp} from '@xh/hoist/cmp/relativetimestamp';
import {div, span} from '@xh/hoist/cmp/layout';
import {hoistCmp, HoistModel, type HoistProps, managed, useLocalModel, uses} from '@xh/hoist/core';
import {button} from '@xh/hoist/cmp/button';
import {textArea} from '@xh/hoist/cmp/input';
import {fmtDateTime} from '@xh/hoist/format';
import {Icon} from '@xh/hoist/icon';
import {action, bindable, observable} from '@xh/hoist/mobx';
import {pluralize} from '@xh/hoist/utils/js';
import {createObservableRef, isBlankNode, useCached, useComposedRefs} from '@xh/hoist/utils/react';
import {
    type ChatImagePolicy,
    type ChatMarkdownCitations,
    type ChatMarkdownComponents,
    type ChatMarkdownPlugins,
    chatMarkdown
} from '../../../cmp/markdown';
import {
    type ChatCitation,
    type ChatDataPart,
    type ChatFilePart,
    type ChatInterrupt,
    ChatKit,
    CHAT_NO_ANSWER_DATA_TYPE,
    type ChatMessage,
    type ChatModel,
    type ChatPart,
    type ChatPartRenderContext,
    type ChatReasoningPart,
    type ChatSidePanelHost,
    type ChatSourcePart,
    type ChatSourceType,
    type ChatTextPart,
    type ChatToolCallPart,
    type ChatTranscript,
    getChatNoAnswerPart,
    getChatReplyStatus,
    isChatModel,
    isToolCallFailed
} from '../../../core';
import {isReplyNotSent} from '../../../core/impl/messageUtils';
import '../../../styles/vars.scss';
import {chatFileChip} from './ChatFileChip';
import './ChatMessageView.scss';
import {chatNoAnswer} from './ChatNoAnswer';
import {chatReasoning} from './ChatReasoning';
import {chatSources} from './ChatSources';
import {chatStatusCue} from './ChatStatusCue';
import {chatTimeline} from './ChatTimeline';
import {chatToolCall} from './ChatToolCall';
import {fitTextAreaToContent, isImeComposing} from './impl/AutoGrow';
import {
    type ChatReference,
    chatCitations,
    collectReferences,
    toSourceList,
    useMarkerCitations
} from './impl/ChatCitations';
import {type ReplyMarkdown, replyMarkdownProvider} from './impl/ReplyMarkdown';
import {type JoinedReplyParts, joinReplyParts} from './impl/StoppedReplies';
import {chatCopyButton} from './ChatCopyButton';
import {
    chatFeedbackForm,
    ChatMessageFeedbackModel,
    feedbackThumbs,
    getFeedbackHost
} from './impl/ChatFeedbackControls';
import {chatCaret} from '../../impl/ChatLiveCues';
import {getUiCopyText} from './impl/ChatCopyText';
import {chatReplyLiveStatus} from './impl/ChatReplyLiveStatus';
import {ChatStepAnnouncer} from './impl/ChatStepAnnouncer';
import {chatErrorBoundary} from './ChatErrorBoundary';
import {formatElapsed} from './impl/ChatFormat';
import {chatInterrupts} from './impl/ChatInterrupts';
import {chatToolCallGroup} from './impl/ChatToolCallGroup';
import {formatChatUiContext} from '../../../genui/ChatUiAction';
import classNames from 'classnames';
import {getOwn} from '../../../impl/LangUtils';
import {
    type ChatPartGroup,
    type ChatProcessRun,
    type ChatTimelineGroup,
    getToolCallDisplay,
    groupParts,
    groupProcessRuns
} from './impl/groupParts';
import {ChatSourceLinks, findSidePanel} from './impl/ChatSourceLinks';
import {jsonView} from './impl/JsonView';
import {replyDetachedProvider} from './impl/ReplyDetached';
import {useChatMarkdownComponents} from './ChatMarkdownComponents';
import {formatFailureDetails, getFailureCause} from './impl/ReplyFailure';

/**
 * Renders extra content for a message - action buttons or header items. Receives the message and
 * its stable render context.
 */
export type ChatMessageRenderFn = (
    message: ChatMessage,
    context: ChatPartRenderContext
) => ReactNode[];

/**
 * Handles a click on a source - in the source list, on a citation chip, or on a citation marker.
 * Receives the source and the render context of its message.
 */
export type ChatSourceClickFn = (source: ChatSourcePart, context: ChatPartRenderContext) => void;

/**
 * An app's `onSourceClick`: a {@link ChatSourceClickFn} for every source, or one for each source
 * type the app takes, as `{document: fn}`. A source of a type with no handler keeps the kit's
 * default - a web page its new tab and external-link icon, a document the side panel.
 */
export type ChatSourceClickHandler =
    ChatSourceClickFn | Partial<Record<ChatSourceType, ChatSourceClickFn>>;

/** Props for {@link ChatMessageView}. */
export interface ChatMessageViewProps extends HoistProps {
    /** The message to show. */
    message: ChatMessage;

    /**
     * The conversation that holds the message - for its renderers and tools. A `ChatModel` also
     * offers its actions. Any other {@link ChatTranscript} shows the message read-only.
     */
    host: ChatTranscript;

    /** Name shown on assistant messages. Default 'Assistant'. */
    assistantName?: string;

    /** Icon shown on assistant messages. Default from `ChatKit.defaults.assistantIcon`. */
    assistantIcon?: ReactElement;

    /**
     * Components to render in place of standard markdown elements, merged over the defaults
     * (which render code blocks with a {@link ChatCodeBlock}). Pass a stable object.
     */
    markdownComponents?: ChatMarkdownComponents;

    /**
     * Images to load, in markdown and in file parts with an image at a URL - see
     * {@link ChatMarkdownProps.allowImages}. Default false.
     */
    allowImages?: ChatImagePolicy;

    /**
     * True to render citation markers in assistant text, such as `[1]` and `[1, 2]`, as buttons for
     * the message's sources - see {@link ChatMarkdownProps.citations}. Default false.
     */
    citationMarkers?: boolean;

    /**
     * Called when the user clicks a source, a citation chip or a citation marker. By default a
     * document source opens in the side panel when one is in reach - see `ChatSidePanelHost` - and
     * a web page opens in a new tab. A handler replaces the new tab, and opens a document that the
     * side panel cannot show. To take one source type alone, pass a handler per type, as
     * `{document: fn}`. Pass a stable function or object.
     */
    onSourceClick?: ChatSourceClickHandler;

    /**
     * Plugins to add to the markdown pipeline of assistant text and reasoning - see
     * {@link ChatMarkdownPlugins}. Pass a stable object.
     */
    markdownPlugins?: ChatMarkdownPlugins;

    /** Buttons to add to the action bar, after the built-in ones. Pass a stable function. */
    messageActions?: ChatMessageRenderFn;

    /**
     * Items to add to an assistant message's header, which is one line that clips what runs past
     * it. Pass a stable function.
     */
    messageHeaderItems?: ChatMessageRenderFn;

    /**
     * False to leave out an assistant message's header line - as `showMessageHeader` on
     * `ChatMessageList`. Default true.
     */
    showHeader?: boolean;

    /**
     * True if this is the last message in the conversation. Its action bar stays shown, and an
     * assistant message offers Regenerate.
     * @internal
     */
    isLast?: boolean;

    /**
     * For a user message whose turn failed before its run started, why - shown as "Not sent"
     * under the bubble. Null otherwise.
     * @internal
     */
    notSentReason?: string;

    /**
     * True to show a user message in edit mode. Pair with `onEditingChange` to control editing
     * from outside - left unset, the view manages its own edit state.
     * @internal
     */
    isEditing?: boolean;

    /**
     * Called when the user starts or ends editing a user message.
     * @internal
     */
    onEditingChange?: (message: ChatMessage, isEditing: boolean) => void;

    /**
     * Called when the user chooses Edit Prompt on a failed reply, to edit the user message that
     * asked for it. Shows Edit Prompt if given.
     * @internal
     */
    onEditPrompt?: (reply: ChatMessage) => void;

    /**
     * Replies the user cut short with a follow-up, whose finished work shows at the start of this
     * reply - from `getCarriedReplies()`. Pass a stable array. The reply's actions, times and
     * status stay its own.
     * @internal
     */
    carriedReplies?: ChatMessage[];
}

/**
 * One message in a conversation, as a focusable `article`.
 *
 * User messages show as a right-aligned bubble of plain text, with any attached files above it and
 * the structured context sent with it below. Edit and Copy show to the bubble's left on hover or
 * focus.
 *
 * Assistant messages span the column with no bubble, under one quiet header line: the assistant's
 * icon and name, then the reply's status while it runs, or its relative time and time taken once
 * done, and "Retried" if the backend replaced an attempt. Their parts render in order. Reasoning
 * and tool calls stack as quiet rows in a process block, text renders as markdown capped at the
 * prose width, and files and app-rendered data follow, then the sources consulted. Calls to tools
 * with `display: 'timeline'` gather, with the narration between them, into one {@link ChatTimeline}
 * block. With `citationMarkers` on, `[1]` in the text renders as a button for the source it cites.
 * In a chat with a generative UI catalog, component tags in the text render as their components.
 *
 * A reply that ends short says so inline: a failed reply shows what happened, with Edit Prompt, a
 * stopped one shows "Stopped", and one cut off at the length limit says so. The thread's next
 * action - Try Again - belongs to the composer's status region, not the reply.
 *
 * Each part renders as a memoized component that receives the part and a render context that is
 * stable for the life of the message, so a part re-renders only when it changes - not on every
 * streamed change to the message.
 *
 * Once a reply's turn ends, its action bar shows in the gap below it - always on the last reply,
 * on hover or focus on older ones: Copy, Regenerate on the last reply, thumbs for feedback, then
 * any `messageActions`. Actions other than Copy and `messageActions` need a `ChatModel`, and
 * each shows only when it applies. Edit and Regenerate also hide when the chat's `allowEdit` or
 * `allowRegenerate` is false. System messages show as a centered note.
 */
export const [ChatMessageView, chatMessageView] = hoistCmp.withFactory<ChatMessageViewProps>({
    displayName: 'ChatMessageView',
    className: 'xh-chat-message',

    render(props, ref) {
        const {className, message, host, assistantName, isLast = false} = props,
            {citationMarkers = false} = props,
            impl = useLocalModel(ChatMessageViewLocalModel),
            rootRef = useComposedRefs(ref, impl.rootRef),
            context = useMemo<ChatPartRenderContext>(
                () => ({
                    chatModel: isChatModel(host) ? host : null,
                    host,
                    messageId: message.id
                }),
                [host, message.id]
            ),
            shown = useShownReply(props, context),
            // Kept stable while unchanged, so cited text parts skip render as the message streams.
            references = useCached(
                collectReferences(shown.sources, citationMarkers, shown.origins),
                isEqual
            ),
            markerSources = useCached(
                citationMarkers ? (shown.sources.filter(isSource) as ChatSourcePart[]) : null,
                isEqual
            ),
            replyMarkdown = useReplyMarkdownSettings(
                props,
                impl,
                markerSources,
                message.isStreaming
            ),
            {onSourceClick} = props;
        impl.sourceLinks.configure({
            messageId: message.id,
            sidePanel: impl.sidePanel,
            onSourceClick: withContext(onSourceClick, context)
        });
        impl.feedback.configure(message, getFeedbackHost(context.chatModel));

        // Calls shown outside a timeline announce when they fail. A timeline announces its own.
        useEffect(() => {
            if (!message.isAssistant) return;
            impl.cardSteps.note(
                message.toolCalls.filter(it => isAnnouncedOutsideTimeline(it, host)),
                {
                    isLive: message.isStreaming || message.status === 'paused',
                    host
                }
            );
        });

        // A turn that was never sent shows as "Not sent" on its user message alone.
        if (isReplyNotSent(message)) return null;

        const isSystem = message.role === 'system';
        return div({
            ref: rootRef,
            className: classNames(className, `xh-chat-message--${message.role}`, {
                'xh-chat-message--streaming': message.isStreaming,
                'xh-chat-message--last': isLast,
                'xh-chat-message--editing': impl.isEditing,
                'xh-chat-message--feedback-open': impl.feedback.form != null
            }),
            role: isSystem ? 'note' : 'article',
            tabIndex: isSystem ? undefined : isLast ? 0 : -1,
            'aria-label': isSystem ? undefined : getAccessibleName(message, assistantName),
            'aria-busy': message.isStreaming || undefined,
            children: message.isUser
                ? userContent(props, impl, context)
                : isSystem
                  ? div({className: 'xh-chat-message__system', children: message.text})
                  : assistantContent(props, impl, context, shown, references, replyMarkdown)
        });
    }
});

//------------------
// Implementation
//------------------
type ViewProps = ChatMessageViewProps;

class ChatMessageViewLocalModel extends HoistModel {
    override xhImpl = true;

    @bindable accessor draft: string = '';
    @observable accessor localEditing = false;

    /** The side panel in reach, which shows the documents the message cites - or null. */
    sidePanel: ChatSidePanelHost = null;

    /** How the message's citations and sources list open their sources. */
    @managed readonly sourceLinks = new ChatSourceLinks();

    /** The message's thumbs and comment form. */
    @managed readonly feedback = new ChatMessageFeedbackModel();

    /** Announces the calls shown outside a timeline that fail. */
    readonly cardSteps = new ChatStepAnnouncer();

    readonly rootRef = createObservableRef<HTMLElement>();
    readonly inputRef = createObservableRef<HTMLInputElement>();
    readonly editButtonRef = createObservableRef<HTMLElement>();

    get props(): ViewProps {
        return this.componentProps as ViewProps;
    }

    /** The chat that holds the message, or null for a plain transcript. */
    get chatModel(): ChatModel {
        const {host} = this.props;
        return isChatModel(host) ? host : null;
    }

    get isEditing(): boolean {
        const {isEditing, onEditingChange} = this.props;
        return onEditingChange ? !!isEditing : this.localEditing;
    }

    override onLinked() {
        // The side panel above the view, if any - looked up once, as the hierarchy is fixed.
        this.sidePanel = findSidePanel(this);

        // Editing may start from outside the view - e.g. Edit Prompt on a failed reply - so seed
        // the draft whenever it starts.
        this.addReaction({
            track: () => this.isEditing,
            run: isEditing => {
                if (isEditing) this.draft = this.props.message.text;
            },
            fireImmediately: true
        });

        // A cancelled edit returns focus to the Edit button, which mounts once the box closes.
        this.addReaction({
            track: () => this.editButtonRef.current,
            run: el => {
                if (el && this.isFocusPending) {
                    this.isFocusPending = false;
                    el.focus();
                }
            }
        });
    }

    startEdit() {
        this.setEditing(true);
    }

    /** Edit the question that a fixed "not found" reply answered. */
    editQuestion = () => this.props.onEditPrompt?.(this.props.message);

    cancelEdit() {
        this.isFocusPending = true;
        this.setEditing(false);
    }

    submitEdit() {
        const {chatModel} = this,
            text = this.draft.trim();
        if (!text || !chatModel || chatModel.isBusy || chatModel.sendBlockedReason) return;
        this.setEditing(false);
        chatModel.composerModel.focus();
        chatModel.editMessageAsync(this.props.message.id, text).catchDefault();
    }

    onEditKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            this.cancelEdit();
        } else if (e.key === 'Enter' && !e.shiftKey && !isImeComposing(e)) {
            e.preventDefault();
            this.submitEdit();
        }
    };

    private isFocusPending = false;

    @action
    private setEditing(isEditing: boolean) {
        const {message, onEditingChange} = this.props;
        if (onEditingChange) {
            onEditingChange(message, isEditing);
        } else {
            this.localEditing = isEditing;
        }
    }
}

/** The message's name for screen readers: its author and when, as "You, 4 minutes ago". */
function getAccessibleName(message: ChatMessage, assistantName: string): string {
    const author = message.isUser ? 'You' : (assistantName ?? 'Assistant');
    return `${author}, ${getRelativeTimestamp(message.createdAt)}`;
}

//------------------------
// User messages
//------------------------
function userContent(
    props: ViewProps,
    impl: ChatMessageViewLocalModel,
    context: ChatPartRenderContext
): ReactNode[] {
    const {message, isLast, messageActions, allowImages, notSentReason} = props,
        {chatModel} = context,
        files = message.parts.filter(it => it.type === 'file') as ChatFilePart[];

    if (impl.isEditing && chatModel) {
        return [
            files.length ? fileRow(files, allowImages) : null,
            editBox({impl, chatModel, message})
        ];
    }

    // The action bar sits beside the bubble, not below it, so that it takes no space of its own.
    // A message of files alone has no bubble, and the bar sits beside the files. A message that
    // was never sent offers Edit below it instead.
    const actions =
            notSentReason == null
                ? actionBar({
                      message,
                      context,
                      isLast,
                      isNoAnswer: false,
                      impl,
                      extraActions: messageActions
                  })
                : null,
        under = underBubble(props, impl);
    if (!message.text) {
        return [
            div({
                className: 'xh-chat-message__row',
                children: [files.length ? fileRow(files, allowImages) : null, actions]
            }),
            under
        ];
    }
    return [
        files.length ? fileRow(files, allowImages) : null,
        div({
            className: 'xh-chat-message__row',
            children: [
                div({
                    className: 'xh-chat-message__bubble',
                    title: fmtDateTime(message.createdAt) as string,
                    children: message.text
                }),
                actions
            ]
        }),
        under
    ];
}

/**
 * What shows below the bubble: the structured context sent with the message, such as the record a
 * button acted on - the model sees it with the message, so the user does too - and "Not sent" for
 * a message whose turn never started.
 */
function underBubble(props: ViewProps, impl: ChatMessageViewLocalModel): ReactNode {
    const {message, notSentReason} = props,
        {chatModel} = impl,
        contextText = formatChatUiContext(message.metadata.context),
        items = [
            contextText
                ? div({
                      key: 'context',
                      className: 'xh-chat-message__context',
                      title: 'Sent with the message',
                      children: contextText
                  })
                : null,
            notSentReason != null
                ? div({
                      key: 'notSent',
                      className: 'xh-chat-message__not-sent',
                      children: [
                          Icon.error(),
                          span({
                              className: 'xh-chat-message__not-sent-text',
                              children: 'Not sent.'
                          }),
                          notSentReason
                              ? span({
                                    className: 'xh-chat-message__not-sent-cause',
                                    children: notSentReason
                                })
                              : null,
                          chatModel?.allowEdit
                              ? button({
                                    ref: impl.editButtonRef,
                                    text: 'Edit',
                                    disabled: chatModel.isBusy,
                                    onClick: () => impl.startEdit()
                                })
                              : null
                      ]
                  })
                : null
        ];
    return items.some(it => it)
        ? div({className: 'xh-chat-message__under', children: items.filter(it => it)})
        : null;
}

interface EditBoxProps extends HoistProps {
    impl: ChatMessageViewLocalModel;
    chatModel: ChatModel;
    message: ChatMessage;
}

/** Rows the edit box grows to before it scrolls. */
const EDIT_MAX_ROWS = 12;

const editBox = hoistCmp.factory<EditBoxProps>({
    displayName: 'ChatMessageEditBox',
    model: false,

    render({impl, chatModel, message}) {
        const {draft, inputRef} = impl,
            {messages, isBusy, sendBlockedReason} = chatModel,
            idx = messages.findIndex(it => it.id === message.id),
            laterCount = idx >= 0 ? messages.length - idx - 1 : 0;

        useLayoutEffect(
            () => fitTextAreaToContent(inputRef.current, EDIT_MAX_ROWS),
            [draft, inputRef]
        );

        return div({
            className: 'xh-chat-message__edit',
            children: [
                textArea({
                    model: impl,
                    bind: 'draft',
                    commitOnChange: true,
                    autoFocus: true,
                    spellCheck: true,
                    height: null,
                    inputRef,
                    domAttrs: {'aria-label': 'Edit message'},
                    onKeyDown: impl.onEditKeyDown
                }),
                div({
                    className: 'xh-chat-message__edit-bar',
                    children: [
                        laterCount
                            ? span({
                                  className: 'xh-chat-message__edit-warning',
                                  children: [
                                      Icon.warning(),
                                      `Resending replaces the ${pluralize('message', laterCount, laterCount > 1)} after this one.`
                                  ]
                              })
                            : null,
                        button({text: 'Cancel', onClick: () => impl.cancelEdit()}),
                        button({
                            text: 'Save and Resend',
                            icon: Icon.arrowUp(),
                            intent: 'primary',
                            minimal: false,
                            tooltip: sendBlockedReason,
                            disabled: !draft.trim() || isBusy || !!sendBlockedReason,
                            onClick: () => impl.submitEdit()
                        })
                    ]
                })
            ]
        });
    }
});

//------------------------
// Assistant messages
//------------------------
/** What a reply shows: its own parts, after any carried from the replies it follows on from. */
interface ShownReply extends JoinedReplyParts {
    /**
     * The render context of a part: that of the stored reply that holds it, which its renderer
     * finds its data by.
     */
    getContext: (part: ChatPart) => ChatPartRenderContext;
}

function useShownReply(props: ViewProps, context: ChatPartRenderContext): ShownReply {
    const {message, carriedReplies} = props,
        // Stable, so that carried parts skip render as the reply streams.
        contexts = useMemo(
            () => new Map(carriedReplies?.map(it => [it.id, {...context, messageId: it.id}])),
            [carriedReplies, context]
        ),
        joined = joinReplyParts(carriedReplies, message.parts);
    return {
        ...joined,
        getContext: part => contexts.get(joined.origins.get(part.id)) ?? context
    };
}

function assistantContent(
    props: ViewProps,
    impl: ChatMessageViewLocalModel,
    context: ChatPartRenderContext,
    shown: ShownReply,
    references: ChatReference[],
    replyMarkdown: ReplyMarkdown
): ReactNode[] {
    const {message, host, isLast, messageActions} = props,
        {chatModel} = context,
        runs = groupProcessRuns(groupParts(shown.parts, host), host),
        // A fixed "not found" reply lists no sources.
        isNoAnswer = !!getChatNoAnswerPart(message);

    return [
        div({
            key: 'main',
            className: 'xh-chat-message__main',
            children: [
                props.showHeader === false ? null : messageHeader(props, context, shown),
                replyDetachedProvider({
                    value: getChatReplyStatus({message}) === 'detached',
                    children: replyMarkdownProvider({
                        value: replyMarkdown,
                        children: div({
                            className: 'xh-chat-message__body',
                            children: [
                                ...withInterrupts(
                                    runs,
                                    [...(props.carriedReplies ?? []), message],
                                    chatModel,
                                    runs.map((run, idx) =>
                                        run.type === 'process'
                                            ? processRun(
                                                  run,
                                                  props,
                                                  impl,
                                                  shown,
                                                  references,
                                                  replyMarkdown.citations
                                              )
                                            : run.type === 'timeline'
                                              ? timelineBlock(
                                                    run,
                                                    props,
                                                    context,
                                                    shown,
                                                    idx < runs.length - 1
                                                )
                                              : renderGroup(
                                                    run,
                                                    props,
                                                    impl,
                                                    shown,
                                                    references,
                                                    replyMarkdown.citations
                                                )
                                    )
                                ),
                                // With no header to show its status, a reply that waits for its
                                // first content shows a working cue in its body - after any answered
                                // questions, and carried work with no timeline to show it.
                                props.showHeader === false &&
                                message.isStreaming &&
                                runs.every(it => isCarriedRun(it, shown)) &&
                                chatModel
                                    ? workingCue({
                                          key: 'working',
                                          message,
                                          chatModel,
                                          isLast: props.isLast
                                      })
                                    : null,
                                replyNotice(props, chatModel)
                            ]
                        })
                    })
                }),
                !isNoAnswer && references.length
                    ? chatSources({sources: toSourceList(references), links: impl.sourceLinks})
                    : null,
                // Actions wait for the turn to end - including one paused for the user's answer.
                message.isStreaming || message.status === 'paused'
                    ? null
                    : actionBar({
                          message,
                          context,
                          isLast,
                          isNoAnswer,
                          impl,
                          extraActions: messageActions
                      })
            ]
        }),
        afterReply(props, impl)
    ];
}

// The markdown settings of a reply, for its text and the markdown in its generative UI. Stable
// while they stay the same, so that memoized parts skip render as the reply streams. Markers wait
// for their sources while the reply streams.
function useReplyMarkdownSettings(
    props: ViewProps,
    impl: ChatMessageViewLocalModel,
    markerSources: ChatSourcePart[],
    isStreaming: boolean
): ReplyMarkdown {
    const {markdownComponents, markdownPlugins, allowImages} = props,
        components = useChatMarkdownComponents(markdownComponents),
        citations = useMarkerCitations(markerSources, impl.sourceLinks, isStreaming);
    return useMemo(
        () => ({components, markdownPlugins, allowImages, citations}),
        [components, markdownPlugins, allowImages, citations]
    );
}

function processRun(
    run: ChatProcessRun,
    props: ViewProps,
    impl: ChatMessageViewLocalModel,
    shown: ShownReply,
    references: ChatReference[],
    markers: ChatMarkdownCitations
): ReactNode {
    return div({
        key: run.id,
        className: 'xh-chat-message__process',
        children: run.groups.map(group =>
            renderGroup(group, props, impl, shown, references, markers)
        )
    });
}

/** True for work carried from an earlier reply, other than a timeline, which shows live status. */
function isCarriedRun(run: ChatPartGroup | ChatProcessRun, shown: ShownReply): boolean {
    return run.type !== 'timeline' && getRunParts(run).every(it => shown.origins.has(it.id));
}

/**
 * The rendered runs of a reply, with a server agent's questions after the step whose run asked
 * them - before the first run of a later step, or at the end. Takes the replies that the runs
 * come from, in order.
 */
function withInterrupts(
    runs: Array<ChatPartGroup | ChatProcessRun>,
    messages: ChatMessage[],
    chatModel: ChatModel,
    items: ReactNode[]
): ReactNode[] {
    const messageByStep = new Map<number, ChatMessage>();
    messages.forEach(message =>
        ((message.metadata.interrupts ?? []) as ChatInterrupt[]).forEach(it =>
            messageByStep.set(it.step, message)
        )
    );
    const steps = [...messageByStep.keys()];
    if (isEmpty(steps)) return items;

    const ret: ReactNode[] = [],
        placed = new Set<number>(),
        place = (step: number) => {
            placed.add(step);
            ret.push(
                chatInterrupts({
                    key: `interrupts-${step}`,
                    message: messageByStep.get(step),
                    chatModel,
                    step
                })
            );
        };
    runs.forEach((run, idx) => {
        // Content with no step, as restored history can have, follows any carried work.
        const first = getFirstStep(run) ?? 0;
        steps.forEach(step => {
            if (step != null && first > step && !placed.has(step)) place(step);
        });
        ret.push(items[idx]);
    });
    steps.filter(it => !placed.has(it)).forEach(place);
    return ret;
}

function getFirstStep(run: ChatPartGroup | ChatProcessRun): number {
    return minBy(getRunParts(run), 'step')?.step ?? null;
}

function getRunParts(run: ChatPartGroup | ChatProcessRun): ChatPart[] {
    return run.type === 'process' ? run.groups.flatMap(getGroupParts) : getGroupParts(run);
}

function getGroupParts(group: ChatPartGroup): ChatPart[] {
    return 'parts' in group ? group.parts : [group];
}

/**
 * The reply's activity timeline, for calls to `timeline` tools. Once more of the reply follows
 * it, its line turns to the summary.
 */
function timelineBlock(
    group: ChatTimelineGroup,
    props: ViewProps,
    context: ChatPartRenderContext,
    shown: ShownReply,
    isFollowed: boolean
): ReactNode {
    const {message, host, isLast} = props;
    return chatErrorBoundary({
        key: group.id,
        resetKey: message.status,
        children: chatTimeline({
            message,
            host,
            parts: group.parts,
            context,
            getPartContext: shown.getContext,
            isFollowed,
            isLast
        })
    });
}

// A call whose finish the message view announces: one it shows, outside a timeline.
function isAnnouncedOutsideTimeline(call: ChatToolCallPart, host: ChatTranscript): boolean {
    const display = getToolCallDisplay(call, host);
    return display !== 'timeline' && display !== 'hidden';
}

function renderGroup(
    group: ChatPartGroup,
    props: ViewProps,
    impl: ChatMessageViewLocalModel,
    shown: ShownReply,
    references: ChatReference[],
    markers: ChatMarkdownCitations
): ReactNode {
    return chatErrorBoundary({
        key: group.id,
        resetKey: getResetKey(group),
        children: renderPartGroup(group, props, impl, shown, references, markers)
    });
}

function messageHeader(
    props: ViewProps,
    context: ChatPartRenderContext,
    shown: ShownReply
): ReactNode {
    const {message, host, isLast, assistantName, assistantIcon, messageHeaderItems} = props,
        {chatModel} = context,
        {status, metadata, createdAt} = message,
        isLive = message.isStreaming,
        isPaused = status === 'paused',
        isDone = !isLive && !isPaused,
        elapsed = !isLive ? formatElapsed(metadata?.elapsedMs) : null,
        thought = isDone ? formatElapsed(getHiddenThoughtMs(message)) : null,
        // A timeline counts its own failures, and hidden calls count in no summary.
        failedTools = isDone
            ? shown.parts.filter(
                  it =>
                      it.type === 'toolCall' &&
                      isToolCallFailed(it) &&
                      !['timeline', 'hidden'].includes(getToolCallDisplay(it, host))
              ).length
            : 0,
        // Parts of an attempt that a retry replaced are gone. A quiet note says why, live too, as
        // the text that vanishes does so while the reply runs.
        isRetried = metadata?.supersededCount > 0;

    return div({
        className: 'xh-chat-message__header',
        children: [
            span({
                className: 'xh-chat-message__name',
                children: [
                    span({
                        className: 'xh-chat-message__icon',
                        children: assistantIcon ?? ChatKit.defaults.assistantIcon()
                    }),
                    span({
                        className: 'xh-chat-message__name-text',
                        children: assistantName ?? 'Assistant'
                    })
                ]
            }),
            isLive && chatModel
                ? chatReplyLiveStatus({
                      className: 'xh-chat-message__segment',
                      message,
                      chatModel,
                      isLast
                  })
                : null,
            isPaused
                ? span({
                      className: 'xh-chat-message__segment',
                      children: chatStatusCue({status: 'paused'})
                  })
                : null,
            isDone
                ? relativeTimestamp({
                      className: 'xh-chat-message__segment xh-chat-message__time',
                      timestamp: createdAt,
                      short: true
                  })
                : null,
            elapsed
                ? span({
                      className: 'xh-chat-message__segment xh-chat-message__elapsed',
                      title: 'Time taken',
                      children: elapsed
                  })
                : null,
            thought
                ? span({
                      className: 'xh-chat-message__segment',
                      title: 'Time spent thinking',
                      children: `Thought for ${thought}`
                  })
                : null,
            failedTools
                ? span({
                      className: 'xh-chat-message__segment xh-chat-message__warning',
                      children: [Icon.warning(), `${pluralize('tool', failedTools, true)} failed`]
                  })
                : null,
            isRetried
                ? span({
                      className: 'xh-chat-message__segment xh-chat-message__retried',
                      title: 'An attempt was abandoned, and the assistant tried again.',
                      children: 'Retried'
                  })
                : null,
            ...(messageHeaderItems?.(message, context) ?? [])
        ]
    });
}

/**
 * Time spent on reasoning with no text to show, which renders no disclosure of its own - or null.
 */
function getHiddenThoughtMs(message: ChatMessage): number {
    const parts = message.parts.filter(
        it =>
            it.type === 'reasoning' &&
            !it.text?.trim() &&
            it.startedAt != null &&
            it.endedAt != null
    ) as ChatReasoningPart[];
    return parts.length ? sumBy(parts, it => it.endedAt - it.startedAt) : null;
}

function renderPartGroup(
    group: ChatPartGroup,
    props: ViewProps,
    impl: ChatMessageViewLocalModel,
    shown: ShownReply,
    references: ChatReference[],
    markers: ChatMarkdownCitations
): ReactNode {
    const {host, markdownComponents, allowImages, markdownPlugins, onEditPrompt} = props,
        // A group never spans two replies, other than of files, which take no context.
        [part] = getGroupParts(group),
        context = shown.getContext(part);
    switch (group.type) {
        case 'fileGroup':
            return fileRow(group.parts, allowImages);
        case 'toolCallGroup':
            return chatToolCallGroup({parts: group.parts, context});
        case 'text':
            return (host.textRenderer ? appTextPart : textPart)({
                part: group,
                text: group.text,
                isStreaming: group.state === 'streaming',
                citations: group.citations,
                // Only cited text needs the references - passing them otherwise defeats memoization.
                references: group.citations?.length ? references : null,
                // Markers in carried text number the sources of the reply it came from.
                markers: shown.origins.has(group.id) ? null : markers,
                links: impl.sourceLinks,
                context,
                host,
                markdownComponents,
                markdownPlugins,
                allowImages
            });
        case 'reasoning':
            return chatReasoning({part: group, markdownComponents, markdownPlugins, allowImages});
        case 'toolCall':
            return chatToolCall({part: group, context});
        case 'data':
            return dataPart({
                part: group,
                context,
                host,
                // Stable, so that the part skips render as the message changes.
                onEditQuestion:
                    onEditPrompt && context.chatModel?.allowEdit ? impl.editQuestion : null
            });
        default:
            return null;
    }
}

/**
 * When a part that failed to render gets another try: a streaming part when its state moves on,
 * and a data part when it is replaced.
 */
function getResetKey(group: ChatPartGroup): any {
    if ('state' in group) return group.state;
    return group.type === 'data' ? group : null;
}

interface TextPartProps extends HoistProps {
    /** The part, for the components of its tags. */
    part: ChatTextPart;
    text: string;
    isStreaming: boolean;
    citations: ChatCitation[];
    references: ChatReference[];

    /** Citation markers in the text, for the reply's sources. Null with `citationMarkers` off. */
    markers: ChatMarkdownCitations;
    links: ChatSourceLinks;
    context: ChatPartRenderContext;
    host: ChatTranscript;
    markdownComponents: ChatMarkdownComponents;
    markdownPlugins: ChatMarkdownPlugins;
    allowImages: ChatImagePolicy;
}

const textPart = hoistCmp.factory<TextPartProps>({
    displayName: 'ChatTextPart',
    model: false,

    render({
        part,
        text,
        isStreaming,
        citations,
        references,
        markers,
        links,
        context,
        host,
        markdownComponents,
        markdownPlugins,
        allowImages
    }) {
        // Text the server is revising holds in the held color until it catches up.
        const className = classNames('xh-chat-message__text', {
                'xh-chat-message__text--revising': isStreaming && !!part?.revising
            }),
            components = useChatMarkdownComponents(markdownComponents),
            // Inline at the end of the last paragraph - memoized, as each new value re-renders it.
            // While the text streams, the caret leads. Keyed by the text's length, so that each
            // arrival restarts its blink.
            caretKey = isStreaming ? text.length : null,
            trailingContent = useMemo(() => {
                const caret = caretKey != null ? chatCaret(caretKey) : null,
                    chips = citations?.length
                        ? chatCitations({key: 'citations', citations, references, links})
                        : null;
                return caret && chips ? [caret, chips] : (caret ?? chips);
            }, [caretKey, citations, references, links]),
            {catalog} = host,
            segments = useMemo(
                () =>
                    catalog?.parseText(text, {
                        isStreaming,
                        messageId: context.messageId,
                        partId: part?.id
                    }) ?? null,
                [catalog, text, isStreaming, context.messageId, part?.id]
            ),
            // Only the end of the text streams, and citations trail its last markdown.
            markdown = (content: string, isEnd: boolean, isLastMarkdown: boolean, key?: string) =>
                chatMarkdown({
                    key,
                    content,
                    isStreaming: isStreaming && isEnd,
                    components,
                    allowImages,
                    trailingContent: isLastMarkdown ? trailingContent : null,
                    citations: markers,
                    markdownPlugins
                });

        // Text with no component tags - the common case - renders as one block of markdown.
        if (!segments?.some(it => it.type !== 'markdown')) {
            return div({className, children: markdown(text, true, true)});
        }

        // Segments only grow at the end as the text streams, so their index is a stable key.
        const lastMarkdownIdx = findLastIndex(segments, it => it.type === 'markdown'),
            {answers} = catalog;
        let answerIdx = 0;
        return div({
            className,
            children: segments.map((segment, idx) => {
                if (segment.type === 'markdown') {
                    return markdown(
                        segment.text,
                        idx === segments.length - 1,
                        idx === lastMarkdownIdx,
                        `s${idx}`
                    );
                }
                const isAnswer = segment.type === 'component' || segment.type === 'document',
                    answer = isAnswer ? {part, segment, index: answerIdx++} : null,
                    // The catalog draws it only under UI that renders complete.
                    caption =
                        answer && answers?.captionItems
                            ? () => {
                                  const items = answers.captionItems(catalog, answer, context);
                                  return !isEmpty(items)
                                      ? div({
                                            className: 'xh-chat-message__ui-caption',
                                            children: items
                                        })
                                      : null;
                              }
                            : null;
                return div({
                    key: `s${idx}`,
                    className: 'xh-chat-message__ui',
                    children: catalog.renderSegment(segment, {...context, part}, caption)
                });
            })
        });
    }
});

/**
 * A text part drawn by the host's `textRenderer`, or as markdown if it returns null. The renderer
 * runs as this component's render, so hooks it calls belong to the part. Takes any model in
 * context, as `useLocalModel()` needs a component with a model spec.
 */
const appTextPart = hoistCmp.factory<TextPartProps>({
    displayName: 'ChatAppTextPart',
    model: uses('*', {optional: true}),

    render({model: _model, ...props}) {
        const {part, context, host} = props,
            content = host.textRenderer(part, context);
        if (content == null) return textPart(props);
        return div({
            className: classNames('xh-chat-message__text', 'xh-chat-message__text--app'),
            children: content
        });
    }
});

interface WorkingCueProps extends HoistProps {
    message: ChatMessage;
    chatModel: ChatModel;
    isLast: boolean;
}

const workingCue = hoistCmp.factory<WorkingCueProps>({
    displayName: 'ChatWorkingCue',
    model: false,
    className: 'xh-chat-message__working',

    render({className, message, chatModel, isLast}) {
        if (ChatKit.defaults.workingCue) {
            return div({className, children: appWorkingCue({message, chatModel, isLast})});
        }
        // The reply has no rows yet, so no row shows a running tool's spinner.
        return div({
            className: classNames(className, 'xh-chat-message__working--kit'),
            children: chatReplyLiveStatus({message, chatModel, isLast, alwaysSpin: true})
        });
    }
});

// The app's cue runs as this component's render, so hooks it calls belong to the cue, and a
// switch between the app's cue and the kit's never mixes their hooks. Takes any model in context,
// as `useLocalModel()` needs a component with a model spec.
const appWorkingCue = hoistCmp.factory<WorkingCueProps>({
    displayName: 'ChatAppWorkingCue',
    model: uses('*', {optional: true}),

    render({message, chatModel}) {
        return ChatKit.defaults.workingCue?.({message, chatModel}) ?? null;
    }
});

interface DataPartProps extends HoistProps {
    part: ChatDataPart;
    context: ChatPartRenderContext;
    host: ChatTranscript;

    /** Edit Question, for a fixed "not found" reply. */
    onEditQuestion: () => void;
}

// The renderer runs as this component's render, so hooks it calls belong to the part. Takes any
// model in context, as `useLocalModel()` needs a component with a model spec.
const dataPart = hoistCmp.factory<DataPartProps>({
    displayName: 'ChatDataPart',
    model: uses('*', {optional: true}),
    className: 'xh-chat-message__data',

    render({className, part, context, host, onEditQuestion}) {
        const renderer = getOwn(host.dataRenderers ?? {}, part.dataType);
        if (renderer) {
            // A part that shows nothing takes no space, nor a gap in the message's layout.
            const content = renderer(part, context);
            return isBlankNode(content) ? null : div({className, children: content});
        }

        // The built-in template, unless the app registers its own renderer for the type.
        if (part.dataType === CHAT_NO_ANSWER_DATA_TYPE) {
            return div({className, children: chatNoAnswer({part, onEditQuestion})});
        }

        return div({
            className: classNames(className, 'xh-chat-message__data--unrendered'),
            children: [
                div({className: 'xh-chat-message__data-type', children: part.dataType}),
                jsonView({value: part.data})
            ]
        });
    }
});

function fileRow(files: ChatFilePart[], allowImages: ChatImagePolicy): ReactNode {
    return div({
        key: `files-${files[0].id}`,
        className: 'xh-chat-message__files',
        children: files.map(file => chatFileChip({key: file.id, file, allowImages}))
    });
}

function isSource(part: ChatPart): boolean {
    return part.type === 'source';
}

/**
 * How a reply that ended short ended, inline at the end of its body. A failed reply shows what
 * happened, in the danger color, with Edit Prompt. A server that ended the run says why, in the
 * warning color. A stop is the user's choice, so it stays quiet. A reply cut off at the length
 * limit says so.
 */
function replyNotice(props: ViewProps, chatModel: ChatModel): ReactNode {
    const {message, onEditPrompt} = props;
    if (message.isStreaming || message.status === 'paused') return null;

    const status = getChatReplyStatus({message});
    switch (status) {
        case 'error':
        case 'waitingToRetry':
            return div({
                key: 'notice',
                className: 'xh-chat-message__failed',
                // No live role: the composer's status region announces the failure.
                children: [
                    Icon.error({className: 'xh-chat-message__failed-icon'}),
                    div({
                        className: 'xh-chat-message__failed-text',
                        children: [
                            span({
                                className: 'xh-chat-message__failed-title',
                                children: 'The reply failed.'
                            }),
                            span({
                                className: 'xh-chat-message__failed-cause',
                                children: getFailureCause(message)
                            })
                        ]
                    }),
                    onEditPrompt && chatModel?.allowEdit
                        ? button({
                              className: 'xh-chat-message__failed-edit',
                              icon: Icon.edit(),
                              text: 'Edit Prompt',
                              disabled: chatModel.isBusy,
                              onClick: () => onEditPrompt(message)
                          })
                        : null
                ]
            });
        case 'interrupted':
        case 'cancelledByServer':
            return notice('xh-chat-message__notice--warning', [
                chatStatusCue({key: 'cue', status}),
                message.error
                    ? span({
                          key: 'reason',
                          className: 'xh-chat-message__notice-detail',
                          children: message.error
                      })
                    : null
            ]);
        case 'aborted':
        case 'detached':
            return notice(null, chatStatusCue({status}));
    }

    if (message.metadata.finishReason === 'length') {
        return notice('xh-chat-message__notice--warning', [
            Icon.warning({key: 'icon'}),
            span({key: 'text', children: 'Cut off at the length limit.'})
        ]);
    }
    return null;
}

function notice(className: string, items: ReactNode): ReactNode {
    return div({
        key: 'notice',
        className: classNames('xh-chat-message__notice', className),
        children: items
    });
}

//------------------------
// Action bar
//------------------------
interface ActionBarProps extends HoistProps {
    message: ChatMessage;

    /** Render context of the message. Its `chatModel` offers the actions beyond Copy. */
    context: ChatPartRenderContext;
    isLast: boolean;

    /** True for a fixed "not found" reply, which has nothing to regenerate. */
    isNoAnswer: boolean;
    impl: ChatMessageViewLocalModel;

    /** App actions, added after the built-in ones. */
    extraActions: ChatMessageRenderFn;
}

const actionBar = hoistCmp.factory<ActionBarProps>({
    displayName: 'ChatMessageActions',
    model: false,

    render({message, context, isLast, isNoAnswer, impl, extraActions}) {
        const {chatModel} = context,
            isBusy = !!chatModel?.isBusy,
            {host} = context,
            {isAssistant, isUser, status} = message,
            isFailed = isAssistant && status === 'error',
            copyText = isFailed ? null : getCopyText(message, host),
            // A failed reply has nothing to regenerate: Try Again, above the composer, covers it.
            canRegenerate =
                !!chatModel?.allowRegenerate &&
                isAssistant &&
                isLast &&
                !isBusy &&
                !isFailed &&
                !isNoAnswer,
            canEdit = isUser && !!chatModel?.allowEdit,
            appActions = extraActions?.(message, context) ?? [],
            primary = [
                isFailed
                    ? chatCopyButton({
                          key: 'copy',
                          label: 'Copy Details',
                          getCopyText: () => formatFailureDetails(message)
                      })
                    : copyText?.trim()
                      ? chatCopyButton({key: 'copy', getCopyText: () => copyText})
                      : null,
                canEdit
                    ? button({
                          key: 'edit',
                          ref: impl.editButtonRef,
                          icon: Icon.edit(),
                          tooltip: isBusy ? 'Stop the reply to edit' : 'Edit',
                          'aria-label': 'Edit',
                          disabled: isBusy,
                          onClick: () => impl.startEdit()
                      })
                    : null,
                canRegenerate
                    ? button({
                          key: 'regenerate',
                          icon: Icon.refresh(),
                          tooltip: 'Regenerate',
                          'aria-label': 'Regenerate',
                          onClick: () => {
                              // The reply goes, and a pending rating of it with it. So does the
                              // button, so focus goes to the composer, where the new reply ends.
                              impl.feedback.discardForm();
                              chatModel.composerModel.focus();
                              chatModel.regenerateAsync(message.id).catchDefault();
                          }
                      })
                    : null
            ].filter(it => it),
            thumbs = impl.feedback.canRate
                ? feedbackThumbs(impl.feedback, isNoAnswer).filter(it => it)
                : [],
            groups = [primary, thumbs, appActions].filter(it => it.length);

        if (!groups.length) return null;

        return div({
            className: 'xh-chat-message__actions',
            // A group, not a toolbar: each action is its own tab stop, with no arrow keys.
            role: 'group',
            'aria-label': 'Message actions',
            children: groups.flatMap((items, idx) =>
                idx
                    ? [
                          span({
                              key: `sep${idx}`,
                              className: 'xh-chat-message__actions-sep',
                              'aria-hidden': true
                          }),
                          ...items
                      ]
                    : items
            )
        });
    }
});

/**
 * The text Copy copies from a message - the host's choice, else words for UI in its text, else its
 * text - or null for none.
 */
function getCopyText(message: ChatMessage, host: ChatTranscript): string {
    if (host?.getCopyText) return host.getCopyText(message);
    const textParts = message.parts.filter((it): it is ChatTextPart => it.type === 'text');
    return getUiCopyText(textParts, message.id, host?.catalog) ?? message.text;
}

/** What shows under a reply, below its action bar: the open feedback form. */
function afterReply(props: ViewProps, impl: ChatMessageViewLocalModel): ReactNode {
    const {feedback} = impl;
    if (!feedback.form) return null;
    return div({
        key: 'after',
        className: 'xh-chat-message__after',
        children: chatFeedbackForm({key: 'feedback', model: feedback})
    });
}

/** The app's handler, with the message's render context bound - for every source, or per type. */
function withContext(
    handler: ChatSourceClickHandler,
    context: ChatPartRenderContext
): ChatSourceLinks['onSourceClick'] {
    if (!handler) return null;
    if (isFunction(handler)) return source => handler(source, context);
    return mapValues(handler, fn => (fn ? source => fn(source, context) : null));
}
