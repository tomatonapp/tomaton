/** The initial action of a tomaton is a whole action: it complies with the tomaton's `actionSchema`. */
import { describe, expect, it } from 'vitest';
import { checkInitialAction } from '../initial_action.ts';
import { type Draft, checkable, reasonsFrom } from './tomaton.ts';

/** Why the initial action of the small tomaton is refused after `change`. */
const refusedAfter = (change: (tomaton: Draft) => void): ReadonlyArray<string> => reasonsFrom(checkInitialAction(checkable(change)));

type Case = readonly [label: string, change: (tomaton: Draft) => void, expected: ReadonlyArray<string>];
const check = (cases: ReadonlyArray<Case>): void => {
	it.each(cases)('%s', (_label, change, expected) => {
		expect(refusedAfter(change)).toEqual(expected);
	});
};

describe('checkInitialAction', () => {
	it('accepts the small tomaton', () => {
		expect(refusedAfter(() => {})).toEqual([]);
	});

	describe('every field is there, and no other', () => {
		check([
			['a field left out: an action is always whole', (tomaton) => (tomaton.initialAction = {}), ['initialAction.count: Missing key']],
			['a field the action does not declare', (tomaton) => (tomaton.initialAction.target = 1), ['initialAction.target: unknown key']],
		]);
	});

	describe('each value is of its field\'s kind and within its limits', () => {
		check([
			['text for a whole number', (tomaton) => (tomaton.initialAction.count = 'none'), ['initialAction.count: Expected number']],
			['a number above its range', (tomaton) => (tomaton.initialAction.count = 4), ['initialAction.count: Expected a value less than or equal to 3']],
			['a number below its range', (tomaton) => (tomaton.initialAction.count = -1), ['initialAction.count: Expected a value greater than or equal to 0']],
			['a number at its limit', (tomaton) => (tomaton.initialAction.count = 3), []],
		]);
	});

	it('checks it against an action written inline as well as one named in `$defs`', () => {
		const inline = (tomaton: Draft): void => {
			tomaton.actionSchema = { type: 'object', additionalProperties: false, required: ['target'], properties: { target: { type: 'integer', minimum: -1, maximum: 3 } } };
		};
		expect(
			refusedAfter((tomaton) => {
				inline(tomaton);
				tomaton.initialAction = { target: -1 };
			}),
		).toEqual([]);
		expect(refusedAfter(inline)).toEqual(['initialAction.count: unknown key', 'initialAction.target: Missing key']);
	});
});
