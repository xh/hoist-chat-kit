import type {ReactNode} from 'react';
import {categoryChart, CategoryChartModel, type CategoryChartType} from '@xh/hoist/cmp/chart';
import {creates, hoistCmp, type HoistProps, type PlainObject} from '@xh/hoist/core';
import {segmentedControl} from '@xh/hoist/desktop/cmp/input';
import type {PanelProps} from '@xh/hoist/desktop/cmp/panel';
import {action, computed, observable} from '@xh/hoist/mobx';
import type {ChatCategoryChartRequest} from '../../../core';
import type {ChatDataColumn, ChatDataFrame} from '../../../genui';
import {
    type ChatUiCategoryStacking,
    findCategoryDataProblems,
    findCategoryRowProblems,
    getCategoryChartNoun,
    getCategoryChartType,
    getCategoryKitDefaults,
    getCategoryStoreTypes,
    getCategoryTypeOptions,
    toCategoryChartSpec,
    toStacking
} from './impl/ChatUiCategoryData';
import {filterChartFrame, toChartStoreConfig} from './impl/ChatUiChartRows';
import {resolveSwitch} from './impl/ChatUiChartConfig';
import {chartViewPanel, ChatUiChartViewModel} from './impl/ChatUiExpandedChart';
import type {ChatUiCategoryChartSpecProps} from './ChatUiCategoryChart';
import './ChatUiChartView.scss';

/** Props for {@link ChatUiCategoryChartView}. */
export interface ChatUiCategoryChartViewProps extends HoistProps {
    /** The chart to show: the artifact, its registry and the card's props. */
    request: ChatCategoryChartRequest;

    /** Toolbar items before the type switch. */
    tbarItems?: ReactNode[];

    /** Props for the view's Hoist `Panel`, such as its title, icon and header items. */
    panelProps?: Omit<PanelProps, 'tbar' | 'item' | 'items' | 'mask'>;
}

/**
 * The expanded tier of a category chart card: a Hoist category chart of the whole artifact. By
 * default it shows a switch for the chart types that fit its series, and one for the stacking
 * where more than one series can stack. The model's props and the app's defaults can hide each.
 * The type and stacking start from the card's, and go back to it as the user
 * changes them. The chat's side panel shows it for a category chart request, and a dialog shows it
 * where the chat has no side panel.
 */
export const [ChatUiCategoryChartView, chatUiCategoryChartView] =
    hoistCmp.withFactory<ChatUiCategoryChartViewProps>({
        displayName: 'ChatUiCategoryChartView',
        // Its own model, kept out of context, so that it needs no model above it.
        model: creates(() => new ChatUiCategoryChartViewLocalModel(), {publishMode: 'none'}),
        className: 'xh-chat-ui-category-chart-view xh-chat-ui-chart-view',

        render({model, className, tbarItems = [], panelProps}) {
            const impl = model as ChatUiCategoryChartViewLocalModel,
                {chartModel} = impl;

            return chartViewPanel(impl, {
                className,
                panelProps,
                tbarItems: [
                    ...tbarItems,
                    impl.showTypeSwitch
                        ? segmentedControl({
                              value: impl.type,
                              onChange: v => impl.setType(v),
                              options: impl.typeOptions.map(it => ({
                                  value: it,
                                  label: TYPE_LABELS[it]
                              })),
                              domAttrs: {'aria-label': 'Chart type'}
                          })
                        : null,
                    impl.canStack && impl.showStackingSwitch
                        ? segmentedControl({
                              className: 'xh-chat-ui-chart-view__stacking',
                              value: impl.stacking ?? NO_STACKING,
                              onChange: v => impl.setStacking(v === NO_STACKING ? null : v),
                              options: STACKING_OPTIONS,
                              domAttrs: {'aria-label': 'Stacking'}
                          })
                        : null
                ],
                ariaLabel: impl.ariaLabel,
                renderChart: () => categoryChart({model: chartModel})
            });
        }
    });

