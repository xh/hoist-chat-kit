import {hoistCmp, type HoistProps} from '@xh/hoist/core';
import type {ChatSourcePart} from '../../../core';
import type {ChatUiComponentSpec} from '../../../genui';
import {chatMarkdown} from '../../../cmp/markdown';
import {useReplyMarkdown} from '../chat/impl/ReplyMarkdown';
import type {ChatUiSpecOptions} from './Types';

/** Props of a {@link ChatUiMarkdown}, as written by the model. */
export interface ChatUiMarkdownSpecProps {
    /** The text, in markdown. */
    text: string;
}

/** Options for {@link chatUiMarkdownSpec}. */
export interface ChatUiMarkdownSpecOptions extends ChatUiSpecOptions {
    /** Most characters of text the model may send. Default 2000. */
    maxLength?: number;
}

/**
 * A markdown component for a {@link ChatUiCatalog}: markdown text, for the prose between the other
 * components of a nested answer. It has no frame, and no tool or tag of its own.
 */
export function chatUiMarkdownSpec(
    opts: ChatUiMarkdownSpecOptions = {}
): ChatUiComponentSpec<ChatUiMarkdownSpecProps> {
    const {name = 'markdown', description = DESCRIPTION, maxLength = 2000} = opts;

    return {
        name,
        kitComponent: 'markdown',
        description,
        props: {
            type: 'object',
            required: ['text'],
            additionalProperties: false,
            properties: {text: {type: 'string', maxLength}}
        },
        standalone: false,
        render: ({text}, {isPartial, sources}) => chatUiMarkdown({text, isPartial, sources}),
        result: ({text}) => text,
        example: {text: 'Revenue **grew** in every region.'}
    };
}

/** Props for {@link ChatUiMarkdown}. */
export interface ChatUiMarkdownProps extends HoistProps, Partial<ChatUiMarkdownSpecProps> {
    /** True while the props stream - the text renders as it arrives. */
    isPartial?: boolean;

    /**
     * Sources that the text's citation markers cite, such as those that its document lists. They
     * apply with the reply's `citationMarkers` on, in a reply with no source parts.
     */
    sources?: ChatSourcePart[];
}

/** Markdown text - the component that {@link chatUiMarkdownSpec} renders. */
export const [ChatUiMarkdown, chatUiMarkdown] = hoistCmp.withFactory<ChatUiMarkdownProps>({
    displayName: 'ChatUiMarkdown',
    model: false,
    className: 'xh-chat-ui-markdown',

    render({className, text, isPartial, sources}) {
        return chatMarkdown({
            className,
            content: text ?? '',
            isStreaming: !!isPartial,
            ...useReplyMarkdown(sources)
        });
    }
});

//------------------
// Implementation
//------------------
const DESCRIPTION =
    'Markdown text, for the prose between the other components of an answer - a lead-in, a ' +
    'caveat or a summary. Keep it short.';
