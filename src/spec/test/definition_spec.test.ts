import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { as, makingOf, objectOf } from '../../test/making.ts';
import type { TomatonDefinition } from '../../types/tomaton_types.ts';
import { makeDefinitionSpec } from '../definition_spec.ts';

const { definition } = makingOf();
const integer = { type: 'integer' } as const;

/** Whether the spec, as a JSON Schema, takes the small definition with this changed in it. */
const takes = (changed: Readonly<Record<string, unknown>> = {}): boolean => new Ajv2020().compile(makeDefinitionSpec())({ ...definition, ...changed });

/** Every schema in `schema` that says nothing at all. */
const saysNothing = (schema: unknown): boolean => typeof schema === 'object' && schema !== null && (Object.keys(schema).length === 0 || Object.values(schema).some(saysNothing));

describe('the file in docs/', () => {
	it('is what the code gives with the default limits: `npm run spec` writes it again', () => {
		expect(JSON.parse(readFileSync(new URL('../../../docs/tomaton.spec.json', import.meta.url), 'utf8'))).toEqual(makeDefinitionSpec());
	});
});

describe('makeDefinitionSpec', () => {
	it('says something of every part, and what each named one is', () => {
		const { $defs } = makeDefinitionSpec();
		expect(saysNothing(makeDefinitionSpec())).toBe(false);
		expect(Object.keys($defs as object).sort()).toEqual(['Assign', 'CelObjectSchema', 'CelValueSchema', 'Expression', 'Extractor', 'FunctionSignature', 'FunctionValueSchema', 'InputSchema', 'State']);
		for (const part of Object.values($defs as object)) {
			expect(part).toHaveProperty('description');
		}
	});

	it('has the limits it is given, and the defaults for the others', () => {
		const spec = makeDefinitionSpec({ limits: { name: { length: 64 }, description: { length: 80 }, expression: { depth: 20 } } });
		expect(spec.description).toContain('a name has at most 64 characters, a description at most 80 characters, and an expression at most 2000 characters, 100000 parts (`1 + 2` has three), 20 levels');
		expect(spec).toHaveProperty(['properties', 'functions', 'propertyNames', 'maxLength'], 64);
		expect(spec).toHaveProperty(['$defs', 'CelObjectSchema', 'properties', 'description', 'maxLength'], 80);
		expect(spec).toHaveProperty(['$defs', 'Expression', 'properties', 'expression', 'maxLength'], 2000);
	});

	it('throws for a limit that cannot be one', () => {
		expect(() => makeDefinitionSpec({ limits: { name: { length: 0 } } })).toThrow('limits.name.length must be a whole number of 1 or more');
	});
});

describe('the spec, as a JSON Schema', () => {
	const signature = (parameters: ReadonlyArray<unknown>): Readonly<Record<string, unknown>> => ({ functions: { twice: { parameters, returns: integer } } });

	it('takes a definition, with every form of a type', () => {
		expect(takes()).toBe(true);
		const context: TomatonDefinition['context'] = objectOf({
			whole: { type: 'integer' },
			part: { type: 'number' },
			yes: { type: 'boolean' },
			suit: { type: 'string' },
			lists: { type: 'array', items: { type: 'array', items: { $ref: '#/$defs/Stone' } } },
			step: { type: 'integer', minimum: -1, maximum: 1, description: 'back, not at all, or on' },
			share: { type: 'number', minimum: 0.5 },
			word: { type: 'string', maxLength: 3 },
			suitOf: { type: 'string', enum: ['S', 'H'] },
			few: { type: 'array', items: { type: 'integer' }, maxItems: 3 },
		});
		expect(takes({ context })).toBe(true);
		expect(takes(signature([{ type: 'any', name: 'A' }, { type: 'array', items: { type: 'any', name: 'A' } }]))).toBe(true);
	});

	it.each([
		['a key it does not know', { more: 1 }],
		['no state `start`', { states: {} }],
		['a state named `final`', { states: { ...definition.states, final: definition.states.start } }],
		['a word that is no name', { context: objectOf({ while: integer }) }],
		['a name every JavaScript object has', { context: objectOf({ constructor: integer }) }],
		['a name with a space', { context: objectOf({ 'my stones': integer }) }],
		['a name that is too long', { context: objectOf({ ['a'.repeat(1001)]: integer }) }],
		['a type with a small letter', { $defs: { stone: objectOf({ weight: integer }) } }],
		['a function with a capital letter', { functions: { Twice: definition.functions.twice } }],
		['an input named `to`', { input: objectOf({ to: integer }) }],
		['a function named `ctx`', { functions: { ctx: definition.functions.twice } }],
		['an input named as something of CEL', { input: objectOf({ type: integer }) }],
		['a type of one letter', { $defs: { S: objectOf({ weight: integer }) } }],
		['an expression that is too long', { extractors: { long: { ...as('1'.repeat(2001)), returns: integer } } }],
		['a name twice in a scope', { extractors: { stones: { ...as('ctx.stones', 'ctx', 'ctx'), returns: integer } } }],
		['a type that has no CEL type', { context: objectOf({ stones: { type: 'null' } as never }) }],
		['a limit that is not whole on an integer', { context: objectOf({ stones: { type: 'integer', minimum: 0.5 } }) }],
		['a list of no text', { context: objectOf({ suit: { type: 'string', enum: [] } }) }],
		['a description that is too long', { context: objectOf({ suit: { type: 'string', description: 'x'.repeat(1001) } }) }],
		['a limit of another type', { context: objectOf({ stones: { type: 'integer', maxLength: 3 } as never }) }],
		['a $ref to somewhere else', { context: objectOf({ stone: { $ref: '#/Stone' } }) }],
		['any type in a context', { context: objectOf({ stones: { type: 'any', name: 'A' } as never }) }],
		['any type by a word', signature([{ type: 'any', name: 'Any' }])],
	])('refuses %s', (_, changed) => {
		expect(takes(changed)).toBe(false);
	});
});
