import {isEmpty, isFunction, isNil, isPlainObject, merge, omit, omitBy, pick} from 'lodash';
import type {PlainObject} from '@xh/hoist/core';
import type {ChatUiChartConfig, ChatUiChartTier} from '../Types';
import {CHAT_UI_CHART_DEFAULTS} from './ChatUiDefaults';

// The app's config for the Hoist chart models that the chart components build. See
// `ChatUiChartDefaults.timeSeriesChartConfig`.

/** The kind of a chart over a Hoist store chart model. @internal */
export type ChatUiChartKind = 'timeSeries' | 'category' | 'xy';

/**
 * The app's config for a chart, split by when the Hoist model reads it. `spec` holds the keys of
 * the chart's definition, which every `setSpec()` replaces. `build` holds the keys a model reads
 * once, as it is built, such as `contextMenu` and `onPointClick`.
 * @internal
 */
export interface ChatUiResolvedChartConfig {
    spec: PlainObject;
    build: PlainObject;
}

/**
 * The app's config for a chart: the spec's own, else the app-wide default for its kind.
 * @internal
 */
export function getChartConfigSource(
    kind: ChatUiChartKind,
    config: ChatUiChartConfig<PlainObject>
): ChatUiChartConfig<PlainObject> {
    return config ?? CHAT_UI_CHART_DEFAULTS[CONFIG_KEYS[kind]];
}

/**
 * The app's config for a chart, for the given tier and props: the spec's own, else the app-wide
 * default for its kind. The kit owns the store. Pass the props without their state props, such as
 * a range, so that the user's state never runs the config again.
 * @internal
 */
export function resolveChartConfig(
    kind: ChatUiChartKind,
    config: ChatUiChartConfig<PlainObject>,
    tier: ChatUiChartTier,
    props: PlainObject
): ChatUiResolvedChartConfig {
    const source = getChartConfigSource(kind, config),
        resolved = isFunction(source) ? source({tier, props: props ?? {}}) : source,
        value = isPlainObject(resolved) ? omit(resolved as PlainObject, 'store') : {};
    return {spec: omit(value, BUILD_KEYS), build: pick(value, BUILD_KEYS)};
}

/**
 * A chart definition with the app's config under it, and the kit's own choices under that. The
 * model's props win, then the app's config, then the kit. Highcharts options merge deep, the
 * app's over the kit's.
 * @internal
 */
export function withChartConfig<S>(
    spec: S,
    config: ChatUiResolvedChartConfig,
    kitDefaults: PlainObject = {}
): S {
    const ret: PlainObject = {
            ...kitDefaults,
            ...config.spec,
            ...omitBy(spec as PlainObject, isNil)
        },
        highcharts = merge({}, kitDefaults.highchartsConfig, config.spec.highchartsConfig);
    if (!isEmpty(highcharts)) ret.highchartsConfig = highcharts;
    return ret as S;
}

/**
 * A switch setting: the props', else the app-wide default. A card passes the spec's option in its
 * props, under the model's own value.
 * @internal
 */
export function resolveSwitch(
    key: 'showRebaseSwitch' | 'showTypeSwitch' | 'showStackingSwitch',
    props: PlainObject
): boolean {
    const value = props?.[key];
    return typeof value === 'boolean' ? value : CHAT_UI_CHART_DEFAULTS[key];
}

//------------------
// Implementation
//------------------
const CONFIG_KEYS = {
        timeSeries: 'timeSeriesChartConfig',
        category: 'categoryChartConfig',
        xy: 'xyChartConfig'
    } as const,
    // The keys of a Hoist store chart config that its model reads once, as it is built.
    BUILD_KEYS = [
        'seriesDefaults',
        'persistWith',
        'contextMenu',
        'onPointClick',
        'appData',
        'xhName'
    ];
