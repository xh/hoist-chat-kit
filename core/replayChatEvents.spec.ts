import {initTestAppAsync} from '@xh/hoist/test-support';
import type {PlainObject} from '@xh/hoist/core';
import {beforeAll, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
    AgUiCodec,
    type ChatEvent,
    type RunFinishedEvent,
    interruptEvents,
    ScriptedChatTransport,
    subagentEvents,
    textEvents,
    toolCallEvents
} from '../transport';
import {ChatModel} from './ChatModel';
import {isChatRetrySafe} from './composer/ChatComposerStatus';
import {ChatMessage} from './message/ChatMessage';
import type {ChatDataPart, ChatReasoningPart, ChatToolCallPart} from './message/ChatPart';
import {replayChatEvents} from './replayChatEvents';

/**
 * A backend that stores each turn's AG-UI events rebuilds its threads from them. The reply must
 * read as it did live - timed by when things happened, not by when the thread loaded - and end in
 * the state the live chat would have left it in, so that the conversation can carry on.
 */
describe('replayChatEvents', () => {
    beforeAll(() => initTestAppAsync());

    it('rebuilds a finished turn, timed by its events rather than the load', () => {
        const call = toolCallEvents('search', {q: 'rates'}, {toolCallId: 'c1', result: 'ok'}),
            agent = subagentEvents('Researcher', [], {subagentRunId: 's1'}) as ChatEvent[],
            spec = replayChatEvents([
                ...at(1000, [STARTED, ...reasoningOpen('r1', 'Planning.')]),
                ...at(2000, [...reasoningClose('r1'), ...call.slice(0, -1)]),
                ...at(5000, [...call.slice(-1), agent[0]]),
                ...at(8000, agent.slice(1)),
                ...at(9000, textEvents('Done.')),
                ...at(10000, [FINISHED])
            ]);

        expect(spec).toMatchObject({role: 'assistant', status: 'complete', createdAt: 1000});
        expect(spec.metadata).toMatchObject({elapsedMs: 9000, endedAt: 10000});
        const [reasoning, tool, subagent] = spec.parts as [
            ChatReasoningPart,
            ChatToolCallPart,
            ChatDataPart
        ];
        expect([reasoning.startedAt, reasoning.endedAt]).toEqual([1000, 2000]);
        expect([tool.startedAt, tool.endedAt]).toEqual([2000, 5000]);
        expect([subagent.data.startedAt, subagent.data.endedAt]).toEqual([5000, 8000]);
        expect(spec.parts[3]).toMatchObject({type: 'text', text: 'Done.', state: 'done'});
    });

    it('fails a turn that ended in RUN_ERROR, closing what it left open at its end', () => {
        const spec = replayChatEvents(failedTurn('overloaded'));

        expect(spec).toMatchObject({status: 'error', error: 'Model overloaded.'});
        expect(spec.metadata.errorCode).toBe('overloaded');
        expect(spec.parts[0]).toMatchObject({state: 'output-error', endedAt: 4000});
        expect((spec.parts[1] as ChatDataPart).data).toMatchObject({
            status: 'error',
            endedAt: 4000
        });
    });

    it('takes the status the backend recorded, leaving out the details of a failure', () => {
        const spec = replayChatEvents(failedTurn('execution_cancelled'), {status: 'aborted'});

        expect(spec).toMatchObject({status: 'aborted', error: null});
        expect(spec.metadata).not.toHaveProperty('errorCode');
        expect(spec.metadata).not.toHaveProperty('detached');
        expect(spec.parts[0]).toMatchObject({cancelled: true, endedAt: 4000});
        expect((spec.parts[1] as ChatDataPart).data.status).toBe('cancelled');
    });

    it('stops a turn whose run was cancelled, closing what it left open as cancelled', () => {
        const spec = replayChatEvents([
            STARTED,
            ...toolCallEvents('search', {}, {toolCallId: 'c1', result: 'ok'}),
            ...toolCallEvents('search', {}, {toolCallId: 'c2'}),
            ...(subagentEvents('Researcher', [], {subagentRunId: 's1'}) as ChatEvent[]).slice(0, 1),
            CANCELLED
        ]);

        expect(spec).toMatchObject({status: 'aborted', error: null});
        expect(spec.metadata).not.toHaveProperty('detached');
        const [done, open, agent] = spec.parts as [
            ChatToolCallPart,
            ChatToolCallPart,
            ChatDataPart
        ];
        expect(done).toMatchObject({state: 'output-available'});
        expect(open).toMatchObject({state: 'output-error', cancelled: true});
        expect(agent.data).toMatchObject({status: 'cancelled'});
    });

    it('closes the browser calls of earlier steps of a stopped turn as done, not cancelled', () => {
        const spec = replayChatEvents(
            [
                STARTED,
                ...toolCallEvents('lookup', {}, {toolCallId: 'c1'}),
                FINISHED,
                {...STARTED, runId: 'r2'} as ChatEvent,
                ...toolCallEvents('lookup', {}, {toolCallId: 'c2'})
            ],
            {status: 'aborted'}
        );

        expect(spec.parts[0]).not.toHaveProperty('cancelled', true);
        expect(spec.parts[1]).toMatchObject({cancelled: true});
    });

    it('closes a call the user approved as cancelled, when the stop came before its result', () => {
        const spec = replayChatEvents(
            [
                STARTED,
                ...toolCallEvents('send_report', {}, {toolCallId: 'c1'}),
                interrupted([{id: 'a1', reason: 'tool_call', toolCallId: 'c1'}]),
                {...STARTED, runId: 'r2'} as ChatEvent
            ],
            {status: 'aborted'}
        );

        expect(spec.parts[0]).toMatchObject({cancelled: true});
    });

    it('stops a turn whose run was cancelled before it wrote anything', () => {
        expect(replayChatEvents([STARTED, CANCELLED])).toMatchObject({
            status: 'aborted',
            error: null
        });
    });

    it('leaves a turn with no end detached, unless the backend says how it ended', () => {
        const events = [...at(1000, [STARTED]), ...at(3000, textEvents('Working').slice(0, -1))],
            spec = replayChatEvents(events, {decoder: new AgUiCodec().createDecoder()});

        expect(spec).toMatchObject({
            status: 'aborted',
            metadata: {detached: true, elapsedMs: 2000}
        });
        expect(spec.parts[0]).toMatchObject({text: 'Working', state: 'done'});
        expect(replayChatEvents(events, {status: 'aborted'}).metadata).not.toHaveProperty(
            'detached'
        );
    });

    it('leaves the unfinished tools and sub-agents of a detached turn open', () => {
        const spec = replayChatEvents([
                ...at(1000, [STARTED, ...toolCallEvents('server_search', {}, {toolCallId: 'c1'})]),
                ...at(2000, [{type: 'SUBAGENT_STARTED', subagentRunId: 's1', name: 'Researcher'}])
            ]),
            [call, agent] = spec.parts as [ChatToolCallPart, ChatDataPart];

        expect(spec).toMatchObject({status: 'aborted', metadata: {detached: true}});
        expect(call).toMatchObject({state: 'input-available'});
        expect(call).not.toHaveProperty('cancelled');
        expect(agent.data.status).toBe('running');
    });

    it('closes the calls of the earlier steps of a detached turn, which ended with their runs', () => {
        const spec = replayChatEvents([
                ...at(1000, [STARTED, ...toolCallEvents('lookup', {}, {toolCallId: 'c1'})]),
                ...at(2000, [FINISHED, {type: 'RUN_STARTED', threadId: 't', runId: 'r2'}]),
                ...at(3000, toolCallEvents('server_search', {}, {toolCallId: 'c2'}))
            ]),
            [earlier, open] = spec.parts as ChatToolCallPart[];

        expect(spec.metadata.detached).toBe(true);
        expect(earlier).toMatchObject({step: 0, state: 'output-error'});
        expect(open).toMatchObject({step: 1, state: 'input-available'});
    });

    it('shows the results of a detached turn once its events finish', () => {
        const start = [
                ...at(1000, [STARTED, ...toolCallEvents('server_search', {}, {toolCallId: 'c1'})])
            ],
            model = new ChatModel({
                transport: new ScriptedChatTransport({responses: []}),
                historyMode: 'server'
            }),
            user = {id: 'u1', role: 'user' as const, content: 'Rates?'};
        onTestFinished(() => model.destroy());

        model.loadMessages([user, replayChatEvents(start, {id: 'a1'})]);
        model.loadMessages([
            user,
            replayChatEvents(
                [
                    ...start,
                    ...at(3000, [
                        {type: 'TOOL_CALL_RESULT', messageId: 'm', toolCallId: 'c1', content: 'ok'},
                        ...textEvents('Rates are flat.'),
                        FINISHED
                    ])
                ],
                {id: 'a1'}
            )
        ]);

        expect(model.lastMessage).toMatchObject({status: 'complete', text: 'Rates are flat.'});
        expect(model.lastMessage.metadata).not.toHaveProperty('detached');
        expect(model.lastMessage.toolCalls[0]).toMatchObject({
            state: 'output-available',
            output: 'ok'
        });
    });

    it('pauses a turn that ended on interrupts, so the user can still answer and approve', () => {
        const spec = replayChatEvents([
                STARTED,
                ...toolCallEvents('transfer_funds', {amount: 50}, {toolCallId: 's1'}),
                interrupted([QUESTION, {id: 'a1', reason: 'tool_call', toolCallId: 's1'}])
            ]),
            model = new ChatModel({transport: new ScriptedChatTransport({responses: []})});
        onTestFinished(() => model.destroy());

        model.loadMessages([{role: 'user', content: 'Pay Bob'}, spec]);
        expect(model.lastMessage.status).toBe('paused');
        expect(model.openInterrupts.map(it => it.id)).toEqual(['q1', 'a1']);
        // As live, the server's call waits on the user's approval, not on a tool of the chat.
        expect(model.pendingApprovals.map(it => it.id)).toEqual(['s1']);
    });

    it('replays a run after a finished one as the next step, with the answers it carried', () => {
        const spec = replayChatEvents([
            ...at(1000, [STARTED, ...textEvents('Checking.')]),
            ...at(1500, [{type: 'SUBAGENT_STARTED', subagentRunId: 's1', name: 'Planner'}]),
            ...at(2000, [interrupted([QUESTION])]),
            ...at(60000, [{type: 'RUN_STARTED', threadId: 't', runId: 'r2'}]),
            ...at(62000, [
                ...textEvents('Booked.'),
                {type: 'RUN_FINISHED', threadId: 't', runId: 'r2'}
            ])
        ]);

        expect(spec.status).toBe('complete');
        expect(spec.parts.map(it => it.step)).toEqual([0, 0, 1]);
        // A sub-agent left running ends with its run, as live, not as the turn moves on.
        expect((spec.parts[1] as ChatDataPart).data).toMatchObject({
            status: 'complete',
            endedAt: 2000
        });
        expect(spec.metadata.interrupts).toMatchObject([{id: 'q1', delivered: true}]);
        // The user's minute on the question is not time the reply took.
        expect(spec.metadata.elapsedMs).toBe(3000);
    });

    it('closes a browser tool call of an earlier step while paused, as its result is not stored', () => {
        const waits: ChatEvent = {
                type: 'SUBAGENT_FINISHED',
                subagentRunId: 's1',
                outcome: {type: 'suspended'}
            } as ChatEvent,
            spec = replayChatEvents([
                STARTED,
                ...toolCallEvents('get_selection', {}, {toolCallId: 'c1'}),
                {type: 'SUBAGENT_STARTED', subagentRunId: 's1', name: 'Planner'},
                waits,
                FINISHED,
                {type: 'RUN_STARTED', threadId: 't', runId: 'r2'},
                {type: 'SUBAGENT_STARTED', subagentRunId: 's1', name: 'Planner'},
                waits,
                {...interrupted([QUESTION]), runId: 'r2'} as ChatEvent
            ]);

        expect(spec.status).toBe('paused');
        expect(spec.parts[0]).toMatchObject({state: 'output-error'});
        // A sub-agent from an earlier step that waits on the question still waits.
        expect((spec.parts[1] as ChatDataPart).data.status).toBe('waiting');
    });

    it('fails only its own reply on a record the decoder rejects, keeping what came before', () => {
        const spec = replayChatEvents([STARTED, ...textEvents('Hi.'), STARTED], {
            decoder: new AgUiCodec().createDecoder()
        });

        expect(spec).toMatchObject({
            status: 'error',
            error: expect.stringMatching(/Invalid AG-UI/)
        });
        expect(spec.metadata.errorCode).toBe('invalid-stream');
        expect(spec.parts[0]).toMatchObject({text: 'Hi.'});
    });

    it("keeps the app's id and metadata, and claims no duration without timestamps", () => {
        const spec = replayChatEvents([STARTED, ...textEvents('Hi.'), FINISHED], {
            id: 'a1',
            metadata: {serverId: 's1', version: 3}
        });

        expect(spec).toMatchObject({id: 'a1', status: 'complete'});
        expect(spec.metadata).toMatchObject({serverId: 's1', version: 3, runStarted: true});
        expect(spec.metadata).not.toHaveProperty('elapsedMs');
    });

    it('marks each reply it rebuilds as received by the backend, even with no events', () => {
        const empty = replayChatEvents([], {status: 'error', error: 'The reply did not finish.'}),
            noRun = replayChatEvents([{type: 'RUN_ERROR', message: 'Boom.'}]);

        [empty, noRun].forEach(spec => expect(spec.metadata.runStarted).toBe(true));
        expect(empty).toMatchObject({status: 'error', error: 'The reply did not finish.'});
    });

    it('fails a reply marked failed, whose events have no end, as a stream cut short', () => {
        const call = toolCallEvents('book', {}, {toolCallId: 'c1', result: 'ok'}),
            broken = replayChatEvents([STARTED, ...call], {status: 'error'}),
            empty = replayChatEvents([], {status: 'error'});

        [broken, empty].forEach(spec => {
            expect(spec.metadata.errorCode).toBe('incomplete-stream');
            expect(isChatRetrySafe(new ChatMessage(spec), 'server')).toBe(false);
            expect(isChatRetrySafe(new ChatMessage(spec), 'client')).toBe(true);
        });
    });

    it('keeps the retry safety of a RUN_ERROR, and what the app says of a failure', () => {
        const ended = replayChatEvents(failedTurn('overloaded'), {status: 'error'}),
            safe = replayChatEvents([STARTED], {status: 'error', metadata: {retrySafe: true}}),
            coded = replayChatEvents([STARTED], {status: 'error', metadata: {errorCode: 'lost'}});

        expect(ended.metadata.errorCode).toBe('overloaded');
        expect(isChatRetrySafe(new ChatMessage(ended), 'server')).toBe(true);
        expect(isChatRetrySafe(new ChatMessage(safe), 'server')).toBe(true);
        expect(coded.metadata.errorCode).toBe('lost');
        expect(isChatRetrySafe(new ChatMessage(coded), 'server')).toBe(true);
        expect(
            replayChatEvents([], {status: 'error', metadata: {errorCode: 'lost'}}).metadata
                .errorCode
        ).toBe('lost');
    });

    it('fails a record the decoder rejects by its own code, over what the app says', () => {
        const spec = replayChatEvents([STARTED, ...textEvents('Hi.'), STARTED], {
            decoder: new AgUiCodec().createDecoder(),
            status: 'error',
            metadata: {errorCode: 'lost', retrySafe: true}
        });

        expect(spec.metadata.errorCode).toBe('invalid-stream');
        expect(spec.metadata).not.toHaveProperty('retrySafe');
        expect(isChatRetrySafe(new ChatMessage(spec), 'server')).toBe(false);
    });

    it('times no part by the load when the events have no timestamps', () => {
        const call = toolCallEvents('search', {}, {toolCallId: 'c1', result: 'ok'}),
            agent = subagentEvents('Researcher', [], {subagentRunId: 's1'}) as ChatEvent[],
            open = toolCallEvents('server_search', {}, {toolCallId: 'c2'}),
            events = [STARTED, ...reasoningOpen('r1', 'Hm.'), ...reasoningClose('r1'), ...call],
            finished = replayChatEvents([...events, ...agent, FINISHED]),
            detached = replayChatEvents([...events, agent[0], ...open]),
            failed = replayChatEvents([
                ...events,
                agent[0],
                ...open,
                {type: 'RUN_ERROR', message: 'Boom.'}
            ]);

        [finished, detached, failed].forEach(spec => {
            spec.parts.forEach(part => {
                const times: PlainObject = part.type === 'data' ? part.data : part;
                expect(times.startedAt ?? null).toBeNull();
                expect(times.endedAt ?? null).toBeNull();
            });
            expect(spec.metadata).not.toHaveProperty('elapsedMs');
            expect(spec.metadata).not.toHaveProperty('endedAt');
        });
        expect(failed.parts.find(it => it.id === 'c2')).toMatchObject({state: 'output-error'});
    });

    it("skips a turn's state events, whose deltas patch a state it does not hold", () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}),
            spec = replayChatEvents([
                ...at(1000, [STARTED, ...textEvents('Done.')]),
                ...at(3000, [
                    {type: 'STATE_DELTA', delta: [{op: 'add', path: '/todos/-', value: 'Review'}]}
                ]),
                ...at(4000, [FINISHED])
            ]);

        expect(spec).toMatchObject({status: 'complete'});
        expect(spec.parts).toMatchObject([{type: 'text', text: 'Done.'}]);
        // No patch ran, so none failed against a state that was never there.
        expect(warn).not.toHaveBeenCalled();
    });
});

