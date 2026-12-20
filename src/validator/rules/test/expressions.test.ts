/** Checking one expression: it compiles in its CEL definition, and it produces the type its place needs. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import type { Type } from '../../../types/type.ts';
import { BOOL, INT, ACTORS, STRING, checkProduces, compile, typeIfCompiles } from '../expressions.ts';
import { IMPURE_ONLY_IN_ASSIGNS, checkable, reasonsFrom, celDefinitions } from './tomaton.ts';
import { celDefinitionWithImpureFunctions, celDefinitionWith } from '../../../cel/cel.ts';

const { init, main, view } = celDefinitions();
const CARD = checkable().types.structs.find((found) => found.name === 'Card') as Type;
const CARDS: Type = { kind: 'list', items: CARD };

describe('the types the rules ask for', () => {
	it('are these', () => {
		expect([BOOL, INT, STRING, ACTORS]).toEqual([{ kind: 'bool' }, { kind: 'int' }, { kind: 'string' }, { kind: 'list', items: { kind: 'int' } }]);
	});
});

describe('compile', () => {
	it('gives the compiled expression, with its type', () => {
		const compiled = Effect.runSync(compile({ celDefinition: init, expression: 'context.currentActorIndex + 1', path: 'here' }));
		expect(compiled.type).toBe('int');
		expect(compiled.source).toBe('context.currentActorIndex + 1');
	});

	it.each<readonly [string, string, string]>([
		['a syntax mistake', 'context.currentActorIndex +', 'here: Unexpected token: EOF'],
		['a field that does not exist', 'context.nowhere', 'here: No such key: nowhere'],
		['a variable the CEL definition does not have', 'actorIndex == 0', 'here: Unknown variable: actorIndex'],
		['types that do not go together', "context.currentActorIndex + 'one'", 'here: no such overload: int + string'],
		['a function that does not exist', 'lowest(context.deck)', "here: found no matching overload for 'lowest(list<Card>)'"],
		['a pure built-in given the wrong thing', 'sum(context.deck)', "here: found no matching overload for 'sum(list<Card>)'"],
	])('fails at the path it was given, with what CEL says: %s', (_label, expression, expected) => {
		expect(reasonsFrom(compile({ celDefinition: init, expression, path: 'here' }))).toEqual([expected]);
	});

	describe('an expression that calls an impure function where it may not', () => {
		it.each(['shuffle(context.deck)', 'random(1, 6)', 'random(1, 6) == 6', 'actors.map(p, random(1, 6))', 'size(shuffle(context.deck)) > 0'])('%s  is refused with the reason an author can act on', (expression) => {
			expect(reasonsFrom(compile({ celDefinition: init, expression, path: 'here' }))).toEqual([`here: ${IMPURE_ONLY_IN_ASSIGNS}`]);
		});

		it('is given that reason only when the call is all that is wrong: otherwise the reason is about what else is', () => {
			expect(reasonsFrom(compile({ celDefinition: init, expression: "random('a', 6)", path: 'here' }))).toEqual(["here: found no matching overload for 'random(string, int)'"]);
			expect(reasonsFrom(compile({ celDefinition: init, expression: 'random(1, 6) + context.nowhere', path: 'here' }))).toEqual(['here: No such key: nowhere']);
			expect(reasonsFrom(compile({ celDefinition: init, expression: 'shuffle(context.deck) +', path: 'here' }))).toEqual(['here: Unexpected token: EOF']);
		});

		it('is never told that `shuffle` or `random` does not exist, which is what CEL alone would say', () => {
			for (const expression of ['random(1, 6)', 'random(1, 6) + context.nowhere', 'shuffle(context.deck)[0].colour']) {
				expect(reasonsFrom(compile({ celDefinition: init, expression, path: 'here' })).join()).not.toMatch(/found no matching overload for '(random|shuffle)\((int, int|list<Card>)\)'/);
			}
		});
	});

	describe('in a CEL definition that may call the impure functions', () => {
		const assignValue = celDefinitionWithImpureFunctions(init);

		it('compiles such a call', () => {
			expect(Effect.runSync(compile({ celDefinition: assignValue, expression: 'shuffle(context.deck)', path: 'here' })).type).toBe('list<Card>');
		});

		it('still reports a mistake in one as CEL finds it', () => {
			expect(reasonsFrom(compile({ celDefinition: assignValue, expression: 'shuffle(context.currentActorIndex)', path: 'here' }))).toEqual(["here: found no matching overload for 'shuffle(int)'"]);
		});
	});
});

describe('typeIfCompiles', () => {
	it.each<readonly [string, string | undefined]>([
		['context.currentActorIndex', 'int'],
		['context.deck', 'list<Card>'],
		['context.top', 'Card'],
		['context.currentActorIndex +', undefined],
		['context.nowhere', undefined],
		['shuffle(context.deck)', undefined],
	])('%s  gives  %s', (expression, expected) => {
		expect(Effect.runSync(typeIfCompiles({ celDefinition: init, expression }))).toBe(expected);
	});

	it('never fails, which is what lets a rule ask CEL a question', () => {
		expect(() => Effect.runSync(typeIfCompiles({ celDefinition: init, expression: ')))' }))).not.toThrow();
	});
});

describe('checkProduces', () => {
	const produces = ({ expression, expected, celDefinition = init }: { readonly expression: string; readonly expected: Type; readonly celDefinition?: typeof init }): ReadonlyArray<string> =>
		reasonsFrom(checkProduces({ celDefinition, expression, path: 'here', expected }));

	it.each<readonly [string, string, Type]>([
		['true or false', 'context.currentActorIndex == 0', BOOL],
		['a whole number', 'size(context.deck)', INT],
		['a string', 'context.note', STRING],
		['a list of whole numbers', 'context.scores', ACTORS],
		['a struct', 'context.deck[0]', CARD],
		['a list of structs', 'context.deck.filter(card, card.rank > 3)', CARDS],
		['a list of lists', 'context.hands', { kind: 'list', items: CARDS }],
		['an empty list, for a list of anything', '[]', CARDS],
		['an empty list, for a list of whole numbers', '[]', ACTORS],
		['either branch of a choice, when both have the type', 'context.over ? context.scores : []', ACTORS],
	])('accepts %s', (_label, expression, expected) => {
		expect(produces({ expression, expected })).toEqual([]);
	});

	it.each<readonly [string, string, Type, string]>([
		['a whole number where true or false is needed', 'context.currentActorIndex', BOOL, 'here: must produce bool, but produces int'],
		['true or false where a whole number is needed', 'context.over', INT, 'here: must produce int, but produces bool'],
		['a list of the wrong items', 'context.scores', CARDS, 'here: must produce list<Card>, but produces list<int>'],
		['one item where a list is needed', 'context.top', CARDS, 'here: must produce list<Card>, but produces Card'],
		['a list where one item is needed', 'context.deck', CARD, 'here: must produce Card, but produces list<Card>'],
		['a fraction where a whole number is needed: CEL does not convert', '1.5', INT, 'here: must produce int, but produces double'],
		['null, which no type holds', 'null', INT, 'here: must produce int, but produces null'],
		// `dyn` turns type checking off for a value. Accepting it would let anything through.
		['a value whose type was hidden with `dyn`', 'dyn(context.currentActorIndex)', INT, 'here: must produce int, but produces dyn'],
		['a list hidden with `dyn`', 'dyn(context.scores)', ACTORS, 'here: must produce list<int>, but produces dyn'],
	])('refuses %s', (_label, expression, expected, reason) => {
		expect(produces({ expression, expected })).toEqual([reason]);
	});

	it('reports an expression that does not compile as CEL does, not as a wrong type', () => {
		expect(produces({ expression: 'context.nowhere', expected: BOOL })).toEqual(['here: No such key: nowhere']);
		expect(produces({ expression: 'random(0, 1) == 0', expected: BOOL })).toEqual([`here: ${IMPURE_ONLY_IN_ASSIGNS}`]);
	});

	it('checks an expression that ends in a comment', () => {
		expect(produces({ expression: 'context.currentActorIndex == 0 // who acts now', expected: BOOL })).toEqual([]);
		expect(produces({ expression: 'context.currentActorIndex // who acts now', expected: BOOL })).toEqual(['here: must produce bool, but produces int']);
	});

	it('checks an expression with operators of low precedence as one whole', () => {
		expect(produces({ expression: 'context.over || context.currentActorIndex == 0', expected: BOOL })).toEqual([]);
		expect(produces({ expression: 'context.over ? 1 : 2', expected: INT })).toEqual([]);
		expect(produces({ expression: 'context.over ? 1 : 2', expected: BOOL })).toEqual(['here: must produce bool, but produces int']);
	});

	it('reads the variables of the CEL definition it is given', () => {
		expect(produces({ expression: 'action.count > actorIndex', expected: BOOL, celDefinition: main })).toEqual([]);
		expect(produces({ expression: 'action.count > actorIndex', expected: BOOL })).toEqual(['here: Unknown variable: action']);
		expect(produces({ expression: "state == 'start'", expected: BOOL, celDefinition: view })).toEqual([]);
	});

	it('is not confused by a variable that has the name it would use for its own', () => {
		// To compare types it declares a variable named `expected`. A CEL definition that already has one keeps its own.
		const celDefinition = celDefinitionWith({ celDefinition: init, variables: { expected: STRING, expected_: STRING } });
		expect(produces({ expression: "expected == 'x' && expected_ == 'y'", expected: BOOL, celDefinition })).toEqual([]);
		expect(produces({ expression: 'expected', expected: INT, celDefinition })).toEqual(['here: must produce int, but produces string']);
	});
});
