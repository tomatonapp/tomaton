/** The `mainFunction` section: a tomaton's data, its states, its view, its info and its result. */
import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { MainStateForms, mainFunction } from '../main_function.ts';
import { type Case, reasonLinesOf } from './reason_lines.ts';

const Section = Schema.Struct({ mainFunction });
const EMPTY_STRUCT = { type: 'object', properties: {}, additionalProperties: false };
const WHICH_STATE = '"type" must be one of "transient", "wait", "final"';

/** The smallest main function there is: no data, one state that waits, nothing shown. */
const smallest = (): Record<string, unknown> => ({
	contextSchema: EMPTY_STRUCT,
	initialContext: {},
	states: { start: { type: 'wait', activeActors: 'actors', next: [{ target: 'start' }] } },
	viewSchema: EMPTY_STRUCT,
	view: {},
	infoSchema: EMPTY_STRUCT,
	info: {},
	result: 'actors.map(p, 0)',
});

/** What the schema says about the smallest main function after `change`. */
const reasonLinesAfter = (change: (main: any) => void): ReadonlyArray<string> => {
	const main = smallest();
	change(main);
	return reasonLinesOf({ schema: Section, value: { mainFunction: main } });
};

/** What the schema says about a main function whose `start` state is `state`. */
const reasonLinesOfState = (state: unknown): ReadonlyArray<string> => reasonLinesAfter((main) => (main.states.start = state));

type StateCase = readonly [label: string, state: unknown, expected: ReadonlyArray<string>];
const AT = 'mainFunction.states.start';
/** What is said of a `next` whose last transition has a guard. */
const LAST_HAS_NO_GUARD = 'the last transition must have no "guard": it says where to go when no guard is true';

describe('the section', () => {
	it('is accepted in its smallest form', () => {
		expect(reasonLinesAfter(() => {})).toEqual([]);
	});

	it('is required', () => {
		expect(reasonLinesOf({ schema: Section, value: {} })).toEqual(['mainFunction: Missing key']);
	});

	it.each(['contextSchema', 'initialContext', 'states', 'viewSchema', 'view', 'infoSchema', 'info', 'result'])('requires `%s`', (key) => {
		expect(reasonLinesAfter((main) => delete main[key])).toEqual([`mainFunction.${key}: Missing key`]);
	});

	it.each([
		['functions of its own', 'functions'],
		['a local context', 'localContextSchema'],
		['arguments', 'args'],
		['actions by name: the one action is `actionSchema`, beside it', 'actions'],
	])('has no %s', (_label, key) => {
		expect(reasonLinesAfter((main) => (main[key] = {}))).toEqual([`mainFunction.${key}: Expected no excess property`]);
	});
});

describe('the data', () => {
	it.each<readonly [string, (main: any) => void, ReadonlyArray<string>]>([
		['`contextSchema` is a type declaration', (main) => (main.contextSchema = { type: 'record' }), ['mainFunction.contextSchema.type: "type" must be one of "string", "integer", "number", "boolean", "array", "object"']],
		['`initialContext` is an object', (main) => (main.initialContext = []), ['mainFunction.initialContext: Expected object']],
		[
			'`initialContext` holds no null',
			(main) => (main.initialContext = { highestScoringActorIndex: null }),
			['mainFunction.initialContext.highestScoringActorIndex: expected a string, a number, true or false, a list or an object; there is no null'],
		],
		// Whether the initial context matches its type needs the type read first: the validator does that.
		['initial context that does not match its type is refused only by the validator', (main) => (main.initialContext = { stray: 1 }), []],
	])('%s', (_label, change, expected) => {
		expect(reasonLinesAfter(change)).toEqual(expected);
	});
});

