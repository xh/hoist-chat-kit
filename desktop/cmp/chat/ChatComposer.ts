import {castArray, isString} from 'lodash';
import {type ReactNode, type Ref, useContext, useLayoutEffect} from 'react';
import {div, input, span, vbox} from '@xh/hoist/cmp/layout';
import {type BoxProps, hoistCmp, type HoistProps, useLocalModel, uses} from '@xh/hoist/core';
import type {ButtonProps} from '@xh/hoist/cmp/button';
import {button} from '@xh/hoist/cmp/button';
import {textArea} from '@xh/hoist/cmp/input';
import {Icon} from '@xh/hoist/icon';
import {throwIf, withDefault} from '@xh/hoist/utils/js';
import {useOnResize} from '@xh/hoist/utils/react';
import {ChatComposerModel} from '../../../core';
import '../../../styles/vars.scss';
import './ChatComposer.scss';
import {chatFileChip} from './ChatFileChip';
import {chatAnnouncerRegions} from './impl/ChatAnnouncerRegions';
import {ChatComposerLocalModel} from './impl/ChatComposerLocalModel';
import {fileDropHint, FileDropZoneContext} from './impl/FileDrop';
import classNames from 'classnames';
import {useBreathing, useSmoothFieldHeight} from '../../impl/ChatMotion';

/** Props for {@link ChatComposer}. */
export interface ChatComposerProps extends HoistProps<ChatComposerModel>, BoxProps {
    /**
     * Items in a row of their own above the input's box - such as context chips or a notice.
     * `--xh-chat-composer-row-gap` spaces the row from the box.
     */
    topItems?: ReactNode;

    /**
     * Content in a row of its own below the input's box, in both layouts - such as a row of
     * settings pills that the inline layout would otherwise fit beside the text.
     * `--xh-chat-composer-row-gap` spaces the row from the box.
     */
    bottomItems?: ReactNode;

    /**
     * Items that lead the input row, before the text - such as a brand mark. They sit level with
     * the first line as the input grows, or the last with `layout: 'inline'`. They breathe while
     * a reply runs, here or on the server - see `breatheStartItems`.
     */
    startItems?: ReactNode;

    /**
     * Items for the left slot of the composer's bar - pills such as a {@link ChatComposerPill}
     * for an agent or tools, or a {@link ChatScopeChip} for a document scope.
     */
    leftItems?: ReactNode;

    /**
     * Items for the right slot of the composer's bar, before the attach and send buttons - such
     * as a context meter.
     */
    rightItems?: ReactNode;

    /**
     * Prompt shown in the empty input. Default 'Send a message...', or, while the reply waits
     * for the user, 'Or tell the assistant what to do instead...'.
     */
    placeholder?: string;

    /**
     * Rows the input grows to. `--xh-chat-composer-input-max-height` caps its height too, so raise
     * both for a taller input. Default 8.
     */
    maxRows?: number;

    /** True to focus the input when the composer mounts. */
    autoFocus?: boolean;

    /**
     * How the Send button looks - for example `{icon: Icon.arrowRight()}`, or a `text` label. For
     * an icon Hoist does not name, register it with `Icon.register()` and pass what it returns.
     * The composer keeps what it does: when it is enabled, its tooltip with the reason it is not,
     * and the swap to Stop. Default a primary button with an up arrow.
     */
    sendButtonProps?: ChatComposerButtonProps;

    /** How the Stop button looks, as `sendButtonProps` for Send. Default outlined, with "Stop". */
    stopButtonProps?: ChatComposerButtonProps;

    /**
     * False to show Send alone, in Stop's place, while a reply is in progress and the draft can be
     * sent. Applies to a chat whose `sendWhileBusy` is 'stopAndSend'. Stop comes back once the
     * draft is empty or cannot go, and Escape stops the reply throughout. Default true: Stop and
     * Send show side by side, so that a user with no keyboard can stop a reply and keep the draft.
     */
    showStopWithDraft?: boolean;

    /**
     * What Send's tooltip and accessible description say while a click stops the reply in
     * progress, in a chat whose `sendWhileBusy` is 'stopAndSend'. Default 'Stop the reply and
     * send'.
     */
    stopAndSendTooltip?: string;

