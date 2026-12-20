/** Whether one actor is active now. */
import { describe, expect, it } from 'vitest';
import type { ValidTomaton } from '../../validator/valid_tomaton.ts';
import type { TomatonAction } from '../tomaton_action.ts';
import { sendAction } from '../index.ts';
import { type SessionState, toRunningState } from '../session_state.ts';
import { isActiveOf } from '../is_active.ts';
import { IGNORING_RECORDER, failureOf, given, runnable, started, take, withCardsLeft } from './tomaton.ts';

/** The question of this file, put about one actor of a session of three where actor 0 is the current actor. */
const asking = ({ tomaton = runnable(), sessionState, actorIndex = 0 }: { readonly tomaton?: ValidTomaton; readonly sessionState?: SessionState; readonly actorIndex?: number } = {}) => {
	const running = given(toRunningState({ tomaton, sessionState: sessionState ?? started(tomaton) }));
	return { tomaton, running, actorIndex };
};
const isActive = (asked: ReturnType<typeof asking>): boolean => given(isActiveOf(asked));
const withActiveActors = (expression: string): ValidTomaton =>
	runnable((draft) => {
		draft.mainFunction.states.start.activeActors = expression;
	});

/** Whether an engine call succeeds. `failureOf` throws when there is no failure to give. */
const succeeds = (effect: Parameters<typeof failureOf>[0]): boolean => {
	try {
		failureOf(effect);
		return false;
	} catch {
		return true;
	}
};

describe('isActiveOf', () => {
	it('is true for the actor `activeActors` names', () => {
		expect(isActive(asking())).toBe(true);
	});

	it('is false for an actor it does not name', () => {
		expect(isActive(asking({ actorIndex: 1 }))).toBe(false);
		expect(isActive(asking({ actorIndex: 2 }))).toBe(false);
	});

	it('follows the session: an `activeActors` that reads the context names someone else as the context changes', () => {
		const tomaton = withActiveActors('size(context.deck) < 3 ? actors : [context.currentActorIndex]');
		expect(isActive(asking({ tomaton, actorIndex: 1 }))).toBe(false);
		const twoLeft = withCardsLeft({ sessionState: started(tomaton), count: 2 });
		expect(isActive(asking({ tomaton, sessionState: twoLeft, actorIndex: 1 }))).toBe(true);
	});

	it('says nothing about which action the rules allow: an actor is active when they are active at all', () => {
		const oneLeft = withCardsLeft({ sessionState: started(), count: 1 });
		// Three cards cannot be taken from a deck of one, and the actor is active all the same: the tomaton deals with what is sent.
		expect(isActive(asking({ sessionState: oneLeft }))).toBe(true);
	});

	it('agrees with `sendAction`: true for the actors it applies an action from, and false for those it refuses', () => {
		const tomaton = runnable();
		const sessionState = started(tomaton);
		for (const actorIndex of [0, 1, 2]) {
			const action: TomatonAction = take(1);
			expect(isActive(asking({ tomaton, sessionState, actorIndex }))).toBe(succeeds(sendAction({ tomaton, sessionState, actorIndex, action, recorder: IGNORING_RECORDER })));
		}
	});

	it('is false when the session is over', () => {
		expect(isActive(asking({ sessionState: { ...started(), state: 'over', result: [0, 0, 0] } }))).toBe(false);
	});

	it('is false for someone who is not an actor', () => {
		expect(isActive(asking({ actorIndex: -1 }))).toBe(false);
		expect(isActive(asking({ actorIndex: 7 }))).toBe(false);
	});

	it('changes nothing: the session can be asked again and answers the same', () => {
		const asked = asking();
		expect(isActive(asked)).toBe(true);
		expect(isActive(asked)).toBe(true);
	});

	it('fails the tomaton when `activeActors` is wrong, as stopping in the state would', () => {
		// Read for a session the unchanged tomaton started: this one could not have stopped here.
		const tomaton = withActiveActors('[9]');
		expect(failureOf(isActiveOf(asking({ tomaton, sessionState: started() })))).toEqual({ failed: 'mainFunction.states.start.activeActors', message: 'there is no actor 9 in a session of 3' });
	});
});
