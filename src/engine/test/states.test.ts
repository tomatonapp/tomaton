/** Going from state to state: the init function, and the main function from an action until the tomaton stops. */
import type { CelEvaluator } from '../../cel/cel.ts';
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { fromCel } from '../../cel/convert.ts';
import { seedRandom } from '../../cel/random.ts';
import { MAX_TRANSITIONS_TAKEN } from '../../definitions/index.ts';
import type { ValidTomaton } from '../../validator/valid_tomaton.ts';
import type { WaitState } from '../active_actors.ts';
import type { TomatonAction } from '../tomaton_action.ts';
import { evaluatorOfAction } from '../tomaton_action.ts';
import { type RunningState, actorsOf, toRunningState } from '../session_state.ts';
import { advanceFromAction, advanceThroughInitFunction, advanceToStop, initStatesOf, mainStatesOf, targetOf } from '../states.ts';
import { AUDIENCE } from '../view.ts';
import type { ViewsTaken } from '../views_taken.ts';
import { type Draft, failureOf, given, PASS, runnable, SEED, started, take } from './tomaton.ts';

const tomaton = runnable();
/** A session of `from` in its waiting state, with `change` made to its context. */
const runningIn = ({ from = tomaton, change = () => {} }: { readonly from?: ValidTomaton; readonly change?: (context: Draft) => void } = {}): RunningState => {
	const sessionState = started(from);
	const context: Draft = structuredClone(sessionState.context);
	change(context);
	return given(toRunningState({ tomaton: from, sessionState: { ...sessionState, context } }));
};
const contextOf = ({ running, from = tomaton }: { readonly running: RunningState; readonly from?: ValidTomaton }): Draft => Effect.runSync(fromCel({ value: running.context, type: from.types.contextType }));

/** A session of `from` as it is before its init function runs: the initial context, three actors, and the seed of the tests. */
const beforeInit = (from: ValidTomaton = tomaton): RunningState => {
	const context = given(toRunningState({ tomaton: from, sessionState: { state: 'start', context: from.definition.mainFunction.initialContext, actorCount: 3, random: seedRandom(SEED) } })).context;
	return { state: 'start', context, random: seedRandom(SEED), actorCount: 3, actors: actorsOf(3), transitionsTaken: 0 };
};

/** The main function, entered at `target` from `running` on the action `action` from `actorIndex`, as `advanceFromAction` enters it after passing through the state that waits. */
const advancedFrom = ({ from = tomaton, running, target, action = take(1), actorIndex = 0 }: { readonly from?: ValidTomaton; readonly running: RunningState; readonly target: string; readonly action?: TomatonAction; readonly actorIndex?: number }) =>
	Effect.gen(function* () {
		const evaluator = yield* evaluatorOfAction({ tomaton: from, running, actorIndex, action });
		return yield* advanceToStop({ tomaton: from, running, target, evaluator, viewsTaken: [] });
	});

/** The view of one actor, or of the audience, each time the view was taken, in order. */
const viewsOf = ({ viewsTaken, actorIndex }: { readonly viewsTaken: ReadonlyArray<ViewsTaken>; readonly actorIndex: number }): ReadonlyArray<Draft> =>
	viewsTaken.map((taken) => (actorIndex === AUDIENCE ? taken.audienceView : taken.views[actorIndex]));
/** Where the main function stops, entered at `target`. */
const stoppedFrom = (advanced: Parameters<typeof advancedFrom>[0]): RunningState => given(advancedFrom(advanced)).running;

describe('initStatesOf and mainStatesOf', () => {
	it("give the init function's states, run in its own CEL definition", () => {
		const running = runningIn();
		const states = initStatesOf({ tomaton, running });
		expect(states.key).toBe('initFunction');
		expect(states.states).toBe(tomaton.definition.initFunction.states);
		expect(states.evaluator).toEqual({ celDefinition: tomaton.celDefinitions.init, values: { actors: running.actors } });
	});

	it("give the main function's states, run in the evaluator of the action", () => {
		const running = runningIn();
		const evaluator = given(evaluatorOfAction({ tomaton, running, actorIndex: 0, action: take(1) }));
		const states = mainStatesOf({ tomaton, evaluator });
		expect(states.key).toBe('mainFunction');
		expect(states.states).toBe(tomaton.definition.mainFunction.states);
		expect(states.evaluator).toBe(evaluator);
	});
});

