import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { makeRunnable } from '../runnable.ts';
import type { RunnableState, State, TomatonDefinition } from '../types/tomaton_types.ts';
import { as, makingOf } from './making.ts';

const NEXT = as('to.final', 'to');
const runnableOf = (changed: Partial<TomatonDefinition>) => Effect.runSync(makeRunnable(makingOf({ changed })));
const runnableStart = (assigns: State['assigns']): RunnableState | undefined => runnableOf({ states: { start: { assigns, next: NEXT } } }).states.start;

const CONTEXT = { stones: 5n, taken: [0n, 3n], last: { weight: 1n } };

it('puts each expression where it was, whatever its scope', () => {
	const start: State = { assigns: [{ path: as('ctx.stones', 'ctx'), value: as('ctx.stones - count', 'count', 'ctx') }, { path: as('ctx.last.weight', 'ctx'), value: as('count', 'count') }], next: as('to.wait', 'to') };
	const wait: State = { assigns: [{ path: as('ctx.stones', 'ctx'), value: as('ctx.stones + count', 'ctx', 'count') }], next: NEXT };
	const { states, extractors } = runnableOf({ states: { start, wait }, extractors: { stones: { ...as('ctx.stones', 'ctx'), returns: { type: 'integer' } } } });
	const values = { ctx: CONTEXT, count: 2n };
	const given = Object.values(states).map(({ assigns }) => assigns.map(({ path, value }) => [path.segmentsFor(values), value.run(values)]));
	expect(given).toEqual([[[['stones'], 3n], [['last', 'weight'], 2n]], [[['stones'], 7n]]]);
	expect(extractors.stones?.run(values)).toBe(5n);
});

it('gives an expression that runs again with other values, and is not disturbed by more', () => {
	const run = runnableStart([{ path: as('ctx.stones', 'ctx'), value: as('twice(count) + ctx.taken.map(n, n)[1]', 'twice', 'count', 'ctx') }])?.assigns[0]?.value.run;
	expect(run?.({ ctx: CONTEXT, count: 2n })).toBe(7n);
	expect(run?.({ ctx: CONTEXT, count: 4n, n: 100n, more: 'x' })).toBe(11n);
});

it('gives a path as its segments, each index worked out with the values', () => {
	const path = runnableStart([{ path: as('ctx.taken[(actorIndex + 1) % 2]', 'ctx', 'actorIndex'), value: as('1') }])?.assigns[0]?.path;
	expect(path?.segmentsFor({ actorIndex: 0n })).toEqual(['taken', 1n]);
	expect(path?.segmentsFor({ actorIndex: 1n })).toEqual(['taken', 0n]);
});

describe('the one environment', () => {
	it('leaves the item of a list be when another expression lists its name', () => {
		const start = runnableStart([{ path: as('ctx.stones', 'ctx'), value: as('ctx.taken.map(count, count + 1)[1]', 'ctx') }, { path: as('ctx.stones', 'ctx'), value: as('count', 'count') }]);
		expect(start?.assigns.map(({ value }) => value.run({ ctx: CONTEXT, count: 100n }))).toEqual([4n, 100n]);
	});

	it('is none when a scope lists a name there is not', () => {
		const failing = makeRunnable(makingOf({ changed: { states: { start: { assigns: [], next: as('to.final', 'to', 'cuont') } } } }));
		expect(Effect.runSync(Effect.flip(failing)).mistakes).toEqual([{ path: '', message: 'there is no definition "cuont"' }]);
	});
});

it('compiles an expression the first time it runs, and not before', () => {
	const broken = runnableStart([{ path: as('ctx.stones + 1', 'ctx'), value: as('1 +') }])?.assigns[0];
	expect(() => broken?.value.run({})).toThrow();
	expect(() => broken?.path.segmentsFor({ ctx: CONTEXT })).toThrow('names no place in the context');
});
