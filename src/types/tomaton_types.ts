/**
 * The types of a tomaton: what it is made from, what its rules are written in,
 * what a call is handed, and the tomaton itself.
 */
import { Schema } from 'effect';
import { anyNameOf, type CelValueSchema, type Description, type FunctionValueSchema, makeCelObjectSchema, makeCelValueSchema, makeDescription, makeFunctionValueSchema } from './cel_schema.ts';
import type { DefinitionLimits, ExpressionLimits } from './limits.ts';
import { makeName, makeNameInScope, makeTypeName, type Name, recordByName, type TypeName } from './name.ts';
import type { ValueCodecs } from './value_codecs.ts';

// ---- What a tomaton declares

const makeSignature = (value: Schema.Codec<FunctionValueSchema>) => Schema.Struct({
	parameters: Schema.Array(value).annotate({ description: 'The type of each argument, in order.' }),
	returns: value.annotateKey({ description: 'What it gives. An any type here is one a parameter has too, or nothing would say which type it is.' }),
}).annotate({ description: 'What a function takes and gives. Its code is no part of a definition.' });

const mistakeInReturns = ({ parameters, returns }: ReturnType<typeof makeSignature>['Type']) => {
	const given = anyNameOf(returns);
	return given === undefined || parameters.some((schema) => anyNameOf(schema) === given)
		? undefined
		: { path: ['returns'], issue: `gives any type "${given}", which no parameter has, so nothing says which type it is` };
};

const makeFunctionSignature = (value: Schema.Codec<FunctionValueSchema>) => makeSignature(value).check(Schema.makeFilter(mistakeInReturns)).annotate({ identifier: 'FunctionSignature' });
export type FunctionSignature = ReturnType<typeof makeFunctionSignature>['Type'];

const makeDeclarations = ({ name, nameInScope, typeName, value, description }: { readonly name: Name; readonly nameInScope: Name; readonly typeName: TypeName; readonly value: Schema.Codec<CelValueSchema>; readonly description: Description }) => {
	const object = makeCelObjectSchema({ name, value, description });
	return {
		$defs: recordByName({ name: typeName, value: object }).annotateKey({ description: 'The objects that others refer to, by name, which is their name in CEL too. None may contain itself.' }),
		context: object.annotateKey({ description: 'What is written to. An expression reads it as `ctx`.' }),
		input: makeCelObjectSchema({ name: nameInScope, value, description }).annotate({ identifier: 'InputSchema' }).annotateKey({ description: 'What is only read. An expression reads each field by its own name.' }),
		functions: recordByName({ name: nameInScope, value: makeFunctionSignature(makeFunctionValueSchema(value)) }).annotateKey({ description: 'What each function that an expression may call takes and gives, by name.' }),
	};
};

// ---- What its rules are written in

const makeExpressionFields = ({ length }: ExpressionLimits) => ({
	expression: Schema.String.check(Schema.isMaxLength(length, { message: `an expression must have ${length} characters or fewer` })).annotateKey({ description: 'Written in CEL, such as `ctx.stones - count`.' }),
	scope: Schema.UniqueArray(Schema.String).annotateKey({ description: 'Every name the expression uses: the context as `ctx`, an input, a function, an object of `$defs`, and in a `next` the states as `to`.' }),
});

const makeExpression = (limits: ExpressionLimits) => Schema.Struct(makeExpressionFields(limits)).annotate({ identifier: 'Expression', description: 'A CEL expression with every name it uses.' });
type ExpressionSchema = ReturnType<typeof makeExpression>;
export type Expression = ExpressionSchema['Type'];

const makeAssign = (expression: ExpressionSchema) => Schema.Struct({
	path: expression.annotateKey({ description: 'Names the place, such as `ctx.chosen[actorIndex]`.' }),
	value: expression.annotateKey({ description: 'What is written there, of the type the place has.' }),
}).annotate({ identifier: 'Assign', description: 'Writes a value to a place in the context.' });
export type Assign = ReturnType<typeof makeAssign>['Type'];

