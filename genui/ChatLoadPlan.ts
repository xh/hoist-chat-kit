import {fmtNumber} from '@xh/hoist/format';
import {isEmpty} from 'lodash';
import type {ChatArtifact, ChatDataSource} from './ChatArtifactRegistry';
import type {ChatDataView} from './ChatDataView';
import {normalizeSortBy} from '../impl/DataSortUtils';

/**
 * What shows a result by reference: the grid's card in a reply, the open full grid, or a chart,
 * in its card or expanded.
 */
export type ChatDataConsumer = 'previewGrid' | 'fullGrid' | 'chart';

/**
 * What the data source can do: `none` if there is no source, `plain` if it loads rows but cannot
 * sort, or `sorts` if it honors `ChatDataLoadSpec.sortBy`.
 */
export type ChatDataSourceKind = 'none' | 'plain' | 'sorts';

/** What a data source can do, for {@link planLoad}. Null for no source. */
export function getDataSourceKind(dataSource: ChatDataSource): ChatDataSourceKind {
    if (!dataSource) return 'none';
    return dataSource.sorts === true ? 'sorts' : 'plain';
}

/**
 * How a consumer loads a result:
 *
 *  - `inline` - the artifact's inline rows cover the result. The view runs in the browser.
 *  - `preview` - the first rows, in the view's sort if it has one. Nothing is left to run.
 *  - `complete` - every row, in one request. The view runs in the browser.
 *  - `top` - the view's top rows, in its sort if it has one. They are a complete result.
 *  - `paged` - pages in a sort the source applies.
 *  - `refused` - no rows. The plan's `reason` says why.
 */
export type ChatLoadPlanType = 'inline' | 'preview' | 'complete' | 'top' | 'paged' | 'refused';

/**
 * Why a plan is `refused`, as a code, so that a component can word its own message. The plan's
 * `reason` holds the kit's own words.
 *
 *  - `tooLarge` - the result has more rows than the consumer loads, and the view takes none of
 *    the ways past the limit: a chart with no top, or a full grid with a source that cannot sort.
 *  - `unavailable` - there is no data source, and the rows past the inline ones cannot load. Also
 *    set on a grid card's preview of the inline rows, whose `reason` says only those show.
 *  - `filterTooLarge` - the view has a filter, which needs the whole result, and the result is
 *    over the limit.
 *  - `topTooLarge` - the view's top is over the limit.
 *  - `cannotSort` - the view sorts a result over the limit, and the source cannot sort.
 *  - `invalidView` - the view names a column the result does not have, or does not fit it. Set by
 *    `ChatDataLoadModel`, which checks the view before it plans.
 */
export type ChatLoadReasonCode =
    'tooLarge' | 'unavailable' | 'filterTooLarge' | 'topTooLarge' | 'cannotSort' | 'invalidView';

/** Options for {@link planLoad}. */
export interface ChatLoadPlanOptions {
    /** What the data source can do. */
    source: ChatDataSourceKind;

    /** Most rows the consumer loads. */
    maxRows: number;

    /** What shows the result. */
    consumer: ChatDataConsumer;

    /** Rows in a grid card's preview. Default 8. */
    previewRows?: number;

    /** Rows in a page of a paged grid. Default 1,000. */
    pageSize?: number;
}

/**
 * The rows a consumer requests for a result, and where its view runs - see {@link planLoad}.
 * Request the rows with a lease from the {@link ChatArtifactRegistry}.
 */
export interface ChatLoadPlan {
    type: ChatLoadPlanType;

    /** Index of the first row to request. */
    offset: number;

    /** Number of rows to request. For a `paged` plan, the first page. Zero if `refused`. */
    limit: number;

    /** Sorter strings for the request, as `field|desc`. Empty for the result's own order. */
    sortBy: string[];

    /** True if the consumer applies the view's filter, sort and top to the rows in the browser. */
    appliesView: boolean;

    /**
     * Why the plan is `refused`, written for the user, with the row count. For a preview of the
     * inline rows of a result whose other rows cannot load, says so. Else null.
     */
    reason: string;

    /** The code of `reason`, for a component that words its own message. Null with no reason. */
    reasonCode: ChatLoadReasonCode;
}

/**
 * Plan how a consumer loads a result for a view. A pure function, and the guard that a component
 * shows an exact result or says plainly that it cannot.
 *
 * Small results load whole and the view runs in the browser. A large result takes a sort the
 * source applies, a top, or both, and never a filter. A grid card previews its first rows.
 *
 * @param view - the view the model wrote. Null for none.
 * @param artifact - the result.
 * @param opts - what the source can do, and the consumer and its row limit.
 */
