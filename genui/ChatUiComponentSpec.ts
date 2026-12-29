import type {PlainObject} from '@xh/hoist/core';
import type {ReactNode} from 'react';
import type {
    ChatDataPart,
    ChatPartRenderContext,
    ChatSourcePart,
    ChatTextPart,
    ChatToolCallPart
} from '../core';
import type {ChatArtifactRegistry} from './ChatArtifactRegistry';
import type {ChatUiAction} from './ChatUiAction';
import type {ChatDataConsumer} from './ChatLoadPlan';
import type {ChatUiCatalog} from './ChatUiCatalog';
import type {ChatUiNode} from './ChatUiDocument';
import type {ChatUiState} from './ChatUiState';

/**
 * Declares a component that the model can show in the chat, as part of a {@link ChatUiCatalog}.
 * The catalog turns each spec into a tool: the model calls the tool with the component's props,
 * the catalog checks them against `props`, and the chat renders the component with `render`.
 *
 * ```ts
 * const kpis: ChatUiComponentSpec<{figures: {label: string; value: number}[]}> = {
 *     name: 'kpis',
 *     description: 'A row of KPI tiles, for a few headline numbers.',
 *     props: {
 *         type: 'object',
 *         required: ['figures'],
 *         properties: {
 *             figures: {
 *                 type: 'array',
 *                 maxItems: 6,
 *                 items: {
 *                     type: 'object',
 *                     required: ['label', 'value'],
 *                     properties: {label: {type: 'string'}, value: {type: 'number'}}
 *                 }
 *             }
 *         }
 *     },
 *     render: ({figures}) =>
 *         statCardStrip(figures.map(it => statCard({title: it.label, value: fmtNumber(it.value)}))),
 *     example: {figures: [{label: 'Revenue', value: 1250000}]}
 * };
 * ```
 */
export interface ChatUiComponentSpec<P = PlainObject> {
    /**
     * Name of the component, unique within its catalog. The model shows it by calling the tool
     * `show_<name>`, unless `toolName` is set.
     */
    name: string;

    /**
     * Which of the kit's own components this is, such as `grid`, whatever name the app gives it,
     * so that an answer renderer can treat it as that component. Not every spec factory of the kit
     * sets it. Unset for a component of the app's own.
     */
    kitComponent?: string;

    /** Name of the component's tool, in place of `show_<name>`. */
    toolName?: string;

    /** What the component shows and when to use it - sent to the model. */
    description: string;

    /**
     * JSON Schema for the props - sent to the model as the tool's input schema, and checked before
     * the component renders. Keep it tight: enums, required fields, and bounded arrays and strings.
     *
     * The catalog checks a subset of JSON Schema: `type` (one type or a list), `required`,
     * `properties`, `additionalProperties` (false or a schema), `enum`, `const`, `items` (one
     * schema), `minItems`, `maxItems`, `minLength`, `maxLength`, `minimum`, `maximum`, `pattern`,
     * `anyOf` and `oneOf`. It sends annotations, such as `title`, `description`, `default` and
     * `format`, to the model, and does not check them.
     *
     * The {@link ChatUiCatalog} constructor throws for a schema that uses another standard keyword
     * that affects validity, such as `$ref`, `allOf` or `uniqueItems`, or `items` as a list. It
     * also throws for a `pattern` that does not compile with the `u` flag. Pair a `pattern` with a
     * `maxLength`, as a long string can make a costly match.
     */
    props: PlainObject;

    /**
     * Checks the schema cannot express. Runs on complete props only, once they pass `props`. Return
     * a message for each problem, or an empty list.
     */
    validate?: (props: P) => string[];

    /**
     * Render the component. While the model is still writing the props, `context.isPartial` is
     * true and any prop may be missing or incomplete - render what is there, or a placeholder.
     * Once the props are complete, they have passed `props` and `validate`.
     *
     * The catalog renders the result as a component of its own, so `render` may call React hooks,
     * such as `useLocalModel()` for a `GridModel` or `ChartModel` that the component owns.
     */
    render: (props: P, context: ChatUiRenderContext) => ReactNode;

