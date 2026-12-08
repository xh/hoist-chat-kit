import {isEmpty, isEqual, isFunction, isString, keyBy, omit} from 'lodash';
import type {ReactNode} from 'react';
import {errorMessage} from '@xh/hoist/cmp/error';
import {grid, GridModel, type GridSorterSpec} from '@xh/hoist/cmp/grid';
import {filler, span} from '@xh/hoist/cmp/layout';
import {
    creates,
    hoistCmp,
    HoistModel,
    type HoistProps,
    managed,
    type PlainObject,
    TaskObserver,
    XH
} from '@xh/hoist/core';
import {genDisplayName} from '@xh/hoist/data';
import {button} from '@xh/hoist/cmp/button';
import {colChooserButton, exportButton} from '@xh/hoist/desktop/cmp/button';
import {gridFindField} from '@xh/hoist/desktop/cmp/grid';
import {panel, type PanelProps} from '@xh/hoist/desktop/cmp/panel';
import {Icon} from '@xh/hoist/icon';
import {action, computed, observable, observableRef} from '@xh/hoist/mobx';
import type {ChatTableRequest} from '../../../core';
import {
    applyDataView,
    type ChatArtifact,
    CHAT_DATA_ROW_ID,
    type ChatDataColumn,
    type ChatDataFilter,
    type ChatDataFrame,
    ChatDataLoadModel,
    type ChatDataView
} from '../../../genui';
import {CHAT_UI_GRID_DEFAULTS} from './impl/ChatUiDefaults';
import {
    type ChatUiTableColumn,
    fmtCount,
    fmtRows,
    getViewColumns,
    toGridColumnSpecs,
    toGridFieldSpecs,
    toTableColumns,
    toTableRecords
} from './impl/ChatUiTableData';
import './ChatUiTableView.scss';
import {getMissingDataText} from './impl/ChatUiDataText';

/** Props for {@link ChatUiTableView}. */
export interface ChatUiTableViewProps extends HoistProps {
    /** The table to show: the artifact, its registry and the card's view. */
    request: ChatTableRequest;

    /** Toolbar items before the find field. */
    tbarItems?: ReactNode[];

    /** Props for the view's Hoist `Panel`, such as its title, icon and header items. */
    panelProps?: Omit<PanelProps, 'tbar' | 'bbar' | 'item' | 'items' | 'mask'>;
}

/**
 * The full tier of a result table: one Hoist `Grid` over the whole result. The chat's side panel
 * shows it for a table request, and a dialog shows it where the chat has no side panel.
 *
 * It keeps the card's view: its formats, sort and column order. Columns the card left out start
 * hidden, in the column chooser. A result within `ChatUiGrid.defaults.maxRows` loads whole, so
 * that sort, Find and export cover every row, and the view's filter and top show as a chip the
 * user can clear. The status bar says what a top keeps, as "Top 20 by P&L of 85,000 rows", even
 * of a larger result whose source loads only the top. A larger result pages from a data source
 * that sorts: a header sort loads again from the first row, and Load Next loads the next page, up
 * to `maxRows`. A paged grid has no Find and no export, as both would cover only the rows loaded.
 * Column widths fit the rows on screen, so a wider value further down can be cut off until the
 * user autosizes the columns again.
 */
