import type {CSSProperties, ReactNode} from 'react';
import {isFunction, isString, omit} from 'lodash';
import {clipboardMenuItem} from '@xh/hoist/cmp/clipboard';
import type {ErrorMessageProps} from '@xh/hoist/cmp/error';
import {div, filler, nav, placeholder, span, vframe} from '@xh/hoist/cmp/layout';
import {mask} from '@xh/hoist/cmp/mask';
import {popover} from '@xh/hoist/cmp/popover';
import {
    type BoxProps,
    hoistCmp,
    type HoistProps,
    type MenuItemLike,
    useLocalModel,
    uses
} from '@xh/hoist/core';
import {button, menuButton} from '@xh/hoist/cmp/button';
import {useHotkeys} from '@xh/hoist/desktop/hooks';
import {panel, type PanelProps} from '@xh/hoist/desktop/cmp/panel';
import {Icon} from '@xh/hoist/icon';
import {wait} from '@xh/hoist/promise';
import {getTestId, throwIf} from '@xh/hoist/utils/js';
import {useComposedRefs} from '@xh/hoist/utils/react';
import classNames from 'classnames';
import '../../../styles/vars.scss';
import {
    chatPanel,
    type ChatPanelProps,
    chatSidePanel,
    type ChatSidePanelProps,
    chatSpinner
} from '../chat';
import {chatThreadList, type ChatThreadListProps} from '../threads';
import type {ChatThreadsModel} from '../../../threads';
import {canDeleteThreadNow, deleteMenuItem, deleteThreadAsync} from '../../impl/ChatThreadDelete';
import {ChatWorkspaceModel} from './ChatWorkspaceModel';
import './ChatWorkspace.scss';
import {ChatWorkspaceLocalModel} from './impl/ChatWorkspaceLocalModel';
import {getThreadLabels, type ThreadLabels} from '../../impl/ThreadLabels';
import {threadLoadFailed, threadNotFound} from '../../impl/ThreadStatus';
import {useWorkspaceWidth} from './impl/useWorkspaceWidth';
import {refuseFileDrop} from '../chat/impl/FileDrop';

/** Content for the workspace's side panel: an element, or a function that renders one. */
export type ChatWorkspaceSidePanel = ReactNode | (() => ReactNode);

/** The app's own view of a conversation: an element, or a function that renders one. */
export type ChatWorkspaceConversationView = ReactNode | (() => ReactNode);

/** Props for {@link ChatWorkspace}. */
export interface ChatWorkspaceProps extends HoistProps<ChatWorkspaceModel>, BoxProps {
    /**
     * The header above the conversation. Default the thread's title and its actions. Pass null to
     * show no header.
     */
    header?: ReactNode;

    /** Items to add to the default header, before its own actions. */
    headerItems?: ReactNode[];

    /**
     * One line of persistent context under the header, such as the date of the data the assistant
     * sees. Not for alerts - use a Hoist `Banner` for those. A string also shows as the line's
     * tooltip, as a long one is cut. Default none.
     */
    notice?: ReactNode;

    /**
     * The app's own content for the side panel, beside the conversation. It shows while the
     * model's `isSidePanelOpen` is true, no request is open in `ChatWorkspaceModel.sidePanel`, and
     * the workspace has room.
     */
    sidePanel?: ChatWorkspaceSidePanel;

    /**
     * Props for the side panel's Hoist `Panel` around the app's own content, such as `title`. Its
     * header is compact by default, as the conversation's is - pass `compactHeader: false` for a
     * full one.
     */
    sidePanelProps?: Omit<PanelProps, 'model' | 'modelConfig' | 'modelRef'>;

    /**
     * Props for the Hoist `Panel` of a request open in the side panel - a document, a table or a
     * chart - as `ChatSidePanel`'s `panelProps`. Its header is compact by default, as the
     * conversation's is - pass `compactHeader: false` for a full one.
     */
    requestPanelProps?: ChatSidePanelProps['panelProps'];

    /** Props for the conversation's `ChatPanel`, such as `suggestions` and `composerProps`. */
    chatPanelProps?: Omit<ChatPanelProps, 'model' | 'modelConfig' | 'modelRef'>;

