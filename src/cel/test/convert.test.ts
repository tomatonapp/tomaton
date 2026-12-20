/**
 * Values between JSON and what the CEL library expects: whole numbers as
 * BigInt, structs as instances of the class registered for their type.
 */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import type { StructType, Type } from '../../types/type.ts';
import { type Key, type StructClasses, deepEqual, fromCel, jsonBytesOf, toCelForm, withValueAt } from '../convert.ts';

const INT: Type = { kind: 'int' };
const STRING: Type = { kind: 'string' };
const list = (items: Type): Type => ({ kind: 'list', items });
const CARD: StructType = { kind: 'struct', name: 'Card', fields: { rank: INT, suit: STRING } };
const TABLE: StructType = { kind: 'struct', name: 'Table', fields: { top: CARD, hands: list(list(CARD)), open: { kind: 'bool' }, odds: { kind: 'double' } } };

class CardClass {}
class TableClass {}
const classes: StructClasses = new Map<StructType, new () => object>([
	[CARD, CardClass],
	[TABLE, TableClass],
]);

const inCelForm = ({ value, type }: { readonly value: unknown; readonly type: Type }): unknown => toCelForm({ value, type, classes });
const asJson = ({ value, type }: { readonly value: unknown; readonly type: Type }): unknown => Effect.runSync(fromCel({ value, type }));
const refusal = ({ value, type }: { readonly value: unknown; readonly type: Type }): string => Effect.runSync(Effect.flip(fromCel({ value, type }))).message;

/** A struct value as CEL holds it: an instance of its class with its fields set. */
const instance = ({ of, fields }: { readonly of: new () => object; readonly fields: Record<string, unknown> }): object => Object.assign(new of(), fields);
const card = ({ rank, suit }: { readonly rank: bigint; readonly suit: string }): object => instance({ of: CardClass, fields: { rank, suit } });

const TABLE_JSON = {
	top: { rank: 13, suit: 'spades' },
	hands: [[{ rank: 1, suit: 'hearts' }, { rank: 2, suit: 'spades' }], []],
	open: true,
	odds: 0.25,
};

describe('toCelForm', () => {
	it.each<readonly [string, unknown, Type, unknown]>([
		['a whole number becomes a BigInt', 7, INT, 7n],
		['zero', 0, INT, 0n],
		['a negative whole number', -3, INT, -3n],
		['the largest whole number JSON holds exactly', Number.MAX_SAFE_INTEGER, INT, 9007199254740991n],
		['a string stays a string', 'apple', STRING, 'apple'],
		['a fraction stays a number', 1.5, { kind: 'double' }, 1.5],
		// CEL tells a whole number from a fraction by how it is held, not by its value: this is the fraction 2.0.
		['a whole value of a fraction type stays a number', 2, { kind: 'double' }, 2],
		['true or false stays as it is', false, { kind: 'bool' }, false],
		['each item of a list is converted', [1, 2, 3], list(INT), [1n, 2n, 3n]],
		['an empty list', [], list(INT), []],
		['a list of lists', [[1], [], [2, 3]], list(list(INT)), [[1n], [], [2n, 3n]]],
	])('%s', (_label, value, type, expected) => {
		expect(inCelForm({ value, type })).toEqual(expected);
	});

	it('makes a struct an instance of the class registered for its type, with its fields converted', () => {
		const converted = inCelForm({ value: { rank: 3, suit: 'hearts' }, type: CARD });
		expect(converted).toBeInstanceOf(CardClass);
		expect({ ...(converted as object) }).toEqual({ rank: 3n, suit: 'hearts' });
	});

	it('converts structs inside structs and lists, each to its own class', () => {
		const table = inCelForm({ value: TABLE_JSON, type: TABLE }) as any;
		expect(table).toBeInstanceOf(TableClass);
		expect(table.top).toBeInstanceOf(CardClass);
		expect(table.top.rank).toBe(13n);
		expect(table.hands[0][1]).toBeInstanceOf(CardClass);
		expect(table.hands[0][1].rank).toBe(2n);
		expect(table.hands[1]).toEqual([]);
		expect(table.open).toBe(true);
		expect(table.odds).toBe(0.25);
	});

	it('gives a new value: the JSON it was given is not changed', () => {
		const json = structuredClone(TABLE_JSON);
		inCelForm({ value: json, type: TABLE });
		expect(json).toEqual(TABLE_JSON);
	});

	it('throws for a struct type no class was registered for', () => {
		const unknown: StructType = { kind: 'struct', name: 'Stranger', fields: {} };
		expect(() => inCelForm({ value: {}, type: unknown })).toThrow('type Stranger is not registered');
	});

	it('expects a value that was checked against its type: a fraction is not a whole number', () => {
		expect(() => inCelForm({ value: 1.5, type: INT })).toThrow(RangeError);
	});

	it('throws for a struct without one of its fields: no field of a struct is ever absent', () => {
		expect(() => inCelForm({ value: { rank: 3 }, type: CARD })).toThrow('"suit" is missing from a value of type Card');
		expect(() => inCelForm({ value: { ...TABLE_JSON, top: { suit: 'hearts' } }, type: TABLE })).toThrow('"rank" is missing from a value of type Card');
	});

	it('leaves out what the type does not declare', () => {
		expect({ ...(inCelForm({ value: { rank: 3, suit: 'hearts', stray: true }, type: CARD }) as object) }).toEqual({ rank: 3n, suit: 'hearts' });
	});
});

