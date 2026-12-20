/**
 * Values in the form the CEL library expects: converting them from JSON and
 * back, comparing them, measuring them, and writing into a copy of one.
 *
 * CEL's whole numbers are BigInt and its structs are instances of a class
 * registered for their type; JSON has neither. A list is an array in both.
 *
 * These run once per item of a tomaton's data, so they are plain functions
 * that may throw, and whoever calls one wraps the whole of it in one Effect.
 */
import { Effect } from 'effect';
import type { StructType, Type } from '../types/type.ts';
import { type CelError, toCelError } from './error.ts';

/** A value, and the type it is expected to have. */
interface Typed {
	readonly value: unknown;
	readonly type: Type;
}

/** The class CEL was given for each struct type. A struct value is an instance of its class. */
export type StructClasses = ReadonlyMap<StructType, new () => object>;

/** Converts a JSON value that is valid for `type` into the form CEL expects. */
export const toCelForm = ({ value, type, classes }: { readonly value: unknown; readonly type: Type; readonly classes: StructClasses }): unknown => {
	switch (type.kind) {
		case 'int':
			return BigInt(value as number);
		case 'list':
			return (value as Array<unknown>).map((item) => toCelForm({ value: item, type: type.items, classes }));
		case 'struct': {
			const ctor = classes.get(type);
			if (ctor === undefined) {
				throw new Error(`type ${type.name} is not registered`);
			}
			const instance = new ctor() as Record<string, unknown>;
			for (const [field, fieldType] of Object.entries(type.fields)) {
				// Every field of a struct is always there. A value without one is not a value of this type.
				if (!Object.hasOwn(value as object, field)) {
					throw new Error(`"${field}" is missing from a value of type ${type.name}`);
				}
				instance[field] = toCelForm({ value: (value as Record<string, unknown>)[field], type: fieldType, classes });
			}
			return instance;
		}
		default:
			return value;
	}
};

/**
 * Converts a raw CEL result into JSON, expecting it to have the given type.
 * Fails when the shape does not match. Size limits and enums are not checked
 * here; a schema from `valueSchema` does that.
 */
export const fromCel = (typed: Typed): Effect.Effect<unknown, CelError> => Effect.try({ try: () => toJson(typed), catch: toCelError });

const toJson = ({ value, type }: Typed): unknown => {
	switch (type.kind) {
		case 'string':
			if (typeof value !== 'string') {
				throw new Error('expected a string');
			}
			return value;
		case 'int': {
			if (typeof value !== 'bigint') {
				throw new Error('expected an integer');
			}
			const number = Number(value);
			if (!Number.isSafeInteger(number)) {
				throw new Error('integer is too large');
			}
			return number;
		}
		case 'double':
			if (typeof value !== 'number') {
				throw new Error('expected a number');
			}
			return value;
		case 'bool':
			if (typeof value !== 'boolean') {
				throw new Error('expected true or false');
			}
			return value;
		case 'list':
			if (!Array.isArray(value)) {
				throw new Error('expected a list');
			}
			return value.map((item) => toJson({ value: item, type: type.items }));
		case 'struct': {
			const result: Record<string, unknown> = {};
			const entries = new Map(entriesOf(value));
			for (const [field, fieldType] of Object.entries(type.fields)) {
				if (!entries.has(field)) {
					throw new Error(`"${field}" is missing from a value of type ${type.name}`);
				}
				result[field] = toJson({ value: entries.get(field), type: fieldType });
			}
			return result;
		}
	}
};

const entriesOf = (value: unknown): Array<[string, unknown]> => {
	if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
		return Object.entries(value);
	}
	throw new Error('expected an object');
};

/** Whether two CEL values have the same content. CEL calls this as the `==` of a struct type, so it is plain. */
export const deepEqual = ({ left, right }: { readonly left: unknown; readonly right: unknown }): boolean => {
	if (left === right) {
		return true;
	}
	if (Array.isArray(left) && Array.isArray(right)) {
		return left.length === right.length && left.every((item, index) => deepEqual({ left: item, right: right[index] }));
	}
	if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) {
		return false;
	}
	if (Array.isArray(left) || Array.isArray(right)) {
		return false;
	}
	const leftEntries = entriesOf(left);
	const rightEntries = new Map(entriesOf(right));
	return leftEntries.length === rightEntries.size && leftEntries.every(([key, item]) => rightEntries.has(key) && deepEqual({ left: item, right: rightEntries.get(key) }));
};

const utf8 = new TextEncoder();

/** Text that JSON writes as it is, one byte for each character: printable ASCII without `"` and `\`. */
const PLAIN = /^[\x20\x21\x23-\x5b\x5d-\x7e]*$/;

