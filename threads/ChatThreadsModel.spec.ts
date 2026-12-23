import {find} from 'lodash';
import {XH} from '@xh/hoist/core';
import {observable, runInAction} from '@xh/hoist/mobx';
import {wait} from '@xh/hoist/promise';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {beforeAll, describe, expect, it, onTestFinished, vi} from 'vitest';
import {ChatModel, type ChatModelConfig, ChatRunError} from '../core';
import {
    type ChatEvent,
    type ChatRunRequest,
    errorEvents,
    ScriptedChatTransport,
    scriptedDelay,
    type ScriptedRequestContext,
    type ScriptedResponse,
    textEvents,
    toolCallEvents
} from '../transport';
import {type ChatThreadsConfig, ChatThreadsModel} from './ChatThreadsModel';
import {type LocalChatThread, LocalChatThreadStore} from '../test/support/LocalChatThreadStore';
import {DUE_RELOADS} from './impl/RunWatch';

/**
 * The thread layer's contract. Apps rely on it to keep each conversation's state in its own chat,
 * to run turns in the background, and to apply every async result - list, history or run - only
 * where it still belongs. The concurrency rules of the server-mode spec (section 3.3) each have a
 * test here. They guard the races that each enterprise app hit when it built a thread sidebar by
 * hand.
 */
