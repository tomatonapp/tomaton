/**
 * Checking a value against one of a tomaton's types, with the schema Effect
 * builds from the type declaration itself.
 */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import type { CelSchema } from '../../definitions/index.ts';
import { decode } from '../../invalid_reason.ts';
import { Schema } from 'effect';
import oddWordJson from '../../../test/odd-word.json' with { type: 'json' };
import { Definition } from '../../definitions/index.ts';
import { valueSchema, valueSchemasOf } from '../value_schema.ts';

type Defs = Readonly<Record<string, CelSchema>>;

/** What is wrong with `value` as a value of `declared`, one `path: message` line each; empty when it fits. */
const reasonLinesOf = ({ declared, value, defs }: { readonly declared: CelSchema; readonly value: unknown; readonly defs?: Defs }): ReadonlyArray<string> =>
	Effect.runSync(
		valueSchema({ defs, declared }).pipe(
			Effect.flatMap((schema) => decode({ schema, value, path: 'value' })),
			Effect.match({ onSuccess: () => [], onFailure: (error) => error.reasons.map((reason) => `${reason.path}: ${reason.message}`) }),
		),
	);

type Case = readonly [label: string, declared: CelSchema, value: unknown, expected: ReadonlyArray<string>];
const check = (cases: ReadonlyArray<Case>): void => {
	it.each(cases)('%s', (_label, declared, value, expected) => {
		expect(reasonLinesOf({ declared, value })).toEqual(expected);
	});
};

const WORD: CelSchema = { type: 'string', maxLength: 3 };
const MARK: CelSchema = { type: 'string', enum: ['X', 'O'] };
const RANK: CelSchema = { type: 'integer', minimum: 1, maximum: 13 };
const PAIR: CelSchema = { type: 'array', maxItems: 2, items: { type: 'integer' } };
const CARD: CelSchema = {
	type: 'object',
	additionalProperties: false,
	required: ['rank', 'suit'],
	properties: { rank: RANK, suit: { type: 'string', enum: ['hearts', 'spades'] } },
};
const NOTHING: CelSchema = { type: 'object', additionalProperties: false, properties: {} };

describe('a string', () => {
	check([
		['within its length', WORD, 'abc', []],
		['empty', WORD, '', []],
		['too long', WORD, 'abcd', ['value: Expected a string with at most 3 code points']],
		// Length is counted in characters as a reader sees them, not in the units JavaScript stores.
		['one emoji is one character', { type: 'string', maxLength: 1 }, '🎲', []],
		['not a string', WORD, 5, ['value: Expected string']],
		['one of its fixed values', MARK, 'O', []],
		['not one of its fixed values', MARK, 'Z', ['value: Expected "X" | "O"']],
		['a fixed value in the wrong case', MARK, 'x', ['value: Expected "X" | "O"']],
		['a fixed value longer than the length given beside it can never be written', { type: 'string', enum: ['X', 'OO'], maxLength: 1 }, 'OO', ['value: Expected "X"']],
	]);
});

describe('a whole number', () => {
	check([
		['any whole number when no range is given', { type: 'integer' }, -40, []],
		['zero', { type: 'integer' }, 0, []],
		['a fraction', { type: 'integer' }, 1.5, ['value: Expected an integer']],
		['a number written as text', { type: 'integer' }, '3', ['value: Expected number']],
		['the low end of its range', RANK, 1, []],
		['the high end of its range', RANK, 13, []],
		['below its range', RANK, 0, ['value: Expected a value greater than or equal to 1']],
		['above its range', RANK, 14, ['value: Expected a value less than or equal to 13']],
		['a number too large to be exact', { type: 'integer' }, 2 ** 60, ['value: Expected an integer']],
	]);
});

