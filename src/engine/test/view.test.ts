/** What one actor is shown. */
import { describe, expect, it } from 'vitest';
import { toRunningState } from '../session_state.ts';
import { AUDIENCE, viewAt, viewOf } from '../view.ts';
import { type Draft, after, failureOf, frozen, given, runnable, started, take } from './tomaton.ts';

const tomaton = runnable();
/** A session of three in which actor 0 has taken two cards and actor 1 one. */
const afterTwoActions = () => {
	const afterFirst = after({ tomaton, sessionState: started(tomaton), actorIndex: 0, action: take(2) });
	return after({ tomaton, sessionState: afterFirst, actorIndex: 1, action: take(1) });
};
const sessionState = afterTwoActions();
const shown = (actorIndex: number): Draft => given(viewOf({ tomaton, sessionState, actorIndex }));
const hands = sessionState.context.hands as ReadonlyArray<ReadonlyArray<unknown>>;

describe('viewOf', () => {
	it('gives every field of the view, as plain JSON', () => {
		expect(shown(0)).toEqual({ phase: 'start', currentActorIndex: 2, deckSize: 3, myHand: hands[0], handSizes: [2, 1, 0], top: sessionState.context.top });
		expect(Object.keys(shown(0))).toEqual(['phase', 'currentActorIndex', 'deckSize', 'myHand', 'handSizes', 'top']);
		expect(JSON.parse(JSON.stringify(shown(0)))).toEqual(shown(0));
	});

	it('works each field out for who is looking: an actor sees their own hand, not another\'s', () => {
		expect(shown(0).myHand).toEqual(hands[0]);
		expect(shown(1).myHand).toEqual(hands[1]);
		expect(shown(2).myHand).toEqual([]);
		expect(shown(1).myHand).not.toEqual(shown(0).myHand);
	});

	it('shows everyone what the tomaton shows everyone', () => {
		for (const field of ['phase', 'currentActorIndex', 'deckSize', 'handSizes', 'top']) {
			expect(shown(1)[field]).toEqual(shown(0)[field]);
			expect(shown(AUDIENCE)[field]).toEqual(shown(0)[field]);
		}
	});

	it('gives the audience what the tomaton gives a viewer who is not an actor', () => {
		expect(AUDIENCE).toBe(-1);
		expect(shown(AUDIENCE).myHand).toEqual([]);
	});

	it('shows only what a field of the view exposes: the deck, the scores and the random state stay on the server', () => {
		const text = JSON.stringify(shown(0));
		expect(text).not.toContain('scores');
		expect(text).not.toContain('random');
		expect(Object.hasOwn(shown(0), 'deck')).toBe(false);
	});

	it('reads the name of the state the tomaton is in', () => {
		expect(shown(0).phase).toBe('start');
		const over = after({ tomaton, sessionState, actorIndex: 2, action: take(3) });
		expect(given(viewOf({ tomaton, sessionState: over, actorIndex: 0 })).phase).toBe('over');
	});

	it('changes nothing: it can be asked any number of times', () => {
		const before = structuredClone(sessionState);
		const held = frozen(structuredClone(sessionState));
		expect(given(viewOf({ tomaton, sessionState: held, actorIndex: 0 }))).toEqual(given(viewOf({ tomaton, sessionState: held, actorIndex: 0 })));
		expect(sessionState).toEqual(before);
	});

	it.each<readonly [string, number]>([
		['an index past the last actor', 3],
		['an index below the one for the audience', -2],
		['half an actor', 0.5],
		['no number at all', Number.NaN],
	])('refuses %s', (_label, actorIndex) => {
		expect(failureOf(viewOf({ tomaton, sessionState, actorIndex }))).toEqual({
			refused: 'not_an_actor',
			message: `there is no actor ${actorIndex} in a session of 3; the audience asks with -1`,
		});
	});

	it('refuses a session state this tomaton could not have given', () => {
		expect(failureOf(viewOf({ tomaton, sessionState: { ...sessionState, state: 'lobby' }, actorIndex: 0 })).refused).toBe('session_state');
	});

	// A tomaton whose view fails where it stops fails there, so these ask the changed tomaton about a session of the small tomaton.
	describe('shows nothing at all when a field fails', () => {
		it('a field that fails to work out', () => {
			// Without the check for the audience, `hands[-1]` is read for them.
			const careless = runnable((draft) => (draft.mainFunction.view.myHand = 'context.hands[actorIndex]'));
			expect(given(viewOf({ tomaton: careless, sessionState, actorIndex: 0 })).myHand).toEqual(hands[0]);
			expect(failureOf(viewOf({ tomaton: careless, sessionState, actorIndex: AUDIENCE }))).toEqual({
				failed: 'mainFunction.view.myHand',
				message: 'No such key: index out of bounds, index -1 < 0',
			});
		});

		it('a value outside what `viewSchema` declares for its field: a frontend is given what its types say, or nothing', () => {
			// The field is declared as 0 to 52, and the tomaton shows -1 to those who should not know.
			const outOfRange = runnable((draft) => (draft.mainFunction.view.deckSize = 'actorIndex == context.currentActorIndex ? size(context.deck) : -1'));
			expect(given(viewOf({ tomaton: outOfRange, sessionState, actorIndex: 2 })).deckSize).toBe(3);
			expect(failureOf(viewOf({ tomaton: outOfRange, sessionState, actorIndex: 0 }))).toEqual({
				failed: 'mainFunction.view.deckSize',
				message: 'does not fit "viewSchema": Expected a value greater than or equal to 0',
			});
		});

		it('a list longer than `viewSchema` allows', () => {
			const tooLong = runnable((draft) => (draft.mainFunction.view.handSizes = 'context.hands.map(hand, size(hand)) + [0, 0]'));
			expect(failureOf(viewOf({ tomaton: tooLong, sessionState, actorIndex: 0 }))).toEqual({
				failed: 'mainFunction.view.handSizes',
				message: 'does not fit "viewSchema": Expected a value with a length of at most 4',
			});
		});
	});
});

describe('viewAt', () => {
	const running = given(toRunningState({ tomaton, sessionState }));

	it('gives what `viewOf` gives, for a session already taken up', () => {
		for (const actorIndex of [0, 1, 2, AUDIENCE]) {
			expect(given(viewAt({ tomaton, running, actorIndex }))).toEqual(shown(actorIndex));
		}
	});

	it('reads `state` from the session being worked on, which in the middle of an advance is the state that has just finished', () => {
		expect(given(viewAt({ tomaton, running: { ...running, state: 'deal' }, actorIndex: 0 })).phase).toBe('deal');
	});
});