//------------------
// Implementation
//------------------
const TYPE_LABELS: Record<CategoryChartType, string> = {
        column: 'Column',
        bar: 'Bar',
        line: 'Line',
        spline: 'Spline',
        area: 'Area',
        areaspline: 'Area spline',
        pie: 'Pie',
        waterfall: 'Waterfall'
    },
    // Types whose series stack.
    STACKING_TYPES: CategoryChartType[] = ['column', 'bar', 'line', 'spline', 'area', 'areaspline'],
    NO_STACKING = 'none',
    STACKING_OPTIONS = [
        {value: NO_STACKING, label: 'Unstacked'},
        {value: 'normal', label: 'Stacked'},
        {value: 'percent', label: '100%'}
    ];

class ChatUiCategoryChartViewLocalModel extends ChatUiChartViewModel<
    CategoryChartModel,
    ChatCategoryChartRequest
> {
    /** The chart type the user picked, from the card's. */
    @observable accessor type: CategoryChartType = 'column';

    /** The stacking the user picked, from the card's. */
    @observable accessor stacking: ChatUiCategoryStacking = null;

    /** The card's props, with the user's type and stacking. */
    @computed
    get props(): Partial<ChatUiCategoryChartSpecProps> {
        const {type, stacking} = this;
        return {...(this.request.props as ChatUiCategoryChartSpecProps), type, stacking};
    }

    /** True to show the chart type switch: the props', else the app's default. */
    get showTypeSwitch(): boolean {
        return resolveSwitch('showTypeSwitch', this.request.props);
    }

    /** True to show the stacking switch: the props', else the app's default. */
    get showStackingSwitch(): boolean {
        return resolveSwitch('showStackingSwitch', this.request.props);
    }

    protected override get chartKind() {
        return 'category' as const;
    }

    protected override get stateProps(): string[] {
        return ['type', 'stacking'];
    }

    /** The chart types that fit the series. */
    get typeOptions(): CategoryChartType[] {
        return getCategoryTypeOptions(this.request.props);
    }

    /** True if the chart has more than one series, of a type that stacks. */
    get canStack(): boolean {
        return STACKING_TYPES.includes(this.type) && this.chartModel?.resolvedSeries.length > 1;
    }

    get ariaLabel(): string {
        const count = this.chartModel?.resolvedSeries.length ?? 0;
        return `${this.request.title ?? 'Chart'}: ${getCategoryChartNoun(this.type)} of ${count} series`;
    }

    @action
    setType(type: CategoryChartType) {
        this.type = type;
    }

    @action
    setStacking(stacking: ChatUiCategoryStacking) {
        this.stacking = stacking;
    }

    override onLinked() {
        const {props} = this.request;
        this.setType(getCategoryChartType(props) ?? 'column');
        this.setStacking(toStacking(props.stacking));

        super.onLinked();
        this.addReaction({
            track: () => [this.type, this.stacking] as const,
            run: ([type, stacking]) => {
                const rows = this.frame ? filterChartFrame(this.frame, this.props) : null;
                this.chartModel?.setSpec(this.toSpec(rows));
                this.request.onStateChange?.({type, stacking});
            }
        });
    }

    //------------------
    // Implementation
    //------------------
    protected override findDataProblems(columns: ChatDataColumn[]): string[] {
        return findCategoryDataProblems(this.props, columns);
    }

    // The definition with the app's config under it. The type and the stacking are the user's,
    // from the card's, so they win over the config, also when the stacking is none.
    private toSpec(rows: ChatDataFrame) {
        const spec = toCategoryChartSpec(this.props, {
            frame: rows,
            valueColors: this.valueColors,
            splitLimit: this.splitLimit
        });
        return {...this.withConfig(spec, rows), type: this.type, stacking: this.stacking};
    }

    protected override findRowProblems(frame: ChatDataFrame): string[] {
        return findCategoryRowProblems(this.props, frame);
    }

    protected override getKitDefaults(): PlainObject {
        return getCategoryKitDefaults('expanded');
    }

    protected override createChartModel(rows: ChatDataFrame): CategoryChartModel {
        const {props} = this;
        return new CategoryChartModel({
            ...this.chartConfig.build,
            ...this.toSpec(rows),
            store: toChartStoreConfig(
                rows,
                getCategoryStoreTypes(rows.columns, props.categoryField)
            )
        });
    }
}
