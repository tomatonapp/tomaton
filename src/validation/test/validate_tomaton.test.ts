import { Effect } from 'effect';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { InvalidTomaton } from '../../failure.ts';
import type { CelObjectSchema, CelValueSchema } from '../../types/cel_schema.ts';
import type { GivenDefinitionLimits } from '../../types/limits.ts';
import type { Expression, State, TomatonDefinition } from '../../types/tomaton_types.ts';
import { validateTomatonEffect } from '../validate_tomaton.ts';

const integer = { type: 'integer' } as const;
const text = { type: 'string' } as const;
const refTo = (name: string) => ({ $ref: `#/$defs/${name}` });
const listOf = (items: CelValueSchema): CelValueSchema => ({ type: 'array', items });
const objectOf = (properties: Readonly<Record<string, CelValueSchema>>): CelObjectSchema => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

const as = (expression: string, ...scope: ReadonlyArray<string>): Expression => ({ expression, scope });
const TO_FINAL = as('to.final', 'to');
/** A state that does nothing and ends. */
const ENDS: State = { assigns: [], next: TO_FINAL };

/** Actors each choose a card, one by one. */
const DEFINITION: TomatonDefinition = {
	// `Hand` comes before the `Card` it uses, since the order says nothing.
	$defs: { Hand: objectOf({ cards: listOf(refTo('Card')) }), Card: objectOf({ suit: text, rank: integer }) },
	context: objectOf({ hands: listOf(refTo('Hand')), top: refTo('Card'), chosen: listOf(integer), grid: listOf(listOf(integer)), score: integer, share: { type: 'number' }, isDone: { type: 'boolean' } }),
	input: objectOf({ actorIndex: integer, card: refTo('Card') }),
	functions: { best: { parameters: [listOf(refTo('Card')), integer], returns: refTo('Card') } },
	states: { start: ENDS },
	extractors: {},
};

/** Nothing declared but what must be there. */
const BARE: TomatonDefinition = { $defs: {}, context: objectOf({}), input: objectOf({}), functions: {}, states: { start: ENDS }, extractors: {} };

/** Everything one pass finds wrong in a definition, each as `path: message`. */
const mistakesOf = (definition: unknown): ReadonlyArray<string> =>
	Effect.runSync(validateTomatonEffect({ definition }).pipe(Effect.match({ onSuccess: () => [], onFailure: ({ mistakes }) => mistakes.map(({ path, message }) => `${path}: ${message}`) })));

/** The same, with these states. */
const mistakesIn = ({ states, functions = DEFINITION.functions }: { readonly states: Readonly<Record<string, unknown>>; readonly functions?: TomatonDefinition['functions'] }) =>
	mistakesOf({ ...DEFINITION, functions, states });

const mistakesInValue = ({ path = as('ctx.score', 'ctx'), value }: { readonly path?: Expression; readonly value: Expression }) =>
	mistakesIn({ states: { start: { assigns: [{ path, value }], next: TO_FINAL } } });
const mistakesInPath = (path: Expression) => mistakesInValue({ path, value: as('1') });
const mistakesInNext = (next: Expression) => mistakesIn({ states: { start: { assigns: [], next }, wait: ENDS } });

it('takes any JSON, gives a valid definition with its type, and needs no code of the functions', () => {
	expectTypeOf(validateTomatonEffect).returns.toEqualTypeOf<Effect.Effect<TomatonDefinition, InvalidTomaton>>();
	const json: unknown = JSON.parse(JSON.stringify(DEFINITION));
	expect(Effect.runSync(validateTomatonEffect({ definition: json }))).toStrictEqual(DEFINITION);
	expect(mistakesOf(BARE)).toEqual([]);
});

