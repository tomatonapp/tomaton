/** The runner: one session of one tomaton, and nothing about who takes part. */
import { describe, expect, it } from 'vitest';
import { infoOf, sendAction, startSession, viewOf } from '../../engine/index.ts';
import { type Draft, IGNORING_RECORDER, type KeepingRecorder, failureOf, given, makeKeepingRecorder, runnable, withCardsLeft } from '../../engine/test/tomaton.ts';
import { Schema } from 'effect';
import { SessionState } from '../../engine/session_state.ts';
import { TomatonRunner } from '../tomaton_runner.ts';
import { PASS, SEED, take } from './actors.ts';

const tomaton = runnable();
/** A runner of the small tomaton just opened, with the recorder it was opened with, which keeps what the engine hands it. */
const openedWithRecorder = (actorCount = 3): { readonly runner: TomatonRunner; readonly recorder: KeepingRecorder } => {
	const recorder = makeKeepingRecorder();
	return { runner: given(TomatonRunner.open({ tomaton, actorCount, seed: SEED, recorder })), recorder };
};
const opened = (actorCount = 3): TomatonRunner => openedWithRecorder(actorCount).runner;
/** What `startSession` hands its recorder for the session the runners are opened with. */
const viewsOfTheStart = () => {
	const recorder = makeKeepingRecorder();
	given(startSession({ tomaton, actorCount: 3, seed: SEED, recorder }));
	return recorder.handed;
};
const contextOf = (runner: TomatonRunner): Draft => runner.stored.context;

describe('TomatonRunner.open', () => {
	it('starts the session `startSession` would, for that many actors, from that seed', () => {
		expect(opened().stored).toEqual(given(startSession({ tomaton, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER })).sessionState);
		expect(opened(4).actorCount).toBe(4);
	});

	it('hands the recorder it is opened with the views of the start, as `startSession` does, and gives no view itself', () => {
		const { recorder } = openedWithRecorder();
		expect(recorder.handed).toEqual(viewsOfTheStart());
	});

	it('keeps the tomaton, and not the seed: from then on the session draws from the random state of its session state', () => {
		const runner = opened();
		expect(runner.tomaton).toBe(tomaton);
		expect('seed' in runner).toBe(false);
	});

	it('is not over, and has no result, while the session goes on', () => {
		expect(opened().isOver).toBe(false);
		expect(opened().result).toBeUndefined();
	});

	it('refuses a number of actors the tomaton does not take', () => {
		expect(failureOf(TomatonRunner.open({ tomaton, actorCount: 1, seed: SEED, recorder: IGNORING_RECORDER })).refused).toBe('actor_count');
	});
});

describe('infoOf', () => {
	it('gives one actor what `infoOf` gives it: its own score, and its `isCurrentActor`', () => {
		const runner = opened();
		given(runner.sendAction({ actorIndex: 0, action: take(2) }));
		const infos: ReadonlyArray<Draft> = [0, 1, 2].map((actorIndex) => given(runner.infoOf(actorIndex)));
		expect(infos.map((info) => info.isCurrentActor)).toEqual([false, true, false]);
		infos.forEach((info, actorIndex) => {
			expect(info).toEqual(given(infoOf({ tomaton, sessionState: runner.stored, actorIndex })));
		});
	});

	it('refuses the audience: info is for an actor', () => {
		expect(failureOf(opened().infoOf(-1)).refused).toBe('not_an_actor');
	});

	it('refuses an actor the runner does not have', () => {
		expect(failureOf(opened().infoOf(3)).refused).toBe('not_an_actor');
	});

	it('fails as the tomaton does when the info cannot be worked out', () => {
		const noInfo = runnable((draft) => (draft.mainFunction.info.myScore = 'context.scores[9]'));
		const runner = given(TomatonRunner.open({ tomaton: noInfo, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER }));
		expect(failureOf(runner.infoOf(0)).failed).toBe('mainFunction.info.myScore');
	});
});

