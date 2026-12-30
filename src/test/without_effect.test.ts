import { Effect } from 'effect';
import { expect, expectTypeOf, it } from 'vitest';
import { extractEffect } from '../extract.ts';
import { InvalidTomaton, TomatonFailed } from '../failure.ts';
import { proceedEffect } from '../proceed.ts';
import type { CelObject, CelValue } from '../types/cel_schema.ts';
import type { Tomaton, TomatonDefinition } from '../types/tomaton_types.ts';
import { extract, makeTomaton, proceed, validateTomaton } from '../without_effect.ts';
import { as, objectOf } from './making.ts';

const integer = { type: 'integer' } as const;
const JSON_DEFINITION = {
	$defs: {},
	context: objectOf({ stones: integer }),
	input: objectOf({ count: integer }),
	functions: { twice: { parameters: [integer], returns: integer } },
	states: {
		start: { assigns: [{ path: as('ctx.stones', 'ctx'), value: as('ctx.stones - twice(count)', 'ctx', 'twice', 'count') }], next: as('ctx.stones < 0 ? to.start_again : to.final', 'ctx', 'to') },
		start_again: { assigns: [], next: as('to.start_again', 'to') },
	},
	extractors: { stones: { ...as('ctx.stones', 'ctx'), returns: integer }, share: { ...as('ctx.stones / count', 'ctx', 'count'), returns: integer } },
};
const functions = { twice: (count: bigint) => count * 2n };
const TOMATON = makeTomaton({ definition: JSON_DEFINITION, functions });
const CONTEXT = { stones: 5 };

const thrownBy = (run: () => unknown): unknown => {
	try {
		return run();
	} catch (error) {
		return error;
	}
};

it('gives values, and no Effect', () => {
	expectTypeOf(validateTomaton).returns.toEqualTypeOf<TomatonDefinition>();
	expect(validateTomaton({ definition: JSON_DEFINITION })).toStrictEqual(JSON_DEFINITION);
	expectTypeOf(makeTomaton).returns.toEqualTypeOf<Tomaton>();
	expectTypeOf(proceed).returns.toEqualTypeOf<CelObject>();
	const extracted = extract({ tomaton: TOMATON, context: CONTEXT, input: { count: 2 }, extractors: ['stones', 'share'] });
	expectTypeOf(extracted).toEqualTypeOf<{ readonly stones: CelValue; readonly share: CelValue }>();
	expect(extracted).toStrictEqual({ stones: 5, share: 2 });
	expect(proceed({ tomaton: TOMATON, context: CONTEXT, input: { count: 2 } })).toStrictEqual({ stones: 1 });
});

it('gives what the Effects give', () => {
	const call = { tomaton: TOMATON, context: CONTEXT, input: { count: 1 } };
	expect(proceed(call)).toEqual(Effect.runSync(proceedEffect(call)));
	expect(extract({ ...call, extractors: ['share'] })).toEqual(Effect.runSync(extractEffect({ ...call, extractors: ['share'] })));
});

it('throws an InvalidTomaton with its mistakes', () => {
	const error = thrownBy(() => validateTomaton({ definition: { ...JSON_DEFINITION, states: { start: { assigns: [], next: as('to.nowhere', 'to') } } } }));
	expect(error).toBeInstanceOf(InvalidTomaton);
	expect(error).toMatchObject({ mistakes: [{ path: 'states.start.next' }] });
	expect(thrownBy(() => makeTomaton({ definition: JSON_DEFINITION, functions: {} }))).toMatchObject({ mistakes: [{ path: 'functions.twice', message: 'is not provided' }] });
});

it('throws a TomatonFailed with its place, and leaves the context as it was', () => {
	const error = thrownBy(() => extract({ tomaton: TOMATON, context: CONTEXT, input: { count: 0 }, extractors: ['share'] }));
	expect(error).toBeInstanceOf(TomatonFailed);
	expect(error).toMatchObject({ path: 'extractors.share' });
	expect(thrownBy(() => proceed({ tomaton: TOMATON, context: CONTEXT, input: { count: 3 }, limits: { states: 50 } }))).toMatchObject({ path: 'states', message: 'went through more than 50 states' });
	expect(CONTEXT).toEqual({ stones: 5 });
});
