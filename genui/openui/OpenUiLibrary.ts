import type {PlainObject} from '@xh/hoist/core';
import {throwIf} from '@xh/hoist/utils/js';
import {ACTION_STEPS, buildSignature, type LibraryJSONSchema} from '@openuidev/lang-core';
import {
    castArray,
    findKey,
    invert,
    isArray,
    isEmpty,
    isFinite,
    isPlainObject,
    isString,
    takeWhile,
    uniq,
    upperFirst,
    without
} from 'lodash';
import {getOwn} from '../../impl/LangUtils';
import {isChatUiActionSchema} from '../ChatUiAction';
import type {ChatUiCatalog} from '../ChatUiCatalog';
import type {ChatUiComponentSpec} from '../ChatUiComponentSpec';
import {isSentToModel} from '../impl/catalogPrompt';
import {getFormatSchemaType} from '../impl/formatSupport';

/** Options for {@link toOpenUiLibrary}. */
export interface OpenUiLibraryOptions {
    /**
     * Catalog name of the component at the root of every program - a container, whose `slots`
     * include `default`, and which is sent to the model.
     */
    root: string;

    /**
     * The OpenUI name of a catalog component. lang-core reads a lowercase call such as `stack()`
     * as a variable reference, so each name must start with an uppercase letter. Default the
     * catalog name with its first letter in uppercase, such as `Stack` for `stack`, and `XYChart`
     * for the kit's `xyChart`. The catalog's
     * `version` does not cover this function, so rebuild a server's catalog export when the names
     * change.
     */
    componentName?: (spec: ChatUiComponentSpec) => string;

    /**
     * More OpenUI names that read as a catalog component, by OpenUI name, such as
     * `{TextContent: 'markdown'}`. For programs written against other names, such as replies
     * stored before a component was renamed. An alias takes the component's arguments in the same
     * order, and goes wherever a slot accepts the component. The prompt and the signatures never
     * show it. An alias may name a component that is not sent to the model. Default none.
     */
    componentAliases?: Record<string, string>;

    /**
     * The components each slot accepts, by catalog name: component, then slot, then the accepted
     * components. Default every component of the catalog, for every slot.
     */
    slotAccepts?: Record<string, Record<string, string[]>>;

    /**
     * True to mark each prop that a component lists in its `stateProps` as `$binding<type>` in
     * its signature, so the model knows it takes a `$variable`. Set by the format when it runs
     * programs with state. Default false.
     */
    bindings?: boolean;

    /**
     * True if programs can call tools, so that a prop which takes a `state` action is offered
     * the `@Run` step. Set by the format from its tool options. Default false.
     */
    toolCalls?: boolean;
}

/** A catalog as an OpenUI library - see {@link toOpenUiLibrary}. */
export interface OpenUiLibrary {
    /**
     * The library's JSON Schema, for the lang-core parser. It holds every component and alias, so
     * it names components that are not sent to the model. Write a prompt from `components`.
     */
    schema: LibraryJSONSchema;

    /** OpenUI name of the root component. */
    root: string;

    /**
     * The prompt signature and description of each component sent to the model, by OpenUI name.
     * The description is the component's own, then a `Props: ` line with the first line of each
     * prop description. That line has a cap on its length, and leaves out the props past it. A
     * slot's type lists only the components sent to the model.
     */
    components: Record<string, {signature: string; description: string}>;

    /**
     * The named types that the signatures use, with the type each name stands for, such as
     * `{NumberFormat: '"number" | "thousands" | ... | {name: string; ...}'}`. A prop typed with
     * `chatUiFormatSchema()` shows `NumberFormat`, `DateFormat`, or `Format` for either type, so
     * that a long union appears once in the prompt. Empty if no signature uses one.
     */
    types: Record<string, string>;

    /**
     * The catalog name of a component, by its OpenUI name or an alias, or null for an unknown
     * name.
     */
    toCatalogName: (openUiName: string) => string;

    /**
     * The OpenUI action steps that some component sent to the model accepts, such as
     * `ToAssistant`. A step that is not here has no prop to go in.
     */
    actionSteps: string[];
}

