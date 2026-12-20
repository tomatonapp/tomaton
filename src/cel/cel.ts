/**
 * Compiling and running CEL expressions. This folder is the only code that
 * talks to the CEL library.
 *
 * Everything here is data, and the functions are given it. The library
 * throws, and it calls back into plain functions, so each call of it is
 * wrapped once, in `compileExpression` and in the two that evaluate, which
 * give an Effect that fails with `CelError`.
 *
 * No random state is kept here: whoever owns one hands it to
 * `evaluateCompiledImpure` and is given the state after.
 */
import { Environment } from '@marcbachmann/cel-js';
import { Effect } from 'effect';
import { BUILT_IN_FUNCTIONS, MAX_EXPRESSION_LENGTH } from '../definitions/index.ts';
import { type StructType, type Type, typeName } from '../types/type.ts';
import { type Draw, builtInBodies } from './builtins.ts';
import { type StructClasses, deepEqual, toCelForm } from './convert.ts';
import { CelError, toCelError } from './error.ts';
import { type Place, placeOf } from './place.ts';
import type { Drawn, RandomState } from './random.ts';

const PARSE_LIMITS = { maxAstNodes: 1_000, maxDepth: 64, maxListElements: 100, maxMapEntries: 100, maxCallArguments: 16 };

/** What the CEL library knows of one tomaton. It is made once, by `makeCel`, and never changed. */
export interface Cel {
	/** The library's environment, told every struct type of the tomaton and the pure functions. Each expression is parsed in a copy of it. */
	readonly base: Environment;
	/** The class the library was given for each struct type: a struct in CEL's form is an instance of its class. */
	readonly classes: StructClasses;
}

/** A value for each variable an expression may read, in CEL's form. */
export type CelValues = Readonly<Record<string, unknown>>;

/** The name of a function the system provides. */
export type BuiltInFunctionName = keyof typeof BUILT_IN_FUNCTIONS;

/**
 * One place in a tomaton where expressions are written: the variables an
 * expression there may read, and the built-in functions it may call. Using
 * anything else is reported by CEL as an unknown variable or function.
 *
 * It remembers what was compiled in it, so a transient state that loops is
 * compiled once, as long as it is compiled in a CEL definition that is kept.
 */
export interface CelDefinition {
	readonly cel: Cel;
	/** The variables an expression here may read, each with its type. */
	readonly variables: Readonly<Record<string, Type>>;
	/** The built-in functions an expression here may call, by name. */
	readonly functions: ReadonlyArray<BuiltInFunctionName>;
	/** What was compiled here so far, by the text of the expression. Only `compileExpression` adds to it. */
	readonly compiled: Map<string, CompiledExpression>;
	/** The CEL definition this one was made from by adding functions, or `undefined` for one that was not made that way. Whatever compiles in the parent means the same here, so an expression is looked for, and compiled, in the parent first. */
	readonly parent: CelDefinition | undefined;
}

/** What running the expressions of one place needs, such as one state or one action: the CEL definition they were checked in, and what its variables hold now. */
export interface CelEvaluator {
	readonly celDefinition: CelDefinition;
	/** The value of each variable of the CEL definition except `context`, in CEL's form. `context` changes as assigns write, so it is given with each expression that is run. */
	readonly values: CelValues;
}

/**
 * Where `shuffle` and `random` of one compiled expression find the random
 * state while the expression runs, since the library calls them with their
 * arguments and nothing else. It holds a state for the length of one
 * synchronous evaluation and never across a `yield*`.
 */
interface RandomSlot {
	state: RandomState | undefined;
}

/** A CEL expression after it was compiled and type-checked. */
export interface CompiledExpression {
	/** The expression as it was written. */
	readonly source: string;
	/** The CEL type the expression produces, for example `bool` or `list<string>`. */
	readonly type: string;
	/** Set when the expression names a place: a variable and the segments of the path into it, as in `context.votes[actorIndex]`. */
	readonly place: Place | undefined;
	/** What the library made of the expression. The library runs it when it is called with a value for each variable. */
	readonly parsed: ReturnType<Environment['parse']>;
	/** Where its `shuffle` and `random` find the random state. `undefined` when it was compiled where they may not be called. */
	readonly drawing: RandomSlot | undefined;
}

/** What CEL is told about a struct type: its name, and each field with its type in CEL's spelling, such as `list<Item>`. CEL has no syntax for declaring a type, so this is given to the library as it is. */
export const declarationOf = (struct: StructType): { readonly name: string; readonly fields: Readonly<Record<string, string>> } => ({
	name: struct.name,
	fields: Object.fromEntries(Object.entries(struct.fields).map(([field, type]) => [field, typeName(type)])),
});

