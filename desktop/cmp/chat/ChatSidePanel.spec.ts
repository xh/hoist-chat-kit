import {act, fireEvent, render, screen} from '@testing-library/react';
import {useEffect, useState} from 'react';
import {button} from '@xh/hoist/cmp/button';
import {div} from '@xh/hoist/cmp/layout';
import {hoistCmp, type HoistProps, XH} from '@xh/hoist/core';
import {Icon} from '@xh/hoist/icon';
import {observable, runInAction} from '@xh/hoist/mobx';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {beforeAll, beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
    chatAnnouncer,
    type ChatContentRequest,
    type ChatDocumentRenderer,
    type ChatDocumentStatus,
    ChatSidePanelModel,
    type ChatTableRequest
} from '../../../core';
import {ChatArtifactRegistry} from '../../../genui';
import {chatUiExpandButton, chatUiFrame} from '../genui/ChatUiFrame';
import {chatSidePanel} from './ChatSidePanel';

/**
 * The side panel's frame around the app's document viewer (P3). Users rely on Close working in
 * every state, returning focus to the citation, on status that sits in a strip and never covers the document, and on a
 * failure offering only the actions that can work. Apps rely on the kit drawing no document.
 */
describe('ChatSidePanel', () => {
    beforeAll(() => initTestAppAsync());
    beforeEach(() => chatAnnouncer.clear());

    it('renders nothing with no request open, or no viewer', () => {
        const {container} = render(chatSidePanel({model: panel()}));
        expect(container.querySelector('.xh-chat-side-panel')).toBeNull();
    });

    it("frames the app's viewer with the title and Close, and no Back", () => {
        const renderer = vi.fn(() => div({className: 'app-viewer', children: 'PDF'})),
            model = panel(renderer);
        model.open(request(), opener());
        render(chatSidePanel({model}));

        expect(screen.getByText('Reserves Policy')).toBeTruthy();
        expect(document.querySelector('.app-viewer')).toBeTruthy();
        expect(renderer).toHaveBeenCalledWith(model.request, model);
        expect(screen.queryByRole('button', {name: /^Back/})).toBeNull();
        expect(screen.getByRole('button', {name: 'Close'})).toBeTruthy();
    });

    it('shows the page only once the viewer reports one', () => {
        const model = panel();
        model.open(request());
        const {container} = render(chatSidePanel({model}));
        const pageLabel = () => container.querySelector('.xh-chat-side-panel__page');

        expect(pageLabel()).toBeNull();

        setStatus(model, {state: 'located'});
        expect(pageLabel()).toBeNull();

        setStatus(model, {state: 'located', page: 3});
        expect(pageLabel().textContent).toBe('Page 3');
        // In a Hoist toolbar, which Panel builds only from an array of items.
        expect(pageLabel().closest('.xh-toolbar')).toBeTruthy();

        setStatus(model, {state: 'located', page: 3, pageCount: 12});
        expect(pageLabel().textContent).toBe('Page 3 of 12');
    });

    it('closes on Close or Esc, returning focus to the citation', () => {
        const model = panel(),
            citation = opener();
        model.open(request(), citation);
        render(chatSidePanel({model}));

        fireEvent.keyDown(screen.getByRole('button', {name: 'Close'}), {key: 'Escape'});
        expect(model.request).toBeNull();
        expect(document.activeElement).toBe(citation);
    });

    it('masks the body only while opening', () => {
        const model = panel();
        model.open(request());
        const {container} = render(chatSidePanel({model}));

        setStatus(model, {state: 'opening'});
        expect(container.textContent).toContain('Opening document…');

        setStatus(model, {state: 'locating', page: 1, pageCount: 22});
        expect(container.textContent).not.toContain('Opening document…');
        expect(strip(container).textContent).toBe('Locating passage…');
        expect(screen.getByText('Page 1 of 22')).toBeTruthy();
    });

    it('shows the strip for a likely page and a passage not located, with Copy Excerpt', () => {
        const model = panel();
        model.open(request());
        const {container} = render(chatSidePanel({model}));

        setStatus(model, {state: 'likelyPage', page: 7, pageCount: 22});
        expect(strip(container).textContent).toContain('Opened the most likely page.');
        expect(screen.getByRole('button', {name: 'Copy Excerpt'})).toBeTruthy();

        setStatus(model, {state: 'notLocated', page: 1, pageCount: 22});
        expect(strip(container).classList).toContain('xh-chat-side-panel__strip--warning');
        expect(strip(container).textContent).toContain("Couldn't locate the passage.");

        const announce = vi.spyOn(chatAnnouncer, 'announce');
        onTestFinished(() => announce.mockRestore());
        setStatus(model, {state: 'located', page: 7, pageCount: 22});
        expect(strip(container)).toBeNull();
        expect(announce).toHaveBeenCalledExactlyOnceWith('Passage on page 7', 'polite');
    });

    it('shows the document plainly, with nothing announced, for a viewer that reports no status once it shows', () => {
        const model = panel();
        model.open(request());
        const {container} = render(chatSidePanel({model}));
        setStatus(model, {state: 'opening'});

        const announce = vi.spyOn(chatAnnouncer, 'announce');
        onTestFinished(() => announce.mockRestore());
        setStatus(model, null);

        expect(container.textContent).not.toContain('Opening document…');
        expect(strip(container)).toBeNull();
        expect(announce).not.toHaveBeenCalled();
    });

    it('speaks through the announcer, with no live region of its own', () => {
        const model = panel();
        model.open(request());
        const {container} = render(chatSidePanel({model}));

        setStatus(model, {state: 'error', error: {httpStatus: 404}});

        expect(chatAnnouncer.assertive?.text).toBe(
            "Couldn't open Reserves Policy. This document no longer exists."
        );
        expect(container.querySelector('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    });

    it('offers Retry for a server error, and no Retry for a 403, saying why', () => {
        const retry = vi.fn(),
            model = panel();
        model.open(request());
        render(chatSidePanel({model}));

        setStatus(model, {state: 'error', error: {httpStatus: 503, retry}});
        expect(screen.getByText("Couldn't open Reserves Policy")).toBeTruthy();
        fireEvent.click(screen.getByRole('button', {name: 'Retry'}));
        expect(retry).toHaveBeenCalled();

        setStatus(model, {state: 'error', error: {httpStatus: 403, retry}});
        expect(screen.getByText("You don't have access to this document.")).toBeTruthy();
        expect(screen.queryByRole('button', {name: 'Retry'})).toBeNull();
        // Close works in every state.
        expect(screen.getByRole('button', {name: 'Close'})).toBeTruthy();
    });

    it('offers Download in place of Retry for a file that arrived but cannot show', () => {
        const download = vi.fn(),
            model = panel();
        model.open(request());
        render(chatSidePanel({model}));

        setStatus(model, {state: 'error', error: {download, retry: vi.fn()}});
        expect(screen.queryByRole('button', {name: 'Retry'})).toBeNull();
        fireEvent.click(screen.getByRole('button', {name: 'Download'}));
        expect(download).toHaveBeenCalled();
    });

    it('keeps one viewer for one document, and replaces it for another', () => {
        const mounts: string[] = [],
            model = panel(({source}) => testViewer({id: source.id, mounts}));
        model.open(request());
        render(chatSidePanel({model}));

        act(() => model.open({...request(), citation: 3, passage: 'Another passage'}));
        act(() => model.open({...request(), source: {type: 'source', id: 'd9', title: 'Other'}}));
        expect(mounts).toEqual(['d2', 'd9']);
    });

    describe('app content', () => {
        it("frames the app's content with its title and Close, which returns to the opener", () => {
            const model = panel(null),
                card = opener();
            model.open(
                {
                    type: 'content',
                    title: 'Exposure',
                    render: () => div({className: 'app-widget', children: 'Widget'})
                },
                card
            );
            render(chatSidePanel({model}));

            expect(screen.getByRole('complementary', {name: 'Exposure'})).toBeTruthy();
            expect(document.querySelector('.app-widget')).toBeTruthy();

            fireEvent.keyDown(screen.getByRole('button', {name: 'Close'}), {key: 'Escape'});
            expect(model.request).toBeNull();
            expect(document.activeElement).toBe(card);
        });

        it('mounts the content afresh for each request', () => {
            const mounts: string[] = [],
                model = panel(null),
                content = () => ({
                    type: 'content' as const,
                    render: () => testViewer({id: 'a', mounts})
                });
            model.open(content());
            render(chatSidePanel({model}));

            act(() => model.open(content()));
            expect(mounts).toEqual(['a', 'a']);
        });

        it('shows an error in the content in its place, and keeps Close', () => {
            const handleException = vi.spyOn(XH, 'handleException').mockImplementation(() => {}),
                consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
            onTestFinished(() => {
                handleException.mockRestore();
                consoleError.mockRestore();
            });
            const model = panel(null);
            model.open({
                type: 'content',
                title: 'Exposure',
                render: () => {
                    throw new Error('Model destroyed');
                }
            });
            render(chatSidePanel({model}));

            expect(screen.getByText('This part could not be displayed.')).toBeTruthy();
            fireEvent.click(screen.getByRole('button', {name: 'Close'}));
            expect(model.request).toBeNull();
        });

        it("opens from an app card's Expand button, which shows as active while the panel shows it", () => {
            const model = panel(null);
            render(div(appCard({panelModel: model}), chatSidePanel({model})));
            const expand = () => screen.getByRole('button', {name: 'Expand Exposure'});

            fireEvent.click(expand());
            expect(document.querySelector('.app-widget')).toBeTruthy();
            expect(expand().classList).toContain('xh-button--active');

            act(() => model.close());
            expect(expand().classList).not.toContain('xh-button--active');
        });

        it('shows the card as closed while the panel has no room, with its request still open', () => {
            const hasRoom = observable.box(true),
                model = new ChatSidePanelModel({hasRoom: () => hasRoom.get()});
            onTestFinished(() => model.destroy());
            render(div(appCard({panelModel: model}), chatSidePanel({model})));

            fireEvent.click(screen.getByRole('button', {name: 'Expand Exposure'}));
            expect(document.querySelector('.app-placeholder')).toBeTruthy();

            act(() => runInAction(() => hasRoom.set(false)));
            expect(model.request).not.toBeNull();
            expect(document.querySelector('.app-placeholder')).toBeNull();
            expect(screen.queryByRole('button', {name: 'Expand Exposure'})).toBeNull();
        });

        it("shows the app's header items, and labels Close, as it chooses for the request open", () => {
            const model = panel(null),
                card = opener(),
                content = (title: string): ChatContentRequest => ({
                    type: 'content',
                    title,
                    render: () => div(title)
                });
            model.open(content('Exposure'), card);
            render(appHost({panelModel: model}));

            expect(headerButtons()).toEqual(['Save as Report', 'Restore']);
            fireEvent.click(screen.getByRole('button', {name: 'Restore'}));
            expect(model.request).toBeNull();
            expect(document.activeElement).toBe(card);

            act(() => model.open(content('Exposure'), card));
            fireEvent.keyDown(screen.getByRole('button', {name: 'Restore'}), {key: 'Escape'});
            expect(model.request).toBeNull();
            expect(document.activeElement).toBe(card);

            act(() => model.open(content('Notes')));
            expect(headerButtons()).toEqual(['Close']);
        });
    });

    describe('tables and charts', () => {
        beforeEach(() => vi.stubGlobal('ResizeObserver', NoopResizeObserver));

        it("shows the app's header items before Close on a table", () => {
            const model = panel(null);
            model.open(tableRequest());
            render(
                chatSidePanel({
                    model,
                    panelProps: {headerItems: [appButton('Download')]}
                })
            );

            expect(headerButtons()).toEqual(['Download', 'Close']);
        });

        it('renders a table request as the full grid, with Close returning to the card', async () => {
            const model = panel(null),
                card = opener();
            model.open(tableRequest(), card);
            const {container} = render(chatSidePanel({model}));

            expect(screen.getByRole('complementary', {name: 'Positions'})).toBeTruthy();
            expect(container.querySelector('.xh-chat-ui-table-view')).toBeTruthy();
            await screen.findByText('2 rows');

            fireEvent.keyDown(screen.getByRole('button', {name: 'Close'}), {key: 'Escape'});
            expect(model.request).toBeNull();
            expect(document.activeElement).toBe(card);
        });

        it('renders a chart request as the expanded chart, with its switchers', () => {
            const model = panel(null);
            model.open({
                ...tableRequest(),
                type: 'chart',
                view: {type: 'line', x: 'symbol', y: ['qty']}
            });
            const {container} = render(chatSidePanel({model}));

            expect(container.querySelector('.xh-chat-ui-chart-view')).toBeTruthy();
            expect(screen.getByRole('radio', {name: 'Column'})).toBeTruthy();
        });

        it('renders nothing for a table request without a registry', () => {
            const model = panel(null);
            model.open({type: 'table', artifactId: 'pos'});
            const {container} = render(chatSidePanel({model}));
            expect(container.querySelector('.xh-chat-side-panel')).toBeNull();
        });
    });
});

// A viewer that records each mount.
interface TestViewerProps extends HoistProps {
    id: string;
    mounts: string[];
}

const testViewer = hoistCmp.factory<TestViewerProps>({
    displayName: 'TestViewer',
    model: false,
    render({id, mounts}) {
        useEffect(() => {
            mounts.push(id);
        }, [id, mounts]);
        return div(id);
    }
});

// An app that hosts the panel, with an action for the requests it understands.
const appHost = hoistCmp.factory<HoistProps & {panelModel: ChatSidePanelModel}>({
    displayName: 'AppHost',
    model: false,
    render({panelModel}) {
        const {request} = panelModel,
            canSave = request?.type === 'content' && request.title === 'Exposure';
        return chatSidePanel({
            model: panelModel,
            panelProps: {headerItems: canSave ? [appButton('Save as Report')] : []},
            closeButtonProps: canSave ? {icon: Icon.collapse(), tooltip: 'Restore'} : null
        });
    }
});

function appButton(name: string) {
    return button({key: name, text: name});
}

function headerButtons(): string[] {
    return Array.from(document.querySelectorAll('.xh-panel-header button')).map(
        it => it.getAttribute('aria-label') ?? it.textContent
    );
}

// An app's card that expands its own content with the kit's Expand button, as the core README
// shows, and draws a placeholder while the panel shows it.
const appCard = hoistCmp.factory<HoistProps & {panelModel: ChatSidePanelModel}>({
    displayName: 'AppCard',
    model: false,
    render({panelModel}) {
        const [request] = useState<ChatContentRequest>(() => ({
                type: 'content',
                title: 'Exposure',
                render: () => div({className: 'app-widget', children: 'Widget'})
            })),
            isOpen = panelModel.hasRoom && panelModel.request === request;
        return chatUiFrame({
            title: 'Exposure',
            headerItems: panelModel.hasRoom
                ? [
                      chatUiExpandButton({
                          title: 'Exposure',
                          isActive: isOpen,
                          onClick: opener => panelModel.open(request, opener)
                      })
                  ]
                : [],
            children: isOpen ? div({className: 'app-placeholder'}) : null
        });
    }
});

function panel(documentRenderer: ChatDocumentRenderer = () => div('Viewer')) {
    const ret = new ChatSidePanelModel({documentRenderer});
    onTestFinished(() => ret.destroy());
    return ret;
}

function request() {
    return {
        type: 'document' as const,
        source: {type: 'source' as const, id: 'd2', title: 'Reserves Policy'},
        citation: 2,
        passage: 'Six months of reserves.'
    };
}

function opener(): HTMLButtonElement {
    const ret = document.createElement('button');
    document.body.appendChild(ret);
    onTestFinished(() => ret.remove());
    return ret;
}

function setStatus(model: ChatSidePanelModel, status: ChatDocumentStatus) {
    act(() => model.setDocumentStatus(status));
}

function strip(container: HTMLElement): HTMLElement {
    return container.querySelector('.xh-chat-side-panel__strip');
}

function tableRequest(): ChatTableRequest {
    const registry = new ChatArtifactRegistry({
        artifacts: [
            {
                id: 'pos',
                columns: [
                    {name: 'symbol', type: 'string'},
                    {name: 'qty', type: 'number'}
                ],
                rows: [
                    {symbol: 'AAPL', qty: 1},
                    {symbol: 'MSFT', qty: 2}
                ],
                totalRows: 2
            }
        ]
    });
    onTestFinished(() => registry.destroy());
    return {type: 'table', artifactId: 'pos', registry, title: 'Positions'};
}

// jsdom has no layout, and so no ResizeObserver.
class NoopResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
}
