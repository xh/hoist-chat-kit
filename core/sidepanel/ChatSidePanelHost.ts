import type {ReactNode} from 'react';
import type {ChartColor} from '@xh/hoist/cmp/chart';
import type {PlainObject} from '@xh/hoist/core';
import type {ChatArtifactRegistry} from '../../genui/ChatArtifactRegistry';
import type {ChatChartView, ChatDataView} from '../../genui/ChatDataView';
import type {ChatSourcePart} from '../message/ChatPart';

/**
 * A request to show a document in the side panel - the source a citation or source row opened,
 * and where in it to look.
 */
export interface ChatDocumentRequest {
    type: 'document';

    /** The source to show. */
    source: ChatSourcePart;

    /** The page to open at, if known - from the source's `metadata.page`. */
    page?: number;

    /** The cited passage to find and highlight - the source's excerpt, if it has one. */
    passage?: string;

    /** The number of the citation that opened it, so that its marker and row show as active. */
    citation?: number;

    /** Id of the message whose citation opened it, so that its marker shows as active. */
    messageId?: string;
}

/**
 * A request to show a result table in the side panel: the full Hoist grid of a result card, which
 * pages through the artifact's rows. The kit renders it - see `ChatUiTableView`.
 */
export interface ChatTableRequest {
    type: 'table';

    /** Id of the result set, in `registry`. */
    artifactId: string;

    /**
     * How to show it: the columns of the card, with their labels and formats, and its sort and
     * filter. Default all, unsorted.
     */
    view?: ChatDataView;

    /**
     * The registry that holds the artifact and loads its rows - the chat's own, or one that a card
     * made for the rows the model wrote inline. Without one, the panel cannot render the request.
     */
    registry?: ChatArtifactRegistry;

    /** Title for the panel - the card's title. */
    title?: string;
}

/**
 * A request to show a chart in the side panel, with type and axis switchers. The kit renders it -
 * see `ChatUiChartView`.
 */
export interface ChatChartRequest {
    type: 'chart';

    /** Id of the result set, in `registry`. */
    artifactId: string;

    /** How to chart it: the type, the x column and the y columns. */
    view: ChatChartView;

    /** The registry that holds the artifact - see {@link ChatTableRequest.registry}. */
    registry?: ChatArtifactRegistry;

    /** Title for the panel - the card's title. */
    title?: string;

    /** Subtitle of the chart - the card's subtitle. */
    subtitle?: string;

    /** Most rows the chart loads - the card's limit. Default `ChatUiChart.defaults.maxRows`. */
    maxRows?: number;
}

/**
 * Config for the Hoist model of an expanded chart, as a chart request carries it: a partial
 * config, or a function of the tier and the props that returns one. See
 * `ChatUiChartDefaults.timeSeriesChartConfig`.
 */
export type ChatChartConfigSource =
    PlainObject | ((context: {tier: 'card' | 'expanded'; props: PlainObject}) => PlainObject);

/**
 * A request to show a time series chart in the side panel, with its navigator and range buttons.
 * The kit renders it - see `ChatUiTimeSeriesChartView`.
 */
export interface ChatTimeSeriesChartRequest {
    type: 'timeSeriesChart';

    /** Id of the result set, in `registry`. */
    artifactId: string;

    /** The chart's props as the model wrote them, with the range and rebase the card shows. */
    props: PlainObject;

    /** The registry that holds the artifact - see {@link ChatTableRequest.registry}. */
    registry?: ChatArtifactRegistry;

    /** Most rows the chart loads - the card's limit. Default `ChatUiChart.defaults.maxRows`. */
    maxRows?: number;

    /**
     * Colors of the values of columns, by column and then value - the card's. Default
     * `ChatUiChart.defaults.valueColors`.
     */
    valueColors?: Record<string, Record<string, ChartColor>>;

    /**
     * Most series one split series draws - the card's. Default `ChatUiChart.defaults.splitLimit`.
     */
    splitLimit?: number;

    /**
     * Config for the chart's Hoist model - the card's, if its spec sets one. Default the app-wide
     * config, `ChatUiChart.defaults.timeSeriesChartConfig`. A partial config, or a function of the tier and the props
     * that returns one.
     */
    chartConfig?: ChatChartConfigSource;

    /** Title for the panel - the card's title. */
    title?: string;

    /**
     * Called as the user changes the range or the rebase of the full chart, so that the card
     * that opened it shows the same.
     */
    onStateChange?: (state: {range: unknown; rebase: string}) => void;
}

/**
 * A request to show a category chart in the side panel, with a switch for its type. The kit
 * renders it - see `ChatUiCategoryChartView`.
 */
export interface ChatCategoryChartRequest {
    type: 'categoryChart';

    /** Id of the result set, in `registry`. */
    artifactId: string;

    /** The chart's props as the model wrote them, with the type and stacking the card shows. */
    props: PlainObject;

    /** The registry that holds the artifact - see {@link ChatTableRequest.registry}. */
    registry?: ChatArtifactRegistry;

