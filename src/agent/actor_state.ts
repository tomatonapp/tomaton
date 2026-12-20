/** The state of an actor: how a session stands for one actor, and how the expressions of an agent read it. */
import { Effect } from 'effect';
import { type CelEvaluator, toCel } from '../cel/cel.ts';
import { toTomatonFailed } from '../engine/failure.ts';
import { actorsOf } from '../engine/session_state.ts';
import type { ValidAgent } from './valid_agent.ts';

/**
 * How a session stands for one actor, as its tomaton gives it now: everything
 * that actor is given to choose its action from, a person or an agent, and
 * nothing more. Nothing in it says which action the rules allow, since an
 * actor is taken to know the rules of its tomaton, and its view is not in it:
 * a view is for watching the session. It is data: nothing in it is a function.
 */
export interface ActorState {
	readonly actorIndex: number;
	readonly actorCount: number;
	/** What `infoOf` gives the actor. */
	readonly info: unknown;
	/** Whether the actor is active now: the tomaton waits, and its `activeActors` names the actor. */
	readonly isActive: boolean;
}

/** The evaluator of an agent for one state it is asked with: its CEL definition, with the state as its expressions read it. Its own context is not in it: it is given with each expression, as a tomaton's is. */
export const evaluatorOfAgent = Effect.fnUntraced(function* ({ agent, state }: { readonly agent: ValidAgent; readonly state: ActorState }) {
	// The tomaton has already checked the info against `infoSchema` and its initial action against `actionSchema`, so either can only fail to convert if the tomaton is at fault.
	const info = yield* toCel({ cel: agent.cel, value: state.info, type: agent.types.infoType }).pipe(Effect.mapError(toTomatonFailed('mainFunction.info')));
	const initialAction = yield* toCel({ cel: agent.cel, value: agent.tomaton.definition.initialAction, type: agent.types.actionType }).pipe(Effect.mapError(toTomatonFailed('initialAction')));
	const evaluator: CelEvaluator = {
		celDefinition: agent.celDefinition,
		values: { info, initialAction, actorIndex: BigInt(state.actorIndex), actors: actorsOf(state.actorCount) },
	};
	return evaluator;
});