const makeState = (expression: ExpressionSchema) => Schema.Struct({
	assigns: Schema.Array(makeAssign(expression)).annotateKey({ description: 'Done in order, each seeing what those before it wrote.' }),
	next: expression.annotateKey({ description: 'Gives the state to go to, such as `to.takeOne`, or `to.final`, where the trip ends. None goes to `start`.' }),
}).annotate({ identifier: 'State', description: 'What is done when an input reaches it, and where the input goes next.' });
export type State = ReturnType<typeof makeState>['Type'];

/** The state an input enters. */
export const START: string = 'start';

/** Where a trip ends. */
export const FINAL = 'final';

const makeStateName = (name: Name) => name.check(Schema.makeFilter((state: string) => (state === FINAL ? 'is a place to go to, and no state' : undefined), { toJsonSchema: () => ({ not: { const: FINAL } }) }));

const makeStates = ({ name, expression }: { readonly name: Name; readonly expression: ExpressionSchema }) => {
	const state = makeState(expression);
	return Schema.StructWithRest(Schema.Struct({ start: state }), [Schema.Record(Schema.String, state)]).check(Schema.isPropertyNames(makeStateName(name)));
};
export type States = ReturnType<typeof makeStates>['Type'];

const makeExtractor = ({ limits, value }: { readonly limits: ExpressionLimits; readonly value: Schema.Codec<CelValueSchema> }) => Schema.Struct({ ...makeExpressionFields(limits), returns: value.annotateKey({ description: 'The type of the value.' }) })
	.annotate({ identifier: 'Extractor', description: 'An expression that reads a value out of the context, with what it lists of the input.' });
export type Extractor = ReturnType<typeof makeExtractor>['Type'];

/** The schema of everything a tomaton is made from, as plain data: what it declares, which is types alone, and its rules. */
export const makeTomatonDefinition = ({ name: nameLimits, description: descriptionLimits, expression }: DefinitionLimits) => {
	const name = makeName(nameLimits);
	const description = makeDescription(descriptionLimits);
	const value = makeCelValueSchema(description);
	return Schema.Struct({
		...makeDeclarations({ name, nameInScope: makeNameInScope(nameLimits), typeName: makeTypeName(nameLimits), value, description }),
		states: makeStates({ name, expression: makeExpression(expression) }).annotateKey({ description: 'The states an input goes through, by name. It enters at `start`.' }),
		extractors: recordByName({ name, value: makeExtractor({ limits: expression, value }) }).annotateKey({ description: 'What can be read out of a context, by name.' }),
	});
};
export type TomatonDefinition = ReturnType<typeof makeTomatonDefinition>['Type'];

// ---- What a tomaton and a call are handed

/** The code of each function, by name. It is handed values as CEL has them, a whole number as a `bigint`, and gives one so, at once and never as a Promise. */
export interface Implementations {
	readonly [name: string]: (...args: ReadonlyArray<never>) => unknown;
}

// ---- The tomaton

/** An expression that can be run, as often as is wanted. It is compiled the first time. */
export interface RunnableExpression {
	/** Runs it with values in CEL's form, by name, and lets be what it does not use. Plain, and throws what the library does. */
	readonly run: (values: Readonly<Record<string, unknown>>) => unknown;
}

/** A place in the context, which is written to. */
export interface RunnablePath {
	/** The way to it from the context, with these values: the name of each field, and each index worked out, as CEL has it. Plain, and throws what the library does. */
	readonly segmentsFor: (values: Readonly<Record<string, unknown>>) => ReadonlyArray<unknown>;
}

export interface RunnableAssign {
	readonly path: RunnablePath;
	readonly value: RunnableExpression;
}

/** A state of the definition, with its expressions ready to run. */
export interface RunnableState {
	readonly assigns: ReadonlyArray<RunnableAssign>;
	/** Gives the `StateName` of the state to go to. */
	readonly next: RunnableExpression;
}

/** An automaton ready to run, which `makeTomaton` alone gives, of a definition that was validated before. Whoever calls it keeps it and hands it back. It holds no context and no input. */
export interface Tomaton {
	readonly codecs: ValueCodecs;
	/** Each state by its name, by which `next` gives the one to go to. */
	readonly states: Readonly<Record<string, RunnableState>>;
	readonly extractors: Readonly<Record<string, RunnableExpression>>;
}
