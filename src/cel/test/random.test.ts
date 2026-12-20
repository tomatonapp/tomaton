/** Seeded randomness: the same state always draws the same, and every outcome is as likely as another. */
import { describe, expect, it } from 'vitest';
import { type RandomState, randomInt, seedRandom, shuffled } from '../random.ts';

const SEED = [1, 2, 3, 4];
const isUint32 = (value: number): boolean => Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;

/** `count` numbers drawn one after another from `min` to `max`, starting at `state`. */
const draws = ({ state, min, max, count }: { readonly state: RandomState; readonly min: number; readonly max: number; readonly count: number }): ReadonlyArray<number> => {
	const values: Array<number> = [];
	let current = state;
	for (let drawn = 0; drawn < count; drawn++) {
		const next = randomInt({ state: current, min, max });
		values.push(next.value);
		current = next.state;
	}
	return values;
};

describe('seedRandom', () => {
	it('gives a state of four 32-bit unsigned numbers', () => {
		const state = seedRandom(SEED);
		expect(state).toHaveLength(4);
		expect(state.every(isUint32)).toBe(true);
	});

	it('gives the same state for the same seed', () => {
		expect(seedRandom(SEED)).toEqual(seedRandom([1, 2, 3, 4]));
	});

	it.each<readonly [string, ReadonlyArray<number>]>([
		['the next number', [1, 2, 3, 5]],
		['the same numbers in another order', [4, 3, 2, 1]],
		['one number changed by one', [2, 2, 3, 4]],
	])('gives an unrelated state for a seed that is close: %s', (_label, seed) => {
		const [first, other] = [seedRandom(SEED), seedRandom(seed)];
		expect(other).not.toEqual(first);
		// Not one of the four numbers is shared: every part of the seed reaches every part of the state.
		expect(other.filter((value, index) => value === first[index])).toEqual([]);
	});

	it('accepts a seed of zeros, which the generator itself could not start from', () => {
		const state = seedRandom([0, 0, 0, 0]);
		expect(state.some((value) => value !== 0)).toBe(true);
		expect(new Set(draws({ state, min: 0, max: 1_000_000, count: 20 })).size).toBeGreaterThan(15);
	});

	it('counts missing numbers as 0, and ignores any past the fourth', () => {
		expect(seedRandom([])).toEqual(seedRandom([0, 0, 0, 0]));
		expect(seedRandom([7])).toEqual(seedRandom([7, 0, 0, 0]));
		expect(seedRandom([1, 2, 3, 4, 99])).toEqual(seedRandom(SEED));
	});

	it('reads each number as 32 bits, so a negative or large one is still a seed', () => {
		expect(seedRandom([-1, 0, 0, 0])).toEqual(seedRandom([0xffff_ffff, 0, 0, 0]));
		expect(seedRandom([-1, 0, 0, 0]).every(isUint32)).toBe(true);
	});
});

