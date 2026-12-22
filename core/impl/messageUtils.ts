import {isEmpty} from 'lodash';
import type {ChatMessage} from '../message/ChatMessage';
import {
    type ChatDataPart,
    type ChatPart,
    type ChatTextPart,
    type ChatToolCallPart,
    isToolCallFinal
} from '../message/ChatPart';
import {type ChatSubagentData, isChatSubagentPart} from '../message/ChatSubagent';
import {genChatId} from '../../impl/LangUtils';

/**
 * A finished text part, with a new id.
 * @internal
 */
export function createTextPart(text: string): ChatTextPart {
    return {type: 'text', id: genChatId(), text, state: 'done'};
}

/**
 * A copy of a message with one part changed.
 * @internal
 */
export function updatePart<T extends ChatPart>(
    message: ChatMessage,
    partId: string,
    changes: Partial<T>
): ChatMessage {
    const parts = message.parts.map(it => (it.id === partId ? ({...it, ...changes} as T) : it));
    return message.withChanges({parts});
}

/**
 * A copy of a message with its streaming text and reasoning parts marked done. Tool calls are
 * left as they are. Returns the same message if nothing was streaming.
 *
 * @param endedAt - the time to record on the parts it ends. Default now.
 * @internal
 */
export function settleStreamingParts(message: ChatMessage, endedAt: number = null): ChatMessage {
    return settleParts(message, null, false, endedAt);
}

/**
 * A copy of a message with nothing left in progress, for a turn that ends early. Streaming text
 * and reasoning parts are marked done. Unfinished tool calls are closed with `reason` - as denied
 * if they awaited approval, else as failed - so that every call in the history has a result.
 * Running sub-agents fail with `reason`. Returns the same message if nothing was open.
 *
 * @param isCancelled - true if the user stopped the turn. Closed tool calls are then marked
 *      `cancelled`, and running sub-agents end as `cancelled` rather than failed.
 * @param endedAt - the time to record on the parts it ends. Default now.
 * @internal
 */
export function settleOpenParts(
    message: ChatMessage,
    reason: string,
    isCancelled: boolean = false,
    endedAt: number = null
): ChatMessage {
    return settleParts(message, reason, isCancelled, endedAt);
}

/**
 * A copy of a message with the open tool calls that `isClosed` picks closed with `reason`, as
 * failed - or denied if they awaited approval. Other parts stay as they are. Returns the same
 * message if no call was picked.
 *
 * @param endedAt - the time to record on the calls it ends. Default now.
 * @internal
 */
export function settleOpenCalls(
    message: ChatMessage,
    isClosed: (call: ChatToolCallPart) => boolean,
    reason: string,
    endedAt: number = null
): ChatMessage {
    const calls = message.toolCalls.filter(it => !isToolCallFinal(it) && isClosed(it));
    if (!calls.length) return message;
    const settled = settleOpenParts(message.withChanges({parts: calls}), reason, false, endedAt),
        byId = new Map(settled.parts.map(it => [it.id, it]));
    return message.withChanges({parts: message.parts.map(it => byId.get(it.id) ?? it)});
}

/**
 * The time to record as a part's end: `now`, or null for a part with no start, such as one
 * replayed from events with no timestamps. A duration from no start would be made up.
 * @internal
 */
export function getEndTime(startedAt: number, now: number = Date.now()): number {
    return startedAt != null ? now : null;
}

/**
 * True for a reply left running on the server - `aborted`, with `metadata.detached`.
 * @internal
 */
export function isDetachedReply(message: ChatMessage): boolean {
    return message?.status === 'aborted' && !!message.metadata.detached;
}

/**
 * True for a reply that failed before its run started - for example offline, or a failed thread
 * create - so that the turn's message was never sent. Such a reply has no parts, no mark that its
 * run started, no run id from the server, and no error code from a run. A reply rebuilt from the
 * backend's history carries the mark, as the backend has its turn. The user message shows
 * "Not sent" in its place.
 * @internal
 */
