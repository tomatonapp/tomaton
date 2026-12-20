/**
 * The sequencer: it works out how the session stands for each actor, keeps
 * the actions the actors submit, and performs a scene with them when it is
 * asked to.
 *
 * It does not know who takes part, and it watches nothing: whoever knows the
 * actors asks it for their states, hands it their actions, and tells it when
 * to perform a scene. It knows nothing of views, and keeps no list of the
 * actions the tomaton applied. It never waits: every Effect of it can be run
 * with `Effect.runSync`.
 */
import { Effect, Schema } from 'effect';
import * as AtomRef from 'effect/reactivity/AtomRef';
import { type RandomState, seedRandom, shuffled } from '../cel/random.ts';
import { TomatonFailed } from '../engine/failure.ts';
import type { TomatonAction } from '../engine/tomaton_action.ts';
import { SessionState } from '../engine/session_state.ts';
import type { ViewRecorder } from '../engine/views_taken.ts';
import type { ActorState } from '../agent/actor_state.ts';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import { TomatonRunner, type ActorAction } from './tomaton_runner.ts';
import type { End, Failed, SessionFailure, Progress, ProgressStore, Start, Scene } from './session_progress.ts';
import type { Resumes } from './resumes.ts';

/** Why the sequencer would not do what it was asked. */
export const ACTION_SEQUENCER_REFUSALS = [
	/** Something was submitted for an actor the runner does not have. */
	'not_an_actor',
	/** Something was submitted for a scene that is no longer the current one: the session has gone on since. */
	'scene_passed',
] as const;

export class ActionSequencerRefused extends Schema.TaggedError<ActionSequencerRefused>()('ActionSequencerRefused', { reason: Schema.Literals(ACTION_SEQUENCER_REFUSALS), message: Schema.String }) {}

const refuse = ({ reason, message }: { readonly reason: (typeof ACTION_SEQUENCER_REFUSALS)[number]; readonly message: string }) => Effect.fail(new ActionSequencerRefused({ reason, message }));

/** How many scenes are performed in a session unless its sequencer is told otherwise. Actors that keep sending to one another are stopped there. */
export const DEFAULT_SCENE_LIMIT = 10_000;

/** What the actors have submitted for the current scene: the action of each actor who has, by actor index. */
export type SubmittedActions = ReadonlyMap<number, TomatonAction>;

/** A tomaton action as it is stored: a JSON object. It is checked against the tomaton's `actionSchema` when it is applied, as any action is. */
const StoredTomatonAction = Schema.Record(Schema.String, Schema.Unknown);

/** What one actor submitted for the current scene, as it is stored. */
const StoredSubmittedAction = Schema.Struct({
	actorIndex: Schema.Int,
	action: StoredTomatonAction,
});

/** What is stored of a sequencer, as plain JSON. */
export const StoredActionSequencer = Schema.Struct({
	/** What is stored of the runner: the session state. */
	runner: SessionState,
	/** The scene the session is at: 1 before any scene is performed, and one more after each. */
	scene: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
	/** The random state the order of the next scene's actions is drawn from. */
	orderRandom: SessionState.fields.random,
	/** What each actor who has submitted for the current scene sent, in actor order. */
	submittedActions: Schema.Array(StoredSubmittedAction),
	/** Whether the session failed, which ended it without a result. Why it failed is in its record. */
	hasFailed: Schema.Boolean,
});
export type StoredActionSequencer = typeof StoredActionSequencer.Type;

/** What was submitted, as it is stored: in actor order. */
const toStoredSubmittedActions = (submittedActions: SubmittedActions): StoredActionSequencer['submittedActions'] =>
	[...submittedActions].sort(([left], [right]) => left - right).map(([actorIndex, action]) => ({ actorIndex, action }));

const toSubmittedActions = (stored: StoredActionSequencer['submittedActions']): SubmittedActions => new Map(stored.map(({ actorIndex, action }) => [actorIndex, action]));

/** How the session of a runner stands for one actor: the tomaton's info for it, and whether it is active. */
const actorStateOf = Effect.fnUntraced(function* ({ runner, actorIndex }: { readonly runner: TomatonRunner; readonly actorIndex: number }) {
	const actorState: ActorState = { actorIndex, actorCount: runner.actorCount, info: yield* runner.infoOf(actorIndex), isActive: yield* runner.isActive(actorIndex) };
	return actorState;
});

