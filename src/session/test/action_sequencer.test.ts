/** The sequencer: it works out each actor's state, keeps what is submitted, and performs a scene when it is asked to. */
import { Effect, Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { sendAction, startSession } from '../../engine/index.ts';
import { type Draft as TomatonDraft, IGNORING_RECORDER, type KeepingRecorder, makeKeepingRecorder, runnable } from '../../engine/test/tomaton.ts';
import type { ValidTomaton } from '../../validator/valid_tomaton.ts';
import { DEFAULT_SCENE_LIMIT, ActionSequencer, ACTION_SEQUENCER_REFUSALS, StoredActionSequencer } from '../action_sequencer.ts';
import { TomatonRunner, type ActorAction } from '../tomaton_runner.ts';
import type { SessionFailure, Progress } from '../session_progress.ts';
import { actorActionsOf } from '../session_record.ts';
import { ORDER_SEED, PASS, SEED, type Submitted, everyoneActive, failureOf, given, letAnyoneSend, opened, performSceneOf, submitAll, take, takenIn } from './actors.ts';

const tomaton = runnable();
const contextOf = (sequencer: ActionSequencer): TomatonDraft => sequencer.runner.stored.context;

/** Everything the sequencer says of how the session proceeds from now on, starting with what its store holds now. */
const watchProgress = (sequencer: ActionSequencer): Array<Progress | undefined> => {
	const happened = [sequencer.progressStore.value];
	sequencer.progressStore.subscribe((progress) => happened.push(progress));
	return happened;
};
/** What each thing said is, in a word or two: `start`, `scene 1`, `end after 2`, or `nothing` for a store that holds nothing. */
const namesOf = (happened: ReadonlyArray<Progress | undefined>): ReadonlyArray<string> =>
	happened.map((progress) => (progress === undefined ? 'nothing' : progress.type === 'scene' ? `scene ${progress.scene}` : progress.type === 'end' ? `end after ${progress.scenes}` : progress.type));
/** The actions of a scene that was performed, each with its actor. */
const actorActionsIn = (progress: Progress | undefined): ReadonlyArray<ActorAction> => (progress?.type === 'scene' ? progress.actions : []);
/** A sequencer of `tomaton` for three actors, opened with a recorder that keeps whatever the engine hands it. */
const openedKeeping = (tomaton: ValidTomaton): { readonly sequencer: ActionSequencer; readonly recorder: KeepingRecorder } => {
	const recorder = makeKeepingRecorder();
	return { sequencer: given(ActionSequencer.open({ tomaton, actorCount: 3, seed: SEED, orderSeed: ORDER_SEED, recorder })), recorder };
};
/** How many cards each actor is told the deck holds now. */
const deckSizesOf = (sequencer: ActionSequencer): ReadonlyArray<number> => sequencer.actorStates.map((state) => (state.info as TomatonDraft).deckSize);
/** Whether each actor is active now, in actor order. */
const isActiveOf = (sequencer: ActionSequencer): ReadonlyArray<boolean> => sequencer.actorStates.map((state) => state.isActive);

describe('ActionSequencer.open', () => {
	it('opens a runner for that many actors, with the session `startSession` would start', () => {
		const { sequencer } = opened({ tomaton });
		expect(sequencer.runner.actorCount).toBe(3);
		expect(sequencer.actorCount).toBe(3);
		expect(sequencer.runner.stored).toEqual(Effect.runSync(startSession({ tomaton, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER })).sessionState);
	});

	it('runs the tomaton it was given', () => {
		expect(opened({ tomaton }).sequencer.tomaton).toBe(tomaton);
	});

	it('is at scene 1 with nothing submitted and nothing applied, and every actor has a state already', () => {
		const { sequencer, recorder } = opened({ tomaton });
		expect(sequencer.scene).toBe(1);
		expect(sequencer.submittedActions.size).toBe(0);
		expect(takenIn(recorder)).toEqual([]);
		expect(isActiveOf(sequencer)).toEqual([true, false, false]);
	});

	it('refuses, as the tomaton does, a number of actors the tomaton does not take', () => {
		expect(failureOf(ActionSequencer.open({ tomaton, actorCount: 1, seed: SEED, orderSeed: ORDER_SEED, recorder: IGNORING_RECORDER }))).toEqual({ refused: 'actor_count', message: 'this tomaton takes 2 to 4 actors, not 1' });
	});
});

describe('actorStates', () => {
	it('has the state of every actor, in actor order', () => {
		const { sequencer } = opened({ tomaton });
		expect(sequencer.actorStates.map((state) => [state.actorIndex, state.actorCount])).toEqual([[0, 3], [1, 3], [2, 3]]);
	});

	it("holds each actor's own info, and nobody else's", () => {
		const { sequencer } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, take(2)]] });
		expect(sequencer.actorStates.map((state) => (state.info as TomatonDraft).myScore > 0)).toEqual([true, false, false]);
		expect(sequencer.actorStates.map((state) => state.info)).toEqual([0, 1, 2].map((actorIndex) => given(sequencer.runner.infoOf(actorIndex))));
	});

	it('tells an actor whether it is active, and nothing about what the rules allow, nor what it is shown', () => {
		const [state] = opened({ tomaton }).sequencer.actorStates;
		expect(state?.isActive).toBe(true);
		expect(Object.keys(state ?? {}).sort()).toEqual(['actorCount', 'actorIndex', 'info', 'isActive']);
	});

	it('holds the info of an actor who is not active too', () => {
		const { sequencer } = opened({ tomaton });
		expect(sequencer.actorStates.map((state) => [state.isActive, (state.info as TomatonDraft).deckSize])).toEqual([
			[true, 6],
			[false, 6],
			[false, 6],
		]);
	});

	it('changes when a scene is performed, and only then: submitting leaves it as it is', () => {
		const { sequencer } = opened({ tomaton });
		const atFirst = sequencer.actorStates;
		submitAll({ sequencer, submitted: [[0, PASS]] });
		expect(sequencer.actorStates).toBe(atFirst);
		given(sequencer.performScene());
		expect(isActiveOf(sequencer)).toEqual([false, true, false]);
	});

	it('says that nobody is active once the session is over', () => {
		const { sequencer } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, take(3)]] });
		performSceneOf({ sequencer, submitted: [[1, take(3)]] });
		expect(sequencer.runner.isOver).toBe(true);
		expect(isActiveOf(sequencer)).toEqual([false, false, false]);
	});
});

