import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { as, makingOf, objectOf } from '../../test/making.ts';
import type { State, TomatonDefinition } from '../../types/tomaton_types.ts';
import { checkExpressions } from '../expression_check.ts';

const NEXT = as('to.final', 'to');
const typesOf = (changed: Partial<TomatonDefinition>) => Effect.runSync(checkExpressions(makingOf({ changed })));
const mistakesOf = (changed: Partial<TomatonDefinition>) => Effect.runSync(Effect.flip(checkExpressions(makingOf({ changed })))).mistakes.map(({ path, message }) => `${path}: ${message}`);

it('gives the type of each expression, by its own object', () => {
	const [path, value, over] = [as('ctx.taken[actorIndex]', 'ctx', 'actorIndex'), as('twice(count)', 'count', 'twice'), { ...as('ctx.stones == 0', 'ctx'), returns: { type: 'boolean' } } as const];
	const types = typesOf({ states: { start: { assigns: [{ path, value }], next: NEXT } }, extractors: { isOver: over } });
	expect([path, value, NEXT, over].map((expression) => types.get(expression))).toEqual(['int', 'int', '_StateName', 'bool']);
});

it('takes one object that is at two places', () => {
	const stones = as('ctx.stones', 'ctx');
	expect(typesOf({ states: { start: { assigns: [{ path: stones, value: stones }], next: NEXT } } }).get(stones)).toBe('int');
});

it('tells every mistake in the order of the definition, and not of the scopes', () => {
	const start: State = { assigns: [{ path: as('ctx.a', 'ctx'), value: as('b') }, { path: as('ctx.c', 'ctx'), value: as('d') }], next: as('to.e', 'to') };
	expect(mistakesOf({ states: { start } }).map((mistake) => mistake.split(':')[0])).toEqual([
		'states.start.assigns[0].path',
		'states.start.assigns[0].value',
		'states.start.assigns[1].path',
		'states.start.assigns[1].value',
		'states.start.next',
	]);
});

it('tells every expression of a scope that has no environment', () => {
	const wrong = as('cuont', 'cuont');
	expect(mistakesOf({ states: { start: { assigns: [{ path: as('ctx.stones', 'ctx'), value: wrong }], next: wrong } } })).toEqual([
		'states.start.assigns[0].value: there is no definition "cuont"',
		'states.start.next: there is no definition "cuont"',
	]);
});

it.each([
	{ index: 'Stone(1).weight', scope: ['Stone'] },
	{ index: 'ctx.taken.filter(n, n > 0).size()', scope: [] },
	{ index: '[0][0] // the first', scope: [] },
])('takes an index such as $index', ({ index, scope }) => {
	const path = as(`ctx.taken[${index}\n]`, 'ctx', ...scope);
	expect(typesOf({ states: { start: { assigns: [{ path, value: as('1') }], next: NEXT } } }).get(path)).toBe('int');
});

it('refuses text.matches(pattern) wherever it is', () => {
	const unsafe = as('ctx.taken[["a"].exists(text, text.matches("a")) ? 0 : 1]', 'ctx');
	const states = { start: { assigns: [{ path: unsafe, value: unsafe }], next: as('"a".matches("a") ? to.final : to.final', 'to') } };
	const message = 'may not call text.matches(pattern): write matches(text, pattern)';
	expect(mistakesOf({ states })).toEqual([`states.start.assigns[0].path: ${message}`, `states.start.assigns[0].value: ${message}`, `states.start.next: ${message}`]);
});

it('refuses dyn(value) wherever it is', () => {
	const hiding = as('ctx.taken[dyn(0)]', 'ctx');
	const states = { start: { assigns: [{ path: hiding, value: as('twice(dyn("x"))', 'twice') }], next: as('dyn(1) == 1 ? to.final : to.final', 'to') } };
	const message = 'may not call dyn(value): it hides the type of the value from the check';
	expect(Effect.runSync(checkExpressions(makingOf({ changed: { states } })).pipe(Effect.flip)).mistakes).toEqual([
		{ path: 'states.start.assigns[0].path', message },
		{ path: 'states.start.assigns[0].value', message },
		{ path: 'states.start.next', message },
	]);
});

it('has matches(text, pattern) in every scope, without its being listed', () => {
	const value = as('matches("card", "^c.r")');
	expect(typesOf({ states: { start: { assigns: [{ path: as('ctx.stones', 'ctx'), value }], next: NEXT } } }).get(value)).toBe('bool');
});

describe('a name that is not listed', () => {
	const mistakesWith = ({ names, value }: { readonly names: ReadonlyArray<string>; readonly value: string }) =>
		mistakesOf({ input: objectOf(Object.fromEntries(names.map((name) => [name, { type: 'integer' }]))), states: { start: { assigns: [{ path: as('ctx.stones', 'ctx'), value: as(value, 'ctx') }], next: NEXT } } });

	it('is told by its name, and not when only a field or an item has it', () => {
		expect(mistakesWith({ names: ['stones', 'n', 'more'], value: 'ctx.stones + ctx.taken.map(n, n)[0] + more' })).toEqual(['states.start.assigns[0].value: uses "more" and does not list it']);
	});

	it('is told in the words of the library when there are too many to look into', () => {
		const names = Array.from({ length: 11 }, (_, index) => `in${index}`);
		expect(mistakesWith({ names, value: names.join('+') })).toEqual(['states.start.assigns[0].value: Unknown variable: in0']);
	});
});
