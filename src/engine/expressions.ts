/**
 * Running one expression of a tomaton, in the CEL definition it was checked in,
 * which gives back what it compiled when the tomaton was read. Whatever fails
 * here is the tomaton's own mistake, reported at the expression's `path`.
 *
 * These are called for every assign of every state, so they are written
 * without a generator and without tracing.
 */
import { Effect } from 'effect';
import { type CelEvaluator, compileExpression, evaluateCompiled, evaluateCompiledImpure, celDefinitionWithImpureFunctions } from '../cel/cel.ts';
import type { RandomState } from '../cel/random.ts';
import { toTomatonFailed } from './failure.ts';

/** An expression to run: where, on which context, and where it is written in the tomaton. */
interface Run {
	readonly evaluator: CelEvaluator;
	/** The context as it is now, in CEL's form. */
	readonly context: unknown;
	readonly expression: string;
	readonly path: string;
}

/** What an expression gives, in CEL's form. It cannot call `shuffle` or `random`. */
export const evaluate = ({ evaluator, context, expression, path }: Run) =>
	compileExpression({ celDefinition: evaluator.celDefinition, expression }).pipe(
		Effect.flatMap((compiled) => evaluateCompiled({ compiled, values: { ...evaluator.values, context } })),
		Effect.mapError(toTomatonFailed(path)),
	);

/** What the value of an assign gives, in CEL's form, with the random state after it: the one kind of expression that may call `shuffle` and `random`. */
export const evaluateImpure = ({ evaluator, context, expression, path, random }: Run & { readonly random: RandomState }) =>
	compileExpression({ celDefinition: celDefinitionWithImpureFunctions(evaluator.celDefinition), expression }).pipe(
		Effect.flatMap((compiled) => evaluateCompiledImpure({ compiled, values: { ...evaluator.values, context }, random })),
		Effect.mapError(toTomatonFailed(path)),
	);

/** Whether a guard holds: it does only when it gives exactly true. */
export const isTrue = (run: Run) => evaluate(run).pipe(Effect.map((value) => value === true));