describe('fromCel', () => {
	it.each<readonly [string, unknown, Type, unknown]>([
		['a BigInt becomes a whole number', 7n, INT, 7],
		['a negative one', -3n, INT, -3],
		['the largest whole number JSON holds exactly', 9007199254740991n, INT, Number.MAX_SAFE_INTEGER],
		['a string', 'apple', STRING, 'apple'],
		['an empty string', '', STRING, ''],
		['a fraction', 1.5, { kind: 'double' }, 1.5],
		['true or false', true, { kind: 'bool' }, true],
		['a list', [1n, 2n], list(INT), [1, 2]],
		['an empty list', [], list(STRING), []],
		['a list of lists', [[1n], []], list(list(INT)), [[1], []]],
	])('%s', (_label, value, type, expected) => {
		expect(asJson({ value, type })).toEqual(expected);
	});

	it('makes an instance of a struct class a plain object', () => {
		const json = asJson({ value: card({ rank: 3n, suit: 'hearts' }), type: CARD });
		expect(json).toEqual({ rank: 3, suit: 'hearts' });
		expect(Object.getPrototypeOf(json)).toBe(Object.prototype);
	});

	it('keeps only the fields the type declares, in the order it declares them', () => {
		const withMore = instance({ of: CardClass, fields: { suit: 'hearts', stray: 1n, rank: 3n } });
		const json = asJson({ value: withMore, type: CARD });
		expect(json).toEqual({ rank: 3, suit: 'hearts' });
		expect(Object.keys(json as object)).toEqual(['rank', 'suit']);
	});


	it.each<readonly [string, unknown, Type, string]>([
		['a number where a whole number is held as BigInt', 7, INT, 'expected an integer'],
		['a whole number too large for JSON to hold exactly', 9007199254740992n, INT, 'integer is too large'],
		['a whole number where text is expected', 7n, STRING, 'expected a string'],
		['a BigInt where a fraction is expected', 7n, { kind: 'double' }, 'expected a number'],
		['0 where true or false is expected', 0n, { kind: 'bool' }, 'expected true or false'],
		['one item where a list is expected', 7n, list(INT), 'expected a list'],
		['an item of the wrong kind inside a list', [1n, 'two'], list(INT), 'expected an integer'],
		['a list where a struct is expected', [], CARD, 'expected an object'],
		['text where a struct is expected', 'card', CARD, 'expected an object'],
		['null where a struct is expected', null, CARD, 'expected an object'],
		['a field of the wrong kind inside a struct', card({ rank: 3n, suit: 'hearts' }), { ...CARD, fields: { rank: STRING } }, 'expected a string'],
		['a struct without one of its fields', instance({ of: CardClass, fields: { rank: 3n } }), CARD, '"suit" is missing from a value of type Card'],
	])('fails for %s', (_label, value, type, message) => {
		expect(refusal({ value, type })).toBe(message);
	});

	it('fails with a `CelError`', () => {
		expect(Effect.runSync(Effect.flip(fromCel({ value: 7, type: INT })))._tag).toBe('CelError');
	});

	it('does not judge a number that JSON cannot hold: the check of the value against its type does', () => {
		expect(asJson({ value: Number.POSITIVE_INFINITY, type: { kind: 'double' } })).toBe(Number.POSITIVE_INFINITY);
	});
});