    /**
     * The app's own view of the selected thread's conversation, in place of the kit's
     * `ChatPanel` - as for conversations from `ChatThreadsConfig.createConversation`, which run
     * on another library. The view reads the threads model's `conversation` for the thread it
     * shows. The workspace keeps its sidebar, header, notice and side panel, and masks the view
     * while a thread loads. A missing thread or a failed load shows a message and hides the view,
     * which stays mounted. `chatPanelProps` does not apply.
     */
    conversationView?: ChatWorkspaceConversationView;

    /**
     * Props for the sidebar's `ChatThreadList`. The workspace's own New Chat buttons, header and
     * messages follow `enableNewChat`, `newChatButtonProps`, `threadNoun`, `enableCopyId`,
     * `enableDeleteRunning` and `selectNextOnDelete` too. A `topItems` here replaces the
     * workspace's Collapse button.
     */
    threadListProps?: Omit<ChatThreadListProps, 'model' | 'modelConfig' | 'modelRef'>;
}

/**
 * A full-page chat: a thread sidebar, the selected thread's conversation, a header and a notice
 * line above it, and an optional side panel. It fills its parent, and lays itself out by its own
 * measured width, never the viewport's - see {@link ChatWorkspaceModel} for the breakpoints.
 *
 * The sidebar is a Hoist `Panel`, resizable and collapsible to a rail with New Chat and search.
 * Under 788 px it hides, and the header offers the list in a popover. The conversation is a
 * `ChatPanel` for the selected thread's chat. It clears the moment the selection changes, and
 * shows a failed load in its place with Retry. A thread the store reports missing, as from a deep
 * link, shows "Thread not found" with New Chat.
 *
 * The side panel shows the request open in the model's `sidePanel` - such as a document that a
 * citation opened, rendered by the model's `documentRenderer` - else the app's own `sidePanel`
 * content. Components in the conversation find the model's `sidePanel` in model context.
 */
export const [ChatWorkspace, chatWorkspace] = hoistCmp.withFactory<ChatWorkspaceProps>({
    displayName: 'ChatWorkspace',
    model: uses(ChatWorkspaceModel),
    className: 'xh-chat-workspace',

    render(props, ref) {
        const {
                model,
                className,
                header,
                headerItems,
                notice,
                sidePanel,
                sidePanelProps,
                requestPanelProps,
                chatPanelProps,
                conversationView,
                threadListProps,
                testId,
                ...rest
            } = props,
            impl = useLocalModel(ChatWorkspaceLocalModel),
            rootRef = useComposedRefs(ref, useWorkspaceWidth(model)),
            list: ListOptions = {
                props: threadListProps,
                labels: getThreadLabels(threadListProps?.threadNoun)
            };

        return vframe({
            ref: rootRef,
            className: classNames(className, model.isCompact && 'xh-chat--compact'),
            testId,
            onDragOver: refuseFileDrop,
            onDrop: refuseFileDrop,
            ...rest,
            children: useHotkeys(
                div({
                    ref: impl.bodyRef,
                    className: 'xh-chat-workspace__body',
                    style: shownWidths(model),
                    children: [
                        sidebar(model, impl, list, testId),
                        div({
                            className: 'xh-chat-workspace__main',
                            role: 'main',
                            children: [
                                header === undefined
                                    ? defaultHeader(model, impl, headerItems, list)
                                    : header,
                                noticeLine(notice),
                                conversationView === undefined
                                    ? conversation(model, list, chatPanelProps, testId)
                                    : appConversation(model, list, conversationView, testId)
                            ]
                        }),
                        sidePanelView(
                            model,
                            impl,
                            sidePanel,
                            sidePanelProps,
                            requestPanelProps,
                            testId
                        )
                    ]
                }),
                impl.hotkeys
            )
        });
    }
});

//------------------
// Implementation
//------------------
/** The thread list's props, with the word for a thread in the forms the workspace's text needs. */
interface ListOptions {
    props: ChatWorkspaceProps['threadListProps'];
    labels: ThreadLabels;
}

