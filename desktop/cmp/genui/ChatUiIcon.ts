import {isEmpty, isString} from 'lodash';
import {Icon} from '@xh/hoist/icon';
import {logWarn, throwIf} from '@xh/hoist/utils/js';
import type {ChatUiComponentSpec} from '../../../genui';
import {CHAT_UI_INTENTS, toHoistIntent} from './impl/ChatUiIntents';
import type {ChatUiIntent, ChatUiSpecOptions} from './Types';
import './ChatUiIcon.scss';

/** Props of an icon component, as written by the model. It shows as a Hoist icon. */
export interface ChatUiIconSpecProps {
    /** Name of the icon in Hoist's icon set, such as `warning`, or its Font Awesome name. */
    name: string;

    /** Color of the icon - for example `danger` for a breach. Default `none`, the text color. */
    intent?: ChatUiIntent;

    /** Size of the icon. Default the size of the text around it. */
    size?: ChatUiIconSize;

    /** A short label for the icon, read by screen readers and shown on hover. Default none. */
    title?: string;
}

/** The sizes a model may give an icon, as Hoist's `Icon` takes them. */
export type ChatUiIconSize = 'sm' | 'lg' | 'xl' | '2x';

/** Options for {@link chatUiIconSpec}. */
export interface ChatUiIconSpecOptions extends ChatUiSpecOptions {
    /**
     * The names of the icons that the description offers the model, after the description. Any
     * icon that Hoist knows still renders, including one the app registers with
     * `Icon.register()`, such as an old name in stored replies. Default
     * {@link CHAT_UI_ICON_NAMES}.
     */
    names?: string[];
}

/**
 * The icons that the icon spec offers the model by default: a few for status, data, time, people,
 * files and links, by their names in Hoist's icon set.
 */
export const CHAT_UI_ICON_NAMES: string[] = [
    'info',
    'success',
    'warning',
    'danger',
    'check',
    'x',
    'flag',
    'star',
    'chartLine',
    'chartBar',
    'table',
    'calendar',
    'clock',
    'user',
    'users',
    'file',
    'link',
    'search',
    'lock',
    'dollarSign'
];

/**
 * An icon component for a {@link ChatUiCatalog}: an icon from Hoist's set, by name, such as a
 * status mark beside a line of text. It renders Hoist's `Icon`, in the color of its intent.
 *
 * The description offers the model the icons in `names`. The spec accepts any icon that Hoist
 * knows, so an app can keep old names renderable with `Icon.register()`, and the model never sees
 * them. A name that Hoist does not know fails the spec's checks, and the element renders as the
 * catalog's fallback.
 *
 * It has no tool or tag of its own. The model nests it in a document.
 */
export function chatUiIconSpec(
    opts: ChatUiIconSpecOptions = {}
): ChatUiComponentSpec<ChatUiIconSpecProps> {
    const {name = 'icon', description = DESCRIPTION, names = CHAT_UI_ICON_NAMES} = opts,
        offered = names.join(', ');
    throwIf(isEmpty(names), 'chatUiIconSpec needs at least one icon in names.');
    // An app may register its icons after it builds the spec, so an unknown name only warns.
    const unknown = names.filter(it => !isIcon(it));
    if (!isEmpty(unknown)) {
        logWarn(`Icon names that Hoist does not know yet: ${unknown.join(', ')}`, 'chatUiIconSpec');
    }

    return {
        name,
        description: `${description} Use one of these names: ${offered}.`,
        props: {
            type: 'object',
            required: ['name'],
            additionalProperties: false,
            properties: {
                name: {
                    type: 'string',
                    minLength: 1,
                    maxLength: 64,
                    description: 'Name of the icon, from the list in the description.'
                },
                intent: {
                    enum: CHAT_UI_INTENTS,
                    description: 'Color of the icon - e.g. "danger" for a breach. Default "none".'
                },
                size: {
                    enum: SIZES,
                    description: 'Size of the icon. Default the size of the text around it.'
                },
                title: {
                    type: 'string',
                    maxLength: 80,
                    description: 'A short label, for an icon that stands alone, such as "Breach".'
                }
            }
        },
        validate: ({name: iconName}) =>
            isIcon(iconName)
                ? []
                : [`name: '${iconName}' is not a known icon - use one of: ${offered}`],
        standalone: false,
        compactFallback: true,
        // A name still streaming in may name another icon on the way, such as `user` for
        // `users`, so the icon shows once its props are complete.
        render: ({name: iconName, intent, size, title}, {isPartial}) => {
            if (isPartial || !isIcon(iconName)) return null;
            return Icon.get(iconName, {
                className: 'xh-chat-ui-icon',
                // An intent or a size cut short as it streams is not yet one of Hoist's.
                intent: toHoistIntent(intent),
                size: SIZES.includes(size) ? size : undefined,
                title: isEmpty(title) ? undefined : title
            });
        },
        result: ({title}) => title ?? '',
        example: {name: names.includes('warning') ? 'warning' : names[0], intent: 'warning'}
    };
}

//------------------
// Implementation
//------------------
const SIZES: ChatUiIconSize[] = ['sm', 'lg', 'xl', '2x'];

// True for a name that `Icon.get()` renders: an icon of Hoist's, one an app registers, or one
// only in Font Awesome's library.
function isIcon(name: unknown): name is string {
    return isString(name) && !isEmpty(name) && Icon.getFactory(name) != null;
}

const DESCRIPTION =
    'An icon: a mark for a status or a kind of thing, beside a line of text in a row stack. Use ' +
    'it where it helps a reader scan, not on every line. Give an icon that stands alone a title.';
