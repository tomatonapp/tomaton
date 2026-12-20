/**
 * Sequencers, actors and sessions proceeded in memory for the tests of
 * `session/`: the small tomaton of the engine's tests (`engine/test/tomaton.ts`),
 * with the small agent of the agent's tests (`agent/test/agent.ts`), or with
 * what a test submits to a sequencer itself. The tests of the session service,
 * the devkit and the site use `proceededInMemory` too, from the entry
 * `@tomatonapp/tomaton/test`.
 */
import { Effect } from 'effect';
import type { TomatonFailed, Refused } from '../../engine/failure.ts';
import type { TomatonAction } from '../../engine/tomaton_action.ts';
import { type Draft as TomatonDraft, PASS, runnable, take } from '../../engine/test/tomaton.ts';
import { type Draft, validTaker } from '../../agent/test/agent.ts';
import type { ValidAgent } from '../../agent/valid_agent.ts';
import type { ValidTomaton } from '../../validator/valid_tomaton.ts';
import { ActionSequencer, type ActionSequencerRefused } from '../action_sequencer.ts';
import type { ActorAction } from '../tomaton_runner.ts';
import type { SessionFailure } from '../session_progress.ts';
import { SessionRecorder, actorActionsOf } from '../session_record.ts';
import { AgentActor, type ActorFailed } from '../agent_actor.ts';
import { type Seeds, seedsOf } from '../seeds.ts';

export const SEED = [1, 2, 3, 4];
export const ORDER_SEED = [5, 6];
export { PASS, take };

/** Changes the small tomaton so that everyone is active, whoever `context.currentActorIndex` names: a scene is then ready only once every actor has submitted. */
export const letAnyoneSend = (tomaton: TomatonDraft): void => {
	tomaton.mainFunction.states.start.activeActors = 'actors';
};

/** The small tomaton where everyone is active. */
export const everyoneActive = (): ValidTomaton => runnable(letAnyoneSend);

/** The small agent, after `change`, as an actor of `tomaton`. */
export const agentActor = ({ tomaton, change, seed = [9] }: { readonly tomaton: ValidTomaton; readonly change?: (agent: Draft) => void; readonly seed?: ReadonlyArray<number> }): AgentActor =>
	new AgentActor({ agent: validTaker({ tomaton, ...(change === undefined ? {} : { change }) }), seed });

/** How an Effect of `session/` fails. */
export type Failure = Refused | TomatonFailed | ActorFailed | ActionSequencerRefused;

/** What an Effect of `session/` gives, when it must succeed. Nothing in `session/` waits, so it is run at once. */
export const given = <A>(effect: Effect.Effect<A, Failure>): A => Effect.runSync(effect);

/** How an Effect of `session/` fails, when it must: who is at fault, with the reason or the path, and the message. */
export const failureOf = (effect: Effect.Effect<unknown, Failure>): Record<string, string | number> => {
	const failed = Effect.runSync(Effect.flip(effect));
	switch (failed._tag) {
		case 'Refused':
			return { refused: failed.reason, message: failed.message };
		case 'ActionSequencerRefused':
			return { actionSequencerRefused: failed.reason, message: failed.message };
		case 'TomatonFailed':
			return { tomatonFailed: failed.path, message: failed.message };
		case 'ActorFailed':
			return { actorFailed: failed.actorIndex, path: failed.path, message: failed.message };
	}
};

export const SEEDS: Seeds = seedsOf({ seed: 7, actorCount: 2 });

/** A sequencer of `tomaton` with nothing submitted yet, and the recorder it was opened with, which watches its store from the start, as whoever keeps a session has it. */
export const opened = ({
	tomaton,
	actorCount = 3,
	orderSeed = ORDER_SEED,
	sceneLimit,
}: {
	readonly tomaton: ValidTomaton;
	readonly actorCount?: number;
	readonly orderSeed?: ReadonlyArray<number>;
	readonly sceneLimit?: number;
}): { readonly sequencer: ActionSequencer; readonly recorder: SessionRecorder } => {
	const recorder = SessionRecorder.open();
	const sequencer = given(ActionSequencer.open({ tomaton, actorCount, seed: SEED, orderSeed, recorder, sceneLimit }));
	recorder.watch(sequencer.progressStore);
	return { sequencer, recorder };
};

/** What actors submit, in the order given: each an actor and its action. */
export type Submitted = ReadonlyArray<readonly [actorIndex: number, action: TomatonAction]>;

/** Actors submit for the scene the session is at, in the order given. Nothing is applied. */
export const submitAll = ({ sequencer, submitted }: { readonly sequencer: ActionSequencer; readonly submitted: Submitted }): void => {
	for (const [actorIndex, action] of submitted) {
		given(sequencer.submit({ actorIndex, scene: sequencer.scene, action }));
	}
};

