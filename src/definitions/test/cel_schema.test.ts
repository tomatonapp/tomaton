/** How a type is declared (`CelSchema`), the `$defs` section, and what a value can be made of. */
import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { $defs, CelCompatibleObject, CelCompatibleValue, CelSchema, LIMITS, TypeForms } from '../cel_schema.ts';
import { type Case, reasonLinesOf } from './reason_lines.ts';

const WHICH_TYPE = '"type" must be one of "string", "integer", "number", "boolean", "array", "object"';
const NO_MAP = 'an object must be a struct, with "properties": there is no map type. Use a list, or a struct with one field for each key';
const INTEGER = { type: 'integer' };
const struct = (properties: Record<string, unknown>) => ({ type: 'object', properties, additionalProperties: false });

const check = ({ schema, cases }: { readonly schema: Schema.ConstraintDecoder<unknown>; readonly cases: ReadonlyArray<Case> }): void => {
	it.each(cases)('%s', (_label, value, expected) => {
		expect(reasonLinesOf({ schema, value })).toEqual(expected);
	});
};

describe('the limits an author cannot exceed', () => {
	it('are these', () => {
		expect(LIMITS).toEqual({ maxLength: 1_024, maxItems: 1_000, nesting: 16 });
	});
});

describe('the forms', () => {
	it('are seven, and no more', () => {
		expect(Object.keys(TypeForms)).toEqual(['string', 'integer', 'number', 'boolean', 'array', 'struct', 'ref']);
	});
});

describe('a string', () => {
	check({
		schema: CelSchema,
		cases: [
			['with a length', { type: 'string', maxLength: 20 }, []],
			['with fixed values', { type: 'string', enum: ['X', 'O'] }, []],
			['with both', { type: 'string', enum: ['X', 'O'], maxLength: 1 }, []],
			['with a description', { type: 'string', maxLength: 20, description: 'a word' }, []],
			['of no length at all', { type: 'string', maxLength: 0 }, []],
			['as long as the limit', { type: 'string', maxLength: LIMITS.maxLength }, []],
			// That a string needs one of the two is a rule about two keys at once, which the type parser checks.
			['with neither, which only the validator refuses', { type: 'string' }, []],
			['longer than the limit', { type: 'string', maxLength: LIMITS.maxLength + 1 }, ['maxLength: Expected a value between 0 and 1024']],
			['with a negative length', { type: 'string', maxLength: -1 }, ['maxLength: Expected a value between 0 and 1024']],
			['with a length that is not whole', { type: 'string', maxLength: 1.5 }, ['maxLength: Expected an integer']],
			['with a length that is not a number', { type: 'string', maxLength: '20' }, ['maxLength: Expected number']],
			['with no fixed values listed', { type: 'string', enum: [] }, ['enum: Expected a value with a length of at least 1']],
			['with a fixed value given twice', { type: 'string', enum: ['X', 'X'] }, ['enum: Expected an array with unique items']],
			['with a fixed value that is not a string', { type: 'string', enum: [1] }, ['enum.0: Expected string']],
			['with a keyword outside the subset', { type: 'string', maxLength: 5, pattern: '^a' }, ['pattern: Expected no excess property']],
			['with a description that is not text', { type: 'string', maxLength: 5, description: 5 }, ['description: Expected string']],
		],
	});
});

describe('a whole number', () => {
	check({
		schema: CelSchema,
		cases: [
			['with no range', INTEGER, []],
			['with a range', { type: 'integer', minimum: 0, maximum: 8 }, []],
			['with one end of a range', { type: 'integer', minimum: -1 }, []],
			// Comparing the two ends is a rule about two keys at once, which the type parser checks.
			['with its ends the wrong way round, which only the validator refuses', { type: 'integer', minimum: 5, maximum: 1 }, []],
			['with an end that is not whole', { type: 'integer', minimum: 1.5 }, ['minimum: Expected an integer']],
			['with a keyword of another form', { type: 'integer', maxItems: 3 }, ['maxItems: Expected no excess property']],
		],
	});
});

