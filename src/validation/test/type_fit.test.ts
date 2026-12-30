import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { checkTypesFit, fits } from '../type_fit.ts';
import type { Expression, TomatonDefinition } from '../../types/tomaton_types.ts';
import { as, makingOf } from '../../test/making.ts';

const PATH = as('ctx.stones', 'ctx');
const VALUE = as('1');
const NEXT = as('to.final', 'to');
const CHANGED = { states: { start: { assigns: [{ path: PATH, value: VALUE }], next: NEXT } }, extractors: { isOver: { ...as('ctx.stones == 0', 'ctx'), returns: { type: 'boolean' } } } } satisfies Partial<TomatonDefinition>;
const { base, definition } = makingOf({ changed: CHANGED });

it.each([
	{ given: 'int', wanted: 'int', isFit: true },
	{ given: 'list<Stone>', wanted: 'list<Stone>', isFit: true },
	{ given: 'list<T>', wanted: 'list<Stone>', isFit: true },
	{ given: 'list<T>', wanted: 'list<list<int>>', isFit: true },
	{ given: 'double', wanted: 'int', isFit: false },
	{ given: 'dyn', wanted: 'int', isFit: false },
	{ given: 'list<dyn>', wanted: 'list<int>', isFit: false },
	{ given: '_Context', wanted: 'Stone', isFit: false },
])('says whether $given can be where $wanted must be', ({ given, wanted, isFit }) => {
	expect(fits({ given, wanted, base })).toBe(isFit);
});

describe('what each expression gives', () => {
	const mistakes = ({ value = 'int', next = '_StateName', isOver = 'bool' }) => {
		const types = new Map<Expression, string>([[PATH, 'int'], [VALUE, value], [NEXT, next], [CHANGED.extractors.isOver, isOver]]);
		return Effect.runSync(checkTypesFit({ definition, types, base }).pipe(Effect.match({ onSuccess: () => [], onFailure: (failure) => failure.mistakes })));
	};

	it('fits its place', () => {
		expect(mistakes({})).toEqual([]);
	});

	it('is told of in the order of the definition, and in words', () => {
		expect(mistakes({ value: 'string', next: 'int', isOver: '_To' })).toEqual([
			{ path: 'states.start.assigns[0].value', message: 'must give int, but gives string' },
			{ path: 'states.start.next', message: 'must give a state name, but gives int' },
			{ path: 'extractors.isOver', message: 'must give bool, but gives "to" itself' },
		]);
	});
});
