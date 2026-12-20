/** Starting a session and applying the action actors send, with the views taken on the way, which are handed to the recorder. */
import { describe, expect, it } from 'vitest';
import { MAX_VIEWS_PER_STOP } from '../../definitions/index.ts';
import type { ValidTomaton } from '../../validator/valid_tomaton.ts';
import { type TomatonAction, sendAction, startSession, viewOf } from '../index.ts';
import type { SessionState } from '../session_state.ts';
import { AUDIENCE } from '../view.ts';
import type { ViewsTaken } from '../views_taken.ts';
import { type Draft, IGNORING_RECORDER, PASS, SEED, after, failureOf, frozen, given, makeKeepingRecorder, runnable, started, take, withCardsLeft } from './tomaton.ts';

const tomaton = runnable();
const contextOf = (sessionState: SessionState): Draft => sessionState.context;
const NOBODY_MAY_SEND = 'the tomaton waits here, but "activeActors" names nobody, so nobody could ever send anything';
const START = 'mainFunction.states.start';

/** What `sendAction` gives, when it must succeed: the session state, and what it handed its recorder (`handed`, the views of each advance it handed over). */
const sent = ({ from = tomaton, sessionState, actorIndex = 0, action }: { readonly from?: ValidTomaton; readonly sessionState: SessionState; readonly actorIndex?: number; readonly action: TomatonAction }) => {
	const recorder = makeKeepingRecorder();
	const stopped = given(sendAction({ tomaton: from, sessionState, actorIndex, action, recorder }));
	return { sessionState: stopped.sessionState, handed: recorder.handed };
};

/** The view of one actor, or of the audience, each time the view was taken, in order. */
const viewsOf = ({ viewsTaken, actorIndex }: { readonly viewsTaken: ReadonlyArray<ViewsTaken>; readonly actorIndex: number }): ReadonlyArray<unknown> =>
	viewsTaken.map((taken) => (actorIndex === AUDIENCE ? taken.audienceView : taken.views[actorIndex]));

/** The views one advance took, as `sent` gives them: the one list it handed over. */
const viewsTakenOf = ({ handed }: { readonly handed: ReadonlyArray<ReadonlyArray<ViewsTaken>> }): ReadonlyArray<ViewsTaken> => {
	expect(handed).toHaveLength(1);
	return handed[0] ?? [];
};

