import {initTestAppAsync} from '@xh/hoist/test-support';
import {createStreamingParser} from '@openuidev/lang-core';
import {cloneDeep} from 'lodash';
import {beforeAll, describe, expect, it} from 'vitest';
import {
    chatUiRecordCardSpec,
    chatUiChartSpec,
    chatUiStatCardStripSpec,
    chatUiStackSpec,
    chatUiMarkdownSpec,
    chatUiXYChartSpec
} from '../../desktop/cmp/genui';
import {chatUiActionSchema} from '../ChatUiAction';
import {ChatUiCatalog} from '../ChatUiCatalog';
import type {ChatUiComponentSpec} from '../ChatUiComponentSpec';
import {toOpenUiLibrary} from './OpenUiLibrary';

/**
 * toOpenUiLibrary turns a catalog into the JSON Schema library that lang-core parses OpenUI Lang
 * against, and the signatures the prompt shows the model. Apps rely on it to accept the same
 * components, props and child lists the catalog declares, with no Zod library of their own.
 */
describe('toOpenUiLibrary', () => {
    beforeAll(async () => {
        await initTestAppAsync();
    });

    it('builds a $defs entry per component, with props in schema order and additionalProperties false', () => {
        const {schema} = toOpenUiLibrary(createCatalog(), {root: 'Stack'});

        expect(Object.keys(schema.$defs)).toEqual([
            'Stack',
            'Metric',
            'Button',
            'ActionExpression'
        ]);
        expect(schema.$defs.Metric).toEqual({
            type: 'object',
            properties: METRIC.props.properties,
            required: ['label', 'value'],
            additionalProperties: false,
            description: 'A KPI tile.'
        });
        expect(Object.keys(schema.$defs.Metric.properties)).toEqual(['label', 'value', 'format']);
        expect(schema).toMatchObject({
            type: 'object',
            properties: {
                Stack: {$ref: '#/$defs/Stack'},
                Metric: {$ref: '#/$defs/Metric'},
                Button: {$ref: '#/$defs/Button'}
            },
            required: ['Stack', 'Metric', 'Button'],
            additionalProperties: false
        });
    });

    it('turns the default slot into a first children array of refs, and a named slot into a property after the props', () => {
        const {schema} = toOpenUiLibrary(createCatalog(), {
                root: 'Stack',
                slotAccepts: {Stack: {footer: ['Button']}}
            }),
            {properties, required} = schema.$defs.Stack;

        expect(Object.keys(properties)).toEqual(['children', 'gap', 'title', 'footer']);
        expect(properties.children).toEqual({
            type: 'array',
            items: {
                anyOf: [{$ref: '#/$defs/Stack'}, {$ref: '#/$defs/Metric'}, {$ref: '#/$defs/Button'}]
            }
        });
        expect(properties.footer).toEqual({type: 'array', items: {$ref: '#/$defs/Button'}});
        expect(required).toEqual([]);
    });

    it('throws when a slot would replace a prop of the same name', () => {
        const stack = {
            ...STACK,
            props: {type: 'object', properties: {children: {type: 'string'}}}
        };
        expect(() =>
            toOpenUiLibrary(new ChatUiCatalog({components: [stack, METRIC]}), {root: 'Stack'})
        ).toThrow(`'Stack'`);
        expect(() =>
            toOpenUiLibrary(new ChatUiCatalog({components: [stack, METRIC]}), {root: 'Stack'})
        ).toThrow(`'children'`);
    });

    it('turns an action prop into a ref to ActionExpression', () => {
        const {schema} = toOpenUiLibrary(createCatalog(), {root: 'Stack'});

        expect(schema.$defs.Button.properties).toEqual({
            label: {type: 'string'},
            action: {$ref: '#/$defs/ActionExpression'},
            more: {type: 'array', items: {$ref: '#/$defs/ActionExpression'}}
        });
        expect(schema.$defs.ActionExpression).toEqual(ACTION_EXPRESSION);
    });

    it('maps the actions of the built-in record card to an array of ActionExpression refs', () => {
        const catalog = new ChatUiCatalog({
                components: [chatUiStackSpec(), chatUiRecordCardSpec()]
            }),
            {schema, components} = toOpenUiLibrary(catalog, {root: 'stack'});

        expect(schema.$defs.RecordCard.properties.actions).toEqual({
            type: 'array',
            items: {$ref: '#/$defs/ActionExpression'}
        });
        expect(schema.$defs.ActionExpression).toEqual(ACTION_EXPRESSION);
        // The record card takes only `send` actions, so its prop lists the one step that makes one.
        expect(components.RecordCard.signature).toContain('actions?: @ToAssistant[]');
    });

    it('does not recognize a clone of an action schema, which must be placed as is', () => {
        const button = {
                ...BUTTON,
                props: {
                    type: 'object',
                    properties: {action: cloneDeep(chatUiActionSchema({types: ['send']}))}
                }
            },
            catalog = new ChatUiCatalog({components: [STACK, button]}),
            {schema, components} = toOpenUiLibrary(catalog, {root: 'Stack'});

        expect(schema.$defs.Button.properties.action).toEqual(button.props.properties.action);
        expect(schema.$defs.ActionExpression).toBeUndefined();
        expect(components.Button.signature).toMatch(
            /^Button\(action\?: \{type: "send"; text: string; context\?: object;/
        );
    });

    it('writes a signature per component, with optional props marked and enums listed', () => {
        const table: ChatUiComponentSpec = {
                name: 'Table',
                description: 'A table.',
                props: {
                    type: 'object',
                    required: ['rows'],
                    properties: {
                        rows: {type: 'array', items: {type: 'object'}},
                        tags: {type: 'array', items: {type: 'string'}},
                        meta: {type: 'object'},
                        count: {type: 'integer'},
                        shown: {type: 'boolean'},
                        extra: {}
                    }
                },
                render: () => null
            },
            catalog = new ChatUiCatalog({components: [STACK, METRIC, BUTTON, table]}),
            {components} = toOpenUiLibrary(catalog, {
                root: 'Stack',
                slotAccepts: {Stack: {default: ['Metric'], footer: ['Metric', 'Button']}}
            });

        expect(components.Metric).toEqual({
            signature: 'Metric(label: string, value: number, format?: "number" | "percent")',
            description: 'A KPI tile.'
        });
        expect(components.Stack.signature).toBe(
            'Stack(children?: Metric[], gap?: "small" | "large", title?: string, ' +
                'footer?: (Metric | Button)[])'
        );
        expect(components.Button.signature).toBe(
            'Button(label: string, action?: @ToAssistant, more?: ActionExpression[])'
        );
        expect(components.Table.signature).toBe(
            'Table(rows: object[], tags?: string[], meta?: object, count?: number, ' +
                'shown?: boolean, extra?: any)'
        );
    });

    it('shows the fields of objects and of object lists in the signatures of built-ins', () => {
        const catalog = new ChatUiCatalog({
                components: [
                    chatUiStackSpec(),
                    chatUiStatCardStripSpec(),
                    chatUiChartSpec(),
                    chatUiRecordCardSpec()
                ]
            }),
            {components} = toOpenUiLibrary(catalog, {root: 'stack'});

        expect(components.StatCardStrip.signature).toContain(
            'StatCardStrip(cards: {label: string; value: number | string; format?: NumberFormat; ' +
                'delta?: number; deltaFormat?: NumberFormat;'
        );
        expect(components.StatCardStrip.signature).toContain('; trend?: number[]}[])');
        expect(components.Chart.signature).toContain(
            'xAxis?: {type?: "category" | "datetime"; categories?: string[]; title?: string; ' +
                'format?: DateFormat}'
        );
        expect(components.Chart.signature).toContain(
            'series: {name: string; data: (number | (number | string)[])[]}[]'
        );
        expect(components.RecordCard.signature).toContain(
            'fields: {label: string; value: number | string; format?: NumberFormat}[]'
        );
    });

    it('names each format type once, with its full type, and only the names in use', () => {
        const catalog = new ChatUiCatalog({
                components: [chatUiStackSpec(), chatUiStatCardStripSpec(), chatUiChartSpec()]
            }),
            {types} = toOpenUiLibrary(catalog, {root: 'stack'}),
            names =
                '"number" | "thousands" | "millions" | "billions" | "quantity" | "price" | "percent"';

        // No signature here takes a format of either type.
        expect(Object.keys(types)).toEqual(['NumberFormat', 'DateFormat']);
        expect(types.NumberFormat).toBe(
            `${names} | {name: string; precision?: "auto" | number(0..12); ` +
                'unscaledPrecision?: "auto" | number(0..12); prefix?: string; ' +
                'label?: boolean | string; withCommas?: boolean; withPlusSign?: boolean; ' +
                'ledger?: boolean; colorSpec?: boolean}'
        );
        expect(types.DateFormat).toBe(
            '"date" | "dateTime" | "dateTimeSec" | "time" | "compactDate" | ' +
                '{name: string; fmt?: string}'
        );
        // The parse schema keeps the full format schema.
        expect(
            toOpenUiLibrary(catalog, {root: 'stack'}).schema.$defs.Chart.properties.yAxis
        ).toEqual(chatUiChartSpec().props.properties.yAxis);
    });

    it('names no types for a catalog with no format props', () => {
        expect(toOpenUiLibrary(createCatalog(), {root: 'Stack'}).types).toEqual({});
    });

    it('adds a Props line to the description, with the first line of each prop description', () => {
        const catalog = new ChatUiCatalog({
                components: [chatUiStackSpec(), chatUiStatCardStripSpec()]
            }),
            {components} = toOpenUiLibrary(catalog, {root: 'stack'}),
            [description, props] = components.StatCardStrip.description.split('\n');

        expect(description).toBe(chatUiStatCardStripSpec().description);
        expect(props).toMatch(/^Props: /);
        expect(props).toContain(
            'cards[].value: A number, or short text shown as is. Send the full number - with ' +
                'the number format, a large value shows in a compact form, such as $48.5B.'
        );
        expect(props).toContain('; cards[].delta: Change in the value');
        // A prop with no description is left out.
        expect(props).not.toContain('cards[].label');
        expect(components.Stack.description).toContain(
            '\nProps: direction: Default "column".; gap: Space between children.'
        );
    });

    it('caps the Props line at 600 characters, at a prop boundary', () => {
        const spec: ChatUiComponentSpec = {
                name: 'Wide',
                description: 'Many props.',
                props: {
                    type: 'object',
                    properties: Object.fromEntries(
                        Array.from({length: 20}, (_, idx) => [
                            `p${idx}`,
                            {type: 'string', description: `${'x'.repeat(50)}\nSecond line.`}
                        ])
                    )
                },
                render: () => null
            },
            {components} = toOpenUiLibrary(new ChatUiCatalog({components: [STACK, spec]}), {
                root: 'Stack'
            }),
            props = components.Wide.description.split('\n')[1];

        expect(props.length).toBeLessThanOrEqual(600);
        expect(props).toMatch(/; p\d+: x{50}$/);
        expect(props).not.toContain('Second line.');
        expect(components.Stack.description).toBe('A stack of children.');
    });

    it('writes a union for a list of types or for anyOf, and quotes keys that need it', () => {
        const spec: ChatUiComponentSpec = {
                name: 'Odd',
                description: 'Odd props.',
                props: {
                    type: 'object',
                    properties: {
                        id: {type: ['string', 'integer', 'number']},
                        size: {anyOf: [{type: 'number'}, {enum: ['auto']}]},
                        meta: {type: 'object', properties: {'x-y': {type: 'boolean'}}},
                        loose: {anyOf: [{type: 'string'}, {}]}
                    }
                },
                render: () => null
            },
            catalog = new ChatUiCatalog({components: [STACK, spec]}),
            {components} = toOpenUiLibrary(catalog, {root: 'Stack'});

        expect(components.Odd.signature).toBe(
            'Odd(id?: string | number, size?: number | "auto", meta?: {"x-y"?: boolean}, ' +
                'loose?: any)'
        );
    });

    it('names the XY chart XYChart by default, to keep its acronym', () => {
        const library = toOpenUiLibrary(
            new ChatUiCatalog({components: [chatUiStackSpec(), chatUiXYChartSpec()]}),
            {root: 'stack'}
        );

        expect(Object.keys(library.components)).toEqual(['Stack', 'XYChart']);
        expect(library.toCatalogName('XYChart')).toBe('xyChart');
        expect(library.toCatalogName('XyChart')).toBeNull();
    });

    it('maps component names both ways with componentName', () => {
        const library = toOpenUiLibrary(createCatalog(), {
            root: 'Stack',
            componentName: spec => `Ui${spec.name}`
        });

        expect(library.root).toBe('UiStack');
        expect(Object.keys(library.components)).toEqual(['UiStack', 'UiMetric', 'UiButton']);
        expect(library.schema.$defs.UiStack.properties.children).toMatchObject({
            items: {
                anyOf: [
                    {$ref: '#/$defs/UiStack'},
                    {$ref: '#/$defs/UiMetric'},
                    {$ref: '#/$defs/UiButton'}
                ]
            }
        });
        expect(library.toCatalogName('UiMetric')).toBe('Metric');
        expect(library.toCatalogName('Metric')).toBeNull();
        expect(library.toCatalogName('constructor')).toBeNull();
    });

    it('reads an alias as its component, with the same arguments, and leaves it out of the signatures', () => {
        const library = toOpenUiLibrary(createCatalog(), {
            root: 'Stack',
            componentAliases: {Tile: 'Metric', Kpi: 'Metric'}
        });

        expect(library.toCatalogName('Tile')).toBe('Metric');
        expect(library.toCatalogName('Kpi')).toBe('Metric');
        expect(library.schema.properties).toMatchObject({
            Tile: {$ref: '#/$defs/Tile'},
            Kpi: {$ref: '#/$defs/Kpi'}
        });
        expect(library.schema.$defs.Tile).toEqual(library.schema.$defs.Metric);
        expect(library.schema.$defs.Stack.properties.children).toMatchObject({
            items: {
                anyOf: [
                    {$ref: '#/$defs/Stack'},
                    {$ref: '#/$defs/Metric'},
                    {$ref: '#/$defs/Button'},
                    {$ref: '#/$defs/Tile'},
                    {$ref: '#/$defs/Kpi'}
                ]
            }
        });

        // The prompt shows only the component's own name.
        expect(Object.keys(library.components)).toEqual(['Stack', 'Metric', 'Button']);
        expect(library.components.Stack.signature).not.toContain('Tile');

        // lang-core's parser reads the alias by the component's argument order.
        const parser = createStreamingParser(library.schema, library.root),
            {root, meta} = parser.set('root = Stack([t])\nt = Tile("Revenue", 1250000)', true);
        expect(meta.errors).toEqual([]);
        expect(root.props.children[0]).toMatchObject({
            typeName: 'Tile',
            props: {label: 'Revenue', value: 1250000}
        });
    });

    it('reads a component hidden from the model, and its alias, but shows neither in the signatures', () => {
        const catalog = new ChatUiCatalog({
                components: [STACK, METRIC, {...BUTTON, sendToModel: false}]
            }),
            library = toOpenUiLibrary(catalog, {root: 'Stack', componentAliases: {Cta: 'Button'}}),
            {schema, components} = library;

        expect(Object.keys(components)).toEqual(['Stack', 'Metric']);
        expect(components.Stack.signature).toContain('children?: (Stack | Metric)[]');
        expect(components.Stack.signature).not.toContain('Button');
        expect(library.actionSteps).toEqual([]);

        expect(schema.properties).toMatchObject({
            Button: {$ref: '#/$defs/Button'},
            Cta: {$ref: '#/$defs/Cta'}
        });
        expect(schema.$defs.Stack.properties.children).toEqual({
            type: 'array',
            items: {
                anyOf: [
                    {$ref: '#/$defs/Stack'},
                    {$ref: '#/$defs/Metric'},
                    {$ref: '#/$defs/Button'},
                    {$ref: '#/$defs/Cta'}
                ]
            }
        });
        expect(library.toCatalogName('Cta')).toBe('Button');

        const parser = createStreamingParser(schema, library.root),
            {root, meta} = parser.set(
                'root = Stack([b, c])\nb = Button("Go")\nc = Cta("Again")',
                true
            );
        expect(meta.errors).toEqual([]);
        expect(root.props.children).toMatchObject([
            {typeName: 'Button', props: {label: 'Go'}},
            {typeName: 'Cta', props: {label: 'Again'}}
        ]);
    });

    it('throws when the root is hidden from the model', () => {
        const catalog = new ChatUiCatalog({components: [{...STACK, sendToModel: false}, METRIC]});
        expect(() => toOpenUiLibrary(catalog, {root: 'Stack'})).toThrow(
            `OpenUI root 'Stack' must be sent to the model`
        );
    });

    it('throws for a slot that accepts only components hidden from the model', () => {
        const catalog = new ChatUiCatalog({
            components: [STACK, {...METRIC, sendToModel: false}, BUTTON]
        });
        expect(() =>
            toOpenUiLibrary(catalog, {root: 'Stack', slotAccepts: {Stack: {default: ['Metric']}}})
        ).toThrow(`'default' slot that accepts only components with sendToModel: false`);
    });

    it('accepts an alias in a slot only where the slot accepts its component', () => {
        const {schema} = toOpenUiLibrary(createCatalog(), {
            root: 'Stack',
            componentAliases: {Tile: 'Metric', Cta: 'Button'},
            slotAccepts: {Stack: {default: ['Metric']}}
        });

        expect(schema.$defs.Stack.properties.children).toMatchObject({
            items: {anyOf: [{$ref: '#/$defs/Metric'}, {$ref: '#/$defs/Tile'}]}
        });
    });

    it.each([
        ['is not a valid OpenUI name', {tile: 'Metric'}, `'tile'`],
        ['is the name of a component', {Button: 'Metric'}, `'Button'`],
        ['names no component of the catalog', {Tile: 'Gauge'}, `'Gauge'`],
        ['is a call of OpenUI Lang itself', {Filter: 'Metric'}, `'Filter'`]
    ])('throws when an alias %s', (_, componentAliases, message) => {
        expect(() => toOpenUiLibrary(createCatalog(), {root: 'Stack', componentAliases})).toThrow(
            message
        );
    });

    it("maps the kit's lowercase built-in names to uppercase OpenUI names by default", () => {
        const catalog = new ChatUiCatalog({
                components: [chatUiStackSpec(), chatUiRecordCardSpec(), chatUiMarkdownSpec()]
            }),
            library = toOpenUiLibrary(catalog, {root: 'stack'});

        expect(library.root).toBe('Stack');
        expect(Object.keys(library.components)).toEqual(['Stack', 'RecordCard', 'Markdown']);
        expect(library.toCatalogName('RecordCard')).toBe('recordCard');
        expect(library.toCatalogName('recordCard')).toBeNull();
    });

    it('throws when a component name is not a valid OpenUI component name', () => {
        expect(() =>
            toOpenUiLibrary(createCatalog(), {
                root: 'Stack',
                componentName: spec => spec.name.toLowerCase()
            })
        ).toThrow(`'stack'`);
    });

    it('throws when a component name or an alias is a type name of the prompt', () => {
        ['ActionExpression', 'NumberFormat', 'DateFormat', 'Format'].forEach(type => {
            expect(() =>
                toOpenUiLibrary(createCatalog(), {
                    root: 'Stack',
                    componentName: spec => (spec.name === 'Metric' ? type : spec.name)
                })
            ).toThrow(`OpenUI name '${type}'`);
            expect(() =>
                toOpenUiLibrary(createCatalog(), {
                    root: 'Stack',
                    componentAliases: {[type]: 'Metric'}
                })
            ).toThrow(`OpenUI alias '${type}'`);
        });
    });

    it('throws when a component name is a call of OpenUI Lang itself', () => {
        expect(() =>
            toOpenUiLibrary(createCatalog(), {
                root: 'Stack',
                componentName: spec => (spec.name === 'Metric' ? 'Query' : spec.name)
            })
        ).toThrow(`'Query'`);
    });

    it('throws when two components map to the same OpenUI name', () => {
        const catalog = new ChatUiCatalog({components: [STACK, {...METRIC, name: 'stack'}]});
        expect(() => toOpenUiLibrary(catalog, {root: 'Stack'})).toThrow(
            "catalog component 'Stack' maps to it too"
        );
    });

    it('throws when root is not a container of the catalog', () => {
        const catalog = createCatalog();
        expect(() => toOpenUiLibrary(catalog, {root: 'Chart'})).toThrow(`'Chart'`);
        expect(() => toOpenUiLibrary(catalog, {root: 'Metric'})).toThrow('default');
        expect(() =>
            toOpenUiLibrary(catalog, {root: 'Stack', slotAccepts: {Stack: {default: ['Chart']}}})
        ).toThrow(`'Chart'`);
    });

    it('drives lang-core: a program over the schema parses to the right typeNames and props', () => {
        const library = toOpenUiLibrary(createCatalog(), {root: 'Stack'}),
            parser = createStreamingParser(library.schema, library.root),
            {root, meta} = parser.set(
                [
                    'root = Stack([rev, Metric("Margin", 0.4, "percent")], "small", "Q3", [ask])',
                    'rev = Metric("Revenue", 12)',
                    'ask = Button("Why?", @ToAssistant("Why did revenue fall?"))'
                ].join('\n'),
                true
            );

        expect(meta.errors).toEqual([]);
        expect(root).toMatchObject({
            typeName: 'Stack',
            props: {
                gap: 'small',
                title: 'Q3',
                footer: [{typeName: 'Button', props: {label: 'Why?'}}],
                children: [
                    {typeName: 'Metric', props: {label: 'Revenue', value: 12}},
                    {
                        typeName: 'Metric',
                        props: {label: 'Margin', value: 0.4, format: 'percent'}
                    }
                ]
            }
        });
        const action = (root.props.footer as any)[0].props.action;
        expect(action).toMatchObject({k: 'Comp', name: 'ToAssistant'});
    });
});

//------------------
// Helpers
//------------------
const STACK: ChatUiComponentSpec = {
    name: 'Stack',
    description: 'A stack of children.',
    props: {
        type: 'object',
        properties: {gap: {enum: ['small', 'large']}, title: {type: 'string', maxLength: 80}}
    },
    slots: ['default', 'footer'],
    render: () => null
};

const METRIC: ChatUiComponentSpec = {
    name: 'Metric',
    description: 'A KPI tile.',
    props: {
        type: 'object',
        required: ['label', 'value'],
        properties: {
            label: {type: 'string'},
            value: {type: 'number'},
            format: {type: 'string', enum: ['number', 'percent']}
        }
    },
    render: () => null
};

const BUTTON: ChatUiComponentSpec = {
    name: 'Button',
    description: 'A button that runs an action.',
    props: {
        type: 'object',
        required: ['label'],
        properties: {
            label: {type: 'string'},
            action: chatUiActionSchema({types: ['send']}),
            more: {type: 'array', items: chatUiActionSchema()}
        }
    },
    render: () => null
};

const ACTION_EXPRESSION = {
    anyOf: [
        {
            type: 'object',
            properties: {type: {type: 'string', const: 'open_url'}, url: {type: 'string'}},
            required: ['type', 'url'],
            additionalProperties: false
        },
        {
            type: 'object',
            properties: {
                type: {type: 'string', const: 'continue_conversation'},
                context: {type: 'string'}
            },
            required: ['type'],
            additionalProperties: false
        },
        {
            type: 'object',
            properties: {
                type: {type: 'string'},
                params: {
                    type: 'object',
                    propertyNames: {type: 'string'},
                    additionalProperties: {}
                }
            },
            required: ['type'],
            additionalProperties: false
        }
    ]
};

function createCatalog(): ChatUiCatalog {
    return new ChatUiCatalog({components: [STACK, METRIC, BUTTON]});
}