describe('the store of progress', () => {
	it('holds the start at first, and nothing else: no scene, and no view', () => {
		const { sequencer } = opened({ tomaton });
		expect(sequencer.progressStore.value).toEqual({ type: 'start' });
	});

	it('is given a scene as one thing, with the number it was performed as, and nothing for the start of the next', () => {
		const { sequencer } = opened({ tomaton });
		const happened = watchProgress(sequencer);
		performSceneOf({ sequencer, submitted: [[0, PASS]] });
		expect(namesOf(happened)).toEqual(['start', 'scene 1']);
	});

	it('is given nothing while the sequencer only keeps what is submitted', () => {
		const { sequencer } = opened({ tomaton });
		const happened = watchProgress(sequencer);
		submitAll({ sequencer, submitted: [[0, PASS]] });
		expect(namesOf(happened)).toEqual(['start']);
	});

	it('says in a scene which actions the tomaton applied, each with its actor', () => {
		const { sequencer } = opened({ tomaton: everyoneActive() });
		const happened = watchProgress(sequencer);
		performSceneOf({ sequencer, submitted: [[0, PASS], [1, PASS], [2, PASS]] });
		expect([...actorActionsIn(happened[1])].sort((left, right) => left.actorIndex - right.actorIndex)).toEqual([0, 1, 2].map((actorIndex) => ({ actorIndex, action: PASS })));
	});

	it('leaves out of a scene an action the tomaton refused', () => {
		// Actor 2 sends too, though it is not active: the tomaton applies actor 0's action and refuses the other.
		const { sequencer } = opened({ tomaton });
		const happened = watchProgress(sequencer);
		performSceneOf({ sequencer, submitted: [[2, PASS], [0, PASS]] });
		expect(actorActionsIn(happened[1])).toEqual([{ actorIndex: 0, action: PASS }]);
	});

	it('says a scene with no actions when the tomaton applied none of them', () => {
		const { sequencer } = opened({ tomaton });
		const happened = watchProgress(sequencer);
		performSceneOf({ sequencer, submitted: [[0, take(9)]] });
		expect(happened[1]).toEqual({ type: 'scene', scene: 1, actions: [] });
		expect(namesOf(happened)).toEqual(['start', 'scene 1']);
	});

	it('says in each scene the actions of that scene alone, with the number of the scene they were submitted for', () => {
		const { sequencer } = opened({ tomaton });
		const happened = watchProgress(sequencer);
		const firstScene = sequencer.scene;
		performSceneOf({ sequencer, submitted: [[0, take(1)]] });
		const secondScene = sequencer.scene;
		performSceneOf({ sequencer, submitted: [[1, PASS]] });
		const scenes = happened.flatMap((progress) => (progress?.type === 'scene' ? [{ scene: progress.scene, actions: actorActionsIn(progress) }] : []));
		expect(scenes).toEqual([
			{ scene: firstScene, actions: [{ actorIndex: 0, action: take(1) }] },
			{ scene: secondScene, actions: [{ actorIndex: 1, action: PASS }] },
		]);
		expect([firstScene, secondScene]).toEqual([1, 2]);
	});

	it('hands the recorder it was opened with the views of each action the tomaton applied, in the order they were applied, as a runner hands them', () => {
		const { sequencer, recorder } = openedKeeping(everyoneActive());
		const happened = watchProgress(sequencer);
		performSceneOf({ sequencer, submitted: [[0, take(1)], [1, take(2)], [2, PASS]] });
		const actions = actorActionsIn(happened[1]);
		expect(actions).toHaveLength(3);
		const again = makeKeepingRecorder();
		const runner = given(TomatonRunner.open({ tomaton: everyoneActive(), actorCount: 3, seed: SEED, recorder: again }));
		for (const actorAction of actions) {
			given(runner.sendAction(actorAction));
		}
		expect(recorder.handed).toEqual(again.handed);
	});

	it('hands the recorder nothing for an action the tomaton refused', () => {
		// Actor 2 sends too, though it is not active: the tomaton applies actor 0's action and refuses the other.
		const { sequencer, recorder } = openedKeeping(tomaton);
		performSceneOf({ sequencer, submitted: [[2, PASS], [0, PASS]] });
		expect(recorder.handed).toHaveLength(2);
	});

	it('shows the actors nothing in the middle of a scene: their states change once, after the scene is said', () => {
		const { sequencer } = opened({ tomaton: everyoneActive() });
		const before = sequencer.actorStates;
		const statesWhenSaid: Array<ReadonlyArray<unknown>> = [];
		sequencer.progressStore.subscribe((progress) => {
			if (progress?.type === 'scene') {
				statesWhenSaid.push(sequencer.actorStates);
			}
		});
		performSceneOf({ sequencer, submitted: [[0, take(1)], [1, take(2)], [2, PASS]] });
		expect(statesWhenSaid).toEqual([before]);
		expect(sequencer.actorStates).not.toEqual(before);
	});

	it('says nothing more for the next scene than the scene performed', () => {
		const { sequencer } = opened({ tomaton });
		const happened = watchProgress(sequencer);
		performSceneOf({ sequencer, submitted: [[0, take(2)]] });
		expect(happened).toHaveLength(2);
	});

	it('is given the end after the last scene once the session is over, with how many scenes were performed and the result, and no view', () => {
		const { sequencer } = opened({ tomaton });
		const happened = watchProgress(sequencer);
		performSceneOf({ sequencer, submitted: [[0, take(3)]] });
		performSceneOf({ sequencer, submitted: [[1, take(3)]] });
		expect(namesOf(happened)).toEqual(['start', 'scene 1', 'scene 2', 'end after 2']);
		expect(happened.at(-1)).toEqual({ type: 'end', scenes: 2, result: sequencer.runner.result });
	});

	it('says the end once every actor is shown the session over, where nobody is active', () => {
		const { sequencer } = opened({ tomaton });
		const sendableWhenEnded: Array<ReadonlyArray<boolean>> = [];
		sequencer.progressStore.subscribe((progress) => {
			if (progress?.type === 'end') {
				sendableWhenEnded.push(isActiveOf(sequencer));
			}
		});
		performSceneOf({ sequencer, submitted: [[0, take(3)]] });
		performSceneOf({ sequencer, submitted: [[1, take(3)]] });
		expect(sendableWhenEnded).toEqual([[false, false, false]]);
	});

	it('holds the last thing that happened for one who starts watching late', () => {
		const { sequencer } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, PASS]] });
		expect(namesOf(watchProgress(sequencer))).toEqual(['scene 1']);
	});
});

