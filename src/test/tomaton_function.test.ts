import { Effect } from 'effect';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { decodeContextAndInput } from '../running.ts';
import { makeTomatonEffect } from '../tomaton.ts';
import { implementationsOf, makeTomatonFunction, signaturesOf } from '../tomaton_function.ts';
import { validateTomatonEffect } from '../validation/validate_tomaton.ts';
import { as, makingOf, objectOf } from './making.ts';

const integer = { type: 'integer' } as const;
const listOfAny = { type: 'array', items: { type: 'any', name: 'A' } } as const;

const middle = makeTomatonFunction({ parameters: [integer, integer], returns: integer, code: (min, max) => (min + max) / 2n });
const reversed = makeTomatonFunction({ parameters: [listOfAny], returns: listOfAny, code: (items) => [...items].reverse() });
const functions = { middle, reversed };

it('gives the signatures and the code apart, by name', () => {
	expect(signaturesOf(functions)).toEqual({ middle: { parameters: [integer, integer], returns: integer }, reversed: { parameters: [listOfAny], returns: listOfAny } });
	expect(implementationsOf(functions)).toEqual({ middle: middle.code, reversed: reversed.code });
});

it('puts functions into an app that has none, which its expressions then call', () => {
	const { functions: _, ...app } = makingOf().definition;
	const Pair = objectOf({ left: integer, right: integer });
	const extractors = {
		middle: { ...as('middle(2, 6) + 1', 'middle'), returns: integer },
		swapped: { ...as('reversed([Pair(1, 2), Pair(3, 4)])[0].left', 'reversed', 'Pair'), returns: integer },
	};
	const given = { ...app, $defs: { ...app.$defs, Pair }, extractors, functions: signaturesOf(functions) };
	const tomaton = Effect.runSync(validateTomatonEffect({ definition: given }).pipe(Effect.andThen(makeTomatonEffect({ definition: given, functions: implementationsOf(functions) }))));
	expect(tomaton.extractors.middle?.run({})).toBe(5n);
	expect(tomaton.extractors.swapped?.run({})).toBe(3n);
});

it('fails when the code changes what it is handed, which TypeScript refuses, and lets it change a copy', () => {
	const changing = makeTomatonFunction({ parameters: [listOfAny], returns: listOfAny, code: (items) => (items as Array<unknown>).reverse() });
	const given = { reversed, changing };
	const taken = { type: 'array', items: integer } as const;
	const extractors = { copied: { ...as('reversed(ctx.taken)', 'reversed', 'ctx'), returns: taken }, changed: { ...as('changing(ctx.taken)', 'changing', 'ctx'), returns: taken } };
	const { definition } = makingOf({ changed: { functions: signaturesOf(given), extractors } });
	const tomaton = Effect.runSync(makeTomatonEffect({ definition, functions: implementationsOf(given) }));
	const { ctx } = Effect.runSync(decodeContextAndInput({ codecs: tomaton.codecs, context: { stones: 0, taken: [1, 2], last: { weight: 1 } }, input: { actorIndex: 0, count: 0 } }));
	expect(tomaton.extractors.copied?.run({ ctx })).toEqual([2n, 1n]);
	expect(() => tomaton.extractors.changed?.run({ ctx })).toThrow('read only');
	expect(ctx.taken).toEqual([1n, 2n]);
});

/** Held by `npm run typecheck`, and by nothing that runs. */
describe('the types of the code', () => {
	it('are those of the signature', () => {
		makeTomatonFunction({
			parameters: [integer, { type: 'number' }, { type: 'boolean' }, { type: 'string' }, { type: 'array', items: { type: 'array', items: integer } }, { $ref: '#/$defs/Card' }, { type: 'any', name: 'A' }],
			returns: { type: 'number' },
			code: (count, ratio, isDone, suit, grid, card, anything) => {
				expectTypeOf(count).toEqualTypeOf<bigint>();
				expectTypeOf(ratio).toEqualTypeOf<number>();
				expectTypeOf(isDone).toEqualTypeOf<boolean>();
				expectTypeOf(suit).toEqualTypeOf<string>();
				expectTypeOf(grid).toEqualTypeOf<ReadonlyArray<ReadonlyArray<bigint>>>();
				expectTypeOf(card).toEqualTypeOf<Readonly<Record<string, unknown>>>();
				expectTypeOf(anything).toEqualTypeOf<unknown>();
				return 0.5;
			},
		});
	});

	it('refuse code that changes what it is handed', () => {
		const items = { type: 'array', items: integer } as const;
		// @ts-expect-error `reverse` turns the list itself around: `[...given].reverse()` makes another
		makeTomatonFunction({ parameters: [items], returns: items, code: (given) => given.reverse() });
		makeTomatonFunction({ parameters: [{ $ref: '#/$defs/Card' }], returns: integer, code: (card) => {
			// @ts-expect-error an object is only read
			card.rank = 5n;
			return 5n;
		} });
	});

	it('refuse code that takes or gives another', () => {
		// @ts-expect-error a whole number is a bigint
		makeTomatonFunction({ parameters: [integer], returns: integer, code: (count) => Number(count) });
		// @ts-expect-error a value is given at once
		makeTomatonFunction({ parameters: [], returns: integer, code: async () => 5n });
		// @ts-expect-error the argument is a bigint
		makeTomatonFunction({ parameters: [integer], returns: integer, code: (text: string) => BigInt(text) });
		// @ts-expect-error there is no second argument
		makeTomatonFunction({ parameters: [integer], returns: integer, code: (min, max) => min });
	});
});
