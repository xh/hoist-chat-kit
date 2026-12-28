import {compact, isEmpty, isString} from 'lodash';
import {type ReactNode, useContext} from 'react';
import {div, span} from '@xh/hoist/cmp/layout';
import {hoistCmp, HoistModel, type HoistProps, useLocalModel, uses} from '@xh/hoist/core';
import {button} from '@xh/hoist/cmp/button';
import {Icon} from '@xh/hoist/icon';
import {action, observable} from '@xh/hoist/mobx';
import {chatMarkdown} from '../../../cmp/markdown';
import {
    type ChatModel,
    type ChatPartRenderContext,
    type ChatToolCallPart,
    type ChatToolSpec,
    isToolCallFinal
} from '../../../core';
import '../../../styles/vars.scss';
import './ChatToolCall.scss';
import classNames from 'classnames';
import {jsonView} from './impl/JsonView';
import {
    getErrorLine,
    getInlineStatus,
    getToolCallStatusKind,
    getToolCallStatusLabel,
    getToolTitle,
    type InlineCallStatus,
    statusGlyph
} from './impl/ToolCallStatus';
import {chatSpinner} from '../../impl/ChatLiveCues';
import {chatToolApproval} from './impl/ChatToolApproval';
import {ReplyDetachedContext} from './impl/ReplyDetached';
import {getHostToolSpec, getToolCallDisplay} from './impl/groupParts';
import {CHAT_MARKDOWN_COMPONENTS} from './ChatMarkdownComponents';

/** Props for {@link ChatToolCall}. */
export interface ChatToolCallProps extends HoistProps {
    /** The tool call to show. */
    part: ChatToolCallPart;

    /**
     * Render context of the message that holds the call - passed to the tool's renderer. Pass a
     * stable object, such as the one a part renderer receives. Its `host` supplies the tool's
     * display config, and its `chatModel` approves or denies the call. A transcript, with no
     * `chatModel`, shows the call with no Allow or Deny.
     */
    context: ChatPartRenderContext;
}

/**
 * A tool call by the model, as a quiet 28px row with an outline. The row leads with the call's
 * status - a spinner while it runs, then a check, or a mark for a failure or a denial - then the
 * tool's title and name, with the first line of any error, and its summary and status words at the
 * right. The row opens to show the call's input and output as JSON, or the tool's own rendering. A
 * row with a `renderer` starts open. A call waiting for approval frames itself in the attention
 * color, and shows Allow and Deny, with an optional reason sent with either. A call still open in a
 * reply left running on the server shows as "Not finished yet", with no spinner and no Allow or
 * Deny.
 *
 * Display is configured per tool by its {@link ChatToolSpec}: `displayName`, `icon`, `summary`,
 * `renderer` and `approvalPrompt`. A tool with `display: 'inline'` shows its renderer's output with
 * no row, or with no renderer its output itself. The output is the call's progress, so a quiet
 * status line shows below it only while its input streams, or if the call fails, is denied or is
 * cancelled. An inline call that waits for approval shows Allow and Deny. A tool with
 * `display: 'hidden'` shows nothing, except while a call waits for the user. A `timeline` call
 * shows here as a row - in a reply, the message view puts it in a `ChatTimeline` instead.
 *
 * The body mounts only while the row is open, and a custom renderer renders as a component of its
 * own, so it may use hooks. The row re-renders only when its part changes.
 */
