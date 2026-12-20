/** Which names an author may use. */
import { NAME_PATTERN } from './definitions/index.ts';

/** What a name may look like, as the spec states it. */
const IDENTIFIER = new RegExp(NAME_PATTERN);

/** Words CEL reserves, which cannot be used as field or variable names. */
export const CEL_RESERVED = new Set([
	'true',
	'false',
	'null',
	'in',
	'as',
	'break',
	'const',
	'continue',
	'else',
	'for',
	'function',
	'if',
	'import',
	'let',
	'loop',
	'package',
	'namespace',
	'return',
	'var',
	'void',
	'while',
]);

/**
 * True when `name` can be used as a field, state or type name. Besides being
 * a plain identifier that CEL does not reserve, it must not exist on
 * JavaScript's `Object.prototype` (`constructor`, `__proto__`, `toString`,
 * ...): those would let a definition read or overwrite built-in object
 * members.
 */
export const isSafeName = (name: string): boolean => IDENTIFIER.test(name) && !CEL_RESERVED.has(name) && !(name in Object.prototype);

/** Names CEL uses for types of its own. Giving one to a type of a tomaton is refused by the CEL library. */
export const CEL_TYPE_NAMES = new Set(['int', 'uint', 'double', 'bool', 'string', 'bytes', 'list', 'map', 'dyn', 'type', 'optional', 'null']);

/** True when `name` can be the name of a type in `$defs`: a safe name that is not one of CEL's own types and has more than one letter. CEL reads a single letter as a type that stands for any type, as the `A` in `shuffle(list<A>): list<A>`. */
export const isSafeTypeName = (name: string): boolean => isSafeName(name) && !CEL_TYPE_NAMES.has(name) && name.length > 1;
