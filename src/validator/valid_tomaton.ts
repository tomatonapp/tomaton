/**
 * A tomaton that was read and checked, with everything the check worked out
 * along the way. The engine runs a `ValidTomaton` and nothing else, so it
 * cannot be handed a definition nobody checked, and nothing is worked out
 * twice.
 */
import { Effect } from 'effect';
import { type Cel, type CelDefinition, makeCel, makeCelDefinition, celDefinitionWith } from '../cel/cel.ts';
import type { Definition } from '../definitions/index.ts';
import type { TomatonTypes } from '../types/tomaton_types.ts';
import { type ValueSchemas, valueSchemasOf } from '../types/value_schema.ts';
import { INT, ACTORS, STRING } from './rules/expressions.ts';

/**
 * What an expression may read, for each place in a tomaton an expression can
 * be written. An expression is checked in the CEL definition of its place and later
 * run in the same one, so what it was checked against is what it gets.
 */
export interface TomatonCelDefinitions {
	/** The states of the init function, and the `activeActors` of a state that waits: the tomaton's data and its actors. */
	readonly init: CelDefinition;
	/** The assigns, `showView` and `next` of every state of the main function: what the init function reads, who sent the action, and the action. */
	readonly main: CelDefinition;
	/** A field of the view: the tomaton's data, its actors, who is looking, and the name of the state the tomaton is in. */
	readonly view: CelDefinition;
	/** A field of `info`: as the view, for the actor whose info it is. */
	readonly info: CelDefinition;
	/** The result: as the view, without who is looking, since it is the same for everyone. */
	readonly result: CelDefinition;
}

export interface ValidTomaton {
	readonly definition: Definition;
	readonly types: TomatonTypes;
	/** CEL, told the struct types of this tomaton. */
	readonly cel: Cel;
	readonly celDefinitions: TomatonCelDefinitions;
	/** The schemas that check a value against the type of the context, the view, the info and the action. */
	readonly schemas: ValueSchemas;
}

/** The CEL definition of each place in a tomaton. Each is made once and kept, so each remembers what it compiled. */
export const makeCelDefinitions = ({ cel, types }: { readonly cel: Cel; readonly types: TomatonTypes }): TomatonCelDefinitions => {
	const init = makeCelDefinition({ cel, variables: { context: types.contextType, actors: ACTORS } });
	return {
		init,
		main: celDefinitionWith({ celDefinition: init, variables: { actorIndex: INT, action: types.actionType } }),
		view: celDefinitionWith({ celDefinition: init, variables: { actorIndex: INT, state: STRING } }),
		info: celDefinitionWith({ celDefinition: init, variables: { actorIndex: INT, state: STRING } }),
		result: celDefinitionWith({ celDefinition: init, variables: { state: STRING } }),
	};
};

/**
 * Puts together what the rules check a tomaton with, which is also what the
 * engine runs it with. What it gives is not known to be valid until
 * `checkRules` has passed: only `readTomaton` gives one out as checked.
 */
export const assembleTomaton = Effect.fn(function* ({ definition, types }: { readonly definition: Definition; readonly types: TomatonTypes }) {
	// CEL is told every struct type before any expression is compiled.
	const cel = makeCel(types.structs);
	const tomaton: ValidTomaton = { definition, types, cel, celDefinitions: makeCelDefinitions({ cel, types }), schemas: yield* valueSchemasOf(definition) };
	return tomaton;
});
