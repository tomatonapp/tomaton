/** Everything checked against an agent's types and its tomaton. */
import { describe, expect, it } from 'vitest';
import { IMPURE_ONLY_IN_ASSIGNS } from '../../validator/rules/test/tomaton.ts';
import { type Draft, reasonsAfter } from './agent.ts';

type Case = readonly [label: string, change: (agent: Draft) => void, expected: ReadonlyArray<string>];

const reasons = (change: (agent: Draft) => void) => reasonsAfter({ change });

/** Changes the small agent so that its context also holds a card, a struct of the tomaton's that is not the action. */
const holdACard = (agent: Draft) => {
	agent.mainFunction.contextSchema.properties.card = { $ref: '#/$defs/Card' };
	agent.mainFunction.contextSchema.required.push('card');
	agent.mainFunction.initialContext.card = { rank: 1, suit: 'hearts' };
};

describe('the small agent', () => {
	it('passes every rule as it is', () => {
		expect(reasons(() => {})).toEqual([]);
	});
});

describe('the initial context', () => {
	it.each<Case>([
		['a field is missing', (agent) => delete agent.mainFunction.initialContext.asked, ['mainFunction.initialContext.asked: Missing key']],
		['a field has the wrong type', (agent) => (agent.mainFunction.initialContext.asked = 'three'), ['mainFunction.initialContext.asked: Expected number']],
		['a list is longer than its type allows', (agent) => (agent.mainFunction.initialContext.counts = [1, 2, 3, 4]), ['mainFunction.initialContext.counts: Expected a value with a length of at most 3']],
		['it has a field the type does not', (agent) => (agent.mainFunction.initialContext.extra = 1), ['mainFunction.initialContext.extra: unknown key']],
		['the action it holds is outside the limits of its type', (agent) => (agent.mainFunction.initialContext.action.count = 7), ['mainFunction.initialContext.action.count: Expected a value less than or equal to 3']],
	])('is refused when %s', (_label, change, expected) => {
		expect(reasons(change)).toEqual(expected);
	});
});

