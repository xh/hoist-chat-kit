import {compact, isEmpty, isFunction, isString, uniq} from 'lodash';
import type {CSSProperties, ReactNode} from 'react';
import {div, li, span, ul} from '@xh/hoist/cmp/layout';
import {hoistCmp, type HoistProps, type PlainObject, uses} from '@xh/hoist/core';
import {Icon} from '@xh/hoist/icon';
import {pluralize} from '@xh/hoist/utils/js';
import {chatMarkdown} from '../../../../cmp/markdown';
import type {
    ChatDataPart,
    ChatTextPart,
    ChatTranscript,
    ChatPart,
    ChatPartRenderContext,
    ChatToolCallPart,
    ChatToolSpec
} from '../../../../core';
import {getOwn} from '../../../../impl/LangUtils';
import classNames from 'classnames';
import {chatElapsed} from '../ChatElapsed';
import {chatCopyButton} from '../ChatCopyButton';
import {chatErrorBoundary} from '../ChatErrorBoundary';
import {chatSpinner} from '../../../impl/ChatLiveCues';
import {
    type ChatTimelineActivityItem,
    type ChatTimelineAgentItem,
    type ChatTimelineBatchItem,
    type ChatTimelineCallItem,
    type ChatTimelineItem,
    describeActivity,
    getActivityIcon,
    formatStepDuration,
    getSpanMs,
    getTimelineCalls,
    summarizeInput
} from './ChatTimelineItems';
import type {ChatTimelineLocalModel} from './ChatTimelineLocalModel';
import {getHostActivitySpec, getHostToolSpec} from './groupParts';
import {CHAT_MARKDOWN_COMPONENTS} from '../ChatMarkdownComponents';
import {getErrorLine, getToolTitle, isAwaitingAnswer, UNFINISHED_LABEL} from './ToolCallStatus';

/** Levels of nesting shown as indent. Deeper rows name their parent instead. @internal */
export const TIMELINE_MAX_DEPTH = 3;

/** Lines a details pane shows before it offers the rest in full. @internal */
export const TIMELINE_PANE_MAX_LINES = 500;

/** What every row of one timeline reads. @internal */
export interface ChatTimelineRowContext {
    impl: ChatTimelineLocalModel;

    /** The conversation, for the specs of its tools. */
    host: ChatTranscript;

    /** The render context of a part, for its tool, data or text renderer. */
    getContext: (part: ChatPart) => ChatPartRenderContext;

    /** True once the reply was stopped - calls still in flight show as cancelled. */
    isStopped: boolean;

    /**
     * True if the reply was left running on the server - calls and sub-agents still open show as
     * not finished yet.
     */
    isDetached?: boolean;

    /** True while the reply streams. A sub-agent shows as running only then. */
    isLive: boolean;

    /** Id of the row that holds the tree's one tab stop. */
    tabStopId: string;
}

/**
 * The rows of a timeline, as tree items, nested to `depth`.
 * @internal
 */
export function timelineRows(
    items: ChatTimelineItem[],
    ctx: ChatTimelineRowContext,
    depth: number = 0,
    parentName: string = null
): ReactNode[] {
    return items.map(item => {
        switch (item.type) {
            case 'call':
                return callRow(item, ctx, depth, parentName);
            case 'batch':
                return batchRow(item, ctx, depth, parentName);
            case 'agent':
                return agentRow(item, ctx, depth, parentName);
            case 'activity':
                return activityRow(item, ctx, depth, parentName);
            case 'narration':
                return treeItem({
                    id: item.id,
                    depth,
                    ctx,
                    className: 'xh-chat-timeline__leaf',
                    children: [
                        div({
                            key: 'text',
                            className: 'xh-chat-timeline__narration',
                            // An app's renderer that fails takes down its row, not the block.
                            children: chatErrorBoundary({
                                resetKey: item.part.state,
                                children: narrationText({
                                    part: item.part,
                                    host: ctx.host,
                                    context: ctx.getContext(item.part)
                                })
                            })
                        })
                    ]
                });
            case 'reasoning':
                return reasoningRow(item.part.id, item, ctx, depth);
        }
    });
}

//------------------
// Rows
//------------------
/** The state a call's row shows. */
type RowState =
    'running' | 'approval' | 'question' | 'done' | 'failed' | 'denied' | 'cancelled' | 'unfinished';

