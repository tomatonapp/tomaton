/**
 * How a data type is declared, and the `$defs` section that names types.
 *
 * Authors write types as a small subset of JSON Schema, chosen so that every
 * accepted declaration has exactly one CEL type. Any keyword outside it is
 * an error, except `description`. There is no `null`, no union, no map and
 * no type that contains itself. An object is always a struct, and every
 * field of a struct is required, so a value of a type has exactly one shape:
 * nothing in it is ever absent.
 */
import { Effect, Schema, SchemaIssue, SchemaParser } from 'effect';
import { NAME_PATTERN, Name, optional, specOnly } from './shared.ts';

/** Upper bounds an author's own limits may not exceed. */
export const LIMITS = {
	maxLength: 1_024,
	maxItems: 1_000,
	nesting: 16,
} as const;

const sizeUpTo = (maximum: number) => Schema.Int.check(Schema.isBetween({ minimum: 0, maximum }));
const description = Schema.optionalKey(Schema.String);

const string = Schema.Struct({
	type: Schema.Literal('string'),
	maxLength: Schema.optionalKey(sizeUpTo(LIMITS.maxLength)),
	enum: Schema.optionalKey(Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isUnique())),
	description,
}).annotate({ description: 'A string. Give `maxLength`, or `enum` (then `maxLength` is optional). CEL type: string.' });

const integer = Schema.Struct({
	type: Schema.Literal('integer'),
	minimum: Schema.optionalKey(Schema.Int),
	maximum: Schema.optionalKey(Schema.Int),
	description,
}).annotate({ description: 'A whole number. `minimum` and `maximum` are optional. CEL type: int.' });

const number = Schema.Struct({ type: Schema.Literal('number'), description }).annotate({ description: 'A number that may have a fraction. CEL type: double.' });

const boolean = Schema.Struct({ type: Schema.Literal('boolean'), description }).annotate({ description: 'True or false. CEL type: bool.' });

const ref = Schema.Struct({
	$ref: Schema.String.check(specOnly({ pattern: `^#/\\$defs/${NAME_PATTERN.slice(1)}` })),
	description,
}).annotate({
	description:
		"A reference to a type in the tomaton's `$defs`. The validator checks that the entry exists and that following references never leads back to the type being declared.",
});

/**
 * A type declaration, as TypeScript sees it: a JSON Schema, but only the
 * forms of `TypeForms`. It is called `CelSchema` because those are exactly
 * the schemas that convert to one CEL type. The two forms that hold other
 * declarations are written out, because a type that contains itself cannot be
 * inferred from its own schema; the compiler checks them against the schemas
 * in `TypeForms`.
 */
export type CelSchema =
	| typeof string.Type
	| typeof integer.Type
	| typeof number.Type
	| typeof boolean.Type
	| typeof ref.Type
	| { readonly type: 'array'; readonly items: CelSchema; readonly maxItems: number; readonly description?: string }
	| {
			readonly type: 'object';
			readonly properties: { readonly [field: string]: CelSchema };
			readonly required?: ReadonlyArray<string>;
			readonly additionalProperties: false;
			readonly description?: string;
	  };

/** A declaration inside another one. */
const Inner = Schema.suspend((): Schema.Codec<CelSchema> => CelSchema);

/** The forms a type declaration can take. Their descriptions are the spec's. */
export const TypeForms = {
	string,
	integer,
	number,
	boolean,
	array: Schema.Struct({
		type: Schema.Literal('array'),
		items: Inner,
		maxItems: sizeUpTo(LIMITS.maxItems),
		description,
	}).annotate({ description: 'A list, all items of one type. CEL type: list<T>.' }),
	struct: Schema.Struct({
		type: Schema.Literal('object'),
		properties: Schema.Record(Name, Inner),
		required: Schema.optionalKey(Schema.Array(Schema.String).check(Schema.isUnique())),
		additionalProperties: Schema.Literal(false),
		description,
	}).annotate({
		description:
			'A struct: a fixed set of named fields. `required` lists every one of them, so no field is ever absent. CEL type: a struct named after its `$defs` entry, or after where it is declared.',
	}),
	ref,
} as const;

