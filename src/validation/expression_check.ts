/**
 * Checks every expression of a definition by itself: that it compiles with the
 * names its scope lists and no other, that a path names a place in the context,
 * and that none calls what is forbidden.
 *
 * Expressions of one scope are checked in one environment, so they are taken
 * by scope and not in the order of the definition. Only the type of each is
 * kept, since what is compiled holds on to its environment.
 */
import { type ASTNode, type Environment, serialize } from '@marcbachmann/cel-js';
import { Array as Arr, Effect, Result } from 'effect';
import { environmentOf, type Making, reasonOf } from '../cel/environment.ts';
import { CONTEXT, TO } from '../types/name.ts';
import { compile, segmentsOf } from '../cel/expression.ts';
import { type DefinitionPath, ensureNoMistakes, failAt, type InvalidTomaton, type Mistake, writeDefinitionPath } from '../failure.ts';
import type { Expression, TomatonDefinition } from '../types/tomaton_types.ts';
import { forbiddenCallIn } from './forbidden_calls.ts';
import { fits } from './type_fit.ts';

// ---- The expressions, as a list

/** What an expression is for, which says what its scope may list. */
type Role = 'path' | 'value' | 'next' | 'extractor';

/** An expression in the definition, and where it is. */
interface Placed {
	readonly expression: Expression;
	readonly definitionPath: DefinitionPath;
	readonly role: Role;
}

const expressionsOf = ({ states, extractors }: TomatonDefinition): ReadonlyArray<Placed> => [
	...Object.entries(states).flatMap(([name, { assigns, next }]): ReadonlyArray<Placed> => [
		...assigns.flatMap(({ path, value }, index): ReadonlyArray<Placed> => [
			{ expression: path, definitionPath: ['states', name, 'assigns', index, 'path'], role: 'path' },
			{ expression: value, definitionPath: ['states', name, 'assigns', index, 'value'], role: 'value' },
		]),
		{ expression: next, definitionPath: ['states', name, 'next'], role: 'next' },
	]),
	...Object.entries(extractors).map(([name, expression]): Placed => ({ expression, definitionPath: ['extractors', name], role: 'extractor' })),
];

// ---- What a scope may list

/** Whether an expression of this role may list a name: the states, as `to`, are for a `next` alone. */
const mayList = ({ name, role }: { readonly name: string; readonly role: Role }): boolean => name !== TO || role === 'next';

const checkScope = ({ expression, definitionPath, role }: Placed): Effect.Effect<void, Mistake> =>
	expression.scope.every((name) => mayList({ name, role })) ? Effect.void : failAt({ definitionPath, message: `"${TO}" can be listed only in a \`next\`` });

// ---- Why one does not compile

const compilesWith = ({ text, scope, making }: { readonly text: string; readonly scope: ReadonlyArray<string>; readonly making: Making }): boolean => {
	try {
		compile({ environment: environmentOf({ scope, making }), text });
		return true;
	} catch {
		return false;
	}
};

/** The most unlisted names that are looked into for one expression: each takes a compilation, so a definition full of mistakes would take minutes. */
const MAX_NAMES_TRIED = 10;

const isDeclared = ({ name, definition: { $defs, input, functions } }: { readonly name: string; readonly definition: TomatonDefinition }): boolean =>
	name === CONTEXT || name === TO || [$defs, input.properties, functions].some((entries) => Object.hasOwn(entries, name));

/** The names an expression may list, does not, and has in its text. It may not use them: `count` is a field in `ctx.count`. */
const unlistedIn = ({ placed: { expression: { expression: text, scope }, role }, definition }: { readonly placed: Placed; readonly definition: TomatonDefinition }): ReadonlyArray<string> =>
	[...new Set(text.match(/\w+/g))].filter((name) => !scope.includes(name) && isDeclared({ name, definition }) && mayList({ name, role }));

/** Why an expression does not compile: what it uses and does not list, when that is all, and otherwise what the library says. */
const whyNotCompiled = ({ placed, making, error }: { readonly placed: Placed; readonly making: Making; readonly error: unknown }): string => {
	const { expression: text, scope } = placed.expression;
	const names = unlistedIn({ placed, definition: making.definition });
	if (names.length > MAX_NAMES_TRIED || !compilesWith({ text, scope: [...scope, ...names], making })) {
		return reasonOf(error);
	}
	const unlisted = names.filter((name) => !compilesWith({ text, scope: [...scope, ...names.filter((other) => other !== name)], making }));
	return `uses ${unlisted.map((name) => `"${name}"`).join(', ')} and does not list ${unlisted.length === 1 ? 'it' : 'them'}`;
};

