import {uniq} from 'lodash';
import type {ChatSourcePart} from '../../../core';
import {findCitedSource} from '../../../impl/SourceUtils';

/**
 * Tag of the element that a citation marker becomes in the parsed markdown. Its `data-markers`
 * attribute lists the cited numbers, separated by spaces.
 * @internal
 */
export const CITATION_TAG = 'xh-chat-citation';

/** Options for {@link remarkCitations}. @internal */
export interface RemarkCitationsOptions {
    /** Sources the text may cite. */
    sources: ChatSourcePart[];

    /**
     * True while more sources may arrive, as while the reply streams. A marker then converts even
     * if some of its numbers cite no source yet, so that it holds its place until they arrive.
     */
    pending?: boolean;
}

/** Class of the span that keeps a marker on the line of the word before it. @internal */
export const CITATION_RUN_CLASS = 'xh-chat-markdown__citation-run';

/**
 * A remark plugin that turns citation markers in text - `[1]`, `[1, 2]`, `[2-4]` and `[1][2]` -
 * into citation elements, rendered by the component registered for {@link CITATION_TAG}.
 *
 * A range, with a hyphen or an en dash, cites each number from its first to its last, at most
 * {@link MAX_RANGE} of them. A marker converts only if every number in it cites a source - see
 * {@link findCitedSource} - or, with `pending` on, before its sources arrive. Any other bracketed
 * text stays as written, a range that runs backward or spans too many numbers included. Markers
 * inside code, links and link references stay as written too, and footnote syntax (`[^1]`) never
 * matches. A marker still streaming in, such as a trailing `[1`, has no closing bracket yet and so
 * stays plain text until it closes.
 *
 * Each run of markers sits in a span with the word before it and any punctuation after it, which
 * the kit's styles keep on one line, so that a marker never starts a line.
 *
 * Runs on the markdown tree (mdast), so markdown syntax has already been parsed when it runs.
 * @internal
 */
export function remarkCitations({sources, pending = false}: RemarkCitationsOptions) {
    return (tree: MdastNode) => {
        if (sources?.length || pending) replaceMarkers(tree, sources ?? [], pending);
    };
}

/** A node of a markdown tree (mdast), typed only as far as the plugin reads it. @internal */
export interface MdastNode {
    type: string;
    value?: string;
    children?: MdastNode[];
    data?: Record<string, unknown>;
    [key: string]: unknown;
}

//------------------
// Implementation
//------------------
// One bracketed list of numbers and ranges, such as `[1]`, `[1, 2]` or `[2-4]`. Adjacent markers
// - `[1][2]` - match one at a time.
const ITEM = String.raw`\d{1,4}(?:\s*[-–]\s*\d{1,4})?`,
    MARKER = new RegExp(String.raw`\[(${ITEM}(?:\s*,\s*${ITEM})*)\]`, 'g');

// The most numbers one range may cite, so that a typo such as `[1-1000]` stays as written.
const MAX_RANGE = 20;

// Nodes whose text is never a citation: links show their text as written, and code has no text
// children to visit.
const SKIPPED_TYPES = new Set(['link', 'linkReference', 'code', 'inlineCode', 'html']);

function replaceMarkers(parent: MdastNode, sources: ChatSourcePart[], pending: boolean) {
    if (!parent.children || SKIPPED_TYPES.has(parent.type)) return;

    parent.children = parent.children.flatMap(child => {
        if (child.type === 'text') return splitText(child, sources, pending);
        replaceMarkers(child, sources, pending);
        return [child];
    });
}

function splitText(node: MdastNode, sources: ChatSourcePart[], pending: boolean): MdastNode[] {
    const text = node.value ?? '',
        ret: MdastNode[] = [];
    let start = 0,
        run: MdastNode = null;

    for (const match of text.matchAll(MARKER)) {
        const numbers = toNumbers(match[1]);
        if (!numbers?.every(it => findCitedSource(sources, it) || (pending && canWait(it)))) {
            continue;
        }

        const citation = createCitation(match[0], numbers);
        if (run && match.index === start) {
            // Adjacent to the last marker - the same run.
            run.children.push(citation);
        } else {
            let before = text.slice(start, match.index);
            if (run) before = takePunctuation(run, before);

            const word = /\S+\s*$/.exec(before)?.[0] ?? '',
                head = before.slice(0, before.length - word.length);
            if (head) ret.push(textNode(head));
            run = createRun(word ? [textNode(word), citation] : [citation]);
            ret.push(run);
        }
        start = match.index + match[0].length;
    }

    if (!run) return [node];
    const rest = takePunctuation(run, text.slice(start));
    if (rest) ret.push(textNode(rest));
    return ret;
}

// The highest number that a marker can wait for while sources are pending. A source list rarely
// runs this long, so a year such as `[2024]`, or `[0]`, stays as written.
const MAX_PENDING_NUMBER = 99;

function canWait(number: number): boolean {
    return number >= 1 && number <= MAX_PENDING_NUMBER;
}

// The numbers that a marker's list cites, with each range in full, each number once. Null for a
// range that runs backward or spans more than MAX_RANGE numbers.
function toNumbers(list: string): number[] {
    const ret: number[] = [];
    for (const item of list.split(',')) {
        const [from, to = from] = item.split(/[-–]/).map(it => parseInt(it, 10));
        if (to < from || to - from >= MAX_RANGE) return null;
        for (let n = from; n <= to; n++) ret.push(n);
    }
    return uniq(ret);
}

// Move the punctuation that starts `text` into the run, so that it stays on the marker's line.
// Returns the rest of the text.
function takePunctuation(run: MdastNode, text: string): string {
    const punctuation = /^[.,;:!?)\]”’"']+/.exec(text)?.[0];
    if (!punctuation) return text;
    run.children.push(textNode(punctuation));
    return text.slice(punctuation.length);
}

function textNode(value: string): MdastNode {
    return {type: 'text', value};
}

// A span that the markdown-to-HTML step makes from the node's `data`.
function createRun(children: MdastNode[]): MdastNode {
    return {
        type: 'xhChatCitationRun',
        children,
        data: {hName: 'span', hProperties: {className: [CITATION_RUN_CLASS]}}
    };
}

// A node of a type of its own, so that other plugins leave it alone. Its `data` tells the
// markdown-to-HTML step which element to make of it. The text as written is the element's content,
// for plugins that read the text of the HTML tree.
function createCitation(text: string, numbers: number[]): MdastNode {
    return {
        type: 'xhChatCitation',
        numbers,
        data: {
            hName: CITATION_TAG,
            hProperties: {dataMarkers: numbers.join(' ')},
            hChildren: [{type: 'text', value: text}]
        }
    };
}