const invalidValue = ({ message, input }: { readonly message: string; readonly input: unknown }) => new SchemaIssue.InvalidValue({ message }, input);

const NO_MAP = 'an object must be a struct, with "properties": there is no map type. Use a list, or a struct with one field for each key';

/** Which form a declaration is written in, judged by its `type` (or `$ref`) alone. Fails when it is none of them. */
const formOf = (input: unknown): Effect.Effect<keyof typeof TypeForms, SchemaIssue.Issue> => {
	if (typeof input !== 'object' || input === null || Array.isArray(input)) {
		return Effect.fail(invalidValue({ message: 'expected a schema object', input }));
	}
	if ('$ref' in input) {
		return Effect.succeed('ref');
	}
	const type = 'type' in input ? input.type : undefined;
	switch (type) {
		case 'string':
		case 'integer':
		case 'number':
		case 'boolean':
		case 'array':
			return Effect.succeed(type);
		case 'object':
			// Said here, in one sentence, because a map is what an author used to JSON Schema reaches for.
			return 'properties' in input ? Effect.succeed('struct') : Effect.fail(invalidValue({ message: NO_MAP, input }));
		default:
			return Effect.fail(new SchemaIssue.Pointer(['type'], invalidValue({ message: '"type" must be one of "string", "integer", "number", "boolean", "array", "object"', input })));
	}
};

/**
 * A place where a type is declared: a JSON Schema written in any one of the
 * forms, and nothing else JSON Schema allows. It is not written as a union
 * of the forms, because a union that fails reports what every form
 * disliked: it reads the declaration as the one form the author meant, so a
 * mistake is reported against that form only. In the spec it is a reference
 * to "a type".
 */
export const CelSchema: Schema.Codec<CelSchema> = Schema.declareConstructor<CelSchema>()(
	[],
	() => (input, _, options) => formOf(input).pipe(Effect.flatMap((form) => SchemaParser.decodeUnknownEffect(TypeForms[form])(input, options))),
	{ identifier: 'Type' },
);

export const $defs = optional({
	schema: Schema.Record(Name, CelSchema),
	description: 'Named types. A schema anywhere in the tomaton refers to one with { "$ref": "#/$defs/Name" }. A type may not contain itself, directly or through other types.',
});

/** A value of a declared type: JSON, but only what a `CelSchema` can describe and so what converts to a CEL value, so there is no null. It says what a value can be made of; whether it matches the type declared for it is the validator's job, which knows that type. */
export type CelCompatibleValue = string | number | boolean | ReadonlyArray<CelCompatibleValue> | { readonly [key: string]: CelCompatibleValue };

const InnerValue = Schema.suspend((): Schema.Codec<CelCompatibleValue> => CelCompatibleValue);

/** A key of an object value. `__proto__` is refused: written into a plain JavaScript object it would replace the object's prototype. */
const Key = Schema.String.check(Schema.makeFilter((key: string) => key !== '__proto__', { toJsonSchema: () => ({ not: { const: '__proto__' } }) }));

export const CelCompatibleValue: Schema.Codec<CelCompatibleValue> = Schema.Union([
	Schema.String,
	Schema.Finite,
	Schema.Boolean,
	Schema.Array(InnerValue),
	Schema.Record(Key, InnerValue),
]).annotate({
	identifier: 'Value',
	description: 'A JSON value without null: a string, a number, true or false, a list of values, or an object of values.',
	message: 'expected a string, a number, true or false, a list or an object; there is no null',
});

/** The value of a struct type, such as a tomaton's initial context: an object of such values. */
export const CelCompatibleObject = Schema.Record(Key, CelCompatibleValue);