describe('a number and a boolean', () => {
	check({
		schema: CelSchema,
		cases: [
			['a number', { type: 'number' }, []],
			['a number takes no range', { type: 'number', minimum: 0 }, ['minimum: Expected no excess property']],
			['a boolean', { type: 'boolean' }, []],
			['a boolean with a description', { type: 'boolean', description: 'whether the odd one was caught' }, []],
			['a boolean takes nothing else', { type: 'boolean', default: false }, ['default: Expected no excess property']],
		],
	});
});

describe('a list', () => {
	const list = (extra: Record<string, unknown>) => ({ type: 'array', ...extra });

	check({
		schema: CelSchema,
		cases: [
			['of whole numbers', list({ items: INTEGER, maxItems: 9 }), []],
			['of lists', list({ items: list({ items: INTEGER, maxItems: 3 }), maxItems: 3 }), []],
			['that is always empty', list({ items: INTEGER, maxItems: 0 }), []],
			['as long as the limit', list({ items: INTEGER, maxItems: LIMITS.maxItems }), []],
			['without an item type', list({ maxItems: 3 }), ['items: Missing key']],
			['without a size limit', list({ items: INTEGER }), ['maxItems: Missing key']],
			['longer than the limit', list({ items: INTEGER, maxItems: LIMITS.maxItems + 1 }), ['maxItems: Expected a value between 0 and 1000']],
			['with a keyword outside the subset', list({ items: INTEGER, maxItems: 3, minItems: 1 }), ['minItems: Expected no excess property']],
			['whose item type is not a type', list({ items: { type: 'text' }, maxItems: 1 }), [`items.type: ${WHICH_TYPE}`]],
			[
				'with a mistake two levels in, reported where it is',
				list({ maxItems: 1, items: list({ maxItems: 1, items: { type: 'string', maxLength: 'x' } }) }),
				['items.items.maxLength: Expected number'],
			],
		],
	});
});

describe('a struct', () => {
	check({
		schema: CelSchema,
		cases: [
			['with no fields', struct({}), []],
			['with fields, all required', { ...struct({ rank: INTEGER, suit: { type: 'string', enum: ['hearts', 'spades'] } }), required: ['rank', 'suit'] }, []],
			['inside a struct', { ...struct({ card: { ...struct({ rank: INTEGER }), required: ['rank'] } }), required: ['card'] }, []],
			// Whether `required` lists every field, and only fields, needs the two keys compared: the type parser does that.
			['with a field left out of `required`, which only the validator refuses', struct({ rank: INTEGER }), []],
			['without `additionalProperties`', { type: 'object', properties: {} }, ['additionalProperties: Missing key']],
			['that allows other fields', { type: 'object', properties: {}, additionalProperties: true }, ['additionalProperties: Expected false']],
			['whose `properties` is a list', { type: 'object', properties: [], additionalProperties: false }, ['properties: Expected object']],
			['that names a required field twice', { ...struct({ rank: INTEGER }), required: ['rank', 'rank'] }, ['required: Expected an array with unique items']],
			['with a field whose type is not a type', struct({ rank: { type: 'nope' } }), [`properties.rank.type: ${WHICH_TYPE}`]],
			['with a keyword outside the subset', { ...struct({}), minProperties: 1 }, ['minProperties: Expected no excess property']],
		],
	});
});

describe('a map is not a type', () => {
	check({
		schema: CelSchema,
		cases: [
			['an object of values', { type: 'object', additionalProperties: INTEGER, maxProperties: 4 }, [`: ${NO_MAP}`]],
			['an object with nothing said about it', { type: 'object' }, [`: ${NO_MAP}`]],
			['inside a struct, reported where it is', struct({ scores: { type: 'object', additionalProperties: INTEGER } }), [`properties.scores: ${NO_MAP}`]],
		],
	});
});

