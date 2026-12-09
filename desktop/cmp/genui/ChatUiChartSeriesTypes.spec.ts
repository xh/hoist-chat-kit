import {installHighcharts} from '@xh/hoist/kit/highcharts';
import {describe, expect, it} from 'vitest';
import {chatUiCategoryChartSpec} from './ChatUiCategoryChart';
import {chatUiXYChartSpec} from './ChatUiXYChart';

/**
 * Series types that need a Highcharts module. Without `highcharts-more`, a bubble or a waterfall
 * shows Hoist's error placeholder, so a spec offers the model only the types the page can draw.
 * With no Highcharts at all, as in a build script or a catalog export, it cannot tell, and offers
 * every type, so that the export matches a browser with every module. An app's `seriesTypes`
 * option wins over the check.
 *
 * The tests run in order: the first runs before any Highcharts is installed in this file.
 */
describe('chart series types that need a Highcharts module', () => {
    it('offers every type where no Highcharts is installed', () => {
        expect(xyTypes(chatUiXYChartSpec())).toContain('bubble');
        expect(chatUiXYChartSpec().description).toContain('`bubble`');

        const category = chatUiCategoryChartSpec();
        expect(categoryTypes(category)).toContain('waterfall');
        expect(categorySeriesTypes(category)).toContain('waterfall');
        expect(category.description).toContain('waterfall');
    });

    it('offers every type where Highcharts has the module', () => {
        installFakeHighcharts(true);
        expect(xyTypes(chatUiXYChartSpec())).toContain('bubble');
        expect(categoryTypes(chatUiCategoryChartSpec())).toContain('waterfall');
    });

    it('drops a type where Highcharts lacks the module', () => {
        installFakeHighcharts(false);

        const xy = chatUiXYChartSpec();
        expect(xyTypes(xy)).toEqual(['scatter', 'line', 'spline']);
        expect(xy.description).not.toContain('bubble');

        const category = chatUiCategoryChartSpec();
        expect(categoryTypes(category)).not.toContain('waterfall');
        expect(categoryTypes(category)).toContain('pie');
        expect(categorySeriesTypes(category)).not.toContain('waterfall');
        expect(category.description).not.toContain('waterfall');
        expect(JSON.stringify(category.props)).not.toContain('waterfall');
    });

    it('takes the seriesTypes option over the check', () => {
        installFakeHighcharts(false);
        expect(xyTypes(chatUiXYChartSpec({seriesTypes: ['scatter', 'bubble']}))).toEqual([
            'scatter',
            'bubble'
        ]);
        const category = chatUiCategoryChartSpec({seriesTypes: ['column', 'line', 'waterfall']});
        expect(categorySeriesTypes(category)).toEqual(['column', 'line', 'waterfall']);
        expect(categoryTypes(category)).toEqual(['column', 'bar', 'line', 'pie', 'waterfall']);

        installFakeHighcharts(true);
        expect(xyTypes(chatUiXYChartSpec({seriesTypes: ['scatter']}))).toEqual(['scatter']);
    });

    it('throws for a seriesTypes option that allows no type, as a setup error', () => {
        expect(() => chatUiXYChartSpec({seriesTypes: []})).toThrow(
            'chatUiXYChartSpec: seriesTypes must list at least one of scatter, bubble, line, spline.'
        );
        expect(() => chatUiCategoryChartSpec({seriesTypes: []})).toThrow(
            'chatUiCategoryChartSpec: seriesTypes must list at least one of column, line, ' +
                'spline, area, areaspline, waterfall.'
        );
    });
});

//------------------
// Helpers
//------------------
function installFakeHighcharts(withMore: boolean) {
    const seriesTypes: Record<string, object> = {};
    ['line', 'spline', 'area', 'areaspline', 'column', 'bar', 'pie', 'scatter'].forEach(
        it => (seriesTypes[it] = {})
    );
    if (withMore) ['bubble', 'waterfall', 'arearange'].forEach(it => (seriesTypes[it] = {}));
    installHighcharts({version: '12.4.0', setOptions: () => {}, seriesTypes});
}

function xyTypes(spec: ReturnType<typeof chatUiXYChartSpec>): string[] {
    return spec.props.properties.series.items.anyOf[1].properties.type.enum;
}

function categoryTypes(spec: ReturnType<typeof chatUiCategoryChartSpec>): string[] {
    return spec.props.properties.type.enum;
}

function categorySeriesTypes(spec: ReturnType<typeof chatUiCategoryChartSpec>): string[] {
    return spec.props.properties.series.items.anyOf[1].properties.type.enum;
}