function sidebar(
    model: ChatWorkspaceModel,
    impl: ChatWorkspaceLocalModel,
    list: ListOptions,
    testId: string
): ReactNode {
    switch (model.sidebarMode) {
        case 'hidden':
            return null;
        case 'rail':
            return rail(model, impl, list);
    }

    // A sibling of the conversation, as Hoist's dragger resizes a panel against its sibling.
    return panel({
        key: 'sidebar',
        model: model.sidebarModel,
        className: 'xh-chat-workspace__sidebar',
        testId: getTestId(testId, 'sidebar'),
        children: nav({
            className: 'xh-chat-workspace__nav',
            'aria-label': list.labels.titlePlural,
            children: chatThreadList({
                model: model.threadsModel,
                searchInputRef: impl.searchInputRef,
                topItems: [
                    button({
                        key: 'collapse',
                        icon: Icon.chevronLeft(),
                        tooltip: 'Collapse sidebar',
                        'aria-label': 'Collapse sidebar',
                        onClick: () => model.collapseSidebar()
                    })
                ],
                ...list.props
            })
        })
    });
}

/**
 * The widths that show, as CSS variables for the panels' content. The layout may cut a panel
 * below its saved size, to leave the conversation its minimum.
 */
function shownWidths(model: ChatWorkspaceModel): CSSProperties {
    const {sidebarWidth, sidePanelWidth} = model;
    return {
        '--xh-chat-workspace-sidebar-width': sidebarWidth == null ? null : `${sidebarWidth}px`,
        '--xh-chat-workspace-side-panel-width':
            sidePanelWidth == null ? null : `${sidePanelWidth}px`
    } as CSSProperties;
}

function rail(
    model: ChatWorkspaceModel,
    impl: ChatWorkspaceLocalModel,
    list: ListOptions
): ReactNode {
    const isAnyRunning = !!model.threadsModel.runningThreadIds.length,
        {labels} = list;
    return nav({
        key: 'rail',
        className: 'xh-chat-workspace__rail',
        'aria-label': labels.titlePlural,
        children: [
            button({
                icon: Icon.chevronRight(),
                tooltip: 'Expand sidebar',
                'aria-label': 'Expand sidebar',
                onClick: () => model.expandSidebar()
            }),
            newChatIconButton(impl, list),
            button({
                icon: Icon.search(),
                tooltip: `Search ${labels.plural}`,
                'aria-label': `Search ${labels.plural}`,
                onClick: () => impl.openSearch()
            }),
            isAnyRunning
                ? span({
                      className: 'xh-chat-workspace__rail-busy',
                      role: 'img',
                      title: `A ${labels.singular} is working`,
                      'aria-label': `A ${labels.singular} is working`,
                      children: chatSpinner()
                  })
                : null
        ]
    });
}

/**
 * New Chat as an icon, for the rail and the header. It takes the thread list's
 * `newChatButtonProps`, less `text`, so that every New Chat button matches - and goes with the
 * list's button, for an app that offers New Chat elsewhere.
 */
function newChatIconButton(impl: ChatWorkspaceLocalModel, list: ListOptions): ReactNode {
    if (list.props?.enableNewChat === false) return null;
    return button({
        icon: Icon.add(),
        tooltip: 'New Chat',
        'aria-label': 'New Chat',
        intent: 'primary',
        ...omit(list.props?.newChatButtonProps, 'text', 'testId'),
        onClick: () => impl.newChat()
    });
}

function defaultHeader(
    model: ChatWorkspaceModel,
    impl: ChatWorkspaceLocalModel,
    headerItems: ReactNode[] = [],
    list: ListOptions
): ReactNode {
    const {threadsModel, sidebarMode} = model,
        {labels} = list,
        summary = threadsModel.selectedSummary;

    return div({
        className: 'xh-chat-workspace__header',
        children: [
            sidebarMode === 'hidden' ? historyButton(model, impl, list) : null,
            div({
                className: 'xh-chat-workspace__title',
                role: 'heading',
                'aria-level': 2,
                children: threadsModel.isThreadNotFound
                    ? `${labels.title} not found`
                    : (summary?.title ?? 'New chat')
            }),
            filler(),
            ...headerItems,
            sidebarMode !== 'open' ? newChatIconButton(impl, list) : null,
            summary
                ? menuButton({
                      icon: Icon.ellipsisHorizontal(),
                      tooltip: `${labels.title} actions`,
                      'aria-label': `${labels.title} actions`,
                      menuPosition: 'bottom-right',
                      menuItems: () => threadMenuItems(model, list)
                  })
                : null
        ]
    });
}