    /**
     * The result sent to the model once the component shows, so that it knows what the user sees
     * - for example `Showed 12 positions, largest first.`. Default a line that names the
     * component.
     */
    result?: (props: P) => string;

    /** Example props, shown to the model in the catalog's instructions. Keep it small. */
    example?: P;

    /**
     * The child lists the component takes, for a container in a nested answer: `default` for its
     * `children`, and other names for named slots, such as `header` or `actions`. The rendered
     * lists reach `render` as `context.children` and `context.slots`. Default none - a component
     * with no children.
     */
    slots?: string[];

    /**
     * Props that name data by reference - an artifact a tool produced - rather than hold it. Type
     * each as a string in `props`. For a prop that may also hold the rows themselves, use an
     * `anyOf` with a string branch. Give each a spec with its `consumer` and `maxRows`, and load
     * its rows in `render` with `useChatDataLoad()`.
     *
     * At `execute`, the catalog checks the view of each artifact in the chat's registry: its
     * columns, and the load plan for the consumer. It reads the view only from props whose schemas
     * came from `chatDataViewProperties()` or `chatChartViewProperties()`. A component with view
     * props of its own gets the size check alone, with an empty view. A view that cannot show
     * fails the call with the reason, so the model can correct it.
     */
    dataProps?: (string | ChatUiDataPropSpec)[];

    /**
     * Array props with a cap of their own on the items they hold inline, in place of the
     * catalog's `limits.maxInlineRows`. Set one higher for a prop that takes many rows from a data
     * query at run time, such as the points of a time series from an OpenUI `Query()`, or lower to
     * keep a prop small. A higher cap applies only where rows may come from a query: rows the
     * model writes out, in a tool call or a document, stop at `limits.maxInlineRows`. The catalog
     * checks the cap, and the OpenUI Lang prompt states it. Default none.
     */
    rowProps?: ChatUiRowPropSpec[];

    /**
     * Props that hold a value the user changes, such as the `value` of an input. `props` holds
     * the current value of each, and `context.setProp()` writes a new one. Where the document
     * ties the prop to its state, the write goes there - see {@link ChatUiElement.bindings}.
     * Otherwise the catalog keeps the value for as long as the component shows. The value of a
     * bound prop is not checked against `props`, so `render` must accept any value for it. The
     * OpenUI Lang prompt shows a component with state props and no `dataProps` as an input, in
     * its filters and forms. Default none.
     */
    stateProps?: string[];

    /**
     * False for a component that shows only inside a nested answer: a document or a text format's
     * program. The catalog offers it to the model as no tool and no tag of its own. Default true.
     */
    standalone?: boolean;

    /**
     * False for a component that the model is never told about: no prompt, tool, schema or
     * example names it. It still parses, validates and renders, for stored replies that use it,
     * such as a component that a newer one replaced. As with a tool's `sendToModel`, this covers
     * the spec only. A stored reply that used the component stays in the history. Default true.
     */
    sendToModel?: boolean;

    /**
     * The sources that an element lists, such as the entries of a list of sources, from its props.
     * Citation markers in the markdown of the same document, such as `[1]`, then cite them. The
     * catalog calls it with the props of each complete, valid element, each time the document
     * renders, so keep it cheap. A function that throws lists no sources, and logs a warning.
     *
     * Read data the props do not hold from the context's `host`, the conversation that shows the
     * document. The context's `chatModel` is null where a list shows a host that is not a
     * `ChatModel`. Default none.
     */
    sources?: (props: P, context: ChatUiDocumentContext) => ChatSourcePart[];

    /**
     * True for a small component that sits beside text, such as an icon. Its fallback then takes
     * about the space of the component: a mark, with the caption on hover. Default false.
     */
    compactFallback?: boolean;
}

/** A reference prop of a component, with how much of its data the component shows. */
export interface ChatUiDataPropSpec {
    /** Name of the prop. */
    name: string;

    /**
     * What shows the data: a grid's card, a full grid, or a chart. `useChatDataLoad()` needs it,
     * and plans its load for this consumer, as does the check at `execute`.
     */
    consumer?: ChatDataConsumer;