export const [ChatToolCall, chatToolCall] = hoistCmp.withFactory<ChatToolCallProps>({
    displayName: 'ChatToolCall',
    className: 'xh-chat-tool-call',

    render({className, part, context}, ref) {
        const impl = useLocalModel(ChatToolCallLocalModel),
            isDetached = useContext(ReplyDetachedContext),
            {chatModel} = context,
            host = context.host ?? chatModel,
            spec = getHostToolSpec(host, part.toolName);

        switch (host ? getToolCallDisplay(part, host) : 'card') {
            case 'hidden':
                return null;
            case 'inline':
                return inlineToolCall({
                    ref,
                    className,
                    part,
                    context,
                    chatModel,
                    spec,
                    impl,
                    isDetached
                });
        }

        // A call left open in a reply the chat no longer follows waits on no one here.
        const {state, toolName} = part,
            isApproval = state === 'approval-requested' && !isDetached,
            hasRenderer = !!spec?.renderer,
            hasBody = hasRenderer || hasDefaultBody(part),
            isExpanded = hasBody && (impl.expanded ?? (isApproval || hasRenderer)),
            kind = getToolCallStatusKind(part, spec, isDetached),
            title = getToolTitle(part, spec),
            errorLine = getErrorLine(part),
            statusLabel = getToolCallStatusLabel(part, spec, isDetached),
            meta = compact([spec?.summary?.(part), statusLabel]).join(' · '),
            rowItems = [
                statusGlyph(part, spec, isDetached),
                spec?.icon
                    ? span({className: 'xh-chat-tool-call__icon', children: spec.icon})
                    : null,
                // The tooltip holds the title, which a narrow row cuts, and the tool's own name,
                // which compact density hides.
                span({
                    className: 'xh-chat-tool-call__title',
                    title: title !== toolName ? `${title} (${toolName})` : title,
                    children: title
                }),
                title !== toolName
                    ? span({className: 'xh-chat-tool-call__name', children: toolName})
                    : null,
                errorLine
                    ? span({
                          className: 'xh-chat-tool-call__detail',
                          title: errorLine,
                          children: errorLine
                      })
                    : null,
                span({className: 'xh-chat-tool-call__meta', children: meta}),
                hasBody
                    ? span({
                          className: 'xh-chat-tool-call__chevron',
                          children: isExpanded ? Icon.groupRowExpanded() : Icon.groupRowCollapsed()
                      })
                    : null
            ];

        return div({
            ref,
            className: classNames(
                className,
                `xh-chat-tool-call--${state}`,
                `xh-chat-tool-call--${kind}`,
                {'xh-chat-tool-call--expanded': isExpanded}
            ),
            children: [
                // A row with nothing to open is a plain row, not a button that does nothing.
                hasBody
                    ? button({
                          className: 'xh-chat-tool-call__header',
                          text: span({className: 'xh-chat-tool-call__row', children: rowItems}),
                          'aria-expanded': isExpanded,
                          'aria-label': compact([title, statusLabel]).join(', '),
                          onClick: () => impl.setExpanded(!isExpanded)
                      })
                    : div({
                          className: 'xh-chat-tool-call__header xh-chat-tool-call__header--static',
                          children: span({className: 'xh-chat-tool-call__row', children: rowItems})
                      }),
                isApproval && chatModel ? chatToolApproval({part, spec, chatModel}) : null,
                isExpanded
                    ? div({
                          className: 'xh-chat-tool-call__body',
                          children: hasRenderer
                              ? toolCallBody({part, spec, context})
                              : defaultBody(part)
                      })
                    : null
            ]
        });
    }
});

//------------------
// Implementation
//------------------
class ChatToolCallLocalModel extends HoistModel {
    override xhImpl = true;

    /** Set once the user opens or closes the card - until then it follows the call's state. */
    @observable accessor expanded: boolean = null;

    @action
    setExpanded(expanded: boolean) {
        this.expanded = expanded;
    }
}

interface ToolCallBodyProps extends HoistProps {
    part: ChatToolCallPart;
    spec: ChatToolSpec;
    context: ChatPartRenderContext;
}

// The tool's renderer, as a component of its own: memoized on the part, and the owner of any
// hooks the renderer calls. Takes any model in context, as `useLocalModel()` needs a model spec.
const toolCallBody = hoistCmp.factory<ToolCallBodyProps>({
    displayName: 'ChatToolCallBody',
    model: uses('*', {optional: true}),

    render({part, spec, context}) {
        return spec.renderer(part, context) ?? null;
    }
});

interface InlineToolCallArgs extends ChatToolCallProps {
    chatModel: ChatModel;
    spec: ChatToolSpec;
    impl: ChatToolCallLocalModel;

    /** True if the call's reply was left running on the server - see `ReplyDetachedContext`. */
    isDetached: boolean;
}

/**
 * A call with `display: 'inline'` - the renderer's output, then a quiet caption. A tool with no
 * renderer shows its output: text as markdown, anything else as JSON. The caption shows a status
 * only while the input streams, or if the call fails or is denied - the rendered output is the
 * progress otherwise. A toggle to view the input, and the details of any error, shows on
 * hover or focus. A call with neither a status nor input has no caption.
 *
 * A denied call renders no output, as the user refused what it would show. A call waiting for
 * approval renders none either, unless its spec sets `preview: true`.
 */
