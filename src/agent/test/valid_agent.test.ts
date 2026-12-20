/** A checked agent: what is put together for the rules to check and for asking it. */
import { Effect, Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { celDefinitionWithImpureFunctions, compileExpression } from '../../cel/cel.ts';
import { runnable } from '../../engine/test/tomaton.ts';
import { readAgentTypes } from '../agent_types.ts';
import { assembleAgent } from '../valid_agent.ts';
import { changedTaker } from './agent.ts';

const tomaton = runnable();
const assembled = (change: (agent: any) => void = () => {}) => {
	const definition = changedTaker(change);
	return Effect.runSync(Effect.flatMap(readAgentTypes({ tomaton, definition }), (types) => assembleAgent({ tomaton, definition, types })));
};
const agent = assembled();
const typed = (expression: string): string =>
	Effect.runSync(compileExpression({ celDefinition: agent.celDefinition, expression }).pipe(Effect.match({ onSuccess: (compiled) => compiled.type, onFailure: (error) => `refused: ${error.message}` })));

describe('assembleAgent', () => {
	it('keeps the definition and the tomaton it was read for', () => {
		expect(agent.definition.schemaVersion).toBe(1);
		expect(agent.tomaton).toBe(tomaton);
	});

	it('has a `Cel` of its own, not the one of the tomaton', () => {
		expect(agent.cel).not.toBe(tomaton.cel);
	});

	it('has one CEL definition, and it reads these five things and nothing else', () => {
		expect(Object.keys(agent.celDefinition.variables)).toEqual(['context', 'info', 'initialAction', 'actorIndex', 'actors']);
	});

	it('has a schema for the values of its context, limits included', () => {
		const fits = Schema.is(agent.contextSchema);
		expect(fits({ counts: [], action: { count: 0 }, asked: 0, note: '' })).toBe(true);
		expect(fits({ counts: [1, 2, 3, 4], action: { count: 0 }, asked: 0, note: '' })).toBe(false);
		expect(fits({ counts: [], action: { count: 7 }, asked: 0, note: '' })).toBe(false);
		expect(fits({ counts: [], action: { count: 0 }, asked: 0 })).toBe(false);
	});
});

describe('the CEL definition of an agent', () => {
	it.each([
		['context.asked', 'int'],
		['context.action', 'Pick'],
		['context.action.count', 'int'],
		['info.deckSize', 'int'],
		['info.isCurrentActor', 'bool'],
		['initialAction', 'Pick'],
		['actorIndex', 'int'],
		['actors', 'list<int>'],
		['[3, 2, 1].filter(n, n <= info.deckSize)', 'list<int>'],
		['sum(actors)', 'int'],
	])('%s  is  %s', (expression, expected) => {
		expect(typed(expression)).toBe(expected);
	});

	it.each([
		["the tomaton's own data: `context` is the agent's", 'context.deck', 'refused: No such key: deck'],
		['an action someone sent', 'action.count', 'refused: Unknown variable: action'],
		['the name of the state', 'state', 'refused: Unknown variable: state'],
		['the view', 'view', 'refused: Unknown variable: view'],
		['actions by name', 'available', 'refused: Unknown variable: available'],
		// There is no function to ask the tomaton about an action: an agent is taken to know the rules.
		['a question to the tomaton about an action', 'accepts_TAKE(2)', "refused: found no matching overload for 'accepts_TAKE(int)'"],
		['a draw, outside the value of an assign', 'random(1, 6)', "refused: found no matching overload for 'random(int, int)'"],
	])('cannot read or call %s', (_label, expression, expected) => {
		expect(typed(expression)).toBe(expected);
	});

	it('may draw in the value of an assign', () => {
		const inAssign = Effect.runSync(compileExpression({ celDefinition: celDefinitionWithImpureFunctions(agent.celDefinition), expression: 'shuffle([3, 2, 1].filter(n, n <= info.deckSize))' }));
		expect(inAssign.type).toBe('list<int>');
	});
});