/**
 * Turn a catalog into an OpenUI library: the JSON Schema that lang-core parses OpenUI Lang
 * against, with a definition per component, and the signature of each component for the prompt.
 * A component that is not sent to the model, as {@link ChatUiComponentSpec.sendToModel} sets,
 * has a definition and goes in slots, as an alias does, but has no signature.
 *
 * Each component takes its `default` slot first, as `children`, as OpenUI's own components do.
 * Its props follow, in the order of its props schema, then its named slots. A prop typed with
 * {@link chatUiActionSchema} takes an OpenUI action expression, such as `@ToAssistant("...")`.
 * With `bindings`, a prop in the component's `stateProps` is typed `$binding<type>`.
 *
 * An action prop is typed by the steps its schema accepts. A prop that takes every step the
 * prompt offers is an `ActionExpression`. Any other lists its steps, such as `@ToAssistant`, so
 * that the model writes no step that the kit would drop.
 *
 * @throws if the root is not in the catalog, has no `default` slot, or is not sent to the model.
 *      Also if an OpenUI name or alias is not valid, is in use, or is a call of OpenUI Lang
 *      itself, such as `Filter`. Also if `slotAccepts` names an unknown slot or component, or a
 *      slot accepts only components that are not sent to the model, or has the name of a prop.
 *      Also if a props schema holds an action below its top level, such as in each row of a
 *      list, as the kit could not check that action.
 */
export function toOpenUiLibrary(catalog: ChatUiCatalog, opts: OpenUiLibraryOptions): OpenUiLibrary {
    const {
            root,
            componentName = toDefaultOpenUiName,
            componentAliases = {},
            slotAccepts = {},
            bindings = false,
            toolCalls = false
        } = opts,
        offeredSteps = getOfferedSteps(bindings, toolCalls),
        specs = catalog.components,
        openUiNames: Record<string, string> = {};

    specs.forEach(spec => {
        const name = componentName(spec);
        throwIf(
            !NAME_RE.test(name ?? ''),
            `OpenUI name '${name}' of catalog component '${spec.name}' must start with an ` +
                'uppercase letter, and hold only letters, digits and _. Map it with componentName.'
        );
        throwIf(
            RESERVED_NAMES.includes(name),
            `OpenUI name '${name}' of catalog component '${spec.name}' is a call of OpenUI Lang ` +
                'itself. Map it to another name with componentName.'
        );
        const other = findKey(openUiNames, it => it === name);
        throwIf(
            other != null || TYPE_NAMES.includes(name),
            `OpenUI name '${name}' of catalog component '${spec.name}' must be unique, and not ` +
                `a type name of the prompt: ${TYPE_NAMES.join(', ')}` +
                (other != null ? ` - catalog component '${other}' maps to it too.` : '.')
        );
        openUiNames[spec.name] = name;
    });
    const names = Object.values(openUiNames),
        hidden = new Set(specs.filter(it => !isSentToModel(it)).map(it => openUiNames[it.name]));

    // The aliases of each OpenUI name.
    const aliases: Record<string, string[]> = {};
    Object.entries(componentAliases).forEach(([alias, target]) => {
        throwIf(
            !NAME_RE.test(alias),
            `OpenUI alias '${alias}' must start with an uppercase letter, and hold only letters, ` +
                'digits and _.'
        );
        throwIf(
            RESERVED_NAMES.includes(alias),
            `OpenUI alias '${alias}' is a call of OpenUI Lang itself, which the parser reads first.`
        );
        throwIf(
            names.includes(alias) || TYPE_NAMES.includes(alias),
            `OpenUI alias '${alias}' must not be the OpenUI name of a component, or a type name ` +
                `of the prompt: ${TYPE_NAMES.join(', ')}.`
        );
        const name = getOwn(openUiNames, target);
        throwIf(!name, `OpenUI alias '${alias}' names '${target}', which is not in the catalog.`);
        (aliases[name] ??= []).push(alias);
    });

    const rootSpec = catalog.getComponent(root);
    throwIf(!rootSpec, `OpenUI root '${root}' is not a component of the catalog.`);
    throwIf(
        !rootSpec.slots?.includes('default'),
        `OpenUI root '${root}' must be a container, with a 'default' slot.`
    );
    throwIf(
        !isSentToModel(rootSpec),
        `OpenUI root '${root}' must be sent to the model, as every program starts with it. ` +
            'Remove sendToModel: false from its spec.'
    );

    const toOpenUiName = (name: string) => {
        throwIf(!getOwn(openUiNames, name), `'${name}' is not a component of the catalog.`);
        return openUiNames[name];
    };
    const getAccepted = (spec: ChatUiComponentSpec, slot: string) => {
        const accepted = getOwn(getOwn(slotAccepts, spec.name), slot);
        return (accepted ?? specs.map(it => it.name)).map(toOpenUiName);
    };
    // The names a slot reads: those it accepts, then their aliases.
    const getReadable = (accepted: string[]) => [
        ...accepted,
        ...accepted.flatMap(it => aliases[it] ?? [])
    ];
    // The names a slot shows in its signature: those it accepts that are sent to the model.
    const getShown = (accepted: string[]) => accepted.filter(it => !hidden.has(it));
    Object.entries(slotAccepts).forEach(([name, slots]) =>
        Object.keys(slots).forEach(slot =>
            throwIf(
                !catalog.getComponent(name)?.slots?.includes(slot),
                `OpenUI slotAccepts names slot '${slot}' of '${name}', which has no such slot.`
            )
        )
    );

    const $defs: Record<string, PlainObject> = {},
        components: OpenUiLibrary['components'] = {},
        actionSteps: string[] = [],
        namedTypes: NamedTypes = new Map();
    let usesActions = false;
    specs.forEach(spec => {
        const name = openUiNames[spec.name],
            {def, fields, steps} = toComponentDef(
                spec,
                name,
                getAccepted,
                getReadable,
                getShown,
                bindings,
                offeredSteps,
                // A component the model is not told about names no type.
                hidden.has(name) ? new Map() : namedTypes
            );
        $defs[name] = def;
        aliases[name]?.forEach(alias => ($defs[alias] = def));
        if (steps) usesActions = true;
        // A component the model is not told about only parses, as an alias does.
        if (hidden.has(name)) return;
        components[name] = {
            signature: buildSignature(name, fields),
            description: toDescription(spec)
        };
        actionSteps.push(...(steps ?? []));
    });
    if (usesActions) $defs[ACTION_DEF] = ACTION_EXPRESSION;

    const catalogNames = {...invert(openUiNames), ...componentAliases},
        allNames = getReadable(names);
    return {
        schema: {
            type: 'object',
            properties: Object.fromEntries(allNames.map(it => [it, toRef(it)])),
            required: names,
            additionalProperties: false,
            $defs
        } as LibraryJSONSchema,
        root: openUiNames[root],
        components,
        types: toNamedTypes(namedTypes),
        toCatalogName: openUiName => getOwn(catalogNames, openUiName),
        actionSteps: uniq(actionSteps)
    };
}