export const [ChatUiTableView, chatUiTableView] = hoistCmp.withFactory<ChatUiTableViewProps>({
    displayName: 'ChatUiTableView',
    // Its own model, kept out of context, so that it needs no model above it.
    model: creates(() => new ChatUiTableViewLocalModel(), {publishMode: 'none'}),
    className: 'xh-chat-ui-table-view',

    render({model, className, tbarItems = [], panelProps}) {
        const impl = model as ChatUiTableViewLocalModel,
            {gridModel, load, isPaged} = impl;

        return panel({
            className,
            ...panelProps,
            tbar: [
                ...tbarItems,
                gridModel && !isPaged ? gridFindField({gridModel, width: 180}) : null,
                impl.filterText
                    ? button({
                          icon: Icon.filter(),
                          rightIcon: Icon.x(),
                          text: `Filter: ${impl.filterText}`,
                          tooltip: 'Clear the filter',
                          'aria-label': `Clear filter: ${impl.filterText}`,
                          onClick: () => impl.clearView()
                      })
                    : null,
                filler(),
                gridModel
                    ? colChooserButton({
                          gridModel,
                          text: `Columns ${impl.visibleColumnCount} of ${impl.columns.length}`
                      })
                    : null,
                gridModel?.enableExport
                    ? exportButton({
                          text: 'Export',
                          disabled: load.state !== 'ready',
                          loading: impl.exportTask,
                          onClick: () => impl.exportAsync()
                      })
                    : null
            ],
            bbar: [
                span({className: 'xh-chat-ui-table-view__count', children: impl.countText}),
                load.canLoadNext
                    ? button({
                          text: `Load Next ${fmtCount(impl.nextPageSize)}`,
                          loading: impl.loadNextTask,
                          onClick: () => impl.loadNextAsync()
                      })
                    : null,
                impl.limitText
                    ? span({className: 'xh-chat-ui-table-view__note', children: impl.limitText})
                    : null,
                filler(),
                span({className: 'xh-chat-ui-table-view__note', children: impl.sortText})
            ],
            // Masked while rows load, as the rows shown meanwhile are of the last sort.
            mask: load.state === 'loading',
            children: body(impl)
        });
    }
});

//------------------
// Implementation
//------------------
function body(impl: ChatUiTableViewLocalModel): ReactNode {
    const {load, gridModel} = impl;
    switch (load.state) {
        case 'missing':
            return errorMessage({
                error: {},
                title: 'Table unavailable',
                message: getMissingDataText('table')
            });
        case 'refused':
            return errorMessage({error: {}, title: 'Table unavailable', message: load.refusal});
        case 'failed':
            return errorMessage({
                error: load.error,
                title: 'Rows unavailable',
                message: "The table's rows could not be loaded.",
                actionFn: () => load.retry(),
                actionButtonProps: {text: 'Retry', icon: Icon.refresh()}
            });
        default:
            return gridModel ? grid({model: gridModel}) : null;
    }
}

class ChatUiTableViewLocalModel extends HoistModel {
    override xhImpl = true;

    /** Loads the rows, by the full grid's plan. */
    @managed readonly load = new ChatDataLoadModel();

    /** The grid - null until the artifact is known. */
    @managed @observableRef accessor gridModel: GridModel = null;

    @managed readonly exportTask = TaskObserver.trackLast();
    @managed readonly loadNextTask = TaskObserver.trackLast();

    /** True once the user cleared the view's filter and top, to show every row. */
    @observable accessor isViewCleared = false;

    get request(): ChatTableRequest {
        return (this.componentProps as ChatUiTableViewProps).request;
    }

    get artifact(): ChatArtifact {
        const {registry, artifactId} = this.request;
        return registry?.get(artifactId) ?? null;
    }

    get view(): ChatDataView {
        return this.request.view ?? {};
    }

    /** True for a result over the limit, which pages in a sort the source applies. */
    get isPaged(): boolean {
        return this.load.plan?.type === 'paged';
    }

    /** Every column of the result, with the view's labels and formats, in the view's order. */
    @computed
    get columns(): ChatUiTableColumn[] {
        const {artifact, view} = this;
        if (!artifact) return [];
        const visible = getViewColumns(artifact.columns, view),
            hidden = artifact.columns.filter(it => !visible.some(col => col.name === it.name));
        return toTableColumns([...visible, ...hidden] as ChatDataColumn[]);
    }

    get visibleColumnCount(): number {
        return this.gridModel?.getVisibleLeafColumns().length ?? 0;
    }

    /**
     * The view's filter and top, as text for the chip that clears them. Null unless the grid holds
     * the whole result, as rows past a top the source applied were never loaded.
     */
    get filterText(): string {
        const {filter, top} = this.view,
            type = this.load.plan?.type,
            isWhole = type === 'inline' || type === 'complete';
        if (!isWhole || this.isViewCleared || (isEmpty(filter) && top == null)) return null;
        return [
            ...(filter ?? []).map(it => describeFilter(it, this.columns)),
            top != null ? `Top ${fmtCount(top)}` : null
        ]
            .filter(Boolean)
            .join(' · ');
    }

