/** The shape of an agent definition, and what the system provides to one. */
import { describe, expect, it } from 'vitest';
import oddWordAgent from '../../../test/odd-word.agent.json' with { type: 'json' };
import { MAX_STATES } from '../state.ts';
import { MAX_AGENT_BYTES, AGENT_SCHEMA_VERSION, AGENT_VARIABLES, AgentDefinition, AgentStateForms } from '../agent.ts';
import { type Case, reasonLinesOf } from './reason_lines.ts';

const EMPTY_STRUCT = { type: 'object', properties: {}, additionalProperties: false };
const AT = 'mainFunction.states.start';

/** The smallest agent there is: no data, and one state that ends the working out and gives the tomaton's initial action. */
const smallest = (): Record<string, any> => ({
	schemaVersion: 1,
	mainFunction: {
		contextSchema: EMPTY_STRUCT,
		initialContext: {},
		states: { start: { type: 'final', action: 'initialAction' } },
	},
});

/** What the schema says about the smallest agent after `change`. */
const reasonLinesAfter = (change: (agent: any) => void): ReadonlyArray<string> => {
	const agent = smallest();
	change(agent);
	return reasonLinesOf({ schema: AgentDefinition, value: agent });
};
const reasonLinesOfState = (state: unknown): ReadonlyArray<string> => reasonLinesAfter((agent) => (agent.mainFunction.states.start = state));

describe('an agent definition', () => {
	it('is accepted in its smallest form', () => {
		expect(reasonLinesAfter(() => {})).toEqual([]);
	});

	it('accepts the example agent', () => {
		expect(reasonLinesOf({ schema: AgentDefinition, value: structuredClone(oddWordAgent) })).toEqual([]);
	});

	it.each(['schemaVersion', 'mainFunction'])('requires `%s`', (key) => {
		expect(reasonLinesAfter((agent) => delete agent[key])).toEqual([`${key}: Missing key`]);
	});

	it.each(['contextSchema', 'initialContext', 'states'])('requires `mainFunction.%s`', (key) => {
		expect(reasonLinesAfter((agent) => delete agent.mainFunction[key])).toEqual([`mainFunction.${key}: Missing key`]);
	});

	it.each([
		['types of its own', '$defs'],
		['a view', 'view'],
		['an action type of its own', 'actionSchema'],
		['a result', 'result'],
		['an init function', 'initFunction'],
		['`getEventName`: the final state gives the action', 'getEventName'],
		['`payloads`: the final state gives the action', 'payloads'],
	])('has no %s', (_label, key) => {
		expect(reasonLinesAfter((agent) => (agent[key] = {}))).toEqual([`${key}: Expected no excess property`]);
	});

	it.each([
		['its states at the top: they are in `mainFunction`', 'states'],
		['its context at the top: it is in `mainFunction`', 'contextSchema'],
	])('has no %s', (_label, key) => {
		expect(reasonLinesAfter((agent) => (agent[key] = {}))).toEqual([`${key}: Expected no excess property`]);
	});

	it('reports everything wrong with the shape at once', () => {
		expect(
			reasonLinesAfter((agent) => {
				agent.mainFunction.initialContext = [];
				agent.mainFunction.states.start.action = '';
			}),
		).toHaveLength(2);
	});
});

describe('the version of the format', () => {
	it('is 1, and must be written', () => {
		expect(AGENT_SCHEMA_VERSION).toBe(1);
		expect(reasonLinesAfter((agent) => (agent.schemaVersion = 2))).toEqual(['schemaVersion: Expected 1']);
	});
});

describe("an agent's name", () => {
	it('is not part of an agent: its name is words for people, in an app\'s display strings', () => {
		expect(reasonLinesAfter((agent) => (agent.name = 'Taker'))).toEqual(['name: Expected no excess property']);
	});
});