/**
 * The OpenUI name of a catalog component, also for one that is not sent to the model. The catalog
 * name if the library has none.
 * @internal
 */
export function getOpenUiName(library: OpenUiLibrary, component: string): string {
    // The schema lists each component's own name ahead of the aliases.
    return (
        Object.keys(library.schema.properties ?? {}).find(
            key => library.toCatalogName(key) === component
        ) ?? component
    );
}

/**
 * True for a prop that a library types as an action, or as a list of actions.
 * @internal
 */
export function isOpenUiActionProp(library: OpenUiLibrary, typeName: string, key: string): boolean {
    const def = getOwn(library.schema.$defs, typeName),
        prop = getOwn(def?.properties as PlainObject, key);
    return [prop?.$ref, prop?.items?.$ref].includes(ACTION_REF.$ref);
}

//------------------
// Implementation
//------------------
type FieldInfo = Parameters<typeof buildSignature>[1][number];

// The calls of OpenUI Lang itself: lang-core's built-in functions, its action steps, `Action`,
// `Query` and `Mutation`. lang-core reads each as itself, never as a component of that name. It
// exports the steps, and not the rest, so check the rest each time the pin on lang-core moves.
const RESERVED_NAMES = [
    'Abs',
    'Avg',
    'Ceil',
    'Count',
    'Each',
    'Filter',
    'First',
    'Floor',
    'Last',
    'Max',
    'Min',
    'Round',
    'Sort',
    'Sum',
    ...Object.keys(ACTION_STEPS),
    'Action',
    'Query',
    'Mutation'
];

