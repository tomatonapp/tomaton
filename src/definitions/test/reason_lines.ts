/**
 * What a schema says about a value, for the tests of the definitions.
 *
 * The definitions import nothing from the validator, and neither do their
 * tests: this reads the schema's own findings, with Effect's own wording
 * (an unknown key is "Expected no excess property" here; the validator
 * rewords it).
 */
import { Effect, Schema, SchemaIssue } from 'effect';

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1();

const lineOf = ({ path, message }: { readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined; readonly message: string }): string =>
	`${(path ?? []).map((part) => String(typeof part === 'object' ? part.key : part)).join('.')}: ${message}`;

/** Every reason `schema` gives against `value`, one `path: message` line each. Empty when the value is accepted. Unknown keys are refused, as the validator refuses them. */
export const reasonLinesOf = ({ schema, value }: { readonly schema: Schema.ConstraintDecoder<unknown>; readonly value: unknown }): ReadonlyArray<string> =>
	Effect.runSync(
		Schema.decodeUnknownEffect(schema, { onExcessProperty: 'error', errors: 'all' })(value).pipe(
			Effect.match({ onSuccess: () => [], onFailure: (error) => formatIssue(error.issue).issues.map(lineOf) }),
		),
	);

/** A case for `it.each`: what it shows, the value, and what the schema must say about it. */
export type Case = readonly [label: string, value: unknown, expected: ReadonlyArray<string>];
