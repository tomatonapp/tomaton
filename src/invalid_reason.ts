/**
 * Why a tomaton definition is invalid. An error stops the check where it is
 * found: the Effect fails with `InvalidTomaton`, and nothing carries on with a
 * half-read tomaton.
 */
import { Effect, Schema, SchemaIssue } from 'effect';

/** One reason a tomaton definition is invalid. `path` says where in the JSON it is, for example `mainFunction.states.vote.next.0.guard`. */
export const InvalidReason = Schema.Struct({ path: Schema.String, message: Schema.String });
export type InvalidReason = typeof InvalidReason.Type;

/** A tomaton definition that failed a check. It holds one reason, except when a schema refused a value: a schema says everything wrong with that value at once. */
export class InvalidTomaton extends Schema.TaggedError<InvalidTomaton>()('InvalidTomaton', { reasons: Schema.Array(InvalidReason) }) {}

/** Stops the check: the tomaton is invalid, for this reason. */
export const invalid = (reason: InvalidReason): Effect.Effect<never, InvalidTomaton> => Effect.fail(new InvalidTomaton({ reasons: [reason] }));

/** Joins the parts of a path in the tomaton's JSON with dots: `joinPath('states', 'vote')` is `states.vote`. An empty part is left out. */
export const joinPath = (...parts: ReadonlyArray<string | number>): string => parts.filter((part) => part !== '').join('.');

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1();

/** How a schema says a value has a key it should not have. The second wording is what a struct with no fields at all says of any key. */
const UNKNOWN_KEY = new Set(['Expected no excess property', 'Expected never']);

/** What a schema found wrong with a value, as reasons under `path`. */
export const reasonsOf = ({ issue, path = '' }: { readonly issue: SchemaIssue.Issue; readonly path?: string }): Array<InvalidReason> =>
	formatIssue(issue).issues.map((found) => {
		const keys = (found.path ?? []).map((part) => String(typeof part === 'object' ? part.key : part));
		return { path: joinPath(path, ...keys), message: UNKNOWN_KEY.has(found.message) ? 'unknown key' : found.message };
	});

/** Decodes a value with a schema. Fails with everything the schema finds wrong with it, as reasons under `path`. */
export const decode = <S extends Schema.ConstraintDecoder<unknown>>({
	schema,
	value,
	path = '',
}: {
	readonly schema: S;
	readonly value: unknown;
	readonly path?: string;
}): Effect.Effect<S['Type'], InvalidTomaton> =>
	Schema.decodeUnknownEffect(schema, { onExcessProperty: 'error', errors: 'all' })(value).pipe(
		Effect.mapError((error) => new InvalidTomaton({ reasons: reasonsOf({ issue: error.issue, path }) })),
	);
