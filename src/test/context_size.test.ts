import { freeze } from 'immer';
import { expect, it, vi } from 'vitest';
import { withValueAt } from '../cel/assign.ts';
import { makeSizeCheck } from '../context_size.ts';

/** The least limit that takes `ctx`: its size. */
const sizeOf = (ctx: object): number => {
	let limit = 1;
	while (isTooLarge({ ctx, limit })) {
		limit += 1;
	}
	return limit;
};
const isTooLarge = ({ ctx, limit }: { readonly ctx: object; readonly limit: number }): boolean => {
	try {
		makeSizeCheck(limit)(ctx);
		return false;
	} catch {
		return true;
	}
};

const CONTEXT = freeze({ name: 'Ann', cards: [{ suit: 'S', rank: 1n }, { suit: 'H', rank: 2n }], isOver: false }, true);

it('takes a context of exactly the limit, and tells the limit of a larger one', () => {
	const size = sizeOf(CONTEXT);
	expect(() => makeSizeCheck(size)(CONTEXT)).not.toThrow();
	expect(() => makeSizeCheck(size - 1)(CONTEXT)).toThrow(`the context is larger than ${size - 1} bytes`);
});

it('counts about as many bytes as the JSON has', () => {
	const cards = Array.from({ length: 50 }, (_, index) => ({ suit: 'spades', rank: BigInt(index), owner: 'actor' }));
	const bytes = JSON.stringify(cards, (_, value: unknown) => (typeof value === 'bigint' ? Number(value) : value)).length;
	expect(Math.abs(sizeOf(freeze({ cards }, true)) / bytes - 1)).toBeLessThan(0.25);
});

it('counts what changed, and gives the same as a check that saw nothing before', () => {
	const larger = withValueAt({ container: CONTEXT, segments: ['cards', 1n, 'suit'], value: 'a much longer suit' });
	const size = sizeOf(larger);
	const check = makeSizeCheck(size - 1);
	expect(() => check(CONTEXT)).not.toThrow();
	expect(() => check(larger)).toThrow();
	const enough = makeSizeCheck(size);
	enough(CONTEXT);
	expect(() => enough(larger)).not.toThrow();
});

it('goes through nothing again that an assign did not change', () => {
	const read = vi.fn(() => 'S');
	const cards = [Object.defineProperty({}, 'suit', { enumerable: true, get: read })];
	const check = makeSizeCheck(1_000);
	check({ stones: 1n, cards });
	check({ stones: 2n, cards });
	expect(read).toHaveBeenCalledTimes(1);
});

it('measures nothing without a limit', () => {
	const read = vi.fn(() => 'Ann');
	makeSizeCheck(undefined)(Object.defineProperty({}, 'name', { enumerable: true, get: read }));
	expect(read).not.toHaveBeenCalled();
});