/** Actors submit for the scene the session is at, and the sequencer performs the scene. */
export const performSceneOf = ({ sequencer, submitted }: { readonly sequencer: ActionSequencer; readonly submitted: Submitted }): void => {
	submitAll({ sequencer, submitted });
	given(sequencer.performScene());
};

/** An action of the small tomaton in words: `PASS`, or `TAKE` and how many. */
export const wordsOf = (action: TomatonAction): string => (action.count === 0 ? 'PASS' : `TAKE ${action.count}`);

/** The actions a recorded session says the tomaton applied, each as its actor and the action in words: `0:TAKE 3`, `1:PASS`. */
export const takenIn = (recorder: SessionRecorder): ReadonlyArray<string> => actorActionsOf(recorder.record).map(({ actorIndex, action }) => `${actorIndex}:${wordsOf(action)}`);

/** Why a session fails when an agent could not choose its action: its own rules failed, or the tomaton's, in what it was shown. */
const agentFailureOf = (failure: ActorFailed | TomatonFailed): SessionFailure =>
	failure._tag === 'ActorFailed'
		? { type: 'actor', actorIndex: failure.actorIndex, path: failure.path, message: failure.message }
		: { type: 'tomaton', path: failure.path, message: failure.message };

/** Asks each agent actor the scene waits for, in actor order, and submits what it sends; an agent that fails ends the session in failure. Gives whether every agent asked sent an action. */
const askAgentsInMemory = ({ sequencer, agentActors }: { readonly sequencer: ActionSequencer; readonly agentActors: ReadonlyArray<AgentActor | undefined> }): boolean => {
	for (const actorIndex of sequencer.actorsYetToSubmit) {
		const actor = agentActors[actorIndex];
		const state = sequencer.actorStates[actorIndex];
		if (actor === undefined || state === undefined) {
			continue;
		}
		const chosen = Effect.runSync(Effect.result(actor.chooseAction(state)));
		if (chosen._tag === 'Failure') {
			given(sequencer.endSessionInFailure(agentFailureOf(chosen.failure)));
			return false;
		}
		given(sequencer.submit({ actorIndex, scene: sequencer.scene, action: chosen.success }));
	}
	return true;
};

/** Performs scenes for as long as one is ready, asking the agents before each, until the session is over or waits for someone without an agent. */
const proceedWhileReadyInMemory = ({ sequencer, agentActors }: { readonly sequencer: ActionSequencer; readonly agentActors: ReadonlyArray<AgentActor | undefined> }): void => {
	while (askAgentsInMemory({ sequencer, agentActors }) && sequencer.isSceneReady) {
		Effect.runSync(Effect.ignore(sequencer.performScene()));
	}
};

/** A session proceeded in memory: its sequencer, the recorder that watched it from its start, and the agent actor of each actor, none for a person. */
export interface InMemorySession {
	readonly sequencer: ActionSequencer;
	readonly recorder: SessionRecorder;
	readonly agentActors: ReadonlyArray<AgentActor | undefined>;
}

/**
 * A session of `tomaton` proceeded in memory as whoever keeps a session
 * proceeds it: a
 * sequencer, a recorder and agent actors, and a loop that asks each agent the
 * scene waits for, in actor order, submits what it sends, and performs the
 * scene once it is ready. `agents` is each actor's agent in actor order,
 * `undefined` for a person, whose actions are `personActions`, each submitted
 * in order for the scene the session is at when the loop waits. It stops when
 * the session is over, or waits with no action left. An agent that fails, or
 * the tomaton's own rules, end the session in failure.
 */
export const proceededInMemory = ({
	tomaton,
	agents,
	seeds,
	personActions = [],
	sceneLimit,
}: {
	readonly tomaton: ValidTomaton;
	readonly agents: ReadonlyArray<ValidAgent | undefined>;
	readonly seeds: Seeds;
	readonly personActions?: ReadonlyArray<ActorAction>;
	readonly sceneLimit?: number;
}): InMemorySession => {
	const recorder = SessionRecorder.open();
	const sequencer = given(ActionSequencer.open({ tomaton, actorCount: agents.length, seed: seeds.sessionSeed, orderSeed: seeds.orderSeed, recorder, ...(sceneLimit === undefined ? {} : { sceneLimit }) }));
	recorder.watch(sequencer.progressStore);
	const agentActors = agents.map((agent, actorIndex) => (agent === undefined ? undefined : new AgentActor({ agent, seed: seeds.actorSeeds[actorIndex] ?? [] })));
	proceedWhileReadyInMemory({ sequencer, agentActors });
	for (const { actorIndex, action } of personActions) {
		if (sequencer.isOver) {
			break;
		}
		given(sequencer.submit({ actorIndex, scene: sequencer.scene, action }));
		proceedWhileReadyInMemory({ sequencer, agentActors });
	}
	return { sequencer, recorder, agentActors };
};
