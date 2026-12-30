/**
 * The codecs of the values of a call, between the form its caller has them in,
 * plain JSON, and CEL's: a whole number is a `bigint` there, and an object of
 * `$defs` one of its type's class. Each checks what it converts, both ways, and
 * is all that holds a value to the limits of its type.
 */
import { Effect, Schema, SchemaTransformation } from 'effect';
import type { ObjectClasses } from '../cel/environment.ts';
import { type InvalidTomaton, invalidTomatonOf } from '../failure.ts';
import { type CelObject, type CelObjectSchema, type CelValue, type CelValueSchema, type Range, referredBy } from './cel_schema.ts';
import type { TomatonDefinition } from './tomaton_types.ts';

/** Converts one object that a call is handed or gives, and fails with everything that is wrong in it, each with its place. */
export interface ValueCodec {
	/** From JSON to CEL's form. */
	readonly decode: (value: unknown) => Effect.Effect<Readonly<Record<string, unknown>>, Schema.SchemaError>;
	/** From CEL's form to JSON. */
	readonly encode: (value: unknown) => Effect.Effect<CelObject, Schema.SchemaError>;
}

/** Converts one value from CEL's form to JSON, and fails as a `ValueCodec` does. */
export type ValueEncoder = (value: unknown) => Effect.Effect<CelValue, Schema.SchemaError>;

/** Each made once, since making one costs more than converting a small value with it. */
export interface ValueCodecs {
	readonly context: ValueCodec;
	readonly input: ValueCodec;
	/** For what each extractor gives, by the extractor's name. */
	readonly extracted: Readonly<Record<string, ValueEncoder>>;
}

type AnyCodec = Schema.Codec<unknown, unknown>;

const checksOfRange = ({ minimum, maximum }: Range) => [
	...(minimum === undefined ? [] : [Schema.isGreaterThanOrEqualTo(minimum)]),
	...(maximum === undefined ? [] : [Schema.isLessThanOrEqualTo(maximum)]),
];

/** `Schema.isInt` holds it to what a JavaScript number holds exactly, so a `bigint` past that fails on its way out. */
const makeIntegerCodec = (range: Range) => Schema.Number
	.check(Schema.isInt({ expected: 'a whole number from -(2^53 - 1) to 2^53 - 1' }), ...checksOfRange(range))
	.pipe(Schema.decodeTo(Schema.BigInt, SchemaTransformation.transform({
		decode: (value: number) => BigInt(value),
		encode: (value: bigint) => Number(value),
	})));

const makeStringCodec = ({ maxLength, enum: words }: Extract<CelValueSchema, { readonly type: 'string' }>) => {
	const text: Schema.Codec<string> = words === undefined ? Schema.String : Schema.Literals(words);
	return maxLength === undefined ? text : text.check(Schema.isMaxCodePoints(maxLength, { expected: `a text of at most ${maxLength} characters` }));
};

/**
 * Takes `{}` alone: no field may have a value. It stands in for
 * `Schema.Struct({})`, which Effect makes as TypeScript's type `{}`, so that it
 * takes any value but `null` and `undefined`, `5` too
 * (https://github.com/Effect-TS/effect/pull/6434).
 */
const emptyObjectCodec = Schema.Record(Schema.String, Schema.Never);

/** Gives what makes the codec of a value, and of an object's fields. Both throw on a `$ref` that leads to nothing. */
const makeCodecMakers = ({ $defs, classes }: Pick<TomatonDefinition, '$defs'> & { readonly classes: ObjectClasses }) => {
	const madeByType = new Map<string, AnyCodec>();

	const codecOf = (schema: CelValueSchema): AnyCodec => {
		if ('$ref' in schema) {
			return codecOfType(referredBy(schema));
		}
		switch (schema.type) {
			case 'integer':
				return makeIntegerCodec(schema);
			case 'number':
				// JSON has neither `NaN` nor `Infinity`.
				return Schema.Number.check(Schema.isFinite(), ...checksOfRange(schema));
			case 'boolean':
				return Schema.Boolean;
			case 'string':
				return makeStringCodec(schema);
			case 'array':
				return schema.maxItems === undefined ? Schema.Array(codecOf(schema.items)) : Schema.Array(codecOf(schema.items)).check(Schema.isMaxLength(schema.maxItems, { expected: `a list of at most ${schema.maxItems} items` }));
		}
	};

	const fieldsCodecOf = ({ properties }: CelObjectSchema) => {
		const fields = Object.entries(properties).map(([field, schema]) => [field, codecOf(schema)] as const);
		return fields.length === 0 ? emptyObjectCodec : Schema.Struct(Object.fromEntries(fields));
	};

	const makeCodecOfType = (name: string): AnyCodec => {
		const object = $defs[name];
		const ObjectClass = classes[name];
		if (object === undefined || ObjectClass === undefined) {
			throw new Error(`there is no type "${name}"`);
		}
		return fieldsCodecOf(object).pipe(Schema.decodeTo(Schema.instanceOf(ObjectClass), SchemaTransformation.transform({
			decode: (fields) => Object.assign(new ObjectClass(), fields),
			encode: (instance) => ({ ...instance }),
		})));
	};

	const codecOfType = (name: string): AnyCodec => {
		const codec = madeByType.get(name) ?? makeCodecOfType(name);
		madeByType.set(name, codec);
		return codec;
	};

	return { codecOf, fieldsCodecOf };
};

const READING = { errors: 'all', onExcessProperty: 'error' } as const;

const valueCodecOf = (codec: ReturnType<ReturnType<typeof makeCodecMakers>['fieldsCodecOf']>): ValueCodec => ({
	decode: Schema.decodeUnknownEffect(codec, READING),
	encode: Schema.encodeUnknownEffect(codec as Schema.Codec<unknown, CelObject>, READING),
});

const valueEncoderOf = (codec: AnyCodec): ValueEncoder => Schema.encodeUnknownEffect(codec as Schema.Codec<unknown, CelValue>, READING);

/** Makes the codecs of a definition none of whose types contains itself. The context and the input need no class, since CEL takes a plain object for a variable. */
export const makeCodecs = ({ definition: { $defs, context, input, extractors }, classes }: { readonly definition: Pick<TomatonDefinition, '$defs' | 'context' | 'input' | 'extractors'>; readonly classes: ObjectClasses }): Effect.Effect<ValueCodecs, InvalidTomaton> =>
	Effect.try({
		try: () => {
			const { codecOf, fieldsCodecOf } = makeCodecMakers({ $defs, classes });
			return {
				context: valueCodecOf(fieldsCodecOf(context)),
				input: valueCodecOf(fieldsCodecOf(input)),
				extracted: Object.fromEntries(Object.entries(extractors).map(([name, { returns }]) => [name, valueEncoderOf(codecOf(returns))])),
			};
		},
		catch: (error) => invalidTomatonOf({ path: '$defs', message: error instanceof Error ? error.message : String(error) }),
	});
