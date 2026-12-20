/** The bodies of the functions the system provides, as the CEL library calls them. */
import { describe, expect, it } from 'vitest';
import { BUILT_IN_FUNCTIONS } from '../../definitions/index.ts';
import { type Draw, builtInBodies } from '../builtins.ts';
import { type RandomState, seedRandom } from '../random.ts';

/** A random state held for the length of a test, as a compiled expression is given one for the length of an evaluation. */
const holding = (seed: ReadonlyArray<number>) => {
	const held = { state: seedRandom(seed), draws: 0 };
	const draw: Draw = (drawFrom) => {
		const drawn = drawFrom(held.state);
		held.state = drawn.state;
		held.draws += 1;
		return drawn.value;
	};
	return { held, bodies: builtInBodies(draw) as Record<string, (...parameters: Array<any>) => any> };
};

const SHUFFLE = 'shuffle(list<A>): list<A>';
const RANDOM = 'random(int, int): int';
const SUM_INTS = 'sum(list<int>): int';
const SUM_DOUBLES = 'sum(list<double>): double';

describe('builtInBodies', () => {
	it('has a body for every signature the definitions give CEL, and no other', () => {
		const signatures = Object.values(BUILT_IN_FUNCTIONS).flatMap((fn) => [...fn.signatures]);
		expect(Object.keys(holding([1]).bodies).sort()).toEqual([...signatures].sort());
	});
});

describe('sum', () => {
	const { held, bodies } = holding([1]);

	it.each<readonly [string, ReadonlyArray<bigint>, bigint]>([
		['some whole numbers', [1n, 2n, 3n], 6n],
		['one number', [7n], 7n],
		['negative numbers', [5n, -8n], -3n],
		['no numbers at all: zero, as a whole number', [], 0n],
		['numbers past what JSON holds exactly, which CEL still holds', [9007199254740991n, 9007199254740991n], 18014398509481982n],
	])('of %s', (_label, numbers, expected) => {
		expect(bodies[SUM_INTS]?.(numbers)).toBe(expected);
	});

	it('fails past what CEL holds, as its own `+` does', () => {
		const most = 2n ** 63n - 1n;
		expect(bodies[SUM_INTS]?.([most])).toBe(most);
		expect(() => bodies[SUM_INTS]?.([most, 1n])).toThrow('integer overflow: 9223372036854775808');
		expect(() => bodies[SUM_INTS]?.([-most, -2n])).toThrow('integer overflow: -9223372036854775809');
	});

	it.each<readonly [string, ReadonlyArray<number>, number]>([
		['some fractions', [1.5, 2.5], 4],
		['one fraction', [0.25], 0.25],
		['no numbers at all: zero, as a fraction', [], 0],
	])('of %s', (_label, numbers, expected) => {
		expect(bodies[SUM_DOUBLES]?.(numbers)).toBe(expected);
	});

	it('is pure: it draws nothing', () => {
		bodies[SUM_INTS]?.([1n, 2n]);
		bodies[SUM_DOUBLES]?.([1.5]);
		expect(held.draws).toBe(0);
	});
});

describe('random', () => {
	it('gives a whole number as CEL holds one, within the range, both ends included', () => {
		const { bodies } = holding([1, 2, 3, 4]);
		const values = Array.from({ length: 300 }, () => bodies[RANDOM]?.(1n, 6n) as bigint);
		expect(values.every((value) => typeof value === 'bigint' && value >= 1n && value <= 6n)).toBe(true);
		expect(new Set(values).size).toBe(6);
	});

	it('draws from the state it finds and leaves the state after', () => {
		const first = holding([1, 2, 3, 4]);
		const before: RandomState = first.held.state;
		const one = first.bodies[RANDOM]?.(0n, 1_000_000n);
		const two = first.bodies[RANDOM]?.(0n, 1_000_000n);
		expect(first.held.state).not.toEqual(before);
		expect(two).not.toBe(one);
		// The same seed gives the same two numbers again.
		const again = holding([1, 2, 3, 4]);
		expect([again.bodies[RANDOM]?.(0n, 1_000_000n), again.bodies[RANDOM]?.(0n, 1_000_000n)]).toEqual([one, two]);
	});

	it.each<readonly [string, bigint, bigint, string]>([
		['a range that is upside down', 6n, 1n, 'random(6, 1): the first number must not be greater than the second'],
		['a range wider than the generator covers', 0n, 2n ** 32n, 'random(0, 4294967296): the range is wider than 4294967296 numbers'],
		['an end past what can be drawn exactly', 0n, 2n ** 60n, 'both ends must be whole numbers'],
	])('refuses %s, and draws nothing', (_label, min, max, message) => {
		const { held, bodies } = holding([1]);
		expect(() => bodies[RANDOM]?.(min, max)).toThrow(message);
		expect(held.draws).toBe(0);
	});
});

describe('shuffle', () => {
	const cards = ['a', 'b', 'c', 'd', 'e', 'f'];

	it('gives a new list with the same items, and leaves the list it was given alone', () => {
		const { bodies } = holding([1, 2, 3, 4]);
		const given = [...cards];
		const result = bodies[SHUFFLE]?.(given) as Array<string>;
		expect(result).not.toBe(given);
		expect(given).toEqual(cards);
		expect([...result].sort()).toEqual(cards);
	});

	it('gives the same order for the same seed, and another for another', () => {
		const order = (seed: ReadonlyArray<number>) => holding(seed).bodies[SHUFFLE]?.(cards);
		expect(order([1, 2, 3, 4])).toEqual(order([1, 2, 3, 4]));
		expect(order([5, 6, 7, 8])).not.toEqual(order([1, 2, 3, 4]));
	});

	it('leaves the state after, so the next shuffle differs', () => {
		const { held, bodies } = holding([1, 2, 3, 4]);
		const first = bodies[SHUFFLE]?.(cards);
		const second = bodies[SHUFFLE]?.(cards);
		expect(held.draws).toBe(2);
		expect(second).not.toEqual(first);
	});

	it('shuffles a list of anything, such as lists', () => {
		const { bodies } = holding([1]);
		const hands = [[1n], [2n, 3n], []];
		const result = bodies[SHUFFLE]?.(hands) as Array<unknown>;
		expect(result).toHaveLength(3);
		expect(hands.every((hand) => result.includes(hand))).toBe(true);
	});

	it('gives an empty list for an empty list', () => {
		expect(holding([1]).bodies[SHUFFLE]?.([])).toEqual([]);
	});
});
