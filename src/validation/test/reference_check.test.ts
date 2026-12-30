import { Effect } from 'effect';
import { expect, it } from 'vitest';
import { makingOf, objectOf } from '../../test/making.ts';
import type { TomatonDefinition } from '../../types/tomaton_types.ts';
import { checkReferences } from '../reference_check.ts';

const integer = { type: 'integer' } as const;
const there = { $ref: '#/$defs/Stone' } as const;
const crad = { $ref: '#/$defs/Crad' } as const;

const mistakesOf = (changed: Partial<TomatonDefinition>) =>
	Effect.runSync(checkReferences(makingOf({ changed }).definition).pipe(Effect.match({ onSuccess: () => [], onFailure: ({ mistakes }) => mistakes })));

it('takes a reference to a type there is, and any type', () => {
	const any = { type: 'any', name: 'A' } as const;
	expect(mistakesOf({ context: objectOf({ last: there, all: { type: 'array', items: there } }), functions: { same: { parameters: [any], returns: any } } })).toEqual([]);
});

it('tells every one that leads to nothing, with its place', () => {
	const definition = {
		...makingOf().definition,
		$defs: { Unused: objectOf({ top: crad }) },
		context: objectOf({ grid: { type: 'array', items: { type: 'array', items: crad } } }),
		input: objectOf({ card: crad }),
		functions: { best: { parameters: [integer, crad], returns: crad } },
		extractors: { top: { expression: '1', scope: [], returns: crad } },
	};
	const { mistakes } = Effect.runSync(Effect.flip(checkReferences(definition)));
	expect(mistakes.map(({ path }) => path)).toEqual(['$defs.Unused.properties.top', 'context.properties.grid', 'input.properties.card', 'functions.best.parameters[1]', 'functions.best.returns', 'extractors.top.returns']);
	expect(new Set(mistakes.map(({ message }) => message))).toEqual(new Set(['there is no type "Crad" in "$defs"']));
});
