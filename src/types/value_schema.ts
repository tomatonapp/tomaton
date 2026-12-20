import { Effect, type Schema, SchemaRepresentation } from 'effect';
import type { CelSchema, Definition } from '../definitions/index.ts';

/**
 * The schema for the values of one of a tomaton's types, built by Effect from
 * the type declaration itself: a `CelSchema` is a JSON Schema, and Effect
 * reads one. A `$ref` in it is looked up in `defs`. It checks everything the
 * declaration says about a value: its kind, its fields, and its limits
 * (`maxLength`, `enum`, `minimum`, `maximum`, `maxItems`).
 */
export const valueSchema = ({ defs, declared }: { readonly defs: Readonly<Record<string, CelSchema>> | undefined; readonly declared: CelSchema }) =>
	Effect.sync(() => SchemaRepresentation.fromJsonSchemaDocument({ dialect: 'draft-2020-12', schema: declared, definitions: defs ?? {} }) as Schema.Codec<unknown>);

/**
 * The value schemas of a tomaton, each built once. Building one costs about ten
 * times what checking a value with it does, so a tomaton that is run keeps them.
 */
export interface ValueSchemas {
	/** For the context: the initial context, and the context each time the tomaton stops. */
	readonly context: Schema.Codec<unknown>;
	/** For what one actor is shown. */
	readonly view: Schema.Codec<unknown>;
	/** For what one actor chooses its action from. */
	readonly info: Schema.Codec<unknown>;
	/** For the action an actor sends, and the initial action. */
	readonly action: Schema.Codec<unknown>;
}

/** Builds every value schema of a tomaton. The tomaton's type declarations must have been read already: a `$ref` that leads nowhere is a defect here. */
export const valueSchemasOf = Effect.fn(function* (definition: Definition) {
	const defs = definition.$defs;
	const main = definition.mainFunction;
	const schemas: ValueSchemas = {
		context: yield* valueSchema({ defs, declared: main.contextSchema }),
		view: yield* valueSchema({ defs, declared: main.viewSchema }),
		info: yield* valueSchema({ defs, declared: main.infoSchema }),
		action: yield* valueSchema({ defs, declared: definition.actionSchema }),
	};
	return schemas;
});