describe('a number and a boolean', () => {
	check([
		['a fraction', { type: 'number' }, 1.5, []],
		['a whole number is a number too', { type: 'number' }, 2, []],
		['text is not a number', { type: 'number' }, 'two', ['value: Expected number']],
		['true', { type: 'boolean' }, true, []],
		['false', { type: 'boolean' }, false, []],
		['0 is not false', { type: 'boolean' }, 0, ['value: Expected boolean']],
		['the word is not the value', { type: 'boolean' }, 'true', ['value: Expected boolean']],
	]);
});

describe('a list', () => {
	check([
		['as long as allowed', PAIR, [1, 2], []],
		['empty', PAIR, [], []],
		['too long', PAIR, [1, 2, 3], ['value: Expected a value with a length of at most 2']],
		['with an item of the wrong type, reported at the item', PAIR, [1, 'x'], ['value.1: Expected number']],
		['an object where a list should be', PAIR, {}, ['value: Expected array']],
		['a list that can only be empty', { type: 'array', maxItems: 0, items: { type: 'integer' } }, [1], ['value: Expected a value with a length of at most 0']],
	]);
});

describe('a struct', () => {
	check([
		['with every field', CARD, { rank: 3, suit: 'hearts' }, []],
		['with a field missing: no field is optional', CARD, { rank: 3 }, ['value.suit: Missing key']],
		['with a field it does not have', CARD, { rank: 3, suit: 'hearts', colour: 'red' }, ['value.colour: unknown key']],
		['a list where a struct should be', CARD, [], ['value: Expected object']],
		[
			'everything wrong with it is reported at once',
			CARD,
			{ rank: 99, suit: 'clubs', colour: 'red' },
			['value.colour: unknown key', 'value.rank: Expected a value less than or equal to 13', 'value.suit: Expected "hearts" | "spades"'],
		],
		['a struct with no fields, empty', NOTHING, {}, []],
		['a struct with no fields, given one', NOTHING, { stray: 1 }, ['value.stray: unknown key']],
	]);
});

describe('types inside types', () => {
	const HANDS: CelSchema = { type: 'array', maxItems: 4, items: { type: 'array', maxItems: 5, items: CARD } };

	check([
		['a list of lists of structs', HANDS, [[{ rank: 3, suit: 'hearts' }], []], []],
		['a mistake three levels in, reported where it is', HANDS, [[], [{ rank: 3, suit: 'hearts' }, { rank: 3, suit: 'clubs' }]], ['value.1.1.suit: Expected "hearts" | "spades"']],
		['the limit of an inner list is kept', HANDS, [Array(6).fill({ rank: 1, suit: 'spades' })], ['value.0: Expected a value with a length of at most 5']],
		['a struct inside a struct', { type: 'object', additionalProperties: false, required: ['top'], properties: { top: CARD } }, { top: { rank: 0, suit: 'hearts' } }, [
			'value.top.rank: Expected a value greater than or equal to 1',
		]],
	]);
});

describe('a reference is looked up in the tomaton\'s `$defs`', () => {
	const defs: Defs = { Card: CARD, Hand: { type: 'array', maxItems: 5, items: { $ref: '#/$defs/Card' } }, Seat: { $ref: '#/$defs/Hand' } };

	it.each<readonly [string, CelSchema, unknown, ReadonlyArray<string>]>([
		['a value of the named type', { $ref: '#/$defs/Card' }, { rank: 3, suit: 'hearts' }, []],
		['a value that breaks the named type', { $ref: '#/$defs/Card' }, { rank: 0, suit: 'hearts' }, ['value.rank: Expected a value greater than or equal to 1']],
		['a named type that refers to another', { $ref: '#/$defs/Hand' }, [{ rank: 1, suit: 'x' }], ['value.0.suit: Expected "hearts" | "spades"']],
		['a name for a name', { $ref: '#/$defs/Seat' }, Array(6).fill({ rank: 1, suit: 'spades' }), ['value: Expected a value with a length of at most 5']],
		['a list of a named type', { type: 'array', maxItems: 2, items: { $ref: '#/$defs/Hand' } }, [[], [{ rank: 14, suit: 'spades' }]], ['value.1.0.rank: Expected a value less than or equal to 13']],
	])('%s', (_label, declared, value, expected) => {
		expect(reasonLinesOf({ declared, value, defs })).toEqual(expected);
	});

	it('a reference to a type the tomaton does not have is a defect, not a reason: `readTypes` refuses such a tomaton before any value is checked', () => {
		expect(() => reasonLinesOf({ declared: { $ref: '#/$defs/Nobody' }, value: 1, defs })).toThrow('Missing definition "Nobody"');
		expect(() => reasonLinesOf({ declared: { $ref: '#/$defs/Nobody' }, value: 1 })).toThrow('Missing definition "Nobody"');
	});
});

