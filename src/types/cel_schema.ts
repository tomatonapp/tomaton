/**
 * The values CEL reads and writes, and the JSON Schemas that describe them: a
 * `CelValueSchema` describes a `CelValue`, and a `CelObjectSchema` a `CelObject`.
 *
 * A `CelValueSchema` cannot be a raw object, because in CEL every object needs
 * to be declared as a type: it refers to one of `$defs` instead.
 */
import { Effect, Schema, SchemaIssue, SchemaParser, SchemaTransformation } from 'effect';
import type { DefinitionLimits } from './limits.ts';
import { type Name, recordByName } from './name.ts';
import { isWrittenAs } from './pattern.ts';

// ---- The values

/** A value of a declared type, as JSON: there is no null. */
export type CelValue = string | number | boolean | ReadonlyArray<CelValue> | CelObject;

export interface CelObject {
	readonly [field: string]: CelValue;
}

// ---- The schemas that describe them

/** What a type or an object is, for people, of so many characters at most: nothing else is checked by it. */
export const makeDescription = ({ length }: DefinitionLimits['description']) => Schema.String.check(Schema.isMaxLength(length, { message: `a description must have ${length} characters or fewer` }));
export type Description = ReturnType<typeof makeDescription>;

/** Points to an object of `$defs`, by its name. */
const makeReference = (description: Description) => Schema.Struct({
	$ref: Schema.String.check(isWrittenAs({ pattern: /^#\/\$defs\/[A-Z][A-Za-z0-9_]+$/, message: 'must be "#/$defs/" and the name of an object there' })),
	description: Schema.optionalKey(description),
}).annotate({ description: 'An object of `$defs`, by its name: `{ "$ref": "#/$defs/Card" }`.' });
export type CelObjectSchemaReference = ReturnType<typeof makeReference>['Type'];

/** The name of the object a reference points to. */
export const referredBy = ({ $ref }: CelObjectSchemaReference): string => $ref.slice('#/$defs/'.length);

/** The least and the greatest that a number may be, each of which may be left out. */
export interface Range {
	readonly minimum?: number;
	readonly maximum?: number;
}

/** Refuses a range that no number is in. */
const hasNumbers = Schema.makeFilter(({ minimum = -Infinity, maximum = Infinity }: Range) => (minimum <= maximum ? [] : [{ path: ['maximum'], issue: 'must not be less than "minimum"' }]));

const Size = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** The texts that a text may be one of. */
const Words = Schema.Array(Schema.String).check(Schema.isMinLength(1), Schema.isUnique());

/** The forms of a type that is no object and holds no other. */
const makePlainForms = (description: Description) => {
	const described = { description: Schema.optionalKey(description) };
	return {
		integer: Schema.Struct({ type: Schema.Literal('integer'), ...described, minimum: Schema.optionalKey(Schema.Int), maximum: Schema.optionalKey(Schema.Int) })
			.annotate({ description: 'A whole number, `int` in CEL: from -(2^53 - 1) to 2^53 - 1, or within the limits given.' })
			.check(hasNumbers),
		number: Schema.Struct({ type: Schema.Literal('number'), ...described, minimum: Schema.optionalKey(Schema.Finite), maximum: Schema.optionalKey(Schema.Finite) })
			.annotate({ description: 'A number, `double` in CEL. CEL calculates with an `int` only once one of the two is converted.' })
			.check(hasNumbers),
		boolean: Schema.Struct({ type: Schema.Literal('boolean'), ...described }).annotate({ description: 'True or false, `bool` in CEL.' }),
		string: Schema.Struct({ type: Schema.Literal('string'), ...described, maxLength: Schema.optionalKey(Size), enum: Schema.optionalKey(Words) }).annotate({ description: 'A text, `string` in CEL, which knows nothing of its limits. `maxLength` counts its characters as `size` does in CEL, and `enum` lists the texts it may be.' }),
	};
};
type PlainForms = ReturnType<typeof makePlainForms>;

/** Describes a `CelValue`, as a JSON Schema: a field of an object, an argument, or what a function or an extractor gives. Only the forms that have exactly one CEL type. Written out for the array, since TypeScript cannot infer a type that contains itself. */
export type CelValueSchema =
	| CelObjectSchemaReference
	| PlainForms['integer']['Type']
	| PlainForms['number']['Type']
	| PlainForms['boolean']['Type']
	| PlainForms['string']['Type']
	| { readonly type: 'array'; readonly items: CelValueSchema; readonly maxItems?: number; readonly description?: string };

/** The forms a type is written in, by its `type`; the items of a list are of the type `value`. */
const makeForms = ({ description, value }: { readonly description: Description; readonly value: () => Schema.Codec<CelValueSchema> }) => ({
	...makePlainForms(description),
	array: Schema.Struct({
		type: Schema.Literal('array'),
		description: Schema.optionalKey(description),
		items: Schema.suspend(value),
		maxItems: Schema.optionalKey(Size),
	}).annotate({ description: 'A list whose items are all of one type, `list<…>` in CEL.' }),
});

/** Every form a type is written in: a reference to an object, or one that has a `type`. */
interface FormsOfType {
	readonly reference: Schema.Codec<CelObjectSchemaReference>;
	readonly forms: Readonly<Record<string, Schema.Codec<CelValueSchema>>>;
}

const isRecord = (input: unknown): input is Readonly<Record<string, unknown>> => typeof input === 'object' && input !== null && !Array.isArray(input);

const refused = ({ message, input }: { readonly message: string; readonly input: unknown }): SchemaIssue.Issue => new SchemaIssue.InvalidValue({ message }, input);

/** The form a schema is written in, by its `$ref` or its `type` alone. */
const formOf = ({ input, reference, forms }: FormsOfType & { readonly input: unknown }): Effect.Effect<Schema.Codec<CelValueSchema>, SchemaIssue.Issue> => {
	if (!isRecord(input)) {
		return Effect.fail(refused({ message: 'must be a JSON Schema, such as { "type": "integer" }', input }));
	}
	if ('$ref' in input) {
		return Effect.succeed(reference);
	}
	const { type } = input;
	if (type === 'object') {
		return Effect.fail(refused({ message: 'an object must be declared in "$defs" and referred to by "$ref", since CEL knows it by its name', input }));
	}
	const form = typeof type === 'string' && Object.hasOwn(forms, type) ? forms[type] : undefined;
	if (form !== undefined) {
		return Effect.succeed(form);
	}
	return Effect.fail(refused({ message: `must have a "$ref", or a "type" that is one of ${Object.keys(forms).join(', ')}`, input }));
};

/** What a schema that code of ours reads looks like, for the spec, which cannot see into code: any of `forms`. */
const describedAs = <Value>({ forms, identifier, description }: { readonly forms: ReadonlyArray<Schema.Codec<Value>>; readonly identifier: string; readonly description: string }) => ({
	toCodecJson: () => Schema.link<Value>()(Schema.Union(forms).annotate({ identifier, description }), SchemaTransformation.passthrough()),
});

/** The schema of a `CelValueSchema`. No union of the forms, since one that fails says what every form dislikes: a mistake is told against the form that was meant. */
export const makeCelValueSchema = (description: Description): Schema.Codec<CelValueSchema> => {
	const reference = makeReference(description);
	const forms = makeForms({ description, value: () => value });
	const value: Schema.Codec<CelValueSchema> = Schema.declareConstructor<CelValueSchema>()(
		[],
		() => (input, _, options) => formOf({ input, reference, forms }).pipe(Effect.flatMap((form) => SchemaParser.decodeUnknownEffect(form)(input, options))),
		describedAs<CelValueSchema>({ forms: [reference, ...Object.values(forms)], identifier: 'CelValueSchema', description: 'A type, as a JSON Schema: only the forms that have exactly one CEL type. An object is a `$ref`, since CEL knows one by its name. It may have limits, `minimum`, `maximum`, `maxLength`, `enum` and `maxItems`, which hold for a value that is handed in or given out, and not for what an assign writes on the way.' }),
	);
	return value;
};

/** What an object is made of: how its fields are named, the type of each, and what may be said of it. */
interface ObjectParts {
	readonly name: Name;
	readonly value: Schema.Codec<CelValueSchema>;
	readonly description: Description;
}

const makeObjectSchema = ({ name, value, description }: ObjectParts) => Schema.Struct({
	type: Schema.Literal('object'),
	description: Schema.optionalKey(description),
	properties: recordByName({ name, value }),
	required: Schema.Array(Schema.String).annotate({ description: 'Every field, since none is optional, in the order of `properties`. An object is built with its fields in this order.' }),
	additionalProperties: Schema.Literal(false),
}).annotate({ description: 'An object with fixed fields, as a JSON Schema.' });

/** What is wrong in `required`, which lists every field, and nothing else, in the order of `properties`. An array keeps its order wherever it is stored, as the keys of an object may not, so the order an object is built in is read from here. */
const mistakesInRequired = ({ properties, required }: ReturnType<typeof makeObjectSchema>['Type']) => {
	const leftOut = Object.keys(properties).filter((field) => !required.includes(field));
	const unknown = required.filter((field) => !Object.hasOwn(properties, field));
	const isInOrder = required.join() === Object.keys(properties).join();
	const mistakes = [
		...leftOut.map((field) => `must list every field, and "${field}" is left out: no field is optional`),
		...unknown.map((field) => `lists "${field}", which is not in "properties"`),
	];
	return (mistakes.length === 0 && !isInOrder ? ['must list each field once, in the order of "properties"'] : mistakes).map((issue) => ({ path: ['required'], issue }));
};

/** Describes a `CelObject`, as a JSON Schema: an object with fixed fields, each under a `name`. */
export const makeCelObjectSchema = (parts: ObjectParts) => makeObjectSchema(parts).check(Schema.makeFilter(mistakesInRequired)).annotate({ identifier: 'CelObjectSchema' });
export type CelObjectSchema = ReturnType<typeof makeCelObjectSchema>['Type'];

// ---- What a function takes and gives

export const AnySchema = Schema.Struct({ type: Schema.Literal('any'), name: Schema.String.check(isWrittenAs({ pattern: /^[A-Z]$/, message: 'must be one capital letter' })) })
	.annotate({ description: 'Any type, by a name of one capital letter, as CEL writes it: the same name is the same type everywhere in a signature.' });
export type AnySchema = typeof AnySchema.Type;

const listOfAny = Schema.Struct({ type: Schema.Literal('array'), items: AnySchema }).annotate({ description: 'A list of any type.' });

/** Describes an argument of a function, or what the function gives: a `CelValueSchema`, any type, or a list of any type. */
export type FunctionValueSchema = CelValueSchema | AnySchema | typeof listOfAny.Type;

/** The name of the any type a schema holds, or `undefined`. */
export const anyNameOf = (schema: FunctionValueSchema): string | undefined => {
	const held = 'type' in schema && schema.type === 'array' ? schema.items : schema;
	return 'type' in held && held.type === 'any' ? held.name : undefined;
};

/** The object type a schema is, or is a list of, however deep, or `undefined`. */
export const typeUsedBy = (schema: FunctionValueSchema): string | undefined => {
	let inner = schema;
	while ('type' in inner && inner.type === 'array') {
		inner = inner.items;
	}
	return '$ref' in inner ? referredBy(inner) : undefined;
};

const isAny = (input: unknown): boolean => isRecord(input) && input.type === 'any';

const functionFormOf = ({ input, value }: { readonly input: unknown; readonly value: Schema.Codec<CelValueSchema> }): Schema.Codec<FunctionValueSchema> => {
	if (isAny(input)) {
		return AnySchema;
	}
	return isRecord(input) && input.type === 'array' && isAny(input.items) ? listOfAny : value;
};

/** The schema of a `FunctionValueSchema`, whose types are `value`. */
export const makeFunctionValueSchema = (value: Schema.Codec<CelValueSchema>): Schema.Codec<FunctionValueSchema> => Schema.declareConstructor<FunctionValueSchema>()(
	[],
	() => (input, _, options) => SchemaParser.decodeUnknownEffect(functionFormOf({ input, value }))(input, options),
	describedAs<FunctionValueSchema>({ forms: [value, AnySchema, listOfAny], identifier: 'FunctionValueSchema', description: 'What a function takes or gives: a type, any type, or a list of any type.' }),
);
