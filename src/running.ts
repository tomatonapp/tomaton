/** What running a tomaton begins with, and how a failure in it is told. */
import { Effect, type Schema } from 'effect';
import { freeze } from 'immer';
import { reasonOf } from './cel/environment.ts';
import { type DefinitionPath, TomatonFailed, writeDefinitionPath } from './failure.ts';
import type { CelObject } from './types/cel_schema.ts';
import type { ValueCodecs } from './types/value_codecs.ts';

/** Values in CEL's form, by name. */
export type Values = Readonly<Record<string, unknown>>;

/** Tells that a value is not what its schema says: the context, the input, or what an extractor gives, whose place in the definition `path` is. The message has the place of each mistake in the value. */
export const failedIn = (path: string) => ({ message }: Schema.SchemaError): TomatonFailed => new TomatonFailed({ path, message });

/** Converts what a call is handed to CEL's form, and freezes it all through, so that a function that changes what it is handed fails and changes nothing. What the caller holds is another object, and stays as it was. */
export const decodeContextAndInput = Effect.fn(function* ({ codecs, context, input }: { readonly codecs: ValueCodecs; readonly context: CelObject; readonly input: CelObject }) {
	const values = yield* codecs.input.decode(input).pipe(Effect.mapError(failedIn('input')));
	const ctx = yield* codecs.context.decode(context).pipe(Effect.mapError(failedIn('context')));
	return { input: freeze(values, true), ctx: freeze(ctx, true) };
});

/** Runs what may throw, and fails with the place in the definition that it is of. */
export const runAt = <Value>({ definitionPath, run }: { readonly definitionPath: DefinitionPath; readonly run: () => Value }): Effect.Effect<Value, TomatonFailed> =>
	Effect.try({
		try: run,
		catch: (error) => new TomatonFailed({ path: writeDefinitionPath(definitionPath), message: reasonOf(error) }),
	});