function getRowState(
    part: ChatToolCallPart,
    spec: ChatToolSpec,
    {isStopped, isDetached}: Pick<ChatTimelineRowContext, 'isStopped' | 'isDetached'>
): RowState {
    if (part.cancelled) return 'cancelled';
    switch (part.state) {
        case 'output-available':
            return 'done';
        case 'output-error':
            return 'failed';
        case 'output-denied':
            return 'denied';
        case 'approval-requested':
            return isStopped ? 'cancelled' : isDetached ? 'unfinished' : 'approval';
        default:
            if (isStopped) return 'cancelled';
            if (isDetached) return 'unfinished';
            return isAwaitingAnswer(part, spec) ? 'question' : 'running';
    }
}

function callRow(
    item: ChatTimelineCallItem,
    ctx: ChatTimelineRowContext,
    depth: number,
    parentName: string
): ReactNode {
    const {part, retry} = item,
        {impl, host} = ctx,
        spec = getHostToolSpec(host, part.toolName),
        state = getRowState(part, spec, ctx),
        title = getToolTitle(part, spec),
        input = summarizeInput(part, spec),
        // A call that waits for an answer shows its card under the line, not in its row.
        hasDetails = state !== 'question' && hasCallDetails(part, spec),
        isOpen = hasDetails && impl.isRowOpen(part.id),
        isApproved = state === 'done' && needsApproval(spec, part),
        deniedReason = state === 'denied' ? getDeniedReason(part) : null,
        took = getCallMs(part),
        status = getStatusWords(part, state);

    return treeItem({
        id: part.id,
        depth,
        ctx,
        isOpen: hasDetails ? isOpen : null,
        className: classNames(`xh-chat-timeline__item--${state}`),
        label: compact([
            title,
            state === 'question' ? null : input.text,
            rowStateLabel(state, {status, retry, took, deniedReason, isApproved})
        ]).join(', '),
        children: [
            rowLine({
                ctx,
                id: part.id,
                depth,
                isOpen,
                hasDetails,
                icon: callIcon(state, spec),
                title: depthTitle(title, depth, parentName),
                input: status
                    ? null
                    : compact([retry ? `retry ${retry} · ` : null, input.text]).join('') ||
                      (state === 'running' ? 'running' : null),
                isCode: input.isCode && !status,
                status,
                tag: isApproved ? 'Approved' : null,
                time: callTime(part, state)
            }),
            deniedReason
                ? div({
                      key: 'reason',
                      className: 'xh-chat-timeline__reason',
                      children: `You: “${deniedReason}”`
                  })
                : null,
            isOpen
                ? timelineDetails({key: 'details', part, spec, context: ctx.getContext(part)})
                : null
        ]
    });
}

function batchRow(
    item: ChatTimelineBatchItem,
    ctx: ChatTimelineRowContext,
    depth: number,
    parentName: string
): ReactNode {
    const {impl, host} = ctx,
        calls = item.items.map(it => it.part),
        first = calls[0],
        spec = getHostToolSpec(host, first.toolName),
        title = getToolTitle(first, spec),
        states = calls.map(it => getRowState(it, spec, ctx)),
        failed = states.filter(it => it === 'failed').length,
        isRunning = states.includes('running'),
        isUnfinished = !isRunning && states.includes('unfinished'),
        isOpen = impl.isRowOpen(item.id),
        targets = uniq(compact(calls.map(it => summarizeInput(it, spec).text))),
        shown = targets.slice(0, 4),
        input = shown.length
            ? shown.join(', ') + (targets.length > 4 ? `, +${targets.length - 4}` : '')
            : null,
        spanMs = getSpanMs(calls);

    return treeItem({
        id: item.id,
        depth,
        ctx,
        isOpen,
        className: classNames('xh-chat-timeline__item--batch', {
            'xh-chat-timeline__item--failed': failed > 0
        }),
        label: compact([
            title,
            `${calls.length} calls`,
            failed ? `${failed} failed` : null,
            isRunning ? 'running' : isUnfinished ? UNFINISHED_LABEL.toLowerCase() : null
        ]).join(', '),
        children: [
            rowLine({
                ctx,
                id: item.id,
                depth,
                isOpen,
                hasDetails: true,
                icon: callIcon(
                    isRunning
                        ? 'running'
                        : isUnfinished
                          ? 'unfinished'
                          : failed
                            ? 'failed'
                            : 'done',
                    spec
                ),
                title: depthTitle(title, depth, parentName),
                count: calls.length,
                input,
                time: isRunning
                    ? liveTime(first.startedAt)
                    : spanMs != null
                      ? formatStepDuration(spanMs)
                      : null
            }),
            isOpen ? group(timelineRows(item.items, ctx, depth + 1, title)) : null
        ]
    });
}

