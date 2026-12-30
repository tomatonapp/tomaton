import { Effect, Fiber } from 'effect';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { TomatonFailed } from '../failure.ts';
import { proceedEffect } from '../proceed.ts';
import { makeTomatonEffect } from '../tomaton.ts';
import type { CelObject, CelObjectSchema } from '../types/cel_schema.ts';
import type { ProceedLimits } from '../types/limits.ts';
import type { Assign, Implementations, States, TomatonDefinition } from '../types/tomaton_types.ts';
import { validateTomatonEffect } from '../validation/validate_tomaton.ts';
import { as, objectOf } from './making.ts';

const integer = { type: 'integer' } as const;
const card = { $ref: '#/$defs/Card' } as const;
const integers = { type: 'array', items: integer } as const;
const cards = { type: 'array', items: card } as const;

const NAMES = ['ctx', 'to', 'actorIndex', 'count', 'card', 'turnedAround', 'Card'];
/** An expression with the names it uses. */
const using = (expression: string) => as(expression, ...NAMES.filter((name) => new RegExp(`(?<![.\\w])${name}\\b`).test(expression)));
const assign = ([path, value]: readonly [string, string]): Assign => ({ path: using(path), value: using(value) });
const stateOf = ({ assigns = [], next = 'to.final' }: { readonly assigns?: ReadonlyArray<readonly [string, string]>; readonly next?: string }) => ({ assigns: assigns.map(assign), next: using(next) });

const CONTEXT = { stones: 5, taken: [0, 0], ratio: 0.5, isOver: false, top: { suit: 'S', rank: 1 }, cards: [{ suit: 'S', rank: 1 }, { suit: 'H', rank: 2 }] };
const INPUT = { actorIndex: 1, count: 2, card: { suit: 'D', rank: 3 } };

const DECLARED = {
	$defs: { Card: objectOf({ suit: { type: 'string' }, rank: integer }) },
	context: objectOf({ stones: integer, taken: integers, ratio: { type: 'number' }, isOver: { type: 'boolean' }, top: card, cards }) as CelObjectSchema,
	input: objectOf({ actorIndex: integer, count: integer, card }),
	functions: { turnedAround: { parameters: [{ type: 'array', items: { type: 'any', name: 'A' } }], returns: { type: 'array', items: { type: 'any', name: 'A' } } } },
	extractors: {},
} as const satisfies Omit<TomatonDefinition, 'states'>;
const FUNCTIONS: Implementations = { turnedAround: (items: ReadonlyArray<unknown>) => [...items].reverse() };

const tomatonOf = ({ states, functions = FUNCTIONS }: { readonly states: States; readonly functions?: Implementations }) => {
	const definition = { ...DECLARED, states };
	return Effect.runSync(validateTomatonEffect({ definition }).pipe(Effect.andThen(makeTomatonEffect({ definition, functions }))));
};

interface Call {
	readonly states: States;
	readonly functions?: Implementations;
	readonly context?: CelObject;
	readonly input?: CelObject;
	readonly limits?: ProceedLimits;
}
const proceeding = ({ states, functions, context = CONTEXT, input = INPUT, limits }: Call) => proceedEffect({ tomaton: tomatonOf({ states, functions }), context, input, ...(limits === undefined ? {} : { limits }) });
const after = (call: Call) => Effect.runSync(proceeding(call));
const failure = (call: Call) => {
	const { path, message } = Effect.runSync(Effect.flip(proceeding(call)));
	return { path, message };
};
/** What a tomaton of one state does. */
const start = (...assigns: ReadonlyArray<readonly [string, string]>): States => ({ start: stateOf({ assigns }) });

it('gives a context as JSON, or a TomatonFailed', () => {
	expectTypeOf(proceedEffect).returns.toEqualTypeOf<Effect.Effect<CelObject, TomatonFailed>>();
	expect(after({ states: start() })).toStrictEqual(CONTEXT);
});

describe('the assigns', () => {
	it('are done in order, each seeing what those before it wrote', () => {
		const states = start(['ctx.stones', 'ctx.stones - count'], ['ctx.taken[actorIndex]', 'ctx.stones * 10']);
		expect(after({ states })).toStrictEqual({ ...CONTEXT, stones: 3, taken: [0, 30] });
	});

	it('write an input, an object that is built, and what a function gives', () => {
		const states = start(['ctx.top', 'card'], ['ctx.cards', 'turnedAround(ctx.cards) + [Card("C", ctx.top.rank + 1)]']);
		expect(after({ states })).toStrictEqual({ ...CONTEXT, top: { suit: 'D', rank: 3 }, cards: [{ suit: 'H', rank: 2 }, { suit: 'S', rank: 1 }, { suit: 'C', rank: 4 }] });
	});

	it('write to one place alone, also when another holds the same object', () => {
		const states = start(['ctx.top', 'ctx.cards[0]'], ['ctx.top.rank', '9']);
		expect(after({ states })).toStrictEqual({ ...CONTEXT, top: { suit: 'S', rank: 9 } });
	});
});

