/** What `session/` gives to the rest of the package. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { makeKeepingRecorder, runnable } from '../../engine/test/tomaton.ts';
import { validTaker } from '../../agent/test/agent.ts';
import * as sessionFolder from '../index.ts';

/**
 * Performs scenes while the agent actors send: each agent the scene waits for is
 * asked with its state and submits what it sends, and the scene is performed
 * once it is ready. Stops when the session is over or waits for someone with
 * no agent actor (`undefined` in `actors`).
 */
const proceedWhileAgentsSend = ({ sequencer, actors }: { readonly sequencer: sessionFolder.ActionSequencer; readonly actors: ReadonlyArray<sessionFolder.AgentActor | undefined> }) =>
	Effect.gen(function* () {
		while (!sequencer.isOver) {
			for (const actorIndex of sequencer.actorsYetToSubmit) {
				const actor = actors[actorIndex];
				const state = sequencer.actorStates[actorIndex];
				if (actor !== undefined && state !== undefined) {
					yield* sequencer.submit({ actorIndex, scene: sequencer.scene, action: yield* actor.chooseAction(state) });
				}
			}
			if (!sequencer.isSceneReady) {
				return;
			}
			yield* sequencer.performScene();
		}
	});

/** A session of the small tomaton among `actorCount` small agents, proceeded through the exports alone: its sequencer, the recorder that watched it, and everything its store said, in order. */
const proceededAmongAgents = ({ actorCount }: { readonly actorCount: number }) =>
	Effect.gen(function* () {
		const tomaton = runnable();
		const agent = validTaker({ tomaton });
		const seeds: sessionFolder.Seeds = sessionFolder.seedsOf({ seed: 1, actorCount });
		const recorder = sessionFolder.SessionRecorder.open();
		const sequencer = yield* sessionFolder.ActionSequencer.open({ tomaton, actorCount, seed: seeds.sessionSeed, orderSeed: seeds.orderSeed, recorder });
		const store: sessionFolder.ProgressStore = sequencer.progressStore;
		const progress: Array<sessionFolder.Progress | undefined> = [store.value];
		store.subscribe((said) => progress.push(said));
		recorder.watch(store);
		const actors = seeds.actorSeeds.map((seed) => new sessionFolder.AgentActor({ agent, seed }));
		yield* proceedWhileAgentsSend({ sequencer, actors });
		return { sequencer, recorder, progress };
	});