describe('a description', () => {
	it('says nothing about the value', () => {
		expect(reasonLinesOf({ declared: { type: 'integer', description: 'the current actor' }, value: 3 })).toEqual([]);
	});
});

describe('no value of any type is null', () => {
	it.each<readonly [string, CelSchema, string]>([
		['a string', WORD, 'value: Expected string'],
		['a whole number', RANK, 'value: Expected number'],
		['a boolean', { type: 'boolean' }, 'value: Expected boolean'],
		['a list', PAIR, 'value: Expected array'],
		['a struct', CARD, 'value: Expected object'],
	])('%s', (_label, declared, expected) => {
		expect(reasonLinesOf({ declared, value: null })).toEqual([expected]);
	});
});

describe('valueSchemasOf: every value schema of a tomaton, built once', () => {
	const definition = Schema.decodeUnknownSync(Definition)(oddWordJson);
	const schemas = Effect.runSync(valueSchemasOf(definition));
	const reasonLinesFor = ({ schema, value }: { readonly schema: Schema.Codec<unknown>; readonly value: unknown }): ReadonlyArray<string> =>
		Effect.runSync(decode({ schema, value, path: 'value' }).pipe(Effect.match({ onSuccess: () => [], onFailure: (error) => error.reasons.map((reason) => `${reason.path}: ${reason.message}`) })));

	it('has one for the context, which the initial context fits', () => {
		expect(reasonLinesFor({ schema: schemas.context, value: definition.mainFunction.initialContext })).toEqual([]);
		expect(reasonLinesFor({ schema: schemas.context, value: { ...definition.mainFunction.initialContext, odd: 8 } })).toEqual(['value.odd: Expected a value less than or equal to 7']);
	});

	it('has one for the view', () => {
		const view = { ready: [true], myWord: 'apple', myVote: -1, words: [], votes: [], odd: -1, oddCaught: false };
		expect(reasonLinesFor({ schema: schemas.view, value: view })).toEqual([]);
		expect(reasonLinesFor({ schema: schemas.view, value: { ...view, odd: -2 } })).toEqual(['value.odd: Expected a value greater than or equal to -1']);
	});

	it('has one for the info', () => {
		expect(reasonLinesFor({ schema: schemas.info, value: { voting: true, myWord: 'apple' } })).toEqual([]);
		expect(reasonLinesFor({ schema: schemas.info, value: { voting: true } })).toEqual(['value.myWord: Missing key']);
	});

	it('has one for the action, which the initial action fits', () => {
		expect(reasonLinesFor({ schema: schemas.action, value: definition.initialAction })).toEqual([]);
		expect(reasonLinesFor({ schema: schemas.action, value: {} })).toEqual(['value.target: Missing key']);
		expect(reasonLinesFor({ schema: schemas.action, value: { target: 3, also: 1 } })).toEqual(['value.also: unknown key']);
	});

	it('follows a reference into the tomaton\'s `$defs`', () => {
		// The action is `OddWordAction`, a named type whose target is a whole number from -1 to 7.
		expect(reasonLinesFor({ schema: schemas.action, value: { target: 8 } })).toEqual(['value.target: Expected a value less than or equal to 7']);
	});
});
