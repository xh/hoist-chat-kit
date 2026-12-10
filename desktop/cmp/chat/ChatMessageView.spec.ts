import {act, fireEvent, render, screen} from '@testing-library/react';
import {fragment} from '@xh/hoist/cmp/layout';
import {span} from '@xh/hoist/cmp/layout';
import {creates, hoistCmp, HoistModel, type PlainObject, XH} from '@xh/hoist/core';
import {runInAction} from '@xh/hoist/mobx';
import {useState} from 'react';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {beforeAll, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
    ChatKit,
    ChatMessage,
    type ChatMessageSpec,
    ChatModel,
    type ChatModelConfig,
    type ChatPart,
    type ChatToolCallPart,
    type ChatTranscript,
    replayChatEvents
} from '../../../core';
import {
    type ChatUiAnswerRenderer,
    ChatUiCatalog,
    type ChatUiComponentSpec,
    type ChatUiDocument,
    type ChatUiTextFormat
} from '../../../genui';
import {openUiLangFormat} from '../../../genui/openui';
import {chatUiStackSpec} from '../genui';
import {type ChatTransport, ScriptedChatTransport, textEvents} from '../../../transport';
import {chatMessageList, type ChatMessageListProps} from './ChatMessageList';

/**
 * How a message shows how its turn ended, and which actions it offers. Users rely on a failure
 * showing once, inline, with a way to edit the prompt, on "Not sent" for a message that never
 * left, and on the action bar offering only what can work. Apps rely on the views showing any
 * transcript read-only - not only a ChatModel.
 */
