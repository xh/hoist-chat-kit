import {isFinite} from 'lodash';
import {type KeyboardEvent, type ReactNode, useEffect} from 'react';
import {errorMessage} from '@xh/hoist/cmp/error';
import {div, span} from '@xh/hoist/cmp/layout';
import {mask} from '@xh/hoist/cmp/mask';
import {hoistCmp, HoistModel, type HoistProps, useLocalModel, uses} from '@xh/hoist/core';
import {button, type ButtonProps} from '@xh/hoist/cmp/button';
import {panel, type PanelProps} from '@xh/hoist/desktop/cmp/panel';
import {Icon} from '@xh/hoist/icon';
import {action, observable} from '@xh/hoist/mobx';
import {
    type ChatAnnouncePoliteness,
    chatAnnouncer,
    type ChatContentRequest,
    type ChatDocumentError,
    type ChatDocumentRequest,
    type ChatDocumentStatus,
    ChatSidePanelModel
} from '../../../core';
import {getSourceFileName, isWebUrl, openSourceUrl} from '../../../impl/SourceUtils';
import {chatUiCategoryChartView} from '../genui/ChatUiCategoryChartView';
import {chatUiXYChartView} from '../genui/ChatUiXYChartView';
import {chatUiChartView} from '../genui/ChatUiChartView';
import {chatUiTimeSeriesChartView} from '../genui/ChatUiTimeSeriesChartView';
import {chatUiTableView} from '../genui/ChatUiTableView';
import '../../../styles/vars.scss';
import './ChatSidePanel.scss';
import {chatCopyButton} from './ChatCopyButton';
import {chatErrorBoundary} from './ChatErrorBoundary';
import {formatHost} from './impl/ChatFormat';
import {chatSpinner} from '../../impl/ChatLiveCues';

/** Props for {@link ChatSidePanel}. */
export interface ChatSidePanelProps extends HoistProps<ChatSidePanelModel> {
    /**
     * Props for the frame's Hoist `Panel`, such as a `PanelModel` that sizes it beside the chat.
     * The frame sets the title, icon, toolbar and content. `headerItems` show before the frame's
     * own buttons and Close - read the model's `request` to choose them for the request open.
     */
    panelProps?: Omit<PanelProps, 'title' | 'icon' | 'tbar' | 'item' | 'items'>;

    /**
     * Props for the frame's Close button, such as an `icon` and `tooltip` that name it Restore for
     * content the app shows as its card, maximized. The tooltip also names the button for assistive
     * tech. Clicking it, or Esc, still closes the panel. Read the model's `request` to choose them
     * for the request open. Default an icon-only button with the tooltip "Close".
     */
    closeButtonProps?: Omit<ButtonProps, 'onClick'>;
}

/**
 * The frame of the side panel's open request: a Hoist `Panel` with the request's title, Close and
 * the content. Renders nothing with no request open, or one it cannot render.
 *
 * A table renders as the full Hoist grid of a result card, which pages through the artifact - see
 * `ChatUiTableView`. A chart renders as the expanded chart, with switchers for its type and axes -
 * see `ChatUiChartView`.
 *
 * For a document, the content is the app's `documentRenderer`, and the frame shows the viewer's
 * progress, as the viewer reports it with `setDocumentStatus()`: a mask while the document opens,
 * a status strip under the toolbar while it locates the passage or could not, the page if the
 * viewer reports one, and a failure with only the actions that can work. The kit draws no
 * document itself.
 *
 * For app content, the body is the request's `render`, mounted afresh for each request. An error
 * thrown as it renders shows a note in its place, as in a message.
 *
 * Close - or Esc with focus in the panel - closes it and returns focus to the element that opened
 * it.
 */