describe('there and back', () => {
	it.each<readonly [string, unknown, Type]>([
		['a struct of everything', TABLE_JSON, TABLE],
		['a list of structs', [{ rank: 1, suit: 'hearts' }], list(CARD)],
		['a list of lists of whole numbers', [[0, -1], [], [9007199254740991]], list(list(INT))],
		['a whole number', 0, INT],
	])('%s comes back exactly as it was', (_label, json, type) => {
		expect(asJson({ value: inCelForm({ value: json, type }), type })).toEqual(json);
	});
});

describe('deepEqual: the `==` CEL is given for struct types', () => {
	it.each<readonly [string, unknown, unknown, boolean]>([
		['the same whole number', 3n, 3n, true],
		['different whole numbers', 3n, 4n, false],
		['the same text', 'a', 'a', true],
		['a whole number and the same value as a fraction', 3n, 3, false],
		['two cards with the same fields', card({ rank: 3n, suit: 'hearts' }), card({ rank: 3n, suit: 'hearts' }), true],
		['two cards that differ in one field', card({ rank: 3n, suit: 'hearts' }), card({ rank: 3n, suit: 'spades' }), false],
		['one card and itself', CARD, CARD, true],
		['two lists with the same items in the same order', [1n, 2n], [1n, 2n], true],
		['two lists in a different order', [1n, 2n], [2n, 1n], false],
		['a list and a longer one that starts the same', [1n], [1n, 2n], false],
		['two empty lists', [], [], true],
		['lists of equal cards', [card({ rank: 1n, suit: 'h' })], [card({ rank: 1n, suit: 'h' })], true],
		['a list and a struct', [], card({ rank: 1n, suit: 'h' }), false],
		['a struct and null', card({ rank: 1n, suit: 'h' }), null, false],
		['a struct with a field the other lacks', instance({ of: CardClass, fields: { rank: 1n } }), card({ rank: 1n, suit: 'h' }), false],
		['a struct with one more field than the other', card({ rank: 1n, suit: 'h' }), instance({ of: CardClass, fields: { rank: 1n } }), false],
	])('%s', (_label, left, right, expected) => {
		expect(deepEqual({ left, right })).toBe(expected);
	});

	it('compares structs inside structs', () => {
		const table = (rank: bigint) => inCelForm({ value: { ...TABLE_JSON, top: { rank: Number(rank), suit: 'spades' } }, type: TABLE });
		expect(deepEqual({ left: table(13n), right: table(13n) })).toBe(true);
		expect(deepEqual({ left: table(13n), right: table(12n) })).toBe(false);
	});
});