describe('targetOf', () => {
	const running = runningIn({ change: (context) => (context.currentActorIndex = 1) });
	const evaluator: CelEvaluator = { celDefinition: tomaton.celDefinitions.init, values: { actors: running.actors } };
	const PATH = 'mainFunction.states.deal.next';
	const target = (transitions: ReadonlyArray<{ readonly guard?: string; readonly target: string }>) => targetOf({ evaluator, context: running.context, transitions, path: PATH });

	it('gives the target of a transition with no guard', () => {
		expect(given(target([{ target: 'start' }]))).toBe('start');
	});

	it('gives the target of the first transition whose guard is true, passing over those whose guard is false', () => {
		expect(given(target([{ guard: 'context.currentActorIndex == 0', target: 'first' }, { guard: 'context.currentActorIndex == 1', target: 'second' }, { target: 'last' }]))).toBe('second');
	});

	it('takes the first that applies, though a later one would too', () => {
		expect(given(target([{ guard: 'context.currentActorIndex == 1', target: 'first' }, { guard: 'context.currentActorIndex > 0', target: 'second' }]))).toBe('first');
		expect(given(target([{ target: 'first' }, { guard: 'context.currentActorIndex == 1', target: 'second' }]))).toBe('first');
	});

	it('fails the tomaton when no transition applies, or there is none: a `next` that was checked always leads somewhere', () => {
		const NO_TRANSITION = { failed: PATH, message: 'no transition applies' };
		expect(failureOf(target([{ guard: 'context.currentActorIndex == 0', target: 'first' }, { guard: 'context.currentActorIndex == 2', target: 'second' }]))).toEqual(NO_TRANSITION);
		expect(failureOf(target([]))).toEqual(NO_TRANSITION);
	});

	it('does not work out the guards after the one it took', () => {
		expect(given(target([{ guard: 'context.currentActorIndex == 1', target: 'first' }, { guard: 'context.scores[99] == 0', target: 'second' }]))).toBe('first');
	});

	it('fails the tomaton when a guard fails, saying which transition: a guard that cannot be worked out is not passed over as false', () => {
		expect(failureOf(target([{ guard: 'context.currentActorIndex == 0', target: 'first' }, { guard: 'context.scores[99] == 0', target: 'second' }, { target: 'last' }]))).toEqual({
			failed: `${PATH}.1.guard`,
			message: 'No such key: index out of bounds, index 99 >= size 3',
		});
	});
});

describe('advanceThroughInitFunction', () => {
	it('runs from its `start` to a final state, doing the assigns of each, and stays in that final state', () => {
		const initialized = given(advanceThroughInitFunction({ tomaton, running: beforeInit() }));
		expect(initialized.state).toBe('dealt');
		// `start`, then `dealt`.
		expect(initialized.transitionsTaken).toBe(2);
		expect(contextOf({ running: initialized })).toMatchObject({ hands: [[], [], []], scores: [0, 0, 0] });
	});

	it('draws from the random state it is given, and leaves the state after', () => {
		const running = beforeInit();
		expect(given(advanceThroughInitFunction({ tomaton, running })).random).not.toEqual(running.random);
	});

	it('gives the same for the same random state', () => {
		const running = beforeInit();
		expect(given(advanceThroughInitFunction({ tomaton, running }))).toEqual(given(advanceThroughInitFunction({ tomaton, running })));
	});

	it('does the assigns of the final state it reaches', () => {
		const counting = runnable((draft) => {
			draft.initFunction.states.dealt.assigns = [{ path: 'context.picksMade', value: 'size(actors)' }];
		});
		expect(contextOf({ running: given(advanceThroughInitFunction({ tomaton: counting, running: beforeInit(counting) })), from: counting }).picksMade).toBe(3);
	});

	it('runs nothing more for a tomaton with nothing to prepare: its `start` is final', () => {
		const nothing = runnable((draft) => {
			draft.initFunction = { states: { start: { type: 'final' } } };
		});
		const running = beforeInit(nothing);
		const initialized = given(advanceThroughInitFunction({ tomaton: nothing, running }));
		expect(initialized.transitionsTaken).toBe(1);
		expect(initialized.context).toBe(running.context);
	});

	it('fails the tomaton where a state of the init function fails, with a path in `initFunction`', () => {
		const failing = runnable((draft) => {
			draft.initFunction.states.start.assigns[0].value = 'shuffle(context.deck).filter(card, card.rank / 0 > 0)';
		});
		expect(failureOf(advanceThroughInitFunction({ tomaton: failing, running: beforeInit(failing) }))).toEqual({
			failed: 'initFunction.states.start.assigns.0.value',
			message: 'division by zero',
		});
	});

	it('is stopped when its transient states go round too long', () => {
		const endless = runnable((draft) => {
			draft.initFunction.states.start.next = [{ target: 'start' }];
		});
		expect(failureOf(advanceThroughInitFunction({ tomaton: endless, running: beforeInit(endless) })).failed).toBe('initFunction.states.start');
	});
});