describe('the states', () => {
	it('are transient or final: an agent never waits', () => {
		expect(Object.keys(AgentStateForms)).toEqual(['transient', 'final']);
	});

	it.each<Case>([
		['a final state may have assigns', { type: 'final', assigns: [{ path: 'context.x', value: '1' }], action: 'initialAction' }, []],
		['a transient state has assigns and a `next`', { type: 'transient', assigns: [], next: [{ target: 'start' }] }, []],
		['a transient state may leave out its assigns', { type: 'transient', next: [{ guard: 'true', target: 'start' }, { target: 'start' }] }, []],
		['a state that waits is refused', { type: 'wait', activeActors: 'actors' }, [`${AT}.type: "type" must be one of "transient", "final"`]],
		['a state without a `type` is refused', { assigns: [] }, [`${AT}.type: "type" must be one of "transient", "final"`]],
		['a transient state needs a `next`', { type: 'transient' }, [`${AT}.next: Missing key`]],
		['a transient state whose last transition has a guard is refused', { type: 'transient', next: [{ guard: 'true', target: 'start' }] }, [`${AT}.next: the last transition must have no "guard": it says where to go when no guard is true`]],
		['a final state has no `next`', { type: 'final', action: 'initialAction', next: [{ target: 'start' }] }, [`${AT}.next: Expected no excess property`]],
		['a transient state gives no action: only a final state does', { type: 'transient', next: [{ target: 'start' }], action: 'initialAction' }, [`${AT}.action: Expected no excess property`]],
		// An agent shows nobody anything: only a tomaton's main function says where the view is shown.
		['a transient state does not say `showView`', { type: 'transient', next: [{ target: 'start' }], showView: 'true' }, [`${AT}.showView: Expected no excess property`]],
	])('%s', (_label, state, expected) => {
		expect(reasonLinesOfState(state)).toEqual(expected);
	});

	it('may be as many as a tomaton has at most, and no more', () => {
		const states = (count: number) =>
			Object.fromEntries(Array.from({ length: count }, (_, index) => [index === 0 ? 'start' : `s${index}`, { type: 'final', action: 'initialAction' }]));
		expect(MAX_STATES).toBe(500);
		expect(reasonLinesAfter((agent) => (agent.mainFunction.states = states(500)))).toEqual([]);
		expect(reasonLinesAfter((agent) => (agent.mainFunction.states = states(501)))).toEqual(['mainFunction.states: Expected a value with at most 500 entries']);
	});

	it.each<Case>([
		['50 assigns in a state are allowed', { type: 'final', assigns: Array.from({ length: 50 }, () => ({ path: 'context.x', value: '1' })), action: 'initialAction' }, []],
		['50 transitions in a transient state are allowed', { type: 'transient', next: Array.from({ length: 50 }, () => ({ target: 'start' })) }, []],
	])('has the limits of a tomaton inside a state: %s', (_label, state, expected) => {
		expect(reasonLinesOfState(state)).toEqual(expected);
	});

	it.each([
		['51 assigns', { type: 'final', assigns: Array.from({ length: 51 }, () => ({ path: 'context.x', value: '1' })), action: 'initialAction' }],
		['51 transitions', { type: 'transient', next: Array.from({ length: 51 }, () => ({ target: 'start' })) }],
	])('refuses %s in a state, as a tomaton does', (_label, state) => {
		expect(reasonLinesOfState(state)).toHaveLength(1);
	});
});

describe('the `action` of a final state', () => {
	it.each<Case>([
		['an expression is accepted, whatever it says: the validator reads it', 'context.action', []],
		['is required: a final state always gives the action', undefined, [`${AT}.action: Missing key`]],
		['an empty string is not an expression', '', [`${AT}.action: Expected a value with a length between 1 and 2000`]],
		['is one expression, not fields of expressions', { target: 'context.target' }, [`${AT}.action: Expected Cel`]],
	])('%s', (_label, expression, expected) => {
		expect(reasonLinesOfState(expression === undefined ? { type: 'final' } : { type: 'final', action: expression })).toEqual(expected);
	});
});

describe('the limits', () => {
	it('are 1 MB for a definition', () => {
		expect(MAX_AGENT_BYTES).toBe(1_048_576);
	});
});

describe('what the system provides to an agent', () => {
	it('is these five variables, each described', () => {
		expect(Object.keys(AGENT_VARIABLES)).toEqual(['info', 'initialAction', 'actorIndex', 'actors', 'context']);
		for (const variable of Object.values(AGENT_VARIABLES)) {
			expect(variable.provides).not.toBe('');
			expect(variable.type).not.toBe('');
		}
	});

	it('can be written in one case only: its own context, by assigns', () => {
		const writable = Object.entries(AGENT_VARIABLES).filter(([, variable]) => variable.writable !== 'no');
		expect(writable.map(([name, variable]) => [name, variable.writable])).toEqual([['context', 'only by `assigns`']]);
	});

	it('says of the context that it is kept from one question to the next', () => {
		expect(AGENT_VARIABLES.context.provides).toContain('each question starts from where the last one left it');
	});

	it("gives the agent the tomaton's info, not its view", () => {
		expect(AGENT_VARIABLES.info.type).toBe("the tomaton's `infoSchema`");
		expect(Object.keys(AGENT_VARIABLES)).not.toContain('view');
	});
});
