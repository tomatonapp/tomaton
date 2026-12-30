import { describe, expect, expectTypeOf, it } from 'vitest';
import { anyNameOf, type CelObject, type CelValue, makeCelObjectSchema, makeCelValueSchema, makeDescription, makeFunctionValueSchema, referredBy, typeUsedBy } from '../cel_schema.ts';
import { makeName } from '../name.ts';
import { readsAs } from './reads_as.ts';

const description = makeDescription({ length: 20 });
const CelValueSchema = makeCelValueSchema(description);
const FunctionValueSchema = makeFunctionValueSchema(CelValueSchema);
const CelObjectSchema = makeCelObjectSchema({ name: makeName({ length: 64 }), value: CelValueSchema, description });

describe('CelValueSchema', () => {
	it.each([
		{ type: 'integer' },
		{ type: 'string' },
		{ type: 'array', items: { type: 'array', items: { $ref: '#/$defs/Card' } } },
	])('reads a type that has one CEL type: %j', (value) => {
		expect(readsAs({ schema: CelValueSchema, value })).toBe('read');
	});

	it.each([
		{ anyOf: [{ type: 'integer' }, { type: 'string' }] },
		{ type: 'null' },
		{ type: 'object', additionalProperties: { type: 'integer' } },
		{ type: 'array', prefixItems: [{ type: 'integer' }] },
		{ type: 'array', items: { type: 'null' } },
		{ type: 'object', properties: { rank: { type: 'integer' } }, required: ['rank'], additionalProperties: false },
	])('refuses one that has none, or has no name: %j', (value) => {
		expect(readsAs({ schema: CelValueSchema, value })).not.toBe('read');
	});

	it.each([
		{ value: { type: 'integr' }, says: 'one of integer, number, boolean, string, array' },
		{ value: { type: 'toString' }, says: 'one of integer' },
		{ value: { type: 'object', properties: {} }, says: 'must be declared in "$defs"' },
		{ value: { type: 'integer', format: 'int32' }, says: '["format"]' },
		{ value: { type: 'array', items: { type: 'null' } }, says: '["items"]' },
		{ value: 3, says: 'must be a JSON Schema' },
	])('says what is wrong with the form that was meant: $value', ({ value, says }) => {
		expect(readsAs({ schema: CelValueSchema, value })).toContain(says);
	});

	it.each([
		{ type: 'integer', minimum: 0 },
		{ type: 'integer', minimum: -1, maximum: 1 },
		{ type: 'integer', minimum: 3, maximum: 3 },
		{ type: 'number', minimum: 0.5, maximum: 1.5 },
		{ type: 'string', maxLength: 0 },
		{ type: 'string', enum: ['S', 'H'] },
		{ type: 'string', enum: [''], maxLength: 3 },
		{ type: 'array', items: { type: 'integer', maximum: 9 }, maxItems: 3 },
	])('reads the limits of a type: %j', (value) => {
		expect(readsAs({ schema: CelValueSchema, value })).toBe('read');
	});

	it.each([
		{ type: 'integer' },
		{ type: 'number' },
		{ type: 'boolean' },
		{ type: 'string' },
		{ type: 'array', items: { type: 'integer', description: 'a rank' } },
		{ $ref: '#/$defs/Card' },
	])('reads what a type is described as, up to its limit: %j', (type) => {
		expect(readsAs({ schema: CelValueSchema, value: { ...type, description: 'x'.repeat(20) } })).toBe('read');
		expect(readsAs({ schema: CelValueSchema, value: { ...type, description: 'x'.repeat(21) } })).toContain('a description must have 20 characters or fewer\n  at ["description"]');
		expect(readsAs({ schema: CelValueSchema, value: { ...type, description: 3 } })).toContain('["description"]');
	});

	it.each([
		{ why: 'a range that no number is in', value: { type: 'integer', minimum: 2, maximum: 1 }, says: 'must not be less than "minimum"\n  at ["maximum"]' },
		{ why: 'a limit of an integer that is not whole', value: { type: 'integer', minimum: 0.5 }, says: '["minimum"]' },
		{ why: 'a limit past what an integer may be', value: { type: 'integer', maximum: 2 ** 53 }, says: '["maximum"]' },
		{ why: 'a limit that is no number', value: { type: 'number', maximum: '9' }, says: '["maximum"]' },
		{ why: 'a length below zero', value: { type: 'string', maxLength: -1 }, says: '["maxLength"]' },
		{ why: 'a number of items that is not whole', value: { type: 'array', items: { type: 'integer' }, maxItems: 1.5 }, says: '["maxItems"]' },
		{ why: 'a limit of another type', value: { type: 'string', maximum: 3 }, says: '["maximum"]' },
		{ why: 'a list of no text', value: { type: 'string', enum: [] }, says: '["enum"]' },
		{ why: 'a list with one text twice', value: { type: 'string', enum: ['S', 'S'] }, says: '["enum"]' },
		{ why: 'a list of numbers', value: { type: 'string', enum: [1, 2] }, says: '["enum"][0]' },
		{ why: 'a list for another type', value: { type: 'integer', enum: [1, 2] }, says: '["enum"]' },
		{ why: 'a limit that there is not', value: { type: 'string', minLength: 1 }, says: '["minLength"]' },
	])('refuses $why', ({ value, says }) => {
		expect(readsAs({ schema: CelValueSchema, value })).toContain(says);
	});
});

