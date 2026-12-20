/** A type as CEL knows it, and its spelling. */
import { describe, expect, it } from 'vitest';
import { type StructType, type Type, typeName } from '../type.ts';

const INT: Type = { kind: 'int' };
const CARD: StructType = { kind: 'struct', name: 'Card', fields: { rank: INT, suit: { kind: 'string' } } };
const list = (items: Type): Type => ({ kind: 'list', items });

describe('typeName: the CEL spelling of a type', () => {
	it.each<readonly [string, Type, string]>([
		['a string', { kind: 'string' }, 'string'],
		['a whole number', INT, 'int'],
		['a number with a fraction', { kind: 'double' }, 'double'],
		['true or false', { kind: 'bool' }, 'bool'],
		['a list', list(INT), 'list<int>'],
		['a list of lists', list(list({ kind: 'bool' })), 'list<list<bool>>'],
		['a struct is spelled by its name alone, not by its fields', CARD, 'Card'],
		['a list of structs', list(CARD), 'list<Card>'],
		['a struct with no fields', { kind: 'struct', name: 'Empty', fields: {} }, 'Empty'],
		['a struct named after where it is declared', { kind: 'struct', name: 'Context_lastTrick', fields: {} }, 'Context_lastTrick'],
	])('%s', (_label, type, expected) => {
		expect(typeName(type)).toBe(expected);
	});

	it('nests as deep as the type does', () => {
		const deep = Array.from({ length: 16 }).reduce<Type>((inner) => list(inner), CARD);
		expect(typeName(deep)).toBe(`${'list<'.repeat(16)}Card${'>'.repeat(16)}`);
	});

	it('gives the spelling CEL itself uses for a variable of that type', () => {
		// The validator compares these names with the ones CEL reports, so they must be CEL's own.
		expect(typeName(list({ kind: 'double' }))).toBe('list<double>');
		expect(typeName({ kind: 'bool' })).toBe('bool');
	});
});