export function isReplyNotSent(reply: ChatMessage): boolean {
    if (!reply?.isAssistant || reply.status !== 'error' || !isEmpty(reply.parts)) return false;
    const {runStarted, runId, errorCode} = reply.metadata;
    return !runStarted && runId == null && errorCode == null;
}

/**
 * True if the user stopped a reply by sending the message after it - a reply that ended `aborted`,
 * not left running on the server, before a user message with the `metadata.stopAndSend` mark.
 * @internal
 */
export function isStoppedBySend(reply: ChatMessage, next: ChatMessage): boolean {
    return (
        !!reply?.isAssistant &&
        reply.status === 'aborted' &&
        !isDetachedReply(reply) &&
        !!next?.isUser &&
        next.metadata.stopAndSend === true
    );
}

/**
 * Why `settleOpenParts` closed a tool call, by how its turn ended.
 * @internal
 */
export const SETTLE_REASONS = {
    complete: 'No result - the conversation moved on.',
    aborted: 'Stopped by the user.',
    cancelled: 'Not completed - the run was cancelled.',
    error: 'Not completed - the turn failed.',
    interrupted: 'Not completed - the response was interrupted.'
};

/**
 * Why a sub-agent failed when its run ended before the sub-agent did.
 * @internal
 */
export const SUBAGENT_UNFINISHED = 'The agent did not finish.';

/**
 * True if a part is a sub-agent that is still running.
 * @internal
 */
export function isRunningSubagent(part: ChatPart): part is ChatDataPart {
    return isChatSubagentPart(part) && (part.data as ChatSubagentData)?.status === 'running';
}

/**
 * True if a part is a sub-agent that is running, or waiting on the user.
 * @internal
 */
export function isOpenSubagent(part: ChatPart): part is ChatDataPart {
    const status = isChatSubagentPart(part) ? (part.data as ChatSubagentData)?.status : null;
    return status === 'running' || status === 'waiting';
}

/**
 * Tool calls from one step of an assistant message that the client must resolve - those not run
 * by the backend.
 * @internal
 */
export function getClientToolCalls(message: ChatMessage, step: number): ChatToolCallPart[] {
    return message.toolCalls.filter(it => it.step === step && !it.providerExecuted);
}

//------------------
// Implementation
//------------------
/**
 * Settle streaming parts - and tool calls and sub-agents too, if given a reason to close them
 * with. A part with no start gets no end - see `getEndTime`.
 */
function settleParts(
    message: ChatMessage,
    toolCallReason: string,
    isCancelled: boolean,
    endedAt: number
): ChatMessage {
    let changed = false;
    const now = endedAt ?? Date.now(),
        parts = message.parts.map((part): ChatPart => {
            switch (part.type) {
                case 'text':
                    if (part.state !== 'streaming') return part;
                    changed = true;
                    return {...part, state: 'done'};
                case 'reasoning':
                    if (part.state !== 'streaming') return part;
                    changed = true;
                    return {...part, state: 'done', endedAt: getEndTime(part.startedAt, now)};
                case 'toolCall':
                    // A server call that waits on an interrupt gets its result from the server.
                    if (toolCallReason == null || isToolCallFinal(part) || part.awaitsResume) {
                        return part;
                    }
                    changed = true;
                    return {
                        ...part,
                        state:
                            part.state === 'approval-requested' ? 'output-denied' : 'output-error',
                        errorText: toolCallReason,
                        endedAt: part.endedAt ?? getEndTime(part.startedAt, now),
                        ...(isCancelled ? {cancelled: true} : {})
                    };
                case 'data': {
                    if (toolCallReason == null || !isOpenSubagent(part)) return part;
                    changed = true;
                    const data: ChatSubagentData = {
                        ...part.data,
                        ...(isCancelled
                            ? {status: 'cancelled'}
                            : {status: 'error', error: toolCallReason}),
                        endedAt: part.data.endedAt ?? getEndTime(part.data.startedAt, now)
                    };
                    return {...part, data};
                }
                default:
                    return part;
            }
        });
    return changed ? message.withChanges({parts}) : message;
}
