/** What one actor is shown. Everything else of a session stays on the server. */
import type { CelEvaluator } from '../cel/cel.ts';
import { Effect } from 'effect';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import { structOfExpressions } from './fields_by_expression.ts';
import { refuse } from './failure.ts';
import { type SessionState, type RunningState, toRunningState } from './session_state.ts';

/** The index a view is asked with by the audience. */
export const AUDIENCE = -1;

/**
 * What a session being worked on looks like to one actor, or to the
 * audience (`actorIndex` -1): every field of the tomaton's view, worked out
 * for them, with `state` the state the session is in.
 */
export const viewAt = ({ tomaton, running, actorIndex }: { readonly tomaton: ValidTomaton; readonly running: RunningState; readonly actorIndex: number }) => {
	const evaluator: CelEvaluator = { celDefinition: tomaton.celDefinitions.view, values: { actors: running.actors, actorIndex: BigInt(actorIndex), state: running.state } };
	return structOfExpressions({ evaluator, context: running.context, expressions: tomaton.definition.mainFunction.view, structType: tomaton.types.viewType, schema: tomaton.schemas.view, key: 'view' });
};

/** What a session looks like to one actor, or to the audience (`actorIndex` -1), where it stands. Refuses any other index. */
export const viewOf = Effect.fn('viewOf')(function* ({ tomaton, sessionState, actorIndex }: { readonly tomaton: ValidTomaton; readonly sessionState: SessionState; readonly actorIndex: number }) {
	if (!Number.isInteger(actorIndex) || actorIndex < AUDIENCE || actorIndex >= sessionState.actorCount) {
		return yield* refuse({ reason: 'not_an_actor', message: `there is no actor ${actorIndex} in a session of ${sessionState.actorCount}; the audience asks with ${AUDIENCE}` });
	}
	const running = yield* toRunningState({ tomaton, sessionState });
	return yield* viewAt({ tomaton, running, actorIndex });
});