/** Draws from the random state a slot holds, and leaves the state after in it. Throws where the slot holds none. */
const drawFrom =
	(slot: RandomSlot): Draw =>
	(draw) => {
		if (slot.state === undefined) {
			throw new Error('`shuffle` and `random` can be run only with the random state of a session');
		}
		const drawn = draw(slot.state);
		slot.state = drawn.state;
		return drawn.value;
	};

/** The bodies of the built-in functions where nothing can be drawn. The pure ones are taken from here: they draw nothing. */
const BODIES_WITHOUT_RANDOM = builtInBodies(drawFrom({ state: undefined }));

type Bodies = ReturnType<typeof builtInBodies>;

const isPure = (name: BuiltInFunctionName): boolean => BUILT_IN_FUNCTIONS[name].pure;

const BUILT_IN_FUNCTION_NAMES = Object.keys(BUILT_IN_FUNCTIONS) as ReadonlyArray<BuiltInFunctionName>;
/** The functions that may be called anywhere: every CEL definition has them. */
const PURE_FUNCTIONS = BUILT_IN_FUNCTION_NAMES.filter(isPure);
/** The functions that draw from a random state, `shuffle` and `random`: a CEL definition has them only when they were added to it. */
const IMPURE_FUNCTIONS = BUILT_IN_FUNCTION_NAMES.filter((name) => !isPure(name));

/** Tells CEL the built-in functions of these names: the signatures of each, and what it does. */
const registerFunctions = ({ environment, names, bodies }: { readonly environment: Environment; readonly names: ReadonlyArray<BuiltInFunctionName>; readonly bodies: Bodies }): void => {
	for (const name of names) {
		for (const signature of BUILT_IN_FUNCTIONS[name].signatures) {
			const body = bodies[signature];
			if (body === undefined) {
				throw new Error(`the built-in function ${signature} has no body`);
			}
			environment.registerFunction(signature, body);
		}
	}
};

/** Tells CEL one struct type, and gives the class it was given for it. */
const registerStruct = ({ environment, struct }: { readonly environment: Environment; readonly struct: StructType }): new () => object => {
	const ctor = class {};
	const { name, fields } = declarationOf(struct);
	environment.registerType(name, { ctor, fields });
	// CEL has no built-in equality for custom types. Compare by content.
	environment.registerOperator(`${struct.name} == ${struct.name}`, (left: unknown, right: unknown) => deepEqual({ left, right }));
	return ctor;
};

/** What CEL knows of a tomaton with these struct types. `structs` must list every struct type that any variable can contain. */
export const makeCel = (structs: ReadonlyArray<StructType>): Cel => {
	const base = new Environment({ limits: PARSE_LIMITS });
	// Register in the given order: a struct is always listed after the
	// structs its fields use, because fields are parsed first.
	const classes = new Map(structs.map((struct) => [struct, registerStruct({ environment: base, struct })]));
	registerFunctions({ environment: base, names: PURE_FUNCTIONS, bodies: BODIES_WITHOUT_RANDOM });
	return { base, classes };
};

/** A JSON value that is valid for `type`, in the form CEL expects. Fails when the value is not what its type says. */
export const toCel = ({ cel, value, type }: { readonly cel: Cel; readonly value: unknown; readonly type: Type }): Effect.Effect<unknown, CelError> =>
	Effect.try({ try: () => toCelForm({ value, type, classes: cel.classes }), catch: toCelError });

interface ToMakeCelDefinition {
	readonly cel: Cel;
	readonly variables: Readonly<Record<string, Type>>;
}

/** The CEL definition of one place in a tomaton, where an expression may read `variables`, such as `context` and `action`, and call the pure functions. It does not have `shuffle` and `random`: `celDefinitionWithImpureFunctions` makes one that does. */
export const makeCelDefinition = ({ cel, variables }: ToMakeCelDefinition): CelDefinition => ({ cel, variables, functions: PURE_FUNCTIONS, compiled: new Map(), parent: undefined });

/** Whether `shuffle` and `random` may be called in a CEL definition. */
export const hasImpureFunctions = (celDefinition: CelDefinition): boolean => !celDefinition.functions.every(isPure);

/**
 * A new CEL definition with what `celDefinition` has and the impure
 * functions, `shuffle` and `random`, too: it is made for the `value` of an
 * assign and nowhere else. The one it was made from is its parent, which
 * keeps whatever compiles without them, so this one can be made each time it
 * is needed and thrown away. One that has them already is given back as it
 * is.
 */
export const celDefinitionWithImpureFunctions = (celDefinition: CelDefinition): CelDefinition =>
	hasImpureFunctions(celDefinition)
		? celDefinition
		: { cel: celDefinition.cel, variables: celDefinition.variables, functions: [...celDefinition.functions, ...IMPURE_FUNCTIONS], compiled: new Map(), parent: celDefinition };