describe('the limits', () => {
	const mistakesWithin = ({ limits, value, names = [] }: { readonly limits?: GivenDefinitionLimits; readonly value: string; readonly names?: ReadonlyArray<string> }) => {
		const input = objectOf(Object.fromEntries(names.map((name) => [name, integer])));
		const definition = { ...DEFINITION, input, states: { start: { assigns: [{ path: as('ctx.score', 'ctx'), value: as(value) }], next: TO_FINAL } } };
		return Effect.runSync(validateTomatonEffect({ definition, limits }).pipe(Effect.match({ onSuccess: () => [], onFailure: ({ mistakes }) => mistakes.map(({ message }) => message) })));
	};

	it.each([
		{ limits: { expression: { length: 9 } }, value: '1+1+1+1+1+1', says: 'an expression must have 9 characters or fewer' },
		{ limits: { expression: { nodes: 10 } }, value: '1+1+1+1+1+1', says: 'has more than 10 parts' },
		{ limits: { expression: { depth: 10 } }, value: `${'('.repeat(11)}1${')'.repeat(11)}`, says: 'has more than 10 levels inside each other' },
		{ limits: { expression: { listItems: 2 } }, value: '[1, 2, 3][0]', says: 'has more than 2 items in a list' },
		{ limits: { expression: { mapEntries: 1 } }, value: '{1: 1, 2: 2}[1]', says: 'has more than 1 entries in a map' },
		{ limits: { expression: { arguments: 1 } }, value: 'f(1, 2)', says: 'has more than 1 arguments in a call' },
	])('are those of the caller: $says', ({ limits, value, says }) => {
		expect(mistakesWithin({ limits, value })).toEqual([says]);
	});

	it('leave room for our own expression, which compares two types, at their smallest', () => {
		expect(mistakesWithin({ limits: { expression: { nodes: 10, depth: 10, listItems: 1, mapEntries: 1, arguments: 1 } }, value: '"a"' })).toEqual(['must give int, but gives string']);
	});

	it('throw when one cannot be a limit, which is no mistake of the definition', () => {
		expect(() => mistakesWithin({ limits: { expression: { depth: -1 } }, value: '1' })).toThrow('limits.expression.depth must be a whole number of 10 or more');
	});

	it('have a default where the caller gives none', () => {
		const [fits, tooLong] = ['a'.repeat(1_000), 'a'.repeat(1_001)];
		expect(mistakesWithin({ value: '1', names: [fits] })).toEqual([]);
		expect(mistakesWithin({ value: '1', names: [tooLong] })).toEqual(['a name must have 1000 characters or fewer']);
		expect(mistakesWithin({ limits: { name: { length: 1_001 } }, value: '1', names: [tooLong] })).toEqual([]);
		expect(mistakesWithin({ value: `1${' '.repeat(2_000)}` })).toEqual(['an expression must have 2000 characters or fewer']);
	});
});

it('tells all that one pass finds wrong, and makes the next only when it finds nothing', () => {
	const unfitting = { extractors: { score: { ...as('"1"'), returns: integer } } };
	const notCompiling = { ...unfitting, states: { start: { assigns: [], next: as('to.nowhere', 'to') } } };
	const wrongType = { ...notCompiling, input: objectOf({ card: refTo('Crad') }) };
	const wrongForm = { ...wrongType, functions: undefined, more: 1, context: objectOf({ 'a b': integer }) };
	const placesOf = (changed: object) => mistakesOf({ ...DEFINITION, ...changed }).map((mistake) => mistake.split(':')[0]).sort();
	expect(placesOf(wrongForm)).toEqual(['context.properties.a b', 'functions', 'more']);
	expect(placesOf(wrongType)).toEqual(['input.properties.card']);
	expect(placesOf(notCompiling)).toEqual(['states.start.next']);
	expect(placesOf(unfitting)).toEqual(['extractors.score']);
});

