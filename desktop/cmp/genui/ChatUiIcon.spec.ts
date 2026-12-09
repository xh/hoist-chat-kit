import {render} from '@testing-library/react';
import {fragment} from '@xh/hoist/cmp/layout';
import {Icon} from '@xh/hoist/icon';
import {initTestAppAsync} from '@xh/hoist/test-support';
import type {ReactElement} from 'react';
import {beforeAll, describe, expect, it, onTestFinished, vi} from 'vitest';
import type {ChatModel} from '../../../core';
import {ChatUiCatalog, type ChatUiDocument, type ChatUiRenderContext} from '../../../genui';
import {CHAT_UI_ICON_NAMES, chatUiIconSpec, type ChatUiIconSpecProps} from './ChatUiIcon';
import {chatUiStackSpec} from './ChatUiStack';

/**
 * The icon spec shows an icon from Hoist's set, by name. Apps rely on the prompt naming only the
 * icons they choose, while any icon Hoist knows still renders, such as an old name an app
 * registers for stored replies.
 */
describe('chatUiIconSpec', () => {
    beforeAll(() => initTestAppAsync());

    const renderIcon = (props: ChatUiIconSpecProps, isPartial = false) =>
        render(chatUiIconSpec().render(props, {isPartial} as ChatUiRenderContext) as ReactElement);

    it('renders a Hoist icon by name, in the color and size it asks for', () => {
        const svg = renderIcon({name: 'warning', intent: 'danger', size: 'lg'}).container
            .firstElementChild;

        expect(svg.tagName.toLowerCase()).toBe('svg');
        expect(svg.getAttribute('class')).toContain('xh-chat-ui-icon');
        expect(svg.getAttribute('class')).toContain('xh-intent-danger');
        expect(svg.getAttribute('class')).toContain('fa-lg');
        expect(svg.getAttribute('data-icon')).toBe('triangle-exclamation');
    });

    it('reads a Font Awesome name as Hoist does', () => {
        const svg = renderIcon({name: 'chart-line'}).container.firstElementChild;
        expect(svg.getAttribute('data-icon')).toBe('chart-line');
    });

    it('gives an icon with a title an accessible name', () => {
        const svg = renderIcon({name: 'warning', title: 'Limit breach'}).container
            .firstElementChild;
        expect(svg.querySelector('title').textContent).toBe('Limit breach');
    });

    it('shows nothing until its props are complete, as a name on the way may name another icon', () => {
        expect(renderIcon({name: 'user'}, true).container.firstChild).toBeNull();
        expect(renderIcon({} as any, true).container.firstChild).toBeNull();
        expect(renderIcon({name: 'users'}).container.querySelector('svg')).toBeTruthy();
    });

    it('refuses a name that Hoist does not know, and names the icons to use', () => {
        const catalog = new ChatUiCatalog({components: [chatUiStackSpec(), chatUiIconSpec()]}),
            [error] = catalog.validate('icon', {name: 'rocketship'});

        expect(error).toContain("'rocketship'");
        expect(error).toContain('warning');
        expect(catalog.validate('icon', {name: 'warning'})).toEqual([]);
        expect(catalog.validate('icon', {name: 'warning', intent: 'loud'})).not.toEqual([]);
    });

    it('names its icons in its description, and accepts any icon Hoist knows', () => {
        const spec = chatUiIconSpec({names: ['flag', 'star']}),
            catalog = new ChatUiCatalog({components: [chatUiStackSpec(), spec]});

        expect(spec.description).toContain('flag, star');
        expect(spec.description).not.toContain('warning');
        expect(spec.example.name).toBe('flag');
        expect(catalog.validate('icon', {name: 'warning'})).toEqual([]);
    });

    it('renders an icon an app registers, such as an old name, without naming it', () => {
        Icon.register({name: 'legacyAlert', faName: 'exclamation-triangle', replace: true});
        const spec = chatUiIconSpec(),
            catalog = new ChatUiCatalog({components: [chatUiStackSpec(), spec]});

        expect(spec.description).not.toContain('legacyAlert');
        expect(catalog.validate('icon', {name: 'legacyAlert'})).toEqual([]);
        expect(renderIcon({name: 'legacyAlert'}).container.querySelector('svg')).toBeTruthy();
    });

    it('renders an unknown name as a compact fallback, the size of an icon', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => null);
        onTestFinished(() => warn.mockRestore());
        const catalog = new ChatUiCatalog({components: [chatUiStackSpec(), chatUiIconSpec()]}),
            doc: ChatUiDocument = {
                root: 'top',
                elements: {
                    top: {component: 'stack', props: {direction: 'row'}, children: ['mark']},
                    mark: {component: 'icon', props: {name: 'rocketship'}}
                }
            },
            {container} = render(
                fragment({
                    children: catalog.renderDocument(doc, {
                        chatModel: null as ChatModel,
                        messageId: 'm1',
                        part: {type: 'data', id: 'd1', dataType: 'xh.chat.ui', data: null},
                        isPartial: false
                    })
                })
            ),
            mark = container.querySelector('.xh-chat-ui-fallback');

        expect(mark.className).toContain('xh-chat-ui-fallback--compact');
        expect(mark.getAttribute('aria-label')).toBe('This icon could not be displayed.');
        expect(mark.querySelector('details')).toBeNull();
    });

    it('needs at least one name to offer', () => {
        expect(() => chatUiIconSpec({names: []})).toThrow('names');
    });

    it('offers only names Hoist knows by default', () => {
        expect(CHAT_UI_ICON_NAMES.filter(it => !Icon.exists(it))).toEqual([]);
    });

    it('shows only inside a document, and reads as its title when copied', () => {
        const spec = chatUiIconSpec();

        expect(spec.standalone).toBe(false);
        expect(spec.result({name: 'warning', title: 'Breach'})).toBe('Breach');
        expect(spec.result({name: 'warning'})).toBe('');
    });
});