export const [ChatSidePanel, chatSidePanel] = hoistCmp.withFactory<ChatSidePanelProps>({
    displayName: 'ChatSidePanel',
    model: uses(ChatSidePanelModel),
    className: 'xh-chat-side-panel',

    render({model, className, panelProps, closeButtonProps}, ref) {
        const {request} = model;
        if (!request || !model.canRender(request)) return null;

        const frameProps: FrameProps = {panelProps, closeButtonProps};

        let label: string, item: ReactNode;
        switch (request.type) {
            case 'document':
                label = getTitle(request) ?? 'Document';
                item = documentFrame({model, request, ...frameProps});
                break;
            case 'table':
                label = request.title || 'Table';
                item = chatUiTableView({
                    // A new request starts a new grid.
                    key: getRequestKey(request),
                    request,
                    panelProps: {
                        ...panelProps,
                        title: label,
                        icon: Icon.grid(),
                        headerItems: headerItems(model, frameProps)
                    }
                });
                break;
            case 'chart':
                label = request.title || 'Chart';
                item = chatUiChartView({
                    key: getRequestKey(request),
                    request,
                    panelProps: {
                        ...panelProps,
                        title: label,
                        icon: Icon.chartLine(),
                        headerItems: headerItems(model, frameProps)
                    }
                });
                break;
            case 'timeSeriesChart':
                label = request.title || 'Chart';
                item = chatUiTimeSeriesChartView({
                    key: getRequestKey(request),
                    request,
                    panelProps: {
                        ...panelProps,
                        title: label,
                        icon: Icon.chartLine(),
                        headerItems: headerItems(model, frameProps)
                    }
                });
                break;
            case 'categoryChart':
                label = request.title || 'Chart';
                item = chatUiCategoryChartView({
                    key: getRequestKey(request),
                    request,
                    panelProps: {
                        ...panelProps,
                        title: label,
                        icon: Icon.chartBar(),
                        headerItems: headerItems(model, frameProps)
                    }
                });
                break;
            case 'xyChart':
                label = request.title || 'Chart';
                item = chatUiXYChartView({
                    key: getRequestKey(request),
                    request,
                    panelProps: {
                        ...panelProps,
                        title: label,
                        icon: Icon.chartLine(),
                        headerItems: headerItems(model, frameProps)
                    }
                });
                break;
            case 'content':
                label = request.title || 'Content';
                item = contentFrame({key: getRequestKey(request), model, request, ...frameProps});
                break;
        }

        return div({
            ref,
            className,
            role: 'complementary',
            'aria-label': label,
            onKeyDown: (e: KeyboardEvent) => onFrameKeyDown(e, model),
            children: item
        });
    }
});

//------------------
// Implementation
//------------------
// After this long opening, the mask says it is still opening.
const STILL_OPENING_MS = 10_000;

class DocumentFrameLocalModel extends HoistModel {
    override xhImpl = true;

    @observable accessor isSlow = false;

    override onLinked() {
        const panelModel = this.componentProps.model as ChatSidePanelModel;
        this.addReaction({
            track: () => [panelModel.request, panelModel.documentStatus?.state],
            run: ([, state]) => {
                clearTimeout(this.timer);
                this.setSlow(false);
                if (state === 'opening') {
                    this.timer = setTimeout(() => this.setSlow(true), STILL_OPENING_MS);
                }
            },
            fireImmediately: true
        });
    }

    @action
    setSlow(isSlow: boolean) {
        this.isSlow = isSlow;
    }

    override destroy() {
        clearTimeout(this.timer);
        super.destroy();
    }

    private timer: ReturnType<typeof setTimeout>;
}

type FrameProps = Pick<ChatSidePanelProps, 'panelProps' | 'closeButtonProps'>;

interface DocumentFrameProps extends HoistProps, FrameProps {
    model: ChatSidePanelModel;
    request: ChatDocumentRequest;
}

