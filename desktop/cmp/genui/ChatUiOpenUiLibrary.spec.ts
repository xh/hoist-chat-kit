import {render} from '@testing-library/react';
import {fragment} from '@xh/hoist/cmp/layout';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {beforeAll, describe, expect, it, onTestFinished, vi} from 'vitest';
import type {ChatModel} from '../../../core';
import {ChatUiCatalog} from '../../../genui';
import {openUiLangFormat, toOpenUiLibrary} from '../../../genui/openui';
import {chatUiBadgeSpec} from './ChatUiBadge';
import {chatUiCalloutSpec} from './ChatUiCallout';
import {chatUiIconSpec} from './ChatUiIcon';
import {chatUiProgressBarSpec} from './ChatUiProgressBar';
import {chatUiPropertyTableSpec} from './ChatUiPropertyTable';
import {chatUiSeparatorSpec} from './ChatUiSeparator';
import {chatUiCardSpec} from './ChatUiCard';
import {chatUiStackSpec} from './ChatUiStack';
import {chatUiTabContainerSpec} from './ChatUiTabContainer';
import {chatUiMarkdownSpec} from './ChatUiMarkdown';
import {chatUiTreeMapSpec} from './ChatUiTreeMap';
import {chatUiCategoryChartSpec} from './ChatUiCategoryChart';
import {chatUiChartSpec} from './ChatUiChart';
import {chatUiGridSpec} from './ChatUiGrid';
import {chatUiInputSpecs} from './ChatUiInput';
import {chatUiRecordCardSpec} from './ChatUiRecordCard';
import {chatUiStatCardStripSpec} from './ChatUiStatCardStrip';
import {chatUiTimeSeriesChartSpec} from './ChatUiTimeSeriesChart';
import {chatUiXYChartSpec} from './ChatUiXYChart';
import {isChatUiFormatSchema} from '../../../genui/impl/formatSupport';
import type {PlainObject} from '@xh/hoist/core';

/**
 * Every built-in spec is also an OpenUI component. Apps that take OpenUI Lang rely on the
 * signature a model reads for each one - children first, then props in schema order - and on a
 * program that reaches the Hoist components behind them.
 */
