/** The `actors` section. */
import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { MAX_ACTORS, actors } from '../actors.ts';
import { type Case, reasonLinesOf } from './reason_lines.ts';

const Section = Schema.Struct({ actors });
const RANGE = `Expected a value between 1 and ${MAX_ACTORS}`;

describe('actors', () => {
	it('allows up to 100', () => {
		expect(MAX_ACTORS).toBe(100);
	});

	it.each<Case>([
		['a range', { actors: { min: 3, max: 8 } }, []],
		['a one-actor tomaton', { actors: { min: 1, max: 1 } }, []],
		['the most there can be', { actors: { min: 1, max: MAX_ACTORS } }, []],
		// Comparing the two is a rule about two keys at once, which `validateTomaton` checks.
		['`min` above `max`, which only the validator refuses', { actors: { min: 5, max: 2 } }, []],
		['the section is required', {}, ['actors: Missing key']],
		['`min` is required', { actors: { max: 4 } }, ['actors.min: Missing key']],
		['`max` is required', { actors: { min: 2 } }, ['actors.max: Missing key']],
		['no actors, and too many, both reported', { actors: { min: 0, max: MAX_ACTORS + 1 } }, [`actors.min: ${RANGE}`, `actors.max: ${RANGE}`]],
		['half an actor', { actors: { min: 1.5, max: 2 } }, ['actors.min: Expected an integer']],
		['a count written as text', { actors: { min: '2', max: 4 } }, ['actors.min: Expected number']],
		['another key', { actors: { min: 2, max: 4, exact: 3 } }, ['actors.exact: Expected no excess property']],
		['a single number', { actors: 4 }, ['actors: Expected object']],
	])('%s', (_label, value, expected) => {
		expect(reasonLinesOf({ schema: Section, value })).toEqual(expected);
	});
});
