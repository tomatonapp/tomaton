/**
 * CEL's environments: the base, which knows every type of a definition, and
 * that of a scope, which is the base with the names of the scope.
 */
import { Environment } from '@marcbachmann/cel-js';
import { Effect } from 'effect';
import { immerable } from 'immer';
import { type ObjectClass, registerObjectBuilding } from './extensions/object_building.ts';
import { registerObjectEquality } from './extensions/object_equality.ts';
import { registerSafeMatches } from './extensions/regex_matching.ts';
import { failAt, invalidTomatonOf, writeDefinitionPath, type Mistake, type DefinitionPath } from '../failure.ts';
import { type CelObjectSchema, type FunctionValueSchema, referredBy, typeUsedBy } from '../types/cel_schema.ts';
import type { ExpressionLimits } from '../types/limits.ts';
import { CONTEXT, TO } from '../types/name.ts';
import { FINAL, type Implementations, START, type TomatonDefinition } from '../types/tomaton_types.ts';

/** The names no expression writes start with `_`, which no name in a definition does. */
export const CONTEXT_TYPE = '_Context';
export const TO_TYPE = '_To';
export const STATE_NAME_TYPE = '_StateName';

/** The entry of that very name, and nothing a JavaScript object has of its own. */
export const entryOf = <Value>({ entries, name }: { readonly entries: Readonly<Record<string, Value>>; readonly name: string }): Value | undefined => (Object.hasOwn(entries, name) ? entries[name] : undefined);

// ---- The types, as CEL is told them

/** The type as CEL writes it, such as `list<Card>`. */
export const celTypeOf = (schema: FunctionValueSchema): string => {
	if ('$ref' in schema) {
		return referredBy(schema);
	}
	switch (schema.type) {
		case 'integer':
			return 'int';
		case 'number':
			return 'double';
		case 'boolean':
			return 'bool';
		case 'string':
			return 'string';
		case 'array':
			return `list<${celTypeOf(schema.items)}>`;
		case 'any':
			return schema.name;
	}
};

/** The type of each field, in the order of `required`, which is that an object is built in. */
const celFieldsOf = ({ properties, required }: CelObjectSchema): Record<string, string> =>
	Object.fromEntries(required.flatMap((field) => {
		const schema = entryOf({ entries: properties, name: field });
		return schema === undefined ? [] : [[field, celTypeOf(schema)]];
	}));

/** The names of `$defs`, each after those its fields use, which is the order CEL is told them in. Fails on a type that contains itself, through others too. */
const inOrderOfUse = Effect.fn(function* ($defs: TomatonDefinition['$defs']) {
	const ordered = new Set<string>();
	/** The types whose fields are being followed: one met again contains itself. */
	const following = new Set<string>();
	const follow = ({ name, object }: { readonly name: string; readonly object: CelObjectSchema }): Effect.Effect<void, Mistake> =>
		Effect.gen(function* () {
			following.add(name);
			for (const [field, schema] of Object.entries(object.properties)) {
				const used = typeUsedBy(schema);
				const usedObject = used === undefined ? undefined : $defs[used];
				if (used === undefined || usedObject === undefined || ordered.has(used)) {
					continue;
				}
				if (following.has(used)) {
					return yield* failAt({ definitionPath: ['$defs', name, 'properties', field], message: `the type "${used}" contains itself: keep a tree as a list, each item with the index of its parent` });
				}
				yield* follow({ name: used, object: usedObject });
			}
			following.delete(name);
			ordered.add(name);
		});
	for (const [name, object] of Object.entries($defs)) {
		if (!ordered.has(name)) {
			yield* follow({ name, object });
		}
	}
	return [...ordered];
});

// ---- What the library says

/** What each limit of the library counts, as a mistake tells it. */
const COUNTED_BY_LIMIT: Readonly<Record<string, string>> = { maxAstNodes: 'parts', maxDepth: 'levels inside each other', maxListElements: 'items in a list', maxMapEntries: 'entries in a map', maxCallArguments: 'arguments in a call' };

/** One that is past a limit in our words, and any other as it is. */
const inOurWords = (summary: string): string => {
	const [, limit = '', most] = /^Exceeded (\w+) \((\d+)\)$/.exec(summary) ?? [];
	const counted = COUNTED_BY_LIMIT[limit];
	return counted === undefined ? summary : `has more than ${most} ${counted}`;
};

/** Why the CEL library threw, in its one sentence, without the picture of the expression it adds. */
export const reasonOf = (error: unknown): string => {
	if (error instanceof Error) {
		return 'summary' in error && typeof error.summary === 'string' ? inOurWords(error.summary) : error.message;
	}
	return String(error);
};

// ---- The base

/** The limits as the library calls them. It has none for the length. */
const celLimitsOf = ({ nodes, depth, listItems, mapEntries, arguments: callArguments }: ExpressionLimits) => ({ maxAstNodes: nodes, maxDepth: depth, maxListElements: listItems, maxMapEntries: mapEntries, maxCallArguments: callArguments });

/** The class of each type of `$defs`, by its name. */
export type ObjectClasses = Readonly<Record<string, ObjectClass>>;

