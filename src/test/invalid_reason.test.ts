/** Why a tomaton is invalid: the reason, the error that carries it, and turning what a schema found into reasons. */
import { Effect, Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { InvalidTomaton, InvalidReason, decode, invalid, joinPath, reasonsOf } from '../invalid_reason.ts';

/** The reasons an Effect that must fail fails with. */
const reasonsWhenRun = (effect: Effect.Effect<unknown, InvalidTomaton>): ReadonlyArray<InvalidReason> => Effect.runSync(Effect.flip(effect)).reasons;

describe('invalid', () => {
	it('stops with one reason', () => {
		expect(reasonsWhenRun(invalid({ path: 'actors', message: '"min" must not be greater than "max"' }))).toEqual([{ path: 'actors', message: '"min" must not be greater than "max"' }]);
	});

	it('fails with an `InvalidTomaton`, which code can tell from other errors by its tag', () => {
		const error = Effect.runSync(Effect.flip(invalid({ path: '', message: 'no' })));
		expect(error).toBeInstanceOf(InvalidTomaton);
		expect(error._tag).toBe('InvalidTomaton');
	});

	it('stops what comes after it', () => {
		const reached: Array<string> = [];
		const program = Effect.gen(function* () {
			reached.push('before');
			yield* invalid({ path: 'a', message: 'first' });
			reached.push('after');
			yield* invalid({ path: 'b', message: 'second' });
		});
		expect(reasonsWhenRun(program)).toEqual([{ path: 'a', message: 'first' }]);
		expect(reached).toEqual(['before']);
	});
});

describe('a reason', () => {
	it('is a path and a message, both text', () => {
		const isReason = Schema.is(InvalidReason);
		expect(isReason({ path: 'mainFunction.result', message: 'must produce list<int>' })).toBe(true);
		expect(isReason({ path: 'mainFunction.result' })).toBe(false);
		expect(isReason({ path: 3, message: 'x' })).toBe(false);
	});
});

describe('joinPath', () => {
	it.each<readonly [ReadonlyArray<string | number>, string]>([
		[['mainFunction', 'states', 'vote'], 'mainFunction.states.vote'],
		[['assigns', 0, 'value'], 'assigns.0.value'],
		[['actors'], 'actors'],
		[[], ''],
		// A path that starts at the top has an empty first part, and gets no leading dot.
		[['', 'name'], 'name'],
		[['mainFunction', '', 'view'], 'mainFunction.view'],
		[['', ''], ''],
		// Only the empty string is left out: the first item of a list is a real part.
		[['words', 0], 'words.0'],
		[['a.b', 'c'], 'a.b.c'],
	])('%j is %j', (parts, expected) => {
		expect(joinPath(...parts)).toBe(expected);
	});
});

describe('decode', () => {
	const Card = Schema.Struct({ rank: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 13 })), suit: Schema.Literals(['hearts', 'spades']) });
	const Hand = Schema.Struct({ owner: Schema.String, cards: Schema.Array(Card) });

	it('gives back the value, typed, when the schema accepts it', () => {
		const hand = { owner: 'ann', cards: [{ rank: 3, suit: 'hearts' }] };
		expect(Effect.runSync(decode({ schema: Hand, value: hand }))).toEqual(hand);
	});

	it('fails with where the mistake is, its path into objects and lists joined by dots', () => {
		expect(reasonsWhenRun(decode({ schema: Hand, value: { owner: 'ann', cards: [{ rank: 3, suit: 'hearts' }, { rank: 99, suit: 'hearts' }] } }))).toEqual([
			{ path: 'cards.1.rank', message: 'Expected a value between 1 and 13' },
		]);
	});

	it('reports everything the schema finds, not only the first', () => {
		expect(reasonsWhenRun(decode({ schema: Hand, value: { cards: [{ rank: 0, suit: 'clubs' }] } }))).toEqual([
			{ path: 'owner', message: 'Missing key' },
			{ path: 'cards.0.rank', message: 'Expected a value between 1 and 13' },
			{ path: 'cards.0.suit', message: 'Expected "hearts" | "spades"' },
		]);
	});

	it('refuses a key the schema does not know, in plain words', () => {
		expect(reasonsWhenRun(decode({ schema: Hand, value: { owner: 'ann', cards: [], trump: 'spades' } }))).toEqual([{ path: 'trump', message: 'unknown key' }]);
	});

	it('puts the reasons under `path`, where the value is in the tomaton', () => {
		expect(reasonsWhenRun(decode({ schema: Card, value: { rank: 1 }, path: 'mainFunction.initialContext.top' }))).toEqual([
			{ path: 'mainFunction.initialContext.top.suit', message: 'Missing key' },
		]);
	});

	it('reports a mistake about the value as a whole at `path` itself', () => {
		expect(reasonsWhenRun(decode({ schema: Card, value: 'ace', path: 'top' }))).toEqual([{ path: 'top', message: 'Expected object' }]);
		expect(reasonsWhenRun(decode({ schema: Card, value: 'ace' }))).toEqual([{ path: '', message: 'Expected object' }]);
	});
});

describe('reasonsOf', () => {
	it('turns what a failed decode found into reasons, which is what `decode` does with it', () => {
		const Count = Schema.Struct({ count: Schema.Int });
		const error = Effect.runSync(Effect.flip(Schema.decodeUnknownEffect(Count, { onExcessProperty: 'error', errors: 'all' })({ count: 1.5, more: true })));
		expect(reasonsOf({ issue: error.issue, path: 'payload' })).toEqual([
			{ path: 'payload.more', message: 'unknown key' },
			{ path: 'payload.count', message: 'Expected an integer' },
		]);
		expect(reasonsOf({ issue: error.issue }).map((reason) => reason.path)).toEqual(['more', 'count']);
	});
});
