/**
 * `validateTomaton` itself: what it gives back, what it checks before reading
 * the tomaton, and the order it works in. The rules it runs have their own
 * tests, beside each rule; whole tomatons are in `tomaton/test`.
 */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import oddWordJson from '../../../test/odd-word.json' with { type: 'json' };
import { checkDepth, readTomaton, validateTomaton } from '../index.ts';
import { InvalidTomaton } from '../../invalid_reason.ts';
import { compileExpression } from '../../cel/cel.ts';

const oddWord = (): any => structuredClone(oddWordJson);

/** Odd Word after `change`. */
const changed = (change: (tomaton: any) => void): unknown => {
	const tomaton = oddWord();
	change(tomaton);
	return tomaton;
};

/** Why a tomaton is invalid, one `path: message` line each; empty when it is valid. */
const reasonLines = (tomaton: unknown): ReadonlyArray<string> =>
	Effect.runSync(validateTomaton(tomaton).pipe(Effect.match({ onSuccess: () => [], onFailure: (error) => error.reasons.map((reason) => `${reason.path}: ${reason.message}`) })));

/** A value nested `levels` objects deep. */
const nested = (levels: number): unknown => Array.from({ length: levels }).reduce<unknown>((inner) => ({ inner }), 1);

describe('a valid tomaton', () => {
	it('succeeds with the definition, typed and unchanged', () => {
		const definition = Effect.runSync(validateTomaton(oddWord()));
		expect(definition).toEqual(oddWordJson);
		expect(definition.actors).toEqual({ min: 3, max: 8 });
	});

	it('is not changed by being checked', () => {
		const tomaton = oddWord();
		Effect.runSync(validateTomaton(tomaton));
		expect(tomaton).toEqual(oddWordJson);
	});
});

describe('an invalid tomaton', () => {
	it('fails with `InvalidTomaton`, holding the reasons', () => {
		const error = Effect.runSync(Effect.flip(validateTomaton(changed((tomaton) => delete tomaton.actionSchema))));
		expect(error).toBeInstanceOf(InvalidTomaton);
		expect(error.reasons).toEqual([{ path: 'actionSchema', message: 'Missing key' }]);
	});

	it.each<readonly [string, unknown, ReadonlyArray<string>]>([
		['nothing', undefined, [': Expected object']],
		['null', null, [': Expected object']],
		['text', '{"name": "Odd Word"}', [': Expected object']],
		['a list', [], [': Expected object']],
		[
			'an empty object',
			{},
			['schemaVersion: Missing key', 'actors: Missing key', 'actionSchema: Missing key', 'initialAction: Missing key', 'initFunction: Missing key', 'mainFunction: Missing key'],
		],
	])('%s is refused as a whole', (_label, input, expected) => {
		expect(reasonLines(input)).toEqual(expected);
	});
});

describe('the depth of the JSON', () => {
	const TOO_DEEP = ': a definition may be nested at most 64 levels deep';

	it('is refused past 64 levels, before the tomaton is read at all', () => {
		expect(reasonLines(nested(65))).toEqual([TOO_DEEP]);
	});

	it('is not the reason for anything shallower: the shape is', () => {
		expect(reasonLines(nested(64))).not.toContain(TOO_DEEP);
	});

	it('is checked wherever the nesting is, lists included', () => {
		expect(reasonLines(changed((tomaton) => (tomaton.mainFunction.initialContext.words = Array.from({ length: 70 }).reduce<unknown>((inner) => [inner], 'x'))))).toEqual([TOO_DEEP]);
	});

	it('turns away JSON nested thousands of levels deep without failing some other way', () => {
		expect(reasonLines(nested(20_000))).toEqual([TOO_DEEP]);
	});
});

describe('the size of the JSON', () => {
	it('is refused past 1 MB, before its shape is looked at', () => {
		const lines = reasonLines({ nonsense: 'x'.repeat(1_048_576) });
		expect(lines).toHaveLength(1);
		expect(lines[0]).toMatch(/^: a tomaton definition may take at most 1048576 bytes as JSON without whitespace, and this one takes \d+$/);
	});

	it('is not the reason for a tomaton just under it', () => {
		// A description of a million characters leaves the tomaton under the limit: it is valid.
		expect(reasonLines(changed((tomaton) => (tomaton.$defs.Actor.description = 'x'.repeat(1_000_000))))).toEqual([]);
	});
});

describe('the number of actors', () => {
	it.each<readonly [string, { min: number; max: number }, ReadonlyArray<string>]>([
		['a range', { min: 3, max: 8 }, []],
		['one number', { min: 4, max: 4 }, []],
		['the fewest above the most', { min: 5, max: 2 }, ['actors: "min" must not be greater than "max"']],
	])('%s', (_label, actors, expected) => {
		expect(reasonLines(changed((tomaton) => (tomaton.actors = actors)))).toEqual(expected);
	});
});