describe('jsonBytesOf: the size of a value as JSON, counted without building the JSON', () => {
	const bytesOfJson = (json: unknown): number => new TextEncoder().encode(JSON.stringify(json)).length;

	it.each<readonly [string, unknown, Type]>([
		['a whole number', 12345, INT],
		['zero', 0, INT],
		['a negative whole number', -40, INT],
		['a fraction', 0.25, { kind: 'double' }],
		['a fraction with many digits', 1 / 3, { kind: 'double' }],
		['a very small fraction, which JSON writes with an exponent', 1e-9, { kind: 'double' }],
		['true', true, { kind: 'bool' }],
		['false', false, { kind: 'bool' }],
		['text', 'apple', STRING],
		['empty text', '', STRING],
		['text with a quote and a line break, which JSON escapes', 'say "hi"\nthen go', STRING],
		['text outside ASCII, which takes more bytes than characters', 'あいう', STRING],
		['an emoji', '🎲', STRING],
		['an empty list', [], list(INT)],
		['a list', [1, 20, 300], list(INT)],
		['a list of lists', [[1], [], [2, 3]], list(list(INT))],
		['a struct', { rank: 3, suit: 'hearts' }, CARD],
		['a struct of everything', TABLE_JSON, TABLE],
		['a list of structs', [{ rank: 1, suit: 'hearts' }, { rank: 13, suit: 'spades' }], list(CARD)],
	])('%s takes the bytes its JSON has', (_label, json, type) => {
		expect(jsonBytesOf(inCelForm({ value: json, type }))).toBe(bytesOfJson(json));
	});

	it('counts a struct with no fields as its two braces', () => {
		expect(jsonBytesOf(instance({ of: CardClass, fields: {} }))).toBe(2);
	});

	it('counts a number JSON cannot hold as the `null` JSON would write', () => {
		expect(jsonBytesOf(Number.POSITIVE_INFINITY)).toBe(bytesOfJson(Number.POSITIVE_INFINITY));
	});

	it('counts a whole number too large for JSON by its digits', () => {
		expect(jsonBytesOf(2n ** 62n)).toBe(String(2n ** 62n).length);
	});

	it.each<readonly [string, unknown, Type]>([
		['a negative whole number of several digits', -12345, INT],
		['minus one, which tomatons write for "nobody"', -1, INT],
		['a list of small numbers of either sign', [-9, -1, 0, 1, 9, 10, -10], list(INT)],
		['the largest whole number JSON holds exactly', Number.MAX_SAFE_INTEGER, INT],
		['text with a backslash', 'a\\b', STRING],
		['text with a tab, which JSON writes as two characters', 'a\tb', STRING],
		['text with a character below the printable ones', 'a\u0001b', STRING],
	])('%s takes the bytes its JSON has', (_label, json, type) => {
		expect(jsonBytesOf(inCelForm({ value: json, type }))).toBe(bytesOfJson(json));
	});

	it('measures a value however much of itself it shares: a row used a thousand times is looked at once', () => {
		const row = Array.from({ length: 1_000 }, () => 7n);
		const grid = Array.from({ length: 1_000 }, () => row);
		// 1,000 rows of 2,001 bytes, 999 commas between them and the two brackets.
		expect(jsonBytesOf(grid)).toBe(1_000 * 2_001 + 999 + 2);
	});

	it('remembers the size of a list or a struct it has measured, which is why a value in CEL\'s form must never be changed in place', () => {
		const row = [1n, 2n];
		expect(jsonBytesOf(row)).toBe(5);
		row.push(3n);
		// Still the size it had: a write goes through `withValueAt`, which makes a copy, and the copy is measured anew.
		expect(jsonBytesOf(row)).toBe(5);
		expect(jsonBytesOf([...row])).toBe(7);
	});

	it('measures a copy made by a write anew, and what the copy shares from memory', () => {
		const table = inCelForm({ value: TABLE_JSON, type: TABLE });
		const before = jsonBytesOf(table);
		const written = withValueAt({ container: table, keys: [{ field: 'top' }, { field: 'rank' }], value: 1n });
		// `13` became `1`: one byte less.
		expect(jsonBytesOf(written)).toBe(before - 1);
		expect(jsonBytesOf(table)).toBe(before);
	});

	it('counts what is shared between two places once for each place, as its JSON would hold it', () => {
		const hand = [card({ rank: 1n, suit: 'hearts' })];
		expect(jsonBytesOf([hand, hand])).toBe(bytesOfJson([[{ rank: 1, suit: 'hearts' }], [{ rank: 1, suit: 'hearts' }]]));
	});
});