describe('randomInt', () => {
	const state = seedRandom(SEED);

	it('gives the same number for the same state', () => {
		expect(randomInt({ state, min: 1, max: 6 })).toEqual(randomInt({ state, min: 1, max: 6 }));
	});

	it('gives the state to draw from next, which differs from the one it was given and is not changed in place', () => {
		const before = [...state];
		const drawn = randomInt({ state, min: 1, max: 6 });
		expect(drawn.state).not.toEqual(state);
		expect(drawn.state.every(isUint32)).toBe(true);
		expect([...state]).toEqual(before);
	});

	it('stays within the range, both ends included', () => {
		const values = draws({ state, min: 1, max: 6, count: 600 });
		expect(Math.min(...values)).toBe(1);
		expect(Math.max(...values)).toBe(6);
		expect(values.every(Number.isInteger)).toBe(true);
	});

	it('gives every number of the range about equally often', () => {
		const counts = new Map<number, number>();
		for (const value of draws({ state, min: 1, max: 6, count: 6_000 })) {
			counts.set(value, (counts.get(value) ?? 0) + 1);
		}
		// Each should be near 6000 / 6 = 1000.
		for (const count of counts.values()) {
			expect(Math.abs(count - 1_000)).toBeLessThan(120);
		}
	});

	it('gives the only number there is when the range is one number', () => {
		expect(draws({ state, min: 5, max: 5, count: 10 })).toEqual(Array(10).fill(5));
	});

	it.each<readonly [string, number, number]>([
		['a range below zero', -6, -1],
		['a range across zero', -3, 3],
		['a range far from zero', 1_000_000_000_000, 1_000_000_000_005],
		['the widest range there is', 0, 0xffff_ffff],
	])('draws from %s', (_label, min, max) => {
		const values = draws({ state, min, max, count: 200 });
		expect(values.every((value) => Number.isInteger(value) && value >= min && value <= max)).toBe(true);
		expect(new Set(values).size).toBeGreaterThan(1);
	});

	it.each<readonly [string, number, number, string]>([
		['a range that is upside down', 6, 1, 'random(6, 1): the first number must not be greater than the second'],
		['an end that is not whole', 1.5, 6, 'random(1.5, 6): both ends must be whole numbers'],
		['an end too large to be exact', 0, 2 ** 53, `random(0, ${2 ** 53}): both ends must be whole numbers`],
		['an end that is not a number', Number.NaN, 6, 'random(NaN, 6): both ends must be whole numbers'],
		['a range wider than the generator can cover', 0, 0x1_0000_0000, 'random(0, 4294967296): the range is wider than 4294967296 numbers'],
	])('refuses %s', (_label, min, max, message) => {
		expect(() => randomInt({ state, min, max })).toThrow(message);
	});
});

describe('shuffled', () => {
	const state = seedRandom(SEED);
	const items = [1, 2, 3, 4, 5, 6, 7, 8];

	it('gives the same order for the same state', () => {
		expect(shuffled({ state, items }).value).toEqual(shuffled({ state, items }).value);
	});

	it('keeps every item, each once', () => {
		expect([...shuffled({ state, items }).value].sort()).toEqual(items);
	});

	it('gives a copy: the list it was given is not changed', () => {
		const given = [...items];
		const { value } = shuffled({ state, items: given });
		expect(given).toEqual(items);
		expect(value).not.toBe(given);
	});

	it('gives the state to draw from next, so two shuffles in a row differ', () => {
		const first = shuffled({ state, items });
		const second = shuffled({ state: first.state, items });
		expect(first.state).not.toEqual(state);
		expect(second.value).not.toEqual(first.value);
	});

	it('gives another order for another seed', () => {
		expect(shuffled({ state: seedRandom([5, 6, 7, 8]), items }).value).not.toEqual(shuffled({ state, items }).value);
	});

	it('draws nothing for a list with no order to choose: empty, or one item', () => {
		expect(shuffled({ state, items: [] })).toEqual({ value: [], state });
		expect(shuffled({ state, items: ['only'] })).toEqual({ value: ['only'], state });
	});

	it('shuffles anything, not only numbers', () => {
		const cards = [{ rank: 1 }, { rank: 2 }, { rank: 3 }];
		const { value } = shuffled({ state, items: cards });
		expect(value).toHaveLength(3);
		// The same objects, in some order: nothing is copied but the list.
		expect(cards.every((card) => value.includes(card))).toBe(true);
	});

	it('puts every item in every position about equally often', () => {
		const counts = [0, 0, 0, 0].map(() => [0, 0, 0, 0]);
		const shuffles = 4_000;
		for (let seed = 0; seed < shuffles; seed++) {
			const { value } = shuffled({ state: seedRandom([seed, 0, 0, 0]), items: [0, 1, 2, 3] });
			for (const [position, item] of value.entries()) {
				const row = counts[item];
				if (row !== undefined) {
					row[position] = (row[position] ?? 0) + 1;
				}
			}
		}
		// Each of the sixteen counts should be near 4000 / 4 = 1000.
		for (const count of counts.flat()) {
			expect(Math.abs(count - shuffles / 4)).toBeLessThan(120);
		}
	});
});