describe('startSession', () => {
	const sessionState = started();

	it('runs the init function, and the tomaton is then in `start` of the main function, where it first waits', () => {
		expect(sessionState.state).toBe('start');
		expect(sessionState.actorCount).toBe(3);
		expect(contextOf(sessionState)).toMatchObject({ hands: [[], [], []], scores: [0, 0, 0], currentActorIndex: 0 });
		expect(Object.hasOwn(sessionState, 'result')).toBe(false);
	});

	it('puts the tomaton in `start` of the main function, whichever final state the init function ends in', () => {
		const twoEnds = runnable((draft) => {
			draft.initFunction.states.start.next = [{ guard: 'size(actors) == 2', target: 'forTwo' }, { target: 'dealt' }];
			draft.initFunction.states.forTwo = { type: 'final', assigns: [{ path: 'context.currentActorIndex', value: '1' }] };
		});
		const forTwo = given(startSession({ tomaton: twoEnds, actorCount: 2, seed: SEED, recorder: IGNORING_RECORDER })).sessionState;
		expect(forTwo.state).toBe('start');
		expect(contextOf(forTwo).currentActorIndex).toBe(1);
	});

	it('sets up for as many as take part', () => {
		for (const actorCount of [2, 3, 4]) {
			expect(contextOf(given(startSession({ tomaton, actorCount, seed: SEED, recorder: IGNORING_RECORDER })).sessionState).scores).toHaveLength(actorCount);
		}
	});

	it('shuffles: the deck holds every card, in another order than it was written in', () => {
		const written = tomaton.definition.mainFunction.initialContext.deck as ReadonlyArray<{ readonly rank: number }>;
		const dealt = contextOf(sessionState).deck as ReadonlyArray<{ readonly rank: number }>;
		expect(dealt).not.toEqual(written);
		expect([...dealt].sort((a, b) => a.rank - b.rank)).toEqual(written);
	});

	it('gives the same session for the same seed', () => {
		expect(given(startSession({ tomaton, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER }))).toEqual(given(startSession({ tomaton, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER })));
	});

	it('gives another session for another seed', () => {
		const other = given(startSession({ tomaton, actorCount: 3, seed: [5, 6, 7, 8], recorder: IGNORING_RECORDER })).sessionState;
		expect(contextOf(other).deck).not.toEqual(contextOf(sessionState).deck);
		expect(other.random).not.toEqual(sessionState.random);
	});

	it('does not change the tomaton it was given: a second session starts from the same initial context', () => {
		const before = structuredClone(tomaton.definition.mainFunction.initialContext);
		given(startSession({ tomaton, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER }));
		expect(tomaton.definition.mainFunction.initialContext).toEqual(before);
	});

	describe('the views it takes', () => {
		const recorder = makeKeepingRecorder();
		given(startSession({ tomaton, actorCount: 3, seed: SEED, recorder }));

		it('are handed to the recorder once, all together, and taken once: no view is taken while the init function runs', () => {
			expect(recorder.handed).toHaveLength(1);
			expect(recorder.handed[0]).toHaveLength(1);
		});

		it('are the view of each actor and of the audience where the tomaton first waits', () => {
			const [taken] = recorder.handed[0] ?? [];
			expect(taken?.views.map((view) => (view as Draft).phase)).toEqual(['start', 'start', 'start']);
			expect(taken?.audienceView).toMatchObject({ phase: 'start', myHand: [], deckSize: 6 });
		});
	});

	it('hands the recorder nothing when the session cannot be started', () => {
		const recorder = makeKeepingRecorder();
		const careless = runnable((draft) => (draft.mainFunction.view.myHand = 'context.hands[actorIndex]'));
		failureOf(startSession({ tomaton: careless, actorCount: 3, seed: SEED, recorder }));
		failureOf(startSession({ tomaton, actorCount: 9, seed: SEED, recorder }));
		expect(recorder.handed).toEqual([]);
	});

	it.each<readonly [string, number, string]>([
		['too few', 1, 'this tomaton takes 2 to 4 actors, not 1'],
		['too many', 5, 'this tomaton takes 2 to 4 actors, not 5'],
		['none', 0, 'this tomaton takes 2 to 4 actors, not 0'],
		['half an actor', 2.5, 'this tomaton takes 2 to 4 actors, not 2.5'],
	])('refuses %s actors', (_label, actorCount, message) => {
		expect(failureOf(startSession({ tomaton, actorCount, seed: SEED, recorder: IGNORING_RECORDER }))).toEqual({ refused: 'actor_count', message });
	});

	it('says so plainly when a tomaton takes one number of actors only', () => {
		const forTwo = runnable((draft) => (draft.actors = { min: 2, max: 2 }));
		expect(failureOf(startSession({ tomaton: forTwo, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER })).message).toBe('this tomaton takes 2 actors, not 3');
	});

	it('fails the tomaton when its init function fails, and no session is started', () => {
		const broken = runnable((draft) => (draft.initFunction.states.start.assigns[2].value = 'actors.map(p, 1 / (p - p))'));
		expect(failureOf(startSession({ tomaton: broken, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER }))).toEqual({ failed: 'initFunction.states.start.assigns.2.value', message: 'division by zero' });
	});

	it('fails the tomaton when its init function leaves the context outside its type', () => {
		const broken = runnable((draft) => draft.initFunction.states.start.assigns.push({ path: 'context.currentActorIndex', value: '7' }));
		expect(failureOf(startSession({ tomaton: broken, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER }))).toEqual({
			failed: START,
			message: 'the context no longer fits its type when the tomaton stops here: context.currentActorIndex: Expected a value less than or equal to 3',
		});
	});

	it('fails the tomaton when it first waits where `activeActors` names nobody, and no session is started', () => {
		const deadEnd = runnable((draft) => (draft.mainFunction.states.start.activeActors = 'actors.filter(p, context.scores[p] > 0)'));
		expect(failureOf(startSession({ tomaton: deadEnd, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER }))).toEqual({ failed: START, message: NOBODY_MAY_SEND });
	});

	it('fails the tomaton when `activeActors` of the state it first waits in names someone who is not an actor', () => {
		const broken = runnable((draft) => (draft.mainFunction.states.start.activeActors = '[context.currentActorIndex, size(actors)]'));
		expect(failureOf(startSession({ tomaton: broken, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER }))).toEqual({ failed: `${START}.activeActors`, message: 'there is no actor 3 in a session of 3' });
	});

	it('fails the tomaton when `activeActors` of that state cannot be worked out', () => {
		const broken = runnable((draft) => (draft.mainFunction.states.start.activeActors = '[context.scores[context.currentActorIndex + 9]]'));
		expect(failureOf(startSession({ tomaton: broken, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER }))).toEqual({
			failed: `${START}.activeActors`,
			message: 'No such key: index out of bounds, index 9 >= size 3',
		});
	});

	it('fails the tomaton when the view where it first waits cannot be worked out, for an actor or for the audience', () => {
		// Without the check for the audience, `hands[-1]` is read for them.
		const careless = runnable((draft) => (draft.mainFunction.view.myHand = 'context.hands[actorIndex]'));
		expect(failureOf(startSession({ tomaton: careless, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER }))).toEqual({ failed: 'mainFunction.view.myHand', message: 'No such key: index out of bounds, index -1 < 0' });
	});
});

