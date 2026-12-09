import {fmtCount} from './ChatUiTableData';

/**
 * The views a table by reference takes over its row limit, for its description, so that the rule
 * reaches the model with the prompt and the catalog's export. Mirrors `planLoad()`.
 * @internal
 */
export function gridViewRule(maxRows: number, sourceSorts: boolean): string {
    const over = `A result of more than ${fmtCount(maxRows)} rows`,
        limit = fmtCount(maxRows);
    return sourceSorts
        ? `${over} takes a sort, a top of up to ${limit}, or both. It takes no filter.`
        : `${over} takes only a top of up to ${limit}, in its own order. It takes no sort or ` +
              'filter.';
}

/**
 * The views a chart by reference takes over its row limit, for its description. Unlike a table,
 * a chart over its limit always needs a top. Mirrors `planLoad()`.
 * @internal
 */
export function chartViewRule(maxRows: number, sourceSorts: boolean): string {
    const over = `A result of more than ${fmtCount(maxRows)} rows`,
        limit = fmtCount(maxRows);
    return sourceSorts
        ? `${over} needs a top of up to ${limit}, and may take a sort. It takes no filter.`
        : `${over} needs a top of up to ${limit}, in its own order. It takes no sort or filter.`;
}

/**
 * The rule for a chart that takes no top, such as a time series chart: over its row limit, a
 * result by reference cannot show.
 * @internal
 */
export function wholeChartRule(maxRows: number): string {
    return `A result by reference of more than ${fmtCount(maxRows)} rows cannot be charted.`;
}