function agentRow(
    item: ChatTimelineAgentItem,
    ctx: ChatTimelineRowContext,
    depth: number,
    parentName: string
): ReactNode {
    const {impl, isLive, isDetached} = ctx,
        {data} = item,
        name = data?.name ?? 'Agent',
        // A reply that is no longer live has nothing running, whatever its data says. One left
        // running on the server shows its open sub-agents as not finished yet.
        isRunning = data?.status === 'running' && isLive,
        isUnfinished = isDetached && (data?.status === 'running' || data?.status === 'waiting'),
        isFailed = data?.status === 'error',
        isCancelled = data?.status === 'cancelled',
        isWaiting = data?.status === 'waiting',
        // Open while it runs, closed once done - until the user opens or closes it.
        isOpen = impl.isRowOpen(item.id, isRunning),
        steps = getTimelineCalls(item.items).length,
        resultText = data?.status === 'complete' ? formatResult(data.result) : null,
        took =
            data?.startedAt != null && data?.endedAt != null ? data.endedAt - data.startedAt : null;

    return treeItem({
        id: item.id,
        depth,
        ctx,
        isOpen,
        className: classNames('xh-chat-timeline__item--agent', {
            'xh-chat-timeline__item--failed': isFailed
        }),
        label: compact([
            name,
            data?.description,
            'agent',
            pluralize('step', steps, true),
            isRunning
                ? 'running'
                : isUnfinished
                  ? UNFINISHED_LABEL.toLowerCase()
                  : isFailed
                    ? data.error
                        ? `failed: ${data.error}`
                        : 'failed'
                    : isCancelled
                      ? 'cancelled'
                      : isWaiting
                        ? 'waiting for you'
                        : null
        ]).join(', '),
        children: [
            rowLine({
                ctx,
                id: item.id,
                depth,
                isOpen,
                hasDetails: true,
                icon: isRunning
                    ? span({className: 'xh-chat-timeline__icon--busy', children: chatSpinner()})
                    : isUnfinished
                      ? Icon.circle({title: UNFINISHED_LABEL})
                      : isFailed
                        ? span({
                              className: 'xh-chat-timeline__icon--error',
                              children: Icon.xCircle()
                          })
                        : isCancelled
                          ? Icon.stopCircle()
                          : isWaiting
                            ? span({
                                  className: 'xh-chat-timeline__icon--attention',
                                  children: Icon.pauseCircle()
                              })
                            : Icon.sparkles(),
                title: depthTitle(name, depth, parentName),
                input: isOpen
                    ? data?.description
                    : compact([
                          data?.description,
                          steps ? pluralize('step', steps, true) : null
                      ]).join(' · '),
                status: isUnfinished
                    ? UNFINISHED_LABEL
                    : isFailed
                      ? (data.error ?? 'Failed')
                      : isCancelled
                        ? 'Cancelled'
                        : isWaiting
                          ? 'Waiting for you'
                          : null,
                time: isRunning
                    ? liveTime(data.startedAt)
                    : took != null
                      ? formatStepDuration(took)
                      : null
            }),
            isOpen
                ? group([
                      ...timelineRows(item.items, ctx, depth + 1, name),
                      resultText
                          ? resultRow(item.id, data.result, resultText, ctx, depth + 1, name)
                          : null
                  ])
                : null
        ]
    });
}

/**
 * A sub-agent's result, as a leaf the user opens. A report that runs to a page stays out of the
 * way until then, and opens in a pane that scrolls past a capped height - as markdown for text,
 * else as JSON.
 */