describe('advanceToStop', () => {
	it('enters a state that waits and stops there, having done nothing', () => {
		const running = runningIn();
		const stopped = stoppedFrom({ running, target: 'start' });
		expect(stopped.state).toBe('start');
		expect(stopped.transitionsTaken).toBe(1);
		expect(stopped.context).toBe(running.context);
	});

	it('does the assigns of a transient state and goes on through its `next` to where the tomaton waits', () => {
		const stopped = stoppedFrom({ running: runningIn({ change: (context) => (context.currentActorIndex = 1) }), target: 'advanceActor' });
		expect(stopped.state).toBe('start');
		// `advanceActor`, then `start`.
		expect(stopped.transitionsTaken).toBe(2);
		expect(contextOf({ running: stopped })).toMatchObject({ currentActorIndex: 2, picksMade: 1 });
	});

	it('goes round a transient state that leads back to itself, once for each time its guard holds', () => {
		const running = runningIn({ change: (context) => (context.toTake = 3) });
		const before = contextOf({ running });
		const stopped = stoppedFrom({ running, target: 'deal' });
		const context = contextOf({ running: stopped });
		// `deal` three times, `advanceActor`, `start`.
		expect(stopped.transitionsTaken).toBe(5);
		expect(stopped.state).toBe('start');
		expect(context.hands[0]).toEqual(before.deck.slice(0, 3));
		expect(context.deck).toEqual(before.deck.slice(3));
		expect(context.scores[0]).toBe(before.deck[0].rank + before.deck[1].rank + before.deck[2].rank);
		expect(context.toTake).toBe(0);
		expect(context.currentActorIndex).toBe(1);
	});

	it('stops in a final state, after its assigns, and goes no further', () => {
		const stopped = stoppedFrom({ running: runningIn({ change: (context) => (context.picksMade = 4) }), target: 'over' });
		expect(stopped.state).toBe('over');
		expect(stopped.transitionsTaken).toBe(1);
		expect(contextOf({ running: stopped }).picksMade).toBe(5);
	});

	it('reaches a final state through transient states: the last card taken ends the session', () => {
		const running = runningIn({
			change: (context) => {
				context.deck = [context.deck[0]];
				context.toTake = 1;
			},
		});
		const stopped = stoppedFrom({ running, target: 'deal' });
		expect(stopped.state).toBe('over');
		expect(contextOf({ running: stopped }).deck).toEqual([]);
	});

	describe('reads the action that started the advance, and who sent it', () => {
		it('in a transient state', () => {
			const echoing = runnable((draft) => {
				draft.mainFunction.states.advanceActor.assigns.push({ path: 'context.toTake', value: 'action.count' });
			});
			const stopped = stoppedFrom({ from: echoing, running: runningIn({ from: echoing }), target: 'advanceActor', action: take(3) });
			expect(contextOf({ running: stopped, from: echoing }).toTake).toBe(3);
		});

		it('in a final state', () => {
			const echoing = runnable((draft) => {
				draft.mainFunction.states.over.assigns = [{ path: 'context.picksMade', value: 'action.count * 10 + actorIndex' }];
			});
			const stopped = stoppedFrom({ from: echoing, running: runningIn({ from: echoing }), target: 'over', action: take(3), actorIndex: 2 });
			expect(contextOf({ running: stopped, from: echoing }).picksMade).toBe(32);
		});
	});

	it('goes on counting from the transitions already taken', () => {
		const stopped = stoppedFrom({ running: { ...runningIn(), transitionsTaken: 40 }, target: 'advanceActor' });
		expect(stopped.transitionsTaken).toBe(42);
	});

	it('changes nothing it was given', () => {
		const running = runningIn({ change: (context) => (context.toTake = 2) });
		const before = contextOf({ running });
		stoppedFrom({ running, target: 'deal' });
		expect(contextOf({ running })).toEqual(before);
		expect(running.state).toBe('start');
		expect(running.transitionsTaken).toBe(0);
	});

	describe('takes everyone\'s view after each transient state whose `showView` gives true', () => {
		const running = runningIn({ change: (context) => (context.toTake = 3) });
		const viewsTaken = given(advancedFrom({ running, target: 'deal' })).viewsTaken;

		it('with `state` the transient state that has just finished', () => {
			expect(viewsOf({ viewsTaken, actorIndex: 0 }).map((view) => view.phase)).toEqual(['deal', 'deal', 'deal', 'advanceActor']);
		});

		it('of each actor and of the audience, each time', () => {
			expect(viewsTaken.map((taken) => taken.views.length)).toEqual([3, 3, 3, 3]);
			expect(viewsOf({ viewsTaken, actorIndex: AUDIENCE }).map((view) => view.deckSize)).toEqual([5, 4, 3, 3]);
		});

		it('and not after the state where the tomaton stops: that view is taken by whoever stops the tomaton', () => {
			expect(viewsOf({ viewsTaken, actorIndex: 0 }).some((view) => view.phase === 'start')).toBe(false);
		});

		it('none when the first state entered is where the tomaton stops', () => {
			expect(given(advancedFrom({ running: runningIn(), target: 'start' })).viewsTaken).toEqual([]);
		});

		it('none after a transient state without `showView`', () => {
			const quiet = runnable((draft) => {
				delete draft.mainFunction.states.deal.showView;
				delete draft.mainFunction.states.advanceActor.showView;
			});
			expect(given(advancedFrom({ from: quiet, running: runningIn({ from: quiet, change: (context) => (context.toTake = 3) }), target: 'deal' })).viewsTaken).toEqual([]);
		});
	});

	it('fails the tomaton where a transient state fails, and gives no session at all', () => {
		// An empty deck with a card still to take: `deal` reads a card that is not there.
		const running = runningIn({
			change: (context) => {
				context.deck = [];
				context.toTake = 1;
			},
		});
		const failure = failureOf(advancedFrom({ running, target: 'deal' }));
		expect(failure.failed).toBe('mainFunction.states.deal.assigns.0.value');
		expect(failure.message).toContain('index out of bounds, index 0');
	});

	describe('a tomaton whose transient states go round too long', () => {
		/** The small tomaton with a `spin` transient state that goes round `picksMade` times, counting down, before the tomaton waits. */
		const spinning = runnable((draft) => {
			draft.mainFunction.contextSchema.properties.picksMade.maximum = 1_000_000;
			draft.mainFunction.states.spin = {
				type: 'transient',
				assigns: [{ path: 'context.picksMade', value: 'context.picksMade - 1' }],
				next: [{ guard: 'context.picksMade > 0', target: 'spin' }, { target: 'start' }],
			};
		});
		const spun = (times: number) => advancedFrom({ from: spinning, running: runningIn({ from: spinning, change: (context) => (context.picksMade = times) }), target: 'spin' });

		it(`may take ${MAX_TRANSITIONS_TAKEN} transitions`, () => {
			// `spin` one short of the limit, then `start`.
			const stopped = given(spun(MAX_TRANSITIONS_TAKEN - 1)).running;
			expect(stopped.transitionsTaken).toBe(MAX_TRANSITIONS_TAKEN);
			expect(stopped.state).toBe('start');
		});

		it('is stopped at one more, with the state it was about to enter', () => {
			expect(failureOf(spun(MAX_TRANSITIONS_TAKEN))).toEqual({
				failed: 'mainFunction.states.start',
				message: `more than ${MAX_TRANSITIONS_TAKEN} transitions were taken without the tomaton stopping to wait for its actors; the transient states probably lead back to one another without end`,
			});
		});

		it('is stopped when it would go round for ever', () => {
			const endless = runnable((draft) => {
				draft.mainFunction.states.spin = { type: 'transient', next: [{ target: 'spin' }] };
			});
			expect(failureOf(advancedFrom({ from: endless, running: runningIn({ from: endless }), target: 'spin' })).failed).toBe('mainFunction.states.spin');
		});
	});

	it('fails the tomaton for a target it does not have, which a tomaton that was checked never names', () => {
		expect(failureOf(advancedFrom({ running: runningIn(), target: 'nowhere' }))).toEqual({ failed: 'mainFunction.states.nowhere', message: 'there is no state named "nowhere"' });
	});
});

