import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { decodeContextAndInput, failedIn, runAt } from '../running.ts';
import { makeTomatonEffect } from '../tomaton.ts';
import { makingOf } from './making.ts';

const { definition, functions } = makingOf();
const { codecs } = Effect.runSync(makeTomatonEffect({ definition, functions }));
const CONTEXT = { stones: 5, taken: [1, 2], last: { weight: 3 } };
const INPUT = { actorIndex: 0, count: 1 };

describe('decodeContextAndInput', () => {
	const read = Effect.runSync(decodeContextAndInput({ codecs, context: CONTEXT, input: INPUT }));
	const { taken, last } = read.ctx as { readonly taken: Array<bigint>; readonly last: { weight: bigint } };

	it('gives both in the form of CEL', () => {
		expect(read.ctx).toMatchObject({ stones: 5n, taken: [1n, 2n], last: { weight: 3n } });
		expect(read.input).toEqual({ actorIndex: 0n, count: 1n });
	});

	it('gives what nobody can change, an object of a type too', () => {
		expect(() => taken.reverse()).toThrow();
		expect(() => {
			last.weight = 9n;
		}).toThrow();
		expect(Object.isFrozen(read.input)).toBe(true);
	});

	it('leaves the caller what they hold, which they can still change', () => {
		expect(CONTEXT).toEqual({ stones: 5, taken: [1, 2], last: { weight: 3 } });
		expect([CONTEXT, CONTEXT.taken, CONTEXT.last, INPUT].some(Object.isFrozen)).toBe(false);
	});

	it.each([
		{ path: 'context', context: { ...CONTEXT, stones: 0.5 }, input: INPUT, says: '["stones"]' },
		{ path: 'input', context: CONTEXT, input: { actorIndex: 0 }, says: '["count"]' },
	])('fails when the $path is not what its schema says', ({ path, context, input, says }) => {
		expect(Effect.runSync(Effect.flip(decodeContextAndInput({ codecs, context, input })))).toMatchObject({ _tag: 'TomatonFailed', path, message: expect.stringContaining(says) });
	});
});

it('tells a value that cannot be encoded by what it is of', () => {
	const failed = codecs.context.encode({ stones: 2n ** 60n, taken: [], last: {} }).pipe(Effect.mapError(failedIn('context')));
	expect(Effect.runSync(Effect.flip(failed))).toMatchObject({ path: 'context', message: expect.stringContaining('["stones"]') });
});

describe('runAt', () => {
	const definitionPath = ['states', 'start', 'assigns', 0, 'value'];

	it('gives what was run', () => {
		expect(Effect.runSync(runAt({ definitionPath, run: () => 5n }))).toBe(5n);
	});

	it('fails with the place, and with what was thrown', () => {
		const run = () => {
			throw new Error('division by zero');
		};
		expect(Effect.runSync(Effect.flip(runAt({ definitionPath, run })))).toMatchObject({ path: 'states.start.assigns[0].value', message: 'division by zero' });
	});
});