    /** The loaded rows through the view, but its columns. A paged grid's rows are as loaded. */
    @computed
    get applied(): ChatDataFrame {
        const {loaded} = this.load;
        if (!loaded || this.isPaged) return loaded;
        const omitted = this.isViewCleared ? ['columns', 'filter', 'top'] : ['columns'];
        return applyDataView(loaded, omit(this.view, omitted));
    }

    /** The rows to show. */
    @computed
    get records(): PlainObject[] {
        const {applied} = this;
        return applied ? toTableRecords(applied.rows, this.columns) : [];
    }

    /** The rows of the result, and what the view's filter and top keep of them. */
    get countText(): string {
        const {load, artifact, applied, view} = this;
        if (!artifact || load.state === 'loading' || !applied) return 'Loading rows…';
        const {totalRows} = artifact;
        if (this.isPaged) {
            return `Browsing ${fmtRows(totalRows)} · Loaded ${fmtCount(applied.rows.length)}`;
        }

        const isCleared = this.isViewCleared,
            hasFilter = !isEmpty(view.filter) && !isCleared,
            hasTop = view.top != null && !isCleared,
            shown = applied.rows.length;
        if (hasTop) {
            // Rows that pass the filter, before the top. A top the source applied had no filter.
            const matching = applied.totalRows,
                of = hasFilter
                    ? `${fmtCount(matching)} matching ${matching === 1 ? 'row' : 'rows'}`
                    : fmtRows(totalRows);
            return `${this.getTopText()} of ${of}`;
        }
        return hasFilter ? `${fmtCount(shown)} of ${fmtRows(totalRows)}` : fmtRows(shown);
    }

    /** For a paged grid that loaded all it may, why it stops. Else null. */
    get limitText(): string {
        const {load, artifact, isPaged} = this;
        if (!isPaged || !load.loaded || load.canLoadNext) return null;
        const loaded = load.loaded.rows.length;
        if (loaded >= artifact.totalRows) return null;
        return (
            `Loaded the first ${fmtCount(loaded)} of ${fmtCount(artifact.totalRows)}. ` +
            'Narrow the result to see more.'
        );
    }

    /** The grid's sort, as text, naming each sorter. */
    @computed
    get sortText(): string {
        const {gridModel} = this,
            parts = (gridModel?.sortBy ?? []).flatMap(sorter => {
                const column = gridModel.getColumn(sorter.colId);
                if (!column) return [];
                return `${column.headerName}, ${sorter.sort === 'desc' ? 'descending' : 'ascending'}`;
            });
        return isEmpty(parts) ? null : `Sorted by ${parts.join(', then ')}`;
    }

    get nextPageSize(): number {
        const loaded = this.load.loaded?.rows.length ?? 0,
            cap = Math.min(CHAT_UI_GRID_DEFAULTS.maxRows, this.artifact?.totalRows ?? 0);
        return Math.min(CHAT_UI_GRID_DEFAULTS.pageSize, cap - loaded);
    }

    override onLinked() {
        const {registry, artifactId} = this.request,
            {maxRows, pageSize} = CHAT_UI_GRID_DEFAULTS;
        this.load.configure({
            registry,
            artifactId: registry ? artifactId : null,
            consumer: 'fullGrid',
            maxRows,
            pageSize,
            view: this.request.view,
            isComplete: true,
            isStreaming: false
        });

        this.addReaction(
            {
                // A new plan, as for a changed artifact, needs a new grid in its sort.
                track: () => [this.artifact, this.load.plan],
                run: () => this.createGridModel(),
                fireImmediately: true
            },
            {
                track: () => this.records,
                run: records => this.gridModel?.loadData(records)
            },
            {
                track: () => this.gridModel?.sortBy,
                run: () => this.onGridSort()
            }
        );
    }

    override afterLinked() {
        this.load.noteMounted();
    }

    @action
    clearView() {
        this.isViewCleared = true;
    }

    /** Load the next page of a paged grid. */
    async loadNextAsync() {
        try {
            await this.load.loadNextAsync().linkTo(this.loadNextTask);
        } catch (e) {
            XH.handleException(e, {title: 'Rows unavailable'});
        }
    }

    /** Export the grid's rows, which are the whole result for a grid that does not page. */
    async exportAsync() {
        const {gridModel} = this;
        try {
            await gridModel.exportAsync().linkTo(this.exportTask);
        } catch (e) {
            XH.handleException(e, {title: 'Export failed'});
        }
    }

