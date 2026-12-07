import {elementFactory} from '@xh/hoist/core';
import {createContext, useContext} from 'react';
import type {ChatMarkdownProps} from '../../../../cmp/markdown';

/**
 * The markdown settings of a reply, as its text renders with them: the chat's markdown components
 * and plugins, its image policy, and the citation markers for the reply's sources.
 * @internal
 */
export type ReplyMarkdown = Pick<
    ChatMarkdownProps,
    'components' | 'markdownPlugins' | 'allowImages' | 'citations'
>;

/**
 * The markdown settings of the reply that holds the caller, so that markdown in generative UI
 * renders as the reply's text does. A context rather than a prop, as the catalog renders each
 * component, and a document has no way to pass the settings down. Null outside a reply.
 * @internal
 */
export const ReplyMarkdownContext = createContext<ReplyMarkdown>(null);

/** @internal */
export const replyMarkdownProvider = elementFactory(ReplyMarkdownContext.Provider);

/**
 * The markdown settings of the reply that holds the caller, to spread into `chatMarkdown()`. An
 * empty object outside a reply.
 * @internal
 */
export function useReplyMarkdown(): ReplyMarkdown {
    return useContext(ReplyMarkdownContext) ?? NONE;
}

const NONE: ReplyMarkdown = {};