// ---- One expression

/** Checks an index of a path. CEL also takes a field by its name in brackets, which is refused. */
const checkIndex = ({ index, environment, definitionPath, base }: {
	readonly index: ASTNode;
	readonly environment: Environment;
	readonly definitionPath: DefinitionPath;
	readonly base: Environment;
}): Effect.Effect<void, Mistake> => {
	const text = serialize(index);
	return fits({ given: compile({ environment, text }).type, wanted: 'int', base }) ? Effect.void : failAt({ definitionPath, message: `[${text}] must be a whole number` });
};

/** Checks that a path names a place inside the context. */
const checkPath = Effect.fn(function* ({ ast, environment, definitionPath, base }: { readonly ast: ASTNode; readonly environment: Environment; readonly definitionPath: DefinitionPath; readonly base: Environment }) {
	const segments = segmentsOf(ast);
	if (segments === undefined) {
		return yield* failAt({ definitionPath, message: 'must name a place inside the context, such as ctx.score or ctx.cards[0]' });
	}
	const indexes = segments.filter((segment) => typeof segment !== 'string');
	yield* Effect.forEach(indexes, (index) => checkIndex({ index, environment, definitionPath, base }), { discard: true });
});

/** Checks one expression in the environment of its scope, and gives its type. */
const checkPlaced = Effect.fn(function* ({ placed, environmentOfScope, making }: {
	readonly placed: Placed;
	readonly environmentOfScope: Effect.Effect<Environment, unknown>;
	readonly making: Making;
}) {
	const { expression, definitionPath, role } = placed;
	yield* checkScope(placed);
	const { environment, type, ast } = yield* environmentOfScope.pipe(
		Effect.flatMap((environment) => Effect.try({ try: () => ({ environment, ...compile({ environment, text: expression.expression }) }), catch: (error) => error })),
		Effect.mapError((error): Mistake => ({ path: writeDefinitionPath(definitionPath), message: whyNotCompiled({ placed, making, error }) })),
	);
	const forbidden = forbiddenCallIn(ast);
	if (forbidden !== undefined) {
		return yield* failAt({ definitionPath, message: forbidden });
	}
	if (role === 'path') {
		yield* checkPath({ ast, environment, definitionPath, base: making.base });
	}
	return type;
});

// ---- All of them

/** Checks the expressions of one scope, in one environment, which nothing holds on to after. Gives the type of each, or what is wrong with it. */
const checkGroup = Effect.fn(function* ({ group, making }: { readonly group: Arr.NonEmptyReadonlyArray<Placed>; readonly making: Making }) {
	const environment = yield* Effect.result(Effect.try({ try: () => environmentOf({ scope: group[0].expression.scope, making }), catch: (error) => error }));
	const environmentOfScope = Effect.fromResult(environment);
	return yield* Effect.forEach(group, (placed) => Effect.result(checkPlaced({ placed, environmentOfScope, making })).pipe(Effect.map((result) => [placed, result] as const)));
});

/** The same text for two scopes of the same names, in whichever order. */
const scopeKeyOf = ({ expression: { scope } }: Placed): string => JSON.stringify([...new Set(scope)].sort());

/** The type each expression gives, as CEL writes it, by the expression's own object in the definition. */
export type ExpressionTypes = ReadonlyMap<Expression, string>;

/** Checks every expression by itself, and gives the type of each. Fails with every mistake, in the order of the definition. */
export const checkExpressions = Effect.fn(function* (making: Making): Effect.fn.Return<ExpressionTypes, InvalidTomaton> {
	const all = expressionsOf(making.definition);
	const attempts = yield* Effect.forEach(Object.values(Arr.groupBy(all, scopeKeyOf)), (group) => checkGroup({ group, making }));
	const results = new Map<Placed, Result.Result<string, Mistake>>(attempts.flat());
	yield* ensureNoMistakes(all.map((placed) => {
		const result = results.get(placed);
		return result === undefined ? Effect.void : Effect.fromResult(result);
	}));
	return new Map([...results].flatMap(([{ expression }, result]) => (Result.isSuccess(result) ? [[expression, result.success] as const] : [])));
});
