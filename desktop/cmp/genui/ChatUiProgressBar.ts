import {progressBar} from '@xh/hoist/cmp/progressbar';
import type {FormatRef} from '@xh/hoist/format';
import {has, isEmpty, isFinite, isPlainObject, isString} from 'lodash';
import type {ReactNode} from 'react';
import {chatUiFormatSchema, type ChatUiComponentSpec, fmtChatUiValue} from '../../../genui';
import {getFormatName, toValidFormat} from '../../../genui/impl/formatSupport';
import {CHAT_UI_INTENTS, toHoistIntent} from './impl/ChatUiIntents';
import type {ChatUiIntent, ChatUiSpecOptions} from './Types';

/** Props of a progress bar component, as written by the model. It shows as a `ProgressBar`. */
export interface ChatUiProgressBarSpecProps {
    /** What the bar measures, shown over it. */
    label: string;

    /** The value, from 0 to `max`. A value outside that range shows an empty or a full bar. */
    value: number;

    /** Value of a full bar. Default 100, or 1 with the `percent` format. */
    max?: number;

    /**
     * How the figure over the bar shows the value and `max`: a Hoist format reference, such as
     * `{name: 'number', prefix: '$'}` for `$7,200 of $10,000`. With `percent`, the figure is the
     * share of `max`, such as `24.90%`. With none, it is the whole percent of `max`. A large
     * number of the `number` format shows in a compact form, such as `$150M`.
     */
    format?: FormatRef;

    /** Color of the fill - for example `danger` for a limit that is close. Default `primary`. */
    intent?: ChatUiIntent;

    /** Value to mark on the bar with a line, for a goal or a threshold. */
    target?: number;
}

/**
 * A progress bar component for a {@link ChatUiCatalog}: a value against a maximum, such as usage
 * against a limit or the progress of a task. It renders a Hoist `ProgressBar`, and formats the
 * figure over it. While the props stream, it shows once its value, maximum and format are final.
 * The model puts several in a stack.
 *
 * It has no tool or tag of its own. The model nests it in a document.
 */
export function chatUiProgressBarSpec(
    opts: ChatUiSpecOptions = {}
): ChatUiComponentSpec<ChatUiProgressBarSpecProps> {
    const {name = 'progressBar', description = DESCRIPTION} = opts;

    return {
        name,
        kitComponent: 'progressBar',
        description,
        props: {
            type: 'object',
            required: ['label', 'value'],
            additionalProperties: false,
            properties: {
                label: {type: 'string', minLength: 1, maxLength: 60},
                value: {type: 'number', description: 'The value, from 0 to max.'},
                max: {
                    type: 'number',
                    description: 'Value of a full bar. Default 100, or 1 with "percent".'
                },
                format: chatUiFormatSchema({
                    type: 'number',
                    description:
                        'Shows the value and max in this format, as "$7,200 of $10,000". ' +
                        'percent shows the share of max. Default the whole percent of max.'
                }),
                intent: {
                    enum: CHAT_UI_INTENTS,
                    description: 'Color of the fill. Default "primary".'
                },
                target: {
                    type: 'number',
                    description: 'Value to mark with a line, for a goal.'
                }
            }
        },
        standalone: false,
        render: (bar, {isPartial}) => {
            if (!isBar(bar) || (isPartial && !isSettled(bar))) return null;
            const max = toMax(bar);
            return progressBar({
                className: 'xh-chat-ui-progress-bar',
                label: bar.label,
                value: bar.value,
                max,
                valueRenderer: toValueRenderer(bar.format, max),
                intent: toHoistIntent(bar.intent),
                // The target is the last prop, so while streaming it may be cut short.
                target: !isPartial && isFinite(bar.target) ? bar.target : null
            });
        },
        result: ({label}) => label,
        example: {
            label: 'Budget',
            value: 7200,
            max: 10000,
            format: {name: 'number', prefix: '$', precision: 0},
            intent: 'warning'
        }
    };
}

//------------------
// Implementation
//------------------
const DESCRIPTION =
    'A progress bar: a label and a value against a maximum. Use it for usage against a limit, ' +
    'or for the progress of a task or a goal. Put several in a stack.';

// A bar with no number has no place on its track, and Hoist would draw it empty.
function isBar(bar: unknown): bar is ChatUiProgressBarSpecProps {
    if (!isPlainObject(bar)) return false;
    const {label, value} = bar as ChatUiProgressBarSpecProps;
    return isString(label) && !isEmpty(label) && isFinite(value);
}

// The model writes the props in the order of the schema. Once `intent` or `target` has arrived, the
// value, the maximum and the format before them are final. A number still being written may be cut
// short, so a bar drawn sooner could show a wrong value.
function isSettled(bar: ChatUiProgressBarSpecProps): boolean {
    return has(bar, 'intent') || has(bar, 'target');
}

// A full bar is above zero. A fraction, as the percent format takes it, is full at 1.
function toMax({max, format}: ChatUiProgressBarSpecProps): number {
    return isFinite(max) && max > 0 ? max : getFormatName(format) === 'percent' ? 1 : 100;
}

// The figure over the bar. With no valid format, null leaves Hoist's default: the value as a whole
// percent of `max`. With `percent`, one figure: the share of `max`. A model may write a fraction
// with no `max`, or a raw value with its `max`, and both read the same.
function toValueRenderer(ref: FormatRef, max: number): (value: number) => ReactNode {
    const format = toValidFormat(ref, 'number', null);
    if (format == null) return null;
    const fmt = (it: number) => fmtChatUiValue(it, format, {compact: true, output: 'text'});
    return value =>
        getFormatName(format) === 'percent' ? fmt(value / max) : `${fmt(value)} of ${fmt(max)}`;
}