/** The bytes of a string as JSON: its quotes, and its characters with what JSON escapes and UTF-8 makes of them. */
const bytesOfText = (text: string): number => (PLAIN.test(text) ? text.length + 2 : utf8.encode(JSON.stringify(text)).length);

/** The digits of a whole number, with its sign. */
const bytesOfInt = (number: bigint): number => {
	if (number > -10n && number < 10n) {
		return number < 0n ? 2 : 1;
	}
	return String(number).length;
};

/** The size worked out for each list and struct so far. It is what lets a tomaton be measured after every state: only what the state made anew is looked at, however large the rest of its data is. */
const knownBytes = new WeakMap<object, number>();

/** The brackets, a comma between each two, and the items. */
const bytesOfItems = (items: ReadonlyArray<unknown>): number => {
	let bytes = 2 + Math.max(0, items.length - 1);
	for (const item of items) {
		bytes += jsonBytesOf(item);
	}
	return bytes;
};

/** The braces, a comma between each two, and each field as its name in quotes, a colon and its value. */
const bytesOfFields = (struct: object): number => {
	const fields = Object.entries(struct);
	let bytes = 2 + Math.max(0, fields.length - 1);
	for (const [name, inner] of fields) {
		bytes += bytesOfText(name) + 1 + jsonBytesOf(inner);
	}
	return bytes;
};

/**
 * How many bytes a value in CEL's form takes as JSON without whitespace, in
 * UTF-8: the same number `JSON.stringify` of its JSON form would give,
 * counted without building that text. The size of a list or a struct is
 * remembered, so a value in CEL's form must never be changed in place: a
 * write makes a copy with `withValueAt`.
 */
export const jsonBytesOf = (value: unknown): number => {
	switch (typeof value) {
		case 'string':
			return bytesOfText(value);
		case 'bigint':
			return bytesOfInt(value);
		case 'boolean':
			return value ? 4 : 5;
		case 'number':
			// JSON has no number that is not finite, and writes `null`.
			return Number.isFinite(value) ? String(value).length : 4;
		case 'object': {
			if (value === null) {
				return 4;
			}
			const known = knownBytes.get(value);
			if (known !== undefined) {
				return known;
			}
			const bytes = Array.isArray(value) ? bytesOfItems(value) : bytesOfFields(value);
			knownBytes.set(value, bytes);
			return bytes;
		}
		default:
			return 4;
	}
};

/** One segment of a path into a value in CEL's form: a field of a struct, or the item of a list at an index. */
export type Key = { readonly field: string } | { readonly index: bigint };

/**
 * A copy of a struct with one field replaced. It is made with the struct's
 * own class, so it stays an instance of it, which is how CEL knows its type.
 * Field by field is several times faster than `Object.assign` onto
 * `Object.create`, and this runs for every assign of every state.
 */
const withField = ({ struct, field, value }: { readonly struct: object; readonly field: string; readonly value: unknown }): object => {
	const copy = new (Object.getPrototypeOf(struct).constructor as new () => Record<string, unknown>)();
	for (const name of Object.keys(struct)) {
		copy[name] = (struct as Record<string, unknown>)[name];
	}
	copy[field] = value;
	return copy;
};

/** A copy of a list with the item at `index` replaced. Throws when there is no item there: a write never makes a list longer. */
const withItem = ({ list, index, value }: { readonly list: unknown; readonly index: bigint; readonly value: unknown }): Array<unknown> => {
	if (!Array.isArray(list)) {
		throw new Error('expected a list');
	}
	if (index < 0n || index >= BigInt(list.length)) {
		throw new Error(`index out of bounds, index ${index} ${index < 0n ? '< 0' : `>= size ${list.length}`}`);
	}
	const copy = [...list];
	copy[Number(index)] = value;
	return copy;
};

/** What is inside a value in CEL's form at `key`. */
const inside = ({ container, key }: { readonly container: unknown; readonly key: Key }): unknown =>
	'field' in key ? (container as Record<string, unknown>)[key.field] : (container as ReadonlyArray<unknown>)[Number(key.index)];

/** A copy of `container` with `value` at the place `keys` lead to: only what lies on the way to the place is copied, and everything else is shared between the copy and the original. Throws when an index is outside its list. */
export const withValueAt = ({ container, keys, value }: { readonly container: unknown; readonly keys: ReadonlyArray<Key>; readonly value: unknown }): unknown => {
	const [key, ...rest] = keys;
	if (key === undefined) {
		return value;
	}
	if ('field' in key) {
		return withField({ struct: container as object, field: key.field, value: withValueAt({ container: inside({ container, key }), keys: rest, value }) });
	}
	// Check the index before stepping in, so an index outside the list is reported for this list and not for what would be read from it.
	const list = withItem({ list: container, index: key.index, value: undefined });
	list[Number(key.index)] = withValueAt({ container: inside({ container, key }), keys: rest, value });
	return list;
};

