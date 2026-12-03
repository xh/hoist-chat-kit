import {render} from '@testing-library/react';
import type {ReactElement} from 'react';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {beforeAll, describe, expect, it} from 'vitest';
import {ChatUiCatalog, type ChatUiRenderContext} from '../../../genui';
import {chatUiBadgeSpec, type ChatUiBadgeSpecProps} from './ChatUiBadge';
import {chatUiStackSpec} from './ChatUiStack';

/**
 * The badge spec shows a short model-written label as a Hoist Badge. Apps rely on a badge once its
 * props are complete, in the color of its intent, and on a badge that shows only inside a document.
 */
describe('chatUiBadgeSpec', () => {
    beforeAll(() => initTestAppAsync());

    const renderBadge = (props: ChatUiBadgeSpecProps, isPartial = false) =>
        render(chatUiBadgeSpec().render(props, {isPartial} as ChatUiRenderContext) as ReactElement);

    it('renders a Hoist Badge, in the color of its intent', () => {
        const tier = renderBadge({label: 'Tier 1', intent: 'success'}).container.firstElementChild,
            usd = renderBadge({label: 'USD'}).container.firstElementChild;

        expect(tier.className).toContain('xh-badge');
        expect(tier.className).toContain('xh-chat-ui-badge');
        expect(tier.className).toContain('xh-bg-intent-success');
        expect(tier.textContent).toBe('Tier 1');
        expect(usd.className).not.toContain('xh-bg-intent');
    });

    it('shows nothing while the props stream, or with no label', () => {
        expect(renderBadge({label: 'Ti'}, true).container.firstChild).toBeNull();
        expect(renderBadge({label: ''}).container.firstChild).toBeNull();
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
