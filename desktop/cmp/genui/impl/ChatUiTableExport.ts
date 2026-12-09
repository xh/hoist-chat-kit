import {omit} from 'lodash';
import {GridModel} from '@xh/hoist/cmp/grid';
import {XH} from '@xh/hoist/core';
import {throwIf} from '@xh/hoist/utils/js';
import {
    applyDataView,
    CHAT_DATA_ROW_ID,
    type ChatArtifactRegistry,
    type ChatDataView,
    type ChatLoadPlan,
    getDataSourceKind,
    planLoad
} from '../../../../genui';
import {CHAT_UI_GRID_DEFAULTS} from './ChatUiDefaults';
import {
    getViewColumns,
    toGridColumnSpecs,
    toGridFieldSpecs,
    toTableColumns,
    toTableRecords
} from './ChatUiTableData';

/**
 * The full grid's plan for a result, with the limits of `ChatUiGrid.defaults`. Null for an
 * artifact the registry does not hold.
 * @internal
 */
export function planFullGrid(
    registry: ChatArtifactRegistry,
    artifactId: string,
    view: ChatDataView
): ChatLoadPlan {
    const artifact = registry?.get(artifactId);
    if (!artifact) return null;
    const {maxRows, pageSize} = CHAT_UI_GRID_DEFAULTS;
    return planLoad(view, artifact, {
        source: getDataSourceKind(registry.dataSource),
        maxRows,
        pageSize,
        consumer: 'fullGrid'
    });
}

/**
 * True if the full grid's plan holds the whole result, so that an export of it is whole.
 * @internal
 */
export function canExportPlan(plan: ChatLoadPlan): boolean {
    return plan?.type === 'inline' || plan?.type === 'complete' || plan?.type === 'top';
}

/**
 * Export every row of a result, as its view shows them, with Hoist's grid export - without a grid
 * on the page. Loads the rows the full grid's plan names, and releases them once exported.
 * @internal
 */
export async function exportResultAsync(spec: {
    registry: ChatArtifactRegistry;
    artifactId: string;
    view: ChatDataView;
    title: string;
}): Promise<void> {
    const {registry, artifactId, view, title} = spec,
        artifact = registry.get(artifactId),
        plan = planFullGrid(registry, artifactId, view);
    throwIf(!canExportPlan(plan), 'This result is too large to export whole.');

    const lease = registry.lease({
        artifactId,
        columns: artifact.columns.map(it => it.name),
        offset: plan.offset,
        limit: plan.limit,
        sortBy: plan.sortBy
    });
    let gridModel: GridModel = null;
    try {
        const frame = await lease.whenReadyAsync(),
            applied = applyDataView(frame, omit(view ?? {}, 'columns')),
            columns = toTableColumns(getViewColumns(applied.columns, view));
        gridModel = new GridModel({
            xhImpl: true,
            store: {idSpec: CHAT_DATA_ROW_ID, fields: toGridFieldSpecs(columns)},
            columns: toGridColumnSpecs(columns),
            enableExport: true
        });
        gridModel.loadData(toTableRecords(applied.rows, columns));
        await gridModel.exportAsync({filename: title || 'Chat data'});
    } finally {
        lease.destroy();
        XH.safeDestroy(gridModel);
    }
}