export function planLoad(
    view: ChatDataView,
    artifact: ChatArtifact,
    opts: ChatLoadPlanOptions
): ChatLoadPlan {
    const {source, maxRows, consumer, previewRows = 8, pageSize = 1_000} = opts,
        totalRows = artifact.totalRows,
        inlineRows = Math.min(artifact.rows?.length ?? 0, totalRows),
        hasFilter = !isEmpty(view?.filter),
        sortBy = normalizeSortBy(view?.sortBy),
        hasSort = !isEmpty(sortBy),
        top = view?.top ?? null,
        hasTop = top != null,
        isPreview = consumer === 'previewGrid',
        isChart = consumer === 'chart',
        limitText = `${isChart ? 'charts plot' : 'tables load'} up to ${fmtCount(maxRows)}`,
        tooLarge = `This result has ${fmtCount(totalRows)} rows, and ${limitText}.`;

    // 1. Every row is inline. A chart still keeps to its limit, by the row count and top only.
    if (inlineRows === totalRows) {
        if (!isChart || totalRows <= maxRows || (hasTop && top <= maxRows)) {
            return plan('inline', totalRows, [], true);
        }
        return refused(tooLarge, 'tooLarge');
    }

    // 2. A top within the limit, in a sort the source applies, or in the result's own order.
    if (hasTop && top <= maxRows && !hasFilter) {
        const isReachable = hasSort ? source === 'sorts' : source !== 'none' || top <= inlineRows;
        if (isReachable) {
            const rows = Math.min(top, totalRows);
            return isPreview
                ? plan('preview', Math.min(previewRows, rows), sortBy, false)
                : plan('top', rows, sortBy, false);
        }
    }

    // 3 and 4. Only the inline rows can show, and only with no view.
    if (source === 'none') {
        const unavailable = inlineRows
            ? `This result has ${fmtCount(totalRows)} rows, and only the first ` +
              `${fmtCount(inlineRows)} are available.`
            : `This result has ${fmtCount(totalRows)} rows, and none are available.`;
        if (isPreview && inlineRows && !hasFilter && !hasSort && !hasTop) {
            const note =
                `Only the first ${fmtCount(inlineRows)} of ${fmtCount(totalRows)} rows ` +
                'are available.';
            return plan(
                'preview',
                Math.min(previewRows, inlineRows),
                [],
                false,
                note,
                'unavailable'
            );
        }
        return refused(unavailable, 'unavailable');
    }

    // 5 to 7. Within the limit. A card previews what it can, else loads the whole result.
    if (totalRows <= maxRows) {
        const canPreview = !hasFilter && (!hasSort || source === 'sorts');
        return isPreview && canPreview
            ? plan('preview', Math.min(previewRows, totalRows), sortBy, false)
            : plan('complete', totalRows, [], true);
    }

    // 8. Over the limit. A filter, or a top over the limit, needs more rows than load.
    if (hasFilter) {
        return refused(
            `This result has ${fmtCount(totalRows)} rows. A filter needs the whole result, ` +
                `and ${limitText}.`,
            'filterTooLarge'
        );
    }
    if (hasTop && top > maxRows) {
        return refused(`${tooLarge} A top of ${fmtCount(top)} is over that limit.`, 'topTooLarge');
    }

    // 9. Over the limit, with a sort the source cannot apply.
    if (hasSort && source === 'plain') {
        return refused(`${tooLarge} Its source cannot sort it.`, 'cannotSort');
    }

    // 10. Over the limit. A card previews, and a full grid pages from a source that sorts.
    if (isPreview) return plan('preview', Math.min(previewRows, totalRows), sortBy, false);
    if (consumer === 'fullGrid' && source === 'sorts') {
        return plan('paged', Math.min(pageSize, totalRows), sortBy, false);
    }
    return refused(tooLarge, 'tooLarge');
}

/** Options for {@link describeArtifact}. */
export interface ChatArtifactDescribeOptions {
    /** The chat's data source. Default none. */
    dataSource?: ChatDataSource;

    /** Most rows the component that shows the result loads, such as the grid's 50,000. */
    maxRows: number;

    /** What shows the result. Default `fullGrid`. */
    consumer?: ChatDataConsumer;
}

/**
 * The line a client tool returns to the model for an artifact: its id, row count and columns, and
 * the views it allows, by {@link planLoad}. For example: "Artifact 'positions-1': 85,000 rows.
 * Columns: symbol (string), pnl (number). Views: sort, and top up to 50,000. No filter."
 *
 * For a chart over its limit with every row inline, it errs toward "No filter", though a filter
 * with a top within the limit would load.
 */
export function describeArtifact(
    artifact: ChatArtifact,
    opts: ChatArtifactDescribeOptions
): string {
    const {totalRows, columns} = artifact,
        cols = columns.map(it => `${it.name} (${it.type})`).join(', ');
    return (
        `Artifact '${artifact.id}': ${fmtCount(totalRows)} rows. Columns: ${cols}. ` +
        describeViews(artifact, opts)
    );
}

//------------------
// Implementation
//------------------
function describeViews(artifact: ChatArtifact, opts: ChatArtifactDescribeOptions): string {
    const {dataSource = null, maxRows, consumer = 'fullGrid'} = opts,
        source = getDataSourceKind(dataSource),
        planFor = (view: ChatDataView) => planLoad(view, artifact, {source, maxRows, consumer}),
        canShow = (view: ChatDataView) => planFor(view).type !== 'refused',
        plain = planFor({}),
        field = artifact.columns[0]?.name;

    // Probe each part of a view, so that the line always agrees with the rule.
    // A sort probes with a top, as a chart over its limit takes a sort only under one.
    const top = Math.min(maxRows, artifact.totalRows),
        canFilter = field && canShow({filter: [{field, op: 'notNull'}]}),
        canSort = field && canShow({sortBy: field, top}),
        canTop = canShow({top}),
        limit = fmtCount(maxRows);

    if (canFilter && canSort) return 'Views: any.';
    if (canSort && canTop) return `Views: sort, and top up to ${limit}. No filter.`;
    if (canTop) return `Views: top up to ${limit}, in the result's own order. No sort or filter.`;
    return plain.reason ? `Views: none. ${plain.reason}` : 'Views: none.';
}

function plan(
    type: ChatLoadPlanType,
    limit: number,
    sortBy: string[],
    appliesView: boolean,
    reason: string = null,
    reasonCode: ChatLoadReasonCode = null
): ChatLoadPlan {
    return {type, offset: 0, limit, sortBy, appliesView, reason, reasonCode};
}

function refused(reason: string, reasonCode: ChatLoadReasonCode): ChatLoadPlan {
    return plan('refused', 0, [], false, reason, reasonCode);
}

function fmtCount(count: number): string {
    return fmtNumber(count, {precision: 0, asHtml: true}) as string;
}
