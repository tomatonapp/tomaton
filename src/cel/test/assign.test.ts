import { Effect } from 'effect';
import { immerable } from 'immer';
import { describe, expect, it } from 'vitest';
import { as, makingOf, objectOf } from '../../test/making.ts';
import { makeRunnable } from '../../runnable.ts';
import type { Expression } from '../../types/tomaton_types.ts';
import { withValueAt } from '../assign.ts';

class Card {
	static readonly [immerable] = true;
	readonly rank: bigint;

	constructor(rank: bigint) {
		this.rank = rank;
	}
}

const CONTEXT = { stones: 5n, cards: [new Card(1n), new Card(2n)], grid: [[1n, 2n], [3n, 4n]], top: new Card(7n) };
const written = ({ segments, value }: { readonly segments: ReadonlyArray<unknown>; readonly value: unknown }) => withValueAt({ container: CONTEXT, segments, value }) as typeof CONTEXT;

describe('withValueAt', () => {
	it.each([
		{ segments: ['stones'], value: 4n, changed: { stones: 4n } },
		{ segments: ['top', 'rank'], value: 9n, changed: { top: new Card(9n) } },
		{ segments: ['cards', 1n, 'rank'], value: 9n, changed: { cards: [new Card(1n), new Card(9n)] } },
		{ segments: ['cards', 0n], value: new Card(3n), changed: { cards: [new Card(3n), new Card(2n)] } },
		{ segments: ['grid', 1n, 0n], value: 9n, changed: { grid: [[1n, 2n], [9n, 4n]] } },
		{ segments: ['cards'], value: [], changed: { cards: [] } },
	])('writes at $segments and nowhere else', ({ segments, value, changed }) => {
		expect(written({ segments, value })).toStrictEqual({ ...CONTEXT, ...changed });
	});

	it('leaves what it was handed as it was, and shares what is not on the way', () => {
		const { cards, grid, top } = written({ segments: ['cards', 1n, 'rank'], value: 9n });
		expect(CONTEXT.cards).toStrictEqual([new Card(1n), new Card(2n)]);
		expect(cards[0]).toBe(CONTEXT.cards[0]);
		expect(grid).toBe(CONTEXT.grid);
		expect(top).toBe(CONTEXT.top);
	});

	it('writes to one place alone when two hold the same object', () => {
		const { top, cards } = withValueAt({ container: written({ segments: ['top'], value: CONTEXT.cards[0] }), segments: ['top', 'rank'], value: 9n }) as typeof CONTEXT;
		expect(top).toStrictEqual(new Card(9n));
		expect(cards[0]).toStrictEqual(new Card(1n));
	});

	it('gives what nobody can change, the value that was written too', () => {
		const { grid, cards } = written({ segments: ['grid'], value: [[5n]] });
		expect(() => grid[0]?.push(6n)).toThrow();
		expect(() => cards.reverse()).toThrow();
	});

	it.each([
		{ segments: ['cards', 2n, 'rank'], says: 'the index 2 is outside a list of 2' },
		{ segments: ['cards', 2n], says: 'the index 2 is outside a list of 2' },
		{ segments: ['cards', -1n, 'rank'], says: 'the index -1 is outside a list of 2' },
		{ segments: ['grid', 0n, 5n], says: 'the index 5 is outside a list of 2' },
	])('fails on an index outside its list: $segments', ({ segments, says }) => {
		expect(() => written({ segments, value: 9n })).toThrow(says);
	});
});

it('writes where the path of an assign leads, with an index that is worked out', () => {
	const context = objectOf({ at: { type: 'integer' }, stones: { type: 'array', items: { $ref: '#/$defs/Stone' } } });
	const assignOf = ({ path, value }: { readonly path: Expression; readonly value: Expression }) => {
		const { states } = Effect.runSync(makeRunnable(makingOf({ changed: { context, states: { start: { assigns: [{ path, value }], next: as('to.final', 'to') } } } })));
		return states.start?.assigns[0];
	};
	const { classes } = makingOf();
	const stone = (weight: bigint) => Object.assign(new (classes.Stone as new () => object)(), { weight });
	const ctx = { at: 1n, stones: [stone(1n), stone(2n)] };
	const assign = assignOf({ path: as('ctx.stones[ctx.at].weight', 'ctx'), value: as('ctx.at + 8', 'ctx') });
	expect(withValueAt({ container: ctx, segments: assign?.path.segmentsFor({ ctx }) ?? [], value: assign?.value.run({ ctx }) })).toMatchObject({ at: 1n, stones: [{ weight: 1n }, { weight: 9n }] });
});
