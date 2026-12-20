/**
 * What the functions the system provides do when an expression is run:
 * their bodies, by signature. Their names, signatures and where each may be
 * called are in `definitions/system.ts`.
 *
 * The CEL library calls a body with the arguments of the call and nothing
 * else, in its own form, and expects a plain answer or a thrown error, so
 * these are plain functions.
 */
import { type Drawn, type RandomState, randomInt, shuffled } from './random.ts';

/** Draws from the random state of the expression that is running, keeps the state after, and gives what was drawn. A body cannot be handed that state, so `shuffle` and `random` ask for it through this. */
export type Draw = <A>(drawFrom: (state: RandomState) => Drawn<A>) => A;

/** The body of a built-in function. The CEL library checks the arguments against the signature before it calls. */
type Body = (...parameters: Array<never>) => unknown;

/** The largest and smallest whole numbers CEL holds: 64 bits, signed. */
const MAX_INT = 2n ** 63n - 1n;
const MIN_INT = -(2n ** 63n);

/** The total of whole numbers. Fails when it is past what CEL holds, as CEL's own `+` does. */
const sumOfInts = (numbers: ReadonlyArray<bigint>): bigint => {
	const total = numbers.reduce((sum, number) => sum + number, 0n);
	if (total > MAX_INT || total < MIN_INT) {
		throw new RangeError(`integer overflow: ${total}`);
	}
	return total;
};

const sumOfDoubles = (numbers: ReadonlyArray<number>): number => numbers.reduce((sum, number) => sum + number, 0);

/** The body of every built-in function, by the signature CEL is told. A test checks that none is missing. */
export const builtInBodies = (draw: Draw): Readonly<Record<string, Body>> => ({
	'shuffle(list<A>): list<A>': (items: ReadonlyArray<unknown>) => draw((state) => shuffled({ state, items })),
	'random(int, int): int': (min: bigint, max: bigint) => BigInt(draw((state) => randomInt({ state, min: Number(min), max: Number(max) }))),
	'sum(list<int>): int': sumOfInts,
	'sum(list<double>): double': sumOfDoubles,
});