// The schema of each type name that signatures use, by name.
type NamedTypes = Map<string, PlainObject>;

// The name that a format schema shows in a signature, by its type.
const FORMAT_TYPE_NAMES = {number: 'NumberFormat', date: 'DateFormat', any: 'Format'};

const NAME_RE = /^[A-Z][A-Za-z0-9_]*$/,
    KEY_RE = /^[A-Za-z_$][\w$]*$/,
    MAX_TYPE_DEPTH = 3,
    ACTION_DEF = 'ActionExpression',
    ACTION_REF = toRef(ACTION_DEF),
    PROPS_LABEL = 'Props: ',
    PROPS_SEPARATOR = '; ',
    MAX_PROPS_LENGTH = 600,
    // The type names that signatures may show, which no component or alias may take.
    TYPE_NAMES = [ACTION_DEF, ...Object.values(FORMAT_TYPE_NAMES)];

// The action expression lang-core expects, as `library.toJSONSchema()` writes it.
const ACTION_EXPRESSION: PlainObject = {
    anyOf: [
        {
            type: 'object',
            properties: {type: {type: 'string', const: 'open_url'}, url: {type: 'string'}},
            required: ['type', 'url'],
            additionalProperties: false
        },
        {
            type: 'object',
            properties: {
                type: {type: 'string', const: 'continue_conversation'},
                context: {type: 'string'}
            },
            required: ['type'],
            additionalProperties: false
        },
        {
            type: 'object',
            properties: {
                type: {type: 'string'},
                params: {type: 'object', propertyNames: {type: 'string'}, additionalProperties: {}}
            },
            required: ['type'],
            additionalProperties: false
        }
    ]
};

function toComponentDef(
    spec: ChatUiComponentSpec,
    name: string,
    getAccepted: (spec: ChatUiComponentSpec, slot: string) => string[],
    getReadable: (accepted: string[]) => string[],
    getShown: (accepted: string[]) => string[],
    bindings: boolean,
    offeredSteps: string[],
    namedTypes: NamedTypes
): {def: PlainObject; fields: FieldInfo[]; steps: string[]} {
    const {properties = {}, required = []} = spec.props,
        props: PlainObject = {},
        fields: FieldInfo[] = [],
        add = (key: string, schema: PlainObject, type: string) => {
            props[key] = schema;
            fields.push({
                name: key,
                isOptional: !required.includes(key),
                isArray: type.endsWith('[]'),
                typeAnnotation: type
            });
        };

    const slots = spec.slots ?? [],
        addSlot = (slot: string) => {
            const key = slot === 'default' ? 'children' : slot,
                accepted = getAccepted(spec, slot),
                readable = getReadable(accepted),
                shown = getShown(accepted),
                items = readable.length === 1 ? toRef(readable[0]) : {anyOf: readable.map(toRef)},
                // The signature shows each component sent to the model, by its own name.
                itemType = shown.join(' | ');
            throwIf(
                isEmpty(shown),
                `OpenUI component '${name}' has a '${slot}' slot that accepts only components ` +
                    'with sendToModel: false. Let it accept a component the model can write.'
            );
            throwIf(
                Object.hasOwn(properties, key),
                `OpenUI component '${name}' has a prop '${key}', which its '${slot}' slot would ` +
                    'replace. Rename the prop.'
            );
            add(
                key,
                {type: 'array', items},
                shown.length === 1 ? `${itemType}[]` : `(${itemType})[]`
            );
        };

    // The default slot first, as `children`, as in OpenUI's own components.
    if (slots.includes('default')) addSlot('default');

    // The steps that the action props of the component accept, or null if it has none.
    let steps: string[] = null;
    const toActionType = (schema: PlainObject) => {
        const accepted = getAcceptedSteps(schema, offeredSteps);
        steps = [...(steps ?? []), ...accepted];
        // A prop that takes every step on offer, or none the model can write, is not narrowed.
        return isEmpty(accepted) || accepted.length === offeredSteps.length
            ? ACTION_DEF
            : accepted.map(it => `@${it}`).join(' | ');
    };

    Object.entries<PlainObject>(properties).forEach(([key, schema]) => {
        if (isChatUiActionSchema(schema)) {
            add(key, ACTION_REF, toActionType(schema));
        } else if (schema?.type === 'array' && isChatUiActionSchema(schema.items)) {
            const type = toActionType(schema.items);
            add(
                key,
                {type: 'array', items: ACTION_REF},
                type.includes(' ') ? `(${type})[]` : `${type}[]`
            );
        } else {
            // An action below the top level of a prop would come from data, such as a list of
            // rows that a `$variable` or a query holds. The format takes an action only from
            // action syntax, which it can check only at the top.
            throwIf(
                holdsActionSchema(schema),
                `Component '${spec.name}' cannot be in an OpenUI library: its prop '${key}' ` +
                    'holds an action below its top level. Give the action a prop of its own, ' +
                    'or a list prop whose items are actions.'
            );
            const type = toTypeAnnotation(schema, namedTypes),
                isBound = bindings && spec.stateProps?.includes(key);
            add(key, schema, isBound ? `$binding<${type}>` : type);
        }
    });

    // Named slots after the props, in their declared order.
    without(slots, 'default').forEach(addSlot);

    return {
        def: {
            type: 'object',
            properties: props,
            required,
            additionalProperties: false,
            description: spec.description
        },
        fields,
        steps
    };
}