describe('the form', () => {
	it.each([
		{ changed: { context: objectOf({ score: { type: 'null' } as never }) }, says: 'context.properties.score: must have a "$ref", or a "type" that is one of integer' },
		{ changed: { context: objectOf({ score: { type: 'integer', multipleOf: 2 } as never }) }, says: 'context.properties.score.multipleOf: Expected no excess property' },
		{ changed: { states: { wait: ENDS } }, says: 'states.start: Missing key' },
		{ changed: { states: { start: { assigns: [{ path: as('ctx.score', 'ctx'), value: '1' }], next: TO_FINAL } } }, says: 'states.start.assigns[0].value: ' },
		{ changed: { extractors: { isDone: as('ctx.isDone', 'ctx') } }, says: 'extractors.isDone.returns: Missing key' },
	])('is refused: $says', ({ changed, says }) => {
		expect(mistakesOf({ ...DEFINITION, ...changed })).toEqual([expect.stringContaining(says)]);
	});
});

describe('the names', () => {
	const signature = { parameters: [], returns: integer };

	it.each([
		{ at: '$defs', holding: (name: string) => ({ $defs: { [name]: objectOf({}) } }) },
		{ at: '$defs.Card.properties', holding: (name: string) => ({ $defs: { Card: objectOf({ [name]: integer }) } }) },
		{ at: 'context.properties', holding: (name: string) => ({ context: objectOf({ [name]: integer }) }) },
		{ at: 'input.properties', holding: (name: string) => ({ input: objectOf({ [name]: integer }) }) },
		{ at: 'functions', holding: (name: string) => ({ functions: { [name]: signature } }) },
		{ at: 'states', holding: (name: string) => ({ states: { start: ENDS, [name]: ENDS } }) },
		{ at: 'extractors', holding: (name: string) => ({ extractors: { [name]: { ...as('1'), returns: integer } } }) },
	])('are written by one rule in $at', ({ at, holding }) => {
		for (const name of ['in', 'a b', '_wanted', 'toString']) {
			expect(mistakesOf({ ...BARE, ...holding(name) })).toEqual([expect.stringContaining(`${at}.${name}: `)]);
		}
	});

	it.each(['list', 'map', 'ast', 'CelNamespace'])('refuses a type named %s, which the CEL library does not take', (name) => {
		expect(mistakesOf({ ...DEFINITION, $defs: { ...DEFINITION.$defs, [name]: objectOf({}) } })).toEqual([expect.stringContaining(`$defs.${name}: `)]);
	});

	it('lets a type have the name of one of ours without its "_"', () => {
		const $defs = { ...DEFINITION.$defs, Context: objectOf({ score: integer }), To: objectOf({}), StateName: objectOf({}) };
		const extractors = { own: { ...as('Context(ctx.score)', 'ctx', 'Context'), returns: refTo('Context') } };
		expect(mistakesOf({ ...DEFINITION, $defs, extractors })).toEqual([]);
	});

	it('refuses ctx and to as an input or a function, which an expression could never use', () => {
		expect(mistakesOf({ ...BARE, input: objectOf({ ctx: integer, to: integer }) })).toEqual([
			'input.properties.ctx: is a name of ours: in an expression it is the context',
			'input.properties.to: is a name of ours: in an expression it is the states to go to',
		]);
		expect(mistakesOf({ ...BARE, functions: { to: { parameters: [], returns: integer } } })).toEqual(['functions.to: is a name of ours: in an expression it is the states to go to']);
	});

	it('lets a field, a state and an extractor be called to, which an expression reads otherwise', () => {
		const definition = { ...BARE, context: objectOf({ to: integer, ctx: integer }), states: { start: { assigns: [], next: as('to.to', 'to') }, to: ENDS }, extractors: { to: { ...as('ctx.to + ctx.ctx', 'ctx'), returns: integer } } };
		expect(mistakesOf(definition)).toEqual([]);
	});

	it('refuses a function with the name of an input, also when no expression uses it', () => {
		expect(mistakesOf({ ...DEFINITION, input: objectOf({ best: integer }) })).toEqual(['functions.best: is the name of an input too: give one of them another']);
	});

	it('tells a type from everything else by its first letter', () => {
		expect(mistakesOf({ ...BARE, $defs: { shuffle: objectOf({}) } })).toEqual([expect.stringMatching(/^\$defs\.shuffle: .*start with a capital letter$/)]);
		expect(mistakesOf({ ...BARE, functions: { Card: { parameters: [], returns: integer } } })).toEqual([expect.stringMatching(/^functions\.Card: .*only a type starts with a capital$/)]);
		expect(mistakesOf({ ...BARE, input: objectOf({ Card: integer }) })).toEqual([expect.stringMatching(/^input\.properties\.Card: .*only a type starts with a capital$/)]);
	});

	it('lets an input be called context, which expressions write as ctx', () => {
		const start = { assigns: [{ path: as('ctx.score', 'ctx'), value: as('context + ctx.score', 'context', 'ctx') }], next: TO_FINAL };
		expect(mistakesOf({ ...DEFINITION, input: objectOf({ context: integer }), states: { start } })).toEqual([]);
	});

	it('lets a field, a state and an extractor have a name that is taken elsewhere', () => {
		const definition = { ...DEFINITION, context: objectOf({ size: integer, best: integer }), states: { start: ENDS, best: ENDS, size: ENDS }, extractors: { best: { ...as('1'), returns: integer } } };
		expect(mistakesOf(definition)).toEqual([]);
	});

	it('refuses a type of one letter, which CEL reads as any type', () => {
		expect(mistakesOf({ ...BARE, $defs: { A: objectOf({}) } })).toEqual(['$defs.A: the name of a type needs two letters or more: CEL reads one letter as any type']);
	});

	it('takes a state written as any other name, and has none named final', () => {
		expect(mistakesIn({ states: { start: { assigns: [], next: as('to.takeOne', 'to') }, takeOne: ENDS, round_2: ENDS } })).toEqual([]);
		expect(mistakesIn({ states: { start: ENDS, final: ENDS } })).toEqual(['states.final: is a place to go to, and no state']);
	});
});