/** Makes a class for each type of `$defs`, and names it so, by which an object of it is easier to tell when it is printed. Each is marked for Immer, which would otherwise write into an object of it in place, without a word. */
export const makeObjectClasses = ({ $defs }: Pick<TomatonDefinition, '$defs'>): ObjectClasses =>
	Object.fromEntries(Object.keys($defs).map((name) => [name, { [name]: class { static readonly [immerable] = true; } }[name] as unknown as ObjectClass]));

/** Tells CEL one object type, which every environment then knows, whether or not an expression lists it. */
const registerType = ({ environment, name, object, ObjectClass, definitionPath }: { readonly environment: Environment; readonly name: string; readonly object: CelObjectSchema; readonly ObjectClass?: ObjectClass; readonly definitionPath: DefinitionPath }): Effect.Effect<void, Mistake> =>
	Effect.try({
		try: () => {
			environment.registerType(name, { ctor: ObjectClass, fields: celFieldsOf(object) });
		},
		catch: (error): Mistake => ({ path: writeDefinitionPath(definitionPath), message: reasonOf(error) }),
	});

/** What a `next` gives: the name of the state to go to. It is an object of a class, since CEL knows a value of a type of ours by its class alone. */
export class StateName {
	readonly name: string;

	constructor(name: string) {
		this.name = name;
	}
}

/** The fields of `to`: each state there is to go to. */
const namesInTo = (states: TomatonDefinition['states']): ReadonlyArray<string> => [...Object.keys(states).filter((name) => name !== START), FINAL];

/** The type of `to`. */
const toFieldsOf = (states: TomatonDefinition['states']): Record<string, string> => Object.fromEntries(namesInTo(states).map((name) => [name, STATE_NAME_TYPE]));

/** The class of `to`. It must have one: CEL takes a constant of a type without a class for `dyn`, and then lets a misspelled state pass. */
export class To {
	readonly [state: string]: StateName;
}

/** The value of `to`. */
export const makeTo = (states: TomatonDefinition['states']): To => Object.assign(new To(), Object.fromEntries(namesInTo(states).map((name) => [name, new StateName(name)])));

/** Makes the one environment that every other is a clone of. It has no name a scope lists, but the types: those of `$defs`, whose objects can be compared, the context's, a state name's and that of `to`. It has `matches` too, which is CEL's own as `size` is. Each `$ref` leads to a type there is: `checkReferences` found it so. */
export const makeBase = Effect.fn(function* ({ definition: { $defs, context, states }, limits, classes }: { readonly definition: TomatonDefinition; readonly limits: ExpressionLimits; readonly classes: ObjectClasses }) {
	const base = new Environment({ limits: celLimitsOf(limits) });
	registerSafeMatches({ environment: base });
	for (const name of yield* inOrderOfUse($defs)) {
		const object = $defs[name];
		if (object !== undefined) {
			yield* registerType({ environment: base, name, object, ObjectClass: classes[name], definitionPath: ['$defs', name] });
			registerObjectEquality({ environment: base, name });
		}
	}
	yield* registerType({ environment: base, name: CONTEXT_TYPE, object: context, definitionPath: ['context'] });
	base.registerType(STATE_NAME_TYPE, { ctor: StateName, fields: {} });
	base.registerType(TO_TYPE, { ctor: To, fields: toFieldsOf(states) });
	return base;
}, Effect.mapError(invalidTomatonOf));

// ---- The environment of a scope

/** What the environments of a definition's scopes are made of. */
export interface Making {
	readonly definition: TomatonDefinition;
	readonly functions: Implementations;
	readonly classes: ObjectClasses;
	/** Made with the same classes. */
	readonly base: Environment;
	/** Made once, and not for each scope that lists it. */
	readonly to: To;
}

/** Adds one name of a scope to an environment. No input, function and type of a valid definition share a name. Throws when there is none of that name. */
const register = ({ environment, name, making: { definition, functions, classes, to } }: { readonly environment: Environment; readonly name: string; readonly making: Making }): void => {
	if (name === CONTEXT) {
		environment.registerVariable(name, CONTEXT_TYPE);
		return;
	}
	if (name === TO) {
		environment.registerConstant(name, TO_TYPE, to);
		return;
	}
	const input = entryOf({ entries: definition.input.properties, name });
	if (input !== undefined) {
		environment.registerVariable(name, celTypeOf(input));
		return;
	}
	const signature = entryOf({ entries: definition.functions, name });
	const code = entryOf({ entries: functions, name });
	if (signature !== undefined && code !== undefined) {
		environment.registerFunction(`${name}(${signature.parameters.map(celTypeOf).join(', ')}): ${celTypeOf(signature.returns)}`, code);
		return;
	}
	const object = entryOf({ entries: definition.$defs, name });
	const ObjectClass = entryOf({ entries: classes, name });
	if (object !== undefined && ObjectClass !== undefined) {
		registerObjectBuilding({ environment, name, fields: celFieldsOf(object), ObjectClass });
		return;
	}
	throw new Error(`there is no definition "${name}"`);
};

/** The base with the names of a scope, so that CEL refuses any other. Plain, and throws when it cannot have one of them. */
export const environmentOf = ({ scope, making }: { readonly scope: ReadonlyArray<string>; readonly making: Making }): Environment => {
	const environment = making.base.clone();
	for (const name of scope) {
		register({ environment, name, making });
	}
	return environment;
};
