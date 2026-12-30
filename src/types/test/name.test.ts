import { Environment } from '@marcbachmann/cel-js';
import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { makeName, makeNameInScope, makeTypeName, recordByName } from '../name.ts';
import { readsAs } from './reads_as.ts';

const Name = makeName({ length: 64 });
const TypeName = makeTypeName({ length: 64 });

describe('a name', () => {
	const isReadAsName = (word: string): boolean => {
		try {
			return new Environment().parse(word).ast.op === 'id';
		} catch {
			return false;
		}
	};

	it.each(['score', 'round_2', 'takeOne', 'a'])('reads "%s"', (value) => {
		expect(readsAs({ schema: Name, value })).toBe('read');
	});

	it.each(['', 'a b', '_wanted', '2nd', 'é', 'Card', 'A'])('refuses "%s", as it is written', (value) => {
		expect(readsAs({ schema: Name, value })).toContain('must be letters, digits and "_"');
	});

	it('takes as many characters as it is made with, and no more', () => {
		expect(readsAs({ schema: Name, value: 'a'.repeat(64) })).toBe('read');
		expect(readsAs({ schema: Name, value: 'a'.repeat(65) })).toContain('must have 64 characters or fewer');
	});

	it.each(Object.getOwnPropertyNames(Object.prototype))('refuses "%s", which every JavaScript object has', (value) => {
		expect(readsAs({ schema: Name, value })).toContain(value.startsWith('_') ? 'must be letters, digits and "_"' : 'cannot be used as a name');
	});

	it('forbids in the spec only words that its pattern takes', () => {
		const { pattern, allOf } = Schema.toJsonSchemaDocument(Name).schema as unknown as { readonly pattern: string; readonly allOf: ReadonlyArray<{ readonly not: { readonly enum: ReadonlyArray<string> } }> };
		const words = allOf.flatMap(({ not }) => not.enum);
		expect(words).toContain('constructor');
		expect(words.filter((word) => !new RegExp(pattern).test(word))).toEqual([]);
	});

	it.each(['true', 'false', 'null', 'in', 'as', 'break', 'const', 'continue', 'else', 'for', 'function', 'if', 'import', 'let', 'loop', 'package', 'namespace', 'return', 'var', 'void', 'while', 'prototype'])(
		'refuses "%s", which the CEL library does not read as a name either',
		(value) => {
			expect(isReadAsName(value)).toBe(false);
			expect(readsAs({ schema: Name, value })).toContain('cannot be used as a name');
		},
	);
});

describe('the name of an input or a function', () => {
	const NameInScope = makeNameInScope({ length: 64 });

	/** What the library has under a bare name. A type it knows is a variable there. */
	const namesOfLibrary = (): ReadonlyArray<string> => {
		const { functions, variables } = new Environment().getDefinitions();
		return [...new Set([...functions.filter(({ receiverType }) => !receiverType), ...variables].map(({ name }) => name))];
	};

	it.each(['context', 'top', 'actorIndex', 'sizes'])('reads "%s"', (value) => {
		expect(readsAs({ schema: NameInScope, value })).toBe('read');
	});

	it.each(['ctx', 'to'])('refuses "%s", which is ours', (value) => {
		expect(readsAs({ schema: NameInScope, value })).toContain('is a name of ours');
	});

	it.each([...namesOfLibrary(), 'matches'])('refuses "%s", which CEL has', (value) => {
		expect(readsAs({ schema: NameInScope, value })).toContain('is a name CEL has already');
	});

	it.each(['ctx', 'to', 'size', 'type'])('lets anything else be called "%s"', (value) => {
		expect(readsAs({ schema: Name, value })).toBe('read');
	});

	it('refuses no name CEL no longer has', () => {
		const { allOf } = Schema.toJsonSchemaDocument(NameInScope).schema as unknown as { readonly allOf: ReadonlyArray<{ readonly not: { readonly enum: ReadonlyArray<string> } }> };
		expect([...(allOf.at(-1)?.not.enum ?? [])].sort()).toEqual([...new Set([...namesOfLibrary(), 'matches', 'ctx', 'to'])].sort());
	});
});

describe('the name of a type', () => {
	it.each(['Card', 'Round_2', 'AB', 'Constructor'])('reads "%s"', (value) => {
		expect(readsAs({ schema: TypeName, value })).toBe('read');
	});

	it.each(['card', 'a b', '_Card', '2nd', 'É', 'constructor', 'list'])('refuses "%s", as it is written', (value) => {
		expect(readsAs({ schema: TypeName, value })).toContain('and start with a capital letter');
	});

	it('has two letters or more, since one is any type, and no more than it is made with', () => {
		expect(readsAs({ schema: TypeName, value: 'A' })).toContain('needs two letters or more');
		expect(readsAs({ schema: TypeName, value: 'A'.repeat(64) })).toBe('read');
		expect(readsAs({ schema: TypeName, value: 'A'.repeat(65) })).toContain('must have 64 characters or fewer');
	});
});

it('recordByName holds each value under a name', () => {
	const schema = recordByName({ name: Name, value: Schema.Int });
	expect(readsAs({ schema, value: { score: 1 } })).toBe('read');
	expect(readsAs({ schema, value: { _score: 1 } })).toContain('["_score"]');
	expect(readsAs({ schema, value: { score: 'x' } })).toContain('["score"]');
});