describe('advanceFromAction', () => {
	/** The state that waits of `from`: `start`. */
	const waitingIn = (from: ValidTomaton): WaitState => {
		const state = from.definition.mainFunction.states.start;
		if (state?.type !== 'wait') {
			throw new Error('the small tomaton waits in "start"');
		}
		return state;
	};
	/** The main function advanced from `action`, sent by `actorIndex` in the state that waits, as `sendAction` advances it. */
	const advancedFromAction = ({ from = tomaton, running, action, actorIndex = 0 }: { readonly from?: ValidTomaton; readonly running: RunningState; readonly action: TomatonAction; readonly actorIndex?: number }) =>
		Effect.gen(function* () {
			const evaluator = yield* evaluatorOfAction({ tomaton: from, running, actorIndex, action });
			return yield* advanceFromAction({ tomaton: from, running, state: waitingIn(from), evaluator });
		});

	it('does the assigns of the state that waits, as a transient state does, and goes where its `next` leads, on to where the tomaton stops', () => {
		const running = runningIn();
		const before = contextOf({ running });
		const stopped = given(advancedFromAction({ running, action: take(2) })).running;
		// `deal` twice, `advanceActor`, `start`: the state that waits is not entered, the tomaton is there already.
		expect(stopped.transitionsTaken).toBe(4);
		expect(stopped.state).toBe('start');
		expect(contextOf({ running: stopped })).toMatchObject({ hands: [before.deck.slice(0, 2), [], []], currentActorIndex: 1, toTake: 0 });
	});

	it('stops in the state that waits when its `next` leads back to it, having entered it once and done nothing there', () => {
		const stopped = given(advancedFromAction({ running: runningIn(), action: PASS })).running;
		expect(stopped.state).toBe('start');
		expect(stopped.transitionsTaken).toBe(1);
		// A pass makes the next actor current, in the assigns of `start`.
		expect(contextOf({ running: stopped })).toMatchObject({ currentActorIndex: 1, toTake: 0, picksMade: 0 });
	});

	it('takes everyone\'s view after the state that waits when its `showView` gives true, with `state` that state, also when its `next` leads back to it', () => {
		const phasesAfter = (action: TomatonAction) => viewsOf({ viewsTaken: given(advancedFromAction({ running: runningIn(), action })).viewsTaken, actorIndex: 0 }).map((view) => view.phase);
		expect(phasesAfter(take(2))).toEqual(['start', 'deal', 'deal', 'advanceActor']);
		expect(phasesAfter(PASS)).toEqual(['start']);
	});

	it('takes no view after the state that waits without `showView`', () => {
		const quiet = runnable((draft) => delete draft.mainFunction.states.start.showView);
		expect(given(advancedFromAction({ from: quiet, running: runningIn({ from: quiet }), action: PASS })).viewsTaken).toEqual([]);
	});

	it('changes nothing it was given', () => {
		const running = runningIn();
		const before = contextOf({ running });
		given(advancedFromAction({ running, action: take(2) }));
		expect(contextOf({ running })).toEqual(before);
		expect(running.transitionsTaken).toBe(0);
	});
});
