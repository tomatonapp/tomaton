/**
 * Validates the definition of a tomaton, which is done once, before anybody
 * runs it.
 *
 * It goes over the definition in passes: its form, its types, each expression
 * by itself, and whether what each gives fits where it goes. The next is made
 * only when one finds nothing wrong, so that one mistake is not told again as
 * others that come of it.
 */
import { Effect } from 'effect';
import { makeBase, makeObjectClasses, makeTo } from '../cel/environment.ts';
import { ensureNoMistakes, failAt, type InvalidTomaton } from '../failure.ts';
import { type GivenDefinitionLimits, withDefaultLimits } from '../types/limits.ts';
import type { Implementations, TomatonDefinition } from '../types/tomaton_types.ts';
import { checkExpressions } from './expression_check.ts';
import { readDefinition } from './read_definition.ts';
import { checkReferences } from './reference_check.ts';
import { checkTypesFit } from './type_fit.ts';

/** Fills the place of the code of a function: CEL asks for it, and checking calls none. */
const placeholder = (): never => {
	throw new Error('checking an expression runs nothing');
};

const getPlaceholderFunctions = ({ functions }: TomatonDefinition): Implementations => Object.fromEntries(Object.keys(functions).map((name) => [name, placeholder]));

/** Checks that no function has the name of an input: a scope lists a name alone, and could not say which it means. A type has the name of neither, since it starts with a capital letter. */
const checkNamesApart = ({ input, functions }: TomatonDefinition): Effect.Effect<void, InvalidTomaton> =>
	ensureNoMistakes(Object.keys(functions)
		.filter((name) => Object.hasOwn(input.properties, name))
		.map((name) => failAt({ definitionPath: ['functions', name], message: 'is the name of an input too: give one of them another' })));

/**
 * Gives the definition with its type, since what is handed in may be any JSON.
 * Refuses one with something wrong in it, and says all that is. It needs no
 * code of the functions. A limit that is left out has its default.
 *
 * Every expression then lists all it uses, so a caller with rules of its own,
 * such as which states may read the input, checks them by the scopes alone.
 */
export const validateTomatonEffect: (_: { readonly definition: unknown; readonly limits?: GivenDefinitionLimits }) => Effect.Effect<TomatonDefinition, InvalidTomaton> = Effect.fn(function* ({ definition: given, limits: givenLimits }) {
	const limits = withDefaultLimits(givenLimits);
	const definition = yield* readDefinition({ given, limits });
	yield* checkNamesApart(definition);
	yield* checkReferences(definition);
	const classes = makeObjectClasses(definition);
	const base = yield* makeBase({ definition, limits: limits.expression, classes });
	const types = yield* checkExpressions({ definition, functions: getPlaceholderFunctions(definition), classes, base, to: makeTo(definition.states) });
	yield* checkTypesFit({ definition, types, base });
	return definition;
});
