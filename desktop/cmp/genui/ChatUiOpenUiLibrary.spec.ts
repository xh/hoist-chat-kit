import {render} from '@testing-library/react';
import {fragment} from '@xh/hoist/cmp/layout';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {beforeAll, describe, expect, it, onTestFinished, vi} from 'vitest';
import type {ChatModel} from '../../../core';
import {ChatUiCatalog} from '../../../genui';
import {openUiLangFormat, toOpenUiLibrary} from '../../../genui/openui';
import {chatUiBadgesSpec} from './ChatUiBadges';
import {chatUiCalloutSpec} from './ChatUiCallout';
import {chatUiProgressBarsSpec} from './ChatUiProgressBars';
import {chatUiPropertyTableSpec} from './ChatUiPropertyTable';
import {chatUiSeparatorSpec} from './ChatUiSeparator';
import {chatUiSectionSpec} from './ChatUiSection';
import {chatUiStackSpec} from './ChatUiStack';
import {chatUiTabContainerSpec} from './ChatUiTabContainer';
import {chatUiMarkdownSpec} from './ChatUiMarkdown';
import {chatUiTreeMapSpec} from './ChatUiTreeMap';

/**
 * Every built-in spec is also an OpenUI component. Apps that take OpenUI Lang rely on the
 * signature a model reads for each one - children first, then props in schema order - and on a
 * program that reaches the Hoist components behind them.
 */
describe('built-in specs as an OpenUI library', () => {
    beforeAll(() => initTestAppAsync());

    const INTENT = '"none" | "primary" | "success" | "warning" | "danger"',
        FORMAT = '"number" | "percent" | "currency" | "none"',
        CHILDREN =
            '(Stack | Markdown | TabContainer | Section | Callout | Badges | Separator | TreeMap | ' +
            'PropertyTable | ProgressBars)[]';

    it('writes a signature per component, with a container taking its children first', () => {
        const {components} = toOpenUiLibrary(createCatalog(), {root: 'stack'});

        expect(components.TabContainer.signature).toBe(
            `TabContainer(children?: ${CHILDREN}, titles: string[])`
        );
        expect(components.Section.signature).toBe(
            `Section(children?: ${CHILDREN}, title?: string, intent?: ${INTENT}, ` +
                'collapsible?: boolean, collapsed?: boolean)'
        );
        expect(components.Callout.signature).toBe(
            `Callout(intent?: ${INTENT}, title?: string, text: string)`
        );
        expect(components.Badges.signature).toBe(
            `Badges(badges: {label: string; intent?: ${INTENT}}[])`
        );
        expect(components.Separator.signature).toBe('Separator(label?: string)');
        expect(components.TreeMap.signature).toBe(
            'TreeMap(title?: string, nodes: {label: string; value: number; heat?: number}[], ' +
                `format?: ${FORMAT}, decimals?: number, heatLabel?: string, ` +
                `heatFormat?: ${FORMAT})`
        );
        expect(components.PropertyTable.signature).toBe(
            'PropertyTable(entries: {label: string; value?: number | string | boolean; ' +
                `format?: ${FORMAT}; decimals?: number; intent?: ${INTENT}}[], columns?: number)`
        );
        expect(components.ProgressBars.signature).toBe(
            'ProgressBars(bars: {label: string; value: number; max?: number; ' +
                `format?: ${FORMAT}; intent?: ${INTENT}; target?: number}[])`
        );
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
            tags: {component: 'badges', props: {badges: [{label: 'Rates', intent: 'danger'}]}},
            facts: {
                component: 'propertyTable',
                props: {entries: [{label: 'Desk', value: 'Rates'}], columns: 2}
            },
            usage: {
                component: 'progressBars',
                props: {bars: [{label: 'VaR', value: 8.1, max: 10, target: 7.5}]}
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
                component: 'section',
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
        expect(container.querySelector('.xh-callout.xh-callout--intent-warning')).toBeTruthy();
        expect(container.querySelector('.xh-badge.xh-bg-intent-danger').textContent).toBe('Rates');
        expect(container.querySelector('.xh-separator.xh-chat-ui-separator')).toBeTruthy();
        expect(
            container.querySelector('.xh-property-table.xh-chat-ui-property-table').textContent
        ).toBe('DeskRates');
        expect(
            container.querySelector('.xh-chat-ui-progress-bars [role="progressbar"]').textContent
        ).toBe('VaR81%');
        expect(container.querySelectorAll('.xh-tab-container [role="tab"]')).toHaveLength(2);
        expect(container.querySelector('.xh-chat-ui-tree-map')).toBeTruthy();
    });

    it('never shows a section open that the program then collapses', () => {
        const catalog = createCatalog(),
            head = [
                'root = Stack([sec])',
                'inner = Badges([{label: "Inside"}, {label: "More"}])',
                'sec = Section([inner], "Detail", "primary", true'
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
    'tags = Badges([{label: "Rates", intent: "danger"}])',
    'facts = PropertyTable([{label: "Desk", value: "Rates"}], 2)',
    'usage = ProgressBars([{label: "VaR", value: 8.1, max: 10, target: 7.5}])',
    'rule = Separator()',
    'views = TabContainer([map, detail], ["Exposure", "Detail"])',
    'map = TreeMap("Exposure", [{label: "Rates", value: 42}])',
    'detail = Section([body], "By desk", null, true)',
    'body = Markdown("Rates leads.")'
].join('\n');

function createCatalog(): ChatUiCatalog {
    return new ChatUiCatalog({
        components: [
            chatUiStackSpec(),
            chatUiMarkdownSpec(),
            chatUiTabContainerSpec(),
            chatUiSectionSpec(),
            chatUiCalloutSpec(),
            chatUiBadgesSpec(),
            chatUiSeparatorSpec(),
            chatUiTreeMapSpec(),
            chatUiPropertyTableSpec(),
            chatUiProgressBarsSpec()
        ],
        textFormats: [openUiLangFormat({root: 'stack'})],
        modes: ['openui']
    });
}