describe('the states', () => {
	const states: States = {
		start: stateOf({ assigns: [['ctx.stones', 'ctx.stones - 1']], next: 'ctx.stones > 0 ? to.again : to.over' }),
		again: stateOf({ assigns: [['ctx.stones', 'ctx.stones - 1'], ['ctx.taken[0]', 'ctx.taken[0] + 1']], next: 'ctx.stones > 0 ? to.again : to.over' }),
		over: stateOf({ assigns: [['ctx.isOver', 'true']] }),
	};

	it('are gone through as `next` says, one of them again and again, until final', () => {
		expect(after({ states })).toStrictEqual({ ...CONTEXT, stones: 0, taken: [4, 0], isOver: true });
		expect(after({ states, context: { ...CONTEXT, stones: 1 } })).toStrictEqual({ ...CONTEXT, stones: 0, isOver: true });
	});

	it('that never end can be interrupted', async () => {
		const forever = proceeding({ states: { start: stateOf({ next: 'to.again' }), again: stateOf({ next: 'to.again' }) } });
		const fiber = Effect.runFork(forever);
		await new Promise((resolve) => setTimeout(resolve, 20));
		const exit = await Effect.runPromise(Fiber.interrupt(fiber).pipe(Effect.andThen(Fiber.await(fiber))));
		expect(exit._tag).toBe('Failure');
	});
});

describe('the caller', () => {
	it('keeps the context and the input as they were, whether it fails or not', () => {
		const context = structuredClone(CONTEXT);
		const input = structuredClone(INPUT);
		after({ states: start(['ctx.top.rank', '9'], ['ctx.cards', '[card]']), context, input });
		failure({ states: start(['ctx.top.rank', '9'], ['ctx.stones', '1 / 0']), context, input });
		expect({ context, input }).toStrictEqual({ context: CONTEXT, input: INPUT });
		expect([context, context.taken, context.cards, context.top, input, input.card].some(Object.isFrozen)).toBe(false);
	});

	it('is given what is plain and can be changed', () => {
		const { cards: given, top } = after({ states: start(['ctx.cards', 'ctx.cards + [card]']) }) as typeof CONTEXT;
		expect([given, given[0], given[2], top].some(Object.isFrozen)).toBe(false);
		expect(Object.getPrototypeOf(given[2])).toBe(Object.prototype);
	});
});

describe('the limits', () => {
	/** Goes through `start` and then `more`, once for each stone. */
	const oneStateForEachStone: States = {
		start: stateOf({ next: 'to.more' }),
		more: stateOf({ assigns: [['ctx.stones', 'ctx.stones - 1']], next: 'ctx.stones > 0 ? to.more : to.final' }),
	};
	const endless: States = { start: stateOf({ next: 'to.more' }), more: stateOf({ next: 'to.more' }) };
	const doubling: States = { start: stateOf({ next: 'to.more' }), more: stateOf({ assigns: [['ctx.isOver', 'false'], ['ctx.taken', 'ctx.taken + ctx.taken']], next: 'to.more' }) };

	it('let a call enter as many states as they say, `start` among them, and no more', () => {
		expect(after({ states: oneStateForEachStone, limits: { states: 6 } })).toMatchObject({ stones: 0 });
		expect(failure({ states: oneStateForEachStone, limits: { states: 5 } })).toEqual({ path: 'states', message: 'went through more than 5 states' });
	});

	it('end states that lead to each other without an end', () => {
		expect(failure({ states: endless, limits: { states: 100 } })).toEqual({ path: 'states', message: 'went through more than 100 states' });
	});

	it('tell the assign that makes the context too large', () => {
		expect(failure({ states: doubling, limits: { contextBytes: 10_000 } })).toEqual({ path: 'states.more.assigns[1]', message: 'the context is larger than 10000 bytes' });
	});

	it('refuse a context that is too large when it is handed in', () => {
		expect(failure({ states: start(), limits: { contextBytes: 20 } })).toEqual({ path: 'context', message: 'the context is larger than 20 bytes' });
	});

	it('limit nothing when they are left out', () => {
		expect(after({ states: oneStateForEachStone, context: { ...CONTEXT, stones: 20_000 } })).toMatchObject({ stones: 0 });
		expect(after({ states: oneStateForEachStone, limits: {} })).toMatchObject({ stones: 0 });
	});

	it('throw when one cannot be a limit, which is no failure of the tomaton', () => {
		expect(() => failure({ states: start(), limits: { states: -1 } })).toThrow('limits.states must be a whole number of 1 or more, but is -1');
	});
});

