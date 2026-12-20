/** Checking one expression: it compiles in its CEL definition, and it produces the type its place needs. */
import { Effect } from 'effect';
import { BUILT_IN_FUNCTIONS } from '../../definitions/index.ts';
import { type CelDefinition, compileExpression, celDefinitionWithImpureFunctions, celDefinitionWith } from '../../cel/cel.ts';
import { invalid } from '../../invalid_reason.ts';
import { type Type, typeName } from '../../types/type.ts';

export const BOOL: Type = { kind: 'bool' };
export const INT: Type = { kind: 'int' };
export const STRING: Type = { kind: 'string' };
/** `actors` is the list of actor indices; `result` has the same type, one number for each actor. */
export const ACTORS: Type = { kind: 'list', items: INT };

/** The type an expression produces, or `undefined` when it does not compile. Used to ask CEL a question, so it never fails. */
export const typeIfCompiles = ({ celDefinition, expression }: { readonly celDefinition: CelDefinition; readonly expression: string }) =>
	compileExpression({ celDefinition, expression }).pipe(Effect.match({ onSuccess: (compiled) => compiled.type, onFailure: () => undefined }));

const IMPURE = Object.entries(BUILT_IN_FUNCTIONS)
	.filter(([, fn]) => !fn.pure)
	.map(([name]) => `"${name}"`);
const IMPURE_ONLY_IN_ASSIGNS = `${IMPURE.join(' and ')} give a different result each time, so they can only be called in the "value" of an assign`;

/**
 * Why an expression did not compile. A CEL definition without the impure
 * functions says of `shuffle` and `random` only that no such function
 * exists, which reads as if the author had misspelled it, so the reason is
 * taken from a CEL definition made from it that has them: when the
 * expression compiles there, calling one is all that is wrong with it, and
 * the reason says so.
 */
const reasonNotCompiled = ({ celDefinition, expression }: { readonly celDefinition: CelDefinition; readonly expression: string }) =>
	compileExpression({ celDefinition: celDefinitionWithImpureFunctions(celDefinition), expression }).pipe(Effect.match({ onSuccess: () => IMPURE_ONLY_IN_ASSIGNS, onFailure: ({ message }) => message }));

/** Compiles an expression. Fails at `path`, with the reason, when it does not compile. */
export const compile = ({ celDefinition, expression, path }: { readonly celDefinition: CelDefinition; readonly expression: string; readonly path: string }) =>
	compileExpression({ celDefinition, expression }).pipe(Effect.catch(() => reasonNotCompiled({ celDefinition, expression }).pipe(Effect.flatMap((message) => invalid({ path, message })))));

/** Checks that an expression compiles and produces `expected`. */
export const checkProduces = Effect.fn(function* ({ celDefinition, expression, path, expected }: { readonly celDefinition: CelDefinition; readonly expression: string; readonly path: string; readonly expected: Type }) {
	const actual = (yield* compile({ celDefinition, expression, path })).type;
	// Let CEL decide whether the value fits: both branches of `?:` must have
	// the same type. This also accepts `[]` for any list. A type cannot be
	// written in an expression, so the first branch is a variable invented
	// for this check and declared with the wanted type; nothing is evaluated.
	//
	// The invented variable must not hide one the expression can read, so one
	// `_` is added to `expected` until the name is free.
	let placeholder = 'expected';
	while (Object.hasOwn(celDefinition.variables, placeholder)) {
		placeholder += '_';
	}
	const fits = yield* typeIfCompiles({ celDefinition: celDefinitionWith({ celDefinition, variables: { [placeholder]: expected } }), expression: `true ? ${placeholder} : (${expression}\n)` });
	if (fits !== typeName(expected)) {
		return yield* invalid({ path, message: `must produce ${typeName(expected)}, but produces ${actual}` });
	}
});
