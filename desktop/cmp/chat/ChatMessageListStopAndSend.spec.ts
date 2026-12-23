import {act, render, screen} from '@testing-library/react';
import {div} from '@xh/hoist/cmp/layout';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {beforeAll, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
    chatAnnouncer,
    type ChatMessageSpec,
    ChatModel,
    type ChatModelConfig,
    type ChatPart,
    type ChatPartRenderContext
} from '../../../core';
import {
    ScriptedChatTransport,
    type ScriptedResponse,
    scriptedDelay,
    textEvents,
    toolCallEvents
} from '../../../transport';
import {chatMessageList, type ChatMessageListProps} from './ChatMessageList';

/**
 * With `mergeStopAndSend`, a reply the user cut short with a follow-up shows its finished work at
 * the start of the follow-up's reply, for a server that carries on from it. Only the view changes:
 * the messages stay as they are, so actions and the history sent still concern the real replies.
 */
describe('ChatMessageList with mergeStopAndSend', () => {
    beforeAll(() => initTestAppAsync());

    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', NoopResizeObserver);
        Element.prototype.scrollTo ??= () => {};
        chatAnnouncer.clear();
    });

    it('shows both questions, then one reply that starts with the finished work', async () => {
        const {chatModel, container} = await runLive({mergeStopAndSend: true});

        expect(articles(container)).toEqual([
            'Compare the years',
            'Only 2026',
            expect.stringContaining('Used 2 tools')
        ]);
        expect(container.textContent).toContain('2026 is up.');
        expect(container.textContent).not.toContain('Stopped');
        expect(container.textContent).not.toContain('So far');
        expect(chatModel.messages.map(it => it.status)).toEqual([
            'complete',
            'aborted',
            'complete',
            'complete'
        ]);
    });

    it('keeps the stopped reply as its own by default', async () => {
        const {container} = await runLive();

        expect(articles(container)).toHaveLength(4);
        expect(articles(container)[1]).toContain('Stopped');
        expect(articles(container)[3]).toContain('Used 1 tool');
    });

    it('shows a reopened conversation as the live one did', async () => {
        const live = await runLive({mergeStopAndSend: true}),
            shown = articles(live.container),
            specs = live.chatModel.messages.map(it => it.toSpec());
        live.unmount();

        // As a store may return it: the open call with no result, and no elapsed times.
        const saved = JSON.parse(JSON.stringify(specs)) as ChatMessageSpec[];
        saved[1].parts = saved[1].parts.map(it =>
            it.type === 'toolCall' && it.cancelled
                ? {...it, state: 'input-available', cancelled: undefined, errorText: null}
                : it
        );
        const {container} = renderList(createModel({initialMessages: saved}), {
            mergeStopAndSend: true
        });

        expect(articles(container)).toEqual(shown);
    });

    it('shows the finished work while the follow-up waits for its first content', async () => {
        const {chatModel, container} = await startWorking({mergeStopAndSend: true}, [
            scriptedDelay(60_000)
        ]);

        await act(async () => {
            chatModel.sendAsync({text: 'Only 2026', stopAndSend: true}).catchDefault();
        });

        expect(articles(container)).toHaveLength(3);
        expect(container.querySelectorAll('.xh-chat-timeline')).toHaveLength(1);
        expect(container.querySelector('.xh-chat-timeline').textContent).toContain('1 step');
    });

    it("gives app actions and header items the follow-up's reply alone", async () => {
        const messageActions = vi.fn(() => []),
            messageHeaderItems = vi.fn(() => []),
            {chatModel} = await runLive({
                mergeStopAndSend: true,
                messageActions,
                messageHeaderItems
            }),
            {lastMessage} = chatModel;

        expect(messageActions).toHaveBeenLastCalledWith(lastMessage, expect.anything());
        expect(messageHeaderItems).toHaveBeenLastCalledWith(lastMessage, expect.anything());
        expect(lastMessage.toolCalls).toHaveLength(1);
    });

    it('announces the reply with the carried steps in its count', async () => {
        const announce = vi.spyOn(chatAnnouncer, 'announce');
        await runLive({mergeStopAndSend: true});

        expect(announce).toHaveBeenLastCalledWith(
            expect.stringMatching(/^Assistant replied after 2 tools.*2026 is up\.$/)
        );
        expect(announce).not.toHaveBeenCalledWith('Reply stopped.');
    });

    it('gives a renderer of carried work the id of the reply that holds it', () => {
        const seen: string[] = [],
            card = (id: string): ChatPart => ({
                type: 'data',
                id,
                step: 0,
                dataType: 'card',
                data: {}
            });
        renderList(
            createModel({
                dataRenderers: {
                    card: (part, context: ChatPartRenderContext) => {
                        seen.push(`${part.id} in ${context.messageId}`);
                        return div(part.id);
                    }
                },
                initialMessages: [
                    {id: 'u1', role: 'user', content: 'Hi'},
                    {id: 'a1', role: 'assistant', status: 'aborted', parts: [card('d1')]},
                    {id: 'u2', role: 'user', content: 'Go', metadata: {stopAndSend: true}},
                    {id: 'a2', role: 'assistant', parts: [card('d2')]}
                ]
            }),
            {mergeStopAndSend: true}
        );

        expect(new Set(seen)).toEqual(new Set(['d1 in a1', 'd2 in a2']));
    });

    it('never links a citation marker in carried text to a source of the follow-up', () => {
        const source: ChatPart = {type: 'source', id: 's1', url: 'https://xh.io', title: 'XH'},
            tool: ChatPart = {
                type: 'toolCall',
                id: 'c1',
                step: 0,
                toolName: 'card_tool',
                state: 'output-available',
                inputText: '{}',
                input: {},
                output: 'ok',
                errorText: null
            },
            text = (id: string, content: string): ChatPart => ({
                type: 'text',
                id,
                step: 0,
                text: content,
                state: 'done'
            }),
            {container} = renderList(
                createModel({
                    initialMessages: [
                        {id: 'u1', role: 'user', content: 'Hi'},
                        {
                            id: 'a1',
                            role: 'assistant',
                            status: 'aborted',
                            parts: [text('t1', 'Carried [1].'), tool]
                        },
                        {id: 'u2', role: 'user', content: 'Go', metadata: {stopAndSend: true}},
                        {
                            id: 'a2',
                            role: 'assistant',
                            parts: [text('t2', 'Own [1].'), source]
                        }
                    ]
                }),
                {mergeStopAndSend: true, citationMarkers: true}
            ),
            paragraph = (start: string) =>
                Array.from(container.querySelectorAll('p')).find(it =>
                    it.textContent.startsWith(start)
                );

        expect(paragraph('Carried').querySelector('button')).toBeNull();
        expect(paragraph('Own').querySelector('button')).not.toBeNull();
    });

    it("lists the follow-up's sources, though only the carried text cites its own", () => {
        const source = (id: string): ChatPart => ({
                type: 'source',
                id,
                step: 0,
                url: `https://${id}.example`,
                title: `Source ${id}`
            }),
            cited: ChatPart = {
                type: 'text',
                id: 't1',
                step: 0,
                text: 'Carried.',
                state: 'done',
                citations: [{id: 'c1', sourceId: 'one'}]
            },
            card: ChatPart = {type: 'data', id: 'd1', step: 0, dataType: 'card', data: {}};
        renderList(
            createModel({
                dataRenderers: {card: () => div('Card')},
                initialMessages: [
                    {id: 'u1', role: 'user', content: 'Hi'},
                    {
                        id: 'a1',
                        role: 'assistant',
                        status: 'aborted',
                        parts: [source('one'), cited, card]
                    },
                    {id: 'u2', role: 'user', content: 'Go', metadata: {stopAndSend: true}},
                    {
                        id: 'a2',
                        role: 'assistant',
                        parts: [
                            source('two'),
                            {type: 'text', id: 't2', step: 0, text: 'Done.', state: 'done'}
                        ]
                    }
                ]
            }),
            {mergeStopAndSend: true}
        );

        expect(screen.getByRole('button', {name: 'Sources, 2 web pages'})).toBeTruthy();
    });

    it('shows a question that the stopped reply had answered', () => {
        renderList(
            createModel({
                initialMessages: [
                    {id: 'u1', role: 'user', content: 'Hi'},
                    {
                        id: 'a1',
                        role: 'assistant',
                        status: 'aborted',
                        parts: [
                            {type: 'text', id: 't1', step: 0, text: 'One thing.', state: 'done'}
                        ],
                        metadata: {
                            interrupts: [
                                {
                                    id: 'q1',
                                    runId: 'r1',
                                    step: 0,
                                    reason: 'input',
                                    message: 'Which fund?',
                                    response: {status: 'resolved', payload: 'Alpha'},
                                    delivered: true
                                }
                            ]
                        }
                    },
                    {id: 'u2', role: 'user', content: 'Go', metadata: {stopAndSend: true}},
                    {id: 'a2', role: 'assistant', content: 'Done.'}
                ]
            }),
            {mergeStopAndSend: true}
        );

        const question = screen.getByText('Which fund?'),
            answer = screen.getByText('Done.');
        expect(question.compareDocumentPosition(answer)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });
});

