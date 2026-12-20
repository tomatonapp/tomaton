/** The `initFunction` section: the states a session runs once, when it starts. */
import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { InitStateForms, initFunction } from '../init_function.ts';
import { type Case, reasonLinesOf } from './reason_lines.ts';

const Section = Schema.Struct({ initFunction });
const WHICH_STATE = '"type" must be one of "transient", "final"';
const AT = 'initFunction.states.start';

/** What the schema says about an init function whose `start` state is `state`. */
const reasonLinesOfState = (state: unknown): ReadonlyArray<string> => reasonLinesOf({ schema: Section, value: { initFunction: { states: { start: state } } } });

type StateCase = readonly [label: string, state: unknown, expected: ReadonlyArray<string>];

describe('the section', () => {
	it.each<Case>([
		['a tomaton with nothing to prepare', { initFunction: { states: { start: { type: 'final' } } } }, []],
		['is required', {}, ['initFunction: Missing key']],
		['requires `states`', { initFunction: {} }, ['initFunction.states: Missing key']],
		['holds nothing but `states`', { initFunction: { states: { start: { type: 'final' } }, contextSchema: {} } }, ['initFunction.contextSchema: Expected no excess property']],
		['`states` is an object by name', { initFunction: { states: [] } }, ['initFunction.states: Expected object']],
	])('%s', (_label, value, expected) => {
		expect(reasonLinesOf({ schema: Section, value })).toEqual(expected);
	});

	it('has at most 500 states', () => {
		const states = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`s${index}`, { type: 'final' }]));
		expect(reasonLinesOf({ schema: Section, value: { initFunction: { states: states(500) } } })).toEqual([]);
		expect(reasonLinesOf({ schema: Section, value: { initFunction: { states: states(501) } } })).toEqual(['initFunction.states: Expected a value with at most 500 entries']);
	});
});

describe('the states', () => {
	it('are a transient state and a final state, by `type`: nothing is sent before the init function has finished, so nothing waits', () => {
		expect(Object.keys(InitStateForms)).toEqual(['transient', 'final']);
	});

	it.each<StateCase>([
		['a transient state', { type: 'transient', assigns: [{ path: 'context.currentActorIndex', value: '0' }], next: [{ target: 'dealt' }] }, []],
		['a final state with assigns', { type: 'final', assigns: [{ path: 'context.currentActorIndex', value: '0' }] }, []],
		['a final state with nothing but its type', { type: 'final' }, []],
		['a state that waits', { type: 'wait', activeActors: 'actors' }, [`${AT}.type: ${WHICH_STATE}`]],
		['no `type`', { assigns: [] }, [`${AT}.type: ${WHICH_STATE}`]],
		['not an object', 'final', [`${AT}: expected an object with "type"`]],
		['a transient state without `next`', { type: 'transient' }, [`${AT}.next: Missing key`]],
		['a final state with a `next`: the init function has finished there', { type: 'final', next: [{ target: 'start' }] }, [`${AT}.next: Expected no excess property`]],
		['a final state with an `action`, which only an agent gives', { type: 'final', action: 'initialAction' }, [`${AT}.action: Expected no excess property`]],
		// No view is shown while the init function runs: the first is where the main function's `start` waits.
		['a transient state that says `showView`', { type: 'transient', next: [{ target: 'dealt' }], showView: 'true' }, [`${AT}.showView: Expected no excess property`]],
	])('%s', (_label, state, expected) => {
		expect(reasonLinesOfState(state)).toEqual(expected);
	});
});