/** The state of every actor of a runner, in actor order. */
const actorStatesOf = (runner: TomatonRunner) =>
	Effect.forEach(
		Array.from({ length: runner.actorCount }, (_, actorIndex) => actorIndex),
		(actorIndex) => actorStateOf({ runner, actorIndex }),
	);

/** The state of every actor of a resumed session, in actor order, or none once the session has failed, when nobody is given anything more. */
const resumedActorStatesOf = ({ runner, hasFailed }: { readonly runner: TomatonRunner; readonly hasFailed: boolean }) =>
	hasFailed ? Effect.succeed<ReadonlyArray<ActorState>>([]) : actorStatesOf(runner);

/** Why a session failed when the tomaton's own rules did (`tomatonFailed`), on `actorAction` when they failed on an action. */
const tomatonFailureOf = ({ tomatonFailed, actorAction }: { readonly tomatonFailed: TomatonFailed; readonly actorAction: ActorAction | undefined }): SessionFailure =>
	actorAction === undefined
		? { type: 'tomaton', path: tomatonFailed.path, message: tomatonFailed.message }
		: { type: 'tomaton', actorAction, path: tomatonFailed.path, message: tomatonFailed.message };

/** The actions a scene passed to the runner: those the tomaton applied, and the action the tomaton's own rules failed on, when they failed. */
interface SentActions {
	readonly applied: ReadonlyArray<ActorAction>;
	readonly failed: { readonly actorAction: ActorAction; readonly tomatonFailed: TomatonFailed } | undefined;
}

/** What a sequencer is made from. `progress` is what its store holds first (`undefined` for nothing). */
interface Held {
	readonly runner: TomatonRunner;
	readonly orderRandom: RandomState;
	readonly scene: number;
	readonly submittedActions: SubmittedActions;
	readonly hasFailed: boolean;
	readonly actorStates: ReadonlyArray<ActorState>;
	readonly progress: Progress | undefined;
	readonly sceneLimit: number;
}

/** Refuses what was stored as submitted by an actor the runner does not have: the stored value's schema cannot know how many actors there are. */
const checkStoredSubmittedActions = ({ stored, actorCount }: { readonly stored: StoredActionSequencer['submittedActions']; readonly actorCount: number }) => {
	const outside = stored.find(({ actorIndex }) => actorIndex < 0 || actorIndex >= actorCount);
	return outside === undefined
		? Effect.void
		: refuse({ reason: 'not_an_actor', message: `something was stored as submitted by actor ${outside.actorIndex}, and there is no such actor in a session of ${actorCount} actors` });
};

export class ActionSequencer {
	/** The runner of the session. Its session state must stay on the server. */
	readonly runner: TomatonRunner;
	/** What the order of each scene's actions is drawn from. It is apart from the session's random state and from every actor's. */
	#orderRandom: RandomState;
	#scene: number;
	#actorStates: ReadonlyArray<ActorState>;
	#submittedActions: SubmittedActions;
	#hasFailed: boolean;
	readonly #progressStore: AtomRef.AtomRef<Progress | undefined>;
	/** How many scenes are performed in the session before it is ended in failure. */
	readonly #sceneLimit: number;

	private constructor({ runner, orderRandom, scene, submittedActions, hasFailed, actorStates, progress, sceneLimit }: Held) {
		this.runner = runner;
		this.#sceneLimit = sceneLimit;
		this.#orderRandom = orderRandom;
		this.#scene = scene;
		this.#submittedActions = submittedActions;
		this.#hasFailed = hasFailed;
		this.#actorStates = actorStates;
		this.#progressStore = AtomRef.make<Progress | undefined>(progress);
	}