/** Under 788 px, the thread list opens from the header, in a popover. */
function historyButton(
    model: ChatWorkspaceModel,
    impl: ChatWorkspaceLocalModel,
    list: ListOptions
): ReactNode {
    const {labels} = list;
    return popover({
        isOpen: impl.isHistoryOpen,
        onInteraction: open => impl.setHistoryOpen(open),
        position: 'bottom-left',
        minimal: true,
        children: button({
            icon: Icon.history(),
            tooltip: labels.titlePlural,
            'aria-label': labels.titlePlural,
            active: impl.isHistoryOpen
        }),
        content: nav({
            className: 'xh-chat-workspace__history',
            'aria-label': labels.titlePlural,
            children: chatThreadList({model: model.threadsModel, ...list.props})
        })
    });
}

function threadMenuItems(model: ChatWorkspaceModel, list: ListOptions): MenuItemLike[] {
    const {threadsModel} = model,
        {labels, props: threadListProps} = list,
        summary = threadsModel.selectedSummary;
    if (!summary) return [];

    // The list's row options apply here too - see `ChatThreadListProps`.
    const canDeleteNow = canDeleteThreadNow(
        threadsModel,
        summary,
        threadListProps?.enableDeleteRunning
    );
    return [
        {
            ...clipboardMenuItem({
                text: `Copy ${labels.title} ID`,
                icon: Icon.copy(),
                getCopyText: () => summary.id,
                successMessage: `${labels.title} ID copied.`
            }),
            omit: threadListProps?.enableCopyId === false
        },
        '-',
        // As from the list: the next thread opens, and focus moves to its composer.
        deleteMenuItem(threadsModel.canDelete, canDeleteNow, () =>
            deleteThreadAsync(threadsModel, summary, {
                labels,
                groupByRecency: threadListProps?.groupByRecency,
                selectNext: threadListProps?.selectNextOnDelete !== false,
                onDeleting: () => wait().then(() => threadsModel.chatModel?.composerModel?.focus())
            }).catchDefault()
        )
    ];
}

function noticeLine(notice: ReactNode): ReactNode {
    if (notice == null) return null;
    return div({
        className: 'xh-chat-workspace__notice',
        title: isString(notice) ? notice : undefined,
        children: notice
    });
}

function conversation(
    model: ChatWorkspaceModel,
    list: ListOptions,
    chatPanelProps: ChatWorkspaceProps['chatPanelProps'],
    testId: string
): ReactNode {
    const {threadsModel} = model,
        {chatModel, loadError} = threadsModel;
    throwIf(
        !chatModel && threadsModel.conversation,
        'ChatWorkspace needs a conversationView to show a conversation from createConversation.'
    );
    if (!chatModel) return null;

    // A thread the store reports missing, as from a deep link, offers a new chat in its place.
    if (threadsModel.isThreadNotFound) {
        return notFound(threadsModel, list, chatModel.xhId, testId);
    }

    // A thread that has not loaded yet shows a plain pane under the mask, not a new chat's empty
    // state - centered composer and suggestions - which its empty chat would otherwise show.
    if (threadsModel.isThreadLoading && chatModel.isEmpty) {
        return placeholder({
            className: 'xh-chat-workspace__loading',
            testId: getTestId(testId, 'loading'),
            children: mask({bind: threadsModel.loadTask, spinner: true})
        });
    }

    // TODO: announce "Opened [title]" once a selected thread's messages load.
    return chatPanel({
        // A new chat per thread, so that the pane never shows the last thread's messages.
        key: chatModel.xhId,
        model: chatModel,
        className: 'xh-chat-workspace__conversation',
        mask: threadsModel.loadTask,
        testId: getTestId(testId, 'chat'),
        ...chatPanelProps,
        emptyState:
            loadError && chatModel.isEmpty
                ? loadFailed(threadsModel, list)
                : chatPanelProps?.emptyState
    });
}

