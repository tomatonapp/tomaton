/** The types an agent's expressions are checked against: the info and the action of its tomaton, and a context of its own, whose declaration may refer to the tomaton's `$defs`. */
import { Effect } from 'effect';
import type { AgentDefinition } from '../definitions/agent.ts';
import { readActionType, requireStruct } from '../types/tomaton_types.ts';
import { makeTypeParser } from '../types/parser.ts';
import type { StructType } from '../types/type.ts';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';

/** What the type declarations an agent uses come to. */
export interface AgentTypes {
	/** Every struct type CEL must be told about, each after the structs its fields use. */
	readonly structs: ReadonlyArray<StructType>;
	/** The agent's own context. The tomaton's is not among the types, because an agent cannot read it, which leaves the name `Context` free for the agent's own. */
	readonly contextType: StructType;
	/** The tomaton's info. */
	readonly infoType: StructType;
	/** The tomaton's action. */
	readonly actionType: StructType;
}

/**
 * Reads the types of an agent with a parser of their own, made from the tomaton's
 * `$defs`. The action is read before the context, so that a context that
 * names the action's type in `$defs` holds the very same type. Only the
 * context can be wrong, since the tomaton was checked.
 */
export const readAgentTypes = Effect.fn(function* ({ tomaton, definition }: { readonly tomaton: ValidTomaton; readonly definition: AgentDefinition }) {
	const parser = yield* makeTypeParser(tomaton.definition.$defs);
	const infoType = yield* requireStruct({ parser, schema: tomaton.definition.mainFunction.infoSchema, path: 'mainFunction.infoSchema', name: 'Info', what: 'the info' });
	const actionType = yield* readActionType({ parser, actionSchema: tomaton.definition.actionSchema });
	const contextType = yield* requireStruct({ parser, schema: definition.mainFunction.contextSchema, path: 'mainFunction.contextSchema', name: 'Context', what: 'the context' });
	const types: AgentTypes = { structs: parser.structs, contextType, infoType, actionType };
	return types;
});