describe('ChatMessageView', () => {
    beforeAll(() => initTestAppAsync());

    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', NoopResizeObserver);
        Element.prototype.scrollTo ??= () => {};
    });

    describe('a failed reply', () => {
        it('shows what happened inline, keeping any text, with Edit Prompt and no Try Again', () => {
            const chatModel = createModel({}, [
                question(),
                failedReply({parts: [text('t1', 'Partial answer')], errorCode: 'model_timeout'})
            ]);
            const {container} = renderList(chatModel);

            const row = container.querySelector('.xh-chat-message__failed');
            // The status region announces the failure, so the row has no live role (D65).
            expect(row.getAttribute('role')).toBeNull();
            expect(row.getAttribute('aria-live')).toBeNull();
            expect(row.textContent).toContain('The reply failed.');
            expect(row.textContent).toContain('Model request timed out.');
            expect(screen.getByText('Partial answer')).toBeTruthy();
            expect(screen.getByRole('button', {name: /Edit Prompt/})).toBeTruthy();
            expect(screen.queryByRole('button', {name: /Try Again|Retry/})).toBeNull();
        });

        it('offers Copy Details, and no thumbs or Regenerate', () => {
            const chatModel = createModel({feedback: {submitAsync: vi.fn()}}, [
                question(),
                failedReply({errorCode: 'model_timeout'})
            ]);
            renderList(chatModel);

            expect(screen.getByRole('button', {name: 'Copy Details'})).toBeTruthy();
            expect(screen.queryByRole('button', {name: 'Regenerate'})).toBeNull();
            expect(screen.queryByRole('button', {name: 'Good response'})).toBeNull();
        });

        it('opens the user message that asked for it in edit on Edit Prompt', () => {
            const chatModel = createModel({}, [question(), failedReply({errorCode: 'x'})]);
            renderList(chatModel);

            fireEvent.click(screen.getByRole('button', {name: /Edit Prompt/}));

            const box = screen.getByRole('textbox', {name: 'Edit message'}) as HTMLInputElement;
            expect(box.value).toBe('What is the limit?');
        });

        it('gives an older failed reply no live role either', () => {
            const chatModel = createModel({}, [
                question('u1'),
                failedReply({id: 'a1', errorCode: 'x'}),
                question('u2'),
                reply('a2', [text('t2', 'Answer')])
            ]);
            const {container} = renderList(chatModel);

            const row = container.querySelector('.xh-chat-message__failed');
            expect(row).toBeTruthy();
            expect(row.getAttribute('role')).toBeNull();
        });
    });

    describe('a fixed "not found" reply', () => {
        const NO_ANSWER: ChatPart = {
            type: 'data',
            id: 'n1',
            dataType: 'xh.chat.noAnswer',
            data: {
                documents: [
                    'Credit Guidelines v4',
                    'Reserves Policy',
                    'Investor Overlay',
                    'Seasoning'
                ].map(name => ({name})),
                documentCount: 4
            }
        };
        const SOURCE: ChatPart = {type: 'source', id: 's1', title: 'Reserves Policy', marker: 1};

        it('renders the fixed template, listing three documents searched and a count of the rest', () => {
            const chatModel = createModel({}, [question(), reply('a1', [NO_ANSWER])]),
                {container} = renderList(chatModel);

            const frame = container.querySelector('.xh-chat-no-answer');
            expect(frame.textContent).toContain('Not found in the selected documents');
            expect(frame.textContent).toContain('Fixed reply');
            expect(frame.textContent).toContain(
                "I couldn't find this in the 4 documents searched, so I haven't answered."
            );
            expect(frame.querySelector('.xh-chat-no-answer__scope-names').textContent).toBe(
                'Searched: Credit Guidelines v4, Reserves Policy, Investor Overlay +1'
            );
            // Every name, which the list cuts to three and compact density to a count.
            expect(frame.querySelector('.xh-chat-no-answer__scope').getAttribute('title')).toBe(
                'Credit Guidelines v4\nReserves Policy\nInvestor Overlay\nSeasoning'
            );
        });

        it('shows no sources list and no Regenerate, and keeps only the thumbs down', () => {
            const chatModel = createModel({feedback: {submitAsync: vi.fn()}}, [
                    question(),
                    reply('a1', [NO_ANSWER, SOURCE])
                ]),
                {container} = renderList(chatModel);

            expect(container.querySelector('.xh-chat-sources')).toBeNull();
            expect(screen.queryByRole('button', {name: 'Regenerate'})).toBeNull();
            expect(screen.queryByRole('button', {name: 'Good response'})).toBeNull();
            expect(screen.getByRole('button', {name: 'It is in these documents'})).toBeTruthy();
        });

        it('opens the question in edit on Edit Question', () => {
            const chatModel = createModel({}, [question(), reply('a1', [NO_ANSWER])]);
            renderList(chatModel);

            fireEvent.click(screen.getByRole('button', {name: 'Edit Question'}));
            const box = screen.getByRole('textbox', {name: 'Edit message'}) as HTMLInputElement;
            expect(box.value).toBe('What is the limit?');
        });

        it("gives way to the app's own renderer for the type", () => {
            const chatModel = createModel(
                    {dataRenderers: {'xh.chat.noAnswer': () => 'App not found'}},
                    [question(), reply('a1', [NO_ANSWER])]
                ),
                {container} = renderList(chatModel);

            expect(container.querySelector('.xh-chat-no-answer')).toBeNull();
            expect(screen.getByText('App not found')).toBeTruthy();
        });
    });

    describe('a message that was never sent', () => {
        it('shows "Not sent" with Edit under the user message, and no reply', () => {
            const chatModel = createModel({}, [
                question(),
                failedReply({error: "You're offline.", parts: []})
            ]);
            const {container} = renderList(chatModel);

            const notSent = container.querySelector('.xh-chat-message__not-sent');
            expect(notSent.textContent).toContain('Not sent.');
            expect(notSent.textContent).toContain("You're offline.");
            expect(notSent.getAttribute('role')).toBeNull();
            expect(container.querySelector('.xh-chat-message--assistant')).toBeNull();
            expect(screen.getByRole('button', {name: 'Edit'})).toBeTruthy();
            expect(screen.queryByRole('button', {name: 'Copy'})).toBeNull();
        });

        it('shows "Not sent" when the request fails before the run starts', async () => {
            const transport: ChatTransport = {
                    // eslint-disable-next-line require-yield
                    async *run() {
                        throw new Error('Network unreachable.');
                    }
                },
                chatModel = createModel({transport}, []);
            const {container} = renderList(chatModel);

            await act(() => chatModel.sendAsync('Hello'));

            expect(container.querySelector('.xh-chat-message__not-sent').textContent).toContain(
                'Network unreachable.'
            );
            expect(container.querySelector('.xh-chat-message__failed')).toBeNull();
        });

        it('shows a failed row, not "Not sent", once the run has started', () => {
            const chatModel = createModel({}, [
                question(),
                failedReply({parts: [], errorCode: 'model_timeout'})
            ]);
            const {container} = renderList(chatModel);

            expect(container.querySelector('.xh-chat-message__not-sent')).toBeNull();
            expect(container.querySelector('.xh-chat-message__failed')).toBeTruthy();
        });

        it('shows a failed row for a run with no id that failed with no code', () => {
            const chatModel = createModel({}, [
                question(),
                failedReply({parts: [], metadata: {runStarted: true}})
            ]);
            const {container} = renderList(chatModel);

            expect(container.querySelector('.xh-chat-message__not-sent')).toBeNull();
            expect(container.querySelector('.xh-chat-message__failed')).toBeTruthy();
        });

        it('shows a failed row, not "Not sent", for a failed reply rebuilt from history', () => {
            const replies = [
                replayChatEvents([], {status: 'error', error: 'The reply did not finish.'}),
                replayChatEvents([{type: 'RUN_ERROR', message: 'The reply did not finish.'}])
            ];
            replies.forEach(reply => {
                const chatModel = createModel({}, [question(), reply]),
                    {container, unmount} = renderList(chatModel);

                expect(container.querySelector('.xh-chat-message__not-sent')).toBeNull();
                expect(container.querySelector('.xh-chat-message__failed').textContent).toContain(
                    'The reply did not finish.'
                );
                unmount();
            });
        });
    });

    describe('how a reply ended', () => {
        it('notes a reply the user stopped, quietly', () => {
            const chatModel = createModel({}, [
                question(),
                reply('a1', [text('t1', 'Partial')], {status: 'aborted'})
            ]);
            const {container} = renderList(chatModel);

            const notice = container.querySelector('.xh-chat-message__notice');
            expect(notice.textContent).toBe('Stopped');
            expect(notice.classList.contains('xh-chat-message__notice--warning')).toBe(false);
        });

        it('warns of a reply cut off at the length limit', () => {
            const chatModel = createModel({}, [
                question(),
                reply('a1', [text('t1', 'Long')], {metadata: {finishReason: 'length'}})
            ]);
            const {container} = renderList(chatModel);

            expect(container.querySelector('.xh-chat-message__notice--warning').textContent).toBe(
                'Cut off at the length limit.'
            );
        });

        it("warns of a run the server interrupted, with the server's reason", () => {
            const chatModel = createModel({}, [
                question(),
                failedReply({errorCode: 'interrupted', error: 'The server restarted.'})
            ]);
            const {container} = renderList(chatModel);

            const notice = container.querySelector('.xh-chat-message__notice--warning');
            expect(notice.textContent).toContain('Interrupted');
            expect(notice.textContent).toContain('The server restarted.');
            expect(container.querySelector('.xh-chat-message__failed')).toBeNull();
        });
    });

    describe('the header', () => {
        it('leaves the header out with showMessageHeader false, and keeps the reply', () => {
            const chatModel = createModel({}, [question(), reply('a1', [text('t1', 'Answer')])]);
            const {container} = renderList(chatModel, {showMessageHeader: false});

            expect(header(container)).toBeNull();
            expect(screen.getByText('Answer')).toBeTruthy();
            // Screen readers still hear who replied, from the article's name.
            expect(screen.getAllByRole('article')[1].getAttribute('aria-label')).toMatch(
                /^Assistant, /
            );
        });

        it('shows a working cue in place of the header until the first content arrives', () => {
            const chatModel = createModel({}, []),
                waiting = new ChatMessage(reply('a1', [], {status: 'streaming'})),
                {container} = renderList(chatModel, {showMessageHeader: false}),
                cue = () => container.querySelector('.xh-chat-message__working');

            act(() =>
                runInAction(() => (chatModel.messages = [new ChatMessage(question()), waiting]))
            );
            expect(cue().querySelector('.xh-chat-status-cue')).toBeTruthy();

            act(() =>
                runInAction(() => {
                    chatModel.messages = [
                        new ChatMessage(question()),
                        new ChatMessage(reply('a1', [text('t1', 'First')], {status: 'streaming'}))
                    ];
                })
            );
            expect(cue()).toBeNull();
        });

        it('keeps the cue while only hidden parts have arrived, with a spinner for a hidden tool', () => {
            const chatModel = createModel({tools: [{name: 'log_usage', display: 'hidden'}]}, []);
            const {container} = renderList(chatModel, {showMessageHeader: false});
            act(() =>
                runInAction(() => {
                    chatModel.messages = [
                        new ChatMessage(question()),
                        new ChatMessage(
                            reply(
                                'a1',
                                [
                                    {type: 'source', id: 's1', url: 'https://x.io', title: 'X'},
                                    {
                                        ...(toolCall('c1', 0) as ChatToolCallPart),
                                        toolName: 'log_usage',
                                        state: 'running'
                                    }
                                ],
                                {status: 'streaming'}
                            )
                        )
                    ];
                })
            );

            const cue = container.querySelector('.xh-chat-message__working');
            expect(cue.textContent).toContain('Running');
            expect(cue.querySelector('.xh-chat-spinner')).toBeTruthy();
        });

        it('shows no cue on a finished reply with nothing to show', () => {
            const chatModel = createModel({}, [question(), reply('a1', [], {status: 'complete'})]);
            const {container} = renderList(chatModel, {showMessageHeader: false});
            expect(container.querySelector('.xh-chat-message__working')).toBeNull();
        });

        it("shows the app's working cue from ChatKit.defaults, and none with a header", () => {
            const workingCue = ChatKit.defaults.workingCue;
            ChatKit.defaults.workingCue = ({message}) =>
                span({className: 'app-ring', children: message.id});
            onTestFinished(() => {
                ChatKit.defaults.workingCue = workingCue;
            });
            const chatModel = createModel({}, []),
                waiting = () => [
                    new ChatMessage(question()),
                    new ChatMessage(reply('a1', [], {status: 'streaming'}))
                ];

            const hidden = renderList(chatModel, {showMessageHeader: false});
            act(() => runInAction(() => (chatModel.messages = waiting())));
            expect(hidden.container.querySelector('.app-ring').textContent).toBe('a1');
            hidden.unmount();

            const shown = renderList(chatModel);
            expect(shown.container.querySelector('.xh-chat-message__working')).toBeNull();
        });

        it('counts failed tools of a finished reply', () => {
            const chatModel = createModel({}, [
                question(),
                reply('a1', [
                    {
                        type: 'toolCall',
                        id: 'c1',
                        toolName: 'compute_var',
                        state: 'output-error',
                        inputText: '{}',
                        input: {},
                        output: null,
                        errorText: 'ModuleNotFoundError: scipy\nTraceback...'
                    },
                    text('t1', 'Could not compute it.')
                ])
            ]);
            const {container} = renderList(chatModel);

            expect(header(container).textContent).toContain('1 tool failed');
            // The row shows the first line of the error only.
            expect(container.querySelector('.xh-chat-tool-call__detail').textContent).toBe(
                'ModuleNotFoundError: scipy'
            );
        });
    });

    describe('a retried attempt', () => {
        it('shows only the retry, with a quiet "Retried" in the header', async () => {
            const superseded = {superseded: true},
                chatModel = createModel(
                    {
                        transport: new ScriptedChatTransport({
                            delayMs: 0,
                            responses: [
                                [
                                    {type: 'TEXT_MESSAGE_START', messageId: 'm1'},
                                    {
                                        type: 'TEXT_MESSAGE_CONTENT',
                                        messageId: 'm1',
                                        delta: 'Abandoned'
                                    },
                                    {
                                        type: 'TEXT_MESSAGE_END',
                                        messageId: 'm1',
                                        metadata: superseded
                                    },
                                    ...textEvents('The answer.')
                                ]
                            ]
                        })
                    },
                    []
                );
            const {container} = renderList(chatModel);
            await act(() => chatModel.sendAsync('Question'));

            expect(screen.getByText('The answer.')).toBeTruthy();
            expect(screen.queryByText('Abandoned')).toBeNull();
            const retried = header(container).querySelector('.xh-chat-message__retried');
            expect(retried.textContent).toBe('Retried');
            expect(retried.getAttribute('title')).toMatch(/tried again/);
            expect(chatModel.getMessageSpecs()[1].parts).toHaveLength(1);
        });

        it('shows "Retried" while the reply still runs, as text vanishes then', () => {
            const chatModel = createModel({}, []);
            runInAction(() => {
                chatModel.messages = [
                    new ChatMessage(question()),
                    new ChatMessage(
                        reply('a1', [text('t1', 'Answer')], {
                            status: 'streaming',
                            metadata: {supersededCount: 1}
                        })
                    )
                ];
            });
            const {container} = renderList(chatModel);

            expect(chatModel.messages[1].isStreaming).toBe(true);
            expect(header(container).querySelector('.xh-chat-message__retried')).toBeTruthy();
        });

        it('shows no "Retried" for a reply with nothing replaced', () => {
            const chatModel = createModel({}, [question(), reply('a1', [text('t1', 'Answer')])]);
            const {container} = renderList(chatModel);
            expect(header(container).querySelector('.xh-chat-message__retried')).toBeNull();
        });
    });

    describe('the action bar', () => {
        it('waits for the turn to end, including a turn paused for the user', () => {
            const chatModel = createModel({}, [
                question(),
                reply('a1', [text('t1', 'Partial')], {status: 'paused'})
            ]);
            const {container} = renderList(chatModel);

            const assistant = container.querySelector('.xh-chat-message--assistant');
            expect(assistant).toBeTruthy();
            expect(assistant.querySelector('.xh-chat-message__actions')).toBeNull();
        });

        it('offers Regenerate on the last reply only', () => {
            const chatModel = createModel({}, [
                question('u1'),
                reply('a1', [text('t1', 'First')]),
                question('u2'),
                reply('a2', [text('t2', 'Second')])
            ]);
            const {container} = renderList(chatModel);

            const bars = container.querySelectorAll('.xh-chat-message--assistant');
            expect(bars[0].querySelector('[aria-label="Regenerate"]')).toBeNull();
            expect(bars[1].querySelector('[aria-label="Regenerate"]')).toBeTruthy();
            expect(bars[1].classList.contains('xh-chat-message--last')).toBe(true);
        });

        it('saves an up rating at once, keeps the chosen thumb shown, and clears it on a click', async () => {
            const submitAsync = vi.fn(() => Promise.resolve()),
                chatModel = createModel({feedback: {submitAsync}}, [
                    question(),
                    reply('a1', [text('t1', 'Answer')])
                ]);
            renderList(chatModel);

            const up = screen.getByRole('button', {name: 'Good response'});
            await act(() => fireEvent.click(up));

            expect(submitAsync).toHaveBeenLastCalledWith(
                expect.objectContaining({messageId: 'a1', rating: 'positive'}),
                expect.anything()
            );
            expect(up.getAttribute('aria-pressed')).toBe('true');
            expect(up.classList.contains('xh-chat-message__thumb--chosen')).toBe(true);

            await act(() => fireEvent.click(up));
            expect(submitAsync).toHaveBeenLastCalledWith(
                expect.objectContaining({rating: null}),
                expect.anything()
            );
            expect(up.getAttribute('aria-pressed')).toBe('false');
        });

        it('saves a down rating that requires a comment only once the comment is sent', async () => {
            const submitAsync = vi.fn(() => Promise.resolve()),
                chatModel = createModel({feedback: {submitAsync, requireComment: true}}, [
                    question(),
                    reply('a1', [text('t1', 'Answer')])
                ]);
            renderList(chatModel);

            await act(() => fireEvent.click(screen.getByRole('button', {name: 'Bad response'})));
            expect(submitAsync).not.toHaveBeenCalled();

            const send = () =>
                screen.getByRole('button', {name: 'Send Feedback'}) as HTMLButtonElement;
            expect(send().disabled).toBe(true);

            // Send drops its tooltip once there is a comment, and Hoist renders it anew without one.
            fireEvent.change(screen.getByRole('textbox', {name: 'What went wrong?'}), {
                target: {value: 'Wrong section.'}
            });
            expect(send().disabled).toBe(false);
            await act(() => fireEvent.click(send()));

            expect(submitAsync).toHaveBeenCalledOnce();
            expect(submitAsync).toHaveBeenCalledWith(
                expect.objectContaining({rating: 'negative', comment: 'Wrong section.'}),
                expect.anything()
            );
            expect(screen.queryByRole('group', {name: 'What went wrong?'})).toBeNull();
        });

        it('restores the earlier state when a pending comment form is cancelled', async () => {
            const submitAsync = vi.fn(() => Promise.resolve()),
                chatModel = createModel({feedback: {submitAsync, requireComment: true}}, [
                    question(),
                    reply('a1', [text('t1', 'Answer')])
                ]);
            renderList(chatModel);

            const down = screen.getByRole('button', {name: 'Bad response'});
            await act(() => fireEvent.click(down));
            expect(down.getAttribute('aria-pressed')).toBe('true');

            fireEvent.click(screen.getByRole('button', {name: 'Cancel'}));
            expect(down.getAttribute('aria-pressed')).toBe('false');
            expect(submitAsync).not.toHaveBeenCalled();
        });
    });

    describe('edit and regenerate', () => {
        it('hide Edit and Regenerate once the chat stops allowing them', () => {
            const chatModel = createModel({}, [question(), reply('a1', [text('t1', 'Answer')])]);
            renderList(chatModel);
            expect(screen.getByRole('button', {name: 'Edit'})).toBeTruthy();
            expect(screen.getByRole('button', {name: 'Regenerate'})).toBeTruthy();

            act(() => {
                chatModel.allowEdit = false;
                chatModel.allowRegenerate = false;
            });

            expect(screen.queryByRole('button', {name: 'Edit'})).toBeNull();
            expect(screen.queryByRole('button', {name: 'Regenerate'})).toBeNull();
        });

        it('offer no Edit Prompt on a failed reply in a chat that cannot edit', () => {
            const chatModel = createModel({allowEdit: false}, [question(), failedReply({})]);
            renderList(chatModel);

            expect(screen.queryByRole('button', {name: /Edit/})).toBeNull();
        });
    });

    describe('over a transcript', () => {
        it('shows messages, and offers Copy alone', () => {
            const host: ChatTranscript = {
                messages: [
                    new ChatMessage({id: 'u1', role: 'user', parts: [text('t0', 'Question')]}),
                    new ChatMessage({id: 'a1', role: 'assistant', parts: [text('t1', 'Answer')]})
                ]
            };
            renderList(null, {host});

            expect(screen.getByText('Question')).toBeTruthy();
            expect(screen.getByText('Answer')).toBeTruthy();
            expect(screen.getAllByRole('button', {name: 'Copy'})).toHaveLength(2);
            for (const name of ['Edit', 'Regenerate', 'Good response']) {
                expect(screen.queryByRole('button', {name})).toBeNull();
            }
        });

        it('gives part renderers a context with the host and no chatModel', () => {
            const renderer = vi.fn(() => null),
                host: ChatTranscript = {
                    messages: [
                        new ChatMessage({
                            id: 'a1',
                            role: 'assistant',
                            parts: [{type: 'data', id: 'd1', dataType: 'test.card', data: {}}]
                        })
                    ],
                    dataRenderers: {'test.card': renderer}
                };
            renderList(null, {host});

            expect(renderer).toHaveBeenCalledWith(expect.objectContaining({id: 'd1'}), {
                chatModel: null,
                host,
                messageId: 'a1'
            });
        });

        it('renders no wrapper for a data part whose renderer returns null', () => {
            const host: ChatTranscript = {
                messages: [
                    new ChatMessage({
                        id: 'a1',
                        role: 'assistant',
                        parts: [
                            {type: 'data', id: 'd1', dataType: 'app.state', data: {}},
                            text('t1', 'Answer'),
                            {type: 'data', id: 'd2', dataType: 'app.card', data: {}}
                        ]
                    })
                ],
                dataRenderers: {'app.state': () => null, 'app.card': () => 'Card'}
            };
            const {container} = renderList(null, {host});

            const wrappers = container.querySelectorAll('.xh-chat-message__data');
            expect(wrappers).toHaveLength(1);
            expect(wrappers[0].textContent).toBe('Card');
        });

        it('moves between messages on Up and Down', () => {
            const host: ChatTranscript = {
                messages: [
                    new ChatMessage({id: 'u1', role: 'user', parts: [text('t0', 'Question')]}),
                    new ChatMessage({id: 'a1', role: 'assistant', parts: [text('t1', 'Answer')]})
                ]
            };
            renderList(null, {host});

            const [user, assistant] = screen.getAllByRole('article');
            assistant.focus();
            fireEvent.keyDown(assistant, {key: 'ArrowUp'});
            expect(document.activeElement).toBe(user);
            fireEvent.keyDown(user, {key: 'ArrowDown'});
            expect(document.activeElement).toBe(assistant);
        });

        it('is satisfied by ChatModel', () => {
            const chatModel = createModel({}, []),
                host: ChatTranscript = chatModel;
            expect(host.messages).toBe(chatModel.messages);
        });
    });

    describe("an app's own text", () => {
        it('renders reply text through textRenderer, and as markdown where it returns null', () => {
            const textRenderer = vi.fn((part, _context) => {
                    // A renderer may call hooks: it runs as the part's own component.
                    const [label] = useState('App');
                    return part.text.startsWith('root =')
                        ? span({className: 'app-ui', children: `${label}: ${part.text}`})
                        : null;
                }),
                chatModel = createModel({textRenderer}, [
                    question(),
                    reply('a1', [text('t1', 'root = Card()'), text('t2', '**Plain** markdown')])
                ]);
            const {container} = renderList(chatModel);

            const appUi = container.querySelector('.app-ui');
            expect(appUi.textContent).toBe('App: root = Card()');
            expect(appUi.closest('.xh-chat-message__text--app')).toBeTruthy();
            expect(container.querySelector('.xh-chat-markdown strong').textContent).toBe('Plain');
            expect(textRenderer).toHaveBeenCalledWith(expect.objectContaining({id: 't1'}), {
                chatModel,
                host: chatModel,
                messageId: 'a1'
            });
            // User messages stay plain text.
            expect(textRenderer).not.toHaveBeenCalledWith(
                expect.objectContaining({id: 'u1-t'}),
                expect.anything()
            );
        });

        it('re-renders only the part that changes as a reply streams', () => {
            const textRenderer = vi.fn(part => span({children: part.text})),
                chatModel = createModel({textRenderer}, [
                    question(),
                    reply('a1', [text('t1', 'First'), text('t2', 'Sec')], {status: 'streaming'})
                ]);
            renderList(chatModel);
            textRenderer.mockClear();
            // The reducer keeps an unchanged part's object.
            const [first] = chatModel.messages[1].parts;

            act(() =>
                runInAction(() => {
                    chatModel.messages = [
                        chatModel.messages[0],
                        new ChatMessage(
                            reply('a1', [first, text('t2', 'Second')], {
                                status: 'streaming'
                            })
                        )
                    ];
                })
            );
            expect(screen.getByText('Second')).toBeTruthy();
            expect(textRenderer.mock.calls.map(([part]) => part.id)).toEqual(['t2']);
        });

        it('contains a renderer that throws to its own part', () => {
            vi.spyOn(XH, 'handleException').mockImplementation(() => {});
            vi.spyOn(console, 'error').mockImplementation(() => {});
            const chatModel = createModel(
                {
                    textRenderer: part => {
                        if (part.id === 't1') throw new Error('Bad source');
                        return null;
                    }
                },
                [question(), reply('a1', [text('t1', 'root = ?'), text('t2', 'Still shown')])]
            );
            renderList(chatModel);

            expect(screen.getByText('Still shown')).toBeTruthy();
            expect(document.querySelectorAll('.xh-chat-error-boundary')).toHaveLength(1);
        });

        it('copies the text getCopyText returns, and hides Copy where it returns null', async () => {
            const writeText = vi.fn(() => Promise.resolve());
            vi.stubGlobal('navigator', {...navigator, clipboard: {writeText}});
            const chatModel = createModel(
                {getCopyText: message => (message.isUser ? null : `Readable ${message.id}`)},
                [question(), reply('a1', [text('t1', 'root = Card()')])]
            );
            renderList(chatModel);

            const copies = screen.getAllByRole('button', {name: 'Copy'});
            expect(copies).toHaveLength(1);
            await act(async () => fireEvent.click(copies[0]));
            expect(writeText).toHaveBeenCalledWith('Readable a1');
        });

        it("reads a transcript's own getCopyText", () => {
            const host: ChatTranscript = {
                messages: [
                    new ChatMessage({id: 'a1', role: 'assistant', parts: [text('t1', 'Answer')]})
                ],
                getCopyText: () => null
            };
            renderList(null, {host});

            expect(screen.getByText('Answer')).toBeTruthy();
            expect(screen.queryByRole('button', {name: 'Copy'})).toBeNull();
        });
    });

    describe('UI in reply text', () => {
        it('renders a document segment from a text format as its components', () => {
            const chatModel = createModel({catalog: braceCatalog()}, [
                question(),
                reply('a1', [text('t1', 'Desk totals {{metrics}} are in.')])
            ]);
            const {container} = renderList(chatModel);

            expect(container.querySelector('.test-metrics').textContent).toBe('Revenue tile');
            expect(container.textContent).toContain('Desk totals');
            expect(container.textContent).toContain('are in.');
            expect(container.textContent).not.toContain('{{metrics}}');
        });

        it("draws the answer renderer's caption items under each answer, counted as documentsOf counts them", () => {
            const captionItems = vi.fn((_, {index}) => [
                    span({key: 'add', className: 'app-add', children: `Add ${index}`})
                ]),
                catalog = tagCatalog(captionItems),
                chatModel = createModel({catalog}, [
                    question(),
                    reply('a1', [text('t1', '<ui-metrics/> a <ui-nope/> b <ui-metrics/>')])
                ]),
                {container} = renderList(chatModel),
                captions = container.querySelectorAll('.xh-chat-message__ui-caption');

            expect(container.textContent).toContain('could not be displayed');
            expect(Array.from(captions).map(it => it.textContent)).toEqual(['Add 0', 'Add 1']);
            expect(captions[0].previousElementSibling.textContent).toBe('Revenue tile');
            expect(captionItems).toHaveBeenCalledWith(
                catalog,
                expect.objectContaining({
                    part: expect.objectContaining({id: 't1'}),
                    segment: expect.objectContaining({type: 'component'}),
                    index: 1
                }),
                expect.objectContaining({messageId: 'a1'})
            );
            expect(catalog.documentsOf(chatModel.getMessage('a1'))).toHaveLength(2);
        });

        it('draws no caption under UI still streaming, nor where the hook gives no items', () => {
            const captionItems = vi.fn(() => []),
                chatModel = createModel({catalog: tagCatalog(captionItems)}, [
                    question(),
                    {
                        id: 'a1',
                        role: 'assistant',
                        status: 'streaming',
                        parts: [text('t1', '<ui-metrics/> then <ui-metr')]
                    }
                ]),
                {container} = renderList(chatModel);

            expect(container.querySelector('.xh-chat-message__ui-caption')).toBeNull();
            expect(captionItems).toHaveBeenCalledTimes(1);
            expect(captionItems).toHaveBeenCalledWith(
                expect.anything(),
                expect.objectContaining({index: 0}),
                expect.anything()
            );
        });

        it('draws no caption under a document still streaming, and one once it is complete', () => {
            const captionItems = vi.fn(() => [
                    span({key: 'add', className: 'app-add', children: 'Add'})
                ]),
                program = '```openui\nroot = Stack([a, b])\na = Metrics()\n',
                chatModel = createModel({catalog: openUiCatalog(captionItems)}, []),
                {container} = renderList(chatModel),
                show = (status: 'streaming' | 'complete', content: string) =>
                    act(() =>
                        runInAction(() => {
                            const part: ChatPart = {
                                type: 'text',
                                id: 't1',
                                text: content,
                                state: status === 'streaming' ? 'streaming' : 'done',
                                step: 0
                            };
                            chatModel.messages = [
                                new ChatMessage(question()),
                                new ChatMessage(reply('a1', [part], {status}))
                            ];
                        })
                    );

            show('streaming', program);
            expect(container.querySelector('.test-answer')).not.toBeNull();
            expect(container.querySelector('.app-add')).toBeNull();
            expect(captionItems).not.toHaveBeenCalled();

            show('complete', `${program}b = Metrics()\n\`\`\``);
            expect(container.querySelector('.app-add')).not.toBeNull();
        });

        it('draws no caption under a document that renders as a fallback', () => {
            const captionItems = vi.fn(() => [
                    span({key: 'add', className: 'app-add', children: 'Add'})
                ]),
                // Its root names no element.
                catalog = braceCatalog(captionItems, {
                    root: 'gone',
                    elements: {m: {component: 'metrics', props: {}}}
                }),
                chatModel = createModel({catalog}, [
                    question(),
                    reply('a1', [text('t1', 'See {{metrics}}')])
                ]),
                {container} = renderList(chatModel);

            expect(container.textContent).toContain('could not be displayed');
            expect(container.querySelector('.app-add')).toBeNull();
            expect(captionItems).not.toHaveBeenCalled();
        });

        it('copies words for a reply whose text holds UI, and the text as is without UI', async () => {
            const writeText = vi.fn(() => Promise.resolve());
            vi.stubGlobal('navigator', {...navigator, clipboard: {writeText}});
            const chatModel = createModel({catalog: braceCatalog()}, [
                question(),
                reply('a1', [text('t1', 'Totals:\n\n{{metrics}}'), text('t2', 'Done.')]),
                reply('a2', [text('t3', 'Just **text**.')])
            ]);
            renderList(chatModel);

            const copies = screen.getAllByRole('button', {name: 'Copy'});
            await act(async () => fireEvent.click(copies[1]));
            expect(writeText).toHaveBeenLastCalledWith('Totals:\n\nRevenue is 12.\n\nDone.');
            await act(async () => fireEvent.click(copies[2]));
            expect(writeText).toHaveBeenLastCalledWith('Just **text**.');
        });

        it('copies what getCopyText returns before words for UI', async () => {
            const writeText = vi.fn(() => Promise.resolve());
            vi.stubGlobal('navigator', {...navigator, clipboard: {writeText}});
            const chatModel = createModel({catalog: braceCatalog(), getCopyText: () => 'Mine'}, [
                reply('a1', [text('t1', '{{metrics}}')])
            ]);
            renderList(chatModel);

            await act(async () => fireEvent.click(screen.getByRole('button', {name: 'Copy'})));
            expect(writeText).toHaveBeenCalledWith('Mine');
        });
    });

    it('renders a user message with no text and no files, as stored history may hold one', () => {
        const model = createModel({}, [{id: 'u1', role: 'user', parts: [text('u1-t', '')]}]),
            {container} = renderList(model);

        expect(container.textContent).not.toContain('could not be displayed');
        expect(container.querySelector('.xh-chat-message--user')).toBeTruthy();
    });

    it('stops a busy reply on Escape, and focuses the composer', async () => {
        const chatModel = createModel({transport: hangingTransport()}, []);
        await act(async () => {
            chatModel.sendAsync('Question').catchDefault();
        });
        expect(chatModel.isBusy).toBe(true);
        const stop = vi.spyOn(chatModel, 'stop'),
            focus = vi.spyOn(chatModel.composerModel, 'focus');
        renderList(chatModel);

        fireEvent.keyDown(screen.getAllByRole('article')[0], {key: 'Escape'});
        expect(stop).toHaveBeenCalledOnce();
        expect(focus).toHaveBeenCalledOnce();
    });

    describe('parts', () => {
        it('collapses reasoning by default, and opens it in place', () => {
            const chatModel = createModel({}, [
                question(),
                reply('a1', [
                    {
                        type: 'reasoning',
                        id: 'r1',
                        text: 'Check the limits table.',
                        state: 'done',
                        startedAt: 0,
                        endedAt: 3000
                    },
                    text('t1', 'Answer')
                ])
            ]);
            renderList(chatModel);

            const toggle = screen.getByRole('button', {name: /Thought for 3/});
            expect(toggle.getAttribute('aria-expanded')).toBe('false');
            expect(screen.queryByText('Check the limits table.')).toBeNull();

            fireEvent.click(toggle);
            expect(screen.getByText('Check the limits table.')).toBeTruthy();
        });

        it('names no reasoning time for a reply restored from events with no timestamps', () => {
            const restored = replayChatEvents(
                [
                    {type: 'RUN_STARTED', threadId: 't', runId: 'r'},
                    {type: 'REASONING_START', messageId: 'r1'},
                    {type: 'REASONING_MESSAGE_START', messageId: 'r1', role: 'reasoning'},
                    {type: 'REASONING_MESSAGE_CONTENT', messageId: 'r1', delta: 'Check it.'},
                    {type: 'REASONING_MESSAGE_END', messageId: 'r1'},
                    {type: 'REASONING_END', messageId: 'r1'},
                    ...textEvents('Answer'),
                    {type: 'RUN_FINISHED', threadId: 't', runId: 'r'}
                ],
                {id: 'a1'}
            );
            renderList(createModel({}, [question(), restored]));

            expect(screen.getByRole('button', {name: /Thought process/})).toBeTruthy();
            expect(screen.queryByText(/Thought (briefly|for)/)).toBeNull();
        });

        it('stacks reasoning and tool rows in one process block, ended by text', () => {
            const chatModel = createModel({}, [
                question(),
                reply('a1', [
                    {
                        type: 'reasoning',
                        id: 'r1',
                        text: 'Plan.',
                        state: 'done',
                        startedAt: 0,
                        endedAt: 10
                    },
                    toolCall('c1', 0),
                    text('t1', 'Between'),
                    toolCall('c2', 1)
                ])
            ]);
            const {container} = renderList(chatModel);

            const blocks = container.querySelectorAll('.xh-chat-message__process');
            expect(blocks).toHaveLength(2);
            expect(blocks[0].querySelector('.xh-chat-reasoning')).toBeTruthy();
            expect(blocks[0].querySelector('.xh-chat-tool-call')).toBeTruthy();
        });

        it('shows the first 20 lines of a long code block, with a button for the rest', () => {
            const lines = Array.from({length: 25}, (_, idx) => `line ${idx + 1}`).join('\n'),
                chatModel = createModel({}, [
                    question(),
                    reply('a1', [text('t1', '```sql\n' + lines + '\n```')])
                ]);
            const {container} = renderList(chatModel);

            const code = () => container.querySelector('.xh-chat-code-block__body').textContent;
            expect(code()).toContain('line 20');
            expect(code()).not.toContain('line 21');

            fireEvent.click(screen.getByRole('button', {name: 'Show 5 more lines'}));
            expect(code()).toContain('line 25');
        });

        it('caps a markdown table of more than 100 rows in a card, with Show All', () => {
            const table = (rows: number) =>
                    ['| A |', '|---|', ...Array.from({length: rows}, (_, i) => `| ${i} |`)].join(
                        '\n'
                    ),
                chatModel = createModel({}, [
                    question(),
                    reply('a1', [text('t1', `${table(100)}\n\nThen:\n\n${table(101)}`)])
                ]);
            const {container} = renderList(chatModel);

            const tables = container.querySelectorAll('.xh-chat-markdown table'),
                card = container.querySelector('.xh-chat-markdown__table-card');
            expect(tables[0].closest('.xh-chat-markdown__table-card')).toBeNull();
            expect(card.querySelectorAll('tbody tr')).toHaveLength(100);
            expect(card.querySelector('.xh-chat-ui-frame__footer span').textContent).toBe(
                'Showing 100 of 101 rows'
            );
        });

        it('caps tables at the row limit in ChatKit.defaults', () => {
            const maxRows = ChatKit.defaults.markdownTableMaxRows;
            ChatKit.defaults.markdownTableMaxRows = 12;
            onTestFinished(() => {
                ChatKit.defaults.markdownTableMaxRows = maxRows;
            });
            const table = (rows: number) =>
                    ['| A |', '|---|', ...Array.from({length: rows}, (_, i) => `| ${i} |`)].join(
                        '\n'
                    ),
                chatModel = createModel({}, [
                    question(),
                    reply('a1', [text('t1', `${table(12)}\n\nThen:\n\n${table(40)}`)])
                ]);
            const {container} = renderList(chatModel);

            const tables = container.querySelectorAll('.xh-chat-markdown table'),
                card = container.querySelector('.xh-chat-markdown__table-card'),
                rowCount = (el: Element) => el.querySelectorAll('tbody tr').length,
                footer = () => card.querySelector('.xh-chat-ui-frame__footer span').textContent;
            expect(tables).toHaveLength(2);
            expect(tables[0].closest('.xh-chat-markdown__table-card')).toBeNull();
            expect(rowCount(tables[0])).toBe(12);
            expect(rowCount(card)).toBe(12);
            expect(footer()).toBe('Showing 12 of 40 rows');

            fireEvent.click(screen.getByRole('button', {name: 'Show All'}));
            expect(rowCount(card)).toBe(40);
            expect(footer()).toBe('40 rows');

            fireEvent.click(screen.getByRole('button', {name: 'Show Less'}));
            expect(rowCount(card)).toBe(12);
        });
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

function createModel(config: Partial<ChatModelConfig>, initialMessages: ChatMessageSpec[]) {
    const model = new ChatModel({
        transport: new ScriptedChatTransport(),
        initialMessages,
        ...config
    });
    onTestFinished(() => model.destroy());
    return model;
}

// A transport whose runs wait until stopped, to keep the chat busy.
function hangingTransport(): ChatTransport {
    return {
        // eslint-disable-next-line require-yield
        async *run(request) {
            await new Promise(resolve => request.signal.addEventListener('abort', resolve));
        }
    };
}

function renderList(chatModel: ChatModel, props: Partial<ChatMessageListProps> = {}) {
    return render(
        chatModel
            ? chatMessageList({model: chatModel, ...props})
            : appContext({children: chatMessageList(props)})
    );
}

class AppStandInModel extends HoistModel {}

// A Hoist app always renders inside the context of its models. Show a plain host in one too, as
// an app does, with no ChatModel in it.
const appContext = hoistCmp.factory({
    displayName: 'TestAppContext',
    model: creates(AppStandInModel),
    render: ({children}) => fragment(children)
});

function header(container: HTMLElement): HTMLElement {
    return container.querySelector('.xh-chat-message--assistant .xh-chat-message__header');
}

function question(id: string = 'u1'): ChatMessageSpec {
    return {id, role: 'user', parts: [text(`${id}-t`, 'What is the limit?')]};
}

function reply(
    id: string,
    parts: ChatPart[],
    rest: Partial<ChatMessageSpec> = {}
): ChatMessageSpec {
    return {id, role: 'assistant', parts, ...rest};
}

function failedReply({
    id = 'a1',
    parts = [],
    error = 'Model request timed out.',
    errorCode = null,
    metadata = {}
}: {
    id?: string;
    parts?: ChatPart[];
    error?: string;
    errorCode?: string;
    metadata?: PlainObject;
}): ChatMessageSpec {
    return {
        id,
        role: 'assistant',
        parts,
        status: 'error',
        error,
        metadata: errorCode ? {...metadata, errorCode} : metadata
    };
}

function text(id: string, content: string): ChatPart {
    return {type: 'text', id, text: content, state: 'done', step: 0};
}

function toolCall(id: string, step: number): ChatPart {
    return {
        type: 'toolCall',
        id,
        toolName: 'run_sql',
        state: 'output-available',
        step,
        inputText: '{}',
        input: {},
        output: 'ok',
        errorText: null
    };
}

const METRICS: ChatUiComponentSpec = {
    name: 'metrics',
    description: 'KPI tiles.',
    props: {type: 'object', properties: {}},
    render: () => span({className: 'test-metrics', children: 'Revenue tile'}),
    result: () => 'Revenue is 12.'
};

/** A catalog of tags, whose answer renderer draws each answer's caption items. */
function tagCatalog(captionItems: ChatUiAnswerRenderer['captionItems']): ChatUiCatalog {
    return new ChatUiCatalog({
        components: [METRICS],
        answers: {
            documentTool: (_, tool) => tool,
            renderDocument: (catalog, document, context) =>
                catalog.renderComponent(
                    METRICS,
                    {id: document.root, ...document.elements[document.root]},
                    context,
                    {children: [], slots: {}}
                ),
            captionItems
        }
    });
}

/** A catalog of OpenUI Lang, whose answer renderer draws each answer's caption items. */
function openUiCatalog(captionItems: ChatUiAnswerRenderer['captionItems']): ChatUiCatalog {
    return new ChatUiCatalog({
        components: [chatUiStackSpec(), {...METRICS, name: 'metrics'}],
        textFormats: [openUiLangFormat({root: 'stack'})],
        modes: ['openui'],
        answers: {
            documentTool: (_, tool) => tool,
            renderDocument: () => span({className: 'test-answer', children: 'Answer'}),
            captionItems
        }
    });
}

/**
 * A catalog whose brace format reads `{{metrics}}` as a document, by default of one metrics
 * element. Given `captionItems`, its answer renderer draws them.
 */
function braceCatalog(
    captionItems: ChatUiAnswerRenderer['captionItems'] = null,
    document: ChatUiDocument = {root: 'm', elements: {m: {component: 'metrics', props: {}}}}
): ChatUiCatalog {
    const braceFormat: ChatUiTextFormat = {
        name: 'brace',
        parse: text =>
            text
                .split(/(\{\{metrics\}\})/)
                .filter(it => it)
                .map(it =>
                    it === '{{metrics}}'
                        ? {
                              type: 'document',
                              document,
                              isPartial: false,
                              source: it
                          }
                        : {type: 'markdown', text: it}
                ),
        toPrompt: () => 'Write {{metrics}}.'
    };
    return new ChatUiCatalog({
        components: [METRICS],
        textFormats: [braceFormat],
        modes: ['brace'],
        answers: captionItems
            ? {
                  documentTool: (_, tool) => tool,
                  renderDocument: () => span({className: 'test-answer', children: 'Answer'}),
                  captionItems
              }
            : null
    });
}
