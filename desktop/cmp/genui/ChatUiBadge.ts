import {isEmpty, isString} from 'lodash';
import {badge} from '@xh/hoist/cmp/badge';
import type {ChatUiComponentSpec} from '../../../genui';
import {toHoistIntent} from './impl/ChatUiIntents';
import type {ChatUiIntent, ChatUiSpecOptions} from './Types';
import './ChatUiBadge.scss';

/** Props of a badge component, as written by the model. It shows as a Hoist `Badge`. */
export interface ChatUiBadgeSpecProps {
    /** The text of the badge - a status, a category or a count, such as `Tier 1`. */
    label: string;

    /** Color of the badge - for example `danger` for a breach. Default `none`, a neutral badge. */
    intent?: ChatUiIntent;
}

/**
 * A badge component for a {@link ChatUiCatalog}: a short label, such as a status or a category of
 * a record. It renders a Hoist `Badge`, and shows its label as it streams. The model puts
 * several in a row stack, which wraps them to fit the width of the chat.
 *
 * It has no tool or tag of its own. The model nests it in a document.
 */
export function chatUiBadgeSpec(
    opts: ChatUiSpecOptions = {}
): ChatUiComponentSpec<ChatUiBadgeSpecProps> {
    const {name = 'badge', description = DESCRIPTION} = opts;

    return {
        name,
        description,
        props: {
            type: 'object',
            required: ['label'],
            additionalProperties: false,
            properties: {
                label: {type: 'string', minLength: 1, maxLength: 40},
                intent: {
                    enum: ['none', 'primary', 'success', 'warning', 'danger'],
                    description: 'Color of the badge - e.g. "danger" for a breach. Default "none".'
                }
            }
        },
        standalone: false,
        // While streaming, the label grows as it arrives, as text does elsewhere in the reply.
        render: ({label, intent}) => {
            if (!isString(label) || isEmpty(label)) return null;
            return badge({
                className: 'xh-chat-ui-badge',
                // An intent cut short as it streams is not yet one of Hoist's.
                intent: toHoistIntent(intent),
                children: label
            });
        },
        result: ({label}) => label,
        example: {label: 'Tier 1', intent: 'success'}
    };
}

//------------------
// Implementation
//------------------
const DESCRIPTION =
    'A badge: a short label, such as a status, a category or a tag of a record. Use it next to a ' +
    'title or over a table, for a few words. Use a stat card strip for figures. Put ' +
    'several in a row stack with a small gap.';