describe('ChatThreadsModel', () => {
    beforeAll(async () => {
        await initTestAppAsync();
    });

    describe('thread list', () => {
        it('lists the threads from the store, most recent first, with the actions it has', async () => {
            const {model} = setup();

            await model.loadAsync();

            expect(ids(model.threads)).toEqual(['t1', 't2', 't3']);
            expect(model).toMatchObject({canRename: true, canDelete: true});
        });

        it('hides the actions the store lacks', async () => {
            const {model} = setup({
                store: new LocalChatThreadStore({omit: ['renameThreadAsync']})
            });

            expect(model).toMatchObject({canRename: false, canDelete: true});
            await expect(model.renameThreadAsync('t1', 'New')).rejects.toThrow('cannot rename');
        });

        it('searches on the server, debounced, and drops results for an older search', async () => {
            vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'Date']});
            const {model, store} = setup();
            await model.loadAsync();

            store.hold('listThreadsAsync');
            model.search = 'bud';
            await vi.advanceTimersByTimeAsync(300);
            model.search = '  trav ';
            await vi.advanceTimersByTimeAsync(300);

            const [budget, travel] = store.heldCalls('listThreadsAsync');
            expect([budget.args[0].search, travel.args[0].search]).toEqual(['bud', 'trav']);
            travel.release();
            budget.release();
            await vi.advanceTimersByTimeAsync(0);

            expect(ids(model.threads)).toEqual(['t2']);
        });

        it('keeps its threads, and shows and reports no error, when an auto-refresh fails', async () => {
            const handleException = spyHandleException(),
                {model, store} = setup({statusRefreshMs: null});
            await model.loadAsync();

            store.failNext('listThreadsAsync');
            await model.autoRefreshAsync();

            expect(ids(model.threads)).toEqual(['t1', 't2', 't3']);
            expect(model.listError).toBeNull();
            expect(handleException).not.toHaveBeenCalled();
        });

        it('keeps its threads, and reports the error, when a list fails', async () => {
            const handleException = spyHandleException(),
                {model, store} = setup();
            await model.loadAsync();

            store.failNext('listThreadsAsync');
            await model.refreshAsync();

            expect(ids(model.threads)).toEqual(['t1', 't2', 't3']);
            expect(model.listError.message).toBe('listThreadsAsync failed.');
            expect(handleException).toHaveBeenCalledWith(model.listError, {showAlert: false});
        });
    });

    describe('concurrency rules', () => {
        it('1. applies a list only if no newer list has applied', async () => {
            const {model, store} = setup();
            store.hold('listThreadsAsync');

            const first = model.loadAsync();
            store.saveThread({id: 't4', title: 'Fresh'});
            const second = model.refreshAsync();
            const [older, newer] = store.heldCalls('listThreadsAsync');
            newer.release();
            await second;
            older.release();
            await first;

            expect(ids(model.threads)).toEqual(['t4', 't1', 't2', 't3']);
        });

        it('1. lays pending renames and deletes over a list, by id', async () => {
            const {model, store} = setup();
            await model.loadAsync();
            store.hold('renameThreadAsync');
            store.hold('deleteThreadsAsync');

            const renamed = model.renameThreadAsync('t1', 'Renamed'),
                deleted = model.deleteThreadsAsync(['t2']);
            await model.refreshAsync();

            expect(model.threads.map(it => it.title)).toEqual(['Renamed', 'Q3 forecast']);
            store.heldCalls().forEach(it => it.release());
            await Promise.all([renamed, deleted]);
            await model.refreshAsync();
            expect(model.threads.map(it => it.title)).toEqual(['Renamed', 'Q3 forecast']);
        });

        it('1. keeps a deleted thread out of a list requested before the delete ended', async () => {
            const {model, store} = setup();
            await model.loadAsync();
            store.hold('listThreadsAsync');

            const staleList = model.refreshAsync();
            await model.deleteThreadsAsync(['t2']);
            store.heldCalls('listThreadsAsync')[0].release();
            await staleList;

            expect(ids(model.threads)).toEqual(['t1', 't3']);
        });

        it('2. discards a history load for a thread the user has left, and only logs its failure', async () => {
            const handleException = spyHandleException(),
                {model, store} = setup();
            store.hold('loadMessagesAsync');

            const leftLoad = model.selectThreadAsync('t1'),
                currentLoad = model.selectThreadAsync('t2');
            const [left, current] = store.heldCalls('loadMessagesAsync');
            current.release();
            await currentLoad;
            left.fail(new Error('Thread t1 failed'));
            await leftLoad;

            expect(model.selectedThreadId).toBe('t2');
            expect(texts(model.chatModel)).toEqual(['Plan a trip', 'Where to?']);
            expect(model.loadError).toBeNull();
            expect(model.chatModel.sendBlockedReason).toBeNull();
            expect(handleException).not.toHaveBeenCalled();
        });

        it("3. never shows the old thread's messages in a new thread opened during a load", async () => {
            const {model, store} = setup();
            store.hold('loadMessagesAsync');

            const load = model.selectThreadAsync('t1'),
                chatModel = model.newThread();
            store.heldCalls('loadMessagesAsync')[0].release();
            await load;

            expect(model.chatModel).toBe(chatModel);
            expect(chatModel.isEmpty).toBe(true);
            expect(chatModel.threadId).not.toBe('t1');
        });

        it("4. applies each run's events only to that run's chat", async () => {
            const turns = new TurnGates(),
                {model, transport} = setup({respond: turns.respond}),
                first = model.newThread();
            const firstDone = first.sendAsync('First question');
            const second = model.newThread(),
                secondDone = second.sendAsync('Second question');

            turns.open(second.threadId);
            await secondDone;
            turns.open(first.threadId);
            await firstDone;

            expect(texts(first)).toEqual(['First question', `Reply in ${first.threadId}`]);
            expect(texts(second)).toEqual(['Second question', `Reply in ${second.threadId}`]);
            expect(transport.requests.map(it => it.threadId)).toEqual([
                first.threadId,
                second.threadId
            ]);
        });

        it('5. keeps drafts and run options in their own thread', async () => {
            const {model} = setup();
            await model.selectThreadAsync('t1');
            const first = model.chatModel;
            first.composerModel.text = 'Draft for the first';
            first.runOptions = {scope: ['doc-1']};

            await model.selectThreadAsync('t2');
            const second = model.chatModel;
            expect(second.composerModel.text).toBe('');
            expect(second.runOptions).not.toEqual({scope: ['doc-1']});
            expect(first.isDestroyed).toBe(true);

            await model.selectThreadAsync('t1');
            expect(model.chatModel.composerModel.text).toBe('Draft for the first');
            expect(model.chatModel.runOptions).toEqual({scope: ['doc-1']});
        });

        it('6. marks a thread the store reports missing as not found, with no error', async () => {
            const {model} = setup();

            await model.selectThreadAsync('missing');

            expect(model.isThreadNotFound).toBe(true);
            expect(model.chatModel.isEmpty).toBe(true);
            expect(model.loadError).toBeNull();

            model.newThread();
            expect(model.isThreadNotFound).toBe(false);
        });

        it('6. blocks sends in a thread the store reports missing, even one with a greeting', async () => {
            const {model, transport} = setup({
                chat: {initialMessages: [{role: 'assistant', content: 'Ask me anything.'}]}
            });
            await model.selectThreadAsync('missing');

            expect(model.chatModel.sendBlockedReason).toBe(
                'This conversation does not exist. Start a new chat.'
            );
            await model.chatModel.sendAsync('Hello');
            expect(transport.requests).toEqual([]);
        });

        it('6. opens a thread whose history is an empty page as an empty thread', async () => {
            const {model} = setup({
                store: new LocalChatThreadStore({threads: [{id: 'blank', title: 'Blank'}]})
            });

            await model.selectThreadAsync('blank');

            expect(model.isThreadNotFound).toBe(false);
            expect(model.chatModel.isEmpty).toBe(true);
            expect(model.loadError).toBeNull();
        });

        it('6. blocks sends only in a thread that failed to load, until it reloads', async () => {
            spyHandleException();
            const turns = new TurnGates(),
                {model, store} = setup({respond: turns.respond}),
                running = model.newThread(),
                done = running.sendAsync('Keep going');
            store.failNext('loadMessagesAsync', new Error('Server error'));

            await model.selectThreadAsync('t1');
            expect(model.loadError.message).toBe('Server error');
            expect(model.chatModel.sendBlockedReason).toBe(
                'The conversation did not load. Reload it to continue.'
            );
            expect(running.sendBlockedReason).toBeNull();

            await model.reloadThreadAsync();
            expect(model.loadError).toBeNull();
            expect(model.chatModel.sendBlockedReason).toBeNull();
            expect(texts(model.chatModel)).toEqual(['Hi', 'Hello! How can I help?']);
            turns.open(running.threadId);
            await done;
        });

        it('7. fails a turn that ends with no content', async () => {
            const {model} = setup({respond: () => []}),
                chatModel = model.newThread();

            await chatModel.sendAsync('Hello?');

            expect(chatModel.status).toBe('error');
            expect(chatModel.lastError).toBeInstanceOf(ChatRunError);
            expect(chatModel.lastError).toMatchObject({code: 'empty-response'});
        });
    });

    describe('open chats', () => {
        it('loads a selected thread, and closes the chat it leaves', async () => {
            const {model} = setup();

            await model.selectThreadAsync('t1');
            const first = model.chatModel;
            expect(texts(first)).toEqual(['Hi', 'Hello! How can I help?']);
            expect(first.threadId).toBe('t1');

            await model.selectThreadAsync('t2');
            expect(first.isDestroyed).toBe(true);
        });

        it('keeps a chat while its turn runs, and closes it when the turn ends', async () => {
            const turns = new TurnGates(),
                {model} = setup({respond: turns.respond}),
                chatModel = model.newThread(),
                done = chatModel.sendAsync('Long question');

            await model.selectThreadAsync('t1');
            expect(chatModel.isDestroyed).toBe(false);
            expect(model.runningThreadIds).toEqual([chatModel.threadId]);
            expect(model.threads[0]).toMatchObject({
                id: chatModel.threadId,
                title: 'Long question'
            });

            turns.open(chatModel.threadId);
            await done;
            expect(chatModel.isDestroyed).toBe(true);
            expect(model.runningThreadIds).toEqual([]);
        });

        it('marks a thread whose turn finished in the background until it is selected', async () => {
            const turns = new TurnGates(),
                {model} = setup({respond: turns.respond}),
                chatModel = model.newThread(),
                {threadId} = chatModel,
                done = chatModel.sendAsync('Long question');

            await model.selectThreadAsync('t1');
            turns.open(threadId);
            await done;
            expect(model.finishedAwayThreadIds).toEqual([threadId]);

            await model.selectThreadAsync(threadId);
            await wait();
            expect(model.finishedAwayThreadIds).toEqual([]);
        });

        it('calls onTurnComplete of a background turn before it closes the idle chat', async () => {
            const turns = new TurnGates(),
                savedOpen = vi.fn(),
                {model} = setup({
                    respond: turns.respond,
                    chat: {onTurnComplete: () => savedOpen(!chatModel.isDestroyed)}
                }),
                chatModel = model.newThread(),
                done = chatModel.sendAsync('Long question');

            await model.selectThreadAsync('t1');
            turns.open(chatModel.threadId);
            await done;

            expect(savedOpen).toHaveBeenCalledExactlyOnceWith(true);
            expect(chatModel.isDestroyed).toBe(true);
        });

        it('does not mark a thread whose turn finished while it was selected', async () => {
            const {model} = setup(),
                chatModel = model.newThread();

            await chatModel.sendAsync('Hello');

            expect(model.finishedAwayThreadIds).toEqual([]);
        });

        it('marks a thread whose background turn failed as ended early, until it is selected', async () => {
            spyHandleException();
            const turns = new TurnGates(() => errorEvents('The model is overloaded.')),
                {model} = setup({respond: turns.respond}),
                chatModel = model.newThread(),
                {threadId} = chatModel,
                done = chatModel.sendAsync('Long question');

            await model.selectThreadAsync('t1');
            turns.open(threadId);
            await done;
            expect(model.endedEarlyThreads[threadId]).toEqual({
                runEnd: 'failed',
                reason: 'The model is overloaded.'
            });
            expect(model.finishedAwayThreadIds).toEqual([]);

            await model.selectThreadAsync(threadId);
            await wait();
            expect(model.endedEarlyThreads[threadId]).toBeUndefined();
        });

        it('keeps the chat of a background turn that ended early until the user has seen it', async () => {
            spyHandleException();
            const turns = new TurnGates(() => errorEvents('The model is overloaded.')),
                {model} = setup({respond: turns.respond}),
                chatModel = model.newThread(),
                {threadId} = chatModel,
                done = chatModel.sendAsync('Long question');

            await model.selectThreadAsync('t1');
            turns.open(threadId);
            await done;
            expect(chatModel.isDestroyed).toBe(false);

            // Opening it shows the failed turn, with no reload that a backend might answer
            // without it. A moment's look counts as seen.
            await model.selectThreadAsync(threadId);
            expect(model.chatModel).toBe(chatModel);
            expect(chatModel.lastMessage.status).toBe('error');
            await wait();

            await model.selectThreadAsync('t1');
            expect(chatModel.isDestroyed).toBe(true);
        });

        it('marks a background turn that the server interrupted or cancelled as interrupted', async () => {
            spyHandleException();
            const codes: Record<string, string> = {},
                turns = new TurnGates(id => errorEvents('Stopped by the server.', codes[id])),
                {model} = setup({respond: turns.respond}),
                interrupted = model.newThread(),
                interruptedDone = interrupted.sendAsync('One'),
                cancelled = model.newThread(),
                cancelledDone = cancelled.sendAsync('Two');
            codes[interrupted.threadId] = 'interrupted';
            codes[cancelled.threadId] = 'cancelled';

            await model.selectThreadAsync('t1');
            turns.open(interrupted.threadId);
            turns.open(cancelled.threadId);
            await Promise.all([interruptedDone, cancelledDone]);

            expect(model.endedEarlyThreads[interrupted.threadId].runEnd).toBe('interrupted');
            expect(model.endedEarlyThreads[cancelled.threadId].runEnd).toBe('interrupted');
        });

        it('does not mark a thread whose turn failed while it was selected', async () => {
            spyHandleException();
            const {model} = setup({respond: () => errorEvents('The model is overloaded.')}),
                chatModel = model.newThread();

            await chatModel.sendAsync('Hello');

            expect(chatModel.status).toBe('error');
            expect(model.endedEarlyThreads).toEqual({});
        });

        it("keeps the store's mark while a hidden selection holds the thread", async () => {
            const {model} = setup({
                store: new LocalChatThreadStore({
                    threads: [{id: 'cut', lastRunEnd: 'failed', lastRunReason: 'Timed out.'}]
                })
            });
            await model.loadAsync();
            model.isChatShown = false;

            await model.selectThreadAsync('cut');
            expect(model.endedEarlyThreads.cut).toEqual({runEnd: 'failed', reason: 'Timed out.'});

            model.isChatShown = true;
            await wait();
            expect(model.endedEarlyThreads).toEqual({});
        });

        it("falls back to the store's lastRunEnd for a thread with no open chat", async () => {
            const {model} = setup({
                store: new LocalChatThreadStore({
                    threads: [
                        {id: 'cut', lastRunEnd: 'interrupted', lastRunReason: 'Server restarted.'},
                        {id: 'done', lastRunEnd: 'complete'}
                    ]
                })
            });
            await model.loadAsync();
            expect(model.endedEarlyThreads).toEqual({
                cut: {runEnd: 'interrupted', reason: 'Server restarted.'}
            });

            await model.selectThreadAsync('cut');
            expect(model.endedEarlyThreads).toEqual({});
        });

        it('does not mark a thread again after the user leaves it', async () => {
            spyHandleException();
            const store = new LocalChatThreadStore({
                    threads: [
                        {id: 'cut', lastRunEnd: 'interrupted', lastActivityAt: Date.now() - 1000},
                        {id: 'other', lastActivityAt: Date.now() - 2000}
                    ]
                }),
                {model} = setup({store, respond: () => errorEvents('The model is overloaded.')});
            await model.loadAsync();

            // A store-marked thread the user opens, looks at, and leaves.
            await model.selectThreadAsync('cut');
            await wait();
            await model.selectThreadAsync('other');
            await wait();
            expect(model.endedEarlyThreads).toEqual({});

            // A turn that fails while the user watches, which the store then reports.
            const chatModel = model.newThread(),
                {threadId} = chatModel;
            await chatModel.sendAsync('Hello');
            store.saveThread({id: threadId, lastRunEnd: 'failed'});
            await model.refreshAsync();
            await model.selectThreadAsync('other');
            await wait();
            expect(model.endedEarlyThreads).toEqual({});

            // A later run on the server, after the user left, marks the thread again.
            store.saveThread({id: 'cut', lastRunEnd: 'failed', lastActivityAt: Date.now() + 1000});
            await model.refreshAsync();
            expect(model.endedEarlyThreads.cut?.runEnd).toBe('failed');
        });

        it('does not mark a watched turn again when the server clock runs ahead', async () => {
            spyHandleException();
            const {model, store} = setup({respond: () => errorEvents('The model is overloaded.')}),
                chatModel = model.newThread(),
                {threadId} = chatModel;
            await chatModel.sendAsync('Hello');
            store.saveThread({
                id: threadId,
                lastRunEnd: 'failed',
                lastActivityAt: Date.now() + 60_000
            });

            // The user leaves before the list refreshes.
            await model.selectThreadAsync('t1');
            await model.refreshAsync();

            expect(model.endedEarlyThreads[threadId]).toBeUndefined();
        });

        it('takes the seen activity only from a list requested after the turn ended', async () => {
            spyHandleException();
            const {model, store} = setup({respond: () => errorEvents('The model is overloaded.')}),
                chatModel = model.newThread(),
                {threadId} = chatModel;
            store.saveThread({id: threadId, lastActivityAt: Date.now()});
            store.hold('listThreadsAsync');
            const stale = model.refreshAsync();
            store.hold('listThreadsAsync', false);

            await chatModel.sendAsync('Hello');
            store.saveThread({
                id: threadId,
                lastRunEnd: 'failed',
                lastActivityAt: Date.now() + 60_000
            });
            store.heldCalls('listThreadsAsync')[0].release();
            await stale;

            await model.selectThreadAsync('t1');
            await model.refreshAsync();

            expect(model.endedEarlyThreads[threadId]).toBeUndefined();
        });

        it('keeps a chat whose turn waits for the user, and lists it as awaiting', async () => {
            const {model} = setup({
                    respond: () => toolCallEvents('delete_rows', {count: 3}),
                    chat: {
                        tools: [{name: 'delete_rows', needsApproval: true, execute: () => 'Done.'}]
                    }
                }),
                chatModel = model.newThread();
            await chatModel.sendAsync('Delete the rows');
            expect(chatModel.isAwaitingUser).toBe(true);

            await model.selectThreadAsync('t1');

            expect(chatModel.isDestroyed).toBe(false);
            expect(model.awaitingThreadIds).toEqual([chatModel.threadId]);
            expect(model.runningThreadIds).toEqual([]);
        });

        it('lists a background thread that pauses for approval as awaiting, not finished', async () => {
            let open: () => void;
            const gate = new Promise<void>(resolve => (open = resolve)),
                {model} = setup({
                    respond: async function* () {
                        await gate;
                        yield* toolCallEvents('delete_rows', {count: 3});
                    },
                    chat: {
                        tools: [{name: 'delete_rows', needsApproval: true, execute: () => 'Done.'}]
                    }
                }),
                chatModel = model.newThread(),
                sent = chatModel.sendAsync('Delete the rows');

            await model.selectThreadAsync('t1');
            open();
            await sent;

            expect(model.awaitingThreadIds).toEqual([chatModel.threadId]);
            expect(model.finishedAwayThreadIds).toEqual([]);
        });

        it('removes the saved drafts of deleted threads, open or closed', async () => {
            const {model} = setup({chat: {composer: {drafts: 'local'}}});
            await model.selectThreadAsync('t1');
            model.chatModel.composerModel.text = 'Draft for one';
            await model.selectThreadAsync('t2');
            model.chatModel.composerModel.text = 'Draft for two';
            expect(savedDraft('t1')).not.toBeNull();

            await model.deleteThreadsAsync(['t1', 't2']);

            expect(savedDraft('t1')).toBeNull();
            expect(savedDraft('t2')).toBeNull();
        });

        it('discards the drafts of a new thread the backend never saw, when it closes', async () => {
            const {model} = setup({chat: {composer: {drafts: 'local'}}}),
                chatModel = model.newThread(),
                {threadId} = chatModel;
            chatModel.composerModel.text = 'A question I never sent';
            chatModel.runOptions = {scope: ['doc-1']};

            model.newThread();

            expect(chatModel.isDestroyed).toBe(true);
            expect(savedDraft(threadId)).toBeNull();
            await model.selectThreadAsync(threadId);
            expect(model.chatModel.composerModel.text).toBe('');
        });

        it('removes the saved draft of a deleted thread not opened this session', async () => {
            const {model} = setup();
            XH.localStorageService.set('xhChat.draft.t3', {text: 'Draft from yesterday'});
            await model.loadAsync();

            await model.deleteThreadsAsync(['t3']);

            expect(savedDraft('t3')).toBeNull();
        });

        it("adopts the server's id even when its chat starts with a greeting", async () => {
            const {model} = setup({
                    respond: () => [runStarted('srv-9'), textEvents('Hi there.')],
                    chat: {initialMessages: [{role: 'assistant', content: 'Ask me anything.'}]}
                }),
                chatModel = model.newThread();

            await chatModel.sendAsync('Hello');

            expect(chatModel.threadId).toBe('srv-9');
            expect(model.selectedThreadId).toBe('srv-9');
        });

        it('stops and cancels a background turn when its thread is deleted', async () => {
            const turns = new TurnGates(),
                {model, transport} = setup({respond: turns.respond}),
                cancelAsync = vi.fn(async () => {});
            Object.assign(transport, {cancelAsync});
            const chatModel = model.newThread(),
                threadId = chatModel.threadId,
                sent = chatModel.sendAsync('Long question');
            await model.selectThreadAsync('t1');
            await vi.waitFor(() => expect(chatModel.status).toBe('submitted'));

            await model.deleteThreadsAsync([threadId]);
            turns.open(threadId);
            await sent;

            expect(chatModel.isDestroyed).toBe(true);
            expect(chatModel.lastMessage.status).toBe('aborted');
            expect(cancelAsync).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({threadId})
            );
        });

        it('stops the turns of its chats when it is destroyed', async () => {
            const turns = new TurnGates(),
                {model} = setup({respond: turns.respond}),
                chatModel = model.newThread(),
                sent = chatModel.sendAsync('Long question');

            model.destroy();
            turns.open(chatModel.threadId);
            await sent;

            expect(chatModel.isDestroyed).toBe(true);
        });

        it('includes runs the store reports in the running threads', async () => {
            const {model} = setup({
                store: new LocalChatThreadStore({threads: [{id: 't9', isRunning: true}]})
            });

            await model.loadAsync();

            expect(model.runningThreadIds).toEqual(['t9']);
        });

        it("re-keys a thread when its chat adopts the server's id", async () => {
            const {model} = setup({
                    respond: () => [runStarted('srv-9'), textEvents('Hi there.')]
                }),
                chatModel = model.newThread(),
                localId = chatModel.threadId;

            await chatModel.sendAsync('Hello');

            expect(chatModel.threadId).toBe('srv-9');
            expect(model.selectedThreadId).toBe('srv-9');
            expect(model.chatModel).toBe(chatModel);
            expect(ids(model.threads)).toEqual(['srv-9']);
            expect(ids(model.threads)).not.toContain(localId);
        });

        it('treats a cleared chat as a new thread, and leaves the old one in the list', async () => {
            const {model} = setup();
            await model.loadAsync();
            await model.selectThreadAsync('t1');
            const {chatModel} = model;

            chatModel.clear();

            expect(model.selectedThreadId).toBe(chatModel.threadId);
            expect(model.selectedThreadId).not.toBe('t1');
            expect(model.selectedSummary).toBeNull();
            expect(ids(model.threads)).toEqual(['t1', 't2', 't3']);
        });

        it('drops a history load that ends after the app cleared the chat', async () => {
            const {model, store} = setup();
            store.hold('loadMessagesAsync');
            const selecting = model.selectThreadAsync('t1'),
                {chatModel} = model,
                [load] = store.heldCalls('loadMessagesAsync');

            chatModel.clear();
            load.release();
            await selecting;

            expect(chatModel.threadId).not.toBe('t1');
            expect(chatModel.messages).toEqual([]);
            expect(model.isThreadLoading).toBe(false);
        });

        it('refreshes the list after a turn ends in the background', async () => {
            vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'Date']});
            const turns = new TurnGates(),
                {model, store} = setup({
                    respond: (request, context) => {
                        store.saveThread({id: request.threadId, title: 'Titled by the server'});
                        return turns.respond(request, context);
                    }
                });
            await model.loadAsync();
            const chatModel = model.newThread(),
                done = chatModel.sendAsync('What changed?');
            await model.selectThreadAsync('t1');
            expect(model.threads[0].title).toBe('What changed?');

            turns.open(chatModel.threadId);
            await done;
            await vi.advanceTimersByTimeAsync(1000);

            expect(model.threads[0]).toMatchObject({
                id: chatModel.threadId,
                title: 'Titled by the server'
            });
            expect(listCalls(store)).toHaveLength(2);
        });
    });

    describe('optimistic changes', () => {
        it('renames at once, and rolls back with a toast if the store fails', async () => {
            const handleException = spyHandleException(),
                {model, store} = setup();
            await model.loadAsync();
            store.hold('renameThreadAsync');

            const done = model.renameThreadAsync('t1', '  Budget, final  ');
            expect(model.threads[0].title).toBe('Budget, final');
            store.heldCalls()[0].fail(new Error('Server down'));
            await done;

            expect(model.threads[0].title).toBe('Budget review');
            expect(handleException).toHaveBeenCalledWith(expect.any(Error), {
                message: 'The conversation was not renamed.',
                alertType: 'toast'
            });
        });

        it('keeps a newer rename when an older one fails', async () => {
            spyHandleException();
            const {model, store} = setup();
            await model.loadAsync();
            store.hold('renameThreadAsync');

            const older = model.renameThreadAsync('t1', 'Older'),
                newer = model.renameThreadAsync('t1', 'Newer');
            const [olderCall, newerCall] = store.heldCalls();
            newerCall.release();
            await newer;
            olderCall.fail();
            await older;

            expect(model.threads[0].title).toBe('Newer');
        });

        it('shows a title the backend holds, with no store call, until the next list', async () => {
            const {model, store} = setup();
            await model.loadAsync();
            await model.selectThreadAsync('t1');
            const callCount = store.calls.length;

            model.showThreadTitle('t1', '  Budget, Q3  ');
            expect(model.threads[0].title).toBe('Budget, Q3');
            expect(model.selectedSummary.title).toBe('Budget, Q3');
            expect(store.calls.length).toBe(callCount);

            store.saveThread({id: 't1', title: 'Budget from the store'});
            await model.refreshAsync();
            expect(model.threads[0].title).toBe('Budget from the store');
        });

        it('keeps a shown title over a list requested before it', async () => {
            const {model, store} = setup();
            await model.loadAsync();
            store.hold('listThreadsAsync');

            const staleList = model.refreshAsync();
            model.showThreadTitle('t1', 'Budget, Q3');
            store.heldCalls('listThreadsAsync')[0].release();
            await staleList;

            expect(model.threads[0].title).toBe('Budget, Q3');
        });

        it('shows a title for a new thread that the store has not listed yet', async () => {
            const turns = new TurnGates(),
                {model} = setup({respond: turns.respond});
            await model.loadAsync();
            const chatModel = model.newThread(),
                done = chatModel.sendAsync('Help me plan the Q3 budget for the travel team');
            await wait();

            model.showThreadTitle(chatModel.threadId, 'Q3 travel budget');
            expect(model.threads[0]).toMatchObject({
                id: chatModel.threadId,
                title: 'Q3 travel budget'
            });
            expect(model.selectedSummary.title).toBe('Q3 travel budget');
            turns.open(chatModel.threadId);
            await done;
        });

        it('ignores a title for a thread the list does not show, or an empty one', async () => {
            const {model} = setup();
            await model.loadAsync();
            const chatModel = model.newThread();

            model.showThreadTitle('missing', 'Lost');
            model.showThreadTitle(chatModel.threadId, 'Not started');
            model.showThreadTitle('t1', '   ');

            expect(model.threads.map(it => it.title)).toEqual([
                'Budget review',
                'Travel plans',
                'Q3 forecast'
            ]);
        });

        it('deletes at once, and restores the threads with a toast if the store fails', async () => {
            const handleException = spyHandleException(),
                {model, store} = setup();
            await model.loadAsync();
            await model.selectThreadAsync('t1');
            const deletedChat = model.chatModel;
            store.hold('deleteThreadsAsync');

            const done = model.deleteThreadsAsync(['t1', 't2']);
            expect(ids(model.threads)).toEqual(['t3']);
            expect(deletedChat.isDestroyed).toBe(true);
            expect(model.chatModel.isEmpty).toBe(true);
            store.heldCalls()[0].fail(new Error('Server down'));
            await done;

            expect(ids(model.threads)).toEqual(['t1', 't2', 't3']);
            expect(handleException).toHaveBeenCalledWith(expect.any(Error), {
                message: 'The conversations were not deleted.',
                alertType: 'toast'
            });
        });
    });

    describe('titles for new threads', () => {
        it('asks once, with the first message, and saves the title without delaying the reply', async () => {
            const titles = new TitleGate(),
                {model, store} = setup({titleThreadAsync: titles.fn});
            await model.loadAsync();
            const chatModel = model.newThread();
            store.saveThread({id: chatModel.threadId});

            await chatModel.sendAsync('Help me plan the Q3 travel budget');
            expect(texts(chatModel)).toEqual([
                'Help me plan the Q3 travel budget',
                `Reply in ${chatModel.threadId}`
            ]);
            expect(titles.fn).toHaveBeenCalledExactlyOnceWith({
                threadId: chatModel.threadId,
                text: 'Help me plan the Q3 travel budget'
            });

            await titles.resolve('Q3 travel budget');
            expect(model.selectedSummary.title).toBe('Q3 travel budget');
            expect(renameCalls(store)).toEqual([[chatModel.threadId, 'Q3 travel budget']]);

            await chatModel.sendAsync('And for Q4?');
            expect(titles.fn).toHaveBeenCalledOnce();
        });

        it('asks with the first message when a second stops it before its run starts', async () => {
            const titles = new TitleGate(),
                {model} = setup({
                    titleThreadAsync: titles.fn,
                    chat: {sendWhileBusy: 'stopAndSend', historyMode: 'client'},
                    respond: (_, {turnIndex}) =>
                        turnIndex === 0 ? [scriptedDelay(60_000)] : textEvents('Hi.')
                }),
                chatModel = model.newThread();
            chatModel.sendAsync('Plan the Q3 travel budget');
            await wait();

            await chatModel.sendAsync({text: 'Only for May', stopAndSend: true});

            expect(titles.fn).toHaveBeenCalledExactlyOnceWith({
                threadId: chatModel.threadId,
                text: 'Plan the Q3 travel budget'
            });
        });

        it('asks with the id the backend minted', async () => {
            const titles = new TitleGate(),
                {model} = setup({
                    titleThreadAsync: titles.fn,
                    respond: () => [runStarted('srv-9'), textEvents('Hi there.')]
                });

            await model.newThread().sendAsync('Hello');

            expect(titles.fn).toHaveBeenCalledExactlyOnceWith({threadId: 'srv-9', text: 'Hello'});
        });

        it('asks once the backend has started the run, before the reply has content', async () => {
            let release: () => void;
            const gate = new Promise<void>(resolve => (release = resolve)),
                titles = new TitleGate(),
                {model, store} = setup({
                    titleThreadAsync: titles.fn,
                    respond: async function* () {
                        yield runStarted('srv-9');
                        await gate;
                        yield* textEvents('Hi there.');
                    }
                });
            await model.loadAsync();
            store.saveThread({id: 'srv-9'});
            const chatModel = model.newThread(),
                done = chatModel.sendAsync('What is the tallest mountain?');

            await vi.waitFor(() => expect(chatModel.threadId).toBe('srv-9'));
            expect(chatModel.status).toBe('submitted');
            expect(titles.fn).toHaveBeenCalledExactlyOnceWith({
                threadId: 'srv-9',
                text: 'What is the tallest mountain?'
            });

            await titles.resolve('Tallest mountain');
            expect(model.selectedSummary.title).toBe('Tallest mountain');
            expect(renameCalls(store)).toEqual([['srv-9', 'Tallest mountain']]);
            expect(chatModel.status).toBe('submitted');

            release();
            await done;
            expect(titles.fn).toHaveBeenCalledOnce();
        });

        it('does not ask for a thread opened from the list', async () => {
            const titles = new TitleGate(),
                {model} = setup({titleThreadAsync: titles.fn});
            await model.selectThreadAsync('t1');

            await model.chatModel.sendAsync('One more thing');

            expect(titles.fn).not.toHaveBeenCalled();
        });

        it('waits for a turn that reaches the backend', async () => {
            spyHandleException();
            const titles = new TitleGate(),
                responses: Respond[] = [
                    () => {
                        throw new Error('Connection reset');
                    },
                    () => textEvents('Hello!')
                ],
                {model} = setup({
                    titleThreadAsync: titles.fn,
                    respond: (...args) => responses.shift()(...args)
                }),
                chatModel = model.newThread();

            await chatModel.sendAsync('Hi');
            expect(titles.fn).not.toHaveBeenCalled();

            await chatModel.sendAsync('Hi again');
            expect(titles.fn).toHaveBeenCalledExactlyOnceWith({
                threadId: chatModel.threadId,
                text: 'Hi again'
            });
        });

        it("keeps a rename made before the thread took the backend's id", async () => {
            let release: () => void;
            const gate = new Promise<void>(resolve => (release = resolve)),
                titles = new TitleGate(),
                {model, store} = setup({
                    titleThreadAsync: titles.fn,
                    respond: async function* () {
                        await gate;
                        yield runStarted('srv-9');
                        yield* textEvents('Hi there.');
                    }
                });
            await model.loadAsync();
            const chatModel = model.newThread(),
                localId = chatModel.threadId,
                done = chatModel.sendAsync('Hello');
            await wait();
            store.saveThread({id: localId});

            await model.renameThreadAsync(localId, 'My chat');
            release();
            await done;

            expect(chatModel.threadId).toBe('srv-9');
            expect(titles.fn).not.toHaveBeenCalled();
            expect(model.selectedSummary.title).toBe('My chat');
        });

        it("saves the title if the user's rename failed", async () => {
            spyHandleException();
            const titles = new TitleGate(),
                {model, store} = setup({titleThreadAsync: titles.fn});
            await model.loadAsync();
            const chatModel = model.newThread();
            await chatModel.sendAsync('Help me plan the Q3 travel budget');
            store.saveThread({id: chatModel.threadId});
            store.hold('renameThreadAsync');

            const renamed = model.renameThreadAsync(chatModel.threadId, 'My budget');
            store.heldCalls('renameThreadAsync')[0].fail(new Error('Server down'));
            await renamed;
            store.hold('renameThreadAsync', false);
            await titles.resolve('Q3 travel budget');

            expect(model.selectedSummary.title).toBe('Q3 travel budget');
        });

        it("keeps the user's rename over a title that arrives after it", async () => {
            const titles = new TitleGate(),
                {model, store} = setup({titleThreadAsync: titles.fn});
            await model.loadAsync();
            const chatModel = model.newThread();
            await chatModel.sendAsync('Help me plan the Q3 travel budget');
            store.saveThread({id: chatModel.threadId});

            await model.renameThreadAsync(chatModel.threadId, 'My budget');
            await titles.resolve('Q3 travel budget');

            expect(model.selectedSummary.title).toBe('My budget');
            expect(renameCalls(store)).toEqual([[chatModel.threadId, 'My budget']]);
        });

        it('waits for a rename that is saving, and saves the title if the rename fails', async () => {
            spyHandleException();
            const titles = new TitleGate(),
                {model, store} = setup({titleThreadAsync: titles.fn});
            await model.loadAsync();
            const chatModel = model.newThread();
            await chatModel.sendAsync('Help me plan the Q3 travel budget');
            store.saveThread({id: chatModel.threadId});
            store.hold('renameThreadAsync');

            const renamed = model.renameThreadAsync(chatModel.threadId, 'My budget');
            await titles.resolve('Q3 travel budget');
            expect(store.heldCalls('renameThreadAsync')).toHaveLength(1);
            store.heldCalls('renameThreadAsync')[0].fail(new Error('Server down'));
            await renamed;
            await wait();
            store.heldCalls('renameThreadAsync')[0].release();
            await wait();

            await model.refreshAsync();
            expect(model.selectedSummary.title).toBe('Q3 travel budget');
        });

        it('sends a rename made while the title saves to the store after it', async () => {
            const titles = new TitleGate(),
                {model, store} = setup({titleThreadAsync: titles.fn});
            await model.loadAsync();
            const chatModel = model.newThread();
            store.saveThread({id: chatModel.threadId});
            await chatModel.sendAsync('Help me plan the Q3 travel budget');
            store.hold('renameThreadAsync');
            await titles.resolve('Q3 travel budget');

            const renamed = model.renameThreadAsync(chatModel.threadId, 'My budget');
            await wait();
            expect(renameCalls(store)).toEqual([[chatModel.threadId, 'Q3 travel budget']]);
            store.heldCalls('renameThreadAsync')[0].release();
            await wait();
            store.heldCalls('renameThreadAsync')[0].release();
            await renamed;

            expect(renameCalls(store).map(it => it[1])).toEqual(['Q3 travel budget', 'My budget']);
            expect(model.selectedSummary.title).toBe('My budget');
            await model.refreshAsync();
            expect(model.selectedSummary.title).toBe('My budget');
        });

        it('saves the title of a thread that a search hides', async () => {
            const titles = new TitleGate(),
                {model, store} = setup({titleThreadAsync: titles.fn});
            await model.loadAsync();
            const chatModel = model.newThread();
            store.saveThread({id: chatModel.threadId});
            await chatModel.sendAsync('Help me plan the Q3 travel budget');
            await model.refreshAsync();

            vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'Date']});
            onTestFinished(() => {
                vi.useRealTimers();
            });
            model.search = 'forecast';
            await vi.advanceTimersByTimeAsync(300);
            expect(ids(model.threads)).toEqual(['t3']);
            titles.resolve('Q3 travel budget');
            await vi.advanceTimersByTimeAsync(0);
            model.search = null;
            await vi.advanceTimersByTimeAsync(300);

            expect(renameCalls(store)).toEqual([[chatModel.threadId, 'Q3 travel budget']]);
            expect(find(model.threads, {id: chatModel.threadId}).title).toBe('Q3 travel budget');
        });

        it('drops the title of a thread deleted while it was on its way', async () => {
            const titles = new TitleGate(),
                {model, store} = setup({titleThreadAsync: titles.fn});
            await model.loadAsync();
            const chatModel = model.newThread();
            store.saveThread({id: chatModel.threadId});
            await chatModel.sendAsync('Help me plan the Q3 travel budget');
            store.hold('deleteThreadsAsync');

            const deleted = model.deleteThreadsAsync([chatModel.threadId]);
            await titles.resolve('Q3 travel budget');
            store.heldCalls('deleteThreadsAsync')[0].release();
            await deleted;

            expect(renameCalls(store)).toEqual([]);
        });

        it('requires a store that can rename', () => {
            expect(() =>
                setup({
                    titleThreadAsync: async () => 'Title',
                    store: new LocalChatThreadStore({
                        threads: THREADS,
                        omit: ['renameThreadAsync']
                    })
                })
            ).toThrow('requires a store with renameThreadAsync');
        });

        it('keeps the title it has, with no error, if the app gives none or fails, or the store fails', async () => {
            const handleException = spyHandleException(),
                titles = new TitleGate(),
                {model} = setup({titleThreadAsync: titles.fn});
            await model.loadAsync();
            const first = model.newThread();
            await first.sendAsync('First question');
            await titles.resolve(null);
            expect(model.selectedSummary.title).toBe('First question');

            const second = model.newThread();
            await second.sendAsync('Second question');
            await titles.fail(new Error('Title service down'));
            expect(model.selectedSummary.title).toBe('Second question');

            // The store has no record of the third thread, so it fails the save.
            const third = model.newThread();
            await third.sendAsync('Third question');
            await titles.resolve('Third title');
            expect(model.selectedSummary.title).toBe('Third question');
            expect(handleException).not.toHaveBeenCalled();
        });
    });

    describe('history', () => {
        it("applies only the newest load of a thread's history", async () => {
            const {model, store} = setup();
            store.hold('loadMessagesAsync');
            const firstLoad = model.selectThreadAsync('t1');
            store.saveThread({
                id: 't1',
                messages: [...THREADS[0].messages, {role: 'user', content: 'Are you there?'}]
            });

            const reload = model.reloadThreadAsync();
            const [stale, fresh] = store.heldCalls();
            fresh.release();
            await reload;
            stale.release();
            await firstLoad;

            expect(texts(model.chatModel)).toEqual([
                'Hi',
                'Hello! How can I help?',
                'Are you there?'
            ]);
        });

        it('blocks sends while the history loads', async () => {
            const {model, store} = setup();
            store.hold('loadMessagesAsync');

            const load = model.selectThreadAsync('t1');
            expect(model.chatModel.sendBlockedReason).toBe('Wait for the conversation to load.');
            store.heldCalls()[0].release();
            await load;

            expect(model.chatModel.sendBlockedReason).toBeNull();
        });

        it('gives a chat the agent state its store returns with the history, and none otherwise', async () => {
            const {model, store} = setup({
                respond: () => [
                    {type: 'STATE_SNAPSHOT', snapshot: {todos: ['Plan', 'Review']}},
                    textEvents('Done.')
                ]
            });
            store.saveThread({id: 't1', agentState: {todos: ['Plan']}});

            await model.selectThreadAsync('t1');
            expect(model.chatModel.agentState).toEqual({todos: ['Plan']});

            // The store's state replaces what the chat held from a run, as the backend owns it.
            await model.chatModel.sendAsync('Add a review');
            expect(model.chatModel.agentState).toEqual({todos: ['Plan', 'Review']});
            await model.reloadThreadAsync();
            expect(model.chatModel.agentState).toEqual({todos: ['Plan']});

            await model.selectThreadAsync('t2');
            expect(model.chatModel.agentState).toEqual({});
        });

        it("keeps a thread's agent state while its chat is closed, for its next run to send", async () => {
            const {model, transport} = setup({
                respond: () => [
                    {type: 'STATE_SNAPSHOT', snapshot: {todos: ['Plan']}},
                    textEvents('Done.')
                ]
            });
            await model.selectThreadAsync('t1');
            const first = model.chatModel;
            await first.sendAsync('Plan the work');

            await model.selectThreadAsync('t2');
            expect(first.isDestroyed).toBe(true);
            expect(model.chatModel.agentState).toEqual({});

            await model.selectThreadAsync('t1');
            expect(model.chatModel).not.toBe(first);
            expect(model.chatModel.agentState).toEqual({todos: ['Plan']});
            await model.chatModel.sendAsync('Carry on');
            expect(transport.requests.at(-1).agentState).toEqual({todos: ['Plan']});
        });

        it("keeps a thread's agent state after a run that the server cancelled", async () => {
            const {model} = setup({
                respond: () => [
                    {type: 'STATE_SNAPSHOT', snapshot: {todos: ['Plan']}},
                    {type: 'RUN_FINISHED', outcome: {type: 'cancelled'}} as ChatEvent
                ]
            });
            await model.selectThreadAsync('t1');
            await model.chatModel.sendAsync('Plan the work');
            expect(model.chatModel.lastMessage.status).toBe('aborted');

            await model.selectThreadAsync('t2');
            await model.selectThreadAsync('t1');

            expect(model.chatModel.agentState).toEqual({todos: ['Plan']});
        });

        it("keeps a chat's agent state on a reload, when the store returns none", async () => {
            const {model} = setup({
                respond: () => [
                    {type: 'STATE_SNAPSHOT', snapshot: {todos: ['Plan']}},
                    textEvents('Done.')
                ]
            });
            await model.selectThreadAsync('t1');
            await model.chatModel.sendAsync('Plan the work');

            await model.reloadThreadAsync();

            expect(model.chatModel.agentState).toEqual({todos: ['Plan']});
        });

        it("starts a thread with the chat's configured agent state, unless the store returns one", async () => {
            const {model, store} = setup({chat: {agentState: {mode: 'research'}}});
            store.saveThread({id: 't2', agentState: {mode: 'review'}});

            expect(model.newThread().agentState).toEqual({mode: 'research'});

            await model.selectThreadAsync('t1');
            expect(model.chatModel.agentState).toEqual({mode: 'research'});

            await model.selectThreadAsync('t2');
            expect(model.chatModel.agentState).toEqual({mode: 'review'});
        });
    });

    describe('status and run options', () => {
        it('reloads a thread to refresh the status of a run its chat lost sight of', async () => {
            const {model, store} = setup(),
                load = vi.spyOn(store, 'loadMessagesAsync');
            await model.selectThreadAsync('t1');

            expect(model.chatModel.canRefreshStatus).toBe(true);
            await model.chatModel.refreshStatusAsync();

            expect(load).toHaveBeenCalledTimes(2);
            expect(load.mock.calls[1][0]).toMatchObject({threadId: 't1'});
        });

        it('blocks sends while the last reply runs on the server', async () => {
            const {model, store} = setup();
            store.saveThread({
                id: 't9',
                isRunning: true,
                messages: [
                    {role: 'user', content: 'Rates?'},
                    {role: 'assistant', status: 'aborted', metadata: {detached: true}}
                ]
            });
            await model.loadAsync();
            await model.selectThreadAsync('t9');

            expect(model.chatModel.sendBlockedReason).toBe('Wait for the reply to finish.');
            expect(model.chatModel.composerModel.getStatus().type).toBe('detached');

            store.saveThread({
                id: 't9',
                messages: [
                    {role: 'user', content: 'Rates?'},
                    {role: 'assistant', content: 'Flat.'}
                ]
            });
            await model.reloadThreadAsync();
            expect(model.chatModel.sendBlockedReason).toBeNull();
        });

        it('keeps the block while a search leaves the running thread out of the list', async () => {
            const {model, store} = setup();
            store.saveThread({id: 't9', title: 'Escrow', isRunning: true, messages: []});
            await model.loadAsync();
            await model.selectThreadAsync('t9');
            expect(model.chatModel.sendBlockedReason).toBe('Wait for the reply to finish.');

            vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout', 'Date']});
            onTestFinished(() => {
                vi.useRealTimers();
            });
            model.search = 'budget';
            await vi.advanceTimersByTimeAsync(300);

            expect(ids(model.threads)).not.toContain('t9');
            expect(model.chatModel.sendBlockedReason).toBe('Wait for the reply to finish.');
        });

        it('blocks sends to a running thread whose history ends with the user message', async () => {
            const {model, store} = setup();
            store.saveThread({
                id: 't9',
                isRunning: true,
                messages: [
                    {role: 'user', content: 'Rates?'},
                    {role: 'assistant', content: 'Flat.'},
                    {role: 'user', content: 'And next year?'}
                ]
            });
            await model.loadAsync();
            await model.selectThreadAsync('t9');

            expect(model.chatModel.sendBlockedReason).toBe('Wait for the reply to finish.');
        });

        it('lets the user send after a detached reply whose run the store no longer lists', async () => {
            const {model, store} = setup();
            store.saveThread({
                id: 't9',
                isRunning: false,
                messages: [
                    {role: 'user', content: 'Rates?'},
                    {role: 'assistant', status: 'aborted', metadata: {detached: true}}
                ]
            });
            await model.loadAsync();
            await model.selectThreadAsync('t9');

            expect(model.chatModel.sendBlockedReason).toBeNull();
        });

        it('blocks sends to a running thread that has no messages saved yet', async () => {
            const {model, store} = setup({statusRefreshMs: null});
            store.saveThread({id: 't9', isRunning: true, messages: []});
            await model.loadAsync();
            await model.selectThreadAsync('t9');

            expect(model.chatModel.sendBlockedReason).toBe('Wait for the reply to finish.');
            expect(model.chatModel.composerModel.getStatus()).toMatchObject({
                type: 'blocked',
                action: 'refreshStatus'
            });

            // The backend finished the turn: a refresh shows it, and sends go again.
            store.saveThread({
                id: 't9',
                isRunning: false,
                messages: [
                    {role: 'user', content: 'Rates?'},
                    {role: 'assistant', content: 'Flat.'}
                ]
            });
            await model.chatModel.refreshStatusAsync();
            expect(model.chatModel.lastMessage.text).toBe('Flat.');
            expect(model.chatModel.sendBlockedReason).toBeNull();
        });

        describe('automatic status refresh', () => {
            const DETACHED = [
                    {role: 'user' as const, content: 'Rates?'},
                    {
                        role: 'assistant' as const,
                        status: 'aborted' as const,
                        metadata: {detached: true}
                    }
                ],
                DONE = [
                    {role: 'user' as const, content: 'Rates?'},
                    {role: 'assistant' as const, content: 'Flat.'}
                ];

            async function openRunning(config: Partial<SetupConfig> = {}) {
                vi.useFakeTimers({
                    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']
                });
                onTestFinished(() => {
                    vi.useRealTimers();
                });
                const {model, store} = setup(config);
                store.saveThread({id: 't9', isRunning: true, messages: DETACHED});
                await model.loadAsync();
                await model.selectThreadAsync('t9');
                return {model, store};
            }

            it('loads the reply once the list shows the run done, with no Refresh Status', async () => {
                const {model, store} = await openRunning(),
                    load = vi.spyOn(store, 'loadMessagesAsync');
                expect(model.chatModel.composerModel.getStatus()).toMatchObject({
                    type: 'detached',
                    action: null
                });

                // Still running: each check reloads the list only.
                await vi.advanceTimersByTimeAsync(5_000);
                expect(load).not.toHaveBeenCalled();

                store.saveThread({id: 't9', isRunning: false, messages: DONE});
                await vi.advanceTimersByTimeAsync(5_000);

                expect(load).toHaveBeenCalledTimes(1);
                expect(model.chatModel.lastMessage.text).toBe('Flat.');
                expect(model.chatModel.sendBlockedReason).toBeNull();
            });

            it("takes no agent state from the app or the chat while the turn runs, and the store's once it ends", async () => {
                const {model, store} = await openRunning({chat: {agentState: {todos: ['Stale']}}}),
                    {chatModel} = model,
                    logWarn = vi.spyOn(chatModel, 'logWarn').mockImplementation(() => {});

                // The server may be past any state the page holds, so the chat starts with none.
                expect(chatModel.agentState).toEqual({});
                expect(chatModel.canSetAgentState).toBe(false);
                chatModel.setAgentState({todos: ['Mine']});
                expect(chatModel.agentState).toEqual({});
                expect(logWarn).toHaveBeenCalledWith(expect.stringContaining('runs on the server'));

                store.saveThread({
                    id: 't9',
                    isRunning: false,
                    messages: DONE,
                    agentState: {todos: ['Done']}
                });
                await vi.advanceTimersByTimeAsync(5_000);

                expect(chatModel.lastMessage.text).toBe('Flat.');
                expect(chatModel.agentState).toEqual({todos: ['Done']});
                expect(chatModel.canSetAgentState).toBe(true);
            });

            it('stops checking after statusRefreshTimeoutMs, and offers Refresh Status', async () => {
                const {model} = await openRunning({statusRefreshTimeoutMs: 12_000});

                await vi.advanceTimersByTimeAsync(20_000);

                expect(model.chatModel.composerModel.getStatus()).toMatchObject({
                    type: 'detached',
                    action: 'refreshStatus'
                });
            });

            it('reloads an empty running thread on each check, to show the turn once saved', async () => {
                const {model, store} = await openRunning();
                store.saveThread({id: 't9', isRunning: true, messages: []});
                await model.chatModel.refreshStatusAsync();
                expect(model.chatModel.isEmpty).toBe(true);

                store.saveThread({id: 't9', isRunning: true, messages: DETACHED});
                await vi.advanceTimersByTimeAsync(5_000);

                expect(model.chatModel.lastMessage.metadata.detached).toBe(true);
                expect(model.chatModel.sendBlockedReason).toBe('Wait for the reply to finish.');
            });

            it('never lets a check replace a turn the user started while it loaded', async () => {
                const {model, store} = await openRunning(),
                    dropped = [
                        {role: 'user' as const, content: 'Rates?'},
                        {
                            role: 'assistant' as const,
                            status: 'error' as const,
                            error: 'Connection lost.',
                            metadata: {errorCode: 'connection-lost'}
                        }
                    ];
                store.saveThread({id: 't9', isRunning: false, messages: dropped});
                await model.chatModel.refreshStatusAsync();
                expect(model.chatModel.lastMessage.status).toBe('error');

                store.hold('loadMessagesAsync');
                await vi.advanceTimersByTimeAsync(5_000);
                const [check] = store.heldCalls('loadMessagesAsync');
                const send = model.chatModel.sendAsync('Continue');
                await vi.advanceTimersByTimeAsync(100);
                await send;
                check.release();
                await vi.advanceTimersByTimeAsync(0);

                expect(model.chatModel.lastMessage).toMatchObject({
                    status: 'complete',
                    text: 'Reply in t9'
                });
            });

            it('waits for the list to show the run done before it reloads a dropped reply', async () => {
                const {model, store} = await openRunning(),
                    load = vi.spyOn(store, 'loadMessagesAsync');
                model.chatModel.loadMessages(
                    [
                        {role: 'user', content: 'Rates?'},
                        {
                            role: 'assistant',
                            status: 'error',
                            error: 'Connection lost.',
                            metadata: {errorCode: 'connection-lost'}
                        }
                    ],
                    't9'
                );

                await vi.advanceTimersByTimeAsync(15_000);
                expect(load).not.toHaveBeenCalled();
            });

            it.each([
                ['no messages saved', []],
                ["the user's question only", [{role: 'user' as const, content: 'Rates?'}]]
            ])(
                'loads the reply of a thread with %s once its run ends, waiting till it lands',
                async (_, saved) => {
                    const {model, store} = await openRunning();
                    store.saveThread({id: 't9', isRunning: true, messages: saved});
                    await model.chatModel.refreshStatusAsync();
                    expect(model.chatModel.isRunningOnServer).toBe(true);

                    store.saveThread({id: 't9', isRunning: false, messages: DONE});
                    store.hold('loadMessagesAsync');
                    await vi.advanceTimersByTimeAsync(5_000);

                    // The list shows the run done, and the reply is on its way.
                    expect(store.heldCalls('loadMessagesAsync')).toHaveLength(1);
                    expect(model.chatModel.isRunningOnServer).toBe(true);
                    store.heldCalls('loadMessagesAsync')[0].release();
                    await vi.advanceTimersByTimeAsync(0);

                    expect(model.chatModel.lastMessage.text).toBe('Flat.');
                    expect(model.chatModel.isRunningOnServer).toBe(false);
                    expect(model.chatModel.sendBlockedReason).toBeNull();
                }
            );

            it('never leaves a thread loading when a list shows its run done during a full load', async () => {
                const {model, store} = await openRunning({statusRefreshMs: null});
                store.saveThread({
                    id: 't9',
                    isRunning: true,
                    messages: [{role: 'user', content: 'Rates?'}]
                });
                await model.chatModel.refreshStatusAsync();

                store.saveThread({id: 't9', isRunning: false, messages: DONE});
                store.hold('loadMessagesAsync');
                const refresh = model.chatModel.refreshStatusAsync();
                await vi.advanceTimersByTimeAsync(0);
                store.heldCalls('loadMessagesAsync')[0].release();
                await vi.advanceTimersByTimeAsync(0);
                store.heldCalls('loadMessagesAsync').forEach(it => it.release());
                await refresh;
                await vi.advanceTimersByTimeAsync(0);

                expect(model.isThreadLoading).toBe(false);
                expect(model.chatModel.lastMessage.text).toBe('Flat.');
                expect(model.chatModel.isRunningOnServer).toBe(false);
            });

            it('stops waiting on a reload when the app clears the chat meanwhile', async () => {
                const {model, store} = await openRunning();
                store.saveThread({id: 't9', isRunning: true, messages: []});
                await model.chatModel.refreshStatusAsync();
                store.saveThread({id: 't9', isRunning: false, messages: DONE});
                store.hold('loadMessagesAsync');
                await vi.advanceTimersByTimeAsync(5_000);
                expect(model.chatModel.isRunningOnServer).toBe(true);

                model.chatModel.clear();
                await vi.advanceTimersByTimeAsync(0);

                expect(model.chatModel.isRunningOnServer).toBe(false);
                expect(model.chatModel.sendBlockedReason).toBeNull();
            });

            it('retries a failed reload of a reply on the next check', async () => {
                const {model, store} = await openRunning();
                store.saveThread({id: 't9', isRunning: true, messages: []});
                await model.chatModel.refreshStatusAsync();

                store.saveThread({id: 't9', isRunning: false, messages: DONE});
                const load = vi.spyOn(store, 'loadMessagesAsync');
                store.failNext('loadMessagesAsync');
                await vi.advanceTimersByTimeAsync(5_000);

                // The list showed the run done, the reload failed, and the check retried it.
                expect(load).toHaveBeenCalledTimes(2);
                expect(model.chatModel.lastMessage.text).toBe('Flat.');
                expect(model.chatModel.isRunningOnServer).toBe(false);
            });

            it('treats the chat the app clears from a running thread as a new one', async () => {
                const {model} = await openRunning();
                expect(model.chatModel.isRunningOnServer).toBe(true);

                model.chatModel.clear();

                expect(model.chatModel.isRunningOnServer).toBe(false);
                expect(model.chatModel.sendBlockedReason).toBeNull();
            });

            it('shows a failed load, not a reply on its way, for a running thread', async () => {
                vi.useFakeTimers({
                    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']
                });
                onTestFinished(() => {
                    vi.useRealTimers();
                });
                const {model, store} = setup();
                store.saveThread({id: 't9', isRunning: true, messages: []});
                await model.loadAsync();
                store.failNext('loadMessagesAsync');
                await model.selectThreadAsync('t9');

                expect(model.loadError).toBeTruthy();
                expect(model.chatModel.isRunningOnServer).toBe(false);
            });

            it.each([
                ['with checks', {}, DUE_RELOADS],
                ['with no checks', {statusRefreshMs: null}, 1]
            ])(
                'unblocks a thread whose run ended with no reply saved, %s',
                async (_, config, loads) => {
                    const {model, store} = await openRunning(config);
                    store.saveThread({
                        id: 't9',
                        isRunning: true,
                        messages: [{role: 'user', content: 'Rates?'}]
                    });
                    await model.chatModel.refreshStatusAsync();
                    const load = vi.spyOn(store, 'loadMessagesAsync');

                    store.saveThread({id: 't9', isRunning: false});
                    await model.refreshAsync();
                    await vi.advanceTimersByTimeAsync(60_000);

                    expect(load).toHaveBeenCalledTimes(loads);
                    expect(model.chatModel.isRunningOnServer).toBe(false);
                    expect(model.chatModel.sendBlockedReason).toBeNull();
                }
            );

            it('makes no checks while the page is hidden, and checks at once when it shows', async () => {
                // A page whose visibility the test sets, read by the model as it builds.
                const isVisible = observable.box(true);
                vi.spyOn(XH, 'pageIsVisible', 'get').mockImplementation(() => isVisible.get());
                const {store} = await openRunning(),
                    list = vi.spyOn(store, 'listThreadsAsync');
                runInAction(() => isVisible.set(false));

                await vi.advanceTimersByTimeAsync(30_000);
                expect(list).not.toHaveBeenCalled();

                runInAction(() => isVisible.set(true));
                await vi.advanceTimersByTimeAsync(0);
                expect(list).toHaveBeenCalledTimes(1);
            });

            it('makes no checks of its own on a thread a search hides', async () => {
                const {model, store} = await openRunning();
                store.saveThread({id: 't9', title: 'Escrow', isRunning: true, messages: []});
                await model.chatModel.refreshStatusAsync();
                model.search = 'budget';
                await vi.advanceTimersByTimeAsync(300);
                const load = vi.spyOn(store, 'loadMessagesAsync');

                await vi.advanceTimersByTimeAsync(30_000);

                expect(load).not.toHaveBeenCalled();
                expect(model.chatModel.isStatusRefreshAutomatic).toBe(false);
                expect(model.chatModel.sendBlockedReason).toBe('Wait for the reply to finish.');
            });

            it('loads the reply of a thread whose run a list shows done during its first load', async () => {
                vi.useFakeTimers({
                    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']
                });
                onTestFinished(() => {
                    vi.useRealTimers();
                });
                const {model, store} = setup({statusRefreshMs: null});
                store.saveThread({id: 't9', isRunning: true, messages: DETACHED});
                await model.loadAsync();

                store.hold('loadMessagesAsync');
                const select = model.selectThreadAsync('t9');
                await vi.advanceTimersByTimeAsync(0);
                store.saveThread({id: 't9', isRunning: false, messages: DONE});
                await model.refreshAsync();
                store.heldCalls('loadMessagesAsync').forEach(it => it.release());
                await select;
                await vi.advanceTimersByTimeAsync(0);
                store.heldCalls('loadMessagesAsync').forEach(it => it.release());
                await vi.advanceTimersByTimeAsync(0);

                expect(model.chatModel.lastMessage.text).toBe('Flat.');
                expect(model.chatModel.isRunningOnServer).toBe(false);
            });

            it('blocks sends after a dropped reply, while the list shows its run going', async () => {
                const {model, store} = await openRunning();
                store.saveThread({
                    id: 't9',
                    isRunning: true,
                    messages: [
                        {role: 'user', content: 'Rates?'},
                        {
                            role: 'assistant',
                            status: 'error',
                            error: 'Connection lost.',
                            metadata: {errorCode: 'connection-lost'}
                        }
                    ]
                });
                await model.chatModel.refreshStatusAsync();

                expect(model.chatModel.sendBlockedReason).toBe('Wait for the reply to finish.');
                expect(model.chatModel.composerModel.getStatus()).toMatchObject({
                    type: 'failed',
                    action: null
                });
            });

            it("reads a running thread's messages that the app loads into a new chat as running", async () => {
                const {model, store} = await openRunning({statusRefreshMs: null});
                store.saveThread({id: 't8', title: 'Budget', isRunning: true, messages: []});
                await model.loadAsync();
                const chat = model.newThread();

                chat.loadMessages([{role: 'user', content: 'Rates?'}], 't8');

                expect(chat.isRunningOnServer).toBe(true);
                expect(chat.sendBlockedReason).toBe('Wait for the reply to finish.');
            });

            it('never loads the history of a thread the backend never saw, on Refresh Status', async () => {
                vi.useFakeTimers({
                    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']
                });
                onTestFinished(() => {
                    vi.useRealTimers();
                });
                const {model, store} = setup({
                        respond: () => {
                            throw new Error('Connection reset');
                        }
                    }),
                    load = vi.spyOn(store, 'loadMessagesAsync'),
                    chat = model.newThread();
                await chat.sendAsync('Hi');
                expect(chat.lastMessage.status).toBe('error');

                await chat.refreshStatusAsync();

                expect(load).not.toHaveBeenCalled();
                expect(model.isThreadNotFound).toBe(false);
            });

            it('blocks sends after a first turn that dropped, once the list shows its run', async () => {
                vi.useFakeTimers({
                    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']
                });
                onTestFinished(() => {
                    vi.useRealTimers();
                });
                const {model, store} = setup({
                        respond: () => {
                            throw new Error('Connection reset');
                        }
                    }),
                    chat = model.newThread();
                await chat.sendAsync('Hi');
                expect(chat.sendBlockedReason).toBeNull();

                // The request reached the backend, which runs the turn.
                store.saveThread({
                    id: chat.threadId,
                    isRunning: true,
                    messages: [{role: 'user', content: 'Hi'}]
                });
                await model.refreshAsync();

                expect(chat.sendBlockedReason).toBe('Wait for the reply to finish.');
            });

            it('leaves a run that died to Refresh Status, after a few reloads', async () => {
                const {model, store} = await openRunning(),
                    load = vi.spyOn(store, 'loadMessagesAsync');
                store.saveThread({id: 't9', isRunning: false, messages: DETACHED});

                await vi.advanceTimersByTimeAsync(30_000);

                // Room for a backend that saves the reply a moment after it marks the run done.
                expect(load).toHaveBeenCalledTimes(DUE_RELOADS);
                expect(model.chatModel.sendBlockedReason).toBeNull();
                expect(model.chatModel.composerModel.getStatus().action).toBe('refreshStatus');
            });

            it('offers Refresh Status, and never checks, with statusRefreshMs null', async () => {
                const {model, store} = await openRunning({statusRefreshMs: null}),
                    list = vi.spyOn(store, 'listThreadsAsync');

                await vi.advanceTimersByTimeAsync(15_000);

                expect(list).not.toHaveBeenCalled();
                expect(model.chatModel.composerModel.getStatus().action).toBe('refreshStatus');
            });
        });

        describe('a thread the list shows working', () => {
            const QUESTION = [{role: 'user' as const, content: 'Rates?'}],
                DONE = [...QUESTION, {role: 'assistant' as const, content: 'Flat.'}];

            function useFakeClock() {
                vi.useFakeTimers({
                    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']
                });
                onTestFinished(() => {
                    vi.useRealTimers();
                });
            }

            it('stops showing a thread that is not open as working, once its run ends', async () => {
                useFakeClock();
                const {model, store} = setup();
                store.saveThread({id: 't9', isRunning: true, messages: QUESTION});
                await model.loadAsync();
                await model.selectThreadAsync('t1');
                expect(model.runningThreadIds).toEqual(['t9']);

                store.saveThread({id: 't9', isRunning: false, messages: DONE});
                await vi.advanceTimersByTimeAsync(5_000);

                expect(model.runningThreadIds).toEqual([]);
            });

            it('stops showing an open thread as working, once its history shows the reply and its run ends', async () => {
                useFakeClock();
                const {model, store} = setup();
                store.saveThread({id: 't9', isRunning: true, messages: DONE});
                await model.loadAsync();
                await model.selectThreadAsync('t9');
                // The reply shows done, so the chat does not wait on it.
                expect(model.chatModel.isRunningOnServer).toBe(false);
                expect(model.runningThreadIds).toEqual(['t9']);

                store.saveThread({id: 't9', isRunning: false});
                await vi.advanceTimersByTimeAsync(5_000);

                expect(model.runningThreadIds).toEqual([]);
            });

            it('keeps a thread working while its run goes on, and stops checking once none is', async () => {
                useFakeClock();
                const {model, store} = setup();
                store.saveThread({id: 't9', isRunning: true, messages: QUESTION});
                await model.loadAsync();
                const list = vi.spyOn(store, 'listThreadsAsync');

                await vi.advanceTimersByTimeAsync(10_000);
                expect(list).toHaveBeenCalled();
                expect(model.runningThreadIds).toEqual(['t9']);

                store.saveThread({id: 't9', isRunning: false, messages: DONE});
                await vi.advanceTimersByTimeAsync(5_000);
                expect(model.runningThreadIds).toEqual([]);

                list.mockClear();
                await vi.advanceTimersByTimeAsync(30_000);
                expect(list).not.toHaveBeenCalled();
            });

            it('stops checking on a thread after statusRefreshTimeoutMs', async () => {
                useFakeClock();
                const {model, store} = setup({statusRefreshTimeoutMs: 12_000});
                store.saveThread({id: 't9', isRunning: true, messages: QUESTION});
                await model.loadAsync();
                const list = vi.spyOn(store, 'listThreadsAsync');

                await vi.advanceTimersByTimeAsync(15_000);
                expect(list).toHaveBeenCalled();
                list.mockClear();

                await vi.advanceTimersByTimeAsync(30_000);
                expect(list).not.toHaveBeenCalled();
                expect(model.runningThreadIds).toEqual(['t9']);
            });

            it('makes no checks while the page is hidden', async () => {
                useFakeClock();
                const isVisible = observable.box(false);
                vi.spyOn(XH, 'pageIsVisible', 'get').mockImplementation(() => isVisible.get());
                const {model, store} = setup();
                store.saveThread({id: 't9', isRunning: true, messages: QUESTION});
                await model.loadAsync();
                const list = vi.spyOn(store, 'listThreadsAsync');

                await vi.advanceTimersByTimeAsync(30_000);

                expect(list).not.toHaveBeenCalled();
            });

            it('makes no checks with statusRefreshMs null', async () => {
                useFakeClock();
                const {model, store} = setup({statusRefreshMs: null});
                store.saveThread({id: 't9', isRunning: true, messages: QUESTION});
                await model.loadAsync();
                const list = vi.spyOn(store, 'listThreadsAsync');

                await vi.advanceTimersByTimeAsync(30_000);

                expect(list).not.toHaveBeenCalled();
            });

            it('makes no checks for a turn that streams here', async () => {
                useFakeClock();
                const gates = new TurnGates(),
                    {model, store} = setup({respond: gates.respond});
                await model.selectThreadAsync('t1');
                const send = model.chatModel.sendAsync('Next?');
                await vi.advanceTimersByTimeAsync(0);
                store.saveThread({id: 't1', isRunning: true});
                await model.loadAsync();
                const list = vi.spyOn(store, 'listThreadsAsync');

                await vi.advanceTimersByTimeAsync(30_000);

                expect(list).not.toHaveBeenCalled();
                gates.open('t1');
                await send;
            });
        });

        it('refreshes the thread list along with the status', async () => {
            const {model, store} = setup();
            store.saveThread({id: 't1', isRunning: true});
            await model.selectThreadAsync('t1');
            await model.loadAsync();
            expect(model.runningThreadIds).toEqual(['t1']);

            // The server finished the run while the chat was not following it.
            store.saveThread({id: 't1', isRunning: false});
            await model.chatModel.refreshStatusAsync();

            expect(model.runningThreadIds).toEqual([]);
        });

        it('opens a thread with the run options of its last question', async () => {
            const {model} = setup({
                store: new LocalChatThreadStore({
                    threads: [
                        {
                            id: 't9',
                            title: 'Escrow',
                            lastActivityAt: NOW,
                            messages: [
                                {
                                    id: 'u1',
                                    role: 'user',
                                    content: 'Escrow rules?',
                                    metadata: {runOptions: {documentIds: ['d1']}}
                                },
                                {id: 'a1', role: 'assistant', content: 'They say...'}
                            ]
                        }
                    ]
                })
            });

            await model.selectThreadAsync('t9');

            expect(model.chatModel.runOptions).toEqual({documentIds: ['d1']});
        });
    });

    describe('feedback', () => {
        it("gives each chat the store's feedback submitter", async () => {
            const {model, store} = setup();
            await model.selectThreadAsync('t1');

            await model.chatModel.submitFeedbackAsync('t1-a1', 'positive');

            expect(store.calls.find(it => it.method === 'submitFeedbackAsync').args[0]).toEqual({
                threadId: 't1',
                messageId: 't1-a1',
                serverId: null,
                runId: null,
                rating: 'positive',
                comment: null
            });
            expect(store.getThread('t1').messages[1].metadata.feedback).toEqual({
                rating: 'positive'
            });
        });

        it('keeps a feedback comment the user typed across a thread switch', async () => {
            const {model} = setup(),
                draft = {
                    rating: 'negative' as const,
                    comment: 'The figures are stale.',
                    isPending: true,
                    isSending: false,
                    error: null
                };
            await model.selectThreadAsync('t1');
            model.chatModel.setFeedbackDraft('t1-a1', draft);
            model.chatModel.setFeedbackDraft('t1-u1', {...draft, isSending: true});

            await model.selectThreadAsync('t2');
            await model.selectThreadAsync('t1');

            // A comment that was sending has left the form, and does not come back.
            expect(model.chatModel.feedbackDrafts).toEqual({'t1-a1': draft});
        });

        it('keeps a feedback comment on a new thread whose history comes back under server ids', async () => {
            const {model, store} = setup({
                    respond: () => [
                        {
                            type: 'CUSTOM',
                            name: 'xh.chat.message',
                            value: {role: 'assistant', serverId: 'srv-a1'}
                        },
                        ...textEvents('The answer.')
                    ]
                }),
                chatModel = model.newThread(),
                {threadId} = chatModel;
            await chatModel.sendAsync('A question');
            // The backend keeps the turn under its own ids.
            store.saveThread({
                id: threadId,
                messages: [
                    {id: 'srv-u1', role: 'user', content: 'A question'},
                    {id: 'srv-a1', role: 'assistant', content: 'The answer.'}
                ]
            });
            const draft = {
                rating: 'negative' as const,
                comment: 'Missing the 2025 update.',
                isPending: true,
                isSending: false,
                error: null
            };
            chatModel.setFeedbackDraft(chatModel.lastMessage.id, draft);

            await model.selectThreadAsync('t1');
            await model.selectThreadAsync(threadId);

            expect(model.chatModel.feedbackDrafts).toEqual({'srv-a1': draft});
        });

        it("matches a reply's own server id before a part id that another reply shares", async () => {
            const {model, store} = setup({
                    respond: () => [
                        {
                            type: 'CUSTOM',
                            name: 'xh.chat.message',
                            value: {role: 'assistant', serverId: 'srv-a2'}
                        },
                        ...textEvents('The answer.', {messageId: 'msg-1'})
                    ]
                }),
                chatModel = model.newThread(),
                {threadId} = chatModel;
            await chatModel.sendAsync('A question');
            // An earlier reply comes back under the id that the streamed part carried.
            store.saveThread({
                id: threadId,
                messages: [
                    {id: 'srv-u1', role: 'user', content: 'Earlier'},
                    {id: 'msg-1', role: 'assistant', content: 'Earlier answer.'},
                    {id: 'srv-u2', role: 'user', content: 'A question'},
                    {id: 'srv-a2', role: 'assistant', content: 'The answer.'}
                ]
            });
            const draft = {
                rating: 'negative' as const,
                comment: 'Wrong year.',
                isPending: true,
                isSending: false,
                error: null
            };
            chatModel.setFeedbackDraft(chatModel.lastMessage.id, draft);

            await model.selectThreadAsync('t1');
            await model.selectThreadAsync(threadId);

            expect(model.chatModel.feedbackDrafts).toEqual({'srv-a2': draft});
        });

        it('keeps an open feedback comment when the thread reloads', async () => {
            const {model} = setup(),
                draft = {
                    rating: 'negative' as const,
                    comment: 'Too vague.',
                    isPending: true,
                    isSending: false,
                    error: null
                };
            await model.selectThreadAsync('t1');
            model.chatModel.setFeedbackDraft('t1-a1', draft);

            await model.reloadThreadAsync();

            expect(model.chatModel.feedbackDrafts).toEqual({'t1-a1': draft});
        });

        it("leaves a chat's own feedback submitter in place", async () => {
            const submitAsync = vi.fn(async () => {}),
                {model, store} = setup({chat: {feedback: {submitAsync}}});
            await model.selectThreadAsync('t1');

            await model.chatModel.submitFeedbackAsync('t1-a1', 'negative');

            expect(submitAsync).toHaveBeenCalledOnce();
            expect(store.calls.map(it => it.method)).not.toContain('submitFeedbackAsync');
        });
    });
});

