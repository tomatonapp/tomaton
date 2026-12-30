import { Environment } from '@marcbachmann/cel-js';
import { expect, it } from 'vitest';
import { checkProceedLimits, DEFAULT_DEFINITION_LIMITS, NO_EXPRESSION_LIMITS, withDefaultLimits } from '../limits.ts';

it('takes the limits that are given, and the defaults for the others', () => {
	const { name, description, expression } = DEFAULT_DEFINITION_LIMITS;
	expect(withDefaultLimits()).toEqual({ name, description, expression });
	expect(withDefaultLimits({ name: { length: 5 } })).toEqual({ name: { length: 5 }, description, expression });
	expect(withDefaultLimits({ description: { length: 5 } })).toEqual({ name, description: { length: 5 }, expression });
	expect(withDefaultLimits({ expression: { depth: 30, nodes: undefined } })).toEqual({ name, description, expression: { ...expression, depth: 30 } });
});

it.each([
	{ given: { expression: { depth: 9 } }, says: 'limits.expression.depth must be a whole number of 10 or more, but is 9' },
	{ given: { expression: { nodes: -1 } }, says: 'limits.expression.nodes must be a whole number of 10 or more, but is -1' },
	{ given: { expression: { listItems: 1.5 } }, says: 'limits.expression.listItems must be a whole number of 1 or more, but is 1.5' },
	{ given: { expression: { length: Number.NaN } }, says: 'limits.expression.length must be a whole number of 1 or more, but is NaN' },
	{ given: { name: { length: 0 } }, says: 'limits.name.length must be a whole number of 1 or more, but is 0' },
	{ given: { description: { length: 0 } }, says: 'limits.description.length must be a whole number of 1 or more, but is 0' },
	{ given: { expression: { dpeth: 20 } }, says: 'limits.expression.dpeth is no limit' },
])('throws for what cannot be a limit: $says', ({ given, says }) => {
	expect(() => withDefaultLimits(given)).toThrow(says);
});

it('has none of its limits in what was validated before', () => {
	expect(Object.keys(NO_EXPRESSION_LIMITS)).toEqual(Object.keys(DEFAULT_DEFINITION_LIMITS.expression));
	expect(Object.values(NO_EXPRESSION_LIMITS).every((limit) => limit === Infinity)).toBe(true);
});

it("has CEL's own defaults", () => {
	const { depth, listItems, mapEntries, arguments: args } = DEFAULT_DEFINITION_LIMITS.expression;
	const environment = new Environment();
	const listOf = (count: number) => Array(count).fill('1').join(',');
	const mapOf = (count: number) => Array.from({ length: count }, (_, index) => `${index}: 1`).join(',');
	expect(() => environment.parse(`${'('.repeat(depth)}1${')'.repeat(depth)}`)).toThrow(`(${depth})`);
	expect(() => environment.parse(`[${listOf(listItems + 1)}]`)).toThrow(`(${listItems})`);
	expect(() => environment.parse(`{${mapOf(mapEntries + 1)}}`)).toThrow(`(${mapEntries})`);
	expect(() => environment.parse(`f(${listOf(args + 1)})`)).toThrow(`(${args})`);
});

it.each([{}, { states: 1 }, { contextBytes: 1 }, { states: undefined, contextBytes: 200 }])('takes limits of proceeding that are given in part: %o', (limits) => {
	expect(() => checkProceedLimits(limits)).not.toThrow();
});

it.each([
	{ given: { states: 0 }, says: 'limits.states must be a whole number of 1 or more, but is 0' },
	{ given: { states: Number.NaN }, says: 'limits.states must be a whole number of 1 or more, but is NaN' },
	{ given: { contextBytes: 1.5 }, says: 'limits.contextBytes must be a whole number of 1 or more, but is 1.5' },
	{ given: { assigns: 5 }, says: 'limits.assigns is no limit' },
])('throws for what cannot be a limit of proceeding: $says', ({ given, says }) => {
	expect(() => checkProceedLimits(given)).toThrow(says);
});
