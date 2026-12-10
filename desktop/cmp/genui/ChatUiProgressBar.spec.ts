import {render, screen} from '@testing-library/react';
import type {ReactElement} from 'react';
import {Formats} from '@xh/hoist/format';
import {formatRegistry} from '@xh/hoist/format/impl/FormatRegistry';
import {initTestAppAsync} from '@xh/hoist/test-support';
import {afterEach, beforeAll, describe, expect, it} from 'vitest';
import {ChatUiCatalog, type ChatUiRenderContext} from '../../../genui';
import {chatUiProgressBarSpec, type ChatUiProgressBarSpecProps} from './ChatUiProgressBar';
import {chatUiStackSpec} from './ChatUiStack';

/**
 * The progress bar spec shows a model-written value as a Hoist ProgressBar. Apps rely on a bar that
 * never shows a value still being written, on a figure in the format the model chose, and on a bar
 * for any number the model sends.
 */
describe('chatUiProgressBarSpec', () => {
    beforeAll(() => initTestAppAsync());

    afterEach(() => formatRegistry.reset());

    const renderBar = (props: ChatUiProgressBarSpecProps, isPartial = false) =>
            render(
                chatUiProgressBarSpec().render(props, {
                    isPartial
                } as ChatUiRenderContext) as ReactElement
            ),
        renderBars = (bars: ChatUiProgressBarSpecProps[]) =>
            bars.map(it => {
                const {container, unmount} = renderBar(it),
                    ret = {
                        figure: container.querySelector('.xh-progress-bar__value')?.textContent,
                        width: container.querySelector<HTMLElement>('.xh-progress-bar__fill')?.style
                            .width
                    };
                unmount();
                return ret;
            }),
        figures = (bars: ChatUiProgressBarSpecProps[]) => renderBars(bars).map(it => it.figure),
        widths = (bars: ChatUiProgressBarSpecProps[]) => renderBars(bars).map(it => it.width);

    it('renders a Hoist ProgressBar, named by its label', () => {
        const {container} = renderBar({
                label: 'Seats',
                value: 3,
                max: 12,
                intent: 'danger',
                target: 9
            }),
            seats = screen.getByRole('progressbar', {name: 'Seats'});

        expect(seats.className).toContain('xh-chat-ui-progress-bar');
        expect(seats.className).toContain('xh-progress-bar--intent-danger');
        expect(container.querySelector<HTMLElement>('.xh-progress-bar__fill').style.width).toBe(
            '25%'
        );
        expect(
            seats
                .querySelector<HTMLElement>('.xh-progress-bar__target')
                .style.getPropertyValue('--xh-progress-bar-target-fraction')
        ).toBe('0.75');
    });

    it('shows a whole percent of the maximum, or the value and the maximum in a format', () => {
        const bars: ChatUiProgressBarSpecProps[] = [
            {label: 'Storage', value: 72},
            {label: 'Budget', value: 7200, max: 10000, format: {name: 'number', prefix: '$'}},
            {label: 'Rows', value: 1500000, max: 4000000, format: 'number'},
            {label: 'Share', value: 0.425, format: {name: 'percent', precision: 1}},
            {label: 'Goal', value: 0.2, max: 0.5, format: 'percent'}
        ];

        expect(figures(bars)).toEqual([
            '72%',
            '$7,200 of $10,000',
            '1.5m of 4m',
            '42.5%',
            '40.00%'
        ]);
        expect(widths(bars)).toEqual(['72%', '72%', '37.5%', '42.5%', '40%']);
    });

    it('gives the bar its figure as its value text, for screen readers', () => {
        renderBar({
            label: 'Budget',
            value: 7200,
            max: 10000,
            format: {name: 'number', prefix: '$'}
        });

        expect(
            screen.getByRole('progressbar', {name: 'Budget'}).getAttribute('aria-valuetext')
        ).toBe('$7,200 of $10,000');
    });

    it('shows one share for percent, when the model writes a raw value and its maximum', () => {
        // From a live model run: percent with a raw value and max, which read as two huge percents.
        const [bar] = renderBars([
            {label: 'Used', value: 1971747900, max: 7915888800, format: 'percent'}
        ]);

        expect(bar.figure).toBe('24.91%');
        expect(parseFloat(bar.width)).toBeCloseTo(24.9, 1);
    });

    it('shows one share for an app preset of percent, as for percent itself', () => {
        Formats.register({name: 'pct', base: 'percent', precision: 1});
        Formats.register({name: 'usd', base: 'number', prefix: '$'});

        expect(
            renderBars([
                {label: 'Share', value: 0.249, format: 'pct'},
                {label: 'Used', value: 1971747900, max: 7915888800, format: 'pct'},
                {label: 'Budget', value: 7200, max: 10000, format: 'usd'}
            ])
        ).toEqual([
            {figure: '24.9%', width: '24.9%'},
            {figure: '24.9%', width: expect.stringMatching(/^24\.9/)},
            {figure: '$7,200 of $10,000', width: '72%'}
        ]);
    });

    it('draws a bar for a value outside its range, and for a maximum that is not above zero', () => {
        const bars: ChatUiProgressBarSpecProps[] = [
            {label: 'Over', value: 250},
            {label: 'Under', value: -5},
            {label: 'No maximum', value: 40, max: 0},
            {label: 'Odd format', value: 40, format: 'bytes' as any, intent: 'info' as any}
        ];

        expect(widths(bars)).toEqual(['100%', '0%', '40%', '40%']);
        expect(figures(bars)).toEqual(['100%', '0%', '40%', '40%']);
        expect(renderBar(bars[3]).container.querySelector('[class*="--intent-"]')).toBeNull();
    });

    it('shows nothing for a bar with no number, which Hoist would draw empty', () => {
        [
            {label: 'Pending', value: null},
            {label: 'Text', value: 'most' as any},
            {label: '', value: 5}
        ].forEach(it => {
            const {container, unmount} = renderBar(it);
            expect(container.firstChild).toBeNull();
            unmount();
        });
    });

    it('shows the bar as it streams once a prop after the maximum arrives, with no target yet', () => {
        // The value or the maximum may still be cut short.
        expect(renderBar({label: 'Storage', value: 7}, true).container.firstChild).toBeNull();
        expect(
            renderBar({label: 'Budget', value: 7200, max: 10}, true).container.firstChild
        ).toBeNull();

        const {container, unmount} = renderBar(
            {
                label: 'Budget',
                value: 7200,
                max: 10000,
                format: {name: 'number', prefix: '$'},
                intent: 'warn' as any
            },
            true
        );
        expect(container.querySelector('.xh-progress-bar__value').textContent).toBe(
            '$7,200 of $10,000'
        );
        unmount();

        const withTarget = renderBar({label: 'Seats', value: 3, max: 12, target: 9}, true);
        expect(withTarget.container.querySelector('.xh-progress-bar')).toBeTruthy();
        expect(withTarget.container.querySelector('.xh-progress-bar__target')).toBeNull();
    });

    it('renders the label as text, not as markup', () => {
        const {container} = renderBar({label: '<img src=x> **Storage**', value: 5});

        expect(container.querySelector('img')).toBeNull();
        expect(container.querySelector('.xh-progress-bar__label').textContent).toBe(
            '<img src=x> **Storage**'
        );
    });

    it('shows only inside a document, and reads as its label when copied', () => {
        const spec = chatUiProgressBarSpec(),
            catalog = new ChatUiCatalog({
                components: [chatUiStackSpec(), spec],
                modes: ['tools', 'document']
            });

        expect(spec.standalone).toBe(false);
        expect(catalog.toToolSchemas().map(it => it.name)).toEqual(['show_ui']);
        expect(catalog.validate('progressBar', spec.example)).toEqual([]);
        expect(catalog.validate('progressBar', {label: 'A'})).not.toEqual([]);
        expect(catalog.validate('progressBar', {bars: [{label: 'A', value: 1}]})).not.toEqual([]);
        expect(spec.result({label: 'Storage', value: 72})).toBe('Storage');
    });
});
