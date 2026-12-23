import {describe, expect, it} from 'vitest';
import {
    CHAT_SUBAGENT_DATA_TYPE,
    ChatMessage,
    type ChatMessageSpec,
    type ChatPart
} from '../../../../core';
import {getCarriedReplies, joinReplyParts} from './StoppedReplies';

/**
 * A chat whose server carries on from a stopped run can show the two replies as one. What carries
 * over decides whether the user sees work the server kept, and never work it dropped. The kit
 * works it out from the stored messages, so that a reopened conversation shows what the live one did.
 */
describe('StoppedReplies', () => {
    describe('which replies carry over', () => {
        it('carries a stopped reply into the reply to the message that stopped it', () => {
            const messages = [user('u1'), stopped('a1', [call('c1')]), followUp('u2'), reply('a2')];
            expect(carriedIds(messages)).toEqual({a2: ['a1']});
        });

        it('carries several stopped in a row into the last', () => {
            const messages = [
                user('u1'),
                stopped('a1', [call('c1')]),
                followUp('u2'),
                stopped('a2', [call('c2')]),
                followUp('u3'),
                reply('a3')
            ];
            expect(carriedIds(messages)).toEqual({a3: ['a1', 'a2']});
        });

        it.each<[string, ChatMessage[]]>([
            [
                'a plain stop, then a message',
                [stopped('a1', [call('c1')]), user('u2'), reply('a2')]
            ],
            ['a finished reply', [reply('a1', [call('c1')]), followUp('u2'), reply('a2')]],
            [
                'a failed reply',
                [message('a1', 'assistant', {status: 'error'}), followUp('u2'), reply('a2')]
            ],
            [
                'a reply left running on the server',
                [
                    message('a1', 'assistant', {status: 'aborted', metadata: {detached: true}}),
                    followUp('u2'),
                    reply('a2')
                ]
            ],
            [
                'a follow-up that was never sent',
                [
                    stopped('a1', [call('c1')]),
                    followUp('u2'),
                    message('a2', 'assistant', {status: 'error', error: 'Offline'})
                ]
            ],
            ['a follow-up with no reply yet', [stopped('a1', [call('c1')]), followUp('u2')]]
        ])('leaves %s as it is', (_, messages) => {
            expect(getCarriedReplies([user('u1'), ...messages]).size).toBe(0);
        });
    });

    describe('what carries over', () => {
        it('keeps finished steps and the text between them, and drops what follows', () => {
            expect(
                carriedParts([
                    text('t1', 'First I look.'),
                    call('c1'),
                    text('t2', 'Now the next.'),
                    call('failed', {state: 'output-error', output: null, errorText: 'No access'}),
                    reasoning('r1'),
                    text('t3', 'The answer is'),
                    call('open', {state: 'output-error', cancelled: true})
                ])
            ).toEqual(['t1', 'c1', 't2', 'failed']);
        });

        it('drops a call saved with no result, in a transcript no chat has settled', () => {
            expect(carriedParts([call('c1'), call('open', {state: 'input-available'})])).toEqual([
                'c1'
            ]);
        });

        it('drops a sub-agent the stop cut short, with all that nests under it', () => {
            expect(
                carriedParts([
                    subagent('done', 'complete'),
                    call('d1', {subagentRunId: 'done'}),
                    subagent('cut', 'cancelled'),
                    call('x1', {subagentRunId: 'cut'}),
                    subagent('nested', 'complete', 'cut'),
                    call('x2', {subagentRunId: 'nested'})
                ])
            ).toEqual(['done', 'd1']);
        });

        it('keeps the sources of finished steps, and none for a reply with no finished step', () => {
            const source: ChatPart = {type: 'source', id: 's1', url: 'https://xh.io', step: 0};
            expect(carriedParts([call('c1'), source, text('t1', 'So')])).toEqual(['c1', 's1']);
            expect(carriedParts([source, text('t1', 'So')])).toEqual([]);
        });

        it('drops a call the stop closed for the user, and keeps one they denied', () => {
            const asked = (toolCallId: string, response: any) => ({
                    id: `ask-${toolCallId}`,
                    toolCallId,
                    runId: 'r1',
                    step: 0,
                    reason: 'tool_call',
                    response,
                    delivered: true
                }),
                // A stop declines the answers of a resumed run too, so both interrupts read alike.
                skipped = {status: 'cancelled', declinedBy: 'skipped'},
                denied = {state: 'output-denied', output: null, errorText: 'Not now'},
                closed = {...denied, errorText: 'Skipped.'},
                [carried] = carry([
                    stopped('a1', [call('denied', denied), call('approved', closed)], {
                        interrupts: [asked('denied', skipped), asked('approved', skipped)]
                    })
                ]);

            expect(carried.parts.map(it => it.id)).toEqual(['denied']);
        });

        it('drops the sources that only the unfinished answer could cite', () => {
            const source = (id: string, rest = {}): ChatPart => ({
                    type: 'source',
                    id,
                    step: 0,
                    ...rest
                }),
                citing = (id: string, sourceId: string): ChatPart => ({
                    ...(text(id, 'So') as any),
                    citations: [{id: 'x', sourceId}]
                });

            expect(
                carriedParts([
                    citing('t1', 's1'),
                    call('c1'),
                    source('s1'),
                    source('s2'),
                    source('numbered', {marker: 3}),
                    citing('t2', 's2')
                ])
            ).toEqual(['t1', 'c1', 's1', 'numbered']);
        });

        it("keeps the user's own answers, and not questions the stop declined", () => {
            const asked = (id: string, step: number, response: any) => ({
                    id,
                    runId: 'r1',
                    step,
                    reason: 'input',
                    message: id,
                    response,
                    delivered: true
                }),
                [carried] = carry([
                    stopped('a1', [text('t1', 'Which year?'), text('t2', 'Thanks', 1)], {
                        interrupts: [
                            asked('answered', 0, {status: 'resolved', payload: 2026}),
                            asked('skipped', 1, {status: 'cancelled', declinedBy: 'skipped'})
                        ]
                    })
                ]);

            expect(carried.metadata.interrupts.map(it => it.id)).toEqual(['answered']);
            expect(carried.parts.map(it => it.id)).toEqual(['t1']);
        });
    });

    it('numbers carried steps before those of the reply, and never twice', () => {
        const carried = carry([
            stopped('a1', [call('c1'), call('c2', {step: 1})]),
            stopped('a2', [call('c3')])
        ]);
        expect(carried.map(it => it.parts.map(part => part.step))).toEqual([[-3, -2], [-1]]);
    });

    it('counts parts with no step as one step, so that they never group with the reply', () => {
        const carried = carry([stopped('a1', [call('c1', {step: undefined})])]);
        expect(carried[0].parts[0].step).toBe(-1);
    });

    describe('joinReplyParts', () => {
        it('keeps each reference on the part it names when a part takes another id', () => {
            const source = (id: string): ChatPart => ({type: 'source', id, step: 0}),
                cited: ChatPart = {
                    ...(text('t', 'Look.') as any),
                    citations: [{id: 'x', sourceId: 'src-1'}]
                },
                [carried] = carry([
                    stopped('a1', [
                        source('src-1'),
                        cited,
                        subagent('agent-1', 'complete'),
                        subagent('agent-2', 'complete', 'agent-1'),
                        call('c1', {subagentRunId: 'agent-1'}),
                        call('c2', {spawnedSubagentRunId: 'agent-1'}),
                        call('c3', {subagentRunId: 'agent-2'})
                    ])
                ]),
                parts = joinReplyParts(
                    [carried],
                    [source('src-1'), subagent('agent-1', 'complete')]
                ).parts as any[],
                byId = Object.fromEntries(parts.map(it => [it.id, it]));

            expect(byId['t'].citations[0].sourceId).toBe('a1-src-1');
            expect(byId['c1'].subagentRunId).toBe('a1-agent-1');
            expect(byId['c2'].spawnedSubagentRunId).toBe('a1-agent-1');
            expect(byId['agent-2'].data.parentSubagentRunId).toBe('a1-agent-1');
            expect(byId['c3'].subagentRunId).toBe('agent-2');
        });

        it('gives a carried part another id if the reply uses the same one', () => {
            const [carried] = carry([stopped('a1', [text('t', 'Look.'), call('c1')])]),
                own = [text('t', 'Done.')],
                {parts, origins} = joinReplyParts([carried], own);

            expect(parts.map(it => it.id)).toEqual(['a1-t', 'c1', 't']);
            expect(origins.get('a1-t')).toBe('a1');
            expect(origins.get('c1')).toBe('a1');
            expect(origins.has('t')).toBe(false);
        });

        it("drops carried source markers if the reply's own sources go by position", () => {
            const source = (id: string, marker?: number): ChatPart => ({
                    type: 'source',
                    id,
                    marker
                }),
                [carried] = carry([stopped('a1', [call('c1'), source('s1', 1)])]),
                markers = (own: ChatPart[]) =>
                    joinReplyParts([carried], own)
                        .sources.filter(it => it.type === 'source')
                        .map((it: any) => [it.id, it.marker ?? null]);

            expect(markers([source('own')])).toEqual([
                ['own', null],
                ['s1', null]
            ]);
            expect(markers([source('own', 1)])).toEqual([
                ['own', 1],
                ['s1', 1]
            ]);
        });
    });
});

