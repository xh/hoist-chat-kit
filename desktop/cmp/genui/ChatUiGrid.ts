import {isPlainObject, isString, pick} from 'lodash';
import type {ReactNode} from 'react';
import {errorMessage} from '@xh/hoist/cmp/error';
import {div, span} from '@xh/hoist/cmp/layout';
import {
    hoistCmp,
    type HoistProps,
    managed,
    type PlainObject,
    TaskObserver,
    useLocalModel,
    uses,
    XH
} from '@xh/hoist/core';
import {button} from '@xh/hoist/cmp/button';
import {Icon} from '@xh/hoist/icon';
import {action, computed, observable} from '@xh/hoist/mobx';
import {useComposedRefs, useOnResize} from '@xh/hoist/utils/react';
import type {FormatRef} from '@xh/hoist/format';
import {genDisplayName} from '@xh/hoist/data';
import {ChatKit} from '../../../core';
import {
    ChatArtifactRegistry,
    chatDataViewProperties,
    type ChatDataFrame,
    type ChatDataLoadModel,
    type ChatDataLoadState,
    type ChatDataView,
    type ChatLoadPlan,
    type ChatUiComponentSpec,
    chatUiFormatSchema,
    useChatDataLoad
} from '../../../genui';
import classNames from 'classnames';
import {chatUiExpandButton, chatUiFrame} from './ChatUiFrame';
import {CHAT_UI_GRID_DEFAULTS} from './impl/ChatUiDefaults';
import {gridViewRule} from './impl/ChatUiViewRule';
import {ChatUiExpandModel, expandDialog} from './impl/ChatUiExpand';
import {toInlineFrame, toInlineView, validateGridProps} from './impl/ChatUiGridData';
import {previewSkeleton, previewTable} from './impl/ChatUiPreviewTable';
import {
    type ChatUiTablePreview,
    describePreview,
    fmtCount,
    fmtRows,
    getViewColumns,
    toTableColumns,
    toTablePreview,
    toTableRecords
} from './impl/ChatUiTableData';
import {canExportPlan, exportResultAsync, planFullGrid} from './impl/ChatUiTableExport';
import {isAbortError} from '../../../impl/AbortUtils';
import type {ChatUiGridDefaults, ChatUiSpecOptions} from './Types';
import './ChatUiGrid.scss';
import {getMissingDataText} from './impl/ChatUiDataText';

/** Type of the values in a {@link ChatUiGridColumn}. */
export type ChatUiGridColumnType = 'string' | 'number' | 'date' | 'boolean';

/** A column of a {@link ChatUiGrid}, as written by the model. */
export interface ChatUiGridColumn {
    /** Key of the column's value in each row. */
    field: string;

    /** Column header. Defaults to the field, humanized. */
    headerName?: string;

    /** Type of the values. Dates are `YYYY-MM-DD` strings. Default `string`. */
    type?: ChatUiGridColumnType;

    /**
     * How the values display, for a `number` or `date` column: a Hoist format reference of the
     * column's type. Default `number` for numbers, and `date` for dates.
     */
    format?: FormatRef;
}

/** Props of a {@link ChatUiGrid}, as written by the model. */
export interface ChatUiGridSpecProps {
    /** Title shown above the grid. */
    title?: string;

    /** The grid's columns, in display order. */
    columns: ChatUiGridColumn[];

    /** Initial sort - a column field, with `|desc` for descending, such as `pnl|desc`. */
    sortBy?: string;

    /** One object per row, keyed by column field. */
    rows: PlainObject[];
}

/**
 * Props of a {@link ChatUiGrid} by reference, as written by the model: the id of an artifact that
 * a tool produced, and a view over it. The model never writes the rows.
 */
export interface ChatUiGridRefSpecProps extends ChatDataView {
    /** Title shown above the table. */
    title?: string;

    /** Id of the artifact to show. */
    data: string;
}

/** Options for {@link chatUiGridSpec}. */
export interface ChatUiGridSpecOptions extends ChatUiSpecOptions {
    /** Most rows the model may write inline. Default 100. */
    maxRows?: number;

