/**
 * Everything that is checked against an agent's types and its tomaton: its
 * initial context, its states, and the action each final state gives.
 *
 * Every expression of an agent is compiled in the one CEL definition an agent
 * has (`valid_agent.ts`), so what it may read is the same everywhere. The
 * checks of assigns and of transitions are the tomaton's own
 * (`validator/rules/`).
 */
import { Effect } from 'effect';
import type { CelDefinition } from '../cel/cel.ts';
import { MAX_CONTEXT_BYTES } from '../definitions/index.ts';
import type { AgentDefinition } from '../definitions/agent.ts';
import { decode, invalid, joinPath } from '../invalid_reason.ts';
import type { StructType } from '../types/type.ts';
import { checkAssigns } from '../validator/rules/assigns.ts';
import { checkProduces } from '../validator/rules/expressions.ts';
import { checkNext, checkStateNames } from '../validator/rules/states.ts';
import { checkStoredSize } from '../validator/stored_size.ts';
import type { ValidAgent } from './valid_agent.ts';

type AgentStates = AgentDefinition['mainFunction']['states'];

/** Where the agent's states are written. */
const STATES_PATH = 'mainFunction.states';

/** Checks `initialContext` against `contextSchema`, and against the size a context may have. */
const checkInitialContext = Effect.fn(function* ({ contextSchema, definition }: Pick<ValidAgent, 'contextSchema' | 'definition'>) {
	const { initialContext } = definition.mainFunction;
	yield* decode({ schema: contextSchema, value: initialContext, path: 'mainFunction.initialContext' });
	yield* checkStoredSize({ value: initialContext, limit: MAX_CONTEXT_BYTES, path: 'mainFunction.initialContext', what: 'the context' });
});

/** Checks that an agent can come to an action at all: some state of it is final. */
const checkHasFinalState = ({ states }: { readonly states: AgentStates }) =>
	Object.values(states).some((state) => state.type === 'final')
		? Effect.void
		: invalid({ path: STATES_PATH, message: 'there must be a state with "type": "final": an agent has its action only when it reaches one' });

/** Checks one state: its assigns, then for a transient state where it goes, and for a final state the action it gives, which must be of the tomaton's action type. */
const checkState = Effect.fn(function* ({
	celDefinition,
	actionType,
	states,
	name,
}: {
	readonly celDefinition: CelDefinition;
	readonly actionType: StructType;
	readonly states: AgentStates;
	readonly name: string;
}) {
	const state = states[name];
	const path = joinPath(STATES_PATH, name);
	yield* checkAssigns({ celDefinition, assigns: state?.assigns, path: joinPath(path, 'assigns') });
	if (state?.type === 'transient') {
		yield* checkNext({ celDefinition, transitions: state.next, states, path: joinPath(path, 'next') });
	}
	if (state?.type === 'final') {
		yield* checkProduces({ celDefinition, expression: state.action, path: joinPath(path, 'action'), expected: actionType });
	}
});

/** Checks the states of an agent: their names, that one is final, and each state. */
const checkStates = Effect.fn(function* ({ celDefinition, types, definition }: Pick<ValidAgent, 'celDefinition' | 'types' | 'definition'>) {
	const { states } = definition.mainFunction;
	yield* checkStateNames({ states, path: STATES_PATH });
	yield* checkHasFinalState({ states });
	for (const name of Object.keys(states)) {
		yield* checkState({ celDefinition, actionType: types.actionType, states, name });
	}
});

/** Runs the rules in order on an agent that was put together with `assembleAgent`. The first one that finds the agent invalid stops the rest. */
export const checkAgentRules = Effect.fn(function* (agent: ValidAgent) {
	yield* checkInitialContext(agent);
	yield* checkStates(agent);
});