//------------------
// Helpers
//------------------
class NoopResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
}

const WORKING: ScriptedResponse = [
    {type: 'RUN_STARTED', threadId: 't', runId: 'r1'},
    toolCallEvents('search', {year: 2025}, {toolCallId: 'done', result: 'ok'}),
    textEvents('Now the next year.'),
    toolCallEvents('search', {year: 2026}, {toolCallId: 'open'}),
    scriptedDelay(60_000)
];

const ANSWER: ScriptedResponse = [
    {type: 'RUN_STARTED', threadId: 't', runId: 'r2'},
    toolCallEvents('search', {year: 2026}, {toolCallId: 'next', result: 'ok'}),
    textEvents('2026 is up.')
];

function createModel(config: Partial<ChatModelConfig> = {}): ChatModel {
    const model = new ChatModel({
        transport: new ScriptedChatTransport(),
        tools: [{name: 'search', display: 'timeline'}],
        sendWhileBusy: 'stopAndSend',
        ...config
    });
    onTestFinished(() => model.destroy());
    return model;
}

function renderList(chatModel: ChatModel, props: Partial<ChatMessageListProps> = {}) {
    return render(chatMessageList({model: chatModel, ...props}));
}

/** A chat whose first reply has a finished call and an open one, with the next reply to play. */
async function startWorking(props: Partial<ChatMessageListProps>, next: ScriptedResponse) {
    const chatModel = createModel({
            transport: new ScriptedChatTransport({responses: [WORKING, next], delayMs: 0})
        }),
        view = renderList(chatModel, props);
    act(() => {
        chatModel.sendAsync('Compare the years').catchDefault();
    });
    await act(() => vi.waitFor(() => expect(chatModel.lastMessage.toolCalls).toHaveLength(2)));
    return {chatModel, ...view};
}

/** A conversation whose first reply the user cuts short with a follow-up, played to its end. */
async function runLive(props: Partial<ChatMessageListProps> = {}) {
    const ret = await startWorking(props, ANSWER);
    await act(() => ret.chatModel.sendAsync({text: 'Only 2026', stopAndSend: true}));
    return ret;
}

/** The text of each message shown, less its times. */
function articles(container: HTMLElement): string[] {
    return Array.from(container.querySelectorAll('[role="article"]')).map(it =>
        it.textContent.replace(/just now|now|\d+(\.\d+)?\s?m?s\b/g, '').trim()
    );
}