describe('withValueAt: a copy with one place written', () => {
	const table = (): any => inCelForm({ value: TABLE_JSON, type: TABLE });
	const written = ({ keys, value }: { readonly keys: ReadonlyArray<Key>; readonly value: unknown }): any => withValueAt({ container: table(), keys, value });
	const json = (value: unknown): unknown => asJson({ value, type: TABLE });

	it('writes a field', () => {
		expect(json(written({ keys: [{ field: 'open' }], value: false }))).toEqual({ ...TABLE_JSON, open: false });
	});

	it('writes a field of a struct inside a struct', () => {
		expect(json(written({ keys: [{ field: 'top' }, { field: 'rank' }], value: 1n }))).toEqual({ ...TABLE_JSON, top: { rank: 1, suit: 'spades' } });
	});

	it('writes an item of a list', () => {
		const result = written({ keys: [{ field: 'hands' }, { index: 1n }], value: [card({ rank: 9n, suit: 'hearts' })] });
		expect(json(result)).toEqual({ ...TABLE_JSON, hands: [TABLE_JSON.hands[0], [{ rank: 9, suit: 'hearts' }]] });
	});

	it('writes a field three segments in: a list, a list, a struct', () => {
		const result = written({ keys: [{ field: 'hands' }, { index: 0n }, { index: 1n }, { field: 'suit' }], value: 'hearts' });
		expect((json(result) as any).hands[0]).toEqual([{ rank: 1, suit: 'hearts' }, { rank: 2, suit: 'hearts' }]);
	});

	it('gives the value itself when there is no key to follow', () => {
		expect(withValueAt({ container: table(), keys: [], value: 7n })).toBe(7n);
	});

	it('changes nothing it was given', () => {
		const original = table();
		const before = JSON.stringify(json(original));
		withValueAt({ container: original, keys: [{ field: 'hands' }, { index: 0n }, { index: 0n }, { field: 'rank' }], value: 99n });
		withValueAt({ container: original, keys: [{ field: 'top' }], value: card({ rank: 5n, suit: 'hearts' }) });
		expect(JSON.stringify(json(original))).toBe(before);
	});

	it('copies only what lies on the way to the place, and shares the rest', () => {
		const original = table();
		const result = withValueAt({ container: original, keys: [{ field: 'hands' }, { index: 0n }, { index: 0n }, { field: 'rank' }], value: 99n }) as any;
		expect(result).not.toBe(original);
		expect(result.hands).not.toBe(original.hands);
		expect(result.hands[0]).not.toBe(original.hands[0]);
		expect(result.hands[0][0]).not.toBe(original.hands[0][0]);
		// Not on the way: the same objects as before.
		expect(result.top).toBe(original.top);
		expect(result.hands[1]).toBe(original.hands[1]);
		expect(result.hands[0][1]).toBe(original.hands[0][1]);
	});

	it('keeps every struct it copies an instance of its class, which is how CEL knows its type', () => {
		const result = written({ keys: [{ field: 'hands' }, { index: 0n }, { index: 0n }, { field: 'rank' }], value: 99n });
		expect(result).toBeInstanceOf(TableClass);
		expect(result.hands[0][0]).toBeInstanceOf(CardClass);
		expect(Object.keys(result)).toEqual(['top', 'hands', 'open', 'odds']);
	});

	it('is safe when two places hold the same list: writing through one leaves the other', () => {
		const shared = [card({ rank: 1n, suit: 'hearts' })];
		const both = [shared, shared];
		const result = withValueAt({ container: both, keys: [{ index: 0n }, { index: 0n }, { field: 'rank' }], value: 7n }) as any;
		expect(result[0][0].rank).toBe(7n);
		expect(result[1][0].rank).toBe(1n);
		expect(shared[0]).toEqual(card({ rank: 1n, suit: 'hearts' }));
	});

	it.each<readonly [string, ReadonlyArray<Key>, string]>([
		['an index one past the end: a write never makes a list longer', [{ field: 'hands' }, { index: 2n }], 'index out of bounds, index 2 >= size 2'],
		['an index far past the end', [{ field: 'hands' }, { index: 99n }], 'index out of bounds, index 99 >= size 2'],
		['a negative index, which does not count from the end', [{ field: 'hands' }, { index: -1n }], 'index out of bounds, index -1 < 0'],
		['an index into an empty list', [{ field: 'hands' }, { index: 1n }, { index: 0n }], 'index out of bounds, index 0 >= size 0'],
		['an index outside a list on the way to the place', [{ field: 'hands' }, { index: 5n }, { index: 0n }, { field: 'rank' }], 'index out of bounds, index 5 >= size 2'],
		['an index too large for any list', [{ field: 'hands' }, { index: 2n ** 70n }], `index out of bounds, index ${2n ** 70n} >= size 2`],
		['an index into something that is not a list', [{ field: 'top' }, { index: 0n }], 'expected a list'],
	])('throws for %s', (_label, keys, message) => {
		expect(() => written({ keys, value: 1n })).toThrow(message);
	});
});

