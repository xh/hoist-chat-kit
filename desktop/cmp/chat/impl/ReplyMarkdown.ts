import {elementFactory} from '@xh/hoist/core';
import {useCached} from '@xh/hoist/utils/react';
import {isEmpty, isEqual} from 'lodash';
import {createContext, useContext, useMemo} from 'react';
import type {ChatMarkdownProps} from '../../../../cmp/markdown';
import type {ChatSourcePart} from '../../../../core';

/**
 * The markdown settings of a reply, as its text renders with them: the chat's markdown components
 * and plugins, its image policy, and the citation markers for the reply's sources. The markers
 * wait for their sources while the reply streams.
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
 *
 * @param sources - the sources that the caller's document lists, if any. With citation markers
 *      on, its markers cite these in a reply with no source parts. A reply with source parts
 *      cites those, so that its markers share one set of numbers.
 * @internal
 */
export function useReplyMarkdown(sources?: ChatSourcePart[]): ReplyMarkdown {
    const reply = useContext(ReplyMarkdownContext) ?? NONE,
        // The catalog lists the sources again on each render, so keep them while they are equal.
        own = useCached(isEmpty(sources) ? null : sources, isEqual),
        {citations} = reply;
    return useMemo(
        () =>
            own && citations && isEmpty(citations.sources)
                ? {...reply, citations: {...citations, sources: own}}
                : reply,
        [reply, citations, own]
    );
}

const NONE: ReplyMarkdown = {};