describe('the states', () => {
	it.each<Case>([
		['there is no `start`', (agent) => (agent.mainFunction.states = { done: { type: 'final', action: 'initialAction' } }), ['mainFunction.states: there must be a state named "start"']],
		['a state has a name that cannot be used', (agent) => (agent.mainFunction.states.toString = { type: 'final', action: 'initialAction' }), ['mainFunction.states.toString: "toString" cannot be used as a state name']],
		[
			'no state is final',
			(agent) => (agent.mainFunction.states = { start: { type: 'transient', next: [{ target: 'start' }] } }),
			['mainFunction.states: there must be a state with "type": "final": an agent has its action only when it reaches one'],
		],
		['a transition leads to a state that is not there', (agent) => (agent.mainFunction.states.take.next = [{ target: 'nowhere' }]), ['mainFunction.states.take.next.0.target: there is no state named "nowhere"']],
		['a guard does not produce true or false', (agent) => (agent.mainFunction.states.start.next[0].guard = 'size(context.counts)'), ['mainFunction.states.start.next.0.guard: must produce bool, but produces int']],
		[
			'an assign writes outside the context',
			(agent) => (agent.mainFunction.states.take.assigns[0].path = 'info.deckSize'),
			['mainFunction.states.take.assigns.0.path: must name a place inside `context`: a field, or an item picked with [...], such as context.score or context.items[0]'],
		],
		['a value does not fit its place', (agent) => (agent.mainFunction.states.take.assigns[0].value = "'three'"), ['mainFunction.states.take.assigns.0.value: must produce int, but produces string']],
		['a final state has an assign that does not compile', (agent) => (agent.mainFunction.states.done.assigns[0].value = 'nothing'), ['mainFunction.states.done.assigns.0.value: Unknown variable: nothing']],
		['a guard draws', (agent) => (agent.mainFunction.states.start.next[0].guard = 'random(0, 1) == 0'), [`mainFunction.states.start.next.0.guard: ${IMPURE_ONLY_IN_ASSIGNS}`]],
	])('are refused when %s', (_label, change, expected) => {
		expect(reasons(change)).toEqual(expected);
	});

	it('may draw in the value of an assign', () => {
		expect(reasons((agent) => (agent.mainFunction.states.take.assigns[0].value = 'shuffle(context.counts)[0]'))).toEqual([]);
	});

	it('may read the info in an assign, a guard and the path of an assign', () => {
		expect(
			reasons((agent) => {
				agent.mainFunction.states.start.next[0].guard = 'info.deckSize > 0';
				agent.mainFunction.states.take.assigns[0].path = 'context.counts[info.deckSize > 2 ? 0 : 1]';
			}),
		).toEqual([]);
	});

	it('cannot ask the tomaton whether an action is allowed: there is no such function', () => {
		expect(reasons((agent) => (agent.mainFunction.states.start.next[0].guard = 'accepts_TAKE(1)'))).toEqual(["mainFunction.states.start.next.0.guard: found no matching overload for 'accepts_TAKE(int)'"]);
	});

	it.each<Case>([
		["the tomaton's own data", (agent) => (agent.mainFunction.states.take.assigns[0].value = 'size(context.deck)'), ['mainFunction.states.take.assigns.0.value: No such key: deck']],
		['an action someone sent', (agent) => (agent.mainFunction.states.take.assigns[0].value = 'action.count'), ['mainFunction.states.take.assigns.0.value: Unknown variable: action']],
		['the view', (agent) => (agent.mainFunction.states.take.assigns[0].value = 'view.deckSize'), ['mainFunction.states.take.assigns.0.value: Unknown variable: view']],
		['actions by name', (agent) => (agent.mainFunction.states.start.next[0].guard = "'TAKE' in available"), ['mainFunction.states.start.next.0.guard: Unknown variable: available']],
	])('cannot read %s', (_label, change, expected) => {
		expect(reasons(change)).toEqual(expected);
	});
});

describe('the `action` of a final state', () => {
	it.each<Case>([
		['it gives a value that is not a struct', (agent) => (agent.mainFunction.states.done.action = 'context.counts'), ['mainFunction.states.done.action: must produce Pick, but produces list<int>']],
		[
			'it gives another struct of the tomaton than the action',
			(agent) => {
				holdACard(agent);
				agent.mainFunction.states.done.action = 'context.card';
			},
			['mainFunction.states.done.action: must produce Pick, but produces Card'],
		],
		['it does not compile', (agent) => (agent.mainFunction.states.done.action = 'context.action +'), ['mainFunction.states.done.action: Unexpected token: EOF']],
		['it draws', (agent) => (agent.mainFunction.states.done.action = 'random(0, 1) == 0 ? context.action : initialAction'), [`mainFunction.states.done.action: ${IMPURE_ONLY_IN_ASSIGNS}`]],
	])('is refused when %s', (_label, change, expected) => {
		expect(reasons(change)).toEqual(expected);
	});

	it("may give the tomaton's initial action as it is", () => {
		expect(reasons((agent) => (agent.mainFunction.states.done.action = 'initialAction'))).toEqual([]);
	});

	it('may give one of the actions it holds', () => {
		expect(reasons((agent) => (agent.mainFunction.states.done.action = 'info.deckSize > 0 ? context.action : initialAction'))).toEqual([]);
	});

	it('cannot build an action: an expression cannot build a struct', () => {
		expect(reasons((agent) => (agent.mainFunction.states.done.action = 'Pick{count: 1}'))[0]).toMatch(/^mainFunction\.states\.done\.action: /);
	});

	it('is not checked against the limits of the action: `count` may be at most 3, and that is only known when the value is', () => {
		expect(reasons((agent) => (agent.mainFunction.states.take.assigns[0].value = '99'))).toEqual([]);
	});
});
