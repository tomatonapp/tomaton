import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { makeObjectClasses } from '../../cel/environment.ts';
import { as, objectOf } from '../../test/making.ts';
import { makeCodecs } from '../value_codecs.ts';

const integer = { type: 'integer' } as const;
const card = { $ref: '#/$defs/Card' } as const;

const DEFINITION = {
	$defs: { Hand: objectOf({ cards: { type: 'array', items: card } }), Card: objectOf({ suit: { type: 'string' }, rank: integer }) },
	context: objectOf({ stones: integer, ratio: { type: 'number' }, isDone: { type: 'boolean' }, top: card, hands: { type: 'array', items: { $ref: '#/$defs/Hand' } } }),
	input: objectOf({ actorIndex: integer }),
	extractors: { top: { ...as('ctx.top', 'ctx'), returns: card }, stones: { ...as('ctx.stones', 'ctx'), returns: integer } },
};
const classes = makeObjectClasses(DEFINITION);
const { context, input, extracted } = Effect.runSync(makeCodecs({ definition: DEFINITION, classes }));

const JSON_FORM = { stones: 5, ratio: 0.5, isDone: false, top: { suit: 'S', rank: 3 }, hands: [{ cards: [{ suit: 'H', rank: 1 }] }, { cards: [] }] };
const CEL_FORM = Effect.runSync(context.decode(JSON_FORM));

const whyNot = (converting: Effect.Effect<unknown, Error>): string => Effect.runSync(Effect.flip(converting)).message;

describe('decode', () => {
	it('makes a whole number a bigint, and an object one of its class, however deep', () => {
		const { stones, ratio, isDone, top, hands } = CEL_FORM as { stones: unknown; ratio: unknown; isDone: unknown; top: unknown; hands: ReadonlyArray<{ cards: ReadonlyArray<unknown> }> };
		expect([stones, ratio, isDone]).toEqual([5n, 0.5, false]);
		expect(top).toBeInstanceOf(classes.Card);
		expect(top).toMatchObject({ suit: 'S', rank: 3n });
		expect(hands[0]).toBeInstanceOf(classes.Hand);
		expect(hands[0]?.cards[0]).toBeInstanceOf(classes.Card);
	});

	it('lets what it was handed be as it was', () => {
		expect(JSON_FORM.top).toEqual({ suit: 'S', rank: 3 });
		expect(JSON_FORM.stones).toBe(5);
	});

	it.each([
		{ why: 'another type', value: { ...JSON_FORM, stones: '5' }, says: '["stones"]' },
		{ why: 'a whole number that is not', value: { ...JSON_FORM, top: { suit: 'S', rank: 0.5 } }, says: 'a whole number from -(2^53 - 1) to 2^53 - 1\n  at ["top"]["rank"]' },
		{ why: 'a number that is none', value: { ...JSON_FORM, ratio: Number.NaN }, says: '["ratio"]' },
		{ why: 'a field more', value: { ...JSON_FORM, more: 1 }, says: '["more"]' },
		{ why: 'a field left out', value: { ...JSON_FORM, top: { suit: 'S' } }, says: '["top"]["rank"]' },
	])('refuses $why, with its place', ({ value, says }) => {
		expect(whyNot(context.decode(value))).toContain(says);
	});

	it('tells everything that is wrong', () => {
		const why = whyNot(context.decode({ ...JSON_FORM, stones: '5', isDone: 0 }));
		expect(why).toContain('["stones"]');
		expect(why).toContain('["isDone"]');
	});
});

describe('encode', () => {
	it('gives back plain JSON', () => {
		const encoded = Effect.runSync(context.encode(CEL_FORM));
		expect(encoded).toStrictEqual(JSON_FORM);
		expect(JSON.parse(JSON.stringify(encoded))).toEqual(JSON_FORM);
	});

	it.each([
		{ changed: { ratio: Number.NaN }, says: 'a finite number\n  at ["ratio"]' },
		{ changed: { ratio: Number.POSITIVE_INFINITY }, says: 'a finite number\n  at ["ratio"]' },
		{ changed: { stones: 2n ** 53n }, says: 'a whole number from -(2^53 - 1) to 2^53 - 1\n  at ["stones"]' },
		{ changed: { stones: -(2n ** 60n) }, says: '["stones"]' },
	])('refuses what CEL can make and JSON cannot hold: $changed', ({ changed, says }) => {
		expect(whyNot(context.encode({ ...CEL_FORM, ...changed }))).toContain(says);
	});
});

it('takes a whole number up to the largest that JavaScript holds exactly', () => {
	const decoded = (actorIndex: number) => Effect.runSync(input.decode({ actorIndex })).actorIndex;
	expect(decoded(Number.MAX_SAFE_INTEGER)).toBe(2n ** 53n - 1n);
	expect(decoded(Number.MIN_SAFE_INTEGER)).toBe(-(2n ** 53n) + 1n);
	expect(whyNot(input.decode({ actorIndex: Number.MAX_SAFE_INTEGER + 1 }))).toContain('["actorIndex"]');
});