describe('submit: what an actor sends', () => {
	it('is only kept: nothing is applied, also once every actor has submitted', () => {
		const { sequencer, recorder } = opened({ tomaton: everyoneActive() });
		submitAll({ sequencer, submitted: [[0, PASS], [1, PASS], [2, PASS]] });
		expect(takenIn(recorder)).toEqual([]);
		expect(sequencer.scene).toBe(1);
	});

	it('goes into what was submitted, under its actor', () => {
		const { sequencer } = opened({ tomaton: everyoneActive() });
		submitAll({ sequencer, submitted: [[2, take(1)], [0, PASS]] });
		expect([...sequencer.submittedActions].sort()).toEqual([[0, PASS], [2, take(1)]]);
	});

	it('leaves what was submitted before as it was: what `submittedActions` gave is not changed', () => {
		const { sequencer } = opened({ tomaton: everyoneActive() });
		submitAll({ sequencer, submitted: [[0, PASS]] });
		const before = sequencer.submittedActions;
		submitAll({ sequencer, submitted: [[1, PASS]] });
		expect([before.size, sequencer.submittedActions.size]).toEqual([1, 2]);
	});

	it('is kept from an actor who is not active now too, though no scene waits for it: the tomaton refuses it when the scene is performed', () => {
		const { sequencer, recorder } = opened({ tomaton });
		// Actor 0 is active, and actor 1 after it in either order, so actor 2 is never active when its pass is applied.
		submitAll({ sequencer, submitted: [[2, PASS]] });
		expect([[...sequencer.submittedActions], sequencer.actorsYetToSubmit, sequencer.isSceneReady]).toEqual([[[2, PASS]], [0], false]);
		performSceneOf({ sequencer, submitted: [[0, take(1)]] });
		expect(takenIn(recorder)).toEqual(['0:TAKE 1']);
	});

	it('replaces an earlier one from the same actor that has not been applied yet', () => {
		const { sequencer, recorder } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, take(1)], [0, take(3)]] });
		expect(actorActionsOf(recorder.record)).toEqual([{ actorIndex: 0, action: take(3) }]);
	});

	it('is refused when the session has gone on since the scene it was sent for', () => {
		const { sequencer } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, PASS]] });
		expect(failureOf(sequencer.submit({ actorIndex: 1, scene: 1, action: PASS }))).toEqual({ actionSequencerRefused: 'scene_passed', message: 'this was sent for scene 1, and the session is at scene 2 now' });
		expect(sequencer.submittedActions.size).toBe(0);
	});

	it.each([-1, 3, 0.5])('is refused for actor %d, which the runner does not have', (actorIndex) => {
		expect(failureOf(opened({ tomaton }).sequencer.submit({ actorIndex, scene: 1, action: PASS }))).toEqual({ actionSequencerRefused: 'not_an_actor', message: `there is no actor ${actorIndex} in a session of 3 actors` });
	});

	it('does nothing until its Effect is run', () => {
		const { sequencer } = opened({ tomaton });
		const submitting = sequencer.submit({ actorIndex: 0, scene: 1, action: PASS });
		expect(sequencer.submittedActions.size).toBe(0);
		given(submitting);
		expect(sequencer.submittedActions.size).toBe(1);
	});
});

describe('actorsYetToSubmit', () => {
	it('is every actor who is active, in actor order, while nothing was submitted for the scene', () => {
		expect(opened({ tomaton: everyoneActive() }).sequencer.actorsYetToSubmit).toEqual([0, 1, 2]);
	});

	it('never has an actor who is not active: it is actor 0 alone at the start of the small tomaton, whom `context.currentActorIndex` names', () => {
		expect(opened({ tomaton }).sequencer.actorsYetToSubmit).toEqual([0]);
	});

	it('leaves out each actor who submitted, whoever submitted first', () => {
		const { sequencer } = opened({ tomaton: everyoneActive() });
		submitAll({ sequencer, submitted: [[2, PASS], [0, PASS]] });
		expect(sequencer.actorsYetToSubmit).toEqual([1]);
	});

	it('is nobody once every actor who is active has submitted, and the scene is ready', () => {
		const { sequencer } = opened({ tomaton });
		submitAll({ sequencer, submitted: [[0, PASS]] });
		expect([sequencer.actorsYetToSubmit, sequencer.isSceneReady]).toEqual([[], true]);
	});

	it('is whom the next scene waits for once a scene was performed', () => {
		const { sequencer } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, PASS]] });
		expect(sequencer.actorsYetToSubmit).toEqual([1]);
	});

	it('is nobody once the session is over', () => {
		const { sequencer } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, take(3)]] });
		performSceneOf({ sequencer, submitted: [[1, take(3)]] });
		expect(sequencer.actorsYetToSubmit).toEqual([]);
	});
});