    /** Most rows the chart loads - the card's limit. Default `ChatUiChart.defaults.maxRows`. */
    maxRows?: number;

    /**
     * Colors of the values of columns, by column and then value - the card's. Default
     * `ChatUiChart.defaults.valueColors`.
     */
    valueColors?: Record<string, Record<string, ChartColor>>;

    /**
     * Most series one split series draws - the card's. Default `ChatUiChart.defaults.splitLimit`.
     */
    splitLimit?: number;

    /**
     * Config for the chart's Hoist model - the card's, if its spec sets one. Default the app-wide
     * config, `ChatUiChart.defaults.categoryChartConfig`. A partial config, or a function of the tier and the props
     * that returns one.
     */
    chartConfig?: ChatChartConfigSource;

    /** Title for the panel - the card's title. */
    title?: string;

    /**
     * Called as the user changes the type or the stacking of the full chart, so that the card
     * that opened it shows the same.
     */
    onStateChange?: (state: {type: string; stacking: string}) => void;
}

/**
 * A request to show an XY chart in the side panel, with zoom on both axes. The kit renders it -
 * see `ChatUiXYChartView`.
 */
export interface ChatXYChartRequest {
    type: 'xyChart';

    /** Id of the result set, in `registry`. */
    artifactId: string;

    /** The chart's props as the model wrote them. */
    props: PlainObject;

    /** The registry that holds the artifact - see {@link ChatTableRequest.registry}. */
    registry?: ChatArtifactRegistry;

    /** Most rows the chart loads - the card's limit. Default `ChatUiChart.defaults.maxRows`. */
    maxRows?: number;

    /**
     * Colors of the values of columns, by column and then value - the card's. Default
     * `ChatUiChart.defaults.valueColors`.
     */
    valueColors?: Record<string, Record<string, ChartColor>>;

    /**
     * Most series one split series draws - the card's. Default `ChatUiChart.defaults.splitLimit`.
     */
    splitLimit?: number;

    /**
     * Config for the chart's Hoist model - the card's, if its spec sets one. Default the app-wide
     * config, `ChatUiChart.defaults.xyChartConfig`. A partial config, or a function of the tier and the props
     * that returns one.
     */
    chartConfig?: ChatChartConfigSource;

    /** Title for the panel - the card's title. */
    title?: string;
}

/**
 * A request to show the app's own content in the side panel, such as a larger view of a component
 * in a reply. The panel draws its frame, with the title and Close, and calls `render` for the body.
 *
 * Keep the request you open: the component that opened it shows as open while the host has room
 * and its `request` is that same object. Without room the panel hides, and the request stays open
 * until the panel shows again. Close the request when what `render` shows is destroyed, so that
 * the panel never renders it.
 *
 * The content finds the same host in model context. When `render` shows the component that opened
 * it, such as its card maximized, render that copy with no Expand button.
 */
export interface ChatContentRequest {
    type: 'content';

    /** Title for the panel. */
    title?: string;

    /** Render the panel's body. Called while the request is open, and mounted afresh for each. */
    render: () => ReactNode;
}

/** What the side panel can show - see {@link ChatSidePanelHost}. */
export type ChatSidePanelRequest =
    | ChatDocumentRequest
    | ChatTableRequest
    | ChatChartRequest
    | ChatTimeSeriesChartRequest
    | ChatCategoryChartRequest
    | ChatXYChartRequest
    | ChatContentRequest;

/**
 * What a component needs to open content in the chat's side panel: the one open request, a check
 * that a request can open now, and open and close. `ChatSidePanelModel` implements it, and
 * `ChatWorkspace` publishes one for the components in its conversation.
 *
 * A component finds the host in Hoist's model context - see {@link isChatSidePanelHost} - so an
 * app with its own layout can publish its own `ChatSidePanelModel`, or any `HoistModel` that
 * implements this interface, above the chat.
 */
export interface ChatSidePanelHost {
    /** Marks the host, for lookup in model context. */
    readonly isChatSidePanelHost: true;

    /** The request the panel shows, or null. (observable) */
    readonly request: ChatSidePanelRequest;

    /** True if the panel has room to show beside the chat now. (observable) */
    readonly hasRoom: boolean;

    /**
     * True if the panel can render the request, given room - for a document, a viewer, and for a
     * table or chart, a registry. App content always renders.
     */
    canRender(request: ChatSidePanelRequest): boolean;

    /** True if the panel can show the request now: it can render the request, and has room. */
    canOpen(request: ChatSidePanelRequest): boolean;

    /**
     * Show a request, in place of the one open. `opener` is the element that opened it, such as a
     * citation marker. Close returns focus to it.
     */
    open(request: ChatSidePanelRequest, opener?: HTMLElement): void;

    /** Close the panel. */
    close(): void;
}

/**
 * True if a model is a {@link ChatSidePanelHost}. Pass it to Hoist's `useContextModel()` to find
 * the host above a component.
 */
export function isChatSidePanelHost(model: unknown): boolean {
    return (model as ChatSidePanelHost)?.isChatSidePanelHost === true;
}