    /** Most columns the model may declare inline. Default 12. */
    maxColumns?: number;

    /**
     * True for a table by reference: the model names an artifact a tool produced, with a view
     * over it - its columns and their formats, sort and filter - and the chat loads the rows from
     * the chat's artifact registry. The props are then {@link ChatUiGridRefSpecProps}. Default
     * false - the model writes the columns and rows.
     */
    byReference?: boolean;

    /**
     * True if the chat's data source sorts - its `sorts` is true. A table by reference then tells
     * the model that a result over `ChatUiGrid.defaults.maxRows` takes a sort. Overrides
     * `ChatKit.defaults.sourceSorts` for this spec. Default that setting.
     */
    sourceSorts?: boolean;
}

/**
 * A result table for a {@link ChatUiCatalog}, in two tiers. Inline, it shows a light
 * preview: a plain table of the first rows and columns, with a footer that says what it leaves
 * out. Expand opens one Hoist grid over the whole result in the chat's side panel - or in a dialog
 * where the chat has none. View Full Table does the same, and shows only for a partial preview.
 *
 * By default the model declares typed columns and writes the rows, which fill in as it streams.
 * With `byReference`, the model names an artifact instead. The card loads its preview rows, and the
 * full grid loads a result within `ChatUiGrid.defaults.maxRows` whole, or pages a larger one from a
 * chat's `ChatDataSource` that sorts. Set `ChatKit.defaults.sourceSorts` with such a source.
 *
 * ```ts
 * const catalog = new ChatUiCatalog({
 *     components: [chatUiGridSpec({maxRows: 50}), chatUiChartSpec()]
 * });
 * ```
 *
 * The model's tool is `show_grid`, unless renamed with `name`.
 */
export function chatUiGridSpec(
    opts?: ChatUiGridSpecOptions & {byReference?: false}
): ChatUiComponentSpec<ChatUiGridSpecProps>;
export function chatUiGridSpec(
    opts: ChatUiGridSpecOptions & {byReference: true}
): ChatUiComponentSpec<ChatUiGridRefSpecProps>;
export function chatUiGridSpec(opts: ChatUiGridSpecOptions = {}): ChatUiComponentSpec<any> {
    return opts.byReference ? createRefSpec(opts) : createInlineSpec(opts);
}

/** Props for {@link ChatUiGrid}. */
export interface ChatUiGridProps extends HoistProps, Partial<ChatUiGridSpecProps> {
    /** True while the props stream - the preview shows the rows that are complete so far. */
    isPartial?: boolean;

    /**
     * The load of a table by reference, from `useChatDataLoad()` for a `previewGrid`. Takes the
     * place of `columns` and `rows`.
     */
    load?: ChatDataLoadModel;

    /** The registry that holds the artifact of `load`, for the full grid. */
    registry?: ChatArtifactRegistry;

    /** The view over the artifact of `load`: its columns, sort, filter and top. */
    view?: ChatDataView;
}

/**
 * The result table that {@link chatUiGridSpec} renders: a card with the preview of the result,
 * and its full Hoist grid on Expand. Takes rows inline, as `columns` and `rows`, or an artifact by
 * reference, as `load`, `registry` and `view`.
 *
 * The preview shows at most `ChatUiGrid.defaults.previewRows` rows and `previewColumns` columns,
 * fewer where they do not fit, and formats each cell as the full grid does. By reference, it loads
 * only those rows and the first `previewColumns` of the view, and its footer says what the view
 * did. Its download exports every row of the result, as the full grid loads them. A result too
 * large for the full grid to hold whole has no download. One that is empty, or that the full grid
 * cannot show, has no Expand.
 */