describe('isSceneReady', () => {
	/** Whether a scene is ready once these were submitted to a new session. */
	const readyAfter = ({ of = tomaton, submitted }: { readonly of?: typeof tomaton; readonly submitted: Submitted }): boolean => {
		const { sequencer } = opened({ tomaton: of });
		submitAll({ sequencer, submitted });
		return sequencer.isSceneReady;
	};

	it('is not, while nothing was submitted', () => {
		expect(readyAfter({ submitted: [] })).toBe(false);
	});

	it('is not, while an actor who is active has not submitted', () => {
		expect(readyAfter({ of: everyoneActive(), submitted: [[0, PASS], [1, PASS]] })).toBe(false);
	});

	it('is, once every actor who is active has submitted', () => {
		expect(readyAfter({ of: everyoneActive(), submitted: [[0, PASS], [1, PASS], [2, PASS]] })).toBe(true);
	});

	it('does not wait for an actor who is not active', () => {
		expect(readyAfter({ submitted: [[0, take(2)]] })).toBe(true);
	});

	it('is not, while only an actor who is not active has submitted', () => {
		expect(readyAfter({ submitted: [[1, PASS]] })).toBe(false);
	});

	it('is not once the session is over, where nobody is active', () => {
		const { sequencer } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, take(3)]] });
		performSceneOf({ sequencer, submitted: [[1, take(3)]] });
		expect([sequencer.runner.isOver, sequencer.isSceneReady]).toEqual([true, false]);
		submitAll({ sequencer, submitted: [[2, PASS]] });
		expect(sequencer.isSceneReady).toBe(false);
	});

	it('is not any more once the scene was performed: the next one waits for new actions', () => {
		const { sequencer } = opened({ tomaton: everyoneActive() });
		performSceneOf({ sequencer, submitted: [[0, PASS], [1, PASS], [2, PASS]] });
		expect(sequencer.isSceneReady).toBe(false);
		submitAll({ sequencer, submitted: [[0, PASS], [1, PASS]] });
		expect(sequencer.isSceneReady).toBe(false);
	});
});

describe('performScene', () => {
	it('passes the submitted actions to the runner, and counts a scene', () => {
		const { sequencer, recorder } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, take(2)]] });
		expect(actorActionsOf(recorder.record)).toEqual([{ actorIndex: 0, action: take(2) }]);
		expect(contextOf(sequencer).hands[0]).toHaveLength(2);
		expect(sequencer.scene).toBe(2);
	});

	it('counts a scene, whether the tomaton applied its actions or not', () => {
		const { sequencer, recorder } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, take(9)]] });
		expect([sequencer.scene, takenIn(recorder).length]).toEqual([2, 0]);
		performSceneOf({ sequencer, submitted: [[0, PASS]] });
		expect([sequencer.scene, takenIn(recorder).length]).toEqual([3, 1]);
	});

	it('works every state out again, also when the tomaton applied none of its actions', () => {
		const { sequencer } = opened({ tomaton });
		const atFirst = sequencer.actorStates;
		performSceneOf({ sequencer, submitted: [[0, take(9)]] });
		expect(sequencer.actorStates).not.toBe(atFirst);
		expect(sequencer.actorStates).toEqual(atFirst);
	});

	it('counts one scene however many actions it applied', () => {
		const { sequencer, recorder } = opened({ tomaton: everyoneActive() });
		performSceneOf({ sequencer, submitted: [[0, PASS], [1, PASS], [2, PASS]] });
		expect(takenIn(recorder)).toHaveLength(3);
		expect(sequencer.scene).toBe(2);
	});

	it('gives every actor the state after all of its actions: nobody is shown one in the middle of a scene', () => {
		const { sequencer } = opened({ tomaton: everyoneActive() });
		const sizes = [deckSizesOf(sequencer)];
		sequencer.progressStore.subscribe(() => sizes.push(deckSizesOf(sequencer)));
		performSceneOf({ sequencer, submitted: [[0, take(1)], [1, take(1)], [2, take(1)]] });
		sizes.push(deckSizesOf(sequencer));
		// Six cards, then three: nobody was told five or four, not even when the scene was shown.
		expect(new Set(sizes.flat())).toEqual(new Set([6, 3]));
		expect(deckSizesOf(sequencer)).toEqual([3, 3, 3]);
	});

	it('leaves nothing submitted: what was submitted was for the scene that ended', () => {
		const { sequencer } = opened({ tomaton: everyoneActive() });
		submitAll({ sequencer, submitted: [[0, PASS], [1, PASS], [2, PASS]] });
		given(sequencer.performScene());
		expect(sequencer.submittedActions.size).toBe(0);
	});

	it('applies whatever was submitted: whether a scene is ready is asked before', () => {
		const { sequencer, recorder } = opened({ tomaton: everyoneActive() });
		performSceneOf({ sequencer, submitted: [[1, PASS]] });
		expect(takenIn(recorder)).toEqual(['1:PASS']);
	});

	it('does nothing until its Effect is run', () => {
		const { sequencer } = opened({ tomaton });
		submitAll({ sequencer, submitted: [[0, PASS]] });
		const applying = sequencer.performScene();
		expect(sequencer.scene).toBe(1);
		given(applying);
		expect(sequencer.scene).toBe(2);
	});
});

