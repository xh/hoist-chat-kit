import {reaction} from '@xh/hoist/mobx';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {beforeAll, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
    type ChatEvent,
    type ChatRunRef,
    errorEvents,
    ScriptedChatTransport,
    type ScriptedResponse,
    scriptedDelay,
    textEvents,
    toolCallEvents
} from '../transport';
import {ChatModel, type ChatModelConfig, type ChatSendSpec} from './ChatModel';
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

    it('keeps the draft until RUN_STARTED, on every turn', async () => {
        let start: () => void;
        const started = new Promise<void>(resolve => (start = resolve)),
            // Played raw, as a scripted response always starts with RUN_STARTED.
            response = async function* () {
                // Another event first, which does not say that the server has the turn.
                yield {type: 'STATE_SNAPSHOT', snapshot: {isQueued: true}} as ChatEvent;
                await started;
                yield runStarted('srv-2');
                await new Promise(() => {});
            },
            {model, transport} = createModel([
                [runStarted('srv-1'), textEvents('Hi.')],
                textEvents('Done.')
            ]),
            {composerModel} = model;
        await model.sendAsync('Earlier');
        vi.spyOn(transport, 'run').mockImplementationOnce(response);
        model.sendAsync('First');
        await vi.waitFor(() => expect(model.agentState).toEqual({isQueued: true}));
        composerModel.text = 'Second';

        expect(composerModel.canSend).toBe(false);
        await composerModel.submitAsync();
        await model.sendAsync({text: 'Second', stopAndSend: true});
        expect(composerModel.text).toBe('Second');
        expect(model.messages).toHaveLength(4);

        start();
        await vi.waitFor(() => expect(composerModel.canSend).toBe(true));
        await composerModel.submitAsync();
        expect(transport.requests[1].stoppedRunId).toBe('srv-2');
        expect(model.messages.slice(2).map(it => it.text)).toEqual([
            'First',
            '',
            'Second',
            'Done.'
        ]);
    });

    it('waits only for the request to go out in client mode, which sends every message again', async () => {
        const transport = new ReportingTransport({
                responses: [WORKING, textEvents('Done.')],
                delayMs: 0
            }),
            {model} = createModel([], {transport, historyMode: 'client'});
        model.sendAsync('First');
        await vi.waitFor(() => expect(transport.requests).toHaveLength(1));

        expect(model.canStopAndSend).toBe(false);
        await model.sendAsync({text: 'Second', stopAndSend: true});
        expect(model.messages).toHaveLength(2);

        transport.requests[0].onRequestSent();
        expect(model.canStopAndSend).toBe(true);
        await model.sendAsync({text: 'Second', stopAndSend: true});
        expect(transport.requests[1].messages.map(it => it.text)).toEqual([
            'First',
            '',
            'Second',
            ''
        ]);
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

    it.each<[string, string | ChatSendSpec, Partial<ChatModelConfig>]>([
        ['that does not ask to stop it', 'From a chip', {}],
        ['in a chat that waits', {text: 'Next', stopAndSend: true}, {sendWhileBusy: 'wait'}],
        ['with no content', {text: '  ', stopAndSend: true}, {}],
        ['that is blocked', {text: 'Next', stopAndSend: true}, {sendBlocker: () => 'Wait.'}]
    ])('never stops the reply for a send %s', async (_, send, {sendBlocker, ...config}) => {
        const {model, transport} = createModel([WORKING], config);
        await startWorking(model);
        if (sendBlocker) model.addSendBlocker(sendBlocker);

        await model.sendAsync(send);

        expect(model.isBusy).toBe(true);
        expect(transport.requests).toHaveLength(1);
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

/** A transport that reports when a request goes out - which it leaves to the test. */
class ReportingTransport extends CancellableTransport {
    readonly reportsRequestSent = true;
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