export const [ChatUiGrid, chatUiGrid] = hoistCmp.withFactory<ChatUiGridProps, ChatUiGridDefaults>({
    displayName: 'ChatUiGrid',
    // Takes any model in context, as `useLocalModel()` needs a component with a model spec.
    model: uses('*', {optional: true}),
    className: 'xh-chat-ui-grid',
    defaults: CHAT_UI_GRID_DEFAULTS,

    render({className, title}) {
        const impl = useLocalModel(ChatUiGridLocalModel),
            ref = useComposedRefs(
                useOnResize(rect => impl.setWidth(rect.width), {debounce: 50}),
                impl.nodeRef,
                impl.props.load?.ref ?? null
            );

        return div({
            ref,
            className: classNames(className, {'xh-chat-ui-grid--compact': impl.isCompact}),
            children: [cardFrame(impl, title), expandDialog(impl)]
        });
    }
});

//------------------
// Implementation
//------------------
const DESCRIPTION =
    'A data table - records with typed columns. Use it for lists of records, such as ' +
    'positions, trades or orders, and for any table of more than a few rows. The chat shows the ' +
    'first rows inline, and the user can open the whole table. Declare each column with its type ' +
    'and format, then send the rows as objects keyed by column field.';

const REF_DESCRIPTION =
    'A data table of a result set that a tool produced - an artifact. Name the artifact by its ' +
    'id in `data`, and never copy its rows. Choose, order and format the columns, sort and filter ' +
    'with the view props. The chat shows the first rows inline, and the user can open the whole ' +
    'result.';

// Width each preview column needs, and the width below which the card is compact.
const COLUMN_WIDTH = 110,
    COMPACT_WIDTH = 420,
    COMPACT_COLUMNS = 3;

const VIEW_PROPS = ['columns', 'sortBy', 'filter', 'top'];

function createInlineSpec(opts: ChatUiGridSpecOptions): ChatUiComponentSpec<ChatUiGridSpecProps> {
    const {name = 'grid', description = DESCRIPTION, maxRows = 100, maxColumns = 12} = opts;

    return {
        name,
        kitComponent: 'grid',
        description,
        props: {
            type: 'object',
            required: ['columns', 'rows'],
            additionalProperties: false,
            properties: {
                title: {type: 'string', maxLength: 120, description: 'Short title for the grid.'},
                columns: {
                    type: 'array',
                    minItems: 1,
                    maxItems: maxColumns,
                    description: 'Columns, in display order.',
                    items: {
                        type: 'object',
                        required: ['field'],
                        additionalProperties: false,
                        properties: {
                            field: {
                                type: 'string',
                                minLength: 1,
                                maxLength: 64,
                                description: 'Key of the value in each row.'
                            },
                            headerName: {
                                type: 'string',
                                maxLength: 60,
                                description: 'Column header. Default the field, humanized.'
                            },
                            type: {
                                enum: ['string', 'number', 'date', 'boolean'],
                                description:
                                    'Type of the values. Dates are "YYYY-MM-DD" strings. ' +
                                    'Default "string".'
                            },
                            format: chatUiFormatSchema({
                                description:
                                    'For number and date columns: a name, or {name, ...options}. ' +
                                    'A number format for numbers - thousands, millions and ' +
                                    'billions scale them, and percent takes fractions. A date ' +
                                    'format for dates.'
                            })
                        }
                    }
                },
                sortBy: {
                    type: 'string',
                    pattern: '^[^|]+(\\|(asc|desc))?$',
                    description:
                        'Initial sort: a column field, with "|desc" for descending - e.g. ' +
                        '"pnl|desc". Give it before the rows.'
                },
                rows: {
                    type: 'array',
                    maxItems: maxRows,
                    description: `Rows, at most ${maxRows}. Each is an object keyed by column field.`,
                    items: {type: 'object'}
                }
            }
        },
        validate: validateGridProps,
        render: (props, {isPartial}) => chatUiGrid({...props, isPartial}),
        example: {
            title: 'Top positions',
            columns: [
                {field: 'symbol', headerName: 'Symbol'},
                {
                    field: 'pnl',
                    headerName: 'P&L ($M)',
                    type: 'number',
                    format: {name: 'millions', precision: 2, prefix: '$', ledger: true}
                },
                {field: 'price', type: 'number', format: 'price'},
                {field: 'weight', type: 'number', format: {name: 'percent', precision: 1}},
                {field: 'tradeDate', type: 'date', format: {name: 'date', fmt: 'MMM D'}}
            ],
            sortBy: 'pnl|desc',
            rows: [
                {
                    symbol: 'AAPL',
                    pnl: 1250000,
                    price: 227.52,
                    weight: 0.082,
                    tradeDate: '2026-03-31'
                },
                {
                    symbol: 'MSFT',
                    pnl: -420000,
                    price: 412.3,
                    weight: 0.064,
                    tradeDate: '2026-03-30'
                }
            ]
        }
    };
}