describe('the states', () => {
	it('are the three forms, by `type`', () => {
		expect(Object.keys(MainStateForms)).toEqual(['transient', 'wait', 'final']);
	});

	it.each<StateCase>([
		['a transient state', { type: 'transient', next: [{ target: 'start' }] }, []],
		['a state that waits', { type: 'wait', activeActors: 'actors', next: [{ target: 'start' }] }, []],
		['a final state', { type: 'final' }, []],
		['a `type` that names no form', { type: 'loop' }, [`${AT}.type: ${WHICH_STATE}`]],
		['no `type`', { assigns: [] }, [`${AT}.type: ${WHICH_STATE}`]],
		['not an object', 'final', [`${AT}: expected an object with "type"`]],
	])('%s', (_label, state, expected) => {
		expect(reasonLinesOfState(state)).toEqual(expected);
	});

	it('must be an object by name', () => {
		expect(reasonLinesAfter((main) => (main.states = []))).toEqual(['mainFunction.states: Expected object']);
	});

	it('are at most 500', () => {
		const states = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`s${index}`, { type: 'final' }]));
		expect(reasonLinesAfter((main) => (main.states = states(500)))).toEqual([]);
		expect(reasonLinesAfter((main) => (main.states = states(501)))).toEqual(['mainFunction.states: Expected a value with at most 500 entries']);
	});
});

describe('a state that waits', () => {
	const ANYONE = 'actors';
	const NEXT = [{ target: 'start' }];

	it.each<StateCase>([
		['who is active, assigns and where the action leads', { type: 'wait', activeActors: '[context.currentActorIndex]', assigns: [{ path: 'context.currentActorIndex', value: '1' }], next: [{ target: 'start' }] }, []],
		['who is active and where the action leads: `assigns` may be left out', { type: 'wait', activeActors: ANYONE, next: NEXT }, []],
		// A state that waits is left only through `next`: one without it would never be left.
		['without `next`', { type: 'wait', activeActors: ANYONE }, [`${AT}.next: Missing key`]],
		['without `activeActors`', { type: 'wait', next: NEXT }, [`${AT}.activeActors: Missing key`]],
		// Who is active is an expression, worked out from the context: it cannot be written out as a list.
		['`activeActors` written out as a list', { type: 'wait', activeActors: [0, 1], next: NEXT }, [`${AT}.activeActors: Expected Cel`]],
		['an empty `activeActors`', { type: 'wait', activeActors: '', next: NEXT }, [`${AT}.activeActors: Expected a value with a length between 1 and 2000`]],
		// As in a transient state, the last transition has no guard, so the action always leads somewhere: to stay, it leads back to the state itself.
		['a guarded transition, then one back to itself', { type: 'wait', activeActors: ANYONE, next: [{ guard: 'action.target > 0', target: 'vote' }, { target: 'start' }] }, []],
		['transitions that all have a guard', { type: 'wait', activeActors: ANYONE, next: [{ guard: 'true', target: 'start' }] }, [`${AT}.next: ${LAST_HAS_NO_GUARD}`]],
		['an empty `next`', { type: 'wait', activeActors: ANYONE, next: [] }, [`${AT}.next: Expected a value with a length of at least 1`]],
		// The action has no guard of its own: who is active is all that decides whether it is taken, and the tomaton judges what was sent in its assigns and transitions.
		['a guard of its own', { type: 'wait', activeActors: ANYONE, next: NEXT, guard: 'action.target > 0' }, [`${AT}.guard: Expected no excess property`]],
		['actions by name, as `on`: a tomaton has one action', { type: 'wait', activeActors: ANYONE, next: NEXT, on: { READY: {} } }, [`${AT}.on: Expected no excess property`]],
		['a `from`: who is active is `activeActors`', { type: 'wait', activeActors: ANYONE, next: NEXT, from: 'actors' }, [`${AT}.from: Expected no excess property`]],
		['that shows the view once its assigns have run', { type: 'wait', activeActors: ANYONE, showView: 'true', next: NEXT }, []],
		['a `showView` that is not CEL', { type: 'wait', activeActors: ANYONE, showView: true, next: NEXT }, [`${AT}.showView: Expected Cel`]],
	])('%s', (_label, state, expected) => {
		expect(reasonLinesOfState(state)).toEqual(expected);
	});
});

describe('a transient state', () => {
	it.each<StateCase>([
		['with assigns and where it leads', { type: 'transient', assigns: [{ path: 'context.currentActorIndex', value: '1' }], next: [{ target: 'start' }] }, []],
		['that shows the view once its assigns have run', { type: 'transient', showView: 'context.currentActorIndex == 0', next: [{ target: 'start' }] }, []],
		['an empty `showView`', { type: 'transient', showView: '', next: [{ target: 'start' }] }, [`${AT}.showView: Expected a value with a length between 1 and 2000`]],
	])('%s', (_label, state, expected) => {
		expect(reasonLinesOfState(state)).toEqual(expected);
	});
});