describe('the actions of a scene are applied in a random order', () => {
	/** The actors in the order their actions were applied, scene by scene, for three actors who all pass in each of twelve scenes. */
	const ordersWith = (orderSeed: ReadonlyArray<number>): ReadonlyArray<string> => {
		const { sequencer, recorder } = opened({ tomaton: everyoneActive(), orderSeed });
		for (let performed = 0; performed < 12; performed++) {
			performSceneOf({ sequencer, submitted: [[0, PASS], [1, PASS], [2, PASS]] });
		}
		const actors = actorActionsOf(recorder.record).map((actorAction) => actorAction.actorIndex).join('');
		return Array.from({ length: actors.length / 3 }, (_, scene) => actors.slice(scene * 3, scene * 3 + 3));
	};

	it('applies every action that was submitted, each once', () => {
		const orders = ordersWith([1]);
		expect(orders).toHaveLength(12);
		for (const order of orders) {
			expect([...order].sort().join('')).toBe('012');
		}
	});

	it('is not always actor order, nor always the same order', () => {
		const orders = ordersWith([1]);
		expect(new Set(orders).size).toBeGreaterThan(1);
		expect(orders.some((order) => order !== '012')).toBe(true);
	});

	it('is the same again for the same `orderSeed`, and different for another', () => {
		expect(ordersWith([1])).toEqual(ordersWith([1]));
		expect(ordersWith([1])).not.toEqual(ordersWith([2]));
	});

	it('does not depend on which actor submitted first', () => {
		const orderAfter = (submitted: Submitted) => {
			const { sequencer, recorder } = opened({ tomaton: everyoneActive() });
			performSceneOf({ sequencer, submitted });
			return takenIn(recorder);
		};
		expect(orderAfter([[2, PASS], [0, PASS], [1, PASS]])).toEqual(orderAfter([[0, PASS], [1, PASS], [2, PASS]]));
	});

	it('draws nothing from the session: the tomaton deals the same cards whatever the order', () => {
		const deckWith = (orderSeed: ReadonlyArray<number>) => {
			const { sequencer } = opened({ tomaton: everyoneActive(), orderSeed });
			performSceneOf({ sequencer, submitted: [[0, take(1)], [1, PASS], [2, take(2)]] });
			return [contextOf(sequencer).deck, sequencer.runner.stored.random];
		};
		expect(deckWith([1])).toEqual(deckWith([2]));
	});
});

describe('an action the tomaton refuses by the time it is applied', () => {
	it('is dropped: three actors each take three of six cards, and the third finds the session over', () => {
		const { sequencer, recorder } = opened({ tomaton: everyoneActive() });
		performSceneOf({ sequencer, submitted: [[0, take(3)], [1, take(3)], [2, take(3)]] });
		expect(actorActionsOf(recorder.record).map((actorAction) => actorAction.action)).toEqual([take(3), take(3)]);
		expect(sequencer.runner.isOver).toBe(true);
	});

	it('does not stop the others of the same scene from being applied', () => {
		// Actor 2 sends too, though actor 0 is active, and actor 1 after: whichever is applied first, the tomaton takes one and refuses the other.
		const { sequencer, recorder } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[2, PASS], [0, PASS]] });
		expect(takenIn(recorder)).toEqual(['0:PASS']);
	});

	it('can be accepted because of the order it was applied in: what one action changes, the next one meets', () => {
		// Actors 0 and 1 both pass while actor 0 is active. Applied 0 then 1, each is active when its pass is applied; applied 1 then 0, actor 1 is not.
		const acceptedWith = (orderSeed: ReadonlyArray<number>) => {
			const { sequencer, recorder } = opened({ tomaton, orderSeed });
			performSceneOf({ sequencer, submitted: [[1, PASS], [0, PASS]] });
			return takenIn(recorder).length;
		};
		expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => acceptedWith([seed])))).toEqual(new Set([1, 2]));
	});

	it('is dropped when it is sent after the session is over', () => {
		const { sequencer, recorder } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, take(3)]] });
		performSceneOf({ sequencer, submitted: [[1, take(3)]] });
		performSceneOf({ sequencer, submitted: [[2, PASS]] });
		expect(takenIn(recorder)).toEqual(['0:TAKE 3', '1:TAKE 3']);
	});
});

describe('a session the sequencer proceeded', () => {
	/** A session the sequencer proceeded to its end, and its recorder. */
	const proceededToItsEnd = () => {
		const { sequencer, recorder } = opened({ tomaton });
		for (const submitted of [[[0, take(1)]], [[1, PASS]], [[2, take(2)]], [[0, take(3)]]] as ReadonlyArray<Submitted>) {
			performSceneOf({ sequencer, submitted });
		}
		return { sequencer, recorder };
	};
	/** The session state the engine gives for the start and each action in order, given from the seed alone, and the recorder it handed the views to. */
	const appliedAgain = (actorActions: ReadonlyArray<ActorAction>) => {
		const recorder = makeKeepingRecorder();
		let { sessionState } = Effect.runSync(startSession({ tomaton, actorCount: 3, seed: SEED, recorder }));
		for (const { actorIndex, action } of actorActions) {
			sessionState = Effect.runSync(sendAction({ tomaton, sessionState, actorIndex, action, recorder })).sessionState;
		}
		return { sessionState, recorder };
	};

	it('is given again by its seed and the actions of its record, without any actor', () => {
		const { sequencer, recorder } = proceededToItsEnd();
		expect(sequencer.runner.isOver).toBe(true);
		expect(appliedAgain(actorActionsOf(recorder.record)).sessionState).toEqual(sequencer.runner.stored);
	});

	it('hands its recorder the views again, given from its seed and actions', () => {
		const { sequencer, recorder } = openedKeeping(tomaton);
		const happened = watchProgress(sequencer);
		for (const submitted of [[[0, take(1)]], [[1, PASS]], [[2, take(2)]], [[0, take(3)]]] as ReadonlyArray<Submitted>) {
			performSceneOf({ sequencer, submitted });
		}
		expect(sequencer.runner.isOver).toBe(true);
		expect(appliedAgain(happened.flatMap(actorActionsIn)).recorder.handed).toEqual(recorder.handed);
	});
});