    /**
     * False to keep start items still while a reply runs. By default they breathe - a slow fade
     * and scale - and ease back to rest when it ends, which suits a mark, not a control. They
     * breathe too while the chat's turn runs on the server, as after a page reload - see
     * `ChatModel.isRunningOnServer`. Still under reduced motion. To animate them yourself, set
     * this false and style them under the composer's `xh-chat-composer--busy` class, which the
     * composer takes at the same times.
     */
    breatheStartItems?: boolean;

    /**
     * Where the bar of pills, attach and Send goes. `stacked` puts it in a row under the input.
     * `inline` puts it after the input, in the input's row, for a one-row composer. Default
     * 'stacked'.
     */
    layout?: 'stacked' | 'inline';
}

/**
 * The look of a composer button - the props of a Hoist `Button` that change only how it looks. A
 * `className` adds to the kit's own. A `text` label also names the button for screen readers.
 */
export type ChatComposerButtonProps = Pick<
    ButtonProps,
    'icon' | 'text' | 'intent' | 'minimal' | 'outlined' | 'className'
>;

/**
 * The input for writing a message: one box, with an optional tray of attachments, an
 * auto-growing text area with any start items before it, and a bar with pills on the left and the
 * attach and send buttons on the right. Enter sends and Shift+Enter starts a new line. Up arrow
 * in an empty input recalls the last message. While a reply is in progress, Send becomes a Stop
 * button, and Escape stops too - if the composer's host is a `ChatModel`. The input stays
 * editable, and Enter does nothing until the reply ends. In a chat whose `sendWhileBusy` is
 * 'stopAndSend', Send shows beside Stop once the draft has content. Send and Enter then stop the
 * reply and send the draft at once.
 *
 * Send is disabled while the draft is empty, and for a reason - the host's `sendBlockedReason`,
 * the browser being offline, or a wait before a retry. A reason shows as the button's tooltip and
 * its accessible description, on a focusable wrapper so that keyboard users reach it. Render a
 * {@link ChatStatusRegion} above the composer to state the reason, with its fix.
 *
 * When the model enables attachments, files can be added with the attach button, by pasting, or
 * by dropping them on the composer - or anywhere on a {@link ChatPanel} that holds it. They show
 * as chips above the input until sent. Files left out
 * - of the wrong type, too large, or over the limit - are named under the chips, and read once to
 * screen readers.
 *
 * The composer renders the hidden live regions of `chatAnnouncer`, as the message list does, so
 * that a layout with no list still speaks to screen readers.
 *
 * Uses a {@link ChatComposerModel} from props, or else the `composerModel` of the `ChatModel` in
 * context. A composer model over an app's own {@link ChatComposerHost} needs no `ChatModel`.
 */