describe('the types', () => {
	it('may be used twice', () => {
		const $defs = { Table: objectOf({ hand: refTo('Hand'), card: refTo('Card') }), ...DEFINITION.$defs };
		expect(mistakesOf({ ...DEFINITION, $defs })).toEqual([]);
	});

	it.each([
		{ $defs: { Node: objectOf({ children: listOf(refTo('Node')) }) }, path: '$defs.Node.properties.children' },
		{ $defs: { Aa: objectOf({ b: refTo('Bb') }), Bb: objectOf({ c: refTo('Cc') }), Cc: objectOf({ a: refTo('Aa') }) }, path: '$defs.Cc.properties.a' },
	])('may not contain themselves, through others too: $path', ({ $defs, path }) => {
		expect(mistakesOf({ ...BARE, $defs })).toEqual([expect.stringMatching(/contains itself/)]);
		expect(mistakesOf({ ...BARE, $defs })[0]).toContain(`${path}: `);
	});

	it('that are not there are refused, with the place that refers to one', () => {
		expect(mistakesOf({ ...BARE, context: objectOf({ top: listOf(refTo('Crad')) }) })).toEqual(['context.properties.top: there is no type "Crad" in "$defs"']);
	});

	it('have no optional field, and require none there is not', () => {
		expect(mistakesOf({ ...DEFINITION, input: { ...DEFINITION.input, required: ['card', 'other'] } })).toEqual([
			expect.stringContaining('input.required: must list every field, and "actorIndex" is left out'),
			expect.stringContaining('input.required: lists "other"'),
		]);
	});

	it.each([
		{ parameters: [], returns: { type: 'any', name: 'A' } },
		{ parameters: [{ type: 'array', items: { type: 'any', name: 'A' } }], returns: { type: 'array', items: { type: 'any', name: 'B' } } },
	])('of a function: any type it gives is one a parameter has: $returns', (signature) => {
		expect(mistakesOf({ ...BARE, functions: { make: signature } })).toEqual([expect.stringMatching(/^functions\.make\.returns: .*which no parameter has/)]);
	});
});

