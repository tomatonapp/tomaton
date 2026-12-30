/** A small definition for the tests of one part of making a tomaton: a pile of stones that actors take from. */
import { Effect } from 'effect';
import { makeBase, makeObjectClasses, makeTo, type Making } from '../cel/environment.ts';
import type { CelObjectSchema, CelValueSchema } from '../types/cel_schema.ts';
import { DEFAULT_DEFINITION_LIMITS, type ExpressionLimits } from '../types/limits.ts';
import type { Expression, Implementations, TomatonDefinition } from '../types/tomaton_types.ts';

export const objectOf = (properties: Readonly<Record<string, CelValueSchema>>): CelObjectSchema => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

export const as = (expression: string, ...scope: ReadonlyArray<string>): Expression => ({ expression, scope });

const integer = { type: 'integer' } as const;

const DEFINITION: TomatonDefinition = {
	$defs: { Stone: objectOf({ weight: integer }) },
	context: objectOf({ stones: integer, taken: { type: 'array', items: integer }, last: { $ref: '#/$defs/Stone' } }),
	input: objectOf({ actorIndex: integer, count: integer }),
	functions: { twice: { parameters: [integer], returns: integer } },
	states: { start: { assigns: [], next: as('to.final', 'to') } },
	extractors: {},
};

/** What a part is handed, with this changed in the definition. */
export const makingOf = ({ changed = {}, functions = { twice: (count: bigint) => count * 2n }, limits = DEFAULT_DEFINITION_LIMITS.expression }: { readonly changed?: Partial<TomatonDefinition>; readonly functions?: Implementations; readonly limits?: ExpressionLimits } = {}): Making => {
	const definition = { ...DEFINITION, ...changed };
	const classes = makeObjectClasses(definition);
	return { definition, functions, classes, base: Effect.runSync(makeBase({ definition, limits, classes })), to: makeTo(definition.states) };
};