describe('isActive', () => {
	const isActiveAt = (runner: TomatonRunner) => [0, 1, 2].map((actorIndex) => given(runner.isActive(actorIndex)));

	it('says which actors are active now', () => {
		expect(isActiveAt(opened())).toEqual([true, false, false]);
	});

	it('says nothing about what the rules allow: an actor is active whatever there is to take', () => {
		const runner = opened();
		// One card left: three cannot be taken, and the actor is active all the same. The tomaton deals with what is sent.
		const oneLeft = TomatonRunner.resume({ tomaton, stored: withCardsLeft({ sessionState: runner.stored, count: 1 }), recorder: IGNORING_RECORDER });
		expect(isActiveAt(oneLeft)).toEqual([true, false, false]);
	});

	it('follows the session: once the active actor has passed, the next actor is active', () => {
		const runner = opened();
		given(runner.sendAction({ actorIndex: 0, action: PASS }));
		expect(isActiveAt(runner)).toEqual([false, true, false]);
	});

	it('says nobody is active once the session is over', () => {
		const runner = opened();
		given(runner.sendAction({ actorIndex: 0, action: take(3) }));
		given(runner.sendAction({ actorIndex: 1, action: take(3) }));
		expect(isActiveAt(runner)).toEqual([false, false, false]);
	});

	it('says that anyone who is not an actor is not active', () => {
		expect(given(opened().isActive(7))).toBe(false);
		expect(given(opened().isActive(-1))).toBe(false);
	});
});

describe('sendAction', () => {
	it('sends the action to the tomaton as that actor, and the runner goes on from there', () => {
		const runner = opened();
		const before = runner.stored;
		given(runner.sendAction({ actorIndex: 0, action: take(2) }));
		expect(runner.stored).toEqual(given(sendAction({ tomaton, sessionState: before, actorIndex: 0, action: take(2), recorder: IGNORING_RECORDER })).sessionState);
		expect(contextOf(runner).hands[0]).toHaveLength(2);
	});

	it('hands the recorder it was opened with the views taken on the way, as `sendAction` hands them, and gives no view itself', () => {
		const { runner, recorder } = openedWithRecorder();
		const before = runner.stored;
		const fromTheEngine = makeKeepingRecorder();
		expect(given(runner.sendAction({ actorIndex: 0, action: take(2) }))).toBeUndefined();
		given(sendAction({ tomaton, sessionState: before, actorIndex: 0, action: take(2), recorder: fromTheEngine }));
		expect(recorder.handed.slice(1)).toEqual(fromTheEngine.handed);
	});

	it('fails, and leaves the runner exactly as it was, when the tomaton refuses the action, handing the recorder nothing', () => {
		const { runner, recorder } = openedWithRecorder();
		const before = runner.stored;
		expect(failureOf(runner.sendAction({ actorIndex: 1, action: take(2) }))).toEqual({ refused: 'not_active', message: 'actor 1 is not active now' });
		expect(failureOf(runner.sendAction({ actorIndex: 0, action: take(9) })).refused).toBe('invalid_action');
		expect(runner.stored).toBe(before);
		expect(recorder.handed).toHaveLength(1);
	});

	it('fails, and leaves the runner as it was, when the tomaton itself fails, handing the recorder nothing', () => {
		const touchy = runnable((draft) => (draft.mainFunction.states.start.assigns[0].value = 'context.scores[9]'));
		const recorder = makeKeepingRecorder();
		const runner = given(TomatonRunner.open({ tomaton: touchy, actorCount: 3, seed: SEED, recorder }));
		const before = runner.stored;
		expect(failureOf(runner.sendAction({ actorIndex: 0, action: take(1) })).failed).toBe('mainFunction.states.start.assigns.0.value');
		expect(runner.stored).toBe(before);
		expect(recorder.handed).toHaveLength(1);
	});

	it('applies an action against the rules as the tomaton does: asking for more than the deck holds takes what is left', () => {
		const opening = opened();
		const twoLeft = TomatonRunner.resume({ tomaton, stored: withCardsLeft({ sessionState: opening.stored, count: 2 }), recorder: IGNORING_RECORDER });
		given(twoLeft.sendAction({ actorIndex: 0, action: take(3) }));
		expect(contextOf(twoLeft).hands[0]).toHaveLength(2);
	});

	it('does nothing until its Effect is run, and then acts on the runner as it is by then', () => {
		const runner = opened();
		const before = runner.stored;
		const pass = runner.sendAction({ actorIndex: 1, action: PASS });
		expect(runner.stored).toBe(before);
		// Made while actor 0 was active, run once actor 1 is: it is accepted.
		given(runner.sendAction({ actorIndex: 0, action: PASS }));
		given(pass);
		expect(contextOf(runner).currentActorIndex).toBe(2);
	});

	it('ends the session with the action that reaches a final state: the runner is over and has its result', () => {
		const runner = opened();
		given(runner.sendAction({ actorIndex: 0, action: take(3) }));
		given(runner.sendAction({ actorIndex: 1, action: take(3) }));
		expect(runner.isOver).toBe(true);
		expect(runner.result).toHaveLength(3);
		expect(failureOf(runner.sendAction({ actorIndex: 2, action: PASS })).refused).toBe('session_over');
	});
});

