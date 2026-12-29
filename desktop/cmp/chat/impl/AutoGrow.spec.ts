import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {fitTextAreaToContent} from './AutoGrow';

/**
 * The composer and the inline edit box grow with their text. Users rely on a scrollbar to reach
 * the text that does not fit, whichever limit stops the growth: `maxRows`, or a CSS `max-height`.
 */
describe('fitTextAreaToContent', () => {
    it('scrolls text that a CSS max-height cuts short, though maxRows allows more', () => {
        const el = createTextArea({contentHeight: 200, maxHeight: 168});

        fitTextAreaToContent(el, 12);

        expect(el.style.overflowY).toBe('auto');
    });

    it('shows no scrollbar for text that fits', () => {
        const el = createTextArea({contentHeight: 60, maxHeight: 168});

        fitTextAreaToContent(el, 12);

        expect(el.style.height).toBe('60px');
        expect(el.style.overflowY).toBe('hidden');
    });
});

//------------------
// Helpers
//------------------
// A text area of 20px lines. jsdom has no layout, so its heights are those a browser would give.
function createTextArea({contentHeight, maxHeight}: {contentHeight: number; maxHeight: number}) {
    const el = document.createElement('textarea');
    el.style.lineHeight = '20px';
    // Only an element in the document has computed styles.
    document.body.append(el);
    onTestFinished(() => el.remove());
    vi.spyOn(el, 'scrollHeight', 'get').mockReturnValue(contentHeight);
    vi.spyOn(el, 'clientHeight', 'get').mockImplementation(() =>
        Math.min(parseFloat(el.style.height), maxHeight)
    );
    return el;
}