	/**
	 * Opens a runner for `actorCount` actors and starts its session: every
	 * actor has a state, the session is at scene 1, and `progressStore` holds
	 * the start. `seed` is the session's and `orderSeed` what the order of each
	 * scene's actions is drawn from, each up to four 32-bit numbers; `recorder`
	 * is handed to the runner; `sceneLimit` is how many scenes are performed
	 * in the session.
	 */
	static open({
		tomaton,
		actorCount,
		seed,
		orderSeed,
		recorder,
		sceneLimit = DEFAULT_SCENE_LIMIT,
	}: {
		readonly tomaton: ValidTomaton;
		readonly actorCount: number;
		readonly seed: ReadonlyArray<number>;
		readonly orderSeed: ReadonlyArray<number>;
		readonly recorder: ViewRecorder;
		readonly sceneLimit?: number;
	}) {
		return Effect.gen(function* () {
			const runner = yield* TomatonRunner.open({ tomaton, actorCount, seed, recorder });
			const actorStates = yield* actorStatesOf(runner);
			const start: Start = { type: 'start' };
			return new ActionSequencer({ runner, orderRandom: seedRandom(orderSeed), scene: 1, submittedActions: new Map(), hasFailed: false, actorStates, progress: start, sceneLimit });
		});
	}

	/**
	 * The sequencer that was stored as `stored`, for the same tomaton, with
	 * `recorder` handed to its runner. Nothing is applied again and nothing is
	 * said: every actor's state is worked out from the runner, and
	 * `progressStore` holds nothing until a scene is performed, since what was
	 * said before was kept when it was stored. The scene limit is not stored,
	 * so it is given again. Refuses, as the tomaton does, a session state the tomaton
	 * could not have given, and something stored as submitted by an actor the
	 * runner does not have.
	 */
	static resume({
		tomaton,
		stored,
		recorder,
		sceneLimit = DEFAULT_SCENE_LIMIT,
	}: {
		readonly tomaton: ValidTomaton;
		readonly stored: StoredActionSequencer;
		readonly recorder: ViewRecorder;
		readonly sceneLimit?: number;
	}) {
		return Effect.gen(function* () {
			const runner = TomatonRunner.resume({ tomaton, stored: stored.runner, recorder });
			yield* checkStoredSubmittedActions({ stored: stored.submittedActions, actorCount: runner.actorCount });
			const actorStates = yield* resumedActorStatesOf({ runner, hasFailed: stored.hasFailed });
			const submittedActions = toSubmittedActions(stored.submittedActions);
			return new ActionSequencer({ runner, orderRandom: stored.orderRandom, scene: stored.scene, submittedActions, hasFailed: stored.hasFailed, actorStates, progress: undefined, sceneLimit });
		});
	}

	/** What is stored of the sequencer, for resuming it. It must stay on the server, as the session state must. */
	get stored(): StoredActionSequencer {
		return {
			runner: this.runner.stored,
			scene: this.#scene,
			orderRandom: this.#orderRandom,
			submittedActions: toStoredSubmittedActions(this.#submittedActions),
			hasFailed: this.#hasFailed,
		};
	}

	get tomaton(): ValidTomaton {
		return this.runner.tomaton;
	}

	/** The scene the session is at, counted from 1: an action is submitted for it, and it is said with this number once it is performed. Once the session is over it is one more than the scenes performed. */
	get scene(): number {
		return this.#scene;
	}

	get actorCount(): number {
		return this.runner.actorCount;
	}

	/** How the session stands for each actor now, in actor order. It changes when a scene is performed, and only then, and is empty once the session has failed: nobody is given anything more. */
	get actorStates(): ReadonlyArray<ActorState> {
		return this.#actorStates;
	}

	/** Whether the session failed, which ended it without a result. */
	get hasFailed(): boolean {
		return this.#hasFailed;
	}

	/** Whether the session is over: the session is over, with its result, or the session failed. */
	get isOver(): boolean {
		return this.runner.isOver || this.#hasFailed;
	}

	/** The store of how the session proceeds, for whoever records the session. It holds the start until a scene is performed, or nothing for a sequencer that was resumed. */
	get progressStore(): ProgressStore {
		return this.#progressStore;
	}

	/** What the actors have submitted for the current scene, by actor index. */
	get submittedActions(): SubmittedActions {
		return this.#submittedActions;
	}

	/** The index of every actor the scene waits for, in actor order: each actor who is active and has not submitted for the current scene. */
	get actorsYetToSubmit(): ReadonlyArray<number> {
		return this.#actorStates.filter((state) => state.isActive && !this.#submittedActions.has(state.actorIndex)).map((state) => state.actorIndex);
	}

	/** Whether a scene can be performed: the session is not over, and every actor who is active has submitted. A tomaton that waits always has someone who is active, so a ready scene always has an action to apply. */
	get isSceneReady(): boolean {
		return !this.isOver && this.actorsYetToSubmit.length === 0;
	}

	/** Refuses an index the runner has no actor for. */
	#checkIsActor(actorIndex: number) {
		return Number.isInteger(actorIndex) && actorIndex >= 0 && actorIndex < this.actorCount
			? Effect.void
			: refuse({ reason: 'not_an_actor', message: `there is no actor ${actorIndex} in a session of ${this.actorCount} actors` });
	}

