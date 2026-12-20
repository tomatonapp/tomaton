/**
 * An agent that was read and checked against the tomaton it is for, with
 * everything the check worked out along the way. Only a `ValidAgent` is ever
 * asked for an action, so nothing runs an agent nobody checked.
 */
import { Effect, type Schema } from 'effect';
import { type Cel, type CelDefinition, makeCel, makeCelDefinition } from '../cel/cel.ts';
import type { AgentDefinition } from '../definitions/agent.ts';
import { valueSchema } from '../types/value_schema.ts';
import { INT, ACTORS } from '../validator/rules/expressions.ts';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import type { AgentTypes } from './agent_types.ts';

export interface ValidAgent {
	readonly definition: AgentDefinition;
	/** The tomaton this agent is for. It was checked against this tomaton and is for no other. */
	readonly tomaton: ValidTomaton;
	readonly types: AgentTypes;
	/** CEL, told the struct types an agent can hold: the tomaton's info and action, and its own context. It is not the tomaton's `Cel`, so a value passes between the two as JSON. */
	readonly cel: Cel;
	/** The CEL definition of every expression of the agent: it reads `context`, `info`, `initialAction`, `actorIndex` and `actors`. */
	readonly celDefinition: CelDefinition;
	/** The schema that checks a value against the type of the agent's context. */
	readonly contextSchema: Schema.Codec<unknown>;
}

/**
 * Puts together what the rules check an agent with, which is also what it is
 * run with. What it gives is not known to be valid until `checkAgentRules`
 * has passed: only `readAgent` gives one out as checked.
 */
export const assembleAgent = Effect.fn(function* ({ tomaton, definition, types }: { readonly tomaton: ValidTomaton; readonly definition: AgentDefinition; readonly types: AgentTypes }) {
	// CEL is told every struct type before any expression is compiled.
	const cel = makeCel(types.structs);
	const celDefinition = makeCelDefinition({ cel, variables: { context: types.contextType, info: types.infoType, initialAction: types.actionType, actorIndex: INT, actors: ACTORS } });
	const contextSchema = yield* valueSchema({ defs: tomaton.definition.$defs, declared: definition.mainFunction.contextSchema });
	const agent: ValidAgent = { definition, tomaton, types, cel, celDefinition, contextSchema };
	return agent;
});
