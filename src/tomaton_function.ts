/**
 * The functions that expressions may call, as whoever provides them writes
 * them: each signature with its code, which TypeScript holds to it. An app
 * writes neither. Its caller puts the signatures into the definition, and
 * hands the code over when the tomaton is made.
 */
import type { FunctionValueSchema } from './types/cel_schema.ts';
import type { FunctionSignature, Implementations } from './types/tomaton_types.ts';

/** What a value of a schema is in code, which is as CEL has it: a whole number is a `bigint`. One of any type may only be handed on. */
type ValueOf<Given> =
	Given extends { readonly type: 'integer' } ? bigint
	: Given extends { readonly type: 'number' } ? number
	: Given extends { readonly type: 'boolean' } ? boolean
	: Given extends { readonly type: 'string' } ? string
	: Given extends { readonly type: 'array'; readonly items: infer Items } ? ReadonlyArray<ValueOf<Items>>
	: Given extends { readonly $ref: string } ? Readonly<Record<string, unknown>>
	: unknown;

type ArgumentsOf<Parameters extends ReadonlyArray<FunctionValueSchema>> = { readonly [Index in keyof Parameters]: ValueOf<Parameters[Index]> };

/** A function with its signature. */
export interface TomatonFunction {
	readonly signature: FunctionSignature;
	readonly code: Implementations[string];
}

/** Makes a function of its signature and its code. The types of the code are read from the signature, so none has to be written, and code that takes or gives another does not compile. */
export const makeTomatonFunction = <const Parameters extends ReadonlyArray<FunctionValueSchema>, const Returns extends FunctionValueSchema>({ parameters, returns, code }: {
	readonly parameters: Parameters;
	readonly returns: Returns;
	readonly code: (...args: ArgumentsOf<Parameters>) => ValueOf<Returns>;
}): TomatonFunction => ({ signature: { parameters, returns }, code: code as unknown as TomatonFunction['code'] });

type TomatonFunctions = Readonly<Record<string, TomatonFunction>>;

/** The signatures alone, by name: the `functions` of a definition. */
export const signaturesOf = (functions: TomatonFunctions): Readonly<Record<string, FunctionSignature>> =>
	Object.fromEntries(Object.entries(functions).map(([name, { signature }]) => [name, signature]));

/** The code alone, by name, which `makeTomaton` is handed. */
export const implementationsOf = (functions: TomatonFunctions): Implementations =>
	Object.fromEntries(Object.entries(functions).map(([name, { code }]) => [name, code]));
