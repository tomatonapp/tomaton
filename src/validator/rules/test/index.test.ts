/** `checkRules`: the rules, run in order, stopping at the first that refuses the tomaton. */
import { describe, expect, it } from 'vitest';
import { checkRules } from '../index.ts';
import { type Draft, checkable, reasonsFrom } from './tomaton.ts';

/** Why the small tomaton is refused after `change`. */
const refusedAfter = (change: (tomaton: Draft) => void): ReadonlyArray<string> => {
	return reasonsFrom(checkRules(checkable(change)));
};

const breakInitialContext = (tomaton: Draft) => (tomaton.mainFunction.initialContext.currentActorIndex = 9);
const breakInitialAction = (tomaton: Draft) => (tomaton.initialAction.count = 4);
const breakStates = (tomaton: Draft) => (tomaton.mainFunction.states.over.assigns[0].value = '1');
const breakView = (tomaton: Draft) => (tomaton.mainFunction.view.currentActorIndex = "'first'");
const breakInfo = (tomaton: Draft) => (tomaton.mainFunction.info.deckSize = "'many'");
const breakResult = (tomaton: Draft) => (tomaton.mainFunction.result = 'context.currentActorIndex');

const INITIAL_CONTEXT = 'mainFunction.initialContext.currentActorIndex: Expected a value less than or equal to 3';
const INITIAL_ACTION = 'initialAction.count: Expected a value less than or equal to 3';
const STATES = 'mainFunction.states.over.assigns.0.value: must produce bool, but produces int';
const VIEW = 'mainFunction.view.currentActorIndex: must produce int, but produces string';
const INFO = 'mainFunction.info.deckSize: must produce int, but produces string';
const RESULT = 'mainFunction.result: must produce list<int>, but produces int';

describe('checkRules', () => {
	it('accepts the small tomaton', () => {
		expect(refusedAfter(() => {})).toEqual([]);
	});

	it.each<readonly [string, (tomaton: Draft) => void, string]>([
		['the initial context', breakInitialContext, INITIAL_CONTEXT],
		['the initial action', breakInitialAction, INITIAL_ACTION],
		['the states', breakStates, STATES],
		['the view', breakView, VIEW],
		['the info', breakInfo, INFO],
		['the result', breakResult, RESULT],
	])('runs the rule for %s', (_label, change, expected) => {
		expect(refusedAfter(change)).toEqual([expected]);
	});

	it('runs them in this order: initial context, initial action, states, view, info, result', () => {
		const breaks = [breakInitialContext, breakInitialAction, breakStates, breakView, breakInfo, breakResult];
		const reasons = [INITIAL_CONTEXT, INITIAL_ACTION, STATES, VIEW, INFO, RESULT];
		for (const [first, reason] of reasons.entries()) {
			// With every rule from `first` on broken, the reason is the one for `first`.
			expect(
				refusedAfter((tomaton) => {
					for (const change of breaks.slice(first)) {
						change(tomaton);
					}
				}),
			).toEqual([reason]);
		}
	});

	it('gives one reason however many rules are broken', () => {
		expect(
			refusedAfter((tomaton) => {
				breakStates(tomaton);
				breakView(tomaton);
				breakResult(tomaton);
			}),
		).toHaveLength(1);
	});

	it('refuses an impure function everywhere but in the value of an assign, with no check of its own for it', () => {
		const IMPURE = '"shuffle" and "random" give a different result each time, so they can only be called in the "value" of an assign';
		expect(refusedAfter((tomaton) => (tomaton.mainFunction.states.start.activeActors = '[random(0, 1)]'))).toEqual([`mainFunction.states.start.activeActors: ${IMPURE}`]);
		expect(refusedAfter((tomaton) => (tomaton.mainFunction.view.currentActorIndex = 'random(0, 1)'))).toEqual([`mainFunction.view.currentActorIndex: ${IMPURE}`]);
		expect(refusedAfter((tomaton) => (tomaton.mainFunction.info.deckSize = 'random(0, 1)'))).toEqual([`mainFunction.info.deckSize: ${IMPURE}`]);
		expect(refusedAfter((tomaton) => (tomaton.mainFunction.result = 'shuffle(context.scores)'))).toEqual([`mainFunction.result: ${IMPURE}`]);
		expect(refusedAfter((tomaton) => tomaton.mainFunction.states.over.assigns.push({ path: 'context.currentActorIndex', value: 'random(0, 3)' }))).toEqual([]);
		expect(refusedAfter((tomaton) => tomaton.initFunction.states.start.assigns.push({ path: 'context.currentActorIndex', value: 'random(0, 1)' }))).toEqual([]);
	});
});
