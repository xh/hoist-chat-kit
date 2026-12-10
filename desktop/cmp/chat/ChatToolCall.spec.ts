import {act, cleanup, fireEvent, render, screen} from '@testing-library/react';
import {fragment, span} from '@xh/hoist/cmp/layout';
import {creates, hoistCmp, HoistModel} from '@xh/hoist/core';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {observable, runInAction} from '@xh/hoist/mobx';
import {beforeAll, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
    ChatKit,
    ChatMessage,
    type ChatMessageSpec,
    ChatModel,
    type ChatModelConfig,
    type ChatToolCallPart
} from '../../../core';
import {ScriptedChatTransport} from '../../../transport';
import {chatMessageList} from './ChatMessageList';
import {chatToolCall} from './ChatToolCall';

/**
 * The approval a tool call waits for. Users rely on Allow and Deny saying what happens, on a
 * reason reaching the agent with either decision, and on a request never taking the keyboard
 * from someone typing. No key ever allows a call by itself.
 */
describe('ChatToolCall approval', () => {
    beforeAll(() => initTestAppAsync());

    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', NoopResizeObserver);
        Element.prototype.scrollTo ??= () => {};
    });

    it('offers Allow first, then Deny, with an optional reason sent with either', () => {
        const chatModel = createChat();
        renderList(chatModel);

        const bar = document.querySelector('.xh-chat-tool-call__approval-bar'),
            labels = Array.from(bar.querySelectorAll('button')).map(it => it.textContent);
        expect(labels).toEqual(['Allow', 'Deny']);
        expect(document.querySelector('.xh-chat-tool-call--attention')).toBeTruthy();

        fireEvent.click(screen.getByRole('button', {name: 'Allow'}));
        expect(chatModel.approveToolCallAsync).toHaveBeenCalledWith('c1', undefined);

        typeReason('Only Ops clears the log');
        fireEvent.click(screen.getByRole('button', {name: 'Deny'}));
        expect(chatModel.denyToolCallAsync).toHaveBeenCalledWith('c1', 'Only Ops clears the log');

        typeReason('  Checked the rows  ');
        fireEvent.click(screen.getByRole('button', {name: 'Allow'}));
        expect(chatModel.approveToolCallAsync).toHaveBeenLastCalledWith('c1', 'Checked the rows');
    });

    it('offers to allow a tool that opts in for the rest of the conversation', () => {
        const chatModel = createChat({
            tools: [
                {
                    name: 'insert_rows',
                    execute: () => 'ok',
                    needsApproval: true,
                    canAllowForConversation: true
                }
            ]
        });
        renderList(chatModel);

        const bar = document.querySelector('.xh-chat-tool-call__approval-bar'),
            labels = Array.from(bar.querySelectorAll('button')).map(it => it.textContent);
        expect(labels).toEqual(['Allow', 'Allow for this conversation', 'Deny']);

        typeReason('Fine for today');
        fireEvent.click(screen.getByRole('button', {name: 'Allow for this conversation'}));
        expect(chatModel.approveToolCallAsync).toHaveBeenCalledWith('c1', 'Fine for today', {
            forConversation: true
        });
    });

    it('decides nothing on Enter in the reason, nor on any shortcut', () => {
        const chatModel = createChat();
        renderList(chatModel);

        const reason = screen.getByRole('textbox', {name: 'Reason, sent to the agent'});
        fireEvent.keyDown(reason, {key: 'Enter'});

        const log = screen.getByRole('log');
        for (const combo of Object.values(ChatKit.defaults.shortcuts)) {
            if (combo) fireEvent.keyDown(log, keyEventFor(combo));
        }
        fireEvent.keyDown(log, {key: 'Enter'});

        expect(chatModel.approveToolCallAsync).not.toHaveBeenCalled();
        expect(chatModel.denyToolCallAsync).not.toHaveBeenCalled();
    });

    it('takes focus to Allow only from the conversation, with the composer empty', () => {
        const chatModel = createChat({}, []);
        renderList(chatModel);
        const log = screen.getByRole('log');
        log.tabIndex = -1;
        log.focus();

        act(() =>
            runInAction(() => {
                chatModel.messages = [new ChatMessage(approvalReply())];
            })
        );
        expect(document.activeElement).toBe(screen.getByRole('button', {name: 'Allow'}));
    });

    it('leaves focus alone while the user types in the composer', () => {
        const chatModel = createChat();
        runInAction(() => {
            chatModel.composerModel.text = 'Half a question';
        });
        const outside = document.createElement('input');
        document.body.appendChild(outside);
        outside.focus();

        renderList(chatModel);

        expect(document.activeElement).toBe(outside);
        outside.remove();
    });
});

