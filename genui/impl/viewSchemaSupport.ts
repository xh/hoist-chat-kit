import type {PlainObject} from '@xh/hoist/core';
import {isPlainObject} from 'lodash';

// Helpers for the view props of a component - see `chatDataViewProperties()`.

/**
 * Record the property schemas that `chatDataViewProperties()` or `chatChartViewProperties()`
 * returned, so the catalog can tell a view prop from a component's own prop of the same name.
 * @returns the properties, as given.
 * @internal
 */
export function registerViewSchemas(properties: PlainObject): PlainObject {
    Object.values(properties).forEach(it => {
        if (isPlainObject(it)) VIEW_SCHEMAS.add(it);
    });
    return properties;
}

/**
 * True if a property schema is one that `chatDataViewProperties()` or `chatChartViewProperties()`
 * returned. A copy of one is not.
 * @internal
 */
export function isViewSchema(schema: unknown): boolean {
    return isPlainObject(schema) && VIEW_SCHEMAS.has(schema as object);
}

//------------------
// Implementation
//------------------
const VIEW_SCHEMAS = new WeakSet<object>();
