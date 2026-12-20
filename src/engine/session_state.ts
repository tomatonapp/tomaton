/**
 * Where a session stands: what a caller stores between two calls of the
 * engine, and the same thing while the engine is working on it.
 */
import { Effect, Schema } from 'effect';
import { toCel } from '../cel/cel.ts';
import { fromCel, jsonBytesOf } from '../cel/convert.ts';
import type { RandomState } from '../cel/random.ts';
import { CelCompatibleObject } from '../definitions/cel_schema.ts';
import { MAX_CONTEXT_BYTES, MAX_ACTORS } from '../definitions/index.ts';
import { decode, joinPath } from '../invalid_reason.ts';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import { failTomaton, refuse } from './failure.ts';
import { resultOf } from './result.ts';
import { checkSomeoneIsActive } from './active_actors.ts';

/** A 32-bit unsigned number, a whole number from 0 to 2^32 - 1: each of the four of a random state, and each number of a seed (`session/seeds.ts`). */
export const Uint32 = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 0xffff_ffff }));

/**
 * Where a session stands. It is plain JSON, and it is everything: the engine
 * keeps nothing else between calls. It must stay on the server, because
 * `context` holds what the tomaton hides from actors and `random` decides
 * every draw still to come.
 */
export const SessionState = Schema.Struct({
	/** The state of the main function the tomaton is in: one that waits for actors, or a final one. */
	state: Schema.String,
	/** The tomaton's data. */
	context: CelCompatibleObject,
	/** How many take part. The actors are known to the rules as 0 up to this, not included. */
	actorCount: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_ACTORS })),
	/** The state of the random generator: every `shuffle` and `random` still to come follows from it. */
	random: Schema.Tuple([Uint32, Uint32, Uint32, Uint32]),
	/** How the session ended, one score for each actor, a whole number; a higher score is better. There exactly when the session is over. */
	result: Schema.optionalKey(Schema.Array(Schema.Int)),
});
export type SessionState = typeof SessionState.Type;

/**
 * The running state: a session while the engine works on it, from one stop to
 * the next. It is the same session a `SessionState` describes, and it never
 * leaves the engine. Nothing in it is ever changed in place: each change
 * gives a new one.
 *
 * An agent that is asked has one too, so that its assigns run as a tomaton's do:
 * there `state`, `context` and `random` are the agent's own, and
 * `transitionsTaken` counts the transitions taken for that one question.
 */
export interface RunningState {
	readonly state: string;
	/** The context in CEL's form, converted once when the work starts and back once when the tomaton stops. */
	readonly context: unknown;
	readonly random: RandomState;
	readonly actorCount: number;
	/** The actor indices in CEL's form: what expressions read as `actors`. */
	readonly actors: ReadonlyArray<bigint>;
	/** How many transitions were taken since the work started: one for each state entered. */
	readonly transitionsTaken: number;
}

/** The actor indices of a session, as expressions read them. */
export const actorsOf = (actorCount: number): ReadonlyArray<bigint> => Array.from({ length: actorCount }, (_, index) => BigInt(index));

/** Takes up a session from where a session state left it, as its running state. Refuses a session state this tomaton could not have given. */
export const toRunningState = Effect.fnUntraced(function* ({ tomaton, sessionState }: { readonly tomaton: ValidTomaton; readonly sessionState: SessionState }) {
	if (!Object.hasOwn(tomaton.definition.mainFunction.states, sessionState.state)) {
		return yield* refuse({ reason: 'session_state', message: `this tomaton has no state named "${sessionState.state}"` });
	}
	const context = yield* toCel({ cel: tomaton.cel, value: sessionState.context, type: tomaton.types.contextType }).pipe(
		Effect.catch(({ message }) => refuse({ reason: 'session_state', message: `the context of the session state does not fit this tomaton: ${message}` })));
	const running: RunningState = { state: sessionState.state, context, random: sessionState.random, actorCount: sessionState.actorCount, actors: actorsOf(sessionState.actorCount), transitionsTaken: 0 };
	return running;
});

/**
 * The context of a session as it is stored. This is where a tomaton that has
 * stopped is held to every limit of its context's type (`maxItems`,
 * `maxLength`, ranges, fixed values) and to `MAX_CONTEXT_BYTES`: while the
 * tomaton ran, nothing checked those.
 */
const storedContextOf = Effect.fnUntraced(function* ({ tomaton, running, path }: { readonly tomaton: ValidTomaton; readonly running: RunningState; readonly path: string }) {
	const noLongerFits = (message: string) => failTomaton({ path, message: `the context no longer fits its type when the tomaton stops here: ${message}` });
	const context = yield* fromCel({ value: running.context, type: tomaton.types.contextType }).pipe(Effect.catch(({ message }) => noLongerFits(message)));
	yield* decode({ schema: tomaton.schemas.context, value: context, path: 'context' }).pipe(
		Effect.catch(({ reasons }) => noLongerFits(reasons.map((reason) => `${reason.path}: ${reason.message}`).join('; '))),
	);
	if (jsonBytesOf(running.context) > MAX_CONTEXT_BYTES) {
		return yield* failTomaton({ path, message: `the context may take at most ${MAX_CONTEXT_BYTES} bytes as JSON when the tomaton stops, and it takes more` });
	}
	// What `fromCel` gives for a struct type is JSON, and the schema has just accepted it as a value of the context's type.
	return context as SessionState['context'];
});

/**
 * What to store for a session that has stopped: its context checked, then,
 * where it stopped to wait, that someone is active, and where it
 * stopped in a final state, its result.
 */
export const toSessionState = Effect.fnUntraced(function* ({ tomaton, running }: { readonly tomaton: ValidTomaton; readonly running: RunningState }) {
	const path = joinPath('mainFunction', 'states', running.state);
	const context = yield* storedContextOf({ tomaton, running, path });
	const state = tomaton.definition.mainFunction.states[running.state];
	if (state?.type === 'wait') {
		yield* checkSomeoneIsActive({ tomaton, running });
	}
	const result = state?.type === 'final' ? { result: yield* resultOf({ tomaton, running }) } : {};
	const sessionState: SessionState = { state: running.state, context, actorCount: running.actorCount, random: running.random, ...result };
	return sessionState;
});
