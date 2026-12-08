import {dropRight, escape, isFinite, isPlainObject, isString} from 'lodash';
import {div} from '@xh/hoist/cmp/layout';
import {treeMap, TreeMapModel} from '@xh/hoist/cmp/treemap';
import {
    creates,
    hoistCmp,
    HoistModel,
    type HoistProps,
    managed,
    type PlainObject
} from '@xh/hoist/core';
import {Store, type StoreRecord} from '@xh/hoist/data';
import {Icon} from '@xh/hoist/icon';
import {computed} from '@xh/hoist/mobx';
import type {FormatRef} from '@xh/hoist/format';
import {chatUiFormatSchema, type ChatUiComponentSpec, fmtChatUiValue} from '../../../genui';
import {toValidFormat, withFormatOptions} from '../../../genui/impl/formatSupport';
import {chatUiFrame, chatUiSkeleton} from './ChatUiFrame';
import type {ChatUiSpecOptions} from './Types';
import './ChatUiTreeMap.scss';

/** One box of a {@link ChatUiTreeMap}, as written by the model. */
export interface ChatUiTreeMapNode {
    /** Name of the box, such as `Rates`. */
    label: string;

    /** Size of the box. The box takes the absolute value, and a zero shows no box. */
    value: number;

    /**
     * Sets the color of the box: green above zero and red below, stronger the further from zero.
     * Default none - a neutral box.
     */
    heat?: number;
}

/** Props of a {@link ChatUiTreeMap}, as written by the model. */
export interface ChatUiTreeMapSpecProps {
    /** Title of the treemap, shown in its header strip. */
    title?: string;

    /** The boxes. */
    nodes: ChatUiTreeMapNode[];

    /** How a value displays in the tooltip: a Hoist format reference. Default `number`. */
    format?: FormatRef;

    /** What the heat measures, such as `Day change`. Names it in the tooltip. Default `Heat`. */
    heatLabel?: string;

    /** How a heat displays in the tooltip: a Hoist format reference. Default `number`. */
    heatFormat?: FormatRef;
}

/** Options for {@link chatUiTreeMapSpec}. */
export interface ChatUiTreeMapSpecOptions extends ChatUiSpecOptions {
    /** Most boxes the model may send. Default 60. */
    maxNodes?: number;

    /** Height of the treemap, in pixels. Default the `--xh-chat-chart-height` CSS variable. */
    height?: number;
}

/**
 * A treemap component for a {@link ChatUiCatalog}: boxes sized by one number and colored by
 * another, for the parts of a whole. It renders Hoist's `TreeMap`, over a `TreeMapModel` and a
 * `Store` that it creates once and loads as the boxes stream in.
 *
 * The treemap needs Highcharts with two modules, which the app imports in its `Bootstrap.ts`:
 * `highcharts/modules/heatmap`, then `highcharts/modules/treemap`. The first holds the color axis
 * that colors a box by its heat. With no heatmap module, every box takes one default color.
 *
 * The model writes the boxes before the formats, so that `TreeMap("Title", [...])` is a whole
 * call in OpenUI Lang. The tooltip reads the formats when it shows.
 *
 * The model's tool is `show_tree_map`. With a `name`, it is `show_<name>`.
 */
export function chatUiTreeMapSpec(
    opts: ChatUiTreeMapSpecOptions = {}
): ChatUiComponentSpec<ChatUiTreeMapSpecProps> {
    const {name = NAME, description = DESCRIPTION, maxNodes = 60, height} = opts;

    return {
        name,
        toolName: name === NAME ? 'show_tree_map' : null,
        description,
        props: {
            type: 'object',
            required: ['nodes'],
            additionalProperties: false,
            properties: {
                title: {type: 'string', maxLength: 120},
                nodes: {
                    type: 'array',
                    minItems: 1,
                    maxItems: maxNodes,
                    items: {
                        type: 'object',
                        required: ['label', 'value'],
                        additionalProperties: false,
                        properties: {
                            label: {type: 'string', minLength: 1, maxLength: 60},
                            value: {
                                type: 'number',
                                description: 'Size of the box. Its sign is ignored.'
                            },
                            heat: {
                                type: 'number',
                                description:
                                    'Color of the box: green above zero, red below, stronger ' +
                                    'further from zero. Default a neutral box.'
                            }
                        }
                    }
                },
                format: chatUiFormatSchema({type: 'number'}),
                heatLabel: {
                    type: 'string',
                    maxLength: 40,
                    description: 'What the heat measures - e.g. "Day change".'
                },
                heatFormat: chatUiFormatSchema({
                    type: 'number',
                    description: 'Format of the heat, as for format. Default number.'
                })
            }
        },
        render: (props, {isPartial}) => chatUiTreeMap({...props, height, isPartial}),
        example: {
            title: 'Exposure by desk',
            nodes: [
                {label: 'Rates', value: 4200000, heat: 0.012},
                {label: 'Credit', value: 2600000, heat: -0.008},
                {label: 'FX', value: 1100000}
            ],
            format: {name: 'millions', prefix: '$', precision: 1, label: true},
            heatLabel: 'Day change',
            heatFormat: {name: 'percent', precision: 1}
        }
    };
}

