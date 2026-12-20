/**
 * The views taken while a tomaton runs, and the recorder they are handed to.
 *
 * The engine takes views, and leaves nothing out: each time, the view of
 * every actor and of the audience is worked out, whether or not it changed
 * since the last time. Leaving out a view equal to the one someone was last
 * shown is the recorder's work.
 *
 * The views are for watching the session. Nothing chooses an action from a
 * view: an actor chooses from its info (`info.ts`).
 */
import { Effect } from 'effect';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import type { RunningState } from './session_state.ts';
import { AUDIENCE, viewAt } from './view.ts';

/** Everyone's view, taken once. */
export interface ViewsTaken {
	/** The view of each actor, in actor order. An actor may be shown their own only. */
	readonly views: ReadonlyArray<unknown>;
	/** The view of the audience. Anyone may be shown it. */
	readonly audienceView: unknown;
}

/**
 * Whoever the engine hands the views an advance took, which is whoever records
 * the session; the engine requires one, and whoever wants no views gives one
 * that keeps nothing. `recordViews` is called once for each advance that ended
 * well, the start of a session or one action the tomaton applied, with every time
 * the view was taken in that advance, in order, and never for an advance that
 * was refused or failed. It is a plain function, called in the middle of the
 * advance that took the views: it must not fail, and it gives nothing back.
 */
export interface ViewRecorder {
	readonly recordViews: (viewsTaken: ReadonlyArray<ViewsTaken>) => void;
}

/** The actor indices of a session, in actor order. */
const actorIndicesOf = (actorCount: number): ReadonlyArray<number> => Array.from({ length: actorCount }, (_, index) => index);

/** Takes the view once, as the session is now: the view of every actor and of the audience. Every view taken must work: one that cannot be worked out fails the tomaton, wherever it is taken. */
export const takeViews = Effect.fnUntraced(function* ({ tomaton, running }: { readonly tomaton: ValidTomaton; readonly running: RunningState }) {
	const views = yield* Effect.forEach(actorIndicesOf(running.actorCount), (actorIndex) => viewAt({ tomaton, running, actorIndex }));
	const viewsTaken: ViewsTaken = { views, audienceView: yield* viewAt({ tomaton, running, actorIndex: AUDIENCE }) };
	return viewsTaken;
});
