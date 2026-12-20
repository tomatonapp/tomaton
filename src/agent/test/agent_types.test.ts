/** The types an agent's expressions are checked against. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { runnable } from '../../engine/test/tomaton.ts';
import { typeName } from '../../types/type.ts';
import { readAgentTypes } from '../agent_types.ts';
import { changedTaker } from './agent.ts';

const tomaton = runnable();
const read = (change: (agent: any) => void = () => {}) => readAgentTypes({ tomaton, definition: changedTaker(change) });
const types = Effect.runSync(read());
const reasonsOf = (change: (agent: any) => void): ReadonlyArray<string> =>
	Effect.runSync(read(change).pipe(Effect.match({ onSuccess: () => [], onFailure: (invalid) => invalid.reasons.map((reason) => `${reason.path}: ${reason.message}`) })));

describe('readAgentTypes', () => {
	it("gives the tomaton's info as the agent reads it", () => {
		expect(types.infoType.name).toBe('Info');
		expect(Object.keys(types.infoType.fields)).toEqual(Object.keys(tomaton.types.infoType.fields));
	});

	it("gives the tomaton's action as the agent gives it", () => {
		expect(typeName(types.actionType)).toBe(typeName(tomaton.types.actionType));
		expect(Object.keys(types.actionType.fields)).toEqual(['count']);
	});

	it("gives the very type of the action where the agent's context names it in `$defs`", () => {
		expect(types.contextType.fields.action).toBe(types.actionType);
	});

	it("names the agent's own context `Context`: the tomaton's is not among its types", () => {
		expect(types.contextType.name).toBe('Context');
		expect(Object.keys(types.contextType.fields)).toEqual(['counts', 'action', 'asked', 'note']);
		expect(types.structs.map((struct) => struct.name)).toEqual(['Card', 'Pick', 'Info', 'Context']);
	});

	it('makes types of its own: they are not the ones the tomaton was read with', () => {
		expect(types.infoType).not.toBe(tomaton.types.infoType);
		expect(types.actionType).not.toBe(tomaton.types.actionType);
	});

	it("lets the context refer to the tomaton's `$defs`", () => {
		const withCard = Effect.runSync(read((agent) => (agent.mainFunction.contextSchema.properties.asked = { $ref: '#/$defs/Card' })));
		expect(typeName(withCard.contextType.fields.asked ?? { kind: 'int' })).toBe('Card');
	});

	it.each<readonly [string, (agent: any) => void, ReadonlyArray<string>]>([
		['the context is not a struct', (agent) => (agent.mainFunction.contextSchema = { type: 'integer' }), ['mainFunction.contextSchema: the context must be an object with "properties"']],
		[
			'the context refers to a type the tomaton does not have',
			(agent) => (agent.mainFunction.contextSchema.properties.asked = { $ref: '#/$defs/Nope' }),
			['mainFunction.contextSchema.properties.asked.$ref: "$ref" must point to an entry of "$defs", written as "#/$defs/Name"'],
		],
		[
			'a field of the context is left out of `required`',
			(agent) => (agent.mainFunction.contextSchema.required = ['counts', 'action', 'asked']),
			['mainFunction.contextSchema.required: "required" must list every field, and "note" is left out: a struct has no optional fields'],
		],
	])('fails when %s', (_label, change, expected) => {
		expect(reasonsOf(change)).toEqual(expected);
	});
});
