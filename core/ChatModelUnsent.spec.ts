import {initTestAppAsync} from '@xh/hoist/test-support';
import {beforeAll, describe, expect, it, onTestFinished} from 'vitest';
import {
    type ChatEvent,
    type ChatRunRequest,
    type ChatTransport,
    scriptedDelay,
    ScriptedChatTransport,
    type ScriptedResponse,
    textEvents
} from '../transport';
import {ChatModel, type ChatModelConfig} from './ChatModel';
import type {ChatFilePart} from './message/ChatPart';

/**
 * A message that never reached the server must not cost the user what they wrote. A chat that
 * allows Try Again or Edit resends it from the transcript. One that allows neither puts the text
 * and files back in the composer, and the next send takes the unsent message's place.
 */
describe('ChatModel unsent messages', () => {
    beforeAll(async () => {
        await initTestAppAsync();
    });

    it('returns the text and files to the composer when nothing in the chat can resend', async () => {
        const {model} = createModel(['refused']);
        model.composerModel.text = 'Compare the years';
        model.composerModel.attachments = [FILE];

        await model.composerModel.submitAsync();

        expect(model.composerModel.text).toBe('Compare the years');
        expect(model.composerModel.attachments).toEqual([FILE]);
        expect(model.composerModel.canSend).toBe(true);
        // The unsent message stays, to say why.
        expect(model.messages.map(it => it.status)).toEqual(['complete', 'error']);
    });

    it.each(['allowRetry', 'allowEdit'] as const)(
        'leaves the message in the transcript alone with %s',
        async key => {
            const {model} = createModel(['refused', textEvents('Hi.')], {[key]: true});

            await model.sendAsync('First');
            expect(model.composerModel.text).toBe('');

            await model.sendAsync('Second');
            expect(model.messages.map(it => it.text)).toEqual(['First', '', 'Second', 'Hi.']);
        }
    );

    it('puts the returned text above a draft typed meanwhile, and keeps the files of both', async () => {
        const {model, transport} = createModel(['refused']),
            other = {...FILE, id: 'f2'},
            sent = model.sendAsync({text: 'First', files: [FILE]});
        model.composerModel.text = 'Typed meanwhile';
        model.composerModel.attachments = [other];

        await sent;

        expect(transport.requests).toHaveLength(1);
        expect(model.composerModel.text).toBe('First\n\nTyped meanwhile');
        expect(model.composerModel.attachments).toEqual([FILE, other]);
    });

    it('replaces the unsent message with the next one', async () => {
        const {model, transport} = createModel([textEvents('Hi.'), 'refused', textEvents('Done.')]);
        await model.sendAsync('Earlier');
        await model.sendAsync('Unsent');

        await model.composerModel.submitAsync();

        expect(model.messages.map(it => it.text)).toEqual(['Earlier', 'Hi.', 'Unsent', 'Done.']);
        expect(model.messages.map(it => it.status)).not.toContain('error');
        expect(transport.requests[2].messages.map(it => it.text)).toEqual([
            'Earlier',
            'Hi.',
            'Unsent',
            ''
        ]);
    });

    it('keeps the message once a later try of it got a reply', async () => {
        const {model} = createModel(['refused', textEvents('Hi.'), textEvents('Done.')], {
            allowRegenerate: true
        });
        await model.sendAsync('First');
        await model.regenerateAsync();

        await model.sendAsync('Second');

        expect(model.messages.map(it => it.text)).toEqual(['First', 'Hi.', 'Second', 'Done.']);
    });

    it('keeps the app data of a message resent as it was, and drops it from another', async () => {
        const {model} = createModel(['refused', 'refused', textEvents('Hi.')]);
        await model.sendAsync({text: 'About this fund', metadata: {context: {fund: 'A'}}});

        await model.composerModel.submitAsync();
        expect(model.messages[0].metadata.context).toEqual({fund: 'A'});

        model.composerModel.text = 'Something else';
        await model.composerModel.submitAsync();
        expect(model.messages[0].metadata).not.toHaveProperty('context');
    });

    it('still follows the reply that an unsent message stopped, once resent', async () => {
        const {model, transport} = createModel(
            [
                [{type: 'RUN_STARTED', threadId: 't', runId: 'r1'}, scriptedDelay(60_000)],
                'refused',
                textEvents('Only 2026.')
            ],
            {sendWhileBusy: 'stopAndSend'}
        );
        model.sendAsync('Compare the years');
        await new Promise(resolve => setTimeout(resolve, 100));
        await model.sendAsync({text: 'Only 2026', stopAndSend: true});

        model.composerModel.text = 'Only 2026, please';
        await model.composerModel.submitAsync();

        expect(model.messages.map(it => it.status)).toEqual([
            'complete',
            'aborted',
            'complete',
            'complete'
        ]);
        expect(model.messages[2]).toMatchObject({
            text: 'Only 2026, please',
            metadata: {stopAndSend: true}
        });
        expect(transport.requests[2].stoppedRunId).toBe('r1');
    });

    it('returns nothing when the server may have the message', async () => {
        const {model} = createModel(['dropped'], {historyMode: 'server'});

        await model.sendAsync('First');

        expect(model.lastMessage.metadata.errorCode).toBe('connection-lost');
        expect(model.composerModel.text).toBe('');
    });

    it('returns nothing when a regenerate fails to start, as the message was sent before', async () => {
        const {model} = createModel([textEvents('Hi.'), 'refused']);
        await model.sendAsync('First');

        await model.regenerateAsync();

        expect(model.lastMessage.status).toBe('error');
        expect(model.composerModel.text).toBe('');
    });

    it('returns nothing when the run started and then failed', async () => {
        const {model} = createModel([
            [
                {type: 'RUN_STARTED', threadId: 't', runId: 'r1'},
                {type: 'RUN_ERROR', message: 'Overloaded'}
            ]
        ]);

        await model.sendAsync('First');

        expect(model.lastMessage.status).toBe('error');
        expect(model.composerModel.text).toBe('');
    });
});

//------------------
// Helpers
//------------------
const FILE: ChatFilePart = {
    type: 'file',
    id: 'f1',
    step: 0,
    name: 'years.csv',
    mediaType: 'text/csv',
    url: 'data:text/csv;base64,YQ=='
};

type Response = ScriptedResponse | 'refused' | 'dropped';

/** Plays its responses, refusing a request - or dropping its connection - where told to. */
class FailingTransport implements ChatTransport {
    readonly requests: ChatRunRequest[] = [];

    constructor(private responses: Response[]) {}

    async *run(request: ChatRunRequest): AsyncIterable<ChatEvent> {
        const response = this.responses[this.requests.length];
        this.requests.push(request);
        if (response === 'refused') {
            throw Object.assign(new Error('Not allowed.'), {httpStatus: 403});
        }
        if (response === 'dropped') throw new TypeError('Failed to fetch');
        yield* new ScriptedChatTransport({responses: [response], delayMs: 0}).run(request);
    }
}

function createModel(responses: Response[], config: Partial<ChatModelConfig> = {}) {
    const transport = new FailingTransport(responses),
        model = new ChatModel({transport, allowEdit: false, allowRetry: false, ...config});
    onTestFinished(() => model.destroy());
    return {model, transport};
}
