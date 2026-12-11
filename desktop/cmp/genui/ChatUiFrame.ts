import {isString} from 'lodash';
import type {ReactElement, ReactNode} from 'react';
import {div, span} from '@xh/hoist/cmp/layout';
import {hoistCmp, type HoistProps} from '@xh/hoist/core';
import {button} from '@xh/hoist/cmp/button';
import {Icon} from '@xh/hoist/icon';
import {chatSpinner} from '../../impl/ChatLiveCues';
import '../../../styles/vars.scss';
import '../../impl/ChatMotion.scss';
import './ChatUiFrame.scss';

/** Props for {@link ChatUiFrame}. */
export interface ChatUiFrameProps extends HoistProps {
    /**
     * Title shown in the header strip. A string title over 80 characters is cut short, and a narrow
     * frame cuts it to fit. A string title shows whole in a tooltip, and names the frame for screen
     * readers.
     */
    title?: ReactNode;

    /** Icon before the title. */
    icon?: ReactElement;

    /**
     * Muted text after the title, such as a row count. A narrow frame cuts it to fit,
     * and a string shows whole in a tooltip.
     */
    meta?: ReactNode;

    /** Buttons at the right end of the header strip, such as Expand. */
    headerItems?: ReactNode[];

    /** A strip under the body, such as a table's counts and its download. */
    footer?: ReactNode;

    /**
     * What a card still being built says, such as `Building table…`. Shows with a spinner, in place
     * of the title, icon and meta.
     */
    status?: ReactNode;
}

/**
 * The bordered surface of a generative UI card: a 28 px header strip with a title, muted meta text
 * and buttons, the body, and an optional footer. The built-in grid, chart and treemap draw in one -
 * use it in your own catalog components for the same look. A frame with a string title is a
 * `region` named by it.
 */
export const [ChatUiFrame, chatUiFrame] = hoistCmp.withFactory<ChatUiFrameProps>({
    displayName: 'ChatUiFrame',
    model: false,
    className: 'xh-chat-ui-frame',

    render({className, title, icon, meta, headerItems, footer, status, children}) {
        const hasHeader = title != null || meta != null || status != null || !!headerItems?.length,
            titleText = isString(title) ? title : null;

        return div({
            className,
            role: titleText ? 'region' : null,
            'aria-label': titleText,
            children: [
                hasHeader
                    ? div({
                          className: 'xh-chat-ui-frame__header',
                          children: [
                              ...(status != null
                                  ? [
                                        span({
                                            key: 'status',
                                            className: 'xh-chat-ui-frame__status',
                                            role: 'status',
                                            children: [chatSpinner(), status]
                                        })
                                    ]
                                  : [
                                        icon
                                            ? span({
                                                  key: 'icon',
                                                  className: 'xh-chat-ui-frame__icon',
                                                  children: icon
                                              })
                                            : null,
                                        title != null
                                            ? div({
                                                  key: 'title',
                                                  className: 'xh-chat-ui-frame__title',
                                                  // A narrow frame cuts the title at any length.
                                                  title: titleText,
                                                  children: capTitle(title)
                                              })
                                            : null,
                                        meta != null
                                            ? div({
                                                  key: 'meta',
                                                  className: 'xh-chat-ui-frame__meta',
                                                  title: isString(meta) ? meta : null,
                                                  children: meta
                                              })
                                            : null
                                    ]),
                              div({key: 'fill', className: 'xh-chat-ui-frame__fill'}),
                              ...(headerItems ?? [])
                          ]
                      })
                    : null,
                div({className: 'xh-chat-ui-frame__body', children}),
                footer != null
                    ? div({className: 'xh-chat-ui-frame__footer', children: footer})
                    : null
            ]
        });
    }
});

/**
 * A placeholder, for a component to show while it waits for enough props to render. A placeholder
 * still shown after a second shimmers three times, then holds still.
 *
 * @param height - height of the placeholder, in pixels.
 */
export function chatUiSkeleton(height: number): ReactNode {
    return div({className: 'xh-chat-ui-skeleton xh-chat-skeleton--shimmer', style: {height}});
}

/**
 * The Expand button of a card that opens in the side panel, for a {@link ChatUiFrame}'s
 * `headerItems`: icon-only, with the pop-out icon, the tooltip "Expand" and the accessible name
 * "Expand" plus the card's title. The kit's own cards use it. While active, given `onClose`, it
 * closes what it opened, as "Close".
 *
 * To open app content, pass `onClick` a function that opens a `ChatContentRequest` in the
 * `ChatSidePanelHost` found in model context, and `isActive` true while the host has room and its
 * `request` is the request it opened.
 *
 * @param spec.title - the card's title, for the accessible name.
 * @param spec.isActive - true while the side panel shows what this button opened.
 * @param spec.onClick - called with the button, for the side panel to return focus to on close.
 * @param spec.onClose - optional. Called in place of `onClick` while active, to close the side
 *      panel if it still shows the request this button opened.
 */
export function chatUiExpandButton(spec: {
    title: string;
    isActive: boolean;
    onClick: (opener: HTMLElement) => void;
    onClose?: () => void;
}): ReactNode {
    const {title, isActive, onClick, onClose} = spec,
        isClose = isActive && !!onClose,
        label = isClose ? 'Close' : 'Expand';
    return button({
        key: 'expand',
        className: 'xh-chat-ui-frame__button',
        icon: Icon.openExternal(),
        tooltip: label,
        'aria-label': title ? `${label} ${title}` : label,
        active: isActive,
        onClick: e => (isClose ? onClose() : onClick(e.currentTarget as HTMLElement))
    });
}

//------------------
// Implementation
//------------------
const MAX_TITLE = 80;

function capTitle(title: ReactNode): ReactNode {
    return isString(title) && title.length > MAX_TITLE
        ? `${title.slice(0, MAX_TITLE - 1)}…`
        : title;
}
