import {reaction} from '@xh/hoist/mobx';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {beforeAll, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
    type ChatEvent,
    type ChatRunRef,
    type ChatRunRequest,
    errorEvents,
    ScriptedChatTransport,
    type ScriptedResponse,
    scriptedDelay,
    textEvents,
    toolCallEvents
} from '../transport';
import {ChatModel, type ChatModelConfig} from './ChatModel';
import type {ChatMessage} from './message/ChatMessage';

/**
 * A chat that lets the user send while a reply runs stops that reply and starts the next turn at
 * once. The server learns which run the message stopped, and the message carries a mark that a
 * reload can restore. Only a send that asks for it stops a reply, so that other code never cuts
 * one short.
 */
describe('ChatModel stop and send', () => {
    beforeAll(async () => {
        await initTestAppAsync();
    });

    it('stops the reply in progress and starts the next turn', async () => {
        const {model, transport} = createModel([WORKING, textEvents('Only 2026.')]),
            {done} = await startWorking(model);

        await model.sendAsync({text: 'Only look at 2026', stopAndSend: true});
        await done;

        expect(model.messages.map(it => [it.role, it.status])).toEqual([
            ['user', 'complete'],
            ['assistant', 'aborted'],
            ['user', 'complete'],
            ['assistant', 'complete']
        ]);
        expect(model.messages[1].toolCalls).toMatchObject([
            {id: 'done', state: 'output-available'},
            {id: 'open', state: 'output-error', cancelled: true}
        ]);
        expect(model.lastMessage.text).toBe('Only 2026.');
        expect(transport.cancelAsync).toHaveBeenCalledOnce();
        expect(transport.cancelAsync.mock.calls[0][0].runId).toBe('srv-1');
    });

    it('names the stopped run on each request of the turn, and marks the message', async () => {
        const {model, transport} = createModel(
            [WORKING, toolCallEvents('lookup', {}, {toolCallId: 'c1'}), textEvents('Done.')],
            {tools: [{name: 'lookup', execute: () => 'ok'}]}
        );
        await startWorking(model);

        await model.sendAsync({text: 'Next', stopAndSend: true, metadata: {source: 'app'}});

        expect(transport.requests.map(it => it.stoppedRunId)).toEqual([null, 'srv-1', 'srv-1']);
        expect(transport.requests.map(it => it.trigger)).toEqual(['submit', 'submit', 'continue']);
        expect(model.messages[0].metadata).not.toHaveProperty('stopAndSend');
        expect(model.messages[2].metadata).toMatchObject({stopAndSend: true, source: 'app'});
    });

    it('names the run the chat asked for, when stopped before the server named one', async () => {
        const {model, transport} = createModel([[scriptedDelay(60_000)], textEvents('Done.')]);
        model.sendAsync('Hi');
        await vi.waitFor(() => expect(transport.requests).toHaveLength(1));

        await model.sendAsync({text: 'Next', stopAndSend: true});

        expect(transport.requests[1].stoppedRunId).toBe(transport.requests[0].runId);
    });

    it('names the step in flight, not an earlier step of the stopped turn', async () => {
        const {model, transport} = createModel(
            [
                [runStarted('srv-1'), toolCallEvents('lookup', {}, {toolCallId: 'c1'})],
                [scriptedDelay(60_000)],
                textEvents('Done.')
            ],
            {tools: [{name: 'lookup', execute: () => 'ok'}]}
        );
        model.sendAsync('Hi');
        await vi.waitFor(() => expect(transport.requests).toHaveLength(2));

        await model.sendAsync({text: 'Next', stopAndSend: true});

        expect(transport.requests[2].stoppedRunId).toBe(transport.requests[1].runId);
    });

    it('stops a turn that runs a tool in the browser, naming its last run', async () => {
        const {model, transport} = createModel(
            [
                [runStarted('srv-1'), toolCallEvents('lookup', {}, {toolCallId: 'c1'})],
                textEvents('Done.')
            ],
            {tools: [{name: 'lookup', execute: () => new Promise(() => {})}]}
        );
        model.sendAsync('Hi');
        await vi.waitFor(() => expect(model.lastMessage.toolCalls[0]?.state).toBe('running'));

        await model.sendAsync({text: 'Next', stopAndSend: true});

        expect(transport.cancelAsync).not.toHaveBeenCalled();
        expect(transport.requests[1].stoppedRunId).toBe('srv-1');
        expect(model.messages[1].toolCalls[0]).toMatchObject({cancelled: true});
    });

    it('names the last run of a stopped turn whose server never named its runs', async () => {
        const {model, transport} = createModel(
            [
                [
                    {type: 'RUN_STARTED', threadId: 't'} as ChatEvent,
                    toolCallEvents('lookup', {}, {toolCallId: 'c1'})
                ],
                textEvents('Done.')
            ],
            {tools: [{name: 'lookup', execute: () => new Promise(() => {})}]}
        );
        model.sendAsync('Hi');
        await vi.waitFor(() => expect(model.lastMessage.toolCalls[0]?.state).toBe('running'));

        await model.sendAsync({text: 'Next', stopAndSend: true});

        expect(transport.requests[1].stoppedRunId).toBe(transport.requests[0].runId);
    });

    it('names the run before a stopped turn that never reached the server', async () => {
        const {model, transport} = createModel([WORKING, textEvents('Done.')], holdTurn('Second'));
        await startWorking(model);
        model.sendAsync({text: 'Second', stopAndSend: true});

        await model.sendAsync({text: 'Third', stopAndSend: true});

        expect(transport.requests).toHaveLength(2);
        expect(transport.requests[1].stoppedRunId).toBe('srv-1');
        expect(newTexts(transport, 1)).toEqual(['Second', 'Third']);
    });

    it('never names a run that its transport had not yet sent', async () => {
        const transport = new UnsentTransport({
                responses: [WORKING, [scriptedDelay(60_000)], textEvents('Done.')],
                delayMs: 0
            }),
            {model} = createModel([], {transport});
        await startWorking(model);
        model.sendAsync({text: 'Second', stopAndSend: true});
        await vi.waitFor(() => expect(transport.requests).toHaveLength(2));

        await model.sendAsync({text: 'Third', stopAndSend: true});

        expect(transport.requests[2].stoppedRunId).toBe('srv-1');
        expect(newTexts(transport, 2)).toEqual(['Second', 'Third']);
    });

    it('sends a first message that was stopped before it went out, until the server has it', async () => {
        const {model, transport} = createModel(
            [textEvents('Done.'), textEvents('Again.'), textEvents('More.')],
            holdTurn('First')
        );
        model.sendAsync('First');

        await model.sendAsync({text: 'Second', stopAndSend: true});
        await model.regenerateAsync();
        await model.sendAsync('Third');

        expect(transport.requests[0].stoppedRunId).toBeNull();
        expect(newTexts(transport, 0)).toEqual(['First', 'Second']);
        expect(newTexts(transport, 1)).toEqual(['Second']);
        expect(newTexts(transport, 2)).toEqual(['Third']);
    });

    it('sends it again on a retry, if the message that stopped it was not sent either', async () => {
        const {model, transport} = createModel([textEvents('Done.')], {
            contextProviders: [
                {
                    name: 'page',
                    getContext: ({trigger, messages}) => {
                        if (messages.at(-2).text === 'First') return new Promise(() => {});
                        if (trigger === 'submit') throw new Error('Offline');
                        return null;
                    }
                }
            ]
        });
        model.sendAsync('First');
        await model.sendAsync({text: 'Second', stopAndSend: true});
        expect(model.lastMessage.status).toBe('error');

        await model.retryAsync();

        expect(newTexts(transport, 0)).toEqual(['First', 'Second']);
    });

    it("lets the user's message win over one sent as the stopped turn completes", async () => {
        const {model, transport} = createModel([WORKING, textEvents('Done.')], {
            onTurnComplete: it => {
                if (it.status === 'aborted') model.sendAsync('From a queue');
            }
        });
        await startWorking(model);

        await model.sendAsync({text: 'Next', stopAndSend: true});

        expect(transport.requests).toHaveLength(2);
        expect(model.messages.filter(it => it.isUser).map(it => it.text)).toEqual([
            'Compare the years',
            'Next'
        ]);
        expect(model.lastMessage.text).toBe('Done.');
    });

    it('stops one reply after another', async () => {
        const {model, transport} = createModel([
            WORKING,
            [runStarted('srv-2'), textEvents('Partial'), scriptedDelay(60_000)],
            textEvents('Done.')
        ]);
        await startWorking(model);
        model.sendAsync({text: 'Second', stopAndSend: true});
        await vi.waitFor(() => expect(model.lastMessage.text).toBe('Partial'));

        await model.sendAsync({text: 'Third', stopAndSend: true});

        expect(transport.requests.map(it => it.stoppedRunId)).toEqual([null, 'srv-1', 'srv-2']);
        expect(model.messages.map(it => it.status)).toEqual([
            'complete',
            'aborted',
            'complete',
            'aborted',
            'complete',
            'complete'
        ]);
    });

    it('never reads as idle between the turns, and completes the stopped one first', async () => {
        const completed: ChatMessage[] = [],
            busy: boolean[] = [],
            {model} = createModel([WORKING, textEvents('Done.')], {
                onTurnComplete: it => completed.push(it)
            });
        await startWorking(model);
        onTestFinished(
            reaction(
                () => model.isBusy,
                it => busy.push(it)
            )
        );

        await model.sendAsync({text: 'Next', stopAndSend: true});

        expect(busy).toEqual([false]);
        expect(completed.map(it => it.status)).toEqual(['aborted', 'complete']);
    });

    it('keeps the mark and the stopped run on a retry, regenerate and edit', async () => {
        const {model, transport} = createModel([
            WORKING,
            [runStarted('srv-2'), errorEvents('Overloaded')],
            textEvents('Retried.'),
            textEvents('Regenerated.'),
            textEvents('Edited.')
        ]);
        await startWorking(model);
        await model.sendAsync({text: 'Next', stopAndSend: true});

        await model.retryAsync();
        await model.regenerateAsync();
        await model.editMessageAsync(model.messages[2].id, 'Next, please');

        expect(transport.requests.slice(1).map(it => [it.trigger, it.stoppedRunId])).toEqual([
            ['submit', 'srv-1'],
            ['retry', 'srv-1'],
            ['regenerate', 'srv-1'],
            ['edit', 'srv-1']
        ]);
        expect(model.messages[2].metadata.stopAndSend).toBe(true);
    });

    it('names no stopped run for a message sent after a stop, or once the reply ended', async () => {
        const {model, transport} = createModel([
            WORKING,
            textEvents('Second.'),
            textEvents('Third.')
        ]);
        await startWorking(model);
        model.stop();

        await model.sendAsync({text: 'After a stop', stopAndSend: true});
        await model.sendAsync({text: 'After the end', stopAndSend: true});

        expect(transport.requests.map(it => it.stoppedRunId)).toEqual([null, null, null]);
        expect(model.messages.some(it => it.metadata.stopAndSend)).toBe(false);
    });

    it('ignores a send that does not ask to stop the reply', async () => {
        const {model, transport} = createModel([WORKING]);
        await startWorking(model);

        await model.sendAsync('From a chip');

        expect(model.isBusy).toBe(true);
        expect(transport.requests).toHaveLength(1);
    });

    it('ignores a send that asks, in a chat that waits', async () => {
        const {model, transport} = createModel([WORKING], {sendWhileBusy: 'wait'});
        await startWorking(model);

        await model.sendAsync({text: 'Next', stopAndSend: true});

        expect(model.isBusy).toBe(true);
        expect(transport.requests).toHaveLength(1);
    });

    it('never stops the reply for an empty send', async () => {
        const {model} = createModel([WORKING]);
        await startWorking(model);

        await model.sendAsync({text: '  ', stopAndSend: true});

        expect(model.isBusy).toBe(true);
    });

    it('never stops the reply for a blocked send', async () => {
        const {model} = createModel([WORKING]);
        await startWorking(model);
        model.addSendBlocker(() => 'Choose a document first.');

        await model.sendAsync({text: 'Next', stopAndSend: true});

        expect(model.isBusy).toBe(true);
        expect(model.messages).toHaveLength(2);
    });

    it('rejects an unknown mode', () => {
        expect(() => createModel([], {sendWhileBusy: 'queue' as any})).toThrow(/sendWhileBusy/);
    });
});

