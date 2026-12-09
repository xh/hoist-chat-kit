/**
 * What a table or chart by reference shows when no artifact backs it: the reply named an id the
 * chat does not hold, or the app resolved the reference to nothing. It says neither that the data
 * once existed nor that it never did, as the kit cannot tell which.
 * @internal
 */
export function getMissingDataText(noun: 'table' | 'chart'): string {
    return `The data for this ${noun} is not available.`;
}
