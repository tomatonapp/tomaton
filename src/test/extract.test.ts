import { Effect } from 'effect';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { extractEffect } from '../extract.ts';
import type { TomatonFailed } from '../failure.ts';
import { makeTomatonEffect } from '../tomaton.ts';
import type { CelObject, CelValue } from '../types/cel_schema.ts';
import type { Extractor, Implementations, TomatonDefinition } from '../types/tomaton_types.ts';
import { validateTomatonEffect } from '../validation/validate_tomaton.ts';
import { as, objectOf } from './making.ts';

const integer = { type: 'integer' } as const;
const card = { $ref: '#/$defs/Card' } as const;
const cards = { type: 'array', items: card } as const;

const CONTEXT = { stones: 5, ratio: 0.5, hands: [{ cards: [{ suit: 'S', rank: 1 }] }, { cards: [{ suit: 'H', rank: 2 }, { suit: 'D', rank: 3 }] }] };

const INPUT = { actorIndex: 1, card: { suit: 'S', rank: 3 } };

const EXTRACTORS = {
	isOver: { ...as('ctx.stones == 0', 'ctx'), returns: { type: 'boolean' } },
	hand: { ...as('ctx.hands[actorIndex].cards', 'ctx', 'actorIndex'), returns: cards },
	joker: { ...as('Card("J", ctx.stones)', 'ctx', 'Card'), returns: card },
	beats: { ...as('card.rank > ctx.hands[actorIndex].cards[0].rank', 'ctx', 'card', 'actorIndex'), returns: { type: 'boolean' } },
	turnedAround: { ...as('reversed(ctx.hands[1].cards)', 'ctx', 'reversed'), returns: cards },
	large: { ...as('9007199254740991 + ctx.stones', 'ctx'), returns: integer },
	ranks: { ...as('[1, 9007199254740991 + ctx.stones]', 'ctx'), returns: { type: 'array', items: integer } },
	few: { ...as('ctx.hands[1].cards', 'ctx'), returns: { ...cards, maxItems: 1 } },
	endless: { ...as('1e308 * 10.0'), returns: { type: 'number' } },
} as const satisfies Record<string, Extractor>;

const DEFINITION: TomatonDefinition = {
	$defs: { Card: objectOf({ suit: { type: 'string' }, rank: integer }), Hand: objectOf({ cards }) },
	context: objectOf({ stones: integer, ratio: { type: 'number' }, hands: { type: 'array', items: { $ref: '#/$defs/Hand' } } }),
	input: objectOf({ actorIndex: integer, card }),
	functions: { reversed: { parameters: [cards], returns: cards } },
	states: { start: { assigns: [], next: as('to.final', 'to') } },
	extractors: EXTRACTORS,
};
const FUNCTIONS: Implementations = { reversed: (items: ReadonlyArray<unknown>) => [...items].reverse() };
const tomatonOf = (functions: Implementations) => Effect.runSync(validateTomatonEffect({ definition: DEFINITION }).pipe(Effect.andThen(makeTomatonEffect({ definition: DEFINITION, functions }))));
const TOMATON = tomatonOf(FUNCTIONS);

interface Call {
	readonly extractors: ReadonlyArray<string>;
	readonly context?: CelObject;
	readonly input?: CelObject;
	readonly tomaton?: typeof TOMATON;
}
const extracting = ({ extractors, context = CONTEXT, input = INPUT, tomaton = TOMATON }: Call) => extractEffect({ tomaton, context, input, extractors });
const extracted = (call: Call) => Effect.runSync(extracting(call));
const failure = (call: Call) => {
	const { path, message } = Effect.runSync(Effect.flip(extracting(call)));
	return { path, message };
};

it('gives a value under each name that was asked for, and under no other', () => {
	const both = extractEffect({ tomaton: TOMATON, context: CONTEXT, input: INPUT, extractors: ['isOver', 'hand'] });
	expectTypeOf(both).toEqualTypeOf<Effect.Effect<{ readonly isOver: CelValue; readonly hand: CelValue }, TomatonFailed>>();
	expect(Effect.runSync(both)).toStrictEqual({ isOver: false, hand: [{ suit: 'H', rank: 2 }, { suit: 'D', rank: 3 }] });
	expect(extracted({ extractors: [] })).toStrictEqual({});
});