describe('CelObjectSchema', () => {
	const CARD = { type: 'object', properties: { suit: { type: 'string' }, rank: { type: 'integer' } }, required: ['suit', 'rank'], additionalProperties: false };

	it('reads an object with fixed fields', () => {
		expect(readsAs({ schema: CelObjectSchema, value: CARD })).toBe('read');
	});

	it('reads what an object is described as, and a field named `description`', () => {
		expect(readsAs({ schema: CelObjectSchema, value: { ...CARD, description: 'a card' } })).toBe('read');
		expect(readsAs({ schema: CelObjectSchema, value: { ...CARD, description: 'x'.repeat(21) } })).toContain('["description"]');
		expect(readsAs({ schema: CelObjectSchema, value: { ...CARD, properties: { description: { type: 'string' } }, required: ['description'] } })).toBe('read');
	});

	it.each([
		{ type: 'integer' },
		{ ...CARD, additionalProperties: true },
		{ ...CARD, properties: { card: CARD } },
	])('refuses what is no object, has open fields, or holds an object written out in place: %j', (value) => {
		expect(readsAs({ schema: CelObjectSchema, value })).not.toBe('read');
	});
});

describe('CelObjectSchema.required', () => {
	it('is in the order of the properties, each once', () => {
		const properties = { suit: { type: 'string' }, rank: { type: 'integer' } };
		const reading = (required: ReadonlyArray<string>) => readsAs({ schema: CelObjectSchema, value: { type: 'object', properties, required, additionalProperties: false } });
		expect(reading(['suit', 'rank'])).toBe('read');
		expect(reading(['rank', 'suit'])).toContain('must list each field once, in the order of "properties"');
		expect(reading(['suit', 'rank', 'rank'])).toContain('must list each field once, in the order of "properties"');
	});

	const holding = (required: ReadonlyArray<string>) => ({ type: 'object', properties: { suit: { type: 'string' } }, required, additionalProperties: false });

	it.each([
		{ value: holding([]), says: 'must list every field, and "suit" is left out' },
		{ value: holding(['suit', 'rank']), says: 'lists "rank", which is not in "properties"' },
	])('lists every field and nothing else: $says', ({ value, says }) => {
		expect(readsAs({ schema: CelObjectSchema, value })).toContain(says);
		expect(readsAs({ schema: CelObjectSchema, value })).toContain('["required"]');
	});
});

describe('anyNameOf', () => {
	it('names the any type, in a list too, and nothing else', () => {
		expect(anyNameOf({ type: 'any', name: 'A' })).toBe('A');
		expect(anyNameOf({ type: 'array', items: { type: 'any', name: 'B' } })).toBe('B');
		expect(anyNameOf({ type: 'array', items: { type: 'integer' } })).toBeUndefined();
	});
});

describe('typeUsedBy', () => {
	const card = { $ref: '#/$defs/Card' } as const;

	it('names the object type a schema is or is a list of, and nothing else', () => {
		expect(referredBy(card)).toBe('Card');
		expect(typeUsedBy(card)).toBe('Card');
		expect(typeUsedBy({ type: 'array', items: { type: 'array', items: card } })).toBe('Card');
		expect(typeUsedBy({ type: 'array', items: { type: 'integer' } })).toBeUndefined();
		expect(typeUsedBy({ type: 'any', name: 'A' })).toBeUndefined();
	});
});

describe('FunctionValueSchema', () => {
	const any = { type: 'any', name: 'A' };

	it.each([any, { type: 'array', items: any }, { type: 'integer' }, { type: 'array', items: { $ref: '#/$defs/Card' } }])('reads %j', (value) => {
		expect(readsAs({ schema: FunctionValueSchema, value })).toBe('read');
	});

	it.each([
		{ value: { type: 'any' }, says: '["name"]' },
		{ value: { type: 'any', name: 'Card' }, says: '["name"]' },
		{ value: { type: 'any', name: 'a' }, says: '["name"]' },
		{ value: { type: 'array', items: { type: 'any' } }, says: '["items"]["name"]' },
		{ value: { type: 'array', items: any, maxItems: 3 }, says: '["maxItems"]' },
		{ value: { type: 'array', items: { type: 'array', items: any } }, says: '["items"]["items"]' },
		{ value: { type: 'null' }, says: 'one of integer' },
	])('refuses $value', ({ value, says }) => {
		expect(readsAs({ schema: FunctionValueSchema, value })).toContain(says);
	});

	it('is the one place for any type: a field of an object has none', () => {
		expect(readsAs({ schema: CelValueSchema, value: any })).not.toBe('read');
		expect(readsAs({ schema: CelValueSchema, value: { type: 'array', items: any } })).not.toBe('read');
	});
});

describe('the values', () => {
	it('count an object among them, and no null', () => {
		expectTypeOf<CelObject>().toExtend<CelValue>();
		expectTypeOf<null>().not.toExtend<CelValue>();
	});
});