describe('the session of a runner', () => {
	it('is given again by the seed it was opened with and the actions it applied, views included', () => {
		const { runner, recorder } = openedWithRecorder();
		const actorActions = [[0, take(1)], [1, PASS], [2, take(3)], [0, take(2)]] as const;
		const fromTheEngine = makeKeepingRecorder();
		let sessionState = given(startSession({ tomaton, actorCount: 3, seed: SEED, recorder: fromTheEngine })).sessionState;
		for (const [actorIndex, action] of actorActions) {
			given(runner.sendAction({ actorIndex, action }));
			sessionState = given(sendAction({ tomaton, sessionState, actorIndex, action, recorder: fromTheEngine })).sessionState;
		}
		expect(sessionState).toEqual(runner.stored);
		expect(recorder.handed).toEqual(fromTheEngine.handed);
	});
});

describe('what the runner offers', () => {
	it('is its tomaton, its methods, its actor count, result and whether it is over, and `stored`, the one way to the session state: no getter of the session state, no seed, and no recorder', () => {
		const offered = Object.getOwnPropertyNames(TomatonRunner.prototype).filter((name) => name !== 'constructor');
		expect(offered.sort()).toEqual(['actorCount', 'infoOf', 'isActive', 'isOver', 'result', 'sendAction', 'stored']);
		expect(Object.keys(opened())).toEqual(['tomaton']);
	});
});

describe('stored', () => {
	it('is the session state the engine gave, and nothing beside it', () => {
		const runner = opened();
		given(runner.sendAction({ actorIndex: 0, action: take(2) }));
		const started = given(startSession({ tomaton, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER })).sessionState;
		expect(runner.stored).toEqual(given(sendAction({ tomaton, sessionState: started, actorIndex: 0, action: take(2), recorder: IGNORING_RECORDER })).sessionState);
	});

	it('is plain JSON that the schema of a session state reads back as it was', () => {
		const runner = opened();
		given(runner.sendAction({ actorIndex: 0, action: take(2) }));
		const read = Schema.decodeUnknownSync(SessionState)(JSON.parse(JSON.stringify(runner.stored)));
		expect(read).toEqual(runner.stored);
	});
});

describe('TomatonRunner.resume', () => {
	it('gives a runner whose `stored` is the one it was resumed from', () => {
		const runner = opened();
		given(runner.sendAction({ actorIndex: 0, action: take(2) }));
		expect(TomatonRunner.resume({ tomaton, stored: runner.stored, recorder: IGNORING_RECORDER }).stored).toEqual(runner.stored);
	});

	it('goes on from what was stored, as the runner it was stored from does, handing the views to the recorder it is resumed with', () => {
		const { runner, recorder } = openedWithRecorder();
		given(runner.sendAction({ actorIndex: 0, action: take(2) }));
		const stored = Schema.decodeUnknownSync(SessionState)(JSON.parse(JSON.stringify(runner.stored)));
		const resumedRecorder = makeKeepingRecorder();
		const resumed = TomatonRunner.resume({ tomaton, stored, recorder: resumedRecorder });
		expect(resumed.stored).toEqual(runner.stored);
		given(runner.sendAction({ actorIndex: 1, action: take(3) }));
		given(resumed.sendAction({ actorIndex: 1, action: take(3) }));
		expect(resumedRecorder.handed).toEqual(recorder.handed.slice(2));
		expect(resumed.stored).toEqual(runner.stored);
		expect(given(resumed.infoOf(2))).toEqual(given(runner.infoOf(2)));
		expect(given(viewOf({ tomaton, sessionState: resumed.stored, actorIndex: 2 }))).toEqual(given(viewOf({ tomaton, sessionState: runner.stored, actorIndex: 2 })));
	});

	it('applies nothing again: the stored session state is where it stands', () => {
		const runner = opened();
		const resumed = TomatonRunner.resume({ tomaton, stored: runner.stored, recorder: IGNORING_RECORDER });
		expect(resumed.stored).toBe(runner.stored);
	});

	it('refuses, when it is next used, a session state the tomaton could not have given', () => {
		const resumed = TomatonRunner.resume({ tomaton, stored: { ...opened().stored, state: 'nowhere' }, recorder: IGNORING_RECORDER });
		expect(failureOf(resumed.isActive(0)).refused).toBe('session_state');
	});
});