/** The app's own conversation view, with the workspace's states for a missing or failed thread. */
function appConversation(
    model: ChatWorkspaceModel,
    list: ListOptions,
    conversationView: ChatWorkspaceConversationView,
    testId: string
): ReactNode {
    const {threadsModel} = model,
        {conversation, loadError, isThreadNotFound} = threadsModel;
    if (!conversation) return null;

    let message: ReactNode = null;
    if (isThreadNotFound) {
        message = notFound(threadsModel, list, 'notFound', testId);
    } else if (loadError) {
        message = loadFailed(threadsModel, list, {
            key: 'loadError',
            className: 'xh-chat-workspace__load-error',
            testId: getTestId(testId, 'loadError')
        });
    }

    // One view for every thread, not one per thread as for a ChatPanel: the app's view follows
    // the selection itself, and may hold state that a remount would lose. A message hides it,
    // and leaves it mounted.
    return [
        message,
        panel({
            key: 'conversation',
            className: 'xh-chat-workspace__conversation',
            testId: getTestId(testId, 'conversation'),
            display: message ? 'none' : undefined,
            mask: threadsModel.loadTask,
            children: isFunction(conversationView) ? conversationView() : conversationView
        })
    ];
}

/** The selected thread's failed load, with Retry. */
function loadFailed(
    threadsModel: ChatThreadsModel,
    list: ListOptions,
    props: ErrorMessageProps & {key?: string} = {}
): ReactNode {
    return threadLoadFailed(threadsModel, list.labels, props);
}

/** "Thread not found", with New Chat, for a thread the store reports missing. */
function notFound(
    threadsModel: ChatThreadsModel,
    list: ListOptions,
    key: string,
    testId: string
): ReactNode {
    return threadNotFound(threadsModel, list.labels, {
        key,
        className: 'xh-chat-workspace__not-found',
        testId: getTestId(testId, 'notFound')
    });
}

function sidePanelView(
    model: ChatWorkspaceModel,
    impl: ChatWorkspaceLocalModel,
    sidePanel: ChatWorkspaceSidePanel,
    sidePanelProps: ChatWorkspaceProps['sidePanelProps'],
    requestPanelProps: ChatWorkspaceProps['requestPanelProps'],
    testId: string
): ReactNode {
    if (!model.isSidePanelShown) return null;

    // A request opened by the conversation - a document, a table or a chart - comes first.
    let item: ReactNode;
    if (model.sidePanel.request) {
        item = chatSidePanel({
            model: model.sidePanel,
            panelProps: {compactHeader: true, ...requestPanelProps}
        });
    } else if (sidePanel != null) {
        const {headerItems = [], ...rest} = sidePanelProps ?? {};
        item = div({
            className: 'xh-chat-workspace__side-panel-content',
            role: 'complementary',
            onKeyDown: impl.onSidePanelKeyDown,
            'aria-label': isString(rest.title) ? rest.title : 'Side panel',
            children: panel({
                compactHeader: true,
                ...rest,
                headerItems: [
                    ...headerItems,
                    button({
                        key: 'close',
                        icon: Icon.close(),
                        tooltip: 'Close',
                        'aria-label': 'Close side panel',
                        onClick: () => model.closeSidePanel()
                    })
                ],
                children: isFunction(sidePanel) ? sidePanel() : sidePanel
            })
        });
    } else {
        return null;
    }

    // A sibling of the conversation, as Hoist's dragger resizes a panel against its sibling. The
    // content inside sets its own frame.
    return panel({
        key: 'sidePanel',
        model: model.sidePanelModel,
        className: 'xh-chat-workspace__side-panel',
        testId: getTestId(testId, 'sidePanel'),
        children: item
    });
}