/** A new CEL definition with a CEL definition's variables and more, such as who sent an action, and the same functions. It has no parent: with other variables, it keeps what it compiles itself. */
export const celDefinitionWith = ({ celDefinition, variables }: { readonly celDefinition: CelDefinition; readonly variables: Readonly<Record<string, Type>> }): CelDefinition => ({
	...makeCelDefinition({ cel: celDefinition.cel, variables: { ...celDefinition.variables, ...variables } }),
	functions: celDefinition.functions,
});

interface ToCompile {
	readonly celDefinition: CelDefinition;
	readonly expression: string;
}

/** Parses and type-checks an expression with the library. Plain, and throws what the library does: `compileExpression` wraps it. */
const parseAndCheck = ({ celDefinition, expression }: ToCompile): CompiledExpression => {
	const environment = celDefinition.cel.base.clone();
	// The impure functions of this expression draw from a slot of its own, so two expressions never share a random state.
	const drawing: RandomSlot | undefined = hasImpureFunctions(celDefinition) ? { state: undefined } : undefined;
	if (drawing !== undefined) {
		registerFunctions({ environment, names: IMPURE_FUNCTIONS, bodies: builtInBodies(drawFrom(drawing)) });
	}
	for (const [name, type] of Object.entries(celDefinition.variables)) {
		environment.registerVariable(name, typeName(type));
	}
	const parsed = environment.parse(expression);
	const checked = parsed.check();
	if (!checked.valid || checked.type === undefined) {
		throw checked.error;
	}
	return { source: expression, type: checked.type, place: placeOf(parsed.ast), parsed, drawing };
};

/** What a CEL definition, or one it was made from, compiled before for the same text. */
const alreadyCompiled = ({ celDefinition, expression }: ToCompile): CompiledExpression | undefined =>
	celDefinition.compiled.get(expression) ?? (celDefinition.parent === undefined ? undefined : alreadyCompiled({ celDefinition: celDefinition.parent, expression }));

/** Compiles an expression where it first compiles, from the parent down, and keeps it there, so what compiles in a parent is kept for every CEL definition made from it. Plain, and throws what the library does when the expression does not compile in the CEL definition itself. */
const compileFromParentDown = ({ celDefinition, expression }: ToCompile): CompiledExpression => {
	if (celDefinition.parent !== undefined) {
		try {
			return compileFromParentDown({ celDefinition: celDefinition.parent, expression });
		} catch {
			// It does not compile there: it needs what only this CEL definition has, or it compiles nowhere.
		}
	}
	const fresh = parseAndCheck({ celDefinition, expression });
	celDefinition.compiled.set(expression, fresh);
	return fresh;
};

/** Compiles an expression that may use what `celDefinition` has, or gives the one that it, or the CEL definition it was made from, compiled before for the same text. An expression that does not compile fails each time it is asked for. */
export const compileExpression = ({ celDefinition, expression }: ToCompile): Effect.Effect<CompiledExpression, CelError> => {
	if (expression.length > MAX_EXPRESSION_LENGTH) {
		return Effect.fail(new CelError({ message: `expression is longer than ${MAX_EXPRESSION_LENGTH} characters` }));
	}
	const known = alreadyCompiled({ celDefinition, expression });
	if (known !== undefined) {
		return Effect.succeed(known);
	}
	return Effect.try({ try: () => compileFromParentDown({ celDefinition, expression }), catch: toCelError });
};

interface ToEvaluate {
	readonly compiled: CompiledExpression;
	readonly values: CelValues;
}

/** Runs a compiled expression and gives its result in CEL's form. Fails when evaluation does, for example on an index outside its list, and on a call of `shuffle` or `random`, which it cannot run. */
export const evaluateCompiled = ({ compiled, values }: ToEvaluate): Effect.Effect<unknown, CelError> => Effect.try({ try: (): unknown => compiled.parsed(values), catch: toCelError });

/** Runs an expression that may draw, with `random` as the state to draw from, and gives what it produced with the state after. Plain, and throws what the library does. */
const runDrawing = ({ compiled, values, random }: ToEvaluate & { readonly random: RandomState }): Drawn<unknown> => {
	const slot = compiled.drawing;
	if (slot === undefined) {
		return { value: compiled.parsed(values), state: random };
	}
	slot.state = random;
	try {
		const value: unknown = compiled.parsed(values);
		return { value, state: slot.state ?? random };
	} finally {
		slot.state = undefined;
	}
};

/** Runs a compiled expression that may call `shuffle` and `random`. They draw from `random`, the random state of whoever asks, and what comes back is the value together with the state after. */
export const evaluateCompiledImpure = (run: ToEvaluate & { readonly random: RandomState }): Effect.Effect<Drawn<unknown>, CelError> => Effect.try({ try: () => runDrawing(run), catch: toCelError });
