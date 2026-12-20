/**
 * The pieces every section of a tomaton definition is written with: a name, a
 * CEL expression, and how a key gets its description in the spec.
 */
import { Effect, Schema, SchemaIssue, SchemaParser } from 'effect';

/** The schema of a key, and what the spec says about that key. */
interface Described<S extends Schema.Top> {
	readonly schema: S;
	readonly description: string;
}

/** A key that must be given, with what the spec says about it. */
export const required = <S extends Schema.Top>({ schema, description }: Described<S>) => schema.annotateKey({ description });
/** A key that may be left out, with what the spec says about it. */
export const optional = <S extends Schema.Top>({ schema, description }: Described<S>) => Schema.optionalKey(schema).annotateKey({ description });

const invalidValue = ({ message, input }: { readonly message: string; readonly input: unknown }) => new SchemaIssue.InvalidValue({ message }, input);

/** A schema for each form a value can be written in, by the `type` that picks it. */
type FormsByType = Readonly<Record<string, Schema.ConstraintDecoder<unknown>>>;

/** The form a value is written in, judged by its `type` alone. Fails when its `type` names none of `forms`. */
const formOf = <const Forms extends FormsByType>({ forms, input }: { readonly forms: Forms; readonly input: unknown }): Effect.Effect<Forms[keyof Forms], SchemaIssue.Issue> => {
	if (typeof input !== 'object' || input === null || Array.isArray(input)) {
		return Effect.fail(invalidValue({ message: 'expected an object with "type"', input }));
	}
	const type: unknown = 'type' in input ? input.type : undefined;
	if (typeof type === 'string' && Object.hasOwn(forms, type)) {
		return Effect.succeed(forms[type as keyof Forms]);
	}
	const names = Object.keys(forms).map((name) => `"${name}"`);
	return Effect.fail(new SchemaIssue.Pointer(['type'], invalidValue({ message: `"type" must be one of ${names.join(', ')}`, input })));
};

/**
 * A value written in one of `forms`, where its `type` says which. It is not
 * written as a union, because a union that fails reports what every form
 * disliked: this reads the value as the one form its `type` names, so a
 * mistake is reported against that form only. In TypeScript the result is
 * still the union of the forms, and the spec describes it as any of `forms`,
 * under the name `identifier`.
 */
export const oneForm = <const Forms extends FormsByType>({ identifier, forms }: { readonly identifier: string; readonly forms: Forms }): Schema.Codec<Forms[keyof Forms]['Type']> =>
	Schema.declareConstructor<Forms[keyof Forms]['Type']>()(
		[],
		() => (input, _, options) => formOf({ forms, input }).pipe(Effect.flatMap((form) => SchemaParser.decodeUnknownEffect(form)(input, options))),
		{ identifier },
	);

/** Adds something to the spec that the validator checks itself, not the schema. It never fails; it only makes the generated JSON Schema say `fragment` at this place. */
export const specOnly = (fragment: Record<string, unknown>) => Schema.makeFilter<unknown>(() => true, { toJsonSchema: () => fragment });

/** What a name an author chooses looks like. */
export const NAME_PATTERN = '^[A-Za-z_][A-Za-z0-9_]*$';

/** A name as the spec shows it. The validator checks names itself, so it can say what kind of name is wrong. */
export const Name = Schema.String.check(specOnly({ pattern: NAME_PATTERN }));

/** Longest expression an author may write. */
export const MAX_EXPRESSION_LENGTH = 2_000;

export const Cel = Schema.String.check(Schema.isBetweenLength(1, MAX_EXPRESSION_LENGTH), specOnly({ format: 'cel' })).annotate({
	identifier: 'Cel',
	description:
		'A CEL expression, written as a string. Every place in a tomaton that holds an expression refers to this definition, and it carries the format name `cel` so a tool can tell those strings from ordinary text. A JSON Schema validator ignores a format it does not know; one that is given a CEL parser under the name `cel` also checks the syntax. What the expression may read and which type it must produce depend on where it is written, so that part is checked by the validator.',
});