describe('a final state', () => {
	it.each<StateCase>([
		['with nothing but its type', { type: 'final' }, []],
		['with assigns', { type: 'final', assigns: [{ path: 'context.over', value: 'true' }] }, []],
		['with a `next`: the session is over', { type: 'final', next: [{ target: 'start' }] }, [`${AT}.next: Expected no excess property`]],
		['that says who is active', { type: 'final', activeActors: 'actors' }, [`${AT}.activeActors: Expected no excess property`]],
		['with an `action`, which only an agent\'s final state gives', { type: 'final', action: 'initialAction' }, [`${AT}.action: Expected no excess property`]],
		['with a result of its own: the result is beside the view', { type: 'final', result: 'context.scores' }, [`${AT}.result: Expected no excess property`]],
		// The tomaton stops in a final state, so its view is shown there anyway.
		['that says `showView`', { type: 'final', showView: 'true' }, [`${AT}.showView: Expected no excess property`]],
	])('%s', (_label, state, expected) => {
		expect(reasonLinesOfState(state)).toEqual(expected);
	});
});

describe('the view', () => {
	it.each<readonly [string, (main: any) => void, ReadonlyArray<string>]>([
		['a field is one expression', (main) => (main.view = { currentActorIndex: 'context.currentActorIndex' }), []],
		['there is no `hiddenWhen`: a field is not an object', (main) => (main.view = { currentActorIndex: { value: 'context.currentActorIndex', hiddenWhen: 'false' } }), ['mainFunction.view.currentActorIndex: Expected Cel']],
		['an expression cannot be empty', (main) => (main.view = { currentActorIndex: '' }), ['mainFunction.view.currentActorIndex: Expected a value with a length between 1 and 2000']],
		['`view` is an object by field name', (main) => (main.view = ['context.currentActorIndex']), ['mainFunction.view: Expected object']],
		['`viewSchema` is a type declaration', (main) => (main.viewSchema = 'View'), ['mainFunction.viewSchema: expected a schema object']],
		// That the two list the same fields, with matching types, is checked by the validator.
		['a field the schema does not declare is refused only by the validator', (main) => (main.view = { secret: 'context.odd' }), []],
	])('%s', (_label, change, expected) => {
		expect(reasonLinesAfter(change)).toEqual(expected);
	});
});

describe('the info', () => {
	it.each<readonly [string, (main: any) => void, ReadonlyArray<string>]>([
		['a field is one expression', (main) => (main.info = { isCurrentActor: 'context.currentActorIndex == actorIndex' }), []],
		['an expression cannot be empty', (main) => (main.info = { isCurrentActor: '' }), ['mainFunction.info.isCurrentActor: Expected a value with a length between 1 and 2000']],
		['`info` is an object by field name', (main) => (main.info = ['context.currentActorIndex']), ['mainFunction.info: Expected object']],
		['`infoSchema` is a type declaration', (main) => (main.infoSchema = 'Info'), ['mainFunction.infoSchema: expected a schema object']],
		// That the two list the same fields, with matching types, is checked by the validator.
		['a field the schema does not declare is refused only by the validator', (main) => (main.info = { secret: 'context.odd' }), []],
	])('%s', (_label, change, expected) => {
		expect(reasonLinesAfter(change)).toEqual(expected);
	});
});

describe('the result', () => {
	it.each<readonly [string, (main: any) => void, ReadonlyArray<string>]>([
		['is one expression', (main) => (main.result = 'actors.map(p, context.points[p])'), []],
		['not a list of numbers written out', (main) => (main.result = [1, 0]), ['mainFunction.result: Expected Cel']],
		['not the old form with winners', (main) => (main.result = { winners: '[0]' }), ['mainFunction.result: Expected Cel']],
	])('%s', (_label, change, expected) => {
		expect(reasonLinesAfter(change)).toEqual(expected);
	});
});
