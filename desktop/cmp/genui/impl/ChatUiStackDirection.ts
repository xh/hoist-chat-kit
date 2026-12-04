import {elementFactory} from '@xh/hoist/core';
import {createContext, type ReactElement} from 'react';

/**
 * The direction of the stack that holds a component, for a component that draws itself to suit,
 * as a separator does. A component outside any stack reads `column`. Each container that lays its
 * children out in a column, such as a card, a form or a tab container, sets `column`.
 * @internal
 */
export const ChatUiStackDirection = createContext<'column' | 'row'>('column');

/** @internal */
export const chatUiStackDirectionProvider = elementFactory(ChatUiStackDirection.Provider);

/**
 * An element whose children lay out in a column, whatever the stack around it.
 * @internal
 */
export function inColumn(element: ReactElement): ReactElement {
    return chatUiStackDirectionProvider({value: 'column', children: element});
}
