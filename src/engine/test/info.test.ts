/** What one actor chooses the action from: the tomaton's `info`, worked out for that actor. */
import { describe, expect, it } from 'vitest';
import { infoAt, infoOf } from '../info.ts';
import { toRunningState } from '../session_state.ts';
import { AUDIENCE } from '../view.ts';
import { type Draft, after, failureOf, frozen, given, runnable, started, take } from './tomaton.ts';

const tomaton = runnable();
/** A session of three in which actor 0 has taken two cards, and actor 1 is the current actor. */
const sessionState = after({ tomaton, sessionState: started(tomaton), actorIndex: 0, action: take(2) });
const infoFor = (actorIndex: number): Draft => given(infoOf({ tomaton, sessionState, actorIndex }));
const scores = sessionState.context.scores as ReadonlyArray<number>;

describe('infoOf', () => {
	it('gives every field of the info, as plain JSON, in the order `infoSchema` declares them', () => {
		expect(infoFor(0)).toEqual({ isCurrentActor: false, deckSize: 4, myScore: scores[0] });
		expect(Object.keys(infoFor(0))).toEqual(['isCurrentActor', 'deckSize', 'myScore']);
		expect(JSON.parse(JSON.stringify(infoFor(0)))).toEqual(infoFor(0));
	});

	it('works each field out for the actor asked about', () => {
		expect(infoFor(1)).toEqual({ isCurrentActor: true, deckSize: 4, myScore: 0 });
		expect(infoFor(2).isCurrentActor).toBe(false);
	});

	it('is given whether or not the actor is active now', () => {
		// Actor 0 is not active now: actor 1 is the current actor.
		expect(infoFor(0).myScore).toBe(scores[0]);
	});

	it('reads the name of the state the tomaton is in', () => {
		const stated = runnable((draft) => (draft.mainFunction.info.isCurrentActor = "state == 'start' && context.currentActorIndex == actorIndex"));
		expect(given(infoOf({ tomaton: stated, sessionState, actorIndex: 1 })).isCurrentActor).toBe(true);
		const over = after({ tomaton, sessionState, actorIndex: 1, action: take(3) });
		const finished = after({ tomaton, sessionState: over, actorIndex: 2, action: take(3) });
		expect(finished.state).toBe('over');
		expect(given(infoOf({ tomaton: stated, sessionState: finished, actorIndex: 0 })).isCurrentActor).toBe(false);
	});

	it('changes nothing: it can be asked any number of times', () => {
		const held = frozen(structuredClone(sessionState));
		expect(given(infoOf({ tomaton, sessionState: held, actorIndex: 1 }))).toEqual(given(infoOf({ tomaton, sessionState: held, actorIndex: 1 })));
	});

	it.each<readonly [string, number]>([
		['the audience: info is for an actor', AUDIENCE],
		['an index past the last actor', 3],
		['an index below the first', -2],
		['half an actor', 0.5],
	])('refuses %s', (_label, actorIndex) => {
		expect(failureOf(infoOf({ tomaton, sessionState, actorIndex }))).toEqual({
			refused: 'not_an_actor',
			message: `there is no actor ${actorIndex} in a session of 3; info is for an actor, so the audience has none`,
		});
	});

	it('refuses a session state this tomaton could not have given', () => {
		expect(failureOf(infoOf({ tomaton, sessionState: { ...sessionState, state: 'lobby' }, actorIndex: 0 })).refused).toBe('session_state');
	});

	describe('gives no info at all when a field fails', () => {
		it('a field that fails to work out, at `mainFunction.info.<field>`', () => {
			const failing = runnable((draft) => (draft.mainFunction.info.myScore = 'context.scores[actorIndex + 2]'));
			expect(given(infoOf({ tomaton: failing, sessionState, actorIndex: 0 })).myScore).toBe(0);
			expect(failureOf(infoOf({ tomaton: failing, sessionState, actorIndex: 1 }))).toEqual({
				failed: 'mainFunction.info.myScore',
				message: 'No such key: index out of bounds, index 3 >= size 3',
			});
		});

		it('a value outside what `infoSchema` declares for its field', () => {
			// The field is declared as 0 to 52, and the tomaton gives -1 to those who are not the current actor.
			const outOfRange = runnable((draft) => (draft.mainFunction.info.deckSize = 'actorIndex == context.currentActorIndex ? size(context.deck) : -1'));
			expect(given(infoOf({ tomaton: outOfRange, sessionState, actorIndex: 1 })).deckSize).toBe(4);
			expect(failureOf(infoOf({ tomaton: outOfRange, sessionState, actorIndex: 0 }))).toEqual({
				failed: 'mainFunction.info.deckSize',
				message: 'does not fit "infoSchema": Expected a value greater than or equal to 0',
			});
		});
	});
});

describe('infoAt', () => {
	const running = given(toRunningState({ tomaton, sessionState }));

	it('gives what `infoOf` gives, for a session already taken up', () => {
		for (const actorIndex of [0, 1, 2]) {
			expect(given(infoAt({ tomaton, running, actorIndex }))).toEqual(infoFor(actorIndex));
		}
	});
});