describe('a reference', () => {
	check({
		schema: CelSchema,
		cases: [
			['to a named type', { $ref: '#/$defs/Card' }, []],
			['with a description', { $ref: '#/$defs/Card', description: 'the top card' }, []],
			// What a reference points at is known only with the whole tomaton in hand, so the type parser checks it.
			['written some other way, which only the validator refuses', { $ref: 'Card' }, []],
			['that is not text', { $ref: 5 }, ['$ref: Expected string']],
			['beside a type: it is read as a reference', { $ref: '#/$defs/Card', type: 'string' }, ['type: Expected no excess property']],
		],
	});
});

describe('what is not a type declaration', () => {
	check({
		schema: CelSchema,
		cases: [
			['null as a type', { type: 'null' }, [`type: ${WHICH_TYPE}`]],
			['a union of types', { type: ['string', 'integer'] }, [`type: ${WHICH_TYPE}`]],
			['no `type`', { maxLength: 3 }, [`type: ${WHICH_TYPE}`]],
			['the name of a type', 'string', [': expected a schema object']],
			['null', null, [': expected a schema object']],
			['a list', [], [': expected a schema object']],
		],
	});
});

describe('one mistake gives one reason', () => {
	it('because a declaration is read as the one form its `type` names, not tried against all seven', () => {
		expect(reasonLinesOf({ schema: CelSchema, value: { type: 'array', maxItems: 3 } })).toHaveLength(1);
		expect(reasonLinesOf({ schema: CelSchema, value: { type: 'string', maxLength: -1 } })).toHaveLength(1);
	});

	it('and several mistakes in one declaration are all reported', () => {
		expect(reasonLinesOf({ schema: CelSchema, value: { type: 'array', minItems: 1 } })).toEqual(['minItems: Expected no excess property', 'items: Missing key', 'maxItems: Missing key']);
	});
});

describe('`$defs`', () => {
	const Section = Schema.Struct({ $defs });

	check({
		schema: Section,
		cases: [
			['may be left out', {}, []],
			['may be empty', { $defs: {} }, []],
			['holds types by name', { $defs: { Actor: { type: 'integer', minimum: 0, maximum: 7 }, Hand: { type: 'array', maxItems: 5, items: { $ref: '#/$defs/Card' } } } }, []],
			['must be an object', { $defs: [] }, ['$defs: Expected object']],
			['reports a mistake under the name it is in', { $defs: { Actor: { type: 'x' } } }, [`$defs.Actor.type: ${WHICH_TYPE}`]],
		],
	});
});

describe('a value: JSON without null', () => {
	const NO_NULL = 'expected a string, a number, true or false, a list or an object; there is no null';

	check({
		schema: CelCompatibleValue,
		cases: [
			['a string', 'apple', []],
			['an empty string', '', []],
			['a whole number', 3, []],
			['a number with a fraction', 1.5, []],
			['true', true, []],
			['false', false, []],
			['an empty list', [], []],
			['an empty object', {}, []],
			['lists and objects inside one another', { hands: [[{ rank: 3, suit: 'hearts' }], []], open: true }, []],
			['null', null, [`: ${NO_NULL}`]],
			['null inside a list inside an object, reported where it is', { words: ['apple', null] }, [`words.1: ${NO_NULL}`]],
			['nothing at all', undefined, [`: ${NO_NULL}`]],
			['a number JSON cannot hold', Number.NaN, [': Expected a finite number']],
			['infinity inside a list', [Number.POSITIVE_INFINITY], ['0: Expected a finite number']],
			// Written into a plain JavaScript object, this key would replace the object's prototype.
			['the key `__proto__`', JSON.parse('{"__proto__": 1}'), ['__proto__: Expected no excess property']],
		],
	});
});

describe('the value of a struct, such as the initial context', () => {
	check({
		schema: CelCompatibleObject,
		cases: [
			['an object of values', { currentActorIndex: 0, cells: ['', 'X'], done: false }, []],
			['an empty object', {}, []],
			['a list', [], [': Expected object']],
			['a string', 'context', [': Expected object']],
			['the key `__proto__` deeper in', JSON.parse('{"hand": {"__proto__": 1}}'), ['hand.__proto__: Expected no excess property']],
		],
	});
});
