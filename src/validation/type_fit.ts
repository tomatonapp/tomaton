/** Whether what an expression gives fits where it goes. */
import type { Environment } from '@marcbachmann/cel-js';
import type { Effect } from 'effect';
import { celTypeOf, CONTEXT_TYPE, STATE_NAME_TYPE, TO_TYPE } from '../cel/environment.ts';
import { failAt, type InvalidTomaton, ensureNoMistakes, type DefinitionPath } from '../failure.ts';
import type { Expression, State, TomatonDefinition } from '../types/tomaton_types.ts';
import type { ExpressionTypes } from './expression_check.ts';

const WANTED = '_wanted';
const GIVEN = '_given';

/** Whether a value of the type `given` can be where `wanted` must be. The same type can. Of two that differ CEL decides, by giving both branches of `?:` one type: it knows that `[]` is a list of anything. That type is `dyn` when either is. */
export const fits = ({ given, wanted, base }: { readonly given: string; readonly wanted: string; readonly base: Environment }): boolean => {
	if (given === wanted) {
		return true;
	}
	const both = base.clone().registerVariable(WANTED, wanted).registerVariable(GIVEN, given);
	return both.parse(`true ? ${WANTED} : ${GIVEN}`).check().type === wanted;
};

/** Our own types, as a mistake tells them. */
const OUR_TYPES_IN_WORDS: Readonly<Record<string, string>> = { [CONTEXT_TYPE]: 'the whole context', [TO_TYPE]: '"to" itself', [STATE_NAME_TYPE]: 'a state name' };
const inWords = (type: string): string => OUR_TYPES_IN_WORDS[type] ?? type;

interface Fit {
	/** Where the expression is that gives it. */
	readonly definitionPath: DefinitionPath;
	readonly given: string;
	readonly wanted: string;
}

/** The type of an expression that was checked, as each is before. */
const typeOf = ({ types, expression }: { readonly types: ExpressionTypes; readonly expression: Expression }): string => {
	const type = types.get(expression);
	if (type === undefined) {
		throw new Error(`"${expression.expression}" was not checked`);
	}
	return type;
};

const fitsOfState = ({ name, state: { assigns, next }, types }: { readonly name: string; readonly state: State; readonly types: ExpressionTypes }): ReadonlyArray<Fit> => [
	...assigns.map(({ path, value }, index) => ({ definitionPath: ['states', name, 'assigns', index, 'value'], given: typeOf({ types, expression: value }), wanted: typeOf({ types, expression: path }) })),
	{ definitionPath: ['states', name, 'next'], given: typeOf({ types, expression: next }), wanted: STATE_NAME_TYPE },
];

/** Checks that each expression gives what its place needs: a value the type of its path, a `next` a state's name, and an extractor what it `returns`. */
export const checkTypesFit = ({ definition: { states, extractors }, types, base }: { readonly definition: TomatonDefinition; readonly types: ExpressionTypes; readonly base: Environment }): Effect.Effect<void, InvalidTomaton> => {
	const all: ReadonlyArray<Fit> = [
		...Object.entries(states).flatMap(([name, state]) => fitsOfState({ name, state, types })),
		...Object.entries(extractors).map(([name, extractor]) => ({ definitionPath: ['extractors', name], given: typeOf({ types, expression: extractor }), wanted: celTypeOf(extractor.returns) })),
	];
	return ensureNoMistakes(all
		.filter(({ given, wanted }) => !fits({ given, wanted, base }))
		.map(({ definitionPath, given, wanted }) => failAt({ definitionPath, message: `must give ${inWords(wanted)}, but gives ${inWords(given)}` })));
};