// The action steps that lang-core's prompt lists for a format with these features.
function getOfferedSteps(bindings: boolean, toolCalls: boolean): string[] {
    return [
        ...(toolCalls ? ['Run'] : []),
        'ToAssistant',
        'OpenUrl',
        ...(bindings ? ['Set', 'Reset'] : [])
    ];
}

// The steps on offer that an action schema accepts: `@ToAssistant` for a `send`, `@OpenUrl` for
// an `openUrl`, and the steps that act on state for a `state` action.
function getAcceptedSteps(schema: PlainObject, offeredSteps: string[]): string[] {
    const branches: PlainObject[] = schema.anyOf ?? [schema],
        types = branches.map(it => it?.properties?.type?.const);
    return offeredSteps.filter(step => types.includes(STEP_ACTION_TYPES[step]));
}

// The kit action that each OpenUI action step becomes.
const STEP_ACTION_TYPES: Record<string, string> = {
    ToAssistant: 'send',
    OpenUrl: 'openUrl',
    Set: 'state',
    Reset: 'state',
    Run: 'state'
};

// A component's description, then a line that lists the guidance of its props, such as
// `Props: cards: The figures.; cards[].value: A number.`, cut at a prop to fit the cap.
function toDescription(spec: ChatUiComponentSpec): string {
    const props = describeProps(spec.props.properties);
    let length = PROPS_LABEL.length - PROPS_SEPARATOR.length;
    const kept = takeWhile(
        props,
        it => (length += PROPS_SEPARATOR.length + it.length) <= MAX_PROPS_LENGTH
    );
    return isEmpty(kept)
        ? spec.description
        : `${spec.description}\n${PROPS_LABEL}${kept.join(PROPS_SEPARATOR)}`;
}

// The first line of the description of each prop that has one, as `name: line`, with the fields
// of an object or of a list of objects after it, such as `cards[].value`.
function describeProps(properties: PlainObject, prefix: string = '', depth: number = 0): string[] {
    if (!isPlainObject(properties) || depth > MAX_TYPE_DEPTH) return [];
    return Object.entries<PlainObject>(properties).flatMap(([key, schema]) => {
        if (!isPlainObject(schema)) return [];
        const name = `${prefix}${key}`,
            line = isString(schema.description) ? schema.description.split('\n', 1)[0].trim() : '',
            ret = line ? [`${name}: ${line}`] : [];
        if (isChatUiActionSchema(schema) || isChatUiActionSchema(schema.items)) return ret;

        const isList = schema.type === 'array',
            fields = (isList ? schema.items : schema)?.properties;
        return [...ret, ...describeProps(fields, isList ? `${name}[].` : `${name}.`, depth + 1)];
    });
}

function toRef(name: string): PlainObject {
    return {$ref: `#/$defs/${name}`};
}

