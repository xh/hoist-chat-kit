import type {ReactNode} from 'react';
import {details, div, li, pre, span, summary, ul} from '@xh/hoist/cmp/layout';
import {Icon} from '@xh/hoist/icon';
import type {ChatUiFallbackSpec, ChatUiPlaceholderSpec} from './ChatUiComponentSpec';
import '../styles/vars.scss';
import './ChatUiFallback.scss';

/**
 * The default fallback element: a caption, with what went wrong and the input the model wrote
 * behind a "View input" disclosure. A compact fallback is a mark with the caption on hover. A
 * catalog's own `fallback` can render this for the cases it does not handle itself.
 */
export function chatUiFallback({caption, errors, input, compact}: ChatUiFallbackSpec): ReactNode {
    if (compact) {
        return span({
            className: 'xh-chat-ui-fallback xh-chat-ui-fallback--compact',
            role: 'note',
            title: caption,
            'aria-label': caption,
            children: Icon.questionCircle()
        });
    }
    return div({
        className: 'xh-chat-ui-fallback',
        role: 'note',
        children: [
            div({className: 'xh-chat-ui-fallback__caption', children: caption}),
            details({
                className: 'xh-chat-ui-fallback__details',
                children: [
                    summary('View input'),
                    errors.length
                        ? ul(errors.map((it, idx) => li({key: idx, children: it})))
                        : null,
                    input != null ? pre(formatInput(input)) : null
                ]
            })
        ]
    });
}

/** The default placeholder, for a component still streaming in - "Building chart…". */
export function chatUiPlaceholder({displayName}: ChatUiPlaceholderSpec): ReactNode {
    return div({
        className: 'xh-chat-ui-placeholder',
        role: 'status',
        children: displayName ? `Building ${displayName.toLowerCase()}…` : 'Building…'
    });
}

//------------------
// Implementation
//------------------
function formatInput(input: unknown): string {
    if (typeof input === 'string') return input;
    try {
        return JSON.stringify(input, null, 2);
    } catch (ignored) {
        return String(input);
    }
}
