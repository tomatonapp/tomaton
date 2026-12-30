/** Extracting from a tomaton: values are read out of a context, which stays as it is. */
import { Effect } from 'effect';
import { entryOf } from './cel/environment.ts';
import { TomatonFailed, writeDefinitionPath } from './failure.ts';
import { decodeContextAndInput, failedIn, runAt, type Values } from './running.ts';
import type { CelObject, CelValue } from './types/cel_schema.ts';
import type { RunnableExpression, Tomaton } from './types/tomaton_types.ts';
import type { ValueEncoder } from './types/value_codecs.ts';

interface NamedExtractor {
	readonly name: string;
	readonly extractor: RunnableExpression;
	readonly encode: ValueEncoder;
}

/** Finds an extractor by the name its caller gives, which may be any text. */
const findExtractor = Effect.fn(function* ({ tomaton: { codecs, extractors }, name }: { readonly tomaton: Tomaton; readonly name: string }): Effect.fn.Return<NamedExtractor, TomatonFailed> {
	const extractor = entryOf({ entries: extractors, name });
	const encode = entryOf({ entries: codecs.extracted, name });
	if (extractor === undefined || encode === undefined) {
		return yield* new TomatonFailed({ path: 'extractors', message: `there is no extractor "${name}"` });
	}
	return { name, extractor, encode };
});

/** Gives the value of one extractor as JSON, under its name. */
const runExtractor = Effect.fn(function* ({ named: { name, extractor, encode }, values }: { readonly named: NamedExtractor; readonly values: Values }) {
	const definitionPath = ['extractors', name];
	const value = yield* runAt({ definitionPath, run: () => extractor.run(values) });
	const encoded = yield* encode(value).pipe(Effect.mapError(failedIn(writeDefinitionPath(definitionPath))));
	return [name, encoded] as const;
});

/**
 * Works out the named extractors on `context`, and gives the value of each under
 * its name. Changes nothing. `input` is whole, with every field that is declared,
 * as `proceed` takes it.
 */
export const extractEffect: <const Name extends string>(_: {
	readonly tomaton: Tomaton;
	readonly context: CelObject;
	readonly input: CelObject;
	readonly extractors: ReadonlyArray<Name>;
}) => Effect.Effect<{ readonly [Extracted in Name]: CelValue }, TomatonFailed> = Effect.fn(function* <const Name extends string>({ tomaton, context, input: given, extractors: names }: { readonly tomaton: Tomaton; readonly context: CelObject; readonly input: CelObject; readonly extractors: ReadonlyArray<Name> }) {
	const namedExtractors = yield* Effect.forEach(names, (name) => findExtractor({ tomaton, name }));
	const { input, ctx } = yield* decodeContextAndInput({ codecs: tomaton.codecs, context, input: given });
	const values = { ...input, ctx };
	const extracted = yield* Effect.forEach(namedExtractors, (named) => runExtractor({ named, values }));
	return Object.fromEntries(extracted) as { readonly [Extracted in Name]: CelValue };
});
