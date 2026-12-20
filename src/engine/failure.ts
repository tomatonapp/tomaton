/**
 * The two ways the engine says no. Either way nothing has changed: the
 * session state the caller holds is as it was.
 */
import { Effect, Schema } from 'effect';
import type { CelError } from '../cel/error.ts';

/** Why something was refused. */
export const REFUSAL_REASONS = [
	/** A session was asked for with fewer or more actors than the tomaton takes. */
	'actor_count',
	/** The session state is not one this tomaton could have given: it names a state the tomaton does not have, or its context does not fit. */
	'session_state',
	/** The session is over, so it applies no more actions. */
	'session_over',
	/** Whoever sent the action, or asked for a view or an info, is not an actor of this session. */
	'not_an_actor',
	/** The sender is an actor, but not one who is active now: the `activeActors` of the state the tomaton waits in does not name them. */
	'not_active',
	/** What was sent does not match the tomaton's `actionSchema`. */
	'invalid_action',
] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

/** What was asked is not allowed now: the tomaton is fine; the action, or the request, is not. An action against the tomaton's rules is not refused: the tomaton applies it and deals with it. */
export class Refused extends Schema.TaggedError<Refused>()('Refused', { reason: Schema.Literals(REFUSAL_REASONS), message: Schema.String }) {}

/**
 * The tomaton's own rules failed while they ran: a mistake in the tomaton, where
 * `path` says where in the tomaton's JSON the rule that failed is written, for
 * example `mainFunction.states.start.assigns.0.value`. The session is not
 * ended by it: the action simply did not happen.
 */
export class TomatonFailed extends Schema.TaggedError<TomatonFailed>()('TomatonFailed', { path: Schema.String, message: Schema.String }) {}

/** Stops: what was asked is not allowed now. */
export const refuse = ({ reason, message }: { readonly reason: RefusalReason; readonly message: string }): Effect.Effect<never, Refused> => Effect.fail(new Refused({ reason, message }));

/** Stops: the tomaton's own rules failed, at `path`. */
export const failTomaton = ({ path, message }: { readonly path: string; readonly message: string }): Effect.Effect<never, TomatonFailed> => Effect.fail(new TomatonFailed({ path, message }));

/** What CEL said went wrong, as a failure of the tomaton at `path`. */
export const toTomatonFailed =
	(path: string) =>
	(error: CelError): TomatonFailed =>
		new TomatonFailed({ path, message: error.message });
