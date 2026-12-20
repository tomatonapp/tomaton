/** The initial context of a tomaton complies with the type declared for it, and is not too large to store. */
import { describe, expect, it } from 'vitest';
import { checkInitialContext } from '../initial_context.ts';
import { type Draft, checkable, reasonsFrom } from './tomaton.ts';

/** Why the initial context of the small tomaton is refused after `change`. */
const refusedAfter = (change: (tomaton: Draft) => void): ReadonlyArray<string> => reasonsFrom(checkInitialContext(checkable(change)));

const start = (tomaton: Draft): Draft => tomaton.mainFunction.initialContext;
const AT = 'mainFunction.initialContext';
type Case = readonly [label: string, change: (tomaton: Draft) => void, expected: ReadonlyArray<string>];
const check = (cases: ReadonlyArray<Case>): void => {
	it.each(cases)('%s', (_label, change, expected) => {
		expect(refusedAfter(change)).toEqual(expected);
	});
};

describe('checkInitialContext', () => {
	it('accepts the small tomaton', () => {
		expect(refusedAfter(() => {})).toEqual([]);
	});

	describe('every field is there, and no other', () => {
		check([
			['a field left out: nothing in a tomaton is absent', (tomaton) => delete start(tomaton).currentActorIndex, [`${AT}.currentActorIndex: Missing key`]],
			['a list left out, where an empty one was meant', (tomaton) => delete start(tomaton).hands, [`${AT}.hands: Missing key`]],
			['a field the type does not declare', (tomaton) => (start(tomaton).scene = 1), [`${AT}.scene: unknown key`]],
			['nothing at all', (tomaton) => (tomaton.mainFunction.initialContext = {}), ['deck', 'hands', 'scores', 'currentActorIndex', 'note', 'top', 'over'].map((field) => `${AT}.${field}: Missing key`)],
		]);
	});

	describe('each value has the kind its field declares', () => {
		check([
			['text for a whole number', (tomaton) => (start(tomaton).currentActorIndex = 'first'), [`${AT}.currentActorIndex: Expected number`]],
			['a fraction for a whole number', (tomaton) => (start(tomaton).currentActorIndex = 0.5), [`${AT}.currentActorIndex: Expected an integer`]],
			['a whole number for text', (tomaton) => (start(tomaton).note = 1), [`${AT}.note: Expected string`]],
			['0 for false', (tomaton) => (start(tomaton).over = 0), [`${AT}.over: Expected boolean`]],
			['one item for a list', (tomaton) => (start(tomaton).scores = 0), [`${AT}.scores: Expected array`]],
			['a list for a struct, which is named by its type', (tomaton) => (start(tomaton).top = []), [`${AT}.top: Expected Card`]],
		]);
	});

	describe('each value is within the limits its field declares', () => {
		check([
			['a number above its range', (tomaton) => (start(tomaton).currentActorIndex = 4), [`${AT}.currentActorIndex: Expected a value less than or equal to 3`]],
			['a number below its range', (tomaton) => (start(tomaton).currentActorIndex = -1), [`${AT}.currentActorIndex: Expected a value greater than or equal to 0`]],
			['text longer than allowed', (tomaton) => (start(tomaton).note = 'x'.repeat(21)), [`${AT}.note: Expected a string with at most 20 code points`]],
			['text exactly as long as allowed', (tomaton) => (start(tomaton).note = 'x'.repeat(20)), []],
			['a list longer than allowed', (tomaton) => (start(tomaton).scores = [0, 0, 0, 0, 0]), [`${AT}.scores: Expected a value with a length of at most 4`]],
			['a list exactly as long as allowed', (tomaton) => (start(tomaton).scores = [0, 0, 0, 0]), []],
		]);
	});

	describe('values inside values are checked where they are', () => {
		check([
			['a struct with a field missing', (tomaton) => delete start(tomaton).top.suit, [`${AT}.top.suit: Missing key`]],
			['a struct with a field it does not have', (tomaton) => (start(tomaton).top.colour = 'red'), [`${AT}.top.colour: unknown key`]],
			['a struct in a list, of a named type, outside its range', (tomaton) => (start(tomaton).deck[1].rank = 14), [`${AT}.deck.1.rank: Expected a value less than or equal to 13`]],
			['a struct in a list with a value outside its fixed ones', (tomaton) => (start(tomaton).deck[0].suit = 'clubs'), [`${AT}.deck.0.suit: Expected "hearts" | "spades"`]],
			['a struct two lists deep', (tomaton) => (start(tomaton).hands = [[], [{ rank: 0, suit: 'hearts' }]]), [`${AT}.hands.1.0.rank: Expected a value greater than or equal to 1`]],
			['an inner list longer than allowed', (tomaton) => (start(tomaton).hands = [Array(53).fill({ rank: 1, suit: 'hearts' })]), [`${AT}.hands.0: Expected a value with a length of at most 52`]],
		]);
	});

	it('reports everything wrong with the initial context at once, because one schema finds it all', () => {
		expect(
			refusedAfter((tomaton) => {
				start(tomaton).currentActorIndex = 9;
				start(tomaton).note = 5;
				delete start(tomaton).over;
				start(tomaton).deck[0].rank = 0;
			}),
		).toEqual([
			`${AT}.deck.0.rank: Expected a value greater than or equal to 1`,
			`${AT}.currentActorIndex: Expected a value less than or equal to 3`,
			`${AT}.note: Expected string`,
			`${AT}.over: Missing key`,
		]);
	});

	describe('its size', () => {
		/** Gives the context a `log` of up to 1,000 lines of up to 1,000 characters, holding `lines` of them. */
		const withLog = (lines: number) => (tomaton: Draft): void => {
			tomaton.mainFunction.contextSchema.properties.log = { type: 'array', maxItems: 1000, items: { type: 'string', maxLength: 1000 } };
			tomaton.mainFunction.contextSchema.required.push('log');
			start(tomaton).log = Array(lines).fill('x'.repeat(1000));
		};

		it('may be what the type allows, up to 512 KB', () => {
			expect(refusedAfter(withLog(500))).toEqual([]);
		});

		it('is refused past 512 KB, even though every value is within the limits of its type', () => {
			const lines = refusedAfter(withLog(600));
			expect(lines).toHaveLength(1);
			expect(lines[0]).toMatch(/^mainFunction\.initialContext: the context may take at most 524288 bytes as JSON without whitespace, and this one takes \d+$/);
		});

		it('is looked at after the values: data that is both wrong and too large is reported as wrong', () => {
			expect(
				refusedAfter((tomaton) => {
					withLog(600)(tomaton);
					start(tomaton).currentActorIndex = 9;
				}),
			).toEqual([`${AT}.currentActorIndex: Expected a value less than or equal to 3`]);
		});
	});
});
