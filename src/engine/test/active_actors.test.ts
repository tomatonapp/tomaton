/** Who is active: the `activeActors` of the state that waits. */
import { describe, expect, it } from 'vitest';
import type { ValidTomaton } from '../../validator/valid_tomaton.ts';
import { activeActorsOf, checkIsActive, checkSomeoneIsActive, waitStateOf } from '../active_actors.ts';
import { type SessionState, toRunningState } from '../session_state.ts';
import { failureOf, given, runnable, started } from './tomaton.ts';

const START = 'mainFunction.states.start';
const ACTIVE_ACTORS = `${START}.activeActors`;
const NOBODY_MAY_SEND = 'the tomaton waits here, but "activeActors" names nobody, so nobody could ever send anything';

const sessionState = started();
/** A session of three, in `start`, where actor 1 is the current actor and actors 0 and 2 have points. */
const actorOneCurrent: SessionState = { ...sessionState, context: { ...sessionState.context, currentActorIndex: 1, scores: [4, 0, 8] } };

/** The small tomaton with `activeActors` of its `start` written as `expression`. */
const withActiveActors = (expression: string): ValidTomaton =>
	runnable((draft) => {
		draft.mainFunction.states.start.activeActors = expression;
	});

/**
 * The small tomaton, read as it is, with `activeActors` of its `start` then
 * changed to `expression`: one the validator would refuse, to see that it is
 * not run as if it had passed.
 */
const withUncheckedActiveActors = (expression: string): ValidTomaton => {
	const tomaton = runnable();
	const { mainFunction } = tomaton.definition;
	const start = { ...mainFunction.states.start, activeActors: expression };
	return { ...tomaton, definition: { ...tomaton.definition, mainFunction: { ...mainFunction, states: { ...mainFunction.states, start } } } } as ValidTomaton;
};

/** A session where actor 1 is the current actor, taken up for `tomaton`. */
const runningOf = ({ tomaton, at = actorOneCurrent }: { readonly tomaton: ValidTomaton; readonly at?: SessionState }) => ({ tomaton, running: given(toRunningState({ tomaton, sessionState: at })) });

describe('waitStateOf', () => {
	it('gives the state the session waits in', () => {
		const tomaton = runnable();
		expect(waitStateOf(runningOf({ tomaton }))).toBe(tomaton.definition.mainFunction.states.start);
	});

	it('gives nothing when the session is over', () => {
		const tomaton = runnable();
		expect(waitStateOf(runningOf({ tomaton, at: { ...actorOneCurrent, state: 'over', result: [0, 0, 0] } }))).toBeUndefined();
	});
});

describe('activeActorsOf', () => {
	const activeWith = (expression: string) => activeActorsOf(runningOf({ tomaton: withActiveActors(expression) }));

	it.each<readonly [string, string, ReadonlyArray<number>]>([
		['the current actor', '[context.currentActorIndex]', [1]],
		['anyone', 'actors', [0, 1, 2]],
		['those the context picks out', 'actors.filter(p, context.scores[p] > 0)', [0, 2]],
		['everyone but one', 'actors.filter(p, p != context.currentActorIndex)', [0, 2]],
		['nobody, written out', '[]', []],
		['nobody, when no actor passes the filter', 'actors.filter(p, context.scores[p] > 100)', []],
		['an actor named twice, as written', '[context.currentActorIndex, context.currentActorIndex]', [1, 1]],
		['the actors in the order the expression gives them', '[2, 0]', [2, 0]],
	])('gives %s, as plain numbers', (_label, expression, expected) => {
		expect(given(activeWith(expression))).toEqual(expected);
	});

	it('reads the context as it is now', () => {
		const tomaton = runnable();
		const later = runningOf({ tomaton, at: { ...sessionState, context: { ...sessionState.context, currentActorIndex: 2 } } });
		expect(given(activeActorsOf(later))).toEqual([2]);
	});

	it('gives nobody when the session is over', () => {
		const tomaton = runnable();
		expect(given(activeActorsOf(runningOf({ tomaton, at: { ...actorOneCurrent, state: 'over', result: [0, 0, 0] } })))).toEqual([]);
	});

	describe('fails the tomaton when it names someone who is not an actor of the session', () => {
		it.each<readonly [string, string, string]>([
			['an index past the last actor', '[3]', 'there is no actor 3 in a session of 3'],
			['the audience', '[-1]', 'there is no actor -1 in a session of 3'],
			['one stranger among actors', '[0, 7, 1]', 'there is no actor 7 in a session of 3'],
			['a current actor counted past the actors', '[context.currentActorIndex + size(actors)]', 'there is no actor 4 in a session of 3'],
		])('%s', (_label, expression, message) => {
			expect(failureOf(activeWith(expression))).toEqual({ failed: ACTIVE_ACTORS, message });
		});

		it('counts the actors of the session, not those the tomaton could take', () => {
			// The tomaton takes up to four, so actor 3 exists in a session of four and not in this one of three.
			const tomaton = withActiveActors('[3]');
			expect(given(activeActorsOf(runningOf({ tomaton, at: { ...actorOneCurrent, actorCount: 4 } })))).toEqual([3]);
			expect(failureOf(activeActorsOf(runningOf({ tomaton }))).failed).toBe(ACTIVE_ACTORS);
		});
	});

	it.each<readonly [string, string, string]>([
		['the expression fails', '[context.scores[9]]', 'No such key: index out of bounds, index 9 >= size 3'],
		// The validator refuses these; an `activeActors` it never saw is still not run as if it had.
		['it reads who sent the action: nobody has yet', '[actorIndex]', 'Unknown variable: actorIndex'],
		['it reads the action: none has been sent yet', '[action.count]', 'Unknown variable: action'],
		['it calls an impure function', '[random(0, 2)]', "found no matching overload for 'random(int, int)'"],
	])('fails the tomaton when %s', (_label, expression, message) => {
		expect(failureOf(activeActorsOf(runningOf({ tomaton: withUncheckedActiveActors(expression) })))).toEqual({ failed: ACTIVE_ACTORS, message });
	});

	it('fails the tomaton when it does not give a list of whole numbers', () => {
		expect(failureOf(activeActorsOf(runningOf({ tomaton: withUncheckedActiveActors('context.currentActorIndex') }))).failed).toBe(ACTIVE_ACTORS);
		expect(failureOf(activeActorsOf(runningOf({ tomaton: withUncheckedActiveActors("['ann']") }))).failed).toBe(ACTIVE_ACTORS);
	});
});