//------------------
// Helpers
//------------------
const NOW = Date.now();

const THREADS: LocalChatThread[] = [
    {
        id: 't1',
        title: 'Budget review',
        lastActivityAt: NOW - 1000,
        messages: [
            {id: 't1-u1', role: 'user', content: 'Hi'},
            {id: 't1-a1', role: 'assistant', content: 'Hello! How can I help?'}
        ]
    },
    {
        id: 't2',
        title: 'Travel plans',
        lastActivityAt: NOW - 2000,
        messages: [
            {id: 't2-u1', role: 'user', content: 'Plan a trip'},
            {id: 't2-a1', role: 'assistant', content: 'Where to?'}
        ]
    },
    {id: 't3', title: 'Q3 forecast', lastActivityAt: NOW - 3000, messages: []}
];

type Respond = (
    request: ChatRunRequest,
    context: ScriptedRequestContext
) => ScriptedResponse | Promise<ScriptedResponse>;

interface SetupConfig extends Partial<Omit<ChatThreadsConfig, 'createChatModel' | 'store'>> {
    store?: LocalChatThreadStore;
    respond?: Respond;
    chat?: Partial<ChatModelConfig>;
}

function setup({
    store = new LocalChatThreadStore({threads: THREADS}),
    respond = request => textEvents(`Reply in ${request.threadId}`),
    chat = {},
    ...config
}: SetupConfig = {}) {
    const transport = new ScriptedChatTransport({respond, delayMs: 0}),
        model = new ChatThreadsModel({
            store,
            createChatModel: ({threadId}) =>
                new ChatModel({transport, threadId, historyMode: 'server', ...chat}),
            ...config
        });
    onTestFinished(() => model.destroy());
    return {model, store, transport};
}