/** Props for {@link ChatUiTreeMap}. */
export interface ChatUiTreeMapProps extends HoistProps, Partial<ChatUiTreeMapSpecProps> {
    /** Height of the treemap, in pixels. Default the `--xh-chat-chart-height` CSS variable. */
    height?: number;

    /** True while the props stream. The last box is left out, as it may be cut short. */
    isPartial?: boolean;
}

/**
 * Boxes sized by one number and colored by another - the component that
 * {@link chatUiTreeMapSpec} renders. It owns one Hoist `TreeMapModel` and its `Store` for its
 * life, and loads the store as the boxes change. Labels are escaped, as Highcharts reads a label
 * as HTML.
 */
export const [ChatUiTreeMap, chatUiTreeMap] = hoistCmp.withFactory<ChatUiTreeMapProps>({
    displayName: 'ChatUiTreeMap',
    className: 'xh-chat-ui-tree-map',
    // Its own model, kept out of context, so that it needs no model above it.
    model: creates(() => new ChatUiTreeMapLocalModel(), {publishMode: 'none'}),

    render({model, className, title, height, isPartial}) {
        const impl = model as ChatUiTreeMapLocalModel,
            {hasBoxes, treeMapModel} = impl,
            isBuilding = isPartial && !hasBoxes;

        return chatUiFrame({
            className,
            title,
            icon: Icon.treeList(),
            status: isBuilding && !title ? 'Building treemap…' : null,
            children: div({
                className: 'xh-chat-ui-tree-map__body',
                style: height ? {height} : null,
                children: isBuilding
                    ? chatUiSkeleton(null)
                    : hasBoxes
                      ? treeMap({model: treeMapModel})
                      : div({
                            className: 'xh-chat-ui-center',
                            role: 'note',
                            children: 'No values to show.'
                        })
            })
        });
    }
});

//------------------
// Implementation
//------------------
const NAME = 'treeMap',
    DESCRIPTION =
        'A treemap: one box per item, sized by its value and optionally colored by a second ' +
        'number, its heat. Use it for the parts of a whole where relative size matters, such as ' +
        'exposure by desk colored by the day change. Prefer a chart for a trend, and a grid when ' +
        'exact values matter.';

class ChatUiTreeMapLocalModel extends HoistModel {
    override xhImpl = true;

    @managed store = new Store({
        fields: [
            {name: 'name', type: 'string'},
            {name: 'value', type: 'number'},
            {name: 'heat', type: 'number'},
            {name: 'color', type: 'number'}
        ]
    });

    @managed treeMapModel = new TreeMapModel({
        store: this.store,
        labelField: 'name',
        valueField: 'value',
        heatField: 'color',
        tooltip: record => this.renderTooltip(record)
    });

    get props(): ChatUiTreeMapProps {
        return this.componentProps as ChatUiTreeMapProps;
    }

    /**
     * The complete boxes, as store data. Highcharts reads a name as HTML, so it is escaped. `heat`
     * is what the model wrote, for the tooltip, and `color` is the heat that colors the box.
     */
    @computed
    get rows(): PlainObject[] {
        const {nodes, isPartial} = this.props,
            // While streaming, the last box may be cut short - its value still being written.
            complete = (isPartial ? dropRight(nodes) : (nodes ?? [])).filter(
                it => isPlainObject(it) && isString(it.label) && isFinite(it.value)
            ),
            // Hoist's TreeMap scales each heat by the largest, so heats that are all zero give
            // it no scale and a color it cannot compute. Such boxes are neutral.
            hasHeat = complete.some(it => isFinite(it.heat) && it.heat !== 0);

        return complete.map(({label, value, heat}, idx) => ({
            id: idx,
            name: escape(label),
            value,
            heat: isFinite(heat) ? heat : null,
            color: hasHeat && isFinite(heat) ? heat : null
        }));
    }

    /** True if any complete box has a size. Hoist's TreeMap draws no box for a zero. */
    @computed
    get hasBoxes(): boolean {
        return this.rows.some(it => it.value !== 0);
    }

    override onLinked() {
        super.onLinked();
        this.addReaction({
            track: () => this.rows,
            run: rows => this.store.loadData(rows),
            equals: 'structural',
            fireImmediately: true
        });
    }

    // Hoist's own tooltip markup, with the model's label for the heat and the chat's formats.
    private renderTooltip(record: StoreRecord): string {
        const {heatLabel} = this.props,
            // A format still streaming in, or one not valid, shows as a plain number.
            format = toValidFormat(this.props.format, 'number', null),
            heatFormat = toValidFormat(this.props.heatFormat, 'number', null),
            {name, value, heat} = record.data,
            row = (label: string, html: unknown) =>
                `<div class='xh-treemap-tooltip__row'><div>${label}:</div><div>${html}</div></div>`;

        return (
            `<div class='xh-treemap-tooltip'>` +
            `<div class='xh-treemap-tooltip__label'>${name}</div>` +
            row('Value', fmtChatUiValue(value, format, {output: 'html'})) +
            (isFinite(heat)
                ? row(
                      escape(heatLabel || 'Heat'),
                      fmtChatUiValue(heat, withFormatOptions(heatFormat, {withSignGlyph: true}), {
                          output: 'html'
                      })
                  )
                : '') +
            `</div>`
        );
    }
}