/**
 * The display modes a tool can choose besides the default row (D23). Apps rely on an answer tool
 * showing its result as the answer, and on a hidden tool staying out of sight unless it needs the
 * user.
 */
describe('ChatToolCall display modes', () => {
    beforeAll(() => initTestAppAsync());

    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', NoopResizeObserver);
        Element.prototype.scrollTo ??= () => {};
    });

    it('opens a cancelled call to a muted Cancelled section, not a red Error', () => {
        const chatModel = createChat({}, [
            reply(
                toolCall('lookup_rows', {
                    state: 'output-error',
                    output: null,
                    errorText: 'Stopped by the user.',
                    cancelled: true
                })
            )
        ]);
        renderList(chatModel);

        fireEvent.click(document.querySelector('.xh-chat-tool-call__header'));

        const labels = Array.from(
            document.querySelectorAll('.xh-chat-tool-call__section-label')
        ).map(it => it.textContent);
        expect(labels).toContain('Cancelled');
        expect(labels).not.toContain('Error');
        expect(document.querySelector('.xh-chat-tool-call__error')).toBeNull();
        expect(document.querySelector('.xh-chat-tool-call__denied').textContent).toBe(
            'Stopped by the user.'
        );
    });

    it("puts the title and the tool's name in the title's tooltip", () => {
        const chatModel = createChat({}, [reply(toolCall('lookup_rows'))]);
        renderList(chatModel);

        const title = document.querySelector('.xh-chat-tool-call__title');
        expect(title.textContent).toBe('Lookup rows');
        expect(title.getAttribute('title')).toBe('Lookup rows (lookup_rows)');
    });

    it("says Running for a call the backend runs, and Pending for a browser tool's", () => {
        // The row alone: a loaded message settles an open call, so the model cannot hold one.
        const pending = toolCall('lookup_rows', {state: 'input-available', output: null}),
            renderRow = (chatModel: ChatModel) =>
                render(
                    appContext({
                        children: chatToolCall({
                            part: pending,
                            context: {chatModel, host: chatModel, messageId: 'a1'}
                        })
                    })
                ),
            text = () => document.querySelector('.xh-chat-tool-call').textContent;

        renderRow(createChat({}, []));
        expect(text()).toContain('Running');
        expect(text()).not.toContain('Pending');
        cleanup();

        renderRow(createChat({tools: [{name: 'lookup_rows', execute: () => 'rows'}]}, []));
        expect(text()).toContain('Pending');
        cleanup();

        // A call a paused run left open waits with the run.
        pending.awaitsResume = true;
        renderRow(createChat({}, []));
        expect(text()).toContain('Pending');
    });

    it('says a group the user stopped was cancelled, not done', () => {
        const stopped = (id: string) =>
            toolCall('lookup_rows', {
                id,
                state: 'output-error',
                output: null,
                errorText: 'Stopped by the user.',
                cancelled: true
            });
        renderList(
            createChat({}, [
                {
                    id: 'a1',
                    role: 'assistant',
                    status: 'complete',
                    parts: [stopped('c1'), stopped('c2')]
                }
            ])
        );

        const header = document.querySelector('.xh-chat-tool-call-group__header');
        expect(header.textContent).toContain('2 cancelled');
        expect(header.textContent).not.toContain('denied');
        expect(header.querySelector('.xh-chat-tool-call__glyph--success')).toBeNull();
        expect(header.querySelector('.xh-chat-tool-call__glyph--denied')).toBeTruthy();
    });

    it('shows the open calls of a reply left running as not finished, with no spinner', () => {
        // A lone call in its step shows as a card, and two in the next as a group.
        const open = (id: string, step: number) =>
            toolCall('lookup_rows', {id, step, state: 'input-available', output: null});
        renderList(
            createChat({}, [
                {
                    id: 'a1',
                    role: 'assistant',
                    status: 'aborted',
                    metadata: {detached: true},
                    parts: [open('c1', 0), open('c2', 1), open('c3', 1)]
                }
            ])
        );

        const card = document.querySelector('.xh-chat-tool-call'),
            group = document.querySelector('.xh-chat-tool-call-group__header');
        expect(card.classList).toContain('xh-chat-tool-call--unfinished');
        expect(card.textContent).toContain('Not finished yet');
        expect(group.textContent).toContain('Using 2 tools');
        expect(group.textContent).toContain('Not finished yet');
        expect(group.querySelector('.xh-chat-tool-call__glyph--unfinished')).toBeTruthy();
        expect(document.querySelector('.xh-chat-spinner')).toBeNull();
    });

    it('shows an open inline call of a reply left running as not finished, with no approval', () => {
        renderList(
            createChat({tools: [{name: 'chart', display: 'inline', needsApproval: true}]}, [
                {
                    id: 'a1',
                    role: 'assistant',
                    status: 'aborted',
                    metadata: {detached: true},
                    parts: [
                        toolCall('chart', {id: 'c1', state: 'input-streaming', output: null}),
                        toolCall('chart', {id: 'c2', state: 'approval-requested', output: null})
                    ]
                }
            ])
        );

        const captions = Array.from(
            document.querySelectorAll('.xh-chat-tool-call__caption-status--unfinished')
        );
        expect(captions.map(it => it.textContent)).toEqual([
            'Not finished yet',
            'Not finished yet'
        ]);
        expect(document.querySelector('.xh-chat-spinner')).toBeNull();
        expect(document.querySelector('.xh-chat-tool-call__approval-bar')).toBeNull();
    });

    it('shows the output of an inline tool with no renderer, as markdown, with no row', () => {
        const chatModel = createChat({tools: [{name: 'final_answer', display: 'inline'}]}, [
            reply(toolCall('final_answer', {output: 'HY Credit is **over** its limit.'}))
        ]);
        const {container} = renderList(chatModel);

        const output = container.querySelector('.xh-chat-tool-call__output');
        expect(output.textContent).toBe('HY Credit is over its limit.');
        expect(output.querySelector('strong')).toBeTruthy();
        expect(container.querySelector('.xh-chat-tool-call__header')).toBeNull();
    });

    it('shows the JSON output of an inline tool with no renderer, once it has one', () => {
        const tools = [{name: 'lookup', display: 'inline' as const}],
            running = createChat({tools}, [
                reply(toolCall('lookup', {state: 'input-available', output: undefined}))
            ]),
            {container, unmount} = renderList(running);
        expect(container.querySelector('.xh-chat-tool-call__output')).toBeNull();
        unmount();

        const done = createChat({tools}, [reply(toolCall('lookup', {output: {limit: 75}}))]);
        expect(
            renderList(done).container.querySelector('.xh-chat-tool-call__output').textContent
        ).toContain('limit');
    });

    it("draws the spec's caption items before View input, in the quiet row, as the chat changes", () => {
        const label = observable.box('Add'),
            captionItems = vi.fn(() => [
                span({key: 'add', className: 'app-add', children: label.get()})
            ]),
            tools = [{name: 'chart', display: 'inline' as const, captionItems}],
            {container} = renderList(
                createChat({tools}, [reply(toolCall('chart', {input: {kind: 'bar'}}))])
            ),
            caption = container.querySelector('.xh-chat-tool-call__caption');

        expect(caption.classList).toContain('xh-chat-tool-call__caption--quiet');
        expect(Array.from(caption.children).map(it => it.className)).toEqual([
            'app-add',
            expect.stringContaining('xh-chat-tool-call__input-toggle')
        ]);
        expect(captionItems).toHaveBeenCalledWith(
            expect.objectContaining({id: 'c1', toolName: 'chart'}),
            expect.objectContaining({messageId: 'a1'})
        );

        act(() => runInAction(() => label.set('Added')));
        expect(caption.querySelector('.app-add').textContent).toBe('Added');
    });

    it('draws no caption row under an inline call with nothing to show in it', () => {
        const tools = [{name: 'chart', display: 'inline' as const}],
            caption = (input: Record<string, unknown>) => {
                const {container, unmount} = renderList(
                    createChat({tools}, [reply(toolCall('chart', {input}))])
                );
                onTestFinished(unmount);
                return container.querySelector('.xh-chat-tool-call__caption');
            };

        expect(caption({})).toBeNull();
        expect(caption({kind: 'bar'}).classList).toContain('xh-chat-tool-call__caption--quiet');
    });

    it('draws the caption row for caption items alone', () => {
        const tools = [
                {name: 'chart', display: 'inline' as const, captionItems: () => [span('Add')]}
            ],
            {container} = renderList(createChat({tools}, [reply(toolCall('chart', {input: {}}))]));

        expect(container.querySelector('.xh-chat-tool-call__caption').textContent).toBe('Add');
    });

    it.each<[string, Partial<ChatToolCallPart>]>([
        ['streams its input', {state: 'input-streaming', output: null}],
        ['waits for approval', {state: 'approval-requested', output: null}],
        ['fails', {state: 'output-error', output: null, errorText: 'Bad input.'}],
        ['is denied', {state: 'output-denied', output: null, errorText: 'No.'}],
        [
            'is stopped',
            {state: 'output-error', output: null, errorText: 'Stopped.', cancelled: true}
        ]
    ])('draws no caption items under a call that %s', (_, rest) => {
        const captionItems = vi.fn(() => [
                span({key: 'add', className: 'app-add', children: 'Add'})
            ]),
            tools = [{name: 'chart', display: 'inline' as const, preview: true, captionItems}],
            {container} = renderList(
                createChat({tools}, [reply(toolCall('chart', {input: {kind: 'bar'}, ...rest}))])
            );

        expect(container.querySelector('.xh-chat-tool-call__caption')).not.toBeNull();
        expect(container.querySelector('.app-add')).toBeNull();
        expect(captionItems).not.toHaveBeenCalled();
    });

    it('shows nothing for a hidden tool, until a call waits for approval', () => {
        const tools = [
                {name: 'log_event', display: 'hidden' as const},
                {name: 'insert_rows', display: 'hidden' as const}
            ],
            {container, unmount} = renderList(createChat({tools}, [reply(toolCall('log_event'))]));
        expect(container.querySelector('.xh-chat-tool-call')).toBeNull();
        unmount();

        renderList(createChat({tools}));
        expect(screen.getByRole('button', {name: 'Allow'})).toBeTruthy();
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

class AppStandInModel extends HoistModel {}

const appContext = hoistCmp.factory({
    displayName: 'TestAppContext',
    model: creates(AppStandInModel),
    render: ({children}) => fragment(children)
});

function approvalCall(): ChatToolCallPart {
    return {
        type: 'toolCall',
        id: 'c1',
        toolName: 'insert_rows',
        state: 'approval-requested',
        step: 0,
        inputText: '{"table":"risk_notes"}',
        input: {table: 'risk_notes'},
        output: null,
        errorText: null
    };
}

function toolCall(toolName: string, rest: Partial<ChatToolCallPart> = {}): ChatToolCallPart {
    return {
        type: 'toolCall',
        id: 'c1',
        toolName,
        state: 'output-available',
        step: 0,
        inputText: '{}',
        input: {},
        output: 'ok',
        errorText: null,
        ...rest
    };
}

function reply(part: ChatToolCallPart): ChatMessageSpec {
    return {id: 'a1', role: 'assistant', status: 'complete', parts: [part]};
}

function approvalReply(): ChatMessageSpec {
    return {id: 'a1', role: 'assistant', status: 'paused', parts: [approvalCall()]};
}

// A chat whose decisions on calls are spied on, and decide nothing.
function createChat(
    config: Partial<ChatModelConfig> = {},
    initialMessages: ChatMessageSpec[] = [approvalReply()]
): ChatModel {
    const chatModel = new ChatModel({
        transport: new ScriptedChatTransport(),
        initialMessages,
        ...config
    });
    onTestFinished(() => chatModel.destroy());
    vi.spyOn(chatModel, 'approveToolCallAsync').mockResolvedValue();
    vi.spyOn(chatModel, 'denyToolCallAsync').mockResolvedValue();
    return chatModel;
}

function renderList(chatModel: ChatModel) {
    return render(appContext({children: chatMessageList({model: chatModel})}));
}

function typeReason(value: string) {
    fireEvent.change(screen.getByRole('textbox', {name: 'Reason, sent to the agent'}), {
        target: {value}
    });
}

// A keydown for a combo such as `mod+shift+o`, as a user's keyboard sends it.
function keyEventFor(combo: string): KeyboardEventInit {
    const parts = combo.split('+'),
        key = parts.pop();
    return {
        key: key.length === 1 ? key : key.toUpperCase(),
        ctrlKey: parts.includes('mod') || parts.includes('ctrl'),
        shiftKey: parts.includes('shift'),
        altKey: parts.includes('alt')
    };
}
