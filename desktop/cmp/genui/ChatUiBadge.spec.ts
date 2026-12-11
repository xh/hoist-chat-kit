import {render} from '@testing-library/react';
import {fragment} from '@xh/hoist/cmp/layout';
import type {ReactElement} from 'react';
import type {ChatModel} from '../../../core';
import {Badge} from '@xh/hoist/cmp/badge';
import type {PlainObject} from '@xh/hoist/core';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {beforeAll, describe, expect, it} from 'vitest';
import {ChatUiCatalog, type ChatUiRenderContext} from '../../../genui';
import {chatUiBadgeSpec, type ChatUiBadgeSpecProps} from './ChatUiBadge';
import {chatUiStackSpec} from './ChatUiStack';

/**
 * The badge spec shows a short model-written label as a Hoist Badge. Apps rely on a badge that
 * shows its label as it streams, in the color of its intent, and only inside a document.
 */
describe('chatUiBadgeSpec', () => {
    beforeAll(() => initTestAppAsync());

    // Hoist draws the badge. These tests check what the kit passes it.
    const toBadge = (props: ChatUiBadgeSpecProps, isPartial = false) =>
            chatUiBadgeSpec().render(props, {
                isPartial
            } as ChatUiRenderContext) as ReactElement<PlainObject>,
        renderBadge = (props: ChatUiBadgeSpecProps, isPartial = false) =>
            render(toBadge(props, isPartial));

    it('renders a Hoist Badge with its label and intent', () => {
        const tier = toBadge({label: 'Tier 1', intent: 'success'});

        expect(tier.type).toBe(Badge);
        expect(tier.props).toMatchObject({
            className: 'xh-chat-ui-badge',
            intent: 'success',
            children: 'Tier 1'
        });
        expect(toBadge({label: 'USD'}).props.intent).toBeNull();
        expect(toBadge({label: 'USD', intent: 'none'}).props.intent).toBeNull();
    });

    it('shows its label as it streams, with no intent cut short', () => {
        expect(toBadge({label: 'Tier 1', intent: 'suc' as any}, true).props).toMatchObject({
            intent: null,
            children: 'Tier 1'
        });
    });

    it('shows each badge of a row while a document streams', () => {
        const catalog = new ChatUiCatalog({components: [chatUiStackSpec(), chatUiBadgeSpec()]}),
            {container} = render(
                fragment({
                    children: catalog.renderDocument(
                        {
                            root: 'row',
                            elements: {
                                row: {
                                    component: 'stack',
                                    props: {direction: 'row', gap: 'small'},
                                    children: ['a', 'b']
                                },
                                a: {component: 'badge', props: {label: 'Rates', intent: 'danger'}},
                                b: {component: 'badge', props: {label: 'US'}}
                            }
                        },
                        {
                            chatModel: null as ChatModel,
                            messageId: 'm1',
                            part: {type: 'data', id: 'd1', dataType: 'xh.chat.ui', data: null},
                            isPartial: true
                        }
                    )
                })
            );

        expect(
            [...container.querySelectorAll('.xh-chat-ui-badge')].map(it => it.textContent)
        ).toEqual(['Rates', 'US']);
    });

    it('shows nothing with no label', () => {
        expect(renderBadge({label: ''}).container.firstChild).toBeNull();
        expect(renderBadge({intent: 'danger'} as any, true).container.firstChild).toBeNull();
    });

    it('shows only inside a document, and reads as its label when copied', () => {
        const spec = chatUiBadgeSpec(),
            catalog = new ChatUiCatalog({
                components: [chatUiStackSpec(), spec],
                modes: ['tools', 'document']
            });

        expect(spec.standalone).toBe(false);
        expect(catalog.toToolSchemas().map(it => it.name)).toEqual(['show_ui']);
        expect(catalog.validate('badge', {label: 'A'})).toEqual([]);
        expect(catalog.validate('badge', {label: 'A', intent: 'info'})).not.toEqual([]);
        expect(catalog.validate('badge', {badges: [{label: 'A'}]})).not.toEqual([]);
        expect(spec.result({label: 'Tier 1'})).toBe('Tier 1');
    });
});
