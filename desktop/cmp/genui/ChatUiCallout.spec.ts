import {render} from '@testing-library/react';
import type {ReactElement} from 'react';
import {fragment} from '@xh/hoist/cmp/layout';
import {hoistCmp, type HoistProps, type PlainObject, uses} from '@xh/hoist/core';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {beforeAll, describe, expect, it, onTestFinished} from 'vitest';
import {ChatModel} from '../../../core';
import {ChatUiCatalog, type ChatUiRenderContext} from '../../../genui';
import {ScriptedChatTransport} from '../../../transport';
import {chatUiCalloutSpec, type ChatUiCalloutSpecProps} from './ChatUiCallout';

/**
 * The callout spec shows a model-written message as Hoist's Callout. Apps rely on the callout's
 * intent, on text that renders as chat markdown and so loads no image, and on a
 * message that reads as words when copied.
 */
describe('chatUiCalloutSpec', () => {
    beforeAll(() => initTestAppAsync());

    const renderCallout = (props: Partial<ChatUiCalloutSpecProps>, isPartial = false) =>
        renderInChat(
            fragment({
                children: chatUiCalloutSpec().render(
                    props as ChatUiCalloutSpecProps,
                    {isPartial} as ChatUiRenderContext
                )
            })
        );

    // Hoist draws the callout's tint and icon. These check the intent the kit passes it.
    const calloutProps = (props: Partial<ChatUiCalloutSpecProps>, isPartial = false) =>
        (
            chatUiCalloutSpec().render(
                props as ChatUiCalloutSpecProps,
                {isPartial} as ChatUiRenderContext
            ) as ReactElement<PlainObject>
        ).props;

    it('renders a Hoist Callout with its intent, a title and the text', () => {
        const props = {
                text: 'VaR is **12% over** its limit.',
                intent: 'warning',
                title: 'Limit breach'
            },
            {container} = renderCallout(props as ChatUiCalloutSpecProps);

        expect(calloutProps(props as ChatUiCalloutSpecProps)).toMatchObject({
            className: 'xh-chat-ui-callout',
            intent: 'warning',
            title: 'Limit breach'
        });
        expect(container.querySelector('.xh-chat-ui-callout strong').textContent).toBe('12% over');
    });

    it('is a note by default, and neutral for the intent none', () => {
        expect(calloutProps({text: 'Prices are as of the close.'}).intent).toBe('primary');
        expect(
            calloutProps({text: 'Prices are as of the close.', intent: 'none'}).intent
        ).toBeNull();
    });

    it('renders the text as chat markdown, with blocks such as lists, and loads no image', () => {
        const {container} = renderCallout({
            text: 'See ![chart](https://example.com/leak.png)\n\n- Rates\n- Credit'
        });

        expect(container.querySelector('.xh-callout__body .xh-chat-markdown')).toBeTruthy();
        expect(container.querySelectorAll('.xh-callout__body li')).toHaveLength(2);
        expect(container.querySelector('img')).toBeNull();
    });

    it('shows a placeholder until its title or text begins, then its intent at once', () => {
        const waiting = renderCallout({intent: 'danger'}, true);
        expect(waiting.container.querySelector('.xh-chat-ui-skeleton')).toBeTruthy();
        expect(waiting.container.querySelector('.xh-callout')).toBeNull();
        waiting.unmount();

        // The intent and the title arrive before the text, so a warning shows as one at once.
        // With no text yet, the callout has no empty body under its title.
        const early = calloutProps({intent: 'danger', title: 'Limit br'}, true);
        expect(early.intent).toBe('danger');
        expect(early.children).toBeFalsy();

        // An intent cut short as it streams falls back to a note.
        expect(calloutProps({text: 'Desk limit', intent: 'warn' as any}, true).intent).toBe(
            'primary'
        );
        const {container} = renderCallout({text: 'Desk limit'}, true);
        expect(container.querySelector('.xh-chat-markdown--streaming')).toBeTruthy();
    });

    it('has a tool of its own, bounds its text, and reads as its title and text when copied', () => {
        const spec = chatUiCalloutSpec({maxLength: 20}),
            catalog = new ChatUiCatalog({components: [spec]});

        expect(catalog.toToolSchemas().map(it => it.name)).toEqual(['show_callout']);
        expect(catalog.validate('callout', {text: 'Short note.'})).toEqual([]);
        expect(catalog.validate('callout', {text: 'A note that runs well past it.'})).not.toEqual(
            []
        );
        expect(catalog.validate('callout', {text: 'Hi', intent: 'info'})).not.toEqual([]);
        expect(catalog.validate('callout', {title: 'No text'})).not.toEqual([]);
        expect(catalog.validate('callout', {text: ''})).not.toEqual([]);
        // A model writes props in schema order, and OpenUI Lang takes them by position.
        expect(Object.keys(spec.props.properties)).toEqual(['intent', 'title', 'text']);
        expect(spec.result({text: 'Over limit.', title: 'Breach'})).toBe('Breach: Over limit.');
        expect(spec.result({text: 'Over limit.'})).toBe('Over limit.');
    });
});

//------------------
// Helpers
//------------------
// The text's markdown looks up the models of the chat that shows it.
const chatHost = hoistCmp.factory<HoistProps<ChatModel>>({
    displayName: 'ChatHost',
    model: uses(ChatModel),
    render: ({children}) => fragment({children})
});

function renderInChat(content: ReactElement) {
    const model = new ChatModel({transport: new ScriptedChatTransport()});
    onTestFinished(() => model.destroy());
    return render(chatHost({model, children: content}));
}
