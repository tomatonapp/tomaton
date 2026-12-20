/** The result: how the session ended, as one whole number for each actor. */
import { describe, expect, it } from 'vitest';
import { checkResult } from '../result.ts';
import { IMPURE_ONLY_IN_ASSIGNS, checkable, reasonsFrom } from './tomaton.ts';

/** Why `result` is refused, when the small tomaton has this one. */
const refused = (result: string): ReadonlyArray<string> => {
	return reasonsFrom(checkResult(checkable((tomaton) => (tomaton.mainFunction.result = result))));
};

const AT = 'mainFunction.result';

describe('checkResult', () => {
	it.each([
		['a list kept in the context', 'context.scores'],
		['a number worked out for each actor', 'actors.map(p, context.scores[p] * 2)'],
		['one point for one actor, none for the rest', 'actors.map(p, p == context.currentActorIndex ? 1 : 0)'],
		['the same score for everyone', 'actors.map(p, 0)'],
		['a score for a one-actor tomaton', '[size(context.deck)]'],
		['a result that depends on the state the session ended in', "actors.map(p, state == 'over' ? context.scores[p] : 0)"],
		['a result that uses a pure function', 'actors.map(p, sum(context.hands[p].map(card, card.rank)))'],
		['a result with a value named inside it', 'cel.bind(best, context.scores.filter(s, context.scores.all(o, o <= s))[0], actors.map(p, context.scores[p] == best ? 1 : 0))'],
		// Whether it has one number for each actor depends on how many take part, so it is known only when the session ends.
		['an empty list, which only a session that ends can show to be too short', '[]'],
		['a list written out, whatever its length', '[1, 0, 0]'],
	])('accepts %s', (_label, result) => {
		expect(refused(result)).toEqual([]);
	});

	it.each<readonly [string, string, string]>([
		['one number, not one for each actor', 'context.currentActorIndex', `${AT}: must produce list<int>, but produces int`],
		['a name, not a score', "'ann'", `${AT}: must produce list<int>, but produces string`],
		['a list of names', "actors.map(p, 'ann')", `${AT}: must produce list<int>, but produces list<string>`],
		['a list of true and false', 'actors.map(p, p == context.currentActorIndex)', `${AT}: must produce list<int>, but produces list<bool>`],
		['a list of fractions', 'actors.map(p, 0.5)', `${AT}: must produce list<int>, but produces list<double>`],
		['a list of lists', 'context.hands.map(hand, hand.map(card, card.rank))', `${AT}: must produce list<int>, but produces list<list<int>>`],
		['true or false', 'context.over', `${AT}: must produce list<int>, but produces bool`],
		['a list hidden with `dyn`', 'dyn(context.scores)', `${AT}: must produce list<int>, but produces dyn`],
		['an expression that does not compile', 'context.points', `${AT}: No such key: points`],
	])('refuses %s', (_label, result, expected) => {
		expect(refused(result)).toEqual([expected]);
	});

	describe('is the same for everyone who looks', () => {
		it('so it cannot read who is looking', () => {
			expect(refused('actors.map(p, p == actorIndex ? 1 : 0)')).toEqual([`${AT}: Unknown variable: actorIndex`]);
		});

		it('nor an action', () => {
			expect(refused('actors.map(p, action.count)')).toEqual([`${AT}: Unknown variable: action`]);
		});

		it('nor can it call an impure function, which would give each look a different result', () => {
			expect(refused('actors.map(p, random(0, 9))')).toEqual([`${AT}: ${IMPURE_ONLY_IN_ASSIGNS}`]);
			expect(refused('shuffle(context.scores)')).toEqual([`${AT}: ${IMPURE_ONLY_IN_ASSIGNS}`]);
		});
	});
});
