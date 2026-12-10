import {isEmpty} from 'lodash';
import {Formats} from '@xh/hoist/format';

/** Hoist's registered number format names, in its order. The set grows with Hoist releases. */
export function hoistNumberFormatNames(): string[] {
    return Formats.names.filter(name => isEmpty(Formats.validate(name, {type: 'number'})));
}

/** Hoist's number format names as a TypeScript union of string literals. */
export function hoistNumberFormatUnion(): string {
    return hoistNumberFormatNames()
        .map(it => `"${it}"`)
        .join(' | ');
}
