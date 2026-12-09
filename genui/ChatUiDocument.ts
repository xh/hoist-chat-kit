import type {PlainObject} from '@xh/hoist/core';
import type {ChatUiBinding, ChatUiStateSpec} from './ChatUiState';

/**
 * A generative UI answer: a flat map of elements keyed by id, with the id of the top element. Every
 * delivery mode produces one - a tool call to a catalog component is a one-element document, a
 * nested answer from the `show_ui` tool is a tree of ids, and a {@link ChatUiAdapter} translates a
 * protocol's payload into one.
 *
 * Elements refer to their children by id, so a document streams in any order. While it streams, a
 * child that has not arrived renders as a placeholder.
 *
 * In this example, `stack`, `kpis` and `trendChart` are app components. The last two show the
 * `q3_sales` artifact by reference.
 *
 * ```json
 * {
 *     "root": "summary",
 *     "elements": {
 *         "summary": {"component": "stack", "props": {}, "children": ["totals", "trend"]},
 *         "totals": {"component": "kpis", "props": {"data": "q3_sales"}},
 *         "trend": {"component": "trendChart", "props": {"data": "q3_sales", "y": "revenue"}}
 *     }
 * }
 * ```
 *
 * Check a document with {@link ChatUiCatalog.validateDocument}, and render it with
 * {@link ChatUiCatalog.renderDocument}.
 */
export interface ChatUiDocument {
    /** Id of the top element. */
    root: string;

    /** The elements of the document, keyed by id. */
    elements: Record<string, ChatUiElement>;

    /**
     * The `version` of the catalog the document was written against. A catalog upgrades a document
     * from an older version with its `migrations`.
     */
    catalogVersion?: string;

    /**
     * True while the sender is still adding to the document. A format or an adapter that streams
     * sets it. Unset: the document is complete.
     */
    isPartial?: boolean;

    /**
     * State for a document whose props follow values that the user changes - see
     * {@link ChatUiStateSpec}. A format or an adapter sets it, in code. The catalog then renders
     * what the spec's `resolve()` returns, in place of the `elements` here, which stand for the
     * document where nothing renders it, such as in copied text.
     */
    state?: ChatUiStateSpec;
}

/** One component of a {@link ChatUiDocument}, with its props and the ids of its children. */
export interface ChatUiElement {
    /** Name of a component in the catalog. */
    component: string;

    /** Props for the component, checked against its schema before it renders. */
    props: PlainObject;

    /**
     * Ids of the child elements, in display order - for a component whose `slots` include
     * `default`. Passed to the component as `context.children`, rendered.
     */
    children?: string[];

    /**
     * Ids of the elements in each named slot, such as `header` or `actions` - for a component that
     * lists the slot in its `slots`. Passed to the component as `context.slots`, rendered.
     */
    slots?: Record<string, string[]>;

    /**
     * False for an element that is complete inside a partial document, so that it runs the full
     * checks and `validate()` before the rest of the document arrives. Set by a format that knows
     * when each element completes. Ignored in a complete document, whose elements always run the
     * full checks. Unset: the document's state applies.
     */
    isPartial?: boolean;

    /**
     * True while data that the props read is still loading, so that they hold placeholders, as
     * an OpenUI `Query()` holds its defaults until its first result. Set by a format that runs
     * queries. Reaches the component as `context.isLoading`. The catalog drops it from a document
     * that the model writes through the document tool or an `xh.chat.ui` data part. A text format
     * or adapter that parses a document the model writes must drop it too. Default false.
     */
    isLoading?: boolean;

    /**
     * The props tied to the state of the document, by prop name, for the props the component
     * lists in its `stateProps`. `props` holds the current value of each, and the component
     * writes a new one with `context.setProp()`. The catalog does not check a bound prop against
     * the schema, as the user writes its value. Set by a {@link ChatUiStateSpec}, in code.
     */
    bindings?: Record<string, ChatUiBinding>;
}

/** A {@link ChatUiElement} with its id - the element a component renders for. */
export interface ChatUiNode extends ChatUiElement {
    /** Id of the element in its document. */
    id: string;
}

/** Caps that bound a generative UI answer - see {@link ChatUiCatalogConfig.limits}. */
export interface ChatUiLimits {
    /** Most elements in one document. Default 50. */
    maxElements?: number;

    /** Most levels of nesting in one document, counting the root as one. Default 8. */
    maxDepth?: number;

    /**
     * Most items in any array prop of one element, such as the rows of an inline grid, whatever
     * its schema allows. Default 500. A component can set its own cap for a prop - see
     * {@link ChatUiComponentSpec.rowProps}. Large data belongs in an artifact - see
     * {@link ChatUiComponentSpec.dataProps}.
     */
    maxInlineRows?: number;
}

/**
 * The `dataType` of a data part that holds a {@link ChatUiDocument}, as sent by a server in an
 * `xh.chat.data` event. {@link ChatUiCatalog.createDataRenderers} renders it.
 */
export const CHAT_UI_DOCUMENT_DATA_TYPE = 'xh.chat.ui';

/**
 * Wrap one component in a document of its own - the form of a tool call or a tag.
 *
 * @param component - name of a catalog component.
 * @param props - props for the component.
 * @param id - id of the element. Default `root`.
 */
export function toChatUiDocument(
    component: string,
    props: PlainObject,
    id: string = 'root'
): ChatUiDocument {
    return {root: id, elements: {[id]: {component, props: props ?? {}}}};
}