function resultRow(
    agentId: string,
    result: unknown,
    text: string,
    ctx: ChatTimelineRowContext,
    depth: number,
    parentName: string
): ReactNode {
    const id = `${agentId}-result`,
        isOpen = ctx.impl.isRowOpen(id),
        summary =
            text
                .split('\n')
                .find(it => it.trim())
                ?.trim() ?? '';
    return treeItem({
        key: id,
        id,
        depth,
        ctx,
        isOpen,
        className: 'xh-chat-timeline__item--result',
        label: compact(['Result', isOpen ? null : summary]).join(', '),
        children: [
            rowLine({
                ctx,
                id,
                depth,
                isOpen,
                hasDetails: true,
                icon: Icon.fileText(),
                title: depthTitle('Result', depth, parentName),
                input: isOpen ? null : summary
            }),
            isOpen
                ? div({
                      key: 'details',
                      className: 'xh-chat-timeline__detail',
                      children: isString(result)
                          ? prosePane('Result', text)
                          : pane('Result', null, result)
                  })
                : null
        ]
    });
}

// An activity happens at one moment, so its row has no status and no time.
function activityRow(
    item: ChatTimelineActivityItem,
    ctx: ChatTimelineRowContext,
    depth: number,
    parentName: string
): ReactNode {
    const {part} = item,
        {impl, host} = ctx,
        spec = getHostActivitySpec(host, part.dataType),
        {title, summary} = describeActivity(part, spec),
        hasDetails = !!getDataRenderer(host, part) || !isEmpty(part.data),
        isOpen = hasDetails && impl.isRowOpen(part.id);

    return treeItem({
        id: part.id,
        depth,
        ctx,
        isOpen: hasDetails ? isOpen : null,
        className: 'xh-chat-timeline__item--activity',
        label: compact([title, summary]).join(', '),
        children: [
            rowLine({
                ctx,
                id: part.id,
                depth,
                isOpen,
                hasDetails,
                icon: getActivityIcon(part, spec) ?? Icon.bolt(),
                title: depthTitle(title, depth, parentName),
                input: summary
            }),
            // An app's renderer that fails takes down its details, not the block.
            isOpen
                ? chatErrorBoundary({
                      key: 'details',
                      resetKey: part,
                      children: activityDetails({part, context: ctx.getContext(part), host})
                  })
                : null
        ]
    });
}