function createRefSpec(opts: ChatUiGridSpecOptions): ChatUiComponentSpec<ChatUiGridRefSpecProps> {
    const {name = 'grid', description = REF_DESCRIPTION} = opts;

    return {
        name,
        // A getter, as for `dataProps`. The catalog reads it once, as it is built, so the prompt
        // states the limit and the source's sort as set then.
        get description() {
            const sourceSorts = opts.sourceSorts ?? ChatKit.defaults.sourceSorts;
            return `${description.trim()} ${gridViewRule(CHAT_UI_GRID_DEFAULTS.maxRows, sourceSorts)}`;
        },
        props: {
            type: 'object',
            required: ['data'],
            additionalProperties: false,
            properties: {
                title: {type: 'string', maxLength: 120, description: 'Short title for the table.'},
                data: {
                    type: 'string',
                    minLength: 1,
                    maxLength: 200,
                    description: 'Id of the artifact to show - a result set a tool produced.'
                },
                // A top can reach the grid's row limit, as set when this spec is built.
                ...chatDataViewProperties({maxTop: CHAT_UI_GRID_DEFAULTS.maxRows})
            }
        },
        // Read as the catalog renders, so that the load and the checks follow a default set after
        // the catalog is built.
        get dataProps() {
            return [
                {
                    name: 'data',
                    consumer: 'previewGrid' as const,
                    maxRows: CHAT_UI_GRID_DEFAULTS.maxRows
                }
            ];
        },
        render: (props, context) => {
            const view = pick(props, VIEW_PROPS) as ChatDataView,
                {previewColumns, previewRows} = CHAT_UI_GRID_DEFAULTS,
                load = useChatDataLoad(context, 'data', {
                    view,
                    columns: getPreviewColumns(view, previewColumns),
                    maxColumns: previewColumns,
                    previewRows
                });
            return chatUiGrid({
                title: props.title,
                load,
                registry: context.artifacts,
                view,
                isPartial: context.isPartial
            });
        },
        example: {
            title: 'Largest positions',
            data: 'positions-1',
            columns: [
                'symbol',
                'desk',
                {name: 'gross', label: 'Gross ($M)', format: {name: 'millions', precision: 1}},
                {name: 'pnl', format: {name: 'number', prefix: '$', precision: 0, ledger: true}}
            ],
            sortBy: 'gross|desc'
        }
    };
}

/** Where the card's rows are, for the preview and the full tier. */
interface GridSource {
    /**
     * `building` until the columns and the first rows arrive, for rows inline; else the state of
     * the data - see `ChatDataLoadState`.
     */
    state: 'building' | ChatDataLoadState;
    frame: ChatDataFrame;
    view: ChatDataView;
    error: unknown;
}

// The columns a card by reference loads: the first of the view's, or of the result's.
function getPreviewColumns(view: ChatDataView, count: number): string[] {
    return view.columns
        ? view.columns.map(it => (isString(it) ? it : it?.name)).slice(0, Math.max(1, count))
        : undefined;
}

class ChatUiGridLocalModel extends ChatUiExpandModel {
    @observable accessor width: number = null;
    @observable accessor isCompactHost = false;

    /** Pending while a download runs, for the spinner on its button. */
    @managed readonly downloadTask = TaskObserver.trackLast();

    /** Ref for the card's element - stable, so that a render does not re-attach it. */
    readonly nodeRef = (node: HTMLElement) => this.setNode(node);

