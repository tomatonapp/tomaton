/** A struct worked out field by field, each field by its own expression: the view of one actor, or the info of one. */
import { Effect, type Schema } from 'effect';
import type { CelEvaluator } from '../cel/cel.ts';
import { fromCel } from '../cel/convert.ts';
import { decode, joinPath } from '../invalid_reason.ts';
import type { StructType, Type } from '../types/type.ts';
import { evaluate } from './expressions.ts';
import { failTomaton } from './failure.ts';

/** Which part of the main function is worked out: `view` or `info`, whose type is `viewSchema` or `infoSchema`. */
export type FieldsKey = 'view' | 'info';

/** One field: its expression run, and what it gives as JSON. */
const fieldOf = ({ evaluator, context, expression, type, path }: { readonly evaluator: CelEvaluator; readonly context: unknown; readonly expression: string; readonly type: Type; readonly path: string }) =>
	evaluate({ evaluator, context, expression, path }).pipe(Effect.flatMap((value) => fromCel({ value, type }).pipe(Effect.catch(({ message }) => failTomaton({ path, message })))));

/**
 * Every field of `structType`, each worked out by its expression in
 * `expressions`, checked against `schema` before it is given out, limits
 * included, so what a frontend or an agent receives is what its types say. If
 * any field fails, or the whole does not fit, nothing is given: one with a
 * hole in it could be showing less than the tomaton means to, or more.
 */
export const structOfExpressions = Effect.fnUntraced(function* ({
	evaluator,
	context,
	expressions,
	structType,
	schema,
	key,
}: {
	readonly evaluator: CelEvaluator;
	readonly context: unknown;
	readonly expressions: Readonly<Record<string, string>>;
	readonly structType: StructType;
	readonly schema: Schema.Codec<unknown>;
	readonly key: FieldsKey;
}) {
	const struct: Record<string, unknown> = {};
	for (const [field, type] of Object.entries(structType.fields)) {
		// The validator has seen that the expressions give every field the type declares.
		struct[field] = yield* fieldOf({ evaluator, context, expression: expressions[field] ?? '', type, path: joinPath('mainFunction', key, field) });
	}
	const path = joinPath('mainFunction', key);
	yield* decode({ schema, value: struct, path }).pipe(
		Effect.catch(({ reasons }) => failTomaton({ path: reasons[0]?.path ?? path, message: `does not fit "${key}Schema": ${reasons.map((reason) => reason.message).join('; ')}` })),
	);
	return struct as Readonly<Record<string, unknown>>;
});
