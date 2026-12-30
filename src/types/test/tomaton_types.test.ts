import { expect, it } from 'vitest';
import { DEFAULT_DEFINITION_LIMITS } from '../limits.ts';
import { makeTomatonDefinition, type States } from '../tomaton_types.ts';
import { readsAs } from './reads_as.ts';

const TomatonDefinition = makeTomatonDefinition(DEFAULT_DEFINITION_LIMITS);

const holding = (properties: Readonly<Record<string, unknown>>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const TO_FINAL = { expression: 'to.final', scope: ['to'] };

/** A pile of stones that actors take from. */
const DEFINITION = {
	$defs: {},
	context: holding({ stones: { type: 'integer' } }),
	input: holding({ count: { type: 'integer' } }),
	functions: { smaller: { parameters: [{ type: 'integer' }, { type: 'integer' }], returns: { type: 'integer' } } },
	states: { start: { assigns: [{ path: { expression: 'ctx.stones', scope: ['ctx'] }, value: { expression: '0', scope: [] } }], next: TO_FINAL } },
	extractors: { isOver: { expression: 'ctx.stones == 0', scope: ['ctx'], returns: { type: 'boolean' } } },
};

it('reads a definition', () => {
	expect(readsAs({ schema: TomatonDefinition, value: DEFINITION })).toBe('read');
});

it.each(['$defs', 'context', 'input', 'functions', 'states', 'extractors'])('needs %s', (part) => {
	expect(readsAs({ schema: TomatonDefinition, value: { ...DEFINITION, [part]: undefined } })).toContain(`["${part}"]`);
});

it('takes an object inside another by a reference alone, since it has a name nowhere else', () => {
	const card = holding({ rank: { type: 'integer' } });
	expect(readsAs({ schema: TomatonDefinition, value: { ...DEFINITION, $defs: { Card: card }, context: holding({ card: { $ref: '#/$defs/Card' } }) } })).toBe('read');
	expect(readsAs({ schema: TomatonDefinition, value: { ...DEFINITION, context: holding({ card }) } })).toContain('["context"]["properties"]["card"]');
});

it.each([
	{ changed: { $defs: { Count: { type: 'integer' } } }, at: '["Count"]' },
	{ changed: { context: { type: 'integer' } }, at: '["context"]' },
	{ changed: { input: { type: 'integer' } }, at: '["input"]' },
	{ changed: { states: { wait: { assigns: [], next: TO_FINAL } } }, at: '["start"]' },
	{ changed: { states: { start: { assigns: [], next: 'to.final' } } }, at: '["next"]' },
	{ changed: { extractors: { isOver: TO_FINAL } }, at: '["returns"]' },
	{ changed: { $defs: { A: holding({}) } }, at: '["$defs"]["A"]' },
	{ changed: { states: { ...DEFINITION.states, 'a b': DEFINITION.states.start } }, at: '["states"]["a b"]' },
	{ changed: { states: { ...DEFINITION.states, final: DEFINITION.states.start } }, at: '["states"]["final"]' },
	{ changed: { functions: { make: { parameters: [], returns: { type: 'any', name: 'A' } } } }, at: '["make"]["returns"]' },
])('refuses what is not written as it must be, and says where: $at', ({ changed, at }) => {
	expect(readsAs({ schema: TomatonDefinition, value: { ...DEFINITION, ...changed } })).toContain(at);
});

it.each([
	{ limits: { name: { length: 7 } }, says: 'read' },
	{ limits: { name: { length: 6 } }, says: 'a name must have 6 characters or fewer\n  at ["functions"]["smaller"]' },
	{ limits: { expression: { ...DEFAULT_DEFINITION_LIMITS.expression, length: 15 } }, says: 'read' },
	{ limits: { expression: { ...DEFAULT_DEFINITION_LIMITS.expression, length: 14 } }, says: 'an expression must have 14 characters or fewer\n  at ["extractors"]["isOver"]["expression"]' },
])('holds names and expressions to the limits it is made with: $limits', ({ limits, says }) => {
	const read = readsAs({ schema: makeTomatonDefinition({ ...DEFAULT_DEFINITION_LIMITS, ...limits }), value: DEFINITION });
	expect(read).toContain(says);
});

it('has no states without a start in TypeScript either', () => {
	// @ts-expect-error an input enters at `start`
	const states: States = {};
	expect(states).toEqual({});
});
