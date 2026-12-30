import { Effect } from 'effect';
import { expect, expectTypeOf, it } from 'vitest';
import { StateName } from '../cel/environment.ts';
import type { InvalidTomaton } from '../failure.ts';
import { makeTomatonEffect } from '../tomaton.ts';
import type { Implementations, Tomaton } from '../types/tomaton_types.ts';
import { as, makingOf } from './making.ts';

const NEXT = as('to.final', 'to');
const { definition } = makingOf({
	changed: {
		states: { start: { assigns: [{ path: as('ctx.stones', 'ctx'), value: as('twice(count)', 'twice', 'count') }], next: as('to.wait', 'to') }, wait: { assigns: [], next: NEXT } },
		extractors: { isOver: { ...as('ctx.stones == 0', 'ctx'), returns: { type: 'boolean' } } },
	},
});
const FUNCTIONS: Implementations = { twice: (count: bigint) => count * 2n };

it('gives a tomaton with every state and every extractor ready to run', () => {
	expectTypeOf(makeTomatonEffect).returns.toEqualTypeOf<Effect.Effect<Tomaton, InvalidTomaton>>();
	const { states, extractors } = Effect.runSync(makeTomatonEffect({ definition, functions: FUNCTIONS }));
	expect(Object.keys(states)).toEqual(['start', 'wait']);
	expect(states.start?.assigns[0]?.value.run({ count: 4n })).toBe(8n);
	expect(extractors.isOver?.run({ ctx: { stones: 0n, taken: [], last: { weight: 1n } } })).toBe(true);
});

it('has codecs, by which its expressions run on what a caller keeps as JSON', () => {
	const { codecs, extractors } = Effect.runSync(makeTomatonEffect({ definition: { ...definition, extractors: { sum: { ...as('ctx.stones + ctx.last.weight + count', 'ctx', 'count'), returns: { type: 'integer' } } } }, functions: FUNCTIONS }));
	const ctx = Effect.runSync(codecs.context.decode({ stones: 5, taken: [1], last: { weight: 2 } }));
	const input = Effect.runSync(codecs.input.decode({ actorIndex: 0, count: 3 }));
	expect(extractors.sum?.run({ ...input, ctx })).toBe(10n);
});

it('knows `to` by itself, of which a `next` gives the state to go to', () => {
	const waits = { assigns: [], next: as('ctx.stones > 0 ? to.wait : to.final', 'ctx', 'to') };
	const { states } = Effect.runSync(makeTomatonEffect({ definition: { ...definition, states: { start: waits, wait: waits } }, functions: FUNCTIONS }));
	const goesTo = (stones: bigint) => states.start?.next.run({ ctx: { stones } });
	expect(goesTo(1n)).toEqual(new StateName('wait'));
	expect(goesTo(0n)).toEqual(new StateName('final'));
});

it('trusts the definition, which validating has checked', () => {
	const extractors = { broken: { ...as('1 +'), returns: { type: 'integer' } } } as const;
	const tomaton = Effect.runSync(makeTomatonEffect({ definition: { ...definition, extractors }, functions: FUNCTIONS }));
	expect(() => tomaton.extractors.broken?.run({})).toThrow();
});

it('needs each function that is declared, and lets there be more', () => {
	const made = (functions: Implementations) => Effect.runSync(makeTomatonEffect({ definition, functions }).pipe(Effect.match({ onSuccess: () => [], onFailure: ({ mistakes }) => mistakes })));
	expect(made({})).toEqual([{ path: 'functions.twice', message: 'is not provided' }]);
	expect(made({ ...FUNCTIONS, more: () => 1n })).toEqual([]);
});

it('holds nothing to a limit, since what was taken before is never refused after', () => {
	const extractors = { ['a'.repeat(2_000)]: { ...as('1'), returns: { type: 'integer' } }, deep: { ...as(`${' '.repeat(3_000)}${'('.repeat(300)}1${')'.repeat(300)}`), returns: { type: 'integer' } } } as const;
	const tomaton = Effect.runSync(makeTomatonEffect({ definition: { ...definition, extractors }, functions: FUNCTIONS }));
	expect(tomaton.extractors.deep?.run({})).toBe(1n);
});