    //------------------
    // Implementation
    //------------------
    @action
    private createGridModel() {
        XH.safeDestroy(this.gridModel);
        this.gridModel = null;

        // Wait for the plan, which says whether the grid pages.
        const {artifact, columns, isPaged, request} = this;
        if (!artifact || !this.load.plan) return;

        const visibleCount = getViewColumns(artifact.columns, this.view).length,
            visibleKeys = columns.slice(0, visibleCount).map(it => it.key),
            {fullGridConfig} = CHAT_UI_GRID_DEFAULTS,
            appConfig =
                (isFunction(fullGridConfig)
                    ? fullGridConfig({request, artifact, plan: this.load.plan})
                    : fullGridConfig) ?? {};
        this.gridModel = new GridModel({
            colChooserModel: true,
            enableExport: true,
            // An empty result must say so, as nothing else in the chat would.
            emptyText: 'No rows.',
            // Columns have no set widths, so the grid sizes them to their content as rows arrive.
            // Only the rows on screen, as sizing every row of a large result takes seconds.
            autosizeOptions: {mode: 'managed', renderedRowsOnly: true},
            // No export in the menu, as a paged grid's export would skip the pages not loaded.
            contextMenu: ['copyCell', '-', 'colChooser', 'autosizeColumns'],
            ...appConfig,
            exportOptions: {filename: request.title || 'Chat data', ...appConfig.exportOptions},
            // The load rule owns these, so the app's config cannot change them.
            xhImpl: true,
            store: {idSpec: CHAT_DATA_ROW_ID, fields: toGridFieldSpecs(columns)},
            columns: toGridColumnSpecs(columns, visibleKeys).map(it =>
                // A source sorts by value only.
                isPaged ? {...it, absSort: false} : it
            ),
            sortBy: this.getSorter(),
            externalSort: isPaged,
            ...(isPaged ? {enableExport: false} : {})
        });
        this.gridModel.loadData(this.records);
    }

    // "Top 20 by P&L", or "First 20" for a top in the result's own order.
    private getTopText(): string {
        const {top, sortBy} = this.view,
            name = sortBy?.split('|')[0],
            label = name ? (this.columns.find(it => it.name === name)?.label ?? name) : null;
        return label ? `Top ${fmtCount(top)} by ${label}` : `First ${fmtCount(top)}`;
    }

    // The load's sort, as the grid's sort - so that the user can change it.
    private getSorter(): GridSorterSpec {
        const sortBy = this.isPaged ? this.load.sortBy[0] : this.view.sortBy;
        if (!sortBy) return null;
        const [name, dir] = sortBy.split('|'),
            column = this.columns.find(it => it.name === name);
        return column ? {colId: column.key, sort: dir === 'desc' ? 'desc' : 'asc'} : null;
    }

    // A header sort of a paged grid loads again from the first row, in the new sort.
    private onGridSort() {
        const {gridModel, isPaged, load} = this;
        if (!isPaged || !gridModel) return;
        const byKey = keyBy(this.columns, 'key'),
            sortBy = gridModel.sortBy
                .filter(it => byKey[it.colId])
                .map(it => `${byKey[it.colId].name}|${it.sort}`);
        if (isEqual(sortBy, load.sortBy)) return;
        gridModel.clearSelection();
        load.setSortBy(sortBy);
    }
}

const FILTER_OPS: Record<string, string> = {
    eq: '=',
    neq: '≠',
    gt: '>',
    gte: '≥',
    lt: '<',
    lte: '≤'
};

function describeFilter(filter: ChatDataFilter, columns: ChatUiTableColumn[]): string {
    const {field, op, value} = filter,
        label = columns.find(it => it.name === field)?.label ?? genDisplayName(field),
        text = (v: unknown) => (isString(v) ? v : String(v));
    switch (op) {
        case 'notNull':
            return `${label} is not empty`;
        case 'in':
            return `${label} in ${(value as unknown[]).map(text).join(', ')}`;
        default:
            if (value == null) return `${label} ${op === 'eq' ? 'is empty' : 'is not empty'}`;
            return `${label} ${FILTER_OPS[op]} ${text(value)}`;
    }
}