describe("when the tomaton's own rules fail in a scene", () => {
	it('performing the scene fails as the tomaton', () => {
		const touchy = runnable((draft: TomatonDraft) => (draft.mainFunction.states.start.assigns[0].value = 'context.scores[9]'));
		const { sequencer, recorder } = opened({ tomaton: touchy });
		submitAll({ sequencer, submitted: [[0, take(1)]] });
		expect(failureOf(sequencer.performScene()).tomatonFailed).toBe('mainFunction.states.start.assigns.0.value');
		expect(takenIn(recorder)).toEqual([]);
	});

	/** Everyone is active, and the second card taken in a session makes the tomaton fail. Two actors take a card, and the scene is performed before the third has submitted. */
	const failingOnSecondTake = () => {
		const touchy = runnable((draft: TomatonDraft) => {
			letAnyoneSend(draft);
			draft.mainFunction.states.start.assigns[0].value = 'context.picksMade == 0 ? action.count : context.scores[9]';
		});
		const session = opened({ tomaton: touchy });
		const happened = watchProgress(session.sequencer);
		submitAll({ sequencer: session.sequencer, submitted: [[0, take(1)], [1, take(1)]] });
		return { ...session, happened, failure: failureOf(session.sequencer.performScene()) };
	};

	it('the actions applied before the one it failed on stand', () => {
		const { recorder, failure } = failingOnSecondTake();
		expect(failure.tomatonFailed).toBe('mainFunction.states.start.assigns.0.value');
		expect(takenIn(recorder)).toHaveLength(1);
	});

	it('the scene is said with them, and counted, and then that the session failed in that scene, on the action it failed on', () => {
		const { sequencer, happened, recorder } = failingOnSecondTake();
		const [taken] = actorActionsOf(recorder.record);
		const failedOn: ActorAction = { actorIndex: taken?.actorIndex === 0 ? 1 : 0, action: take(1) };
		expect(actorActionsIn(happened[1])).toEqual(actorActionsOf(recorder.record));
		expect(namesOf(happened)).toEqual(['start', 'scene 1', 'failed']);
		expect(happened[2]).toEqual({ type: 'failed', scene: 1, failure: { type: 'tomaton', actorAction: failedOn, path: 'mainFunction.states.start.assigns.0.value', message: expect.any(String) } });
		expect(sequencer.scene).toBe(2);
	});

	it('ends the session: nobody is active, no scene is ready, and nobody is shown anything more', () => {
		const { sequencer } = failingOnSecondTake();
		expect([sequencer.isOver, sequencer.hasFailed, sequencer.runner.isOver]).toEqual([true, true, false]);
		expect([sequencer.isSceneReady, sequencer.actorsYetToSubmit, sequencer.actorStates]).toEqual([false, [], []]);
	});

	it('applies nothing more: what is submitted after is kept, and a scene performed all the same applies nothing and says nothing', () => {
		const { sequencer, recorder, happened } = failingOnSecondTake();
		performSceneOf({ sequencer, submitted: [[2, PASS]] });
		expect([takenIn(recorder).length, namesOf(happened), sequencer.scene]).toEqual([1, ['start', 'scene 1', 'failed'], 2]);
	});

	it('ends it on the action when the view where the tomaton stops cannot be worked out: the tomaton did not apply the action', () => {
		// The view of the deck fails once `picksMade` is above 0, so the tomaton cannot stop after a card is taken.
		const touchy = runnable((draft: TomatonDraft) => (draft.mainFunction.view.deckSize = 'context.picksMade == 0 ? size(context.deck) : context.scores[9]'));
		const { sequencer, recorder } = opened({ tomaton: touchy });
		submitAll({ sequencer, submitted: [[0, take(1)]] });
		expect(failureOf(sequencer.performScene()).tomatonFailed).toBe('mainFunction.view.deckSize');
		expect(takenIn(recorder)).toEqual([]);
		expect(recorder.record.at(-1)).toEqual({ type: 'failed', scene: 1, failure: { type: 'tomaton', actorAction: { actorIndex: 0, action: take(1) }, path: 'mainFunction.view.deckSize', message: expect.any(String) } });
	});

	it("ends it on no action when the rules fail working out an actor's info after the scene: the tomaton applied the action", () => {
		// The info of the score fails once `picksMade` is above 0: the runner takes the card, and nobody can be told what to choose from after it.
		const touchy = runnable((draft: TomatonDraft) => (draft.mainFunction.info.myScore = 'context.picksMade == 0 ? context.scores[actorIndex] : context.scores[9]'));
		const { sequencer, recorder } = opened({ tomaton: touchy });
		submitAll({ sequencer, submitted: [[0, take(1)]] });
		expect(failureOf(sequencer.performScene()).tomatonFailed).toBe('mainFunction.info.myScore');
		expect(takenIn(recorder)).toEqual(['0:TAKE 1']);
		expect(recorder.record.at(-1)).toEqual({ type: 'failed', scene: 1, failure: { type: 'tomaton', path: 'mainFunction.info.myScore', message: expect.any(String) } });
	});
});