//------------------
// Helpers
//------------------
/** A run with one finished call, and one still open. */
const WORKING: ScriptedResponse = [
    {type: 'RUN_STARTED', threadId: 't', runId: 'srv-1'},
    toolCallEvents('server_search', {}, {toolCallId: 'done', result: 'ok'}),
    toolCallEvents('server_search', {}, {toolCallId: 'open'}),
    scriptedDelay(60_000)
];

class CancellableTransport extends ScriptedChatTransport {
    readonly cancelAsync = vi.fn<(run: ChatRunRef) => Promise<void>>(async () => {});
}

/** A transport that reports what it sends, and holds the second request before it goes out. */
class UnsentTransport extends CancellableTransport {
    readonly reportsRequestSent = true;

    override async *run(request: ChatRunRequest): AsyncGenerator<ChatEvent> {
        if (this.requests.length !== 1) request.onRequestSent();
        yield* super.run(request);
    }
}

/** Config for a chat that never gets past the context of the turn for one message. */
function holdTurn(text: string): Partial<ChatModelConfig> {
    return {
        contextProviders: [
            {
                name: 'page',
                getContext: ({messages}) =>
                    messages.at(-2).text === text ? new Promise(() => {}) : null
            }
        ]
    };
}

/** The text of each message a request sent as new. */
function newTexts(transport: ScriptedChatTransport, idx: number): string[] {
    return transport.requests[idx].newMessages.map(it => it.text);
}

function createModel(responses: ScriptedResponse[], config: Partial<ChatModelConfig> = {}) {
    const transport = new CancellableTransport({responses, delayMs: 0}),
        model = new ChatModel({
            transport,
            historyMode: 'server',
            threadId: 't',
            sendWhileBusy: 'stopAndSend',
            ...config
        });
    onTestFinished(() => model.destroy());
    return {model, transport};
}

/** Send a first message, and wait until its reply has work done and work open. */
async function startWorking(model: ChatModel): Promise<{done: Promise<void>}> {
    const done = model.sendAsync('Compare the years');
    await vi.waitFor(() => expect(model.lastMessage.toolCalls).toHaveLength(2));
    return {done};
}

function runStarted(runId: string): ChatEvent {
    return {type: 'RUN_STARTED', threadId: 't', runId};
}
