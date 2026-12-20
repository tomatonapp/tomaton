/**
 * Who is active: the `activeActors` of the state that waits. It reads the
 * context and the actors and nothing about one action, so it can be worked
 * out before anyone has sent anything.
 */
import { Effect } from 'effect';
import { fromCel } from '../cel/convert.ts';
import type { Definition } from '../definitions/index.ts';
import { joinPath } from '../invalid_reason.ts';
import { ACTORS } from '../validator/rules/expressions.ts';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import { evaluate } from './expressions.ts';
import { failTomaton, refuse } from './failure.ts';
import type { RunningState } from './session_state.ts';

/** A state of the main function that waits for actors. */
export type WaitState = Extract<Definition['mainFunction']['states'][string], { readonly type: 'wait' }>;

/** The state a session is in, when it is one that waits; `undefined` when the session is over. */
export const waitStateOf = ({ tomaton, running }: { readonly tomaton: ValidTomaton; readonly running: RunningState }): WaitState | undefined => {
	const state = tomaton.definition.mainFunction.states[running.state];
	return state?.type === 'wait' ? state : undefined;
};

/**
 * The actors who are active now, as actor indices: what the
 * `activeActors` of the state the session waits in gives, and none when the
 * tomaton does not wait. Fails the tomaton on an index that is no actor of this
 * session, which can only be known now: that is how a tomaton comes to wait for
 * someone who will never send.
 */
export const activeActorsOf = Effect.fnUntraced(function* ({ tomaton, running }: { readonly tomaton: ValidTomaton; readonly running: RunningState }) {
	const state = waitStateOf({ tomaton, running });
	if (state === undefined) {
		return [] as ReadonlyArray<number>;
	}
	const path = joinPath('mainFunction', 'states', running.state, 'activeActors');
	const evaluator = { celDefinition: tomaton.celDefinitions.init, values: { actors: running.actors } };
	const value = yield* evaluate({ evaluator, context: running.context, expression: state.activeActors, path });
	const actors = (yield* fromCel({ value, type: ACTORS }).pipe(Effect.catch(({ message }) => failTomaton({ path, message })))) as ReadonlyArray<number>;
	const stranger = actors.find((index) => index < 0 || index >= running.actorCount);
	if (stranger !== undefined) {
		return yield* failTomaton({ path, message: `there is no actor ${stranger} in a session of ${running.actorCount}` });
	}
	return actors;
});

/** Refuses an actor who is not active now, one `activeActors` does not name, whatever they sent. */
export const checkIsActive = Effect.fnUntraced(function* ({ tomaton, running, actorIndex }: { readonly tomaton: ValidTomaton; readonly running: RunningState; readonly actorIndex: number }) {
	const actors = yield* activeActorsOf({ tomaton, running });
	if (!actors.includes(actorIndex)) {
		return yield* refuse({ reason: 'not_active', message: `actor ${actorIndex} is not active now` });
	}
});

/**
 * Fails a tomaton that has stopped to wait where `activeActors` names nobody:
 * a state that waits is left only through the action, so the session would wait
 * for ever.
 */
export const checkSomeoneIsActive = Effect.fnUntraced(function* ({ tomaton, running }: { readonly tomaton: ValidTomaton; readonly running: RunningState }) {
	const actors = yield* activeActorsOf({ tomaton, running });
	if (actors.length === 0) {
		return yield* failTomaton({
			path: joinPath('mainFunction', 'states', running.state),
			message: 'the tomaton waits here, but "activeActors" names nobody, so nobody could ever send anything',
		});
	}
});