    private node: HTMLElement = null;
    private inlineRegistry: ChatArtifactRegistry = null;
    private inlineRegistryFrame: ChatDataFrame = null;

    get props(): ChatUiGridProps {
        return this.componentProps as ChatUiGridProps;
    }

    get defaults(): ChatUiGridDefaults {
        return ChatUiGrid.defaults;
    }

    /** True at compact density - in a `.xh-chat--compact` chat, or a narrow card. */
    get isCompact(): boolean {
        const {width} = this;
        return this.isCompactHost || (width > 0 && width < COMPACT_WIDTH);
    }

    /** Columns the preview has room for - all it may show until measured. */
    get maxColumns(): number {
        const {width, isCompact} = this,
            {previewColumns} = this.defaults,
            fit = width > 0 ? Math.max(1, Math.floor(width / COLUMN_WIDTH)) : previewColumns,
            ret = Math.min(previewColumns, fit);
        return isCompact ? Math.min(ret, COMPACT_COLUMNS) : ret;
    }

    @computed
    get source(): GridSource {
        const {load, view, columns, rows, sortBy, isPartial} = this.props;
        if (load) {
            const {state, frame, error} = load;
            return {state, frame, view: view ?? {}, error};
        }

        // The model writes the rows after the columns, so the columns are complete once the
        // rows begin.
        const validColumns = (columns ?? []).filter(it => isPlainObject(it) && isString(it.field));
        if (!validColumns.length || (isPartial && rows == null)) {
            const state = isPartial ? 'building' : 'missing';
            return {state, frame: null, view: null, error: null};
        }
        return {
            state: 'ready',
            frame: toInlineFrame(validColumns, rows, !!isPartial),
            view: toInlineView(sortBy, validColumns),
            error: null
        };
    }

    /** The preview, or the error that a view which does not fit its data threw. */
    @computed
    get preview(): {preview: ChatUiTablePreview; error: Error} {
        const {frame, view, state} = this.source;
        if (state !== 'ready' || !frame) return {preview: null, error: null};
        if (this.props.load) return {preview: this.getLoadedPreview(), error: null};
        try {
            const preview = toTablePreview(frame, view, {
                maxRows: this.defaults.previewRows,
                maxColumns: this.maxColumns
            });
            return {preview, error: null};
        } catch (e) {
            return {preview: null, error: e as Error};
        }
    }

    /** True while the model still writes the rows inline - the result is not yet whole. */
    get isStreaming(): boolean {
        return !this.props.load && !!this.props.isPartial;
    }

    /** The full grid's plan, for a table by reference. Null for rows inline. */
    @computed
    get fullPlan(): ChatLoadPlan {
        const {load, registry, view} = this.props,
            artifactId = load?.artifact?.id;
        return artifactId ? planFullGrid(registry, artifactId, view) : null;
    }

    /** True if Download can export the whole result. */
    get canDownload(): boolean {
        if (this.isStreaming) return false;
        return !this.props.load || canExportPlan(this.fullPlan);
    }

    /** What the footer of a table by reference says: its rows, what its view did, its columns. */
    get loadedCounts(): string {
        const {preview, error} = this.preview;
        if (!preview || error) return null;
        const {records, totalRows, columns, totalColumns} = preview,
            {view} = this.source,
            compact = this.isCompact,
            noun = view.filter?.length ? 'matching ' + (totalRows === 1 ? 'row' : 'rows') : null,
            count = noun ? `${fmtCount(totalRows)} ${noun}` : fmtRows(totalRows),
            shown = records.length,
            rows = shown < totalRows ? `${compact ? '' : 'Showing '}${shown} of ${count}` : count,
            sortLabel = view.sortBy ? this.getColumnLabel(view.sortBy.split('|')[0]) : null,
            viewText =
                view.top != null
                    ? sortLabel
                        ? `Top ${fmtCount(view.top)} by ${sortLabel}`
                        : `First ${fmtCount(view.top)}`
                    : sortLabel
                      ? `Sorted by ${sortLabel}`
                      : null,
            cols =
                totalColumns > columns.length
                    ? `${columns.length} of ${fmtCount(totalColumns)} ${compact ? 'cols' : 'columns'}`
                    : null;
        return [rows, viewText, cols].filter(Boolean).join(' · ');
    }