function reasoningRow(
    id: string,
    item: Extract<ChatTimelineItem, {type: 'reasoning'}>,
    ctx: ChatTimelineRowContext,
    depth: number
): ReactNode {
    const {part} = item,
        isThinking = part.state === 'streaming',
        isOpen = ctx.impl.isRowOpen(id),
        firstLine = part.text
            .trim()
            .split('\n')[0]
            .replace(/[*_#`>]/g, '')
            .trim(),
        title = isThinking ? 'Thinking' : 'Thought';

    return treeItem({
        id,
        depth,
        ctx,
        isOpen,
        className: 'xh-chat-timeline__item--reasoning',
        label: compact([title, firstLine]).join(', '),
        children: [
            rowLine({
                ctx,
                id,
                depth,
                isOpen,
                hasDetails: true,
                icon: isThinking
                    ? span({className: 'xh-chat-timeline__icon--busy', children: chatSpinner()})
                    : Icon.ai(),
                title,
                input: firstLine,
                time: isThinking
                    ? liveTime(part.startedAt)
                    : part.endedAt != null && part.startedAt != null
                      ? formatStepDuration(part.endedAt - part.startedAt)
                      : null
            }),
            isOpen
                ? div({
                      key: 'details',
                      className: 'xh-chat-timeline__detail',
                      children: div({
                          className: 'xh-chat-timeline__narration',
                          children: chatMarkdown({
                              content: part.text,
                              isStreaming: isThinking,
                              components: CHAT_MARKDOWN_COMPONENTS
                          })
                      })
                  })
                : null
        ]
    });
}

interface NarrationTextProps extends HoistProps {
    part: ChatTextPart;
    host: ChatTranscript;
    context: ChatPartRenderContext;
}

/**
 * Narration between calls, drawn by the host's `textRenderer`, or as markdown if it has none or
 * returns null. The renderer runs as this component's render, so hooks it calls belong to the row.
 * Takes any model in context, as `useLocalModel()` needs a component with a model spec.
 */
const narrationText = hoistCmp.factory<NarrationTextProps>({
    displayName: 'ChatTimelineNarration',
    model: uses('*', {optional: true}),

    render({part, host, context}) {
        return (
            host?.textRenderer?.(part, context) ??
            chatMarkdown({
                content: part.text,
                isStreaming: part.state === 'streaming',
                components: CHAT_MARKDOWN_COMPONENTS
            })
        );
    }
});

interface TreeItemArgs {
    key?: string;
    id: string;
    depth: number;
    ctx: ChatTimelineRowContext;
    className?: string;

    /** True or false for a row that opens, null for one that does not. */
    isOpen?: boolean;

    /** Name for screen readers, as title, input, then state. Default its text. */
    label?: string;
    children: ReactNode[];
}

function treeItem({key, id, depth, ctx, className, isOpen = null, label, children}: TreeItemArgs) {
    return li({
        key: key ?? id,
        className: classNames('xh-chat-timeline__item', className),
        role: 'treeitem',
        // Read by the tree's keyboard handler.
        ...({'data-id': id} as PlainObject),
        'aria-level': depth + 1,
        'aria-expanded': isOpen == null ? undefined : isOpen,
        'aria-label': label,
        tabIndex: ctx.tabStopId === id ? 0 : -1,
        style: {'--xh-chat-timeline-depth': Math.min(depth, TIMELINE_MAX_DEPTH)} as CSSProperties,
        children
    });
}

interface RowLineArgs {
    ctx: ChatTimelineRowContext;
    id: string;
    depth: number;
    isOpen: boolean;
    hasDetails: boolean;
    icon: ReactNode;
    title: ReactNode;
    input?: ReactNode;
    isCode?: boolean;
    count?: number;
    status?: string;
    tag?: string;
    time?: ReactNode;
}

// The 24 px line of a row: icon, title, input or status words, count, time and chevron. A click
// opens a row that has details or children.
function rowLine(args: RowLineArgs): ReactNode {
    const {ctx, id, isOpen, hasDetails, icon, title, input, isCode, count, status, tag, time} =
        args;
    return div({
        key: 'line',
        className: classNames('xh-chat-timeline__row', {
            'xh-chat-timeline__row--open': isOpen,
            'xh-chat-timeline__row--static': !hasDetails
        }),
        onClick: () => {
            ctx.impl.setFocusId(id);
            if (hasDetails) ctx.impl.setRowOpen(id, !isOpen);
        },
        children: [
            span({className: 'xh-chat-timeline__icon', children: icon}),
            span({className: 'xh-chat-timeline__title', children: title}),
            count != null ? span({className: 'xh-chat-timeline__count', children: count}) : null,
            status
                ? span({className: 'xh-chat-timeline__status', title: status, children: status})
                : input
                  ? span({
                        className: classNames('xh-chat-timeline__input', {
                            'xh-chat-timeline__input--code': isCode
                        }),
                        title: isString(input) ? input : undefined,
                        children: input
                    })
                  : span({className: 'xh-chat-timeline__input'}),
            tag ? span({className: 'xh-chat-timeline__tag', children: tag}) : null,
            span({className: 'xh-chat-timeline__time', children: time ?? null}),
            span({
                className: 'xh-chat-timeline__chevron',
                children: hasDetails
                    ? isOpen
                        ? Icon.groupRowExpanded()
                        : Icon.groupRowCollapsed()
                    : null
            })
        ]
    });
}

function group(items: ReactNode[]): ReactNode {
    return ul({key: 'group', className: 'xh-chat-timeline__group', role: 'group', children: items});
}

// Deeper than the indent goes, a row names its parent: "› Limits Checker  Read policy".
function depthTitle(title: string, depth: number, parentName: string): ReactNode {
    if (depth <= TIMELINE_MAX_DEPTH || !parentName) return title;
    return [
        span({key: 'p', className: 'xh-chat-timeline__parent', children: `› ${parentName} `}),
        title
    ];
}

function callIcon(state: RowState, spec: ChatToolSpec): ReactNode {
    switch (state) {
        case 'running':
            return span({className: 'xh-chat-timeline__icon--busy', children: chatSpinner()});
        case 'approval':
        case 'question':
            return span({
                className: 'xh-chat-timeline__icon--attention',
                children: Icon.pauseCircle()
            });
        case 'failed':
            return span({className: 'xh-chat-timeline__icon--error', children: Icon.xCircle()});
        case 'denied':
            return Icon.slashedCircle();
        case 'cancelled':
            return Icon.stopCircle();
        case 'unfinished':
            return Icon.circle({title: UNFINISHED_LABEL});
        default:
            return spec?.icon ?? Icon.wrench();
    }
}

// Words that replace the input when a row fails, waits or ends without running.
function getStatusWords(part: ChatToolCallPart, state: RowState): string {
    switch (state) {
        case 'failed':
            return getErrorLine(part) ?? 'Failed';
        case 'approval':
            return 'Needs approval';
        case 'question':
            return 'Waiting for your answer';
        case 'denied':
            return 'Denied';
        case 'cancelled':
            return 'Cancelled';
        case 'unfinished':
            return UNFINISHED_LABEL;
        default:
            return null;
    }
}

function rowStateLabel(
    state: RowState,
    {
        status,
        retry,
        took,
        deniedReason,
        isApproved
    }: {
        status: string;
        retry: number;
        took: number;
        deniedReason: string;
        isApproved: boolean;
    }
): string {
    const done = compact(['done', took != null ? describeDuration(took) : null]).join(', ');
    switch (state) {
        case 'running':
            return 'running';
        case 'approval':
            return 'needs approval';
        case 'question':
            return 'waiting for your answer';
        case 'failed':
            return `failed: ${status}`;
        case 'denied':
            return deniedReason ? `denied by you: ${deniedReason}` : 'denied by you';
        case 'cancelled':
            return 'cancelled';
        case 'unfinished':
            return UNFINISHED_LABEL.toLowerCase();
        default:
            return compact([
                retry ? `retry ${retry}` : null,
                isApproved ? 'approved' : null,
                done
            ]).join(', ');
    }
}

function describeDuration(ms: number): string {
    if (ms < 100) return 'under 0.1 seconds';
    const secs = Math.round(ms / 100) / 10;
    return `${secs} ${secs === 1 ? 'second' : 'seconds'}`;
}

function callTime(part: ChatToolCallPart, state: RowState): ReactNode {
    switch (state) {
        case 'running':
        case 'question':
        case 'approval':
            return liveTime(part.startedAt);
        case 'denied':
        case 'cancelled':
            return '—';
        default: {
            const took = getCallMs(part);
            return took != null ? formatStepDuration(took) : null;
        }
    }
}

function liveTime(startedAt: number): ReactNode {
    return startedAt != null ? chatElapsed({startedAt}) : null;
}

function getCallMs(part: ChatToolCallPart): number {
    const {startedAt, endedAt} = part;
    return startedAt != null && endedAt != null ? endedAt - startedAt : null;
}

function needsApproval(spec: ChatToolSpec, part: ChatToolCallPart): boolean {
    const {needsApproval} = spec ?? {};
    return isFunction(needsApproval) ? !!needsApproval(part.input ?? {}) : !!needsApproval;
}

// A denial's reason, unless it is the kit's own default text.
function getDeniedReason(part: ChatToolCallPart): string {
    const text = part.errorText?.trim();
    return text && text !== DEFAULT_DENIAL ? text : null;
}

function formatResult(result: unknown): string {
    if (result == null) return null;
    return isString(result) ? result.trim() || null : JSON.stringify(result);
}

function hasCallDetails(part: ChatToolCallPart, spec: ChatToolSpec): boolean {
    return (
        !!spec?.renderer ||
        !isEmpty(part.input ?? part.inputText) ||
        part.state === 'output-error' ||
        (part.state === 'output-available' && part.output != null)
    );
}

//------------------
// Details
//------------------
interface TimelineDetailsProps extends HoistProps {
    part: ChatToolCallPart;
    spec: ChatToolSpec;
    context: ChatPartRenderContext;
}

/**
 * The details of an open call: its tool's own rendering, or else Input, Output and Error panes.
 * Mounted only while the row is open.
 */
const timelineDetails = hoistCmp.factory<TimelineDetailsProps>({
    displayName: 'ChatTimelineDetails',
    model: false,
    className: 'xh-chat-timeline__detail',

    render({className, part, spec, context}) {
        if (spec?.renderer) {
            // An app's renderer that fails takes down its details, not the block. It tries again
            // as the call moves on, such as once its input is complete.
            return div({
                className,
                children: chatErrorBoundary({
                    resetKey: part.state,
                    children: timelineRenderer({part, spec, context})
                })
            });
        }

        const {state, output, errorText, toolName} = part,
            input = isEmpty(part.input) ? part.inputText : part.input;
        return div({
            className,
            children: [
                !isEmpty(input) ? pane('Input', toolName, input) : null,
                state === 'output-available' && output != null
                    ? pane('Output', isString(output) ? 'text' : 'json', output)
                    : null,
                state === 'output-error'
                    ? pane('Error', null, errorText || 'The tool failed.')
                    : null
            ]
        });
    }
});

// The tool's renderer, as a component of its own, so that it may call hooks. Takes any model in
// context, as `useLocalModel()` needs a model spec.
const timelineRenderer = hoistCmp.factory<TimelineDetailsProps>({
    displayName: 'ChatTimelineRenderer',
    model: uses('*', {optional: true}),

    render({part, spec, context}) {
        return spec.renderer(part, context) ?? null;
    }
});

interface ActivityDetailsProps extends HoistProps {
    part: ChatDataPart;
    context: ChatPartRenderContext;
    host: ChatTranscript;
}

/**
 * The details of an open activity: its type's data renderer, as a component of its own so that
 * it may call hooks, or else its data in a pane. Mounted only while the row is open.
 */
const activityDetails = hoistCmp.factory<ActivityDetailsProps>({
    displayName: 'ChatTimelineActivityDetails',
    model: uses('*', {optional: true}),
    className: 'xh-chat-timeline__detail',

    render({className, part, context, host}) {
        const renderer = getDataRenderer(host, part);
        return div({
            className,
            children: renderer
                ? (renderer(part, context) ?? null)
                : pane('Data', part.dataType, part.data)
        });
    }
});

function getDataRenderer(host: ChatTranscript, part: ChatDataPart) {
    return getOwn(host?.dataRenderers ?? {}, part.dataType) ?? null;
}

function pane(label: string, sublabel: string, value: unknown): ReactNode {
    const text = toPaneText(value);
    return div({
        key: label,
        className: 'xh-chat-timeline__pane',
        role: 'group',
        'aria-label': label,
        children: [paneHead(label, sublabel, text), paneBody(value)]
    });
}

/** A pane of prose, rendered as markdown. Its body scrolls past the pane's capped height. */
function prosePane(label: string, text: string): ReactNode {
    return div({
        key: label,
        className: 'xh-chat-timeline__pane',
        role: 'group',
        'aria-label': label,
        children: [
            paneHead(label, null, text),
            div({
                className: 'xh-chat-timeline__pane-body xh-chat-timeline__pane-body--prose',
                tabIndex: 0,
                children: chatMarkdown({content: text, components: CHAT_MARKDOWN_COMPONENTS})
            })
        ]
    });
}

function paneHead(label: string, sublabel: string, text: string): ReactNode {
    return div({
        className: 'xh-chat-timeline__pane-head',
        children: [
            span({className: 'xh-chat-timeline__pane-label', children: label}),
            sublabel ? span({className: 'xh-chat-timeline__pane-sub', children: sublabel}) : null,
            span({className: 'xh-chat-timeline__pane-spacer'}),
            chatCopyButton({getCopyText: () => text, label: `Copy ${label.toLowerCase()}`})
        ]
    });
}

// A pane's body: one block per line, capped at 500 lines, scrolled inside its 240 px.
function paneBody(value: unknown): ReactNode {
    const lines = toPaneText(value).split('\n'),
        shown = lines.slice(0, TIMELINE_PANE_MAX_LINES);
    return [
        div({
            key: 'body',
            className: 'xh-chat-timeline__pane-body',
            tabIndex: 0,
            children: shown.map((line, idx) => div({key: idx, children: line || ' '}))
        }),
        lines.length > shown.length
            ? div({
                  key: 'more',
                  className: 'xh-chat-timeline__pane-more',
                  children: `Showing ${shown.length} of ${lines.length} lines`
              })
            : null
    ];
}

function toPaneText(value: unknown): string {
    if (value == null) return '';
    if (isString(value)) return value;
    try {
        return JSON.stringify(value, null, 2);
    } catch (ignored) {
        return String(value);
    }
}

//------------------
// Implementation
//------------------
const DEFAULT_DENIAL = 'The user denied this tool call.';
