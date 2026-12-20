/**
 * How a session proceeds: what the sequencer says of the session as a whole,
 * one thing at a time, in the order things happen.
 *
 *   start, scene 1, scene 2, ..., scene n, end
 *   start, scene 1, scene 2, ..., scene n, failed     (a session that failed)
 *
 * A session says `end` or `failed` once, and nothing after it. Nothing here
 * is a view: the engine hands the views it takes to the recorder itself.
 */
import type { ReadonlyRef } from 'effect/reactivity/AtomRef';
import type { ActorAction } from './tomaton_runner.ts';

/** The session has started. It says no scene: the start is not a scene. */
export interface Start {
	readonly type: 'start';
}

/** A scene was performed. One in which the tomaton applied nothing is said all the same, with no actions. */
export interface Scene {
	readonly type: 'scene';
	/** The scene that was performed, counted from 1: the one these actions were submitted for. */
	readonly scene: number;
	/** The actions the tomaton applied, each with the actor who sent it, in the order they were applied. An action the tomaton refused by then is not among them. */
	readonly actions: ReadonlyArray<ActorAction>;
}

/** The session is over. */
export interface End {
	readonly type: 'end';
	/** How many scenes were performed. */
	readonly scenes: number;
	/** How the session ended: one score for each actor, a whole number, in actor order; a higher score is better. */
	readonly result: ReadonlyArray<number>;
}

/**
 * Why a session failed, as it is recorded.
 *
 * - `tomaton`: the tomaton's own rules failed, at `path` in the tomaton's JSON, on
 *   `actorAction` when they failed on an action, which is in no `scene`.
 * - `actor`: an agent's own rules failed while it chose its action, at `path`
 *   in the agent's JSON.
 * - `scene_limit`: `sceneLimit` scenes followed one another in one go, and the
 *   actors still sent to one another.
 */
export type SessionFailure =
	| { readonly type: 'tomaton'; readonly actorAction?: ActorAction; readonly path: string; readonly message: string }
	| { readonly type: 'actor'; readonly actorIndex: number; readonly path: string; readonly message: string }
	| { readonly type: 'scene_limit'; readonly sceneLimit: number };

/** The session failed, and is over without a result. When the tomaton's rules failed while a scene was performed, that `scene` is said first, with the actions the tomaton applied before the one they failed on. */
export interface Failed {
	readonly type: 'failed';
	/** The scene the session stopped in, counted from 1: the one being performed when the tomaton's rules failed, or the one the session was at. */
	readonly scene: number;
	/** Why the session failed. It says where in the tomaton's or an agent's JSON, so it stays on the server. */
	readonly failure: SessionFailure;
}

/** One thing that happened in a session. */
export type Progress = Start | Scene | End | Failed;

/**
 * The store of a session's progress. `value` is the last thing that happened,
 * or `undefined` for a sequencer that was resumed and has said nothing
 * since, and `subscribe(react)` has `react` called with each thing that
 * happens from then on, as a plain function, in the middle of the scene.
 * Only the sequencer puts anything in. A store does not tell its watchers
 * of a value equal to the one it holds, so nothing that may repeat is put
 * in one.
 */
export type ProgressStore = ReadonlyRef<Progress | undefined>;