describe('the order of the checks', () => {
	it('depth, then size, then shape, then the actor counts, then the types, then the rules', () => {
		const everythingWrong = changed((tomaton) => {
			tomaton.extra = true;
			tomaton.actors = { min: 5, max: 2 };
			tomaton.$defs.Actor = { type: 'string' };
			tomaton.mainFunction.result = "'nobody'";
		});
		const fixShape = (tomaton: any) => delete tomaton.extra;
		const fixActors = (tomaton: any) => (tomaton.actors = { min: 3, max: 8 });
		const fixTypes = (tomaton: any) => (tomaton.$defs.Actor = { type: 'integer', minimum: 0, maximum: 7 });
		const fixRules = (tomaton: any) => (tomaton.mainFunction.result = 'actors.map(p, 0)');
		const after = (...fixes: ReadonlyArray<(tomaton: any) => void>): ReadonlyArray<string> => {
			const tomaton = structuredClone(everythingWrong);
			for (const fix of fixes) {
				fix(tomaton);
			}
			return reasonLines(tomaton);
		};

		expect(after()).toEqual(['extra: unknown key']);
		expect(after(fixShape)).toEqual(['actors: "min" must not be greater than "max"']);
		expect(after(fixShape, fixActors)).toEqual(['$defs.Actor.maxLength: a string needs "maxLength", or "enum"']);
		expect(after(fixShape, fixActors, fixTypes)).toEqual(['mainFunction.result: must produce list<int>, but produces string']);
		expect(after(fixShape, fixActors, fixTypes, fixRules)).toEqual([]);
	});

	it('stops at the first check that fails: one reason, not one from each', () => {
		expect(
			reasonLines(
				changed((tomaton) => {
					tomaton.actors = { min: 5, max: 2 };
					tomaton.mainFunction.result = "'nobody'";
				}),
			),
		).toEqual(['actors: "min" must not be greater than "max"']);
	});
});

describe('readTomaton: a tomaton read for running it', () => {
	it('gives the definition `validateTomaton` gives, with what the check worked out', () => {
		const tomaton = Effect.runSync(readTomaton(oddWord()));
		expect(tomaton.definition).toEqual(Effect.runSync(validateTomaton(oddWord())));
		expect(tomaton.types.viewType.name).toBe('View');
		expect(tomaton.types.infoType.name).toBe('Info');
		expect(tomaton.types.actionType.name).toBe('OddWordAction');
		expect(Object.keys(tomaton.celDefinitions)).toEqual(['init', 'main', 'view', 'info', 'result']);
	});

	it('fails as `validateTomaton` does, with the same reasons', () => {
		const broken = changed((tomaton) => (tomaton.mainFunction.result = "'nobody'"));
		const reasons = (effect: Effect.Effect<unknown, InvalidTomaton>) => Effect.runSync(Effect.flip(effect)).reasons;
		expect(reasons(readTomaton(broken))).toEqual(reasons(validateTomaton(broken)));
		expect(reasons(readTomaton(broken))).toEqual([{ path: 'mainFunction.result', message: 'must produce list<int>, but produces string' }]);
	});

	it('has already compiled every expression of the tomaton, in the CEL definition it will be run in', () => {
		const tomaton = Effect.runSync(readTomaton(oddWord()));
		const guard = 'context.votes.all(v, v != -1)';
		const { main } = tomaton.celDefinitions;
		// Asked again, the CEL definition gives what it compiled while the tomaton was checked.
		const compiled = Effect.runSync(compileExpression({ celDefinition: main, expression: guard }));
		expect(Effect.runSync(compileExpression({ celDefinition: main, expression: guard }))).toBe(compiled);
		expect(compiled.type).toBe('bool');
	});

	it('gives each call a tomaton of its own: nothing is shared between two readings', () => {
		const [first, second] = [Effect.runSync(readTomaton(oddWord())), Effect.runSync(readTomaton(oddWord()))];
		expect(second.cel).not.toBe(first.cel);
		expect(second.celDefinitions.init).not.toBe(first.celDefinitions.init);
	});
});

describe('checkDepth', () => {
	const refuses = (value: unknown): boolean => {
		const checked: Effect.Effect<void, InvalidTomaton> = checkDepth(value);
		return Effect.runSync(checked.pipe(Effect.match({ onSuccess: () => false, onFailure: () => true })));
	};

	it('passes JSON nested 64 levels deep, and refuses one level more', () => {
		expect(refuses(nested(64))).toBe(false);
		expect(refuses(nested(65))).toBe(true);
	});

	it('passes what is not nested at all', () => {
		expect(refuses('text')).toBe(false);
		expect(refuses(null)).toBe(false);
	});
});