describe('endSessionInFailure', () => {
	const failure: SessionFailure = { type: 'actor', actorIndex: 1, path: 'states.take.assigns.0.value', message: 'no such key' };

	it('ends the session in the scene it is at, and says that it failed, and why', () => {
		const { sequencer, recorder } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, take(1)]] });
		given(sequencer.endSessionInFailure(failure));
		expect(recorder.record.at(-1)).toEqual({ type: 'failed', scene: 2, failure });
		expect([sequencer.isOver, sequencer.isSceneReady, sequencer.actorsYetToSubmit, sequencer.actorStates]).toEqual([true, false, [], []]);
	});

	it('ends a session once: one that is over already, proceeded to its end or failed, is not ended again', () => {
		const { sequencer, recorder } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, take(3)]] });
		performSceneOf({ sequencer, submitted: [[1, take(3)]] });
		given(sequencer.endSessionInFailure(failure));
		const failing = opened({ tomaton });
		given(failing.sequencer.endSessionInFailure(failure));
		given(failing.sequencer.endSessionInFailure({ type: 'scene_limit', sceneLimit: 7 }));
		expect([recorder.record.at(-1)?.type, sequencer.hasFailed]).toEqual(['end', false]);
		expect(failing.recorder.record.map(({ type }) => type)).toEqual(['start', 'failed']);
	});

	it('does nothing until its Effect is run', () => {
		const { sequencer } = opened({ tomaton });
		const ending = sequencer.endSessionInFailure(failure);
		expect(sequencer.isOver).toBe(false);
		given(ending);
		expect(sequencer.isOver).toBe(true);
	});
});

describe('the scene limit', () => {
	const EVERYONE_PASSES: Submitted = [[0, PASS], [1, PASS], [2, PASS]];

	it('performs as many scenes as the limit, then ends the session in failure in the next, applying nothing of it', () => {
		const { sequencer, recorder } = opened({ tomaton: everyoneActive(), sceneLimit: 2 });
		performSceneOf({ sequencer, submitted: EVERYONE_PASSES });
		performSceneOf({ sequencer, submitted: EVERYONE_PASSES });
		expect(sequencer.isOver).toBe(false);
		performSceneOf({ sequencer, submitted: EVERYONE_PASSES });
		expect(recorder.record.map(({ type }) => type)).toEqual(['start', 'scene', 'scene', 'failed']);
		expect(recorder.record.at(-1)).toEqual({ type: 'failed', scene: 3, failure: { type: 'scene_limit', sceneLimit: 2 } });
		expect([sequencer.isOver, sequencer.hasFailed, sequencer.scene]).toEqual([true, true, 3]);
	});

	it('is 10,000 scenes unless one is given', () => {
		expect(DEFAULT_SCENE_LIMIT).toBe(10_000);
	});

	it('is not stored: a sequencer resumed is given it again', () => {
		const { sequencer } = opened({ tomaton: everyoneActive() });
		performSceneOf({ sequencer, submitted: EVERYONE_PASSES });
		const resumed = given(ActionSequencer.resume({ tomaton: sequencer.tomaton, stored: sequencer.stored, recorder: IGNORING_RECORDER, sceneLimit: 1 }));
		expect(Object.keys(sequencer.stored)).not.toContain('sceneLimit');
		performSceneOf({ sequencer: resumed, submitted: EVERYONE_PASSES });
		expect([resumed.hasFailed, resumed.scene]).toEqual([true, 2]);
	});
});

describe('stored', () => {
	it("is the runner's, the scene the session is at, the random state of the order, what was submitted, in actor order, and whether the session failed", () => {
		const { sequencer } = opened({ tomaton: everyoneActive() });
		performSceneOf({ sequencer, submitted: [[0, PASS], [1, PASS], [2, PASS]] });
		submitAll({ sequencer, submitted: [[2, take(1)], [0, PASS]] });
		const { runner, scene, orderRandom, submittedActions, hasFailed } = sequencer.stored;
		expect([runner, scene, submittedActions, hasFailed]).toEqual([sequencer.runner.stored, 2, [{ actorIndex: 0, action: PASS }, { actorIndex: 2, action: take(1) }], false]);
		expect(orderRandom).toHaveLength(4);
	});

	it('says the session failed once it has', () => {
		const { sequencer } = opened({ tomaton });
		given(sequencer.endSessionInFailure({ type: 'scene_limit', sceneLimit: 7 }));
		expect(sequencer.stored.hasFailed).toBe(true);
	});

	it('has a random state of the order that moves on with every scene that shuffles', () => {
		const { sequencer } = opened({ tomaton: everyoneActive() });
		const before = sequencer.stored.orderRandom;
		performSceneOf({ sequencer, submitted: [[0, PASS], [1, PASS], [2, PASS]] });
		expect(sequencer.stored.orderRandom).not.toEqual(before);
	});

	it('is plain JSON that its schema reads back as it was', () => {
		const { sequencer } = opened({ tomaton });
		submitAll({ sequencer, submitted: [[0, take(2)]] });
		expect(Schema.decodeUnknownSync(StoredActionSequencer)(JSON.parse(JSON.stringify(sequencer.stored)))).toEqual(sequencer.stored);
	});

	it('has an action for every actor who submitted: one stored without its action is not a stored sequencer', () => {
		const { sequencer } = opened({ tomaton });
		submitAll({ sequencer, submitted: [[0, take(2)]] });
		const withoutAction = { ...sequencer.stored, submittedActions: [{ actorIndex: 0 }] };
		expect(Schema.is(StoredActionSequencer)(sequencer.stored)).toBe(true);
		expect(Schema.is(StoredActionSequencer)(withoutAction)).toBe(false);
	});

	it('has the scene counted from 1: one stored at scene 0 is not a stored sequencer', () => {
		const { sequencer } = opened({ tomaton });
		expect(Schema.is(StoredActionSequencer)({ ...sequencer.stored, scene: 1 })).toBe(true);
		expect(Schema.is(StoredActionSequencer)({ ...sequencer.stored, scene: 0 })).toBe(false);
	});
});