    @action
    setWidth(width: number) {
        this.width = width;
        this.isCompactHost = !!this.node?.closest('.xh-chat--compact');
    }

    @action
    setNode(node: HTMLElement) {
        this.node = node;
        if (node) this.isCompactHost = !!node.closest('.xh-chat--compact');
    }

    /** Open the full grid. */
    openFullTable(opener: HTMLElement) {
        const request = this.createRequest();
        if (request) this.expand(request, opener);
    }

    /** Export every row of the result, as the card's view shows them. */
    async downloadAsync() {
        const request = this.createRequest();
        if (!request) return;
        try {
            await exportResultAsync(request).linkTo(this.downloadTask);
        } catch (e) {
            // An artifact that changed meanwhile aborts the load. The card shows the change, and
            // the user can download again.
            if (isAbortError(e)) return;
            XH.handleException(e, {title: 'Download failed'});
        }
    }

    /** Load the rows again, after they failed. */
    retry() {
        this.props.load?.retry();
    }

    // The preview of a table by reference: the rows and columns it loaded, with the view applied.
    private getLoadedPreview(): ChatUiTablePreview {
        const {load, view} = this.props,
            {frame, matchingRows, artifact} = load,
            columns = toTableColumns(frame.columns.slice(0, Math.max(1, this.maxColumns))),
            records = toTableRecords(frame.rows, columns),
            totalRows = Math.min(view?.top ?? Infinity, matchingRows),
            totalColumns = artifact?.columns.length ?? columns.length;
        return {
            columns,
            records,
            totalRows,
            totalColumns,
            hasMore:
                totalRows > records.length ||
                totalColumns > columns.length ||
                this.fullPlan?.type === 'paged'
        };
    }

    private getColumnLabel(name: string): string {
        const columns = this.props.load?.artifact?.columns ?? [],
            column = getViewColumns(columns, this.source.view).find(it => it?.name === name);
        return column?.label ?? columns.find(it => it.name === name)?.label ?? genDisplayName(name);
    }

    private createRequest() {
        const {load, registry, title} = this.props,
            {view, frame} = this.source;
        if (load) {
            const artifactId = load.artifact?.id;
            return registry && artifactId
                ? {type: 'table' as const, artifactId, view, registry, title}
                : null;
        }
        if (!frame) return null;
        return {
            type: 'table' as const,
            artifactId: INLINE_ID,
            view,
            registry: this.getInlineRegistry(frame),
            title
        };
    }

    // A registry of the rows written inline, made again only if they change.
    private getInlineRegistry(frame: ChatDataFrame): ChatArtifactRegistry {
        if (this.inlineRegistryFrame !== frame) {
            this.inlineRegistryFrame = frame;
            this.inlineRegistry = this.setInlineRegistry(
                new ChatArtifactRegistry({
                    artifacts: [
                        {
                            id: INLINE_ID,
                            columns: frame.columns,
                            rows: frame.rows,
                            totalRows: frame.rows.length
                        }
                    ]
                })
            );
        }
        return this.inlineRegistry;
    }
}

const INLINE_ID = 'xh-inline-grid';