describe('sendAction', () => {
	const sessionState = started();
	const deck = contextOf(sessionState).deck;

	describe('an action that is applied', () => {
		it("does the assigns of the state that waits, follows its `next`, and goes on until the tomaton next waits", () => {
			const next = after({ tomaton, sessionState, actorIndex: 0, action: take(2) });
			expect(next.state).toBe('start');
			expect(contextOf(next)).toMatchObject({ hands: [deck.slice(0, 2), [], []], deck: deck.slice(2), scores: [deck[0].rank + deck[1].rank, 0, 0], currentActorIndex: 1, toTake: 0, picksMade: 1 });
		});

		it('stops in the same state when its `next` leads back to it, with only its assigns done', () => {
			const next = after({ tomaton, sessionState, actorIndex: 0, action: PASS });
			expect(next.state).toBe('start');
			expect(contextOf(next)).toEqual({ ...contextOf(sessionState), currentActorIndex: 1 });
		});

		it('gives a new session state and leaves the one it was given as it was', () => {
			const held = frozen(structuredClone(sessionState));
			const next = after({ tomaton, sessionState: held, actorIndex: 0, action: take(1) });
			expect(next).not.toBe(held);
			expect(held).toEqual(sessionState);
		});

		it('takes the actors in actor order, each action starting from the session state the one before gave', () => {
			let session = sessionState;
			for (const actorIndex of [0, 1, 2, 0]) {
				session = after({ tomaton, sessionState: session, actorIndex, action: PASS });
			}
			expect(contextOf(session).currentActorIndex).toBe(1);
		});

		it('reads what was sent: the number of cards asked for is the number taken', () => {
			for (const count of [1, 2, 3]) {
				expect(contextOf(after({ tomaton, sessionState, actorIndex: 0, action: take(count) })).hands[0]).toHaveLength(count);
			}
		});

		it('applies an action against the rules, and the tomaton deals with it: asking for more cards than the deck holds takes what is left', () => {
			const twoLeft = withCardsLeft({ sessionState, count: 2 });
			const over = after({ tomaton, sessionState: twoLeft, actorIndex: 0, action: take(3) });
			expect(contextOf(over).hands[0]).toHaveLength(2);
			expect(over.state).toBe('over');
		});

		it('applies the action from anyone `activeActors` names, whoever the current actor is', () => {
			const anyone = runnable((draft) => (draft.mainFunction.states.start.activeActors = 'actors'));
			expect(contextOf(sent({ from: anyone, sessionState: started(anyone), actorIndex: 2, action: PASS }).sessionState).currentActorIndex).toBe(1);
		});

		it('leaves the random state alone when nothing drew', () => {
			expect(after({ tomaton, sessionState, actorIndex: 0, action: take(2) }).random).toEqual(sessionState.random);
		});

		it('ends the session when it reaches a final state: the result is in the session state', () => {
			const afterTwo = after({ tomaton, sessionState: after({ tomaton, sessionState, actorIndex: 0, action: take(3) }), actorIndex: 1, action: take(2) });
			expect(Object.hasOwn(afterTwo, 'result')).toBe(false);
			const over = after({ tomaton, sessionState: afterTwo, actorIndex: 2, action: take(1) });
			expect(over.state).toBe('over');
			expect(over.result).toEqual(contextOf(over).scores);
			expect(over.result?.reduce((sum, score) => sum + score, 0)).toBe(21);
			// The final state's own assign ran, after the last pick was not counted by `advanceActor`.
			expect(contextOf(over).picksMade).toBe(3);
		});

		it('reads the action in a transient state and in a final state the advance enters after the state that waits', () => {
			const echoing = runnable((draft) => {
				draft.mainFunction.states.advanceActor.assigns.push({ path: 'context.toTake', value: 'action.count' });
				draft.mainFunction.states.over.assigns = [{ path: 'context.picksMade', value: 'action.count * 10 + actorIndex' }];
			});
			const afterOne = sent({ from: echoing, sessionState: started(echoing), actorIndex: 0, action: take(2) }).sessionState;
			expect(contextOf(afterOne).toTake).toBe(2);
			const over = sent({ from: echoing, sessionState: withCardsLeft({ sessionState: afterOne, count: 1 }), actorIndex: 1, action: take(3) }).sessionState;
			expect(contextOf(over).picksMade).toBe(31);
		});
	});

	describe('the views it takes', () => {
		const phasesOf = (views: ReadonlyArray<unknown>): ReadonlyArray<string> => views.map((view) => (view as Draft).phase);
		/** The small tomaton with no `showView` anywhere: only the view where the tomaton stops is taken. */
		const shownAtStopsOnly = runnable((draft) => {
			for (const state of Object.values(draft.mainFunction.states) as Array<{ showView?: string }>) {
				delete state.showView;
			}
		});

		it('hands them to the recorder once, all together, once the tomaton has stopped', () => {
			expect(sent({ sessionState, action: take(2) }).handed).toHaveLength(1);
		});

		it('takes the view after the state that waits and after each transient state whose `showView` gives true, and the one where it stops', () => {
			// `start` takes the view after its assigns; then `deal` twice and `advanceActor`, three transient states; and the tomaton stops in `start`.
			const viewsTaken = viewsTakenOf(sent({ sessionState, action: take(2) }));
			expect(phasesOf(viewsOf({ viewsTaken, actorIndex: 0 }))).toEqual(['start', 'deal', 'deal', 'advanceActor', 'start']);
		});

		it('takes only the view where the tomaton stops when no state says `showView`', () => {
			const viewsTaken = viewsTakenOf(sent({ from: shownAtStopsOnly, sessionState: started(shownAtStopsOnly), action: take(2) }));
			expect(phasesOf(viewsOf({ viewsTaken, actorIndex: 0 }))).toEqual(['start']);
		});

		it('takes no view after a state whose `showView` gives false', () => {
			const onlyOnTheLastCard = runnable((draft) => {
				draft.mainFunction.states.start.showView = 'false';
				draft.mainFunction.states.deal.showView = 'context.toTake == 0';
				draft.mainFunction.states.advanceActor.showView = 'false';
			});
			const viewsTaken = viewsTakenOf(sent({ from: onlyOnTheLastCard, sessionState: started(onlyOnTheLastCard), action: take(2) }));
			expect(phasesOf(viewsOf({ viewsTaken, actorIndex: 0 }))).toEqual(['deal', 'start']);
		});

		it('takes the view after the state that waits also when its action leads back to it, and again where it stops there: the two are the same', () => {
			// A pass leads back to `start`, whose `showView` gives true.
			const views = viewsOf({ viewsTaken: viewsTakenOf(sent({ sessionState, action: PASS })), actorIndex: 0 });
			expect(phasesOf(views)).toEqual(['start', 'start']);
			expect(views[1]).toEqual(views[0]);
		});

		it('looks at the `showView` of a state that waits on every action, also one that leads back to it', () => {
			const failingIfLookedAt = runnable((draft) => (draft.mainFunction.states.start.showView = 'context.deck[9].rank > 0'));
			expect(failureOf(sendAction({ tomaton: failingIfLookedAt, sessionState: started(failingIfLookedAt), actorIndex: 0, action: PASS, recorder: IGNORING_RECORDER }))).toEqual({
				failed: 'mainFunction.states.start.showView',
				message: 'No such key: index out of bounds, index 9 >= size 6',
			});
		});

		it('fails the tomaton when a `showView` cannot be worked out', () => {
			const broken = runnable((draft) => (draft.mainFunction.states.deal.showView = 'context.deck[9].rank > 0'));
			expect(failureOf(sendAction({ tomaton: broken, sessionState: started(broken), actorIndex: 0, action: take(1), recorder: IGNORING_RECORDER }))).toEqual({
				failed: 'mainFunction.states.deal.showView',
				message: 'No such key: index out of bounds, index 9 >= size 5',
			});
		});

		it('takes each actor\'s own view, and the audience\'s', () => {
			const viewsTaken = viewsTakenOf(sent({ sessionState, action: take(2) }));
			// The third view taken is after the second `deal`.
			expect((viewsOf({ viewsTaken, actorIndex: 0 })[2] as Draft).myHand).toEqual(deck.slice(0, 2));
			expect((viewsOf({ viewsTaken, actorIndex: 1 })[2] as Draft).myHand).toEqual([]);
			expect(viewsOf({ viewsTaken, actorIndex: AUDIENCE }).map((view) => (view as Draft).deckSize)).toEqual([6, 5, 4, 4, 4]);
		});

		it('takes everyone\'s view each time, also the views that did not change: leaving those out is the recorder\'s work', () => {
			// Only actor 0 is shown who the current actor is: a pass changes their view and nobody else's.
			const currentShownToActorZero = runnable((draft) => (draft.mainFunction.view.currentActorIndex = 'actorIndex == 0 ? context.currentActorIndex : 0'));
			const before = started(currentShownToActorZero);
			const [taken] = viewsTakenOf(sent({ from: currentShownToActorZero, sessionState: before, action: PASS }));
			expect(taken?.views).toHaveLength(3);
			expect(taken?.views[1]).toEqual(given(viewOf({ tomaton: currentShownToActorZero, sessionState: before, actorIndex: 1 })));
			expect(taken?.audienceView).toEqual(given(viewOf({ tomaton: currentShownToActorZero, sessionState: before, actorIndex: AUDIENCE })));
		});

		/** The small tomaton where a pass goes round `spin` while `context.picksMade` is below `spins`, each time showing a view that changed, before the tomaton waits again. */
		const spinning = (spins: number) =>
			runnable((draft) => {
				draft.mainFunction.viewSchema.properties.spins = { type: 'integer' };
				draft.mainFunction.viewSchema.required.push('spins');
				draft.mainFunction.view.spins = 'context.picksMade';
				draft.mainFunction.states.start.next = [{ guard: 'context.toTake > 0', target: 'deal' }, { target: 'spin' }];
				draft.mainFunction.states.spin = {
					type: 'transient',
					assigns: [{ path: 'context.picksMade', value: 'context.picksMade + 1' }],
					showView: 'true',
					next: [{ guard: `context.picksMade < ${spins}`, target: 'spin' }, { target: 'start' }],
				};
			});

		it(`takes the view up to ${MAX_VIEWS_PER_STOP} times from one stop to the next, the stop's included`, () => {
			// After the assigns of `start`, eight times `spin`, and where the tomaton stops.
			const views = viewsOf({ viewsTaken: viewsTakenOf(sent({ from: spinning(8), sessionState: started(spinning(8)), action: PASS })), actorIndex: 0 });
			expect(views.map((view) => (view as Draft).spins)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 8]);
			expect(phasesOf(views)).toEqual(['start', 'spin', 'spin', 'spin', 'spin', 'spin', 'spin', 'spin', 'spin', 'start']);
		});

		it(`fails the tomaton, at the \`showView\` that asked for it, when the view would be taken the ${MAX_VIEWS_PER_STOP + 1}th time from one stop to the next`, () => {
			const tooMany = spinning(9);
			expect(failureOf(sendAction({ tomaton: tooMany, sessionState: started(tooMany), actorIndex: 0, action: PASS, recorder: IGNORING_RECORDER }))).toEqual({
				failed: 'mainFunction.states.spin.showView',
				message: `more than ${MAX_VIEWS_PER_STOP} views from one stop to the next: "showView" was true ${MAX_VIEWS_PER_STOP} times since the tomaton last stopped`,
			});
		});

		it('fails the tomaton when a view where `showView` gives true cannot be worked out', () => {
			// The view fails at `deal` once the deck is down to four cards, and works again everywhere else.
			const fragile = runnable((draft) => (draft.mainFunction.view.top = "state == 'deal' && size(context.deck) < 5 ? context.deck[9] : context.top"));
			expect(failureOf(sendAction({ tomaton: fragile, sessionState: started(fragile), actorIndex: 0, action: take(3), recorder: IGNORING_RECORDER }))).toEqual({
				failed: 'mainFunction.view.top',
				message: 'No such key: index out of bounds, index 9 >= size 4',
			});
		});

		it('fails the tomaton when the view where it stops cannot be worked out', () => {
			const brokenAfterAPick = runnable((draft) => (draft.mainFunction.view.top = 'context.picksMade > 0 ? context.deck[9] : context.top'));
			expect(failureOf(sendAction({ tomaton: brokenAfterAPick, sessionState: started(brokenAfterAPick), actorIndex: 0, action: take(1), recorder: IGNORING_RECORDER }))).toEqual({
				failed: 'mainFunction.view.top',
				message: 'No such key: index out of bounds, index 9 >= size 5',
			});
		});

		it('hands the recorder nothing when the tomaton fails, also when views were taken before it failed', () => {
			// `deal` takes the view twice before the view where the tomaton stops fails.
			const brokenAtTheStop = runnable((draft) => (draft.mainFunction.view.top = "state == 'start' && context.picksMade > 0 ? context.deck[9] : context.top"));
			const recorder = makeKeepingRecorder();
			expect(failureOf(sendAction({ tomaton: brokenAtTheStop, sessionState: started(brokenAtTheStop), actorIndex: 0, action: take(2), recorder })).failed).toBe('mainFunction.view.top');
			expect(recorder.handed).toEqual([]);
		});

		it('hands the recorder nothing for an action that is refused', () => {
			const recorder = makeKeepingRecorder();
			failureOf(sendAction({ tomaton, sessionState, actorIndex: 1, action: PASS, recorder }));
			failureOf(sendAction({ tomaton, sessionState, actorIndex: 0, action: { count: 'two' }, recorder }));
			expect(recorder.handed).toEqual([]);
		});

		it('takes the same views when the session is given again by its seed and its actions', () => {
			const actions: ReadonlyArray<readonly [number, TomatonAction]> = [
				[0, take(2)],
				[1, PASS],
				[2, take(3)],
				[0, take(1)],
			];
			const viewsHanded = () => {
				const recorder = makeKeepingRecorder();
				let current = given(startSession({ tomaton, actorCount: 3, seed: SEED, recorder })).sessionState;
				for (const [actorIndex, action] of actions) {
					current = given(sendAction({ tomaton, sessionState: current, actorIndex, action, recorder })).sessionState;
				}
				return recorder.handed;
			};
			expect(viewsHanded()).toEqual(viewsHanded());
		});
	});

	describe('an action that is refused', () => {
		const refusal = ({ actorIndex, action, from = sessionState }: { readonly actorIndex: number; readonly action: TomatonAction; readonly from?: SessionState }) =>
			failureOf(sendAction({ tomaton, sessionState: from, actorIndex, action, recorder: IGNORING_RECORDER }));

		it.each<readonly [string, number, TomatonAction, Record<string, string>]>([
			['from an actor who is not the current actor', 1, PASS, { refused: 'not_active', message: 'actor 1 is not active now' }],
			['from an actor who is not the current actor, whatever they sent with it', 2, take(1), { refused: 'not_active', message: 'actor 2 is not active now' }],
			['from an index past the last actor', 3, PASS, { refused: 'not_an_actor', message: 'there is no actor 3 in a session of 3' }],
			['from the audience', -1, PASS, { refused: 'not_an_actor', message: 'there is no actor -1 in a session of 3' }],
			['from half an actor', 0.5, PASS, { refused: 'not_an_actor', message: 'there is no actor 0.5 in a session of 3' }],
			['with a field outside its range', 0, take(4), { refused: 'invalid_action', message: 'action.count: Expected a value less than or equal to 3' }],
			['with a field of the wrong kind', 0, { count: 'two' }, { refused: 'invalid_action', message: 'action.count: Expected number' }],
			['with a field `actionSchema` does not have', 0, { count: 1, from: 'bottom' }, { refused: 'invalid_action', message: 'action.from: unknown key' }],
			['with a field left out', 0, {}, { refused: 'invalid_action', message: 'action.count: Missing key' }],
		])('%s', (_label, actorIndex, action, expected) => {
			expect(refusal({ actorIndex, action })).toEqual(expected);
		});

		it('once the session is over, whatever is sent', () => {
			const over = after({ tomaton, sessionState: after({ tomaton, sessionState, actorIndex: 0, action: take(3) }), actorIndex: 1, action: take(3) });
			expect(over.state).toBe('over');
			expect(refusal({ actorIndex: 0, action: PASS, from: over })).toEqual({ refused: 'session_over', message: 'the session is over' });
			expect(refusal({ actorIndex: 9, action: { count: 'none' }, from: over }).refused).toBe('session_over');
		});

		it('is checked in this order: the session is over, the sender is an actor, the sender is active, the action matches `actionSchema`', () => {
			const reason = ({ actorIndex, action }: { readonly actorIndex: number; readonly action: TomatonAction }) => failureOf(sendAction({ tomaton, sessionState, actorIndex, action, recorder: IGNORING_RECORDER })).refused;
			// Everything wrong at once: not an actor, an action that does not match. Then one thing less each time.
			expect(reason({ actorIndex: 9, action: take(9) })).toBe('not_an_actor');
			expect(reason({ actorIndex: 1, action: take(9) })).toBe('not_active');
			expect(reason({ actorIndex: 0, action: take(9) })).toBe('invalid_action');
			// Nothing is left to refuse it for: what matches the type is taken.
			expect(sent({ sessionState, action: take(3) }).sessionState.state).toBe('start');
		});

		it('does not run the assigns of the state for an actor who is not active', () => {
			// This value cannot be worked out for actor 1, which would fail the tomaton if it were.
			const touchy = runnable((draft) => draft.mainFunction.states.start.assigns.push({ path: 'context.picksMade', value: 'context.scores[actorIndex * 9]' }));
			const session = started(touchy);
			expect(failureOf(sendAction({ tomaton: touchy, sessionState: session, actorIndex: 1, action: PASS, recorder: IGNORING_RECORDER })).refused).toBe('not_active');
			expect(sent({ from: touchy, sessionState: session, action: PASS }).sessionState.state).toBe('start');
		});

		it('follows `activeActors` as the context changes: once the current actor has passed, the next actor is active and the last is not', () => {
			const passed = after({ tomaton, sessionState, actorIndex: 0, action: PASS });
			expect(refusal({ actorIndex: 0, action: PASS, from: passed }).refused).toBe('not_active');
			expect(after({ tomaton, sessionState: passed, actorIndex: 1, action: PASS }).context.currentActorIndex).toBe(2);
		});

		it('changes nothing: the session state is as it was, the random state included', () => {
			const held = frozen(structuredClone(sessionState));
			for (const [actorIndex, action] of [[1, PASS], [0, take(4)], [0, {}], [7, PASS]] as const) {
				failureOf(sendAction({ tomaton, sessionState: held, actorIndex, action, recorder: IGNORING_RECORDER }));
			}
			expect(held).toEqual(sessionState);
		});

		it('for a session state this tomaton could not have given', () => {
			expect(refusal({ actorIndex: 0, action: PASS, from: { ...sessionState, state: 'lobby' } })).toEqual({ refused: 'session_state', message: 'this tomaton has no state named "lobby"' });
			expect(refusal({ actorIndex: 0, action: PASS, from: { ...sessionState, state: 'deal' } })).toEqual({
				refused: 'session_state',
				message: 'a session never stops in "deal", which does not wait for actors',
			});
		});
	});

	describe('a tomaton whose own rules fail', () => {
		const failure = ({ change, actorIndex = 0, action = PASS }: { readonly change: (draft: Draft) => void; readonly actorIndex?: number; readonly action?: TomatonAction }) => {
			const broken = runnable(change);
			return failureOf(sendAction({ tomaton: broken, sessionState: started(broken), actorIndex, action, recorder: IGNORING_RECORDER }));
		};

		it.each<readonly [string, (draft: Draft) => void, Record<string, string>]>([
			[
				'an action that leaves the tomaton waiting where `activeActors` names nobody',
				(draft) => {
					draft.mainFunction.states.start.activeActors = 'context.picksMade == 0 ? [context.currentActorIndex] : []';
					draft.mainFunction.states.start.assigns.push({ path: 'context.picksMade', value: '1' });
				},
				{ failed: START, message: NOBODY_MAY_SEND },
			],
			[
				'an action that leaves `activeActors` naming someone who is not an actor',
				(draft) => {
					draft.mainFunction.states.start.activeActors = '[context.currentActorIndex + context.picksMade * 9]';
					draft.mainFunction.states.start.assigns.push({ path: 'context.picksMade', value: '1' });
				},
				{ failed: `${START}.activeActors`, message: 'there is no actor 10 in a session of 3' },
			],
			[
				'an assign of the state that waits',
				(draft) => (draft.mainFunction.states.start.assigns[1].value = 'context.currentActorIndex / (actorIndex - actorIndex)'),
				{ failed: `${START}.assigns.1.value`, message: 'division by zero' },
			],
			[
				'a guard in the `next` of the state that waits: one that fails to work out is not counted as false',
				(draft) => (draft.mainFunction.states.start.next = [{ guard: 'context.scores[9] == 0', target: 'over' }, { target: 'start' }]),
				{ failed: `${START}.next.0.guard`, message: 'No such key: index out of bounds, index 9 >= size 3' },
			],
			[
				'a transient state the action leads to',
				(draft) => {
					draft.mainFunction.states.start.next = [{ target: 'advanceActor' }];
					draft.mainFunction.states.advanceActor.assigns[1].value = 'context.scores[9]';
				},
				{ failed: 'mainFunction.states.advanceActor.assigns.1.value', message: 'No such key: index out of bounds, index 9 >= size 3' },
			],
			[
				'a value left outside its type when the tomaton next waits',
				(draft) => {
					draft.mainFunction.states.start.assigns[1].value = '7';
					// No view is taken on the way, where the current actor's index would not fit the view's type first.
					delete draft.mainFunction.states.start.showView;
				},
				{ failed: START, message: 'the context no longer fits its type when the tomaton stops here: context.currentActorIndex: Expected a value less than or equal to 3' },
			],
			[
				'a result that is not one number for each actor, which stops the action that would have ended the session',
				(draft) => {
					draft.mainFunction.states.start.next = [{ target: 'over' }];
					draft.mainFunction.result = '[1]';
				},
				{ failed: 'mainFunction.result', message: 'must give one whole number for each of the 3 actors, but gives 1' },
			],
		])('%s', (_label, change, expected) => {
			expect(failure({ change })).toEqual(expected);
		});

		it('leaves the session as it was: the action did not happen, and the next one can still be taken', () => {
			// A pass fails: its next actor is worked out with a division by zero. A card taken does not.
			const broken = runnable((draft) => (draft.mainFunction.states.start.assigns[1].value = 'context.toTake == 0 ? context.currentActorIndex / (actorIndex - actorIndex) : context.currentActorIndex'));
			const held = frozen(started(broken));
			const before = structuredClone(held);
			failureOf(sendAction({ tomaton: broken, sessionState: held, actorIndex: 0, action: PASS, recorder: IGNORING_RECORDER }));
			expect(held).toEqual(before);
			expect(sent({ from: broken, sessionState: held, action: take(1) }).sessionState.state).toBe('start');
		});

		it('does not keep what a failed action drew: the random state is as it was', () => {
			// The action shuffles, then fails.
			const broken = runnable((draft) => {
				draft.mainFunction.states.start.assigns = [
					{ path: 'context.deck', value: 'shuffle(context.deck)' },
					{ path: 'context.currentActorIndex', value: 'context.scores[9]' },
				];
			});
			const session = started(broken);
			failureOf(sendAction({ tomaton: broken, sessionState: session, actorIndex: 0, action: PASS, recorder: IGNORING_RECORDER }));
			// Sent again, a shuffle that does not fail gives the order it would have given the first time.
			const fixed = runnable((draft) => (draft.mainFunction.states.start.assigns = [{ path: 'context.deck', value: 'shuffle(context.deck)' }]));
			const first = sent({ from: fixed, sessionState: session, action: PASS }).sessionState;
			const again = sent({ from: fixed, sessionState: session, action: PASS }).sessionState;
			expect(again).toEqual(first);
			expect(first.random).not.toEqual(session.random);
		});
	});

	describe('an action that draws', () => {
		// A pass draws a number and actor 0 stays the current actor.
		const dicey = runnable((draft) => {
			draft.mainFunction.states.start.assigns = [{ path: 'context.picksMade', value: 'random(0, 3)' }];
		});
		const session = started(dicey);

		it('leaves a new random state in the session state, so the next draw differs from this one', () => {
			const once = sent({ from: dicey, sessionState: session, action: PASS }).sessionState;
			expect(once.random).not.toEqual(session.random);
			const draws: Array<number> = [];
			let current = session;
			for (let draw = 0; draw < 40; draw++) {
				current = sent({ from: dicey, sessionState: current, action: PASS }).sessionState;
				draws.push(contextOf(current).picksMade);
			}
			expect(new Set(draws)).toEqual(new Set([0, 1, 2, 3]));
		});

		it('draws the same from the same session state, however often it is sent', () => {
			expect(sent({ from: dicey, sessionState: session, action: PASS })).toEqual(sent({ from: dicey, sessionState: session, action: PASS }));
		});
	});
});
