/** How a session ended: one whole number for each actor. */
import { describe, expect, it } from 'vitest';
import { resultOf } from '../result.ts';
import { toRunningState } from '../session_state.ts';
import { type Draft, failureOf, given, runnable, started } from './tomaton.ts';

/** The result of the small tomaton when its `result` is `expression`, for a session of three with the scores 4, 9 and 8, stopped in `state`. */
const resultWith = ({ expression = 'context.scores', state = 'over' }: { readonly expression?: string; readonly state?: string } = {}) => {
	const tomaton = runnable((draft: Draft) => (draft.mainFunction.result = expression));
	const sessionState = started(tomaton);
	const running = given(toRunningState({ tomaton, sessionState: { ...sessionState, context: { ...sessionState.context, scores: [4, 9, 8] } } }));
	return resultOf({ tomaton, running: { ...running, state } });
};
const AT = 'mainFunction.result';

describe('resultOf', () => {
	it.each<readonly [string, string, ReadonlyArray<number>]>([
		['a list kept in the context', 'context.scores', [4, 9, 8]],
		['a number worked out for each actor', 'actors.map(p, context.scores[p] * 2)', [8, 18, 16]],
		['one point for whoever has the most, none for the rest', 'actors.map(p, context.scores.all(other, other <= context.scores[p]) ? 1 : 0)', [0, 1, 0]],
		['the same for everyone: a draw', 'actors.map(p, 0)', [0, 0, 0]],
		['negative numbers', 'actors.map(p, 0 - context.scores[p])', [-4, -9, -8]],
	])('gives %s, as plain numbers', (_label, expression, expected) => {
		expect(given(resultWith({ expression }))).toEqual(expected);
	});

	it('reads the name of the state the session ended in', () => {
		const expression = "actors.map(p, state == 'over' ? context.scores[p] : -1)";
		expect(given(resultWith({ expression }))).toEqual([4, 9, 8]);
		expect(given(resultWith({ expression, state: 'abandoned' }))).toEqual([-1, -1, -1]);
	});

	describe('must have exactly one number for each actor, which only a session that ends can show', () => {
		it.each<readonly [string, string, string]>([
			['too few', '[1, 0]', 'must give one whole number for each of the 3 actors, but gives 2'],
			['too many', 'context.scores + [0]', 'must give one whole number for each of the 3 actors, but gives 4'],
			['none', '[]', 'must give one whole number for each of the 3 actors, but gives 0'],
		])('%s', (_label, expression, message) => {
			expect(failureOf(resultWith({ expression }))).toEqual({ failed: AT, message });
		});
	});

	it('fails the tomaton for a number too large for JSON to hold exactly', () => {
		expect(failureOf(resultWith({ expression: 'actors.map(p, 9007199254740993)' }))).toEqual({ failed: AT, message: 'integer is too large' });
	});

	it('fails the tomaton when the expression fails', () => {
		expect(failureOf(resultWith({ expression: 'actors.map(p, context.scores[p + 1])' }))).toEqual({ failed: AT, message: 'No such key: index out of bounds, index 3 >= size 3' });
	});
});