export const [ChatComposer, chatComposer] = hoistCmp.withFactory<ChatComposerProps>({
    displayName: 'ChatComposer',
    model: uses(ChatComposerModel, {optional: true}),
    className: 'xh-chat-composer',

    render(
        {
            className,
            model,
            topItems,
            bottomItems,
            startItems,
            leftItems,
            rightItems,
            placeholder,
            maxRows,
            autoFocus,
            sendButtonProps,
            stopButtonProps,
            showStopWithDraft = true,
            stopAndSendTooltip = 'Stop the reply and send',
            layout = 'stacked',
            breatheStartItems = true,
            ...rest
        },
        ref
    ) {
        const impl = useLocalModel(ChatComposerLocalModel),
            {composerModel} = impl,
            // A zone around the composer, such as a ChatPanel, takes file drops in its place.
            fileDrop = useContext(FileDropZoneContext) ? null : impl.fileDrop,
            boxRef = useOnResize(impl.fitInput),
            toolbarRef = useOnResize(impl.fitInput);

        throwIf(!composerModel, 'ChatComposer requires a ChatComposerModel or a ChatModel.');

        const {text, attachments, attachmentErrors, enableAttachments, inputRef, host, chatModel} =
                composerModel,
            isPaused = chatModel?.lastMessage?.status === 'paused',
            isInline = layout === 'inline',
            // The assistant works while its turn runs here, or on the server after a reload.
            isWorking = host.isBusy || !!chatModel?.isRunningOnServer,
            startRef = useBreathing<HTMLDivElement>(breatheStartItems && isWorking);
        useLayoutEffect(() => impl.fitInput(), [impl, text, maxRows]);
        // After the fit, so that the field first takes the input's fitted height.
        const fieldRef = useSmoothFieldHeight<HTMLDivElement>();

        const toolbar = div({
            // Inline, the bar's width sets the input's, as when Stop takes Send's place.
            ref: toolbarRef,
            className: 'xh-chat-composer__toolbar',
            children: [
                div({
                    className: 'xh-chat-composer__left',
                    children: castArray(leftItems)
                }),
                div({
                    className: 'xh-chat-composer__right',
                    children: [
                        ...castArray(rightItems),
                        ...(enableAttachments ? attachButton(composerModel, impl) : []),
                        ...sendButtons(composerModel, impl, {
                            sendButtonProps,
                            stopButtonProps,
                            showStopWithDraft,
                            stopAndSendTooltip
                        })
                    ]
                })
            ]
        });

        return vbox({
            ref,
            className: classNames(className, {
                'xh-chat-composer--inline': isInline,
                'xh-chat-composer--dragging': !!fileDrop?.isDragging,
                'xh-chat-composer--busy': isWorking,
                'xh-chat-composer--attention': isPaused,
                'xh-chat-composer--waiting': !!composerModel.retryWait
            }),
            // Room for the focus ring of the box, which a Box would otherwise clip.
            overflow: 'visible',
            ...rest,
            onPaste: impl.onPaste,
            ...fileDrop?.handlers,
            children: [
                topItems ? div({className: 'xh-chat-composer__top', children: topItems}) : null,
                div({
                    ref: boxRef,
                    className: 'xh-chat-composer__box',
                    onMouseDown: impl.onBoxMouseDown,
                    children: [
                        attachments.length
                            ? div({
                                  className: 'xh-chat-composer__attachments',
                                  children: attachments.map(file =>
                                      chatFileChip({
                                          key: file.id,
                                          file,
                                          onRemove: () => composerModel.removeAttachment(file.id)
                                      })
                                  )
                              })
                            : null,
                        attachmentErrors.length ? attachmentErrorRow(composerModel) : null,
                        inputRow(
                            startItems,
                            startRef,
                            isInline ? toolbar : null,
                            // The field eases to the input's height, which changes at once.
                            div({
                                ref: fieldRef,
                                className: 'xh-chat-composer__field',
                                children: textArea({
                                    className: 'xh-chat-composer__input',
                                    model: composerModel,
                                    bind: 'text',
                                    commitOnChange: true,
                                    spellCheck: true,
                                    autoFocus,
                                    height: null,
                                    placeholder: withDefault(
                                        placeholder,
                                        isPaused
                                            ? 'Or tell the assistant what to do instead...'
                                            : 'Send a message...'
                                    ),
                                    domAttrs: {'aria-label': 'Message'},
                                    ref: inputRef,
                                    onKeyDown: impl.onKeyDown
                                })
                            })
                        ),
                        isInline ? null : toolbar
                    ]
                }),
                bottomItems
                    ? div({className: 'xh-chat-composer__bottom', children: bottomItems})
                    : null,
                fileDrop?.isDragging ? fileDropHint('xh-chat-composer__drop-hint') : null,
                chatAnnouncerRegions()
            ]
        });
    }
});

//------------------
// Implementation
//------------------
/** The input, in a row with any start items before it and an inline bar after it. */
function inputRow(
    startItems: ReactNode,
    startRef: Ref<HTMLDivElement>,
    inlineBar: ReactNode,
    input: ReactNode
): ReactNode {
    const items = castArray(startItems).filter(it => it != null && it !== false);
    if (!items.length && !inlineBar) return input;
    return div({
        className: 'xh-chat-composer__input-row',
        children: [
            items.length
                ? div({ref: startRef, className: 'xh-chat-composer__start', children: items})
                : null,
            input,
            inlineBar
        ]
    });
}

