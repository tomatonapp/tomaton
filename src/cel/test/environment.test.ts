import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { environmentOf, makeBase, makeObjectClasses, makeTo, StateName, To } from '../environment.ts';
import { NO_EXPRESSION_LIMITS } from '../../types/limits.ts';
import { as, makingOf, objectOf } from '../../test/making.ts';

const typeOf = ({ scope, expression }: { readonly scope: ReadonlyArray<string>; readonly expression: string }) => environmentOf({ scope, making: makingOf() }).parse(expression).check().type;

describe('the base', () => {
	it('knows every type, and has no name', () => {
		const { base } = makingOf();
		expect(base.clone().registerVariable('stone', 'Stone').parse('stone.weight').check().type).toBe('int');
		expect(base.clone().registerVariable('stone', 'Stone').parse('stone == stone').check().type).toBe('bool');
		for (const name of ['ctx', 'to', 'actorIndex']) {
			expect(base.parse(name).check().valid).toBe(false);
		}
	});

	it('fails on a type CEL does not take, with where it is', () => {
		const definition = { ...makingOf().definition, $defs: { list: objectOf({}) } };
		const failing = makeBase({ definition, limits: NO_EXPRESSION_LIMITS, classes: makeObjectClasses(definition) });
		expect(Effect.runSync(Effect.flip(failing)).mistakes).toEqual([{ path: '$defs.list', message: expect.any(String) }]);
	});
});

describe('makeTo', () => {
	const ends = { assigns: [], next: as('to.final', 'to') };

	it('has a state name for every state but start, and for final', () => {
		expect(makeTo({ start: ends, wait: ends })).toStrictEqual(Object.assign(new To(), { wait: new StateName('wait'), final: new StateName('final') }));
	});

	it('is in the environment itself, with its type: a state misspelled is refused, and none is read into', () => {
		const environment = environmentOf({ scope: ['to'], making: makingOf({ changed: { states: { start: ends, wait: ends } } }) });
		expect(environment.parse('true ? to.wait : to.final')({})).toEqual(new StateName('wait'));
		expect(['to.wait', 'to.wiat', 'to.wait.name'].map((expression) => environment.parse(expression).check().type)).toEqual(['_StateName', undefined, undefined]);
	});
});

describe('the environment of a scope', () => {
	it.each([
		{ scope: ['ctx'], expression: 'ctx.stones', type: 'int' },
		{ scope: ['to'], expression: 'to.final', type: '_StateName' },
		{ scope: ['count'], expression: 'count', type: 'int' },
		{ scope: ['twice'], expression: 'twice(1)', type: 'int' },
		{ scope: ['Stone'], expression: 'Stone(1)', type: 'Stone' },
	])('has $scope, for $expression', ({ scope, expression, type }) => {
		expect(typeOf({ scope, expression })).toBe(type);
		expect(typeOf({ scope: [], expression })).toBeUndefined();
	});

	it('has in `to` every state but start, and final', () => {
		const next = as('to.final', 'to');
		const making = makingOf({ changed: { states: { start: { assigns: [], next }, wait: { assigns: [], next } } } });
		const isValid = (expression: string) => environmentOf({ scope: ['to'], making }).parse(expression).check().valid;
		expect(['to.wait', 'to.final', 'to.start'].map(isValid)).toEqual([true, true, false]);
	});

	it('builds an object by the order of `required`, also when what stored the definition put its keys in another', () => {
		const Move = { ...objectOf({ to: { type: 'integer' }, from: { type: 'integer' } }), required: ['from', 'to'] };
		const making = makingOf({ changed: { $defs: { Stone: objectOf({ weight: { type: 'integer' } }), Move } } });
		const built = environmentOf({ scope: ['Move'], making }).parse('Move(1, 2)')();
		expect(built).toEqual({ from: 1n, to: 2n });
		expect(built).toBeInstanceOf(making.classes.Move);
	});

	it('leaves the base and the other scopes as they were', () => {
		const making = makingOf();
		environmentOf({ scope: ['ctx', 'count'], making });
		expect(making.base.parse('ctx').check().valid).toBe(false);
		expect(environmentOf({ scope: ['ctx'], making }).parse('count').check().valid).toBe(false);
	});

	it('is none for a name there is not', () => {
		expect(() => environmentOf({ scope: ['cuont'], making: makingOf() })).toThrow('there is no definition "cuont"');
	});

	it('calls the code of a function as it is given', () => {
		const functions = { twice: () => 7n };
		expect(environmentOf({ scope: ['twice'], making: makingOf({ functions }) }).parse('twice(1) + 1')()).toBe(8n);
	});
});