describe('extracted', () => {
	it('gives the value of each extractor as JSON', () => {
		expect(Effect.runSync(extracted.top?.(CEL_FORM.top) ?? Effect.die('no codec'))).toStrictEqual({ suit: 'S', rank: 3 });
		expect(Effect.runSync(extracted.stones?.(5n) ?? Effect.die('no codec'))).toBe(5);
	});

	it('refuses one that JSON cannot hold', () => {
		expect(whyNot(extracted.stones?.(2n ** 53n) ?? Effect.die('no codec'))).toContain('a whole number from -(2^53 - 1) to 2^53 - 1');
	});
});

it('is made of no definition with a `$ref` that leads to nothing', () => {
	const making = makeCodecs({ definition: { ...DEFINITION, $defs: {} }, classes });
	expect(Effect.runSync(Effect.flip(making)).mistakes).toEqual([{ path: '$defs', message: 'there is no type "Card"' }]);
});

describe('an object with no fields', () => {
	const $defs = { Nothing: objectOf({}) };
	const none = Effect.runSync(makeCodecs({ definition: { $defs, context: objectOf({ nothing: { $ref: '#/$defs/Nothing' } }), input: objectOf({}), extractors: {} }, classes: makeObjectClasses({ $defs }) }));

	it('is taken when it is empty, both ways', () => {
		expect(Effect.runSync(none.input.decode({}))).toStrictEqual({});
		const decoded = Effect.runSync(none.context.decode({ nothing: {} }));
		expect(Effect.runSync(none.context.encode(decoded))).toStrictEqual({ nothing: {} });
	});

	it.each([{ more: 1 }, 5, 'x', []])('is not taken when it is anything else: %j', (value) => {
		expect(whyNot(none.input.decode(value))).toContain('Expected');
		expect(whyNot(none.context.decode({ nothing: value }))).toContain('["nothing"]');
	});
});

describe('the limits of a type', () => {
	const digits = { type: 'integer', minimum: 0, maximum: 9 } as const;
	const definition = {
		$defs: { Dice: objectOf({ thrown: { type: 'array', items: digits, maxItems: 2 } }) },
		context: objectOf({ share: { type: 'number', minimum: 0, maximum: 1 }, word: { type: 'string', maxLength: 2 }, dice: { $ref: '#/$defs/Dice' }, atLeast: { type: 'integer', minimum: 1 }, kind: { type: 'string', enum: ['LIFT', 'SANDBAG'] } }),
		input: objectOf({}),
		extractors: { digit: { ...as('9'), returns: digits } },
	};
	const limited = Effect.runSync(makeCodecs({ definition, classes: makeObjectClasses(definition) }));
	const VALUE = { share: 1, word: 'ab', dice: { thrown: [0, 9] }, atLeast: 1, kind: 'LIFT' };
	const IN_CEL = Effect.runSync(limited.context.decode(VALUE));

	it('hold for what is just within them, both ways', () => {
		expect(Effect.runSync(limited.context.encode(IN_CEL))).toStrictEqual(VALUE);
	});

	it.each([
		{ changed: { share: 1.1 }, says: '["share"]' },
		{ changed: { word: 'abc' }, says: 'a text of at most 2 characters\n  at ["word"]' },
		{ changed: { dice: { thrown: [0, 10] } }, says: '["dice"]["thrown"][1]' },
		{ changed: { dice: { thrown: [0, 0, 0] } }, says: 'a list of at most 2 items\n  at ["dice"]["thrown"]' },
		{ changed: { atLeast: 0 }, says: '["atLeast"]' },
		{ changed: { kind: 'LIFTT' }, says: 'Expected "LIFT" | "SANDBAG"\n  at ["kind"]' },
	])('refuse what is handed in past them: $changed', ({ changed, says }) => {
		expect(whyNot(limited.context.decode({ ...VALUE, ...changed }))).toContain(says);
	});

	it.each([
		{ changed: { share: -0.1 }, says: '["share"]' },
		{ changed: { word: 'abc' }, says: '["word"]' },
		{ changed: { atLeast: 0n }, says: '["atLeast"]' },
		{ changed: { kind: '' }, says: '["kind"]' },
	])('refuse what is given out past them: $changed', ({ changed, says }) => {
		expect(whyNot(limited.context.encode({ ...IN_CEL, ...changed }))).toContain(says);
		expect(whyNot(limited.extracted.digit?.(10n) ?? Effect.die('no codec'))).toContain('9');
	});

	it('leave a whole number within what JavaScript holds exactly, where they are open', () => {
		expect(whyNot(limited.context.encode({ ...IN_CEL, atLeast: 2n ** 53n }))).toContain('a whole number from -(2^53 - 1) to 2^53 - 1');
	});

	it('count the characters of a text as CEL does', () => {
		expect(Effect.runSync(limited.context.decode({ ...VALUE, word: '😀😀' })).word).toBe('😀😀');
	});

	it('hold together, where a text has two', () => {
		const word = { type: 'string', enum: ['up', 'down'], maxLength: 2 } as const;
		const both = Effect.runSync(makeCodecs({ definition: { $defs: {}, context: objectOf({}), input: objectOf({ word }), extractors: {} }, classes: {} }));
		expect(Effect.runSync(both.input.decode({ word: 'up' }))).toStrictEqual({ word: 'up' });
		expect(whyNot(both.input.decode({ word: 'down' }))).toContain('a text of at most 2 characters');
	});
});