function cardFrame(impl: ChatUiGridLocalModel, title: string): ReactNode {
    const {state, frame, error} = impl.source,
        {preview, error: viewError} = impl.preview,
        icon = Icon.grid(),
        // A column name still streaming in does not fit the result yet - keep building.
        isBuilding = state === 'building' || (!!viewError && !!impl.props.isPartial);

    if (isBuilding && !title) {
        return chatUiFrame({status: 'Building table…', children: reservedBody(null)});
    }
    if (isBuilding || state === 'waiting' || state === 'loading') {
        return chatUiFrame({
            title,
            icon,
            children: previewSkeleton(impl.defaults.previewRows),
            footer: span({className: 'xh-chat-ui-grid__busy', children: 'Loading rows…'})
        });
    }
    if (!preview) {
        return chatUiFrame({
            title,
            icon,
            children: reservedBody(unavailable(impl, state, viewError ?? error)),
            footer: frame
                ? span(`${fmtRows(frame.totalRows)} · ${fmtCount(frame.columns.length)} columns`)
                : null
        });
    }

    const {fullPlan} = impl,
        isRef = !!impl.props.load,
        counts = isRef ? impl.loadedCounts : describePreview(preview, impl.isCompact),
        isRefused = fullPlan?.type === 'refused',
        canExpand = !!preview.records.length && !impl.isStreaming && !isRefused,
        isOpen = impl.isOpenInPanel;

    return chatUiFrame({
        title,
        icon,
        headerItems: canExpand
            ? [
                  chatUiExpandButton({
                      title,
                      isActive: isOpen,
                      onClick: opener => impl.openFullTable(opener)
                  })
              ]
            : [],
        children: preview.records.length
            ? previewTable(preview, counts)
            : div({className: 'xh-chat-ui-center xh-chat-ui-grid__empty', children: 'No rows.'}),
        footer: [
            span({key: 'counts', className: 'xh-chat-ui-grid__counts', children: counts}),
            // Why the card cannot open its full grid, which a larger result would need.
            isRefused && preview.hasMore
                ? span({
                      key: 'refused',
                      className: 'xh-chat-ui-grid__note',
                      role: 'note',
                      children: fullPlan.reason
                  })
                : null,
            isOpen
                ? span({
                      key: 'open',
                      className: 'xh-chat-ui-grid__open',
                      children: [Icon.arrowRight(), 'Open in panel']
                  })
                : null,
            div({key: 'fill', className: 'xh-chat-ui-frame__fill'}),
            // Only for a partial preview, so that the footer says when there is more to see.
            canExpand && preview.hasMore
                ? button({
                      key: 'full',
                      icon: Icon.openExternal(),
                      text: impl.isCompact ? 'Full Table' : 'View Full Table',
                      active: isOpen,
                      onClick: e => impl.openFullTable(e.currentTarget as HTMLElement)
                  })
                : null,
            button({
                key: 'download',
                className: 'xh-chat-ui-frame__button',
                icon: Icon.download(),
                tooltip: impl.canDownload
                    ? 'Download every row'
                    : 'This result is too large to download whole',
                'aria-label': title ? `Download ${title}` : 'Download',
                disabled: !impl.canDownload,
                loading: impl.downloadTask,
                onClick: () => impl.downloadAsync()
            })
        ]
    });
}

// A body at the height the loading preview took, so that nothing below moves when it fails.
function reservedBody(content: ReactNode): ReactNode {
    return div({className: 'xh-chat-ui-grid__reserved', children: content});
}

// Why the preview is not available, with only the actions that can work: Retry for a load that
// failed, nothing for data that is gone or a view that does not fit it.
function unavailable(
    impl: ChatUiGridLocalModel,
    state: GridSource['state'],
    error: unknown
): ReactNode {
    const canRetry = state === 'failed';
    return div({
        className: 'xh-chat-ui-center',
        role: 'alert',
        children: errorMessage({
            error: error ?? {},
            title: 'Preview unavailable',
            message: getUnavailableText(impl, state, error),
            actionFn: canRetry ? () => impl.retry() : null,
            actionButtonProps: canRetry ? {text: 'Retry', icon: Icon.refresh()} : null
        })
    });
}

function getUnavailableText(
    impl: ChatUiGridLocalModel,
    state: GridSource['state'],
    error: unknown
): string {
    switch (state) {
        case 'missing':
            return getMissingDataText('table');
        case 'refused':
            return impl.props.load.refusal;
        case 'failed':
            return "The table's rows could not be loaded.";
        default:
            return error instanceof Error && error.message.startsWith('Invalid data view')
                ? 'This table names a column that its result does not have.'
                : 'This table could not be shown.';
    }
}
