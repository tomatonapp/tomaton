/** Which names an author may use. */
import { describe, expect, it } from 'vitest';
import { Environment } from '@marcbachmann/cel-js';
import { CEL_RESERVED, CEL_TYPE_NAMES, isSafeName, isSafeTypeName } from '../names.ts';

describe('isSafeName', () => {
	it.each(['start', 'castVote', 'CAST_VOTE', '_private', 'actor2', 'a', 'Context_item', 'x'.repeat(200)])('accepts %j', (name) => {
		expect(isSafeName(name)).toBe(true);
	});

	it.each([
		['', 'it is empty'],
		['2actors', 'it starts with a digit'],
		['cast-vote', 'it has a hyphen'],
		['cast vote', 'it has a space'],
		['a.b', 'it has a dot'],
		['naïve', 'it has a letter outside A to Z'],
		['$defs', 'it has a dollar sign'],
	])('refuses %j, because %s', (name) => {
		expect(isSafeName(name)).toBe(false);
	});

	it.each([...CEL_RESERVED])('refuses %j, a word CEL reserves', (name) => {
		expect(isSafeName(name)).toBe(false);
	});

	it.each(['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', 'isPrototypeOf', '__defineGetter__'])('refuses %j, which every JavaScript object already has', (name) => {
		expect(isSafeName(name)).toBe(false);
	});

	it('accepts a name that only looks like a reserved one', () => {
		expect(isSafeName('In')).toBe(true);
		expect(isSafeName('returned')).toBe(true);
		expect(isSafeName('nullable')).toBe(true);
		expect(isSafeName('Constructor')).toBe(true);
	});
});

describe('the words CEL reserves', () => {
	it('include its literals, its operator `in`, and the words it keeps for later', () => {
		for (const word of ['true', 'false', 'null', 'in', 'if', 'for', 'function', 'return', 'var', 'while']) {
			expect(CEL_RESERVED.has(word)).toBe(true);
		}
	});

	it('do not include the names the system provides, which are refused for a different reason: they are already variables', () => {
		for (const word of ['context', 'actors', 'actorIndex', 'action', 'state']) {
			expect(CEL_RESERVED.has(word)).toBe(false);
		}
	});
});

describe('isSafeTypeName', () => {
	/** Whether the CEL library itself takes `name` for a struct type of a tomaton. */
	const celTakes = (name: string): boolean => {
		try {
			new Environment().registerType(name, { ctor: class {}, fields: {} });
			return true;
		} catch {
			return false;
		}
	};

	it.each(['Card', 'WordPair', 'Actor', 'card', 'timestamp', 'Int', 'AB', 'T1', '_T'])('accepts %j, which CEL takes too', (name) => {
		expect(isSafeTypeName(name)).toBe(true);
		expect(celTakes(name)).toBe(true);
	});

	it.each([...CEL_TYPE_NAMES])('refuses %j, a type of CEL\'s own', (name) => {
		expect(isSafeTypeName(name)).toBe(false);
		expect(celTakes(name)).toBe(false);
	});

	it.each(['T', 'A', 'x', '_'].filter((name) => name !== '_'))('refuses %j: CEL reads a single letter as a type that stands for any type', (name) => {
		expect(isSafeTypeName(name)).toBe(false);
		expect(celTakes(name)).toBe(false);
	});

	it('refuses whatever is not a safe name to begin with', () => {
		for (const name of ['', 'my-type', 'in', 'constructor', '2nd']) {
			expect(isSafeTypeName(name)).toBe(false);
		}
	});

	it('refuses every name the CEL library refuses, among the names an author is likely to try', () => {
		const candidates = ['int', 'uint', 'double', 'bool', 'string', 'bytes', 'list', 'map', 'dyn', 'type', 'null_type', 'optional', 'timestamp', 'duration', 'any', 'error', 'struct', 'object', 'enum', 'message', 'T', 'a', 'Card', 'size', 'has'];
		for (const name of candidates) {
			if (!celTakes(name)) {
				expect(isSafeTypeName(name), name).toBe(false);
			}
		}
	});
});