/** Responses that wait, by thread, until the test opens them. */
class TurnGates {
    private gates = new Map<string, {promise: Promise<void>; open: () => void}>();

    constructor(
        private readonly events: (threadId: string) => ChatEvent[] = threadId =>
            textEvents(`Reply in ${threadId}`)
    ) {}

    respond: Respond = request => this.gated(request.threadId);

    open(threadId: string) {
        this.gate(threadId).open();
    }

    private gate(threadId: string) {
        if (!this.gates.has(threadId)) {
            let open: () => void;
            const promise = new Promise<void>(resolve => (open = resolve));
            this.gates.set(threadId, {promise, open});
        }
        return this.gates.get(threadId);
    }

    private async *gated(threadId: string): AsyncGenerator<ChatEvent> {
        await this.gate(threadId).promise;
        yield* this.events(threadId);
    }
}

/** A `titleThreadAsync` whose calls wait until the test resolves or fails the latest one. */
class TitleGate {
    private pending: {resolve: (title: string) => void; reject: (e: Error) => void} = null;

    readonly fn = vi.fn(
        () =>
            new Promise<string>((resolve, reject) => {
                this.pending = {resolve, reject};
            })
    );

    async resolve(title: string) {
        this.pending.resolve(title);
        await wait();
    }

    async fail(e: Error) {
        this.pending.reject(e);
        await wait();
    }
}

function runStarted(threadId: string): ChatEvent {
    return {type: 'RUN_STARTED', threadId, runId: 'run-1'};
}

function savedDraft(threadId: string) {
    return XH.localStorageService.get(`xhChat.draft.${threadId}`, null);
}

function ids(threads: {id: string}[]): string[] {
    return threads.map(it => it.id);
}

function texts(chatModel: ChatModel): string[] {
    return chatModel.messages.map(it => it.text);
}

function renameCalls(store: LocalChatThreadStore) {
    return store.calls.filter(it => it.method === 'renameThreadAsync').map(it => it.args);
}

function listCalls(store: LocalChatThreadStore) {
    return store.calls.filter(it => it.method === 'listThreadsAsync').map(it => it.args[0]);
}

function spyHandleException() {
    const ret = vi.spyOn(XH, 'handleException').mockImplementation(() => {});
    onTestFinished(() => ret.mockRestore());
    return ret;
}
