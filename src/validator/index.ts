/** Checking a tomaton definition: what `spec/tomaton.schema.json` describes, including the rules under `x-tomaton` that a shape check cannot express. */
import { Effect } from 'effect';
import { Definition, MAX_TOMATON_BYTES } from '../definitions/index.ts';
import { decode, invalid } from '../invalid_reason.ts';
import { checkRules } from './rules/index.ts';
import { checkStoredSize } from './stored_size.ts';
import { readTypes } from '../types/tomaton_types.ts';
import { assembleTomaton } from './valid_tomaton.ts';

/**
 * How deeply the JSON of a definition may nest. No valid tomaton comes near it.
 * Reading a type declaration follows the types inside it, so JSON nested
 * thousands of levels deep is turned away before it is read at all.
 */
const MAX_JSON_DEPTH = 64;
const isDeeperThan = ({ value, levels }: { readonly value: unknown; readonly levels: number }): boolean =>
	typeof value === 'object' && value !== null && (levels === 0 || Object.values(value).some((inner) => isDeeperThan({ value: inner, levels: levels - 1 })));

/** Checks that the JSON of a definition is not nested too deeply to be read. */
export const checkDepth = (input: unknown) =>
	isDeeperThan({ value: input, levels: MAX_JSON_DEPTH }) ? invalid({ path: '', message: `a definition may be nested at most ${MAX_JSON_DEPTH} levels deep` }) : Effect.void;

const checkActorCounts = ({ min, max }: Definition['actors']) => (min > max ? invalid({ path: 'actors', message: '"min" must not be greater than "max"' }) : Effect.void);

/** Reads a tomaton definition, the JSON an author wrote, for running it. Succeeds with the tomaton as the engine takes it, or fails with `InvalidTomaton` at the first thing that makes the tomaton impossible to compile. */
export const readTomaton = Effect.fn('readTomaton')(function* (input: unknown) {
	yield* checkDepth(input);
	yield* checkStoredSize({ value: input, limit: MAX_TOMATON_BYTES, path: '', what: 'a tomaton definition' });
	const definition = yield* decode({ schema: Definition, value: input });
	yield* checkActorCounts(definition.actors);
	const types = yield* readTypes(definition);
	const tomaton = yield* assembleTomaton({ definition, types });
	yield* checkRules(tomaton);
	return tomaton;
});

/** Checks a tomaton definition. Succeeds with the definition, now typed, or fails with `InvalidTomaton`. */
export const validateTomaton = (input: unknown) => readTomaton(input).pipe(Effect.map((tomaton) => tomaton.definition));
