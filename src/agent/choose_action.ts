/**
 * Choosing the action an agent sends. It is a pure function of the actor's
 * state, the agent's context and a random state: it changes nothing it is
 * given, and reads no clock.
 */
import { Effect } from 'effect';
import { type CelEvaluator, toCel } from '../cel/cel.ts';
import { fromCel, jsonBytesOf } from '../cel/convert.ts';
import type { RandomState } from '../cel/random.ts';
import { MAX_CONTEXT_BYTES } from '../definitions/index.ts';
import { evaluate } from '../engine/expressions.ts';
import type { TomatonAction } from '../engine/tomaton_action.ts';
import type { RunningState } from '../engine/session_state.ts';
import { actorsOf } from '../engine/session_state.ts';
import { decode, joinPath } from '../invalid_reason.ts';
import { failAgent, toAgentFailed } from './failure.ts';
import { type ActorState, evaluatorOfAgent } from './actor_state.ts';
import { advanceToFinalState } from './states.ts';
import type { ValidAgent } from './valid_agent.ts';

/** A tomaton action as an agent chose it: the action the agent sends, and the agent's context and random state after it chose it. */
export interface AgentAction {
	readonly action: TomatonAction;
	/** The agent's context as its states left it, as JSON: what it starts from the next time it is asked. */
	readonly context: unknown;
	readonly random: RandomState;
}

/** Fails when the actor is not active now: an agent is asked only when it is active. */
const checkIsActive = (state: ActorState) =>
	state.isActive ? Effect.void : failAgent({ path: '', message: `actor ${state.actorIndex} is not active now, so its agent is not to be asked` });

/** The context the agent kept, in CEL's form. It comes back from wherever the session was stored, so it is read with the agent's `contextSchema` first, and fails when it does not fit. */
const keptContextOf = Effect.fnUntraced(function* ({ agent, context }: { readonly agent: ValidAgent; readonly context: unknown }) {
	const doesNotFit = (message: string) => failAgent({ path: 'mainFunction.contextSchema', message: `the context the agent kept does not fit its type: ${message}` });
	const read = yield* decode({ schema: agent.contextSchema, value: context, path: 'context' }).pipe(Effect.catch(({ reasons }) => doesNotFit(reasons.map((reason) => `${reason.path}: ${reason.message}`).join('; '))));
	return yield* toCel({ cel: agent.cel, value: read, type: agent.types.contextType }).pipe(Effect.catch(({ message }) => doesNotFit(message)));
});

/** The action the final state the agent reached gives, as JSON, checked against the tomaton's `actionSchema`. */
const actionOfFinalState = Effect.fnUntraced(function* ({ agent, evaluator, running }: { readonly agent: ValidAgent; readonly evaluator: CelEvaluator; readonly running: RunningState }) {
	const state = agent.definition.mainFunction.states[running.state];
	const path = joinPath('mainFunction', 'states', running.state, 'action');
	if (state?.type !== 'final') {
		// The states run until a final one is reached, so this cannot be reached.
		return yield* failAgent({ path: joinPath('mainFunction', 'states', running.state), message: 'the agent stopped in a state that is not final' });
	}
	const value = yield* evaluate({ evaluator, context: running.context, expression: state.action, path }).pipe(Effect.mapError(toAgentFailed));
	const action = yield* fromCel({ value, type: agent.types.actionType }).pipe(Effect.catch(({ message }) => failAgent({ path, message })));
	yield* decode({ schema: agent.tomaton.schemas.action, value: action, path }).pipe(
		Effect.catch(({ reasons }) => failAgent({ path: reasons[0]?.path ?? path, message: `does not fit the tomaton's "actionSchema": ${reasons.map((reason) => reason.message).join('; ')}` })),
	);
	return action as TomatonAction;
});

/** The context the agent keeps, as JSON: as its states left it, checked against its type's limits and the size a context may have, since it is stored with the session. */
const contextToKeepOf = Effect.fnUntraced(function* ({ agent, running }: { readonly agent: ValidAgent; readonly running: RunningState }) {
	const path = joinPath('mainFunction', 'states', running.state);
	const noLongerFits = (message: string) => failAgent({ path, message: `the context no longer fits its type when the agent has its action: ${message}` });
	const context = yield* fromCel({ value: running.context, type: agent.types.contextType }).pipe(Effect.catch(({ message }) => noLongerFits(message)));
	yield* decode({ schema: agent.contextSchema, value: context, path: 'context' }).pipe(Effect.catch(({ reasons }) => noLongerFits(reasons.map((reason) => `${reason.path}: ${reason.message}`).join('; '))));
	if (jsonBytesOf(running.context) > MAX_CONTEXT_BYTES) {
		return yield* failAgent({ path, message: `the context may take at most ${MAX_CONTEXT_BYTES} bytes as JSON when the agent has its action, and it takes more` });
	}
	return context;
});

/**
 * Chooses the action an agent sends for `state`, one where its actor is active,
 * and gives it, always an action, with the context and the random state to
 * make the next one with. `context` is the agent's own, as its last question
 * left it (its `initialContext` the first time), as JSON, and `random` is
 * what the agent's own `shuffle` and `random` draw from: it is not the
 * session's random state, so what an agent draws never changes what the tomaton
 * will. Whether the action is one the rules allow is not checked: an agent is
 * taken to know the rules, and the tomaton deals with an action that breaks them.
 */
export const chooseAgentAction = Effect.fn('chooseAgentAction')(function* ({
	agent,
	state,
	context,
	random,
}: {
	readonly agent: ValidAgent;
	readonly state: ActorState;
	readonly context: unknown;
	readonly random: RandomState;
}) {
	yield* checkIsActive(state);
	const evaluator = yield* evaluatorOfAgent({ agent, state });
	const kept = yield* keptContextOf({ agent, context });
	const atFinalState = yield* advanceToFinalState({ agent, evaluator, random, actors: actorsOf(state.actorCount), context: kept });
	const action = yield* actionOfFinalState({ agent, evaluator, running: atFinalState });
	const agentAction: AgentAction = { action, context: yield* contextToKeepOf({ agent, running: atFinalState }), random: atFinalState.random };
	return agentAction;
});
