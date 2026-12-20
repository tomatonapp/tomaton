/**
 * What one actor chooses its action from: the tomaton's `info`, worked out for
 * that actor. It is never recorded, and the audience has none.
 */
import type { CelEvaluator } from '../cel/cel.ts';
import { Effect } from 'effect';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import { structOfExpressions } from './fields_by_expression.ts';
import { refuse } from './failure.ts';
import { type SessionState, type RunningState, toRunningState } from './session_state.ts';

/** The info of one actor of a session being worked on: every field of the tomaton's `info`, worked out for them. */
export const infoAt = ({ tomaton, running, actorIndex }: { readonly tomaton: ValidTomaton; readonly running: RunningState; readonly actorIndex: number }) => {
	const evaluator: CelEvaluator = { celDefinition: tomaton.celDefinitions.info, values: { actors: running.actors, actorIndex: BigInt(actorIndex), state: running.state } };
	return structOfExpressions({ evaluator, context: running.context, expressions: tomaton.definition.mainFunction.info, structType: tomaton.types.infoType, schema: tomaton.schemas.info, key: 'info' });
};

/** What one actor of a session chooses its action from, where the session stands. Refuses an index that is not an actor's, the audience's included: info is for an actor. */
export const infoOf = Effect.fn('infoOf')(function* ({ tomaton, sessionState, actorIndex }: { readonly tomaton: ValidTomaton; readonly sessionState: SessionState; readonly actorIndex: number }) {
	if (!Number.isInteger(actorIndex) || actorIndex < 0 || actorIndex >= sessionState.actorCount) {
		return yield* refuse({ reason: 'not_an_actor', message: `there is no actor ${actorIndex} in a session of ${sessionState.actorCount}; info is for an actor, so the audience has none` });
	}
	const running = yield* toRunningState({ tomaton, sessionState });
	return yield* infoAt({ tomaton, running, actorIndex });
});
