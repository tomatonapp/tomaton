/** The whole definition: the sections put together. */
import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import oddWordJson from '../../../test/odd-word.json' with { type: 'json' };
import { Definition, MAX_CONTEXT_BYTES, MAX_TOMATON_BYTES, MAX_VIEWS_PER_STOP, SCHEMA_VERSION } from '../index.ts';
import { reasonLinesOf } from './reason_lines.ts';

/** What the schema says about Odd Word after `change`. */
const reasonLinesAfter = (change: (tomaton: any) => void): ReadonlyArray<string> => {
	const tomaton = structuredClone(oddWordJson);
	change(tomaton);
	return reasonLinesOf({ schema: Definition, value: tomaton });
};

describe('a definition', () => {
	it('accepts the example tomaton', () => {
		expect(reasonLinesAfter(() => {})).toEqual([]);
	});

	it('gives the tomaton back typed, with nothing changed', () => {
		const tomaton = Schema.decodeUnknownSync(Definition)(oddWordJson);
		expect(tomaton).toEqual(oddWordJson);
		expect(tomaton.initFunction.states.start?.type).toBe('transient');
		expect(tomaton.mainFunction.states.start?.type).toBe('wait');
	});

	it.each(['schemaVersion', 'actors', 'actionSchema', 'initialAction', 'initFunction', 'mainFunction'])('requires `%s`', (key) => {
		expect(reasonLinesAfter((tomaton) => delete tomaton[key])).toEqual([`${key}: Missing key`]);
	});

	it('does not require `$defs`', () => {
		expect(reasonLinesAfter((tomaton) => (tomaton.$defs = {}))).toEqual([]);
	});

	it.each([
		['functions beside the main one', 'functions'],
		['a version', 'version'],
		['a description', 'description'],
		['actions by name: a tomaton has one action, `actionSchema`', 'actions'],
	])('has no %s', (_label, key) => {
		expect(reasonLinesAfter((tomaton) => (tomaton[key] = {}))).toEqual([`${key}: Expected no excess property`]);
	});

	it('reports everything wrong with the shape at once', () => {
		expect(
			reasonLinesAfter((tomaton) => {
				tomaton.extra = 1;
				delete tomaton.actionSchema;
				tomaton.actors.min = 0;
			}),
		).toEqual(['extra: Expected no excess property', 'actors.min: Expected a value between 1 and 100', 'actionSchema: Missing key']);
	});

	it.each([[null], ['a tomaton'], [[]], [42]])('refuses %j, which is not an object', (value) => {
		expect(reasonLinesOf({ schema: Definition, value })).toEqual([': Expected object']);
	});
});

describe('the version of the format', () => {
	it('is 1: nothing has been released', () => {
		expect(SCHEMA_VERSION).toBe(1);
	});

	it.each<readonly [string, unknown, ReadonlyArray<string>]>([
		['the one version this validator reads', 1, []],
		['a later version, which this validator does not know', 2, ['schemaVersion: Expected 1']],
		['the number written as text', '1', ['schemaVersion: Expected 1']],
		['a version with parts', '1.0.0', ['schemaVersion: Expected 1']],
		['true', true, ['schemaVersion: Expected 1']],
		['null', null, ['schemaVersion: Expected 1']],
	])('%s', (_label, version, expected) => {
		expect(reasonLinesAfter((tomaton) => (tomaton.schemaVersion = version))).toEqual(expected);
	});

	it('must be written: a tomaton does not get a version by leaving it out', () => {
		expect(reasonLinesAfter((tomaton) => delete tomaton.schemaVersion)).toEqual(['schemaVersion: Missing key']);
	});

	it('is not the tomaton\'s own version, which a tomaton does not carry', () => {
		expect(reasonLinesAfter((tomaton) => (tomaton.version = 3))).toEqual(['version: Expected no excess property']);
	});
});

describe("a tomaton's name", () => {
	it('is not part of a tomaton: its title is words for people, in an app\'s display strings', () => {
		expect(reasonLinesAfter((tomaton) => (tomaton.name = 'Odd Word'))).toEqual(['name: Expected no excess property']);
	});
});

describe('the sizes the validator checks', () => {
	it('are 1 MB for a tomaton and 512 KB for its context', () => {
		expect(MAX_TOMATON_BYTES).toBe(1024 * 1024);
		expect(MAX_CONTEXT_BYTES).toBe(512 * 1024);
	});
});

describe('the views shown', () => {
	it('are at most 10 to one viewer from one stop of the tomaton to the next', () => {
		expect(MAX_VIEWS_PER_STOP).toBe(10);
	});
});