const documentFrame = hoistCmp.factory<DocumentFrameProps>({
    displayName: 'ChatDocumentFrame',

    render({model, request, panelProps, closeButtonProps}) {
        const impl = useLocalModel(DocumentFrameLocalModel),
            {source, passage} = request,
            status = model.documentStatus,
            state = status?.state,
            title = getTitle(request),
            isError = state === 'error',
            {text: spoken, politeness} = getAnnouncement(status, title) ?? {};
        useEffect(() => {
            if (spoken) chatAnnouncer.announce(spoken, politeness);
        }, [spoken, politeness]);

        return panel({
            ...panelProps,
            title,
            icon: getSourceFileName(source)
                ? Icon.fileIcon({filename: getSourceFileName(source)})
                : Icon.file(),
            headerItems: headerItems(
                model,
                {panelProps, closeButtonProps},
                !isError && isWebUrl(source.url)
                    ? button({
                          key: 'newTab',
                          icon: Icon.openExternal(),
                          tooltip: 'Open in New Tab',
                          'aria-label': 'Open in New Tab',
                          onClick: () => openSourceUrl(source)
                      })
                    : null
            ),
            tbar: pageItems(status),
            mask:
                state === 'opening'
                    ? mask({
                          isDisplayed: true,
                          spinner: false,
                          message: span({
                              className: 'xh-chat-side-panel__opening',
                              children: [
                                  chatSpinner(),
                                  impl.isSlow && status.size != null
                                      ? `Still opening (${formatSize(status.size)})…`
                                      : impl.isSlow
                                        ? 'Still opening…'
                                        : 'Opening document…'
                              ]
                          })
                      })
                    : null,
            children: [
                statusStrip(status, passage),
                div({
                    className: 'xh-chat-side-panel__body',
                    children: [
                        // One viewer per document, so a new passage of it does not reload it.
                        div({
                            key: source.id,
                            className: 'xh-chat-side-panel__content',
                            'aria-hidden': isError || undefined,
                            children: model.documentRenderer(request, model)
                        }),
                        isError ? errorView(status.error, title) : null
                    ]
                })
            ]
        });
    }
});

interface ContentFrameProps extends HoistProps, FrameProps {
    model: ChatSidePanelModel;
    request: ChatContentRequest;
}

const contentFrame = hoistCmp.factory<ContentFrameProps>({
    displayName: 'ChatContentFrame',

    render({model, request, panelProps, closeButtonProps}) {
        return panel({
            ...panelProps,
            title: request.title,
            headerItems: headerItems(model, {panelProps, closeButtonProps}),
            // An error in the app's content shows in the panel, not across the whole chat.
            item: chatErrorBoundary({item: contentBody({request})})
        });
    }
});

// Calls `render` as a child of the boundary, so that the boundary catches its errors too.
const contentBody = hoistCmp.factory<HoistProps & {request: ChatContentRequest}>({
    displayName: 'ChatContentBody',
    model: false,

    render({request}) {
        return request.render();
    }
});

// A key for each request opened, so that a new one mounts a new view.
const requestKeys = new WeakMap<object, number>();
let lastRequestKey = 0;
function getRequestKey(request: object): number {
    if (!requestKeys.has(request)) requestKeys.set(request, ++lastRequestKey);
    return requestKeys.get(request);
}

// The app's header items, then the frame's own, then Close.
function headerItems(
    model: ChatSidePanelModel,
    {panelProps, closeButtonProps}: FrameProps,
    ...frameItems: ReactNode[]
): ReactNode[] {
    return [
        ...(panelProps?.headerItems ?? []),
        ...frameItems,
        button({
            key: 'close',
            icon: Icon.close(),
            tooltip: 'Close',
            ...closeButtonProps,
            onClick: () => model.close()
        })
    ];
}

function getTitle({source}: ChatDocumentRequest): string {
    return source.title || getSourceFileName(source) || formatHost(source.url) || null;
}

function onFrameKeyDown(e: KeyboardEvent, model: ChatSidePanelModel) {
    if (e.defaultPrevented) return;
    if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        model.close();
    }
}