//------------------
// Helpers
//------------------
const STARTED: ChatEvent = {type: 'RUN_STARTED', threadId: 't', runId: 'r'},
    FINISHED: ChatEvent = {type: 'RUN_FINISHED', threadId: 't', runId: 'r'},
    CANCELLED: ChatEvent = {
        type: 'RUN_FINISHED',
        threadId: 't',
        runId: 'r',
        outcome: {type: 'cancelled'}
    },
    QUESTION = {id: 'q1', reason: 'input_required', message: 'Which floor?'};

/** The end of a run that asks the user questions. */
function interrupted(interrupts: Parameters<typeof interruptEvents>[0]): ChatEvent {
    return {...(interruptEvents(interrupts)[0] as RunFinishedEvent), threadId: 't', runId: 'r'};
}

/** Events stamped with a time, as a backend stores them. */
function at(timestamp: number, events: ChatEvent[]): ChatEvent[] {
    return events.map(it => ({...it, timestamp}));
}

function reasoningOpen(messageId: string, text: string): ChatEvent[] {
    return [
        {type: 'REASONING_START', messageId},
        {type: 'REASONING_MESSAGE_START', messageId, role: 'reasoning'},
        {type: 'REASONING_MESSAGE_CONTENT', messageId, delta: text}
    ];
}

function reasoningClose(messageId: string): ChatEvent[] {
    return [
        {type: 'REASONING_MESSAGE_END', messageId},
        {type: 'REASONING_END', messageId}
    ];
}

/** A turn that failed while a tool call waited on its result, and a sub-agent ran. */
function failedTurn(code: string): ChatEvent[] {
    return [
        ...at(1000, [STARTED]),
        ...at(2000, [
            ...toolCallEvents('search', {}, {toolCallId: 'c1'}),
            {type: 'SUBAGENT_STARTED', subagentRunId: 's1', name: 'Researcher'}
        ]),
        ...at(4000, [{type: 'RUN_ERROR', message: 'Model overloaded.', code}])
    ];
}