//------------------
// Helpers
//------------------
function carriedIds(messages: ChatMessage[]): Record<string, string[]> {
    return Object.fromEntries(
        [...getCarriedReplies(messages)].map(([id, carried]) => [id, carried.map(it => it.id)])
    );
}

/** The replies carried into the last of a conversation where each of these was stopped by a send. */
function carry(replies: ChatMessage[]): ChatMessage[] {
    const messages = replies.flatMap((it, idx) => [it, followUp(`next-${idx}`)]);
    return getCarriedReplies([user('u1'), ...messages, reply('last')]).get('last');
}

function carriedParts(parts: ChatPart[]): string[] {
    return carry([stopped('a1', parts)])[0].parts.map(it => it.id);
}

function message(id: string, role: 'user' | 'assistant', rest: Partial<ChatMessageSpec> = {}) {
    return new ChatMessage({id, role, ...rest});
}

function user(id: string): ChatMessage {
    return message(id, 'user', {content: id});
}

function followUp(id: string): ChatMessage {
    return message(id, 'user', {content: id, metadata: {stopAndSend: true}});
}

function reply(id: string, parts: ChatPart[] = [text(`${id}-text`, 'Done.')]): ChatMessage {
    return message(id, 'assistant', {parts});
}

function stopped(id: string, parts: ChatPart[], metadata = {}): ChatMessage {
    return message(id, 'assistant', {status: 'aborted', parts, metadata});
}

function text(id: string, content: string, step = 0): ChatPart {
    return {type: 'text', id, step, text: content, state: 'done'};
}

function reasoning(id: string): ChatPart {
    return {type: 'reasoning', id, step: 0, text: 'Hm.', state: 'done', startedAt: 1, endedAt: 2};
}

function call(id: string, rest: object = {}): ChatPart {
    return {
        type: 'toolCall',
        id,
        step: 0,
        toolName: 'search',
        state: 'output-available',
        inputText: '{}',
        input: {},
        output: 'ok',
        errorText: null,
        ...rest
    };
}

function subagent(id: string, status: string, parentSubagentRunId?: string): ChatPart {
    return {
        type: 'data',
        id,
        step: 0,
        dataType: CHAT_SUBAGENT_DATA_TYPE,
        data: {name: id, status, parentSubagentRunId}
    };
}