// Under the toolbar, never over the page, so the document stays readable while the viewer is
// unsure. None while opening, once located, or with no status - the documented choice of a viewer
// that never looks for the passage.
function statusStrip(status: ChatDocumentStatus, passage: string): ReactNode {
    const copy = passage
        ? chatCopyButton({showText: true, label: 'Copy Excerpt', getCopyText: () => passage})
        : null;

    switch (status?.state) {
        case 'locating':
            return strip('busy', [chatSpinner(), STRIP_TEXT.locating]);
        case 'likelyPage':
            return strip('info', [Icon.info(), STRIP_TEXT.likelyPage, copy]);
        case 'notLocated':
            return strip('warning', [Icon.warning(), STRIP_TEXT.notLocated, copy]);
        default:
            return null;
    }
}

function strip(kind: string, items: ReactNode[]): ReactNode {
    return div({
        className: `xh-chat-side-panel__strip xh-chat-side-panel__strip--${kind}`,
        children: items.map((item, idx) =>
            typeof item === 'string'
                ? span({key: idx, className: 'xh-chat-side-panel__strip-text', children: item})
                : item
        )
    });
}

const STRIP_TEXT = {
    locating: 'Locating passage…',
    likelyPage: 'Opened the most likely page.',
    notLocated: "Couldn't locate the passage. Showing from the start."
};

// A failure says why, and offers only what can work: Download for a file that arrived but cannot
// show, else Retry - but never Retry for a 4xx, which a retry cannot fix.
function errorView(error: ChatDocumentError, title: string): ReactNode {
    const {httpStatus, retry, download} = error ?? {},
        isClientError = httpStatus >= 400 && httpStatus < 500,
        canRetry = !!retry && !isClientError;

    return div({
        className: 'xh-chat-side-panel__error',
        children: errorMessage({
            error: error ?? {},
            title: getErrorTitle(title),
            message: getErrorMessage(error),
            actionFn: download ? () => download() : canRetry ? () => retry() : null,
            actionButtonProps: download
                ? {text: 'Download', icon: Icon.download()}
                : canRetry
                  ? {text: 'Retry', icon: Icon.refresh()}
                  : null
        })
    });
}

function getErrorTitle(title: string): string {
    return title ? `Couldn't open ${title}` : "Couldn't open the document";
}

function getErrorMessage(error: ChatDocumentError): string {
    return error?.message ?? getErrorText(error?.httpStatus);
}

function getErrorText(httpStatus: number): string {
    if (httpStatus === 403) return "You don't have access to this document.";
    if (httpStatus === 404) return 'This document no longer exists.';
    if (httpStatus >= 500) return `The documents service returned ${httpStatus}.`;
    return 'The document could not be opened.';
}

// What a screen reader hears as the state changes, through the kit's announcer. Nothing while
// locating, which is quick. A failure interrupts.
function getAnnouncement(
    status: ChatDocumentStatus,
    title: string
): {text: string; politeness: ChatAnnouncePoliteness} {
    const polite = (text: string) => ({text, politeness: 'polite' as const});
    switch (status?.state) {
        case 'opening':
            return polite(title ? `Opening ${title}` : 'Opening document');
        case 'located':
            return polite(
                isFinite(status.page) ? `Passage on page ${status.page}` : 'Passage located'
            );
        case 'likelyPage':
            return polite(STRIP_TEXT.likelyPage);
        case 'notLocated':
            return polite(STRIP_TEXT.notLocated);
        case 'error':
            return {
                text: `${getErrorTitle(title)}. ${getErrorMessage(status.error)}`,
                politeness: 'assertive'
            };
        default:
            return null;
    }
}

// The page, only once the viewer reports one - a document without pages shows none.
/**
 * The toolbar items: the page that shows, or null for no toolbar until the viewer reports one. An
 * array, as Panel builds a toolbar only from an array of items.
 */
function pageItems(status: ChatDocumentStatus): ReactNode[] {
    const {page, pageCount} = status ?? {};
    if (!isFinite(page)) return null;

    return [
        span({
            className: 'xh-chat-side-panel__page',
            children: isFinite(pageCount) ? `Page ${page} of ${pageCount}` : `Page ${page}`
        })
    ];
}

function formatSize(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