function inlineToolCall({
    ref,
    className,
    part,
    context,
    chatModel,
    spec,
    impl,
    isDetached
}: InlineToolCallArgs) {
    const {state, errorText} = part,
        // The approval bar asks for approval itself, so the caption need not say so too.
        inlineStatus = getInlineStatus(part, spec, isDetached),
        status = inlineStatus?.type === 'approval' ? null : inlineStatus,
        inputValue = getInputValue(part),
        hasDetails =
            !isEmpty(inputValue) || ((state === 'output-error' || part.cancelled) && !!errorText),
        isInputShown = hasDetails && !!impl.expanded,
        // A tool with no renderer shows its output itself, once it has one.
        hasOutputView = !!spec.renderer || state === 'output-available',
        showsOutput =
            hasOutputView &&
            state !== 'output-denied' &&
            (state !== 'approval-requested' || spec.preview === true),
        // Items act on what the call showed, so they wait for its output.
        captionItems =
            showsOutput && state === 'output-available'
                ? (spec.captionItems?.(part, context) ?? [])
                : [];

    return div({
        ref,
        className: classNames(
            className,
            'xh-chat-tool-call--inline',
            `xh-chat-tool-call--${state}`
        ),
        children: [
            showsOutput
                ? spec.renderer
                    ? toolCallBody({part, spec, context})
                    : outputView(part.output)
                : null,
            // A call left open in a reply the chat no longer follows waits on no one here.
            state === 'approval-requested' && chatModel && !isDetached
                ? chatToolApproval({part, spec, chatModel})
                : null,
            status || hasDetails || !isEmpty(captionItems)
                ? div({
                      className: classNames('xh-chat-tool-call__caption', {
                          'xh-chat-tool-call__caption--quiet': !status && !isInputShown
                      }),
                      children: [
                          status
                              ? span({
                                    className: `xh-chat-tool-call__caption-status xh-chat-tool-call__caption-status--${status.type}`,
                                    children: [inlineStatusIcon(status.type), status.label]
                                })
                              : null,
                          ...captionItems,
                          hasDetails
                              ? button({
                                    className: 'xh-chat-tool-call__input-toggle',
                                    text: isInputShown ? 'Hide input' : 'View input',
                                    rightIcon: isInputShown
                                        ? Icon.groupRowExpanded()
                                        : Icon.groupRowCollapsed(),
                                    'aria-expanded': isInputShown,
                                    onClick: () => impl.setExpanded(!isInputShown)
                                })
                              : null
                      ]
                  })
                : null,
            isInputShown
                ? div({
                      className: 'xh-chat-tool-call__details',
                      children: [
                          (state === 'output-error' || part.cancelled) && errorText
                              ? div({
                                    className: part.cancelled
                                        ? 'xh-chat-tool-call__denied'
                                        : 'xh-chat-tool-call__error',
                                    children: errorText
                                })
                              : null,
                          !isEmpty(inputValue) ? jsonView({value: inputValue}) : null
                      ]
                  })
                : null
        ]
    });
}

function outputView(output: unknown): ReactNode {
    return div({
        className: 'xh-chat-tool-call__output',
        children: isString(output)
            ? chatMarkdown({content: output, components: CHAT_MARKDOWN_COMPONENTS})
            : jsonView({value: output})
    });
}

function inlineStatusIcon(type: InlineCallStatus['type']): ReactNode {
    switch (type) {
        case 'rendering':
            return chatSpinner();
        case 'approval':
            return Icon.hand();
        case 'error':
            return Icon.warningCircle();
        case 'cancelled':
            return Icon.stopCircle();
        case 'denied':
            return Icon.slashedCircle();
        case 'unfinished':
            return Icon.circle();
    }
}

/** The call's input - its raw text while it streams or if unparseable, else the parsed value. */
function getInputValue(part: ChatToolCallPart): unknown {
    const {state, input, inputText} = part;
    return state === 'input-streaming' || input == null ? inputText : input;
}

/** True if the default body has something to show - an input, or a final result. */
function hasDefaultBody(part: ChatToolCallPart): boolean {
    return !isEmpty(getInputValue(part)) || isToolCallFinal(part);
}

function defaultBody(part: ChatToolCallPart): ReactNode[] {
    const {state, output, errorText, cancelled} = part,
        inputValue = getInputValue(part);

    // A cancelled call settled as an error or a denial, but the user stopped it: not a failure.
    return compact([
        !isEmpty(inputValue) ? section('Input', jsonView({value: inputValue})) : null,
        state === 'output-available' ? section('Output', jsonView({value: output})) : null,
        cancelled
            ? section(
                  'Cancelled',
                  div({className: 'xh-chat-tool-call__denied', children: errorText || 'Stopped.'})
              )
            : null,
        !cancelled && state === 'output-error'
            ? section(
                  'Error',
                  div({
                      className: 'xh-chat-tool-call__error',
                      children: errorText || 'Tool failed.'
                  })
              )
            : null,
        !cancelled && state === 'output-denied'
            ? section(
                  'Denied',
                  div({className: 'xh-chat-tool-call__denied', children: errorText || 'Not run.'})
              )
            : null
    ]);
}

function section(label: string, content: ReactNode): ReactNode {
    return div({
        key: label,
        className: 'xh-chat-tool-call__section',
        children: [div({className: 'xh-chat-tool-call__section-label', children: label}), content]
    });
}