// The type of a prop in a signature, such as `string`, `"a" | "b"` or
// `{label: string; value?: number}[]`. An object lists its fields, with `?` on those it does not
// require, down to a few levels of nesting. A format schema shows its type name, which goes in
// `namedTypes` with its schema. Without `namedTypes`, it shows its full type.
function toTypeAnnotation(
    schema: PlainObject,
    namedTypes: NamedTypes = null,
    depth: number = 0
): string {
    return toTypes(schema, namedTypes, depth).join(' | ');
}

// The members of a schema's type - one, or several for a union.
function toTypes(schema: PlainObject, namedTypes: NamedTypes, depth: number): string[] {
    if (!isPlainObject(schema)) return ['any'];
    const formatType = getFormatSchemaType(schema);
    if (namedTypes && formatType !== undefined) {
        const name = FORMAT_TYPE_NAMES[formatType ?? 'any'];
        if (!namedTypes.has(name)) namedTypes.set(name, schema);
        return [name];
    }
    const values = schema.enum ?? (Object.hasOwn(schema, 'const') ? [schema.const] : null);
    if (isArray(values)) return uniq(values.map(it => JSON.stringify(it)));

    const branches = schema.anyOf ?? schema.oneOf,
        types = isArray(branches)
            ? branches.flatMap(it => toTypes(it, namedTypes, depth))
            : castArray(schema.type ?? []).map(it => toType(it, schema, namedTypes, depth));
    return isEmpty(types) || types.includes('any') ? ['any'] : uniq(types);
}

function toType(type: string, schema: PlainObject, namedTypes: NamedTypes, depth: number): string {
    switch (type) {
        case 'string':
        case 'boolean':
        case 'null':
            return type;
        case 'number':
        case 'integer': {
            const range = toRangeText(schema);
            return range ? `number(${range})` : 'number';
        }
        case 'object': {
            const {properties, required} = schema;
            if (!isPlainObject(properties) || isEmpty(properties) || depth >= MAX_TYPE_DEPTH) {
                return 'object';
            }
            const fields = Object.entries<PlainObject>(properties).map(([key, it]) => {
                const name = KEY_RE.test(key) ? key : JSON.stringify(key),
                    optional = isArray(required) && required.includes(key) ? '' : '?';
                return `${name}${optional}: ${toTypeAnnotation(it, namedTypes, depth + 1)}`;
            });
            return `{${fields.join('; ')}}`;
        }
        case 'array': {
            const items = toTypes(schema.items, namedTypes, depth);
            return items.length > 1 ? `(${items.join(' | ')})[]` : `${items[0]}[]`;
        }
        default:
            return 'any';
    }
}

// The range a number schema allows, as a signature shows it: `0.1..10`, `>=1` or `<=10`. Null for
// a number with no bounds. Only `minimum` and `maximum`, the bounds the catalog checks. A bound of
// a million or more shows in exponent form, such as `1e12`, to keep the signature short.
function toRangeText(schema: PlainObject): string {
    const {minimum: min, maximum: max} = schema,
        fmt = (it: number) => (Math.abs(it) >= 1e6 ? it.toExponential().replace('+', '') : `${it}`),
        hasMin = isFinite(min),
        hasMax = isFinite(max);
    if (hasMin && hasMax) return `${fmt(min)}..${fmt(max)}`;
    if (hasMin) return `>=${fmt(min)}`;
    return hasMax ? `<=${fmt(max)}` : null;
}

// The named types in use, each with its full type, in a fixed order.
function toNamedTypes(namedTypes: NamedTypes): Record<string, string> {
    return Object.fromEntries(
        Object.values(FORMAT_TYPE_NAMES)
            .filter(it => namedTypes.has(it))
            .map(it => [it, toTypeAnnotation(namedTypes.get(it))])
    );
}

// True for a schema that holds an action schema at any depth.
function holdsActionSchema(schema: unknown, depth: number = 0): boolean {
    if (schema == null || typeof schema !== 'object' || depth > 20) return false;
    if (isChatUiActionSchema(schema)) return true;
    return Object.values(schema).some(it => holdsActionSchema(it, depth + 1));
}

// Kit components whose name holds an acronym that upperFirst() would not keep.
const KIT_OPENUI_NAMES: Record<string, string> = {xyChart: 'XYChart'};

function toDefaultOpenUiName(spec: ChatUiComponentSpec): string {
    return getOwn(KIT_OPENUI_NAMES, spec.name) ?? upperFirst(spec.name);
}