describe('ActionSequencer.resume', () => {
	/** A sequencer of the tomaton where everyone is active, one scene in, with two actors' actions submitted for the next. */
	const inTheMiddle = () => {
		const { sequencer } = opened({ tomaton: everyoneActive() });
		performSceneOf({ sequencer, submitted: [[0, take(1)], [1, PASS], [2, PASS]] });
		submitAll({ sequencer, submitted: [[0, take(2)], [2, PASS]] });
		return sequencer;
	};
	const resumed = (sequencer: ActionSequencer) => given(ActionSequencer.resume({ tomaton: sequencer.tomaton, stored: Schema.decodeUnknownSync(StoredActionSequencer)(JSON.parse(JSON.stringify(sequencer.stored))), recorder: IGNORING_RECORDER }));

	it('gives a sequencer whose `stored` is the one it was resumed from', () => {
		const sequencer = inTheMiddle();
		expect(resumed(sequencer).stored).toEqual(sequencer.stored);
	});

	it("works out every actor's state from the runner, as they were", () => {
		const sequencer = inTheMiddle();
		expect(resumed(sequencer).actorStates).toEqual(sequencer.actorStates);
	});

	it('is at the scene it was stored at', () => {
		const sequencer = inTheMiddle();
		expect([resumed(sequencer).scene, sequencer.scene]).toEqual([2, 2]);
	});

	it('holds nothing in its store of progress until a scene is performed: what was said before was kept when it was stored', () => {
		expect(resumed(inTheMiddle()).progressStore.value).toBeUndefined();
	});

	it('holds nothing either when the session was over: its end was said before it was stored', () => {
		const { sequencer } = opened({ tomaton });
		performSceneOf({ sequencer, submitted: [[0, take(3)]] });
		performSceneOf({ sequencer, submitted: [[1, take(3)]] });
		expect([sequencer.progressStore.value?.type, resumed(sequencer).progressStore.value]).toEqual(['end', undefined]);
	});

	it('goes on as the sequencer it was stored from does: the same actions give the same scenes, in the same order', () => {
		const sequencer = inTheMiddle();
		const again = resumed(sequencer);
		const [watched, watchedAgain] = [watchProgress(sequencer), watchProgress(again)];
		for (const each of [sequencer, again]) {
			performSceneOf({ sequencer: each, submitted: [[1, take(1)]] });
			performSceneOf({ sequencer: each, submitted: [[0, take(1)], [1, take(1)], [2, take(1)]] });
		}
		// Each was watched from what its store held: the one stored from still held its scene 1, the resumed one nothing.
		expect(namesOf(watchedAgain)).toEqual(['nothing', 'scene 2', 'scene 3', 'end after 3']);
		expect(watchedAgain.slice(1)).toEqual(watched.slice(1));
		expect(again.stored).toEqual(sequencer.stored);
	});

	it('applies nothing again', () => {
		const sequencer = inTheMiddle();
		expect(resumed(sequencer).runner.stored).toEqual(sequencer.runner.stored);
	});

	it('hands the views of what it applies from then on to the recorder it is resumed with, and nothing of what was applied before', () => {
		const { sequencer, recorder } = openedKeeping(everyoneActive());
		performSceneOf({ sequencer, submitted: [[0, take(1)], [1, PASS], [2, PASS]] });
		const resumedRecorder = makeKeepingRecorder();
		const again = given(ActionSequencer.resume({ tomaton: sequencer.tomaton, stored: sequencer.stored, recorder: resumedRecorder }));
		expect(resumedRecorder.handed).toEqual([]);
		for (const each of [sequencer, again]) {
			performSceneOf({ sequencer: each, submitted: [[1, take(1)]] });
		}
		expect(resumedRecorder.handed).toEqual(recorder.handed.slice(4));
	});

	it('of a session that failed, has failed: it applies nothing more, and works out no state, so rules that fail working one out do not fail it again', () => {
		// The info of the score fails once a card is taken, so the actors' states of this session can no longer be worked out.
		const touchy = runnable((draft: TomatonDraft) => (draft.mainFunction.info.myScore = 'context.picksMade == 0 ? context.scores[actorIndex] : context.scores[9]'));
		const { sequencer } = opened({ tomaton: touchy });
		submitAll({ sequencer, submitted: [[0, take(1)]] });
		failureOf(sequencer.performScene());
		const again = resumed(sequencer);
		expect([again.hasFailed, again.isOver, again.isSceneReady, again.actorStates, again.stored]).toEqual([true, true, false, [], sequencer.stored]);
	});

	it('refuses, as the tomaton does, a session state the tomaton could not have given', () => {
		const { stored } = inTheMiddle();
		const elsewhere = { ...stored, runner: { ...stored.runner, state: 'nowhere' } };
		expect(failureOf(ActionSequencer.resume({ tomaton, stored: elsewhere, recorder: IGNORING_RECORDER })).refused).toBe('session_state');
	});

	it('refuses something stored as submitted by an actor the runner does not have', () => {
		const { stored } = inTheMiddle();
		expect(failureOf(ActionSequencer.resume({ tomaton, stored: { ...stored, submittedActions: [{ actorIndex: 3, action: PASS }] }, recorder: IGNORING_RECORDER }))).toEqual({
			actionSequencerRefused: 'not_an_actor',
			message: 'something was stored as submitted by actor 3, and there is no such actor in a session of 3 actors',
		});
	});
});

describe('what the sequencer refuses', () => {
	it('is one of two things', () => {
		expect([...ACTION_SEQUENCER_REFUSALS]).toEqual(['not_an_actor', 'scene_passed']);
	});

	it('is told apart from what the tomaton refuses by its tag', () => {
		const failed = Effect.runSync(Effect.flip(opened({ tomaton }).sequencer.submit({ actorIndex: 9, scene: 1, action: PASS })));
		expect(failed._tag).toBe('ActionSequencerRefused');
	});
});