function attachButton(composerModel: ChatComposerModel, impl: ChatComposerLocalModel): ReactNode[] {
    const {accept, maxFiles} = composerModel;
    return [
        button({
            key: 'attach',
            className: 'xh-chat-composer__attach',
            icon: Icon.paperclip(),
            tooltip: 'Attach files',
            'aria-label': 'Attach files',
            onClick: () => impl.fileInputRef.current?.click()
        }),
        // The browser's file dialog opens only from a file input - kept hidden behind the button.
        input({
            key: 'fileInput',
            ref: impl.fileInputRef,
            type: 'file',
            className: 'xh-chat-composer__file-input',
            multiple: maxFiles !== 1,
            accept: accept?.join(','),
            tabIndex: -1,
            onChange: e => impl.onFilesChosen(e.target)
        })
    ];
}

function attachmentErrorRow(composerModel: ChatComposerModel): ReactNode {
    return div({
        className: 'xh-chat-composer__attachment-errors',
        children: [
            Icon.warning(),
            div({
                className: 'xh-chat-composer__attachment-errors-text',
                children: composerModel.attachmentErrors.join(' ')
            }),
            button({
                icon: Icon.x(),
                tooltip: 'Dismiss',
                'aria-label': 'Dismiss',
                onClick: () => composerModel.clearAttachmentErrors()
            })
        ]
    });
}

// Stop takes Send's place while busy, or shows beside it when a send can stop the reply.
function sendButtons(
    composerModel: ChatComposerModel,
    impl: ChatComposerLocalModel,
    props: Pick<
        ChatComposerProps,
        'sendButtonProps' | 'stopButtonProps' | 'showStopWithDraft' | 'stopAndSendTooltip'
    >
): ReactNode[] {
    const {chatModel, canSend, canStopAndSend, isEmpty} = composerModel,
        send = () =>
            sendButton(
                composerModel,
                impl,
                props.sendButtonProps,
                canStopAndSend ? props.stopAndSendTooltip : null
            );
    if (!chatModel?.isBusy) return send();

    const stop = stopButton(composerModel, props.stopButtonProps);
    if (!canStopAndSend || isEmpty) return [stop];
    if (props.showStopWithDraft) return [stop, ...send()];
    return canSend ? send() : [stop];
}

// Named with its word at every width.
function stopButton(
    composerModel: ChatComposerModel,
    stopProps: ChatComposerButtonProps = {}
): ReactNode {
    return button({
        key: 'stop',
        icon: Icon.stop({prefix: 'fas'}),
        text: 'Stop',
        tooltip: 'Stop (Esc)',
        outlined: true,
        ...stopProps,
        className: classNames('xh-chat-composer__stop', stopProps.className),
        'aria-label': labelOf(stopProps.text, 'Stop'),
        onClick: () => {
            composerModel.chatModel.stop();
            composerModel.focus();
        }
    });
}

// A reason Send is disabled, or a note that it stops the reply, shows as its tooltip, and in an
// element that describes it for assistive technology. A disabled button cannot take focus, so a focusable wrapper carries both
// to keyboard users.
function sendButton(
    composerModel: ChatComposerModel,
    impl: ChatComposerLocalModel,
    sendProps: ChatComposerButtonProps = {},
    stopNote: string = null
): ReactNode[] {
    const {canSend, sendDisabledReason: reason} = composerModel,
        note = reason ?? stopNote,
        noteId = `${impl.xhId}-send-note`,
        sendName = labelOf(sendProps.text, 'Send'),
        send = button({
            icon: Icon.arrowUp(),
            intent: 'primary',
            minimal: false,
            ...sendProps,
            className: classNames('xh-chat-composer__send', sendProps.className),
            tooltip: note ?? sendName,
            'aria-label': sendName,
            'aria-describedby': note ? noteId : undefined,
            disabled: !canSend,
            onClick: () => {
                composerModel.focus();
                composerModel.submitAsync().catchDefault();
            }
        });
    return [
        div({
            key: 'note',
            id: noteId,
            className: 'xh-chat-composer__send-reason',
            children: note
        }),
        reason
            ? span({
                  key: 'send',
                  className: 'xh-chat-composer__send-wrap',
                  tabIndex: 0,
                  title: reason,
                  'aria-describedby': noteId,
                  children: send
              })
            : span({key: 'send', className: 'xh-chat-composer__send-wrap', children: send})
    ];
}

/** A button's accessible name: its text label, if it is a string, else the default. */
function labelOf(text: ReactNode, defaultName: string): string {
    return isString(text) && text ? text : defaultName;
}