describe('the expressions', () => {
	it('fit', () => {
		const definition: TomatonDefinition = {
			...DEFINITION,
			states: {
				start: {
					assigns: [
						{ path: as('ctx.chosen[actorIndex]', 'ctx', 'actorIndex'), value: as('card.rank', 'card') },
						{ path: as('ctx.top', 'ctx'), value: as('best(ctx.hands[actorIndex].cards, 2)', 'ctx', 'best', 'actorIndex') },
					],
					next: as('ctx.isDone ? to.final : to.wait', 'ctx', 'to'),
				},
				wait: { assigns: [], next: as('ctx.score > 3 ? to.wait : to.final', 'ctx', 'to') },
			},
			extractors: {
				isDone: { ...as('ctx.isDone', 'ctx'), returns: { type: 'boolean' } },
				ranks: { ...as('ctx.hands.map(hand, hand.cards.map(card, card.rank))', 'ctx'), returns: listOf(listOf(integer)) },
				nothing: { ...as('[]'), returns: listOf(refTo('Card')) },
			},
		};
		expect(mistakesOf(definition)).toEqual([]);
	});

	it.each([
		{ why: 'do not compile', path: as('ctx.scroe', 'ctx'), value: as('1 +'), next: as('to.wiat', 'to'), isDone: as('nobody'), places: ['.assigns[0].path', '.assigns[0].value', '.next'] },
		{ why: 'do not fit', path: as('ctx.score', 'ctx'), value: as('"1"'), next: as('1'), isDone: as('ctx.score', 'ctx'), places: ['.assigns[0].value', '.next'] },
	])('that $why are told of all at once, each with its place', ({ path, value, next, isDone, places }) => {
		const mistakes = mistakesOf({ ...DEFINITION, states: { start: { assigns: [{ path, value }], next } }, extractors: { isDone: { ...isDone, returns: { type: 'boolean' } } } });
		expect(mistakes.map((mistake) => mistake.split(':')[0])).toEqual([...places.map((place) => `states.start${place}`), 'extractors.isDone']);
	});

	describe('the scope of an expression', () => {
		it.each([
			{ value: as('actorIndex'), says: 'uses "actorIndex" and does not list it' },
			{ value: as('best([], 1).rank'), says: 'uses "best" and does not list it' },
			{ value: as('Card("S", actorIndex).rank'), says: 'uses "Card", "actorIndex" and does not list them' },
			{ value: as('nobody'), says: 'Unknown variable: nobody' },
			{ value: as('actor', 'actor'), says: 'there is no definition "actor"' },
			{ value: as('1', 'toString'), says: 'there is no definition "toString"' },
			{ value: as('ctx.score'), says: 'uses "ctx" and does not list it' },
			{ value: as('ctx.score + actorIndex'), says: 'uses "ctx", "actorIndex" and does not list them' },
			{ value: as('1', 'to'), says: '"to" can be listed only in a `next`' },
			{ value: as('to.final', 'to'), says: '"to" can be listed only in a `next`' },
			{ value: as('to.final'), says: 'Unknown variable: to' },
		])('refuses $value.expression with $value.scope', ({ value, says }) => {
			const mistakes = mistakesInValue({ value });
			expect(mistakes).toHaveLength(1);
			expect(mistakes[0]).toContain('states.start.assigns[0].value: ');
			expect(mistakes[0]).toContain(says);
		});
	});

	it('may list a name they do not use, and none twice', () => {
		expect(mistakesInValue({ value: as('actorIndex', 'actorIndex', 'best') })).toEqual([]);
		expect(mistakesInValue({ value: as('actorIndex', 'actorIndex', 'actorIndex') })).toEqual(['states.start.assigns[0].value.scope: Expected an array with unique items']);
	});

	it('of an extractor may have an input, and never to', () => {
		const mistakes = (expression: Expression) => mistakesOf({ ...DEFINITION, extractors: { own: { ...expression, returns: integer } } });
		expect(mistakes(as('actorIndex', 'actorIndex'))).toEqual([]);
		expect(mistakes(as('actorIndex'))).toEqual(['extractors.own: uses "actorIndex" and does not list it']);
		expect(mistakes(as('1', 'to'))).toEqual(['extractors.own: "to" can be listed only in a `next`']);
	});

	describe('a path', () => {
		it.each([as('ctx.score', 'ctx'), as('ctx.grid[0][actorIndex]', 'ctx', 'actorIndex'), as('ctx.hands[ctx.chosen[0]].cards[1].rank', 'ctx')])('may be $expression', (path) => {
			expect(mistakesInPath(path)).toEqual([]);
		});

		it.each([as('ctx', 'ctx'), as('actorIndex', 'actorIndex'), as('card.rank', 'card'), as('ctx.score + 1', 'ctx'), as('best(ctx.hands[0].cards, 1).rank', 'ctx', 'best')])(
			'may not be $expression, which is no place in the context',
			(path) => {
				expect(mistakesInPath(path)[0]).toContain('must name a place inside the context');
			},
		);

		it.each([as('ctx["score"]', 'ctx')])('may not be $expression, whose index is no whole number', (path) => {
			expect(mistakesInPath(path)[0]).toContain('must be a whole number');
		});
	});

	describe('a value', () => {
		it.each([
			{ at: 'ctx.score', value: as('"1"'), gives: 'must give int, but gives string' },
			{ at: 'ctx.share', value: as('1'), gives: 'must give double, but gives int' },
			{ at: 'ctx.score', value: as('null'), gives: 'must give int, but gives null' },
			{ at: 'ctx.hands[0].cards', value: as('ctx.chosen', 'ctx'), gives: 'must give list<Card>, but gives list<int>' },
			{ at: 'ctx.score', value: as('[] + ["a"] == [] ? [] : [[]]'), gives: 'must give int, but gives list<list<T>>' },
			{ at: 'ctx.score', value: as('ctx', 'ctx'), gives: 'must give int, but gives the whole context' },
		])('that gives another type is refused at $at: $value.expression', ({ at, value, gives }) => {
			expect(mistakesInValue({ path: as(at, 'ctx'), value })).toEqual([expect.stringContaining(gives)]);
		});

		it('may be an empty list, and may end with a comment', () => {
			expect(mistakesInValue({ path: as('ctx.grid', 'ctx'), value: as('[] // none') })).toEqual([]);
		});
	});

	describe('a function of any type', () => {
		const anyA = { type: 'any', name: 'A' } as const;
		const anyB = { type: 'any', name: 'B' } as const;
		const functions: TomatonDefinition['functions'] = {
			shuffle: { parameters: [{ type: 'array', items: anyA }], returns: { type: 'array', items: anyA } },
			pick: { parameters: [{ type: 'array', items: anyA }], returns: anyA },
			sortBy: { parameters: [{ type: 'array', items: anyA }, { type: 'array', items: anyB }], returns: { type: 'array', items: anyA } },
			contains: { parameters: [{ type: 'array', items: anyA }, anyA], returns: { type: 'boolean' } },
		};
		const mistakes = ({ at, value }: { readonly at: string; readonly value: Expression }) =>
			mistakesIn({ functions, states: { start: { assigns: [{ path: as(at, 'ctx'), value }], next: TO_FINAL } } });

		it.each([
			{ at: 'ctx.hands[0].cards', value: as('shuffle(ctx.hands[0].cards)', 'ctx', 'shuffle') },
			{ at: 'ctx.chosen', value: as('shuffle(ctx.chosen)', 'ctx', 'shuffle') },
			{ at: 'ctx.grid', value: as('shuffle(ctx.grid)', 'ctx', 'shuffle') },
			{ at: 'ctx.top', value: as('pick(ctx.hands).cards[0]', 'ctx', 'pick') },
			{ at: 'ctx.hands', value: as('sortBy(ctx.hands, ["b", "a"])', 'ctx', 'sortBy') },
			{ at: 'ctx.isDone', value: as('contains(ctx.chosen, 1)', 'ctx', 'contains') },
		])('gives the type it was handed: $value.expression', ({ at, value }) => {
			expect(mistakes({ at, value })).toEqual([]);
		});

		it.each([
			{ at: 'ctx.chosen', value: as('shuffle(ctx.hands)', 'ctx', 'shuffle'), says: 'must give list<int>, but gives list<Hand>' },
			{ at: 'ctx.isDone', value: as('contains(ctx.chosen, "a")', 'ctx', 'contains'), says: 'contains(list<int>, string)' },
			{ at: 'ctx.chosen', value: as('shuffle(1)', 'shuffle'), says: 'shuffle(int)' },
		])('is held to it: $value.expression', ({ at, value, says }) => {
			expect(mistakes({ at, value })).toEqual([expect.stringContaining(says)]);
		});
	});

	it.each([as('ctx.top == card', 'ctx', 'card'), as('ctx.top != card', 'ctx', 'card'), as('card in ctx.hands[0].cards', 'ctx', 'card'), as('ctx.hands[0] == ctx.hands[1]', 'ctx')])('compare two objects: $expression', (value) => {
		expect(mistakesInValue({ path: as('ctx.isDone', 'ctx'), value })).toEqual([]);
	});

	it.each(['ctx == ctx', 'ctx.top == ctx.hands[0]'])('do not compare the context, nor objects of two types: %s', (expression) => {
		expect(mistakesInValue({ path: as('ctx.isDone', 'ctx'), value: as(expression, 'ctx') })).toEqual([expect.stringContaining('no such overload')]);
	});

	it('build an object of a type they list', () => {
		const value = as('Hand([Card("S", actorIndex + 1)]).cards[0]', 'Hand', 'Card', 'actorIndex');
		expect(mistakesInValue({ path: as('ctx.top', 'ctx'), value })).toEqual([]);
	});

	it('refuse an object that is built wrong', () => {
		expect(mistakesInValue({ path: as('ctx.top', 'ctx'), value: as('Card("S")', 'Card') })).toEqual([expect.stringContaining("found no matching overload for 'Card(string)'")]);
	});

	it('tell a wrong `next` in words, and not by our own names', () => {
		expect(mistakesInNext(as('1'))).toEqual(['states.start.next: must give a state name, but gives int']);
		expect(mistakesInNext(as('to', 'to'))).toEqual(['states.start.next: must give a state name, but gives "to" itself']);
	});

	it('refuse a `next` that does not list to', () => {
		expect(mistakesInNext(as('to.final'))).toEqual(['states.start.next: uses "to" and does not list it']);
	});

	it('refuse a `next` whose state is not known before it runs', () => {
		expect(mistakesInNext(as('to[ctx.top.suit]', 'ctx', 'to'))).toEqual(['states.start.next: must give a state name, but gives dyn']);
		expect(mistakesInNext(as('to["wait"]', 'to'))).toEqual([]);
	});

	it.each([as('to.wiat', 'to'), as('to.start', 'to'), as('"wait"'), as('to', 'to'), as('ctx.isDone ? to.wait : to.wiat', 'ctx', 'to'), as('to.wait == to.wait ? to.wait : to.final', 'to')])('refuse a `next` that names no state: $expression', (next) => {
		expect(mistakesInNext(next)).toEqual([expect.stringMatching(/^states\.start\.next: /)]);
	});
});