    /**
     * Most rows the component loads. `useChatDataLoad()` needs it. A larger result takes only the
     * views that `planLoad()` allows. Read it through a getter to follow a setting the app may
     * change after it builds its catalog.
     */
    maxRows?: number;
}

/** An array prop of a component, with the most items it may hold inline. */
export interface ChatUiRowPropSpec {
    /** Name of the prop. */
    name: string;

    /** Most items the prop may hold inline, in place of the catalog's `maxInlineRows`. */
    maxInlineRows: number;
}

/**
 * Passed to {@link ChatUiComponentSpec.render}: the render context of the part that holds the
 * component - `chatModel` and `messageId` - plus the part itself, the element, its rendered
 * children, the data behind its reference props, and a way to run actions.
 */
export interface ChatUiRenderContext extends ChatUiDocumentContext {
    /** The catalog that renders the component - for example to check a URL. */
    catalog: ChatUiCatalog;

    /** The element the component renders for, with its id. */
    element: ChatUiNode;

    /** The rendered child elements, for a component whose `slots` include `default`. */
    children: ReactNode[];

    /** The rendered elements of each named slot, for a component that takes them. */
    slots: Record<string, ReactNode[]>;

    /**
     * True while data that the props read is still loading, so that they hold placeholders, such
     * as the defaults of an OpenUI `Query()` that has no result yet. A component that shows data
     * can show that it is loading, rather than an empty result. See
     * {@link ChatUiElement.isLoading}.
     */
    isLoading: boolean;

    /**
     * The registry that holds the artifacts of the chat - the one `useChatDataLoad()` reads. A
     * component that opens its data in the side panel names it in the request.
     */
    artifacts: ChatArtifactRegistry;

    /**
     * Run an action the model wrote, such as the click of a button - see
     * {@link ChatUiCatalog.runActionAsync}. Rejects an action that fails its checks.
     */
    runActionAsync(action: ChatUiAction): Promise<unknown>;

    /**
     * Write a new value for one of the component's `stateProps`, such as what the user typed.
     * The component renders again with the value in `props`. Throws for any other prop.
     */
    setProp(name: string, value: unknown): void;
}

/** Passed to {@link ChatUiCatalog.renderDocument}: where the document shows, and its state. */
export interface ChatUiDocumentContext extends ChatPartRenderContext {
    /**
     * The part that holds the answer: the tool call that showed it, the data part that carried
     * it, or the text part that holds its tag.
     */
    part: ChatToolCallPart | ChatDataPart | ChatTextPart;

    /** True while the answer is still streaming, so that any element or prop may be incomplete. */
    isPartial: boolean;

    /**
     * Problems a format found with elements of the document, by element id, in the kit's
     * `path: message` form - such as the errors a parser reports for a statement. An element with
     * an entry renders as a fallback that lists them.
     */
    elementErrors?: Record<string, string[]>;

    /**
     * The state of the document, for one with a {@link ChatUiStateSpec}. The catalog sets it as
     * it renders the document, and `state` actions run against it. Null for a document with none.
     */
    state?: ChatUiState;

    /**
     * The sources that the elements of the document list, through their spec's `sources`, root
     * first and then depth first. The catalog sets it as it renders the document. Null for a
     * document that lists none.
     */
    sources?: ChatSourcePart[];
}

/** Passed to {@link ChatUiCatalogConfig.fallback}: an element that cannot render. */
export interface ChatUiFallbackSpec {
    /** Name of the catalog component, if the element names one. Else null. */
    component: string;

    /** A line for the user, such as `This chart could not be displayed.`. */
    caption: string;

    /** What is wrong, in the kit's `path: message` form. */
    errors: string[];

    /** What the model wrote - the element, the document, or the tag. */
    input: unknown;

    /**
     * True to draw the fallback about the size of a line of text, as the component sets
     * `compactFallback`. The catalog sets it from the component when it is not given.
     */
    compact?: boolean;
}

/** Passed to {@link ChatUiCatalogConfig.placeholder}: an element still streaming in. */
export interface ChatUiPlaceholderSpec {
    /** Name of the catalog component, once known. Else null. */
    component: string;

    /** The component's name for display, such as `Chart`, once known. Else null. */
    displayName: string;
}
