import {findLastIndex, isEmpty, max, min, omit} from 'lodash';
import {
    CHAT_NO_ANSWER_DATA_TYPE,
    type ChatInterrupt,
    type ChatMessage,
    type ChatPart,
    type ChatSubagentData,
    isChatSubagentPart,
    isToolCallCancelled,
    isToolCallFinal
} from '../../../../core';
import {isReplyNotSent, isStoppedBySend} from '../../../../core/impl/messageUtils';

/**
 * The replies that show as part of a later one, for a list with `mergeStopAndSend`: those the user
 * cut short with a follow-up. Keyed by the id of the reply that shows them, oldest first.
 *
 * Each is a copy of the stored reply, trimmed to the work that carries over: finished steps, the
 * text and reasoning between them, sources, and the user's own answers to an agent's questions.
 * Calls and sub-agents the stop cut short go, with all that nests under them, and so does anything
 * after the last finished step. Steps count back from -1, so that they never match those of the
 * reply that shows them.
 *
 * A reply stays on its own while the follow-up has no reply, or was never sent.
 * @internal
 */
export function getCarriedReplies(messages: ChatMessage[]): Map<string, ChatMessage[]> {
    const ret = new Map<string, ChatMessage[]>();
    let stopped: ChatMessage[] = [];
    messages.forEach((message, idx) => {
        if (!message.isAssistant) return;
        const next = messages[idx + 2];
        if (
            isStoppedBySend(message, messages[idx + 1]) &&
            next?.isAssistant &&
            !isReplyNotSent(next)
        ) {
            stopped.push(message);
        } else if (stopped.length) {
            ret.set(message.id, trimAll(stopped));
            stopped = [];
        }
    });
    return ret;
}

/** The parts of a reply with those carried into it. @internal */
export interface JoinedReplyParts {
    /** All parts, carried first, each with its own id. */
    parts: ChatPart[];

    /** All parts, carried last - the order that numbers sources, so that the reply's keep theirs. */
    sources: ChatPart[];

    /** The id of the stored reply that holds each carried part, by part id. */
    origins: Map<string, string>;
}

/**
 * Join a reply's own parts with those carried into it, for display as one reply. Part ids are
 * unique only within a message, so a carried part whose id the reply also uses takes another.
 * @internal
 */
export function joinReplyParts(carried: ChatMessage[], own: ChatPart[]): JoinedReplyParts {
    const origins = new Map<string, string>();
    if (isEmpty(carried)) return {parts: own, sources: own, origins};

    const taken = new Set(own.map(it => it.id)),
        ownSources = own.filter(it => it.type === 'source'),
        // One marker would stop the reply's own sources from going by position.
        dropMarkers = ownSources.length > 0 && ownSources.every(it => it.marker == null),
        parts = carried.flatMap(message =>
            message.parts.map(part => {
                let ret = part;
                if (dropMarkers && part.type === 'source') ret = omit(part, 'marker') as ChatPart;
                if (taken.has(part.id)) ret = {...ret, id: `${message.id}-${part.id}`};
                taken.add(ret.id);
                origins.set(ret.id, message.id);
                return ret;
            })
        );
    return {parts: [...parts, ...own], sources: [...own, ...parts], origins};
}

//------------------
// Implementation
//------------------
function trimAll(replies: ChatMessage[]): ChatMessage[] {
    const ret: ChatMessage[] = [];
    let end = 0;
    [...replies].reverse().forEach(reply => {
        const trimmed = trim(reply),
            interrupts: ChatInterrupt[] = trimmed.metadata.interrupts,
            steps = compactSteps([...trimmed.parts, ...interrupts]),
            shift = end - ((max(steps) ?? -1) + 1),
            move = <T extends {step?: number}>(it: T): T =>
                it.step == null ? it : {...it, step: it.step + shift};
        end = min([end, ...steps.map(it => it + shift)]);
        ret.unshift(
            trimmed.withChanges({
                parts: trimmed.parts.map(move),
                metadata: {...trimmed.metadata, interrupts: interrupts.map(move)}
            })
        );
    });
    return ret;
}

function trim(reply: ChatMessage): ChatMessage {
    const cut = getCutSubagentIds(reply.parts),
        kept = reply.parts.filter(it => !isCutShort(it, cut)),
        keptIds = new Set(kept.map(it => it.id)),
        interrupts = ((reply.metadata.interrupts ?? []) as ChatInterrupt[]).filter(
            it =>
                it.response != null &&
                !it.response.declinedBy &&
                (it.toolCallId == null || keptIds.has(it.toolCallId))
        ),
        answeredStep = max(compactSteps(interrupts)) ?? -1,
        lastIdx = findLastIndex(
            kept,
            it => isFinishedStep(it) || (it.step != null && it.step <= answeredStep)
        );
    return reply.withChanges({
        // Sources stay with the steps that found them, which they can follow.
        parts: lastIdx < 0 ? [] : kept.filter((it, idx) => idx <= lastIdx || it.type === 'source'),
        metadata: {...reply.metadata, interrupts}
    });
}

/** The sub-agents that never finished, and those that they started. */
function getCutSubagentIds(parts: ChatPart[]): Set<string> {
    const agents = parts.filter(isChatSubagentPart),
        ret = new Set<string>();
    let size: number;
    do {
        size = ret.size;
        agents.forEach(it => {
            const {status, parentSubagentRunId} = it.data as ChatSubagentData;
            if (
                ['running', 'waiting', 'cancelled'].includes(status) ||
                ret.has(parentSubagentRunId)
            ) {
                ret.add(it.id);
            }
        });
    } while (ret.size > size);
    return ret;
}

function isCutShort(part: ChatPart, cutSubagentIds: Set<string>): boolean {
    if (part.type === 'toolCall') {
        return (
            !isToolCallFinal(part) ||
            isToolCallCancelled(part) ||
            cutSubagentIds.has(part.subagentRunId)
        );
    }
    if (part.type === 'data') {
        return (
            part.dataType === CHAT_NO_ANSWER_DATA_TYPE ||
            cutSubagentIds.has(part.id) ||
            cutSubagentIds.has(part.subagentRunId)
        );
    }
    return false;
}

function isFinishedStep(part: ChatPart): boolean {
    return part.type === 'toolCall' || part.type === 'data' || part.type === 'file';
}

function compactSteps(items: Array<{step?: number}>): number[] {
    return items.map(it => it.step).filter(it => it != null);
}
