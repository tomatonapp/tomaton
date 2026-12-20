/**
 * An agent working out its action: going from state to state of its main
 * function, from `start`, until it reaches a final one.
 *
 * It is what a tomaton does between two stops (`engine/states.ts`), without a
 * state that waits: the same assigns, the same transitions, run by the same
 * code. Whatever fails here is the agent's own mistake.
 */
import { Effect } from 'effect';
import type { CelEvaluator } from '../cel/cel.ts';
import type { RandomState } from '../cel/random.ts';
import { MAX_TRANSITIONS_TAKEN } from '../definitions/index.ts';
import { applyAssigns } from '../engine/assigns.ts';
import type { RunningState } from '../engine/session_state.ts';
import { targetOf } from '../engine/states.ts';
import { joinPath } from '../invalid_reason.ts';
import { failAgent, toAgentFailed } from './failure.ts';
import type { ValidAgent } from './valid_agent.ts';

/** Counts one more transition taken, on entering a state, and stops an agent that has taken more than `MAX_TRANSITIONS_TAKEN`, the limit a tomaton has for one action: it is probably going round without end. */
const countTransitionTaken = ({ running, path }: { readonly running: RunningState; readonly path: string }) =>
	running.transitionsTaken >= MAX_TRANSITIONS_TAKEN
		? failAgent({ path, message: `more than ${MAX_TRANSITIONS_TAKEN} transitions were taken without reaching a final state; the transient states probably lead back to one another without end` })
		: Effect.succeed<RunningState>({ ...running, transitionsTaken: running.transitionsTaken + 1 });

/**
 * Enters one state: its assigns, then, for a transient state, where it goes.
 * Gives the agent after the state, and the state to enter next; none after a
 * final one.
 */
const enterState = Effect.fnUntraced(function* ({ agent, evaluator, running, name }: { readonly agent: ValidAgent; readonly evaluator: CelEvaluator; readonly running: RunningState; readonly name: string }) {
	const path = joinPath('mainFunction', 'states', name);
	const { states } = agent.definition.mainFunction;
	const state = Object.hasOwn(states, name) ? states[name] : undefined;
	if (state === undefined) {
		return yield* failAgent({ path, message: `there is no state named "${name}"` });
	}
	const entered: RunningState = { ...(yield* countTransitionTaken({ running, path })), state: name };
	const written = yield* applyAssigns({ evaluator, running: entered, assigns: state.assigns, path: joinPath(path, 'assigns') }).pipe(Effect.mapError(toAgentFailed));
	if (state.type === 'final') {
		return { running: written, next: undefined };
	}
	const next = yield* targetOf({ evaluator, context: written.context, transitions: state.next, path: joinPath(path, 'next') }).pipe(Effect.mapError(toAgentFailed));
	return { running: written, next };
});

/**
 * Runs an agent's states from `start` to a final one, starting from
 * `context`, the agent's own as its last question left it (in CEL's form).
 * Gives the agent as it is in the final state it reached, which `state` names:
 * its context, for the final state's `action` to read and to be kept, and the
 * random state after everything it drew.
 */
export const advanceToFinalState = Effect.fnUntraced(function* ({
	agent,
	evaluator,
	random,
	actors,
	context,
}: {
	readonly agent: ValidAgent;
	readonly evaluator: CelEvaluator;
	readonly random: RandomState;
	readonly actors: ReadonlyArray<bigint>;
	readonly context: unknown;
}) {
	let running: RunningState = { state: 'start', context, random, actorCount: actors.length, actors, transitionsTaken: 0 };
	let next: string | undefined = 'start';
	while (next !== undefined) {
		const entered: { readonly running: RunningState; readonly next: string | undefined } = yield* enterState({ agent, evaluator, running, name: next });
		running = entered.running;
		next = entered.next;
	}
	return running;
});