it('gives an object that is built, and what a function gives, as plain JSON', () => {
	expect(extracted({ extractors: ['joker', 'turnedAround'] })).toStrictEqual({ joker: { suit: 'J', rank: 5 }, turnedAround: [{ suit: 'D', rank: 3 }, { suit: 'H', rank: 2 }] });
});

describe('the input', () => {
	it('is read by the extractors that list its fields', () => {
		expect(extracted({ extractors: ['hand', 'beats'], input: { ...INPUT, actorIndex: 0 } })).toEqual({ hand: [{ suit: 'S', rank: 1 }], beats: true });
	});

	it.each<{ readonly why: string; readonly input: CelObject; readonly says: string }>([
		{ why: 'a field left out', input: { actorIndex: 1 }, says: '["card"]' },
		{ why: 'a field too many', input: { ...INPUT, more: 1 }, says: '["more"]' },
		{ why: 'another type', input: { ...INPUT, actorIndex: '1' }, says: '["actorIndex"]' },
		{ why: 'a field too many inside', input: { ...INPUT, card: { suit: 'S', rank: 1, more: 1 } }, says: '["card"]["more"]' },
	])('must be whole, also when no extractor reads what is wrong in it: $why', ({ input, says }) => {
		expect(failure({ extractors: ['isOver'], input })).toEqual({ path: 'input', message: expect.stringContaining(says) });
	});
});

describe('the caller', () => {
	it('keeps the context and the input as they were', () => {
		const context = structuredClone(CONTEXT);
		const input = structuredClone(INPUT);
		extracted({ extractors: ['hand', 'turnedAround'], context, input });
		expect({ context, input }).toStrictEqual({ context: CONTEXT, input: INPUT });
		expect([context, context.hands, context.hands[0], input].some(Object.isFrozen)).toBe(false);
	});

	it('is given what is plain and can be changed', () => {
		const { hand } = extracted({ extractors: ['hand'] }) as { readonly hand: ReadonlyArray<object> };
		expect([hand, hand[0]].some(Object.isFrozen)).toBe(false);
		expect(Object.getPrototypeOf(hand[0])).toBe(Object.prototype);
	});
});

describe('a failure', () => {
	it('tells the extractor that failed', () => {
		expect(failure({ extractors: ['isOver', 'hand'], input: { ...INPUT, actorIndex: 7 } })).toEqual({ path: 'extractors.hand', message: expect.stringContaining('index 7 >= size 2') });
	});

	it.each([
		{ name: 'large', says: 'a whole number from -(2^53 - 1) to 2^53 - 1' },
		{ name: 'ranks', says: 'a whole number from -(2^53 - 1) to 2^53 - 1\n  at [1]' },
		{ name: 'endless', says: 'a finite number' },
	])('tells the extractor whose value JSON cannot hold: $name', ({ name, says }) => {
		expect(failure({ extractors: [name] })).toEqual({ path: `extractors.${name}`, message: expect.stringContaining(says) });
	});

	it.each(['nope', 'constructor'])('tells a name that no extractor has: %s', (name) => {
		expect(failure({ extractors: ['isOver', name] })).toEqual({ path: 'extractors', message: `there is no extractor "${name}"` });
	});

	it('tells a context that is not what its schema says', () => {
		expect(failure({ extractors: ['isOver'], context: { ...CONTEXT, stones: '5' } })).toEqual({ path: 'context', message: expect.stringContaining('["stones"]') });
	});

	it('is told when a function changes what it is handed', () => {
		const tomaton = tomatonOf({ reversed: (items: Array<unknown>) => items.reverse() });
		expect(failure({ tomaton, extractors: ['turnedAround'] })).toEqual({ path: 'extractors.turnedAround', message: expect.stringContaining('read only') });
	});
});

it('fails on a value past the limits of the type it returns', () => {
	const { path, message } = failure({ extractors: ['few'] });
	expect(path).toBe('extractors.few');
	expect(message).toContain('a list of at most 1 items');
});
