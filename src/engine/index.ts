/**
 * The engine: running a tomaton. Four functions (`startSession`, `sendAction`,
 * `viewOf`, `infoOf`), and nothing kept between calls: a caller reads a tomaton
 * once with `readTomaton`, starts a session, and from then on hands the engine
 * the session state it was last given.
 *
 * Every function is an Effect that changes nothing it is given. Nothing here
 * knows of HTTP, storage or Cloudflare, and nothing reads a clock or a
 * source of randomness: the seed is given once, at the start, so the same
 * tomaton, seed and actions always give the same session, views included.
 *
 * The files, in reading order:
 *
 *   failure.ts               the two ways to fail
 *   session_state.ts         `SessionState`, and the session while it is worked on
 *   expressions.ts           running one expression
 *   assigns.ts               doing assigns
 *   fields_by_expression.ts  a struct worked out field by field
 *   view.ts                  what one actor is shown
 *   info.ts                  what one actor chooses its action from
 *   views_taken.ts           the views taken while a tomaton runs, and `ViewRecorder`
 *   show_view.ts             where a state says everyone's view is taken
 *   states.ts                going from state to state
 *   active_actors.ts         who is active
 *   tomaton_action.ts           `TomatonAction`, the action as it is sent
 *   is_active.ts             whether one actor is active now
 *   result.ts                the result
 */
import { Effect } from 'effect';
import { toCel } from '../cel/cel.ts';
import { seedRandom } from '../cel/random.ts';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import { checkIsActive, waitStateOf } from './active_actors.ts';
import { refuse, toTomatonFailed } from './failure.ts';
import { type TomatonAction, evaluatorOfAction } from './tomaton_action.ts';
import { type SessionState, type RunningState, actorsOf, toSessionState, toRunningState } from './session_state.ts';
import { advanceFromAction, advanceThroughInitFunction } from './states.ts';
import { type ViewRecorder, type ViewsTaken, takeViews } from './views_taken.ts';

export { TomatonFailed, REFUSAL_REASONS, Refused, type RefusalReason } from './failure.ts';
export type { TomatonAction } from './tomaton_action.ts';
export { infoOf } from './info.ts';
export { SessionState } from './session_state.ts';
export { AUDIENCE, viewOf } from './view.ts';
export type { ViewRecorder, ViewsTaken } from './views_taken.ts';

/** Where a tomaton stopped: what starting a session and sending the action give. */
export interface Stopped {
	readonly sessionState: SessionState;
}

/** Checks that a tomaton can be run with this many actors. */
const checkActorCount = ({ tomaton, actorCount }: { readonly tomaton: ValidTomaton; readonly actorCount: number }) => {
	const { min, max } = tomaton.definition.actors;
	return Number.isInteger(actorCount) && actorCount >= min && actorCount <= max
		? Effect.void
		: refuse({ reason: 'actor_count', message: `this tomaton takes ${min === max ? min : `${min} to ${max}`} actors, not ${actorCount}` });
};

/**
 * What to store of a session that has stopped. Its views are handed to
 * `recorder`: `viewsTaken`, what the advance took on the way, and the view
 * where it stopped, which is always taken. That is the last thing done, so an
 * advance that fails hands over nothing.
 */
const toStopped = Effect.fnUntraced(function* ({
	tomaton,
	running,
	viewsTaken,
	recorder,
}: {
	readonly tomaton: ValidTomaton;
	readonly running: RunningState;
	readonly viewsTaken: ReadonlyArray<ViewsTaken>;
	readonly recorder: ViewRecorder;
}) {
	const sessionState = yield* toSessionState({ tomaton, running });
	const atStop = yield* takeViews({ tomaton, running });
	yield* Effect.sync(() => recorder.recordViews([...viewsTaken, atStop]));
	const stopped: Stopped = { sessionState };
	return stopped;
});

/**
 * Starts a session of `actorCount` actors: runs the init function on the
 * tomaton's initial context, and gives the session in `start` of the main
 * function, where it waits. `seed` is up to four 32-bit numbers, from which
 * every shuffle and random number of the session follows. No view is taken
 * while the init function runs: everyone's is taken once, where the tomaton
 * first waits, and handed to `recorder`.
 */
export const startSession = Effect.fn('startSession')(function* ({
	tomaton,
	actorCount,
	seed,
	recorder,
}: {
	readonly tomaton: ValidTomaton;
	readonly actorCount: number;
	readonly seed: ReadonlyArray<number>;
	readonly recorder: ViewRecorder;
}) {
	yield* checkActorCount({ tomaton, actorCount });
	const context = yield* toCel({ cel: tomaton.cel, value: tomaton.definition.mainFunction.initialContext, type: tomaton.types.contextType }).pipe(
		Effect.mapError(toTomatonFailed('mainFunction.initialContext')),
	);
	const running: RunningState = { state: 'start', context, random: seedRandom(seed), actorCount, actors: actorsOf(actorCount), transitionsTaken: 0 };
	const initialized = yield* advanceThroughInitFunction({ tomaton, running });
	return yield* toStopped({ tomaton, running: { ...initialized, state: 'start' }, viewsTaken: [], recorder });
});

/** The state of the main function a session waits in. Refuses when the session is over, or when the session state names a state that does not wait. */
const requireWaitState = ({ tomaton, running }: { readonly tomaton: ValidTomaton; readonly running: RunningState }) => {
	const state = waitStateOf({ tomaton, running });
	if (state !== undefined) {
		return Effect.succeed(state);
	}
	return tomaton.definition.mainFunction.states[running.state]?.type === 'final'
		? refuse({ reason: 'session_over', message: 'the session is over' })
		: refuse({ reason: 'session_state', message: `a session never stops in "${running.state}", which does not wait for actors` });
};

/** Checks that the action comes from one of the actors of the session. */
const checkSender = ({ running, actorIndex }: { readonly running: RunningState; readonly actorIndex: number }) =>
	Number.isInteger(actorIndex) && actorIndex >= 0 && actorIndex < running.actorCount
		? Effect.void
		: refuse({ reason: 'not_an_actor', message: `there is no actor ${actorIndex} in a session of ${running.actorCount}` });

/**
 * Applies the action an actor sent and advances the tomaton from it until it next
 * stops: gives the session state after, and hands the views taken on the way
 * to `recorder`. Refuses when the session is over, the sender is not an actor
 * or is not named by `activeActors`, or what was sent does not match
 * `actionSchema`; nothing here asks whether the action is one the rules allow,
 * since the tomaton's own assigns and transitions decide what it does with it.
 * When it fails, for any reason, nothing happened, and `recorder` is handed
 * nothing.
 */
export const sendAction = Effect.fn('sendAction')(function* ({
	tomaton,
	sessionState,
	actorIndex,
	action,
	recorder,
}: {
	readonly tomaton: ValidTomaton;
	readonly sessionState: SessionState;
	readonly actorIndex: number;
	readonly action: TomatonAction;
	readonly recorder: ViewRecorder;
}) {
	const running = yield* toRunningState({ tomaton, sessionState });
	const state = yield* requireWaitState({ tomaton, running });
	yield* checkSender({ running, actorIndex });
	yield* checkIsActive({ tomaton, running, actorIndex });
	const evaluator = yield* evaluatorOfAction({ tomaton, running, actorIndex, action });
	const stopped = yield* advanceFromAction({ tomaton, running, state, evaluator });
	return yield* toStopped({ tomaton, running: stopped.running, viewsTaken: stopped.viewsTaken, recorder });
});