describe('built-in specs as an OpenUI library', () => {
    beforeAll(() => initTestAppAsync());

    const INTENT = '"none" | "primary" | "success" | "warning" | "danger"',
        // The type that NumberFormat stands for.
        FORMAT =
            '"number" | "thousands" | "millions" | "billions" | "quantity" | "price" | ' +
            '"percent" | {name: string; precision?: "auto" | number(0..12); ' +
            'unscaledPrecision?: "auto" | number(0..12); prefix?: string; ' +
            'label?: boolean | string; withCommas?: boolean; withPlusSign?: boolean; ' +
            'ledger?: boolean; colorSpec?: boolean}',
        CHILDREN =
            '(Stack | Markdown | TabContainer | Card | Callout | Badge | Separator | TreeMap | ' +
            'PropertyTable | ProgressBar)[]';

    it('writes a signature per component, with a container taking its children first', () => {
        const {components} = toOpenUiLibrary(createCatalog(), {root: 'stack'});

        expect(components.TabContainer.signature).toBe(
            `TabContainer(children?: ${CHILDREN}, titles: string[])`
        );
        expect(components.Card.signature).toBe(
            `Card(children?: ${CHILDREN}, title?: string, intent?: ${INTENT}, ` +
                'collapsible?: boolean, collapsed?: boolean)'
        );
        expect(components.Callout.signature).toBe(
            `Callout(intent?: ${INTENT}, title?: string, text: string)`
        );
        expect(components.Badge.signature).toBe(`Badge(label: string, intent?: ${INTENT})`);
        expect(components.Separator.signature).toBe('Separator(label?: string)');
        expect(components.TreeMap.signature).toBe(
            'TreeMap(title?: string, nodes: {label: string; value: number; heat?: number}[], ' +
                'format?: NumberFormat, heatLabel?: string, heatFormat?: NumberFormat)'
        );
        expect(components.PropertyTable.signature).toBe(
            'PropertyTable(entries: {label: string; value?: number | string | boolean; ' +
                `format?: NumberFormat; intent?: ${INTENT}}[], columns?: number(1..4))`
        );
        expect(components.ProgressBar.signature).toBe(
            'ProgressBar(label: string, value: number, max?: number, ' +
                `format?: NumberFormat, intent?: ${INTENT}, target?: number)`
        );
    });

    it('names the type of a format prop, and defines each name in use once', () => {
        const {components, types} = toOpenUiLibrary(createCatalog(), {root: 'stack'});

        expect(components.TreeMap.signature).toContain('format?: NumberFormat, ');
        expect(types).toEqual({NumberFormat: FORMAT});
    });

    it('shows the range of each bounded number of every built-in spec in its signature', () => {
        const catalog = new ChatUiCatalog({
                components: [
                    chatUiStackSpec(),
                    chatUiMarkdownSpec(),
                    chatUiTabContainerSpec(),
                    chatUiCardSpec(),
                    chatUiCalloutSpec(),
                    chatUiBadgeSpec(),
                    chatUiIconSpec(),
                    chatUiSeparatorSpec(),
                    chatUiTreeMapSpec(),
                    chatUiPropertyTableSpec(),
                    chatUiProgressBarSpec(),
                    chatUiGridSpec(),
                    chatUiGridSpec({name: 'refGrid', byReference: true}),
                    chatUiChartSpec(),
                    chatUiChartSpec({name: 'refChart', byReference: true}),
                    chatUiTimeSeriesChartSpec(),
                    chatUiCategoryChartSpec(),
                    chatUiXYChartSpec(),
                    chatUiStatCardStripSpec(),
                    chatUiRecordCardSpec(),
                    // The form and the button come with the inputs.
                    ...chatUiInputSpecs()
                ],
                textFormats: [openUiLangFormat({root: 'stack'})],
                modes: ['openui']
            }),
            {components, types} = toOpenUiLibrary(catalog, {root: 'stack'});

        // The bounded number schemas a signature shows, as the library walks them. A format
        // prop shows by its type name, and its own bounds in the named type.
        const countBounds = (schema: PlainObject, depth = 0): number => {
            if (!schema || typeof schema !== 'object' || isChatUiFormatSchema(schema)) return 0;
            if (schema.enum || Object.hasOwn(schema, 'const')) return 0;
            const branches = schema.anyOf ?? schema.oneOf;
            if (branches) return branches.reduce((n, it) => n + countBounds(it, depth), 0);
            const typeList = [schema.type].flat();
            let ret = 0;
            if (typeList.some(it => it === 'number' || it === 'integer')) {
                const bounds = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum'];
                if (bounds.some(it => Number.isFinite(schema[it]))) ret++;
            }
            if (typeList.includes('array')) ret += countBounds(schema.items, depth);
            if (typeList.includes('object') && depth < 3) {
                Object.values<PlainObject>(schema.properties ?? {}).forEach(it => {
                    ret += countBounds(it, depth + 1);
                });
            }
            return ret;
        };

        let checked = 0;
        catalog.components.forEach(spec => {
            // OpenUI names are the catalog names with a capital, such as XYChart for xyChart.
            const key = Object.keys(components).find(
                    it => it.toLowerCase() === spec.name.toLowerCase()
                ),
                signature = components[key]?.signature ?? '',
                expected = Object.values<PlainObject>(spec.props.properties ?? {}).reduce(
                    (n, it) => n + countBounds(it),
                    0
                );
            checked += expected;
            expect(signature.match(/number\(/g)?.length ?? 0, spec.name).toBe(expected);
        });
        expect(checked).toBeGreaterThan(10);
        expect(types.NumberFormat).toContain('precision?: "auto" | number(0..12)');
    });

    it('writes the icon with its name first, and renders it by name', () => {
        const catalog = new ChatUiCatalog({
                components: [chatUiStackSpec(), chatUiIconSpec()],
                textFormats: [openUiLangFormat({root: 'stack'})],
                modes: ['openui']
            }),
            {components} = toOpenUiLibrary(catalog, {root: 'stack'}),
            program = 'root = Stack([mark])\nmark = Icon("warning", "danger", "lg", "Breach")',
            [segment] = catalog.parseText(program, {messageId: 'm1', partId: 'p1'});

        expect(components.Icon.signature).toBe(
            `Icon(name: string, intent?: ${INTENT}, size?: "sm" | "lg" | "xl" | "2x", ` +
                'title?: string)'
        );
        expect(components.Icon.description).toContain('Use one of these names: info, success');

        const {container} = render(
            fragment({
                children: catalog.renderSegment(segment, {
                    chatModel: null as ChatModel,
                    messageId: 'm1',
                    part: {type: 'text', id: 'p1', text: program, state: 'done'}
                })
            })
        );
        expect(container.querySelector('svg.xh-chat-ui-icon title').textContent).toBe('Breach');
    });

    it('tells the model how to write each prop, in the description of its component', () => {
        const {components} = toOpenUiLibrary(createCatalog(), {root: 'stack'});

        expect(components.TabContainer.description).toContain(
            'titles: Title of each tab, in the order'
        );
        expect(components.Callout.description).toContain('intent: "primary" for a note');
        expect(components.TreeMap.description).toContain('nodes[].heat: Color of the box');
    });

    it('renders a program of them with the Hoist components behind each', () => {
        // The app installs Highcharts. With none, Hoist's TreeMap logs an error.
        const error = vi.spyOn(console, 'error').mockImplementation(() => null);
        onTestFinished(() => error.mockRestore());

        const catalog = createCatalog(),
            [segment] = catalog.parseText(PROGRAM, {messageId: 'm1', partId: 'p1'});
        expect(segment).toMatchObject({type: 'document', isPartial: false});
        if (segment.type !== 'document') return;

        expect(segment.document.elements).toMatchObject({
            root: {
                component: 'stack',
                children: ['note', 'tags', 'facts', 'usage', 'rule', 'views']
            },
            note: {
                component: 'callout',
                props: {text: 'VaR is over its limit.', intent: 'warning', title: 'Limit breach'}
            },
            tags: {component: 'badge', props: {label: 'Rates', intent: 'danger'}},
            facts: {
                component: 'propertyTable',
                props: {entries: [{label: 'Desk', value: 'Rates'}], columns: 2}
            },
            usage: {
                component: 'progressBar',
                props: {label: 'VaR', value: 8.1, max: 10, target: 7.5}
            },
            rule: {component: 'separator', props: {}},
            views: {
                component: 'tabContainer',
                props: {titles: ['Exposure', 'Detail']},
                children: ['map', 'detail']
            },
            map: {
                component: 'treeMap',
                props: {title: 'Exposure', nodes: [{label: 'Rates', value: 42}]}
            },
            detail: {
                component: 'card',
                props: {title: 'By desk', collapsible: true},
                children: ['body']
            },
            body: {component: 'markdown', props: {text: 'Rates leads.'}}
        });
        expect(catalog.validateDocument(segment.document)).toEqual([]);

        const {container} = render(
            fragment({
                children: catalog.renderDocument(segment.document, {
                    chatModel: null as ChatModel,
                    messageId: 'm1',
                    part: {type: 'text', id: 'p1', text: PROGRAM, state: 'done'},
                    isPartial: false
                })
            })
        );
        expect(container.querySelector('.xh-chat-ui-fallback')).toBeNull();
        expect(container.querySelector('.xh-callout.xh-chat-ui-callout')).toBeTruthy();
        expect(container.querySelector('.xh-badge.xh-chat-ui-badge').textContent).toBe('Rates');
        expect(container.querySelector('.xh-separator.xh-chat-ui-separator')).toBeTruthy();
        expect(
            container.querySelector('.xh-property-table.xh-chat-ui-property-table').textContent
        ).toBe('DeskRates');
        expect(
            container.querySelector('.xh-chat-ui-progress-bar[role="progressbar"]').textContent
        ).toBe('VaR81%');
        expect(container.querySelectorAll('.xh-tab-container [role="tab"]')).toHaveLength(2);
        expect(container.querySelector('.xh-chat-ui-tree-map')).toBeTruthy();
    });

    it('never shows a card open that the program then collapses', () => {
        const catalog = createCatalog(),
            head = [
                'root = Stack([sec])',
                'inner = Badge("Inside")',
                'sec = Card([inner], "Detail", "primary", true'
            ].join('\n'),
            renderProgram = (text: string, isStreaming: boolean) => {
                const [segment] = catalog.parseText(text, {
                    isStreaming,
                    messageId: 'm1',
                    partId: 'p1'
                });
                if (segment.type !== 'document') throw new Error(`Got a ${segment.type} segment`);
                return fragment({
                    children: catalog.renderDocument(segment.document, {
                        chatModel: null as ChatModel,
                        messageId: 'm1',
                        part: {type: 'text', id: 'p1', text, state: 'streaming'},
                        isPartial: segment.isPartial
                    })
                });
            },
            {container, rerender} = render(renderProgram(head, true));

        // The children are written, but `collapsed` is the last argument and still to come.
        expect(container.querySelector('legend').textContent).toBe('Detail');
        expect(container.querySelector('.xh-chat-ui-skeleton')).toBeTruthy();
        expect(container.querySelector('.xh-badge')).toBeNull();

        rerender(renderProgram(`${head}, true)`, false));
        expect(container.querySelector('.xh-card').className).toContain('xh-card--collapsed');
        expect(container.querySelector('.xh-badge')).toBeNull();
    });
});

//------------------
// Helpers
//------------------
const PROGRAM = [
    'root = Stack([note, tags, facts, usage, rule, views])',
    'note = Callout("warning", "Limit breach", "VaR is over its limit.")',
    'tags = Badge("Rates", "danger")',
    'facts = PropertyTable([{label: "Desk", value: "Rates"}], 2)',
    'usage = ProgressBar("VaR", 8.1, 10, null, null, 7.5)',
    'rule = Separator()',
    'views = TabContainer([map, detail], ["Exposure", "Detail"])',
    'map = TreeMap("Exposure", [{label: "Rates", value: 42}])',
    'detail = Card([body], "By desk", null, true)',
    'body = Markdown("Rates leads.")'
].join('\n');

function createCatalog(): ChatUiCatalog {
    return new ChatUiCatalog({
        components: [
            chatUiStackSpec(),
            chatUiMarkdownSpec(),
            chatUiTabContainerSpec(),
            chatUiCardSpec(),
            chatUiCalloutSpec(),
            chatUiBadgeSpec(),
            chatUiSeparatorSpec(),
            chatUiTreeMapSpec(),
            chatUiPropertyTableSpec(),
            chatUiProgressBarSpec()
        ],
        textFormats: [openUiLangFormat({root: 'stack'})],
        modes: ['openui']
    });
}