describe('a failure', () => {
	it.each([
		{ at: 'assigns[0].value', assigns: [['ctx.stones', '10 / (ctx.stones - 5)']], says: 'division by zero' },
		{ at: 'assigns[1].value', assigns: [['ctx.stones', '1'], ['ctx.stones', 'ctx.taken[7]']], says: 'index 7 >= size 2' },
		{ at: 'assigns[0].path', assigns: [['ctx.taken[count]', '1']], says: 'the index 2 is outside a list of 2' },
		{ at: 'assigns[0].path', assigns: [['ctx.taken[ctx.taken[7]]', '1']], says: 'index 7 >= size 2' },
	] as const)('tells the place $at: $says', ({ at, assigns, says }) => {
		expect(failure({ states: start(...assigns) })).toEqual({ path: `states.start.${at}`, message: expect.stringContaining(says) });
	});

	it('tells a `next`, in the state it is of', () => {
		const states = { start: stateOf({ next: 'to.wait' }), wait: stateOf({ next: 'ctx.taken[9] > 0 ? to.wait : to.final' }) };
		expect(failure({ states })).toEqual({ path: 'states.wait.next', message: expect.stringContaining('index 9 >= size 2') });
	});

	it.each([
		{ value: ['ctx.stones', '9007199254740991 + count'], says: 'a whole number from -(2^53 - 1) to 2^53 - 1\n  at ["stones"]' },
		{ value: ['ctx.ratio', '1e308 * 10.0'], says: 'a finite number\n  at ["ratio"]' },
	] as const)('tells a value that JSON cannot hold by its place in the context: $value', ({ value, says }) => {
		expect(failure({ states: start(value) })).toEqual({ path: 'context', message: expect.stringContaining(says) });
	});

	it('is told for a value that is past the range only when it is left there', () => {
		expect(after({ states: start(['ctx.stones', '9007199254740991 + count'], ['ctx.stones', 'ctx.stones % 10']) })).toMatchObject({ stones: 3 });
	});

	it('tells a context and an input that are not what they must be', () => {
		expect(failure({ states: start(), context: { ...CONTEXT, stones: '5' } }).path).toBe('context');
		expect(failure({ states: start(), input: {} }).path).toBe('input');
	});

	it('is told when a function changes what it is handed, in the first assign too', () => {
		const functions: Implementations = { turnedAround: (items: Array<unknown>) => items.reverse() };
		expect(failure({ states: start(['ctx.cards', 'turnedAround(ctx.cards)']), functions })).toEqual({ path: 'states.start.assigns[0].value', message: expect.stringContaining('read only') });
	});

	it('is told of a definition that was not validated and leads to no state', () => {
		const definition = { ...DECLARED, states: { start: { assigns: [], next: as('"wait"') } } };
		const tomaton = Effect.runSync(makeTomatonEffect({ definition, functions: FUNCTIONS }));
		expect(Effect.runSync(Effect.flip(proceedEffect({ tomaton, context: CONTEXT, input: INPUT })))).toMatchObject({ path: 'states.start.next', message: 'gives no state' });
	});
});

describe('the limits of a type', () => {
	const definition: TomatonDefinition = {
		...DECLARED,
		$defs: {},
		functions: {},
		context: objectOf({ stones: { type: 'integer', minimum: 0, maximum: 5 } }),
		input: objectOf({ count: { type: 'integer', minimum: 1 } }),
		states: start(['ctx.stones', 'ctx.stones - 10'], ['ctx.stones', 'ctx.stones + 10 - count']),
	};
	const tomaton = Effect.runSync(validateTomatonEffect({ definition }).pipe(Effect.andThen(makeTomatonEffect({ definition, functions: {} }))));
	const taking = ({ stones, count }: { readonly stones: number; readonly count: number }) => proceedEffect({ tomaton, context: { stones }, input: { count } });

	it('do not hold for what an assign writes on the way', () => {
		expect(Effect.runSync(taking({ stones: 5, count: 5 }))).toStrictEqual({ stones: 0 });
	});

	it('hold for the context that is given back, which is told by its field and not by the assign', () => {
		const { path, message } = Effect.runSync(Effect.flip(taking({ stones: 1, count: 2 })));
		expect(path).toBe('context');
		expect(message).toContain('["stones"]');
	});

	it.each([
		{ given: { stones: 6, count: 1 }, path: 'context' },
		{ given: { stones: 5, count: 0 }, path: 'input' },
	])('hold for what is handed in: $given', ({ given, path }) => {
		expect(Effect.runSync(Effect.flip(taking(given))).path).toBe(path);
	});
});
