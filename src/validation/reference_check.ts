/** Checks that each `$ref` of a definition leads to a type there is, for which CEL has no clear word. */
import type { Effect } from 'effect';
import { type DefinitionPath, ensureNoMistakes, failAt, type InvalidTomaton } from '../failure.ts';
import { type CelObjectSchema, type FunctionValueSchema, typeUsedBy } from '../types/cel_schema.ts';
import type { TomatonDefinition } from '../types/tomaton_types.ts';

/** A schema and where it is. */
interface PlacedSchema {
	readonly schema: FunctionValueSchema;
	readonly definitionPath: DefinitionPath;
}

const fieldsOf = ({ object, definitionPath }: { readonly object: CelObjectSchema; readonly definitionPath: DefinitionPath }): ReadonlyArray<PlacedSchema> =>
	Object.entries(object.properties).map(([field, schema]) => ({ schema, definitionPath: [...definitionPath, 'properties', field] }));

/** Every schema of a definition that may hold a `$ref`. */
const schemasOf = ({ $defs, context, input, functions, extractors }: TomatonDefinition): ReadonlyArray<PlacedSchema> => [
	...Object.entries($defs).flatMap(([name, object]) => fieldsOf({ object, definitionPath: ['$defs', name] })),
	...fieldsOf({ object: context, definitionPath: ['context'] }),
	...fieldsOf({ object: input, definitionPath: ['input'] }),
	...Object.entries(functions).flatMap(([name, { parameters, returns }]) => [
		...parameters.map((schema, index) => ({ schema, definitionPath: ['functions', name, 'parameters', index] })),
		{ schema: returns, definitionPath: ['functions', name, 'returns'] },
	]),
	...Object.entries(extractors).map(([name, { returns }]) => ({ schema: returns, definitionPath: ['extractors', name, 'returns'] })),
];

export const checkReferences = (definition: TomatonDefinition): Effect.Effect<void, InvalidTomaton> =>
	ensureNoMistakes(schemasOf(definition).flatMap(({ schema, definitionPath }) => {
		const name = typeUsedBy(schema);
		return name === undefined || Object.hasOwn(definition.$defs, name) ? [] : [failAt({ definitionPath, message: `there is no type "${name}" in "$defs"` })];
	}));
