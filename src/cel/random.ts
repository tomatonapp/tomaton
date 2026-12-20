/**
 * Seeded randomness: the generator everything random in a tomaton comes from,
 * so that the same seed and the same actions always give the same tomaton.
 *
 * Nothing here keeps anything between calls: a function is given a state and
 * gives back what it drew together with the state after. They are plain
 * functions because the CEL library calls them, through `shuffle` and
 * `random`, and expects a plain answer.
 */

/** The state of the generator, xoshiro128**: four 32-bit unsigned numbers. It is not cryptographic, so a state must stay on the server and never be sent to actors. */
export type RandomState = readonly [number, number, number, number];

/** Something drawn, and the state to draw from next. */
export interface Drawn<A> {
	readonly value: A;
	readonly state: RandomState;
}

/** How many different numbers one draw of the generator can give: 2 to the power of 32. */
const DRAWS = 0x1_0000_0000;

const rotateLeft = ({ value, bits }: { readonly value: number; readonly bits: number }): number => (value << bits) | (value >>> (32 - bits));

/** The finalizer of MurmurHash3: spreads every bit of a 32-bit number over the whole result. */
const mix = (value: number): number => {
	let hash = value >>> 0;
	hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
	hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
	return (hash ^ (hash >>> 16)) >>> 0;
};

/** One 32-bit unsigned number, and the state after. */
const next = (state: RandomState): Drawn<number> => {
	let [a, b, c, d] = state;
	const value = Math.imul(rotateLeft({ value: Math.imul(b, 5), bits: 7 }), 9) >>> 0;
	const shifted = b << 9;
	c ^= a;
	d ^= b;
	b ^= c;
	a ^= d;
	c ^= shifted;
	d = rotateLeft({ value: d, bits: 11 });
	return { value, state: [a >>> 0, b >>> 0, c >>> 0, d >>> 0] };
};

/** Turns any four 32-bit numbers into a state to start from. Missing numbers count as 0. */
export const seedRandom = (seed: ReadonlyArray<number>): RandomState => {
	// Scramble each number first, so that seeds close to one another (1, 2, 3, ...) still give unrelated sequences.
	const part = (index: number): number => mix(((seed[index] ?? 0) >>> 0) + Math.imul(index + 1, 0x9e3779b9));
	const parts: RandomState = [part(0), part(1), part(2), part(3)];
	// A state of four zeros would only ever give zeros.
	let state: RandomState = parts.some((value) => value !== 0) ? parts : [0x9e3779b9, 0, 0, 0];
	// The first number the generator gives depends on one of the four only. Passing over a few makes every part of the seed count.
	for (let round = 0; round < 16; round++) {
		state = next(state).state;
	}
	return state;
};

/** A whole number from 0 up to, not including, `bound`, each equally likely. `bound` is a whole number from 1 to 2^32. */
const below = ({ state, bound }: { readonly state: RandomState; readonly bound: number }): Drawn<number> => {
	// Numbers at the top of the generator's range are passed over, so that no result is more likely than another.
	const limit = Math.floor(DRAWS / bound) * bound;
	let current = state;
	for (;;) {
		const drawn = next(current);
		current = drawn.state;
		if (drawn.value < limit) {
			return { value: drawn.value % bound, state: current };
		}
	}
};

/**
 * A whole number from `min` to `max`, both included, each equally likely.
 * Throws when that is not a range it can draw from: both ends must be whole
 * numbers, `min` not above `max`, and the range at most 2^32 numbers wide.
 */
export const randomInt = ({ state, min, max }: { readonly state: RandomState; readonly min: number; readonly max: number }): Drawn<number> => {
	if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max)) {
		throw new RangeError(`random(${min}, ${max}): both ends must be whole numbers`);
	}
	if (min > max) {
		throw new RangeError(`random(${min}, ${max}): the first number must not be greater than the second`);
	}
	if (max - min >= DRAWS) {
		throw new RangeError(`random(${min}, ${max}): the range is wider than ${DRAWS} numbers`);
	}
	const offset = below({ state, bound: max - min + 1 });
	return { value: min + offset.value, state: offset.state };
};

/** A copy of `items` in random order (Fisher-Yates), every order equally likely. `items` itself is not changed. */
export const shuffled = <A>({ state, items }: { readonly state: RandomState; readonly items: ReadonlyArray<A> }): Drawn<Array<A>> => {
	const value = [...items];
	let current = state;
	for (let index = value.length - 1; index > 0; index--) {
		const other = below({ state: current, bound: index + 1 });
		current = other.state;
		[value[index], value[other.value]] = [value[other.value] as A, value[index] as A];
	}
	return { value, state: current };
};