	/** Refuses a scene that is not the one the session is at. */
	#checkIsCurrentScene(scene: number) {
		return scene === this.#scene ? Effect.void : refuse({ reason: 'scene_passed', message: `this was sent for scene ${scene}, and the session is at scene ${this.#scene} now` });
	}

	/**
	 * Keeps the action an actor sends for `scene`, the scene the session was at
	 * when the actor was shown the state it sends for, and applies nothing. A
	 * later one from the same actor replaces an earlier one that has not
	 * been applied. Refused when the session has gone on since that scene, so
	 * that an action meant for one state of the session is never applied in
	 * another.
	 */
	submit({ actorIndex, scene, action }: { readonly actorIndex: number; readonly scene: number; readonly action: TomatonAction }) {
		const sequencer = this;
		return Effect.gen(function* () {
			yield* sequencer.#checkIsActor(actorIndex);
			yield* sequencer.#checkIsCurrentScene(scene);
			sequencer.#submittedActions = new Map(sequencer.#submittedActions).set(actorIndex, action);
		});
	}

	/** Takes the actions that were submitted, in actor order whoever submitted first, and leaves nothing submitted: they were for the scene that is ending. */
	#takeSubmittedActions(): ReadonlyArray<ActorAction> {
		const byActor = [...this.#submittedActions].sort(([left], [right]) => left - right);
		this.#submittedActions = new Map();
		return byActor.map(([actorIndex, action]) => ({ actorIndex, action }));
	}

	/** The same actions in a random order, drawn from the sequencer's own random state, so that nobody is ahead of another by submitting first. */
	#shuffled(actorActions: ReadonlyArray<ActorAction>): ReadonlyArray<ActorAction> {
		const drawn = shuffled({ state: this.#orderRandom, items: actorActions });
		this.#orderRandom = drawn.state;
		return drawn.value;
	}

	/** Passes one action to the runner. Gives it when the tomaton applied it, and nothing when the tomaton refused it. */
	#send(actorAction: ActorAction) {
		return this.runner.sendAction(actorAction).pipe(
			Effect.map((): ActorAction | undefined => actorAction),
			Effect.catchTag('Refused', () => Effect.succeed(undefined)),
		);
	}

	/** Passes one action to the runner, as `#send` does, and gives the tomaton's failure in place of failing with it. */
	#sendOrGiveFailure(actorAction: ActorAction) {
		return this.#send(actorAction).pipe(Effect.catchTag('TomatonFailed', (tomatonFailed) => Effect.succeed(tomatonFailed)));
	}

	/** Passes actions to the runner one at a time, in the order given, and gives those the tomaton applied. One the tomaton refuses is dropped; when the tomaton's own rules fail on one, the actions after it are not passed, and it is given as `failed`, with the failure. */
	#applyActions(actorActions: ReadonlyArray<ActorAction>) {
		const sequencer = this;
		return Effect.gen(function* () {
			const applied: Array<ActorAction> = [];
			for (const actorAction of actorActions) {
				const sent = yield* sequencer.#sendOrGiveFailure(actorAction);
				if (sent instanceof TomatonFailed) {
					const failedOnOne: SentActions = { applied, failed: { actorAction, tomatonFailed: sent } };
					return failedOnOne;
				}
				if (sent !== undefined) {
					applied.push(sent);
				}
			}
			const sentActions: SentActions = { applied, failed: undefined };
			return sentActions;
		});
	}

	/** Says that the scene the session is at was performed, with the actions the tomaton applied in it, and counts the scene. */
	#endScene(applied: ReadonlyArray<ActorAction>): void {
		const scene: Scene = { type: 'scene', scene: this.#scene, actions: applied };
		this.#progressStore.set(scene);
		this.#scene += 1;
	}

	/** Works out the state of every actor as the session stands now, which it tells nobody. */
	#renewActorStates() {
		const sequencer = this;
		return Effect.gen(function* () {
			sequencer.#actorStates = yield* actorStatesOf(sequencer.runner);
		});
	}

	/** Ends the session in failure, saying that it failed in `scene`, and why: from then on nobody is active and nobody is given anything more. */
	#endInFailure({ scene, failure }: { readonly scene: number; readonly failure: SessionFailure }): void {
		this.#hasFailed = true;
		this.#actorStates = [];
		const failed: Failed = { type: 'failed', scene, failure };
		this.#progressStore.set(failed);
	}

	/** Ends the session in failure in `scene`, because the tomaton's own rules failed (`tomatonFailed`), on `actorAction` when they failed on an action, and fails with that failure. */
	#failScene({ scene, tomatonFailed, actorAction }: { readonly scene: number; readonly tomatonFailed: TomatonFailed; readonly actorAction?: ActorAction }) {
		return Effect.suspend(() => {
			this.#endInFailure({ scene, failure: tomatonFailureOf({ tomatonFailed, actorAction }) });
			return Effect.fail(tomatonFailed);
		});
	}

	/**
	 * Ends the session in failure in the scene it is at, for a reason the
	 * sequencer learns from whoever knows the actors: one of them could not
	 * choose its action, or scenes followed one another without end. A session
	 * that is over already is not ended again: a session ends once.
	 */
	endSessionInFailure(failure: SessionFailure) {
		return Effect.sync(() => {
			if (!this.isOver) {
				this.#endInFailure({ scene: this.#scene, failure });
			}
		});
	}

	/** Says that the session is over, with how many scenes were performed and the result, when it is. */
	#endSessionWhenOver(): void {
		const result = this.runner.result;
		if (result === undefined) {
			return;
		}
		const end: End = { type: 'end', scenes: this.#scene - 1, result };
		this.#progressStore.set(end);
	}

	/**
	 * Performs a scene with the actions that were submitted: it passes them to
	 * the runner in a random order, says the scene with the actions the tomaton
	 * applied (also when it took none), and only then works out the state of
	 * every actor, so that every actor is shown the same state of the session,
	 * never one in the middle of a scene. It applies whatever was submitted:
	 * `isSceneReady` is asked before.
	 *
	 * It fails when the tomaton's own rules do, which ends the session: the
	 * actions applied before stand, and the scene is said with them, then that
	 * the session failed. When as many scenes were performed as its limit lets,
	 * the session is ended in failure, and nothing is applied. Nothing is
	 * applied in a session that failed: its runner still waits, and would apply
	 * actions.
	 */
	performScene() {
		const sequencer = this;
		return Effect.gen(function* () {
			if (sequencer.#hasFailed) {
				return;
			}
			if (sequencer.#scene > sequencer.#sceneLimit) {
				sequencer.#endInFailure({ scene: sequencer.#scene, failure: { type: 'scene_limit', sceneLimit: sequencer.#sceneLimit } });
				return;
			}
			const scene = sequencer.#scene;
			const { applied, failed } = yield* sequencer.#applyActions(sequencer.#shuffled(sequencer.#takeSubmittedActions()));
			sequencer.#endScene(applied);
			if (failed !== undefined) {
				return yield* sequencer.#failScene({ scene, ...failed });
			}
			yield* sequencer.#renewActorStates().pipe(Effect.catchTag('TomatonFailed', (tomatonFailed) => sequencer.#failScene({ scene, tomatonFailed })));
			sequencer.#endSessionWhenOver();
		});
	}
}

ActionSequencer satisfies Resumes<StoredActionSequencer, { readonly tomaton: ValidTomaton; readonly recorder: ViewRecorder; readonly sceneLimit?: number }>;