describe('session/', () => {
	it('exports the runner, the sequencer, the agent actor, the recorder and the secret line with the seeds it holds, the shown session, what they refuse or fail with, and the schemas of what is stored of them', () => {
		expect(Object.keys(sessionFolder).sort()).toEqual([
			'ACTION_SEQUENCER_REFUSALS',
			'ActionSequencer',
			'ActionSequencerRefused',
			'ActorFailed',
			'AgentActor',
			'DEFAULT_SCENE_LIMIT',
			'RECORD_REFUSALS',
			'RecordRefused',
			'SEEDS_REFUSALS',
			'Seeds',
			'SeedsRefused',
			'SessionRecorder',
			'StoredActionSequencer',
			'StoredAgentActor',
			'StoredRecorder',
			'TomatonRunner',
			'actorActionsOf',
			'checkIsActorOrAudience',
			'independentSeedsOf',
			'keptViewsOf',
			'requireActorCount',
			'rootSeedCountOf',
			'rootSeedsOf',
			'secretLineOf',
			'seedsOf',
			'shownEndingOf',
			'shownSessionOf',
			'shownViewsOf',
			'toJsonLines',
		]);
	});

	it('gives the record of a session from its start, kept by a recorder that watched the sequencer before any actor was asked, and writes it as JSON Lines', () => {
		const { recorder } = Effect.runSync(proceededAmongAgents({ actorCount: 2 }));
		const record: sessionFolder.SessionRecord = recorder.record;
		const lines: ReadonlyArray<sessionFolder.RecordLine> = record;
		expect(lines.map(({ type }) => type)).toEqual(['start', 'scene', 'scene', 'end']);
		expect(sessionFolder.toJsonLines(record).split('\n')).toHaveLength(record.length + 1);
	});

	it("lets a session be watched as it proceeds, through the sequencer's store of progress, watched before any actor is asked", () => {
		const { progress } = Effect.runSync(proceededAmongAgents({ actorCount: 2 }));
		expect(progress.map((said) => said?.type)).toEqual(['start', 'scene', 'scene', 'end']);
	});

	it('proceeds a session among agent actors, each asked with the state the sequencer has for it, and each scene performed once every active actor submitted', () => {
		const { sequencer } = Effect.runSync(proceededAmongAgents({ actorCount: 3 }));
		// Three cards to the first actor, three to the second: two scenes, and the deck is empty. The session is at the scene after them.
		expect(sequencer.scene).toBe(3);
		expect(sequencer.runner.isOver).toBe(true);
	});

	it('lets a session be proceeded by submitting actions to the sequencer and telling it to perform the scene', () => {
		const proceeded = Effect.gen(function* () {
			const recorder = sessionFolder.SessionRecorder.open();
			const sequencer = yield* sessionFolder.ActionSequencer.open({ tomaton: runnable(), actorCount: 2, seed: [1], orderSeed: [2], recorder });
			recorder.watch(sequencer.progressStore);
			yield* sequencer.submit({ actorIndex: 0, scene: sequencer.scene, action: { count: 1 } });
			const submitted: sessionFolder.SubmittedActions = sequencer.submittedActions;
			const wasReady = sequencer.isSceneReady;
			yield* sequencer.performScene();
			return { submitted, wasReady, sequencer, record: recorder.record };
		});
		const { submitted, wasReady, sequencer, record } = Effect.runSync(proceeded);
		const actorActions: ReadonlyArray<sessionFolder.ActorAction> = sessionFolder.actorActionsOf(record);
		expect([submitted.size, wasReady, sequencer.scene]).toEqual([1, true, 2]);
		expect(actorActions).toEqual([{ actorIndex: 0, action: { count: 1 } }]);
		expect(sequencer.actorStates.map((state) => state.isActive)).toEqual([false, true]);
	});

	it('lets a session with a person be stored between two actions and resumed: the sequencer, its recorder and the agent actor, each from what it stored', () => {
		const tomaton = runnable();
		const agent = validTaker({ tomaton });
		const proceeded = Effect.gen(function* () {
			const rootSeeds = Array.from({ length: sessionFolder.rootSeedCountOf(2) }, (_, place) => place);
			const seeds: sessionFolder.Seeds = yield* sessionFolder.independentSeedsOf({ actorCount: 2, rootSeeds });
			const recorder = sessionFolder.SessionRecorder.open();
			const sequencer = yield* sessionFolder.ActionSequencer.open({ tomaton, actorCount: 2, seed: seeds.sessionSeed, orderSeed: seeds.orderSeed, recorder });
			recorder.watch(sequencer.progressStore);
			const agentActor = new sessionFolder.AgentActor({ agent, seed: seeds.actorSeeds[1] ?? [] });
			const stored = JSON.parse(JSON.stringify({ sequencer: sequencer.stored, recorder: recorder.stored, agentActor: agentActor.stored }));
			const resumedRecorder = sessionFolder.SessionRecorder.resume({ stored: stored.recorder });
			const resumed = yield* sessionFolder.ActionSequencer.resume({ tomaton, stored: stored.sequencer, recorder: resumedRecorder });
			resumedRecorder.watch(resumed.progressStore);
			const actors = [undefined, sessionFolder.AgentActor.resume({ agent, stored: stored.agentActor })];
			yield* resumed.submit({ actorIndex: 0, scene: resumed.scene, action: { count: 1 } });
			yield* resumed.performScene();
			yield* proceedWhileAgentsSend({ sequencer: resumed, actors });
			return resumedRecorder.record;
		});
		const record = Effect.runSync(proceeded);
		const sequencerShape: sessionFolder.Resumes<sessionFolder.StoredActionSequencer, { readonly tomaton: typeof tomaton; readonly recorder: sessionFolder.SessionRecorder }> = sessionFolder.ActionSequencer;
		const agentActorShape: sessionFolder.Resumes<sessionFolder.StoredAgentActor, { readonly agent: typeof agent }> = sessionFolder.AgentActor;
		expect([sequencerShape, agentActorShape]).toEqual([sessionFolder.ActionSequencer, sessionFolder.AgentActor]);
		expect(sessionFolder.actorActionsOf(record).map(({ actorIndex }) => actorIndex)).toEqual([0, 1]);
	});

	it('opens a runner without any sequencer, handing the views of the start to the recorder it is given', () => {
		const recorder = makeKeepingRecorder();
		const opened: sessionFolder.TomatonRunner = Effect.runSync(sessionFolder.TomatonRunner.open({ tomaton: runnable(), actorCount: 2, seed: [1], recorder }));
		expect(Effect.runSync(opened.isActive(0))).toBe(true);
		expect(recorder.handed.map((viewsTaken) => viewsTaken.map(({ views }) => views.length))).toEqual([[2]]);
	});

	it('records the views an advance took as the record keeps them, each once, and stores and resumes the recorder', () => {
		const recorder = sessionFolder.SessionRecorder.open();
		const shape: sessionFolder.Resumes<sessionFolder.StoredRecorder, Record<never, never>> = sessionFolder.SessionRecorder;
		const kept = sessionFolder.keptViewsOf({ viewsTaken: [{ views: [1, 2], audienceView: 3 }, { views: [1, 4], audienceView: 3 }], lastViews: { views: [], audienceView: undefined } });
		const sessionViews: sessionFolder.SessionViews = kept.sessionViews;
		expect(shape).toBe(sessionFolder.SessionRecorder);
		expect(sessionViews).toEqual({ views: [[1], [2, 4]], audienceViews: [3] });
		expect(sessionFolder.SessionRecorder.resume({ stored: recorder.stored }).stored).toEqual({ lastViews: [], lastAudienceView: undefined });
	});
});