describe('checkIsActive', () => {
	const isActive = ({ actorIndex, expression = '[context.currentActorIndex]' }: { readonly actorIndex: number; readonly expression?: string }) =>
		checkIsActive({ ...runningOf({ tomaton: withActiveActors(expression) }), actorIndex });

	it('lets an actor `activeActors` names send', () => {
		expect(given(isActive({ actorIndex: 1 }))).toBeUndefined();
	});

	it.each([0, 2])('refuses actor %d, whom it does not name', (actorIndex) => {
		expect(failureOf(isActive({ actorIndex }))).toEqual({ refused: 'not_active', message: `actor ${actorIndex} is not active now` });
	});

	it('lets every actor send when it gives all of them', () => {
		for (const actorIndex of [0, 1, 2]) {
			expect(given(isActive({ actorIndex, expression: 'actors' }))).toBeUndefined();
		}
	});

	it('refuses every actor when it gives nobody', () => {
		for (const actorIndex of [0, 1, 2]) {
			expect(failureOf(isActive({ actorIndex, expression: '[]' })).refused).toBe('not_active');
		}
	});

	it('fails the tomaton, and refuses nobody, when `activeActors` itself is wrong', () => {
		// Actor 1 is named, and so is someone who does not exist: the tomaton is at fault, not the sender.
		expect(failureOf(isActive({ actorIndex: 1, expression: '[1, 9]' }))).toEqual({ failed: ACTIVE_ACTORS, message: 'there is no actor 9 in a session of 3' });
		expect(failureOf(isActive({ actorIndex: 0, expression: '[context.scores[9]]' })).failed).toBe(ACTIVE_ACTORS);
	});
});

describe('checkSomeoneIsActive', () => {
	const check = (expression: string) => checkSomeoneIsActive(runningOf({ tomaton: withActiveActors(expression) }));

	it.each<readonly [string, string]>([
		['one actor', '[context.currentActorIndex]'],
		['every actor', 'actors'],
		['those the context picks out', 'actors.filter(p, context.scores[p] > 0)'],
	])('passes when it names %s', (_label, expression) => {
		expect(given(check(expression))).toBeUndefined();
	});

	it.each<readonly [string, string]>([
		['written out', '[]'],
		['when no actor passes the filter', 'actors.filter(p, context.scores[p] > 100)'],
	])('fails the tomaton, at the state, when it names nobody, %s', (_label, expression) => {
		expect(failureOf(check(expression))).toEqual({ failed: START, message: NOBODY_MAY_SEND });
	});

	it('fails the tomaton, at `activeActors`, when it names someone who is not an actor', () => {
		expect(failureOf(check('[0, 9]'))).toEqual({ failed: ACTIVE_ACTORS, message: 'there is no actor 9 in a session of 3' });
	});
});
