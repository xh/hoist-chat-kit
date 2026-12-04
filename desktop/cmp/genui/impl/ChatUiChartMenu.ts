import type {ChartExportType, ChartModel} from '@xh/hoist/cmp/chart';
import {hoistCmp, type HoistProps, type MenuItemLike} from '@xh/hoist/core';
import {menuButton} from '@xh/hoist/cmp/button';
import {Icon} from '@xh/hoist/icon';

/**
 * A chart model with public methods to copy and download its chart, such as Hoist's
 * `TimeSeriesChartModel`.
 * @internal
 */
export interface ChatUiExportableChart {
    copyToClipboardAsync(): Promise<void>;
    localExportAsync(filename: string, type?: ChartExportType): Promise<void>;
}

interface ChartMenuButtonProps extends HoistProps {
    /** The chart to copy and download, through its Highcharts chart. */
    chartModel?: ChartModel;

    /** The chart to copy and download, through its own methods. Takes the place of `chartModel`. */
    exportModel?: ChatUiExportableChart;

    /**
     * Name of a downloaded file, without its extension, for `exportModel`, such as the card's
     * title. Characters that a file system refuses become hyphens. Default Hoist's name.
     */
    filename?: string;

    /** Opens the chart in the side panel, for the Expand item of a card's menu. */
    onExpand?: () => void;
}

/**
 * The options menu of a chart: Copy Image, Download PNG and Download CSV - the accessible
 * fallback for the chart's data - then Expand, on a card. Each item acts on the chart once it has
 * drawn: through the methods of `exportModel`, or through the Highcharts chart of `chartModel`,
 * as Hoist's own chart menu does.
 * @internal
 */
export const chartMenuButton = hoistCmp.factory<ChartMenuButtonProps>({
    displayName: 'ChatUiChartMenuButton',
    model: false,

    render({chartModel, exportModel, filename, onExpand}) {
        const menuItems: MenuItemLike[] = exportModel
            ? getExportItems(exportModel, filename)
            : getChartItems(chartModel);
        if (onExpand) {
            menuItems.push('-', {text: 'Expand', icon: Icon.openExternal(), actionFn: onExpand});
        }

        return menuButton({
            className: 'xh-chat-ui-frame__button',
            icon: Icon.ellipsisHorizontal(),
            tooltip: 'Options',
            'aria-label': 'Chart options',
            menuItems,
            menuPosition: 'bottom-right'
        });
    }
});

//------------------
// Implementation
//------------------
function getExportItems(model: ChatUiExportableChart, filename: string): MenuItemLike[] {
    const name = toFileName(filename);
    return [
        {
            text: 'Copy Image',
            icon: Icon.copy(),
            actionFn: () => model.copyToClipboardAsync()
        },
        {
            text: 'Download PNG',
            icon: Icon.fileImage(),
            actionFn: () => model.localExportAsync(name, 'png')
        },
        {
            text: 'Download CSV',
            icon: Icon.fileCsv(),
            actionFn: () => model.localExportAsync(name, 'csv')
        }
    ];
}

function getChartItems(chartModel: ChartModel): MenuItemLike[] {
    return [
        {
            text: 'Copy Image',
            icon: Icon.copy(),
            prepareFn: it => (it.disabled = !chartModel?.highchart?.copyToClipboardAsync),
            actionFn: () => chartModel.highchart.copyToClipboardAsync()
        },
        {
            text: 'Download PNG',
            icon: Icon.fileImage(),
            prepareFn: it => (it.disabled = !chartModel?.highchart?.exportChartLocal),
            actionFn: () => chartModel.highchart.exportChartLocal()
        },
        {
            text: 'Download CSV',
            icon: Icon.fileCsv(),
            prepareFn: it => (it.disabled = !chartModel?.highchart?.downloadCSV),
            actionFn: () => chartModel.highchart.downloadCSV()
        }
    ];
}

// A file name from a title, as Hoist makes one from a chart's title: each run of characters that
// a file system refuses becomes a hyphen. Null for none, for Hoist's default.
function toFileName(title: string): string {
    return title?.replace(/[\\/:*?"<>|]+/g, '-').trim() || null;
}
