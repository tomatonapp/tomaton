/** The states of a tomaton: those of its init function and of its main function, their names, and where each can go next. */
import { describe, expect, it } from 'vitest';
import { checkNext, checkStateNames, checkStates } from '../states.ts';
import { type Draft, IMPURE_ONLY_IN_ASSIGNS, checkable, reasonsFrom, celDefinitions } from './tomaton.ts';

/** Why the states of the small tomaton are refused after `change`. */
const refusedAfter = (change: (tomaton: Draft) => void): ReadonlyArray<string> => {
	return reasonsFrom(checkStates(checkable(change)));
};

const initStates = (tomaton: Draft): Draft => tomaton.initFunction.states;
const mainStates = (tomaton: Draft): Draft => tomaton.mainFunction.states;
/** The state the small tomaton waits in: the main function's `start`. */
const waiting = (tomaton: Draft): Draft => mainStates(tomaton).start;
type Case = readonly [label: string, change: (tomaton: Draft) => void, expected: ReadonlyArray<string>];
const check = (cases: ReadonlyArray<Case>): void => {
	it.each(cases)('%s', (_label, change, expected) => {
		expect(refusedAfter(change)).toEqual(expected);
	});
};

const INIT_START = 'initFunction.states.start';
const INIT_DEALT = 'initFunction.states.dealt';
const START = 'mainFunction.states.start';
const ADVANCE_ACTOR = 'mainFunction.states.advanceActor';
const OVER = 'mainFunction.states.over';

describe('checkStates', () => {
	it('accepts the small tomaton', () => {
		expect(refusedAfter(() => {})).toEqual([]);
	});

	describe('the init function', () => {
		describe('the names of its states', () => {
			check([
				['there must be a state named `start`', (tomaton) => delete initStates(tomaton).start, ['initFunction.states: there must be a state named "start"']],
				['an init function with no states has no `start`', (tomaton) => (tomaton.initFunction.states = {}), ['initFunction.states: there must be a state named "start"']],
				['a name must be an identifier', (tomaton) => (initStates(tomaton)['all-dealt'] = { type: 'final' }), ['initFunction.states.all-dealt: "all-dealt" cannot be used as a state name']],
				['a name cannot be a word CEL reserves', (tomaton) => (initStates(tomaton).return = { type: 'final' }), ['initFunction.states.return: "return" cannot be used as a state name']],
				['a name may also be a state of the main function: each function has its own names', (tomaton) => (initStates(tomaton).over = { type: 'final' }), []],
			]);
		});

		describe('its end', () => {
			check([
				[
					'there must be a final state: the init function finishes only when it reaches one',
					(tomaton) => {
						delete initStates(tomaton).dealt;
						initStates(tomaton).start.next = [{ target: 'start' }];
					},
					['initFunction.states: there must be a state with "type": "final": the init function finishes only when it reaches one'],
				],
				['`start` itself may be the final state: there is nothing to prepare', (tomaton) => (tomaton.initFunction.states = { start: { type: 'final' } }), []],
			]);
		});

		describe('a transient state', () => {
			check([
				['its assigns are checked', (tomaton) => (initStates(tomaton).start.assigns[1].value = '0'), [`${INIT_START}.assigns.1.value: must produce list<list<Card>>, but produces int`]],
				['it may have no assigns', (tomaton) => delete initStates(tomaton).start.assigns, []],
				['a target must be a state of the init function', (tomaton) => (initStates(tomaton).start.next = [{ target: 'nowhere' }]), [`${INIT_START}.next.0.target: there is no state named "nowhere"`]],
				['a target cannot be a state of the main function', (tomaton) => (initStates(tomaton).start.next = [{ target: 'advanceActor' }]), [`${INIT_START}.next.0.target: there is no state named "advanceActor"`]],
				['a target may be the transient state itself: that is a loop', (tomaton) => (initStates(tomaton).start.next = [{ guard: 'context.currentActorIndex < 3', target: 'start' }, { target: 'dealt' }]), []],
				['a guard must produce true or false', (tomaton) => initStates(tomaton).start.next.unshift({ guard: 'context.currentActorIndex', target: 'dealt' }), [`${INIT_START}.next.0.guard: must produce bool, but produces int`]],
				['a guard reads the context and the actors', (tomaton) => initStates(tomaton).start.next.unshift({ guard: 'size(context.hands) == size(actors)', target: 'dealt' }), []],
				// Nothing has been sent when the init function runs, so there is no one and nothing to read.
				['it cannot read who sent the action: none did', (tomaton) => initStates(tomaton).start.next.unshift({ guard: 'actorIndex == 0', target: 'dealt' }), [`${INIT_START}.next.0.guard: Unknown variable: actorIndex`]],
				['nor the action', (tomaton) => (initStates(tomaton).start.assigns[0].value = 'action.count'), [`${INIT_START}.assigns.0.value: Unknown variable: action`]],
				['nor the name of the state: only the view, the info and the result can', (tomaton) => initStates(tomaton).start.next.unshift({ guard: "state == 'start'", target: 'dealt' }), [`${INIT_START}.next.0.guard: Unknown variable: state`]],
				['a guard cannot call an impure function', (tomaton) => initStates(tomaton).start.next.unshift({ guard: 'random(0, 1) == 0', target: 'dealt' }), [`${INIT_START}.next.0.guard: ${IMPURE_ONLY_IN_ASSIGNS}`]],
				[
					'its assigns are checked before its transitions',
					(tomaton) => {
						initStates(tomaton).start.assigns[0].value = '0';
						initStates(tomaton).start.next = [{ target: 'nowhere' }];
					},
					[`${INIT_START}.assigns.0.value: must produce list<Card>, but produces int`],
				],
			]);
		});

		describe('a final state', () => {
			check([
				['its assigns are checked', (tomaton) => (initStates(tomaton).dealt.assigns = [{ path: 'context.over', value: '1' }]), [`${INIT_DEALT}.assigns.0.value: must produce bool, but produces int`]],
				['its assigns may call an impure function', (tomaton) => (initStates(tomaton).dealt.assigns = [{ path: 'context.currentActorIndex', value: 'random(0, size(actors) - 1)' }]), []],
				['its assigns cannot read who sent the action', (tomaton) => (initStates(tomaton).dealt.assigns = [{ path: 'context.currentActorIndex', value: 'actorIndex' }]), [`${INIT_DEALT}.assigns.0.value: Unknown variable: actorIndex`]],
				['nor the action', (tomaton) => (initStates(tomaton).dealt.assigns = [{ path: 'context.currentActorIndex', value: 'action.count' }]), [`${INIT_DEALT}.assigns.0.value: Unknown variable: action`]],
			]);
		});
	});

	describe('the main function', () => {
		describe('the names of its states', () => {
			check([
				['there must be a state named `start`', (tomaton) => delete mainStates(tomaton).start, ['mainFunction.states: there must be a state named "start"']],
				['a main function with no states has no `start`', (tomaton) => (tomaton.mainFunction.states = {}), ['mainFunction.states: there must be a state named "start"']],
				['a name must be an identifier', (tomaton) => (mainStates(tomaton)['session-over'] = { type: 'final' }), ['mainFunction.states.session-over: "session-over" cannot be used as a state name']],
				['a name cannot be a word CEL reserves', (tomaton) => (mainStates(tomaton).return = { type: 'final' }), ['mainFunction.states.return: "return" cannot be used as a state name']],
				[
					'a name cannot be something every JavaScript object has',
					(tomaton) => (mainStates(tomaton).constructor = { type: 'final' }),
					['mainFunction.states.constructor: "constructor" cannot be used as a state name'],
				],
				['a state nothing leads to is not a mistake', (tomaton) => (mainStates(tomaton).unused = { type: 'final' }), []],
			]);
		});

		describe('its `start`', () => {
			const MUST_WAIT = `${START}: "start" must be a state that waits ("type": "wait"): the tomaton is there when the init function has finished, and goes on only when an actor sends the action`;
			check([
				['must not be a transient state', (tomaton) => (mainStates(tomaton).start = { type: 'transient', next: [{ target: 'over' }] }), [MUST_WAIT]],
				['must not be a final state: the tomaton would be over before anyone sent an action', (tomaton) => (mainStates(tomaton).start = { type: 'final' }), [MUST_WAIT]],
			]);
		});

		describe('a transient state', () => {
			check([
				['its assigns are checked', (tomaton) => (mainStates(tomaton).advanceActor.assigns[0].value = "'next'"), [`${ADVANCE_ACTOR}.assigns.0.value: must produce int, but produces string`]],
				['it may have no assigns', (tomaton) => delete mainStates(tomaton).advanceActor.assigns, []],
				['its assigns read who sent the action and the action', (tomaton) => mainStates(tomaton).advanceActor.assigns.push({ path: 'context.scores[actorIndex]', value: 'context.scores[actorIndex] + action.count' }), []],
				['a guard reads who sent the action and the action', (tomaton) => mainStates(tomaton).advanceActor.next.unshift({ guard: 'action.count == 3 && actorIndex == 0', target: 'over' }), []],
				['a target must be a state of the main function', (tomaton) => (mainStates(tomaton).advanceActor.next = [{ target: 'nowhere' }]), [`${ADVANCE_ACTOR}.next.0.target: there is no state named "nowhere"`]],
				['a target cannot be a state of the init function', (tomaton) => (mainStates(tomaton).advanceActor.next = [{ target: 'dealt' }]), [`${ADVANCE_ACTOR}.next.0.target: there is no state named "dealt"`]],
				['a guard must produce true or false', (tomaton) => mainStates(tomaton).advanceActor.next.unshift({ guard: 'context.currentActorIndex', target: 'over' }), [`${ADVANCE_ACTOR}.next.0.guard: must produce bool, but produces int`]],
				['a guard cannot call an impure function', (tomaton) => mainStates(tomaton).advanceActor.next.unshift({ guard: 'random(0, 1) == 0', target: 'over' }), [`${ADVANCE_ACTOR}.next.0.guard: ${IMPURE_ONLY_IN_ASSIGNS}`]],
				['it cannot read the name of the state: only the view, the info and the result can', (tomaton) => (mainStates(tomaton).advanceActor.assigns[0].value = "state == 'start' ? 0 : 1"), [`${ADVANCE_ACTOR}.assigns.0.value: Unknown variable: state`]],
			]);

			describe('its `showView`', () => {
				const SHOW_VIEW = `${ADVANCE_ACTOR}.showView`;
				check([
					['may be left out', (tomaton) => delete mainStates(tomaton).advanceActor.showView, []],
					['reads the context, who sent the action and the action', (tomaton) => (mainStates(tomaton).advanceActor.showView = 'context.currentActorIndex == 0 && actorIndex == 0 && action.count > 1'), []],
					['must produce true or false', (tomaton) => (mainStates(tomaton).advanceActor.showView = 'context.currentActorIndex'), [`${SHOW_VIEW}: must produce bool, but produces int`]],
					['cannot read the name of the state: only the view, the info and the result can', (tomaton) => (mainStates(tomaton).advanceActor.showView = "state == 'advanceActor'"), [`${SHOW_VIEW}: Unknown variable: state`]],
					['cannot call an impure function', (tomaton) => (mainStates(tomaton).advanceActor.showView = 'random(0, 1) == 0'), [`${SHOW_VIEW}: ${IMPURE_ONLY_IN_ASSIGNS}`]],
					['may call a pure one', (tomaton) => (mainStates(tomaton).advanceActor.showView = 'sum(context.scores) < 100'), []],
					[
						'is checked after the assigns and before where it leads',
						(tomaton) => {
							mainStates(tomaton).advanceActor.assigns[0].value = "'next'";
							mainStates(tomaton).advanceActor.showView = '1';
						},
						[`${ADVANCE_ACTOR}.assigns.0.value: must produce int, but produces string`],
					],
					[
						'is checked before where it leads',
						(tomaton) => {
							mainStates(tomaton).advanceActor.showView = '1';
							mainStates(tomaton).advanceActor.next = [{ target: 'nowhere' }];
						},
						[`${SHOW_VIEW}: must produce bool, but produces int`],
					],
				]);
			});
		});

		describe('a state that waits', () => {
			check([
				['may leave out `assigns`: the action then changes nothing', (tomaton) => (mainStates(tomaton).start = { type: 'wait', activeActors: 'actors', next: [{ guard: 'context.over', target: 'over' }, { target: 'start' }] }), []],
				['there may be more than one', (tomaton) => (mainStates(tomaton).again = { type: 'wait', activeActors: 'actors', next: [{ target: 'start' }] }), []],
			]);

			describe('who is active', () => {
				const ACTIVE = `${START}.activeActors`;
				check([
					['the current actor', (tomaton) => (waiting(tomaton).activeActors = '[context.currentActorIndex]'), []],
					['anyone', (tomaton) => (waiting(tomaton).activeActors = 'actors'), []],
					['those the context picks out', (tomaton) => (waiting(tomaton).activeActors = 'actors.filter(p, context.scores[p] == 0)'), []],
					// Whether anyone at all is active depends on the context, so it is known only when the tomaton runs.
					['nobody, which only a tomaton that runs can show to be a dead end', (tomaton) => (waiting(tomaton).activeActors = '[]'), []],
					['must produce a list of actors, not one actor', (tomaton) => (waiting(tomaton).activeActors = 'context.currentActorIndex'), [`${ACTIVE}: must produce list<int>, but produces int`]],
					['not true or false: that is what a guard produces', (tomaton) => (waiting(tomaton).activeActors = 'context.currentActorIndex == 0'), [`${ACTIVE}: must produce list<int>, but produces bool`]],
					['not a list of names', (tomaton) => (waiting(tomaton).activeActors = "['ann']"), [`${ACTIVE}: must produce list<int>, but produces list<string>`]],
					['not a list hidden with `dyn`', (tomaton) => (waiting(tomaton).activeActors = 'dyn(actors)'), [`${ACTIVE}: must produce list<int>, but produces dyn`]],
					// It is worked out before anyone has sent anything, so there is no sender and nothing sent to read.
					['cannot read who sent the action', (tomaton) => (waiting(tomaton).activeActors = '[actorIndex]'), [`${ACTIVE}: Unknown variable: actorIndex`]],
					['nor the action', (tomaton) => (waiting(tomaton).activeActors = 'action.count > 1 ? actors : []'), [`${ACTIVE}: Unknown variable: action`]],
					['cannot read the name of the state: only the view, the info and the result can', (tomaton) => (waiting(tomaton).activeActors = "state == 'start' ? actors : []"), [`${ACTIVE}: Unknown variable: state`]],
					['cannot call an impure function: who is active must not change from one look to the next', (tomaton) => (waiting(tomaton).activeActors = '[random(0, 1)]'), [`${ACTIVE}: ${IMPURE_ONLY_IN_ASSIGNS}`]],
					['may call a pure one', (tomaton) => (waiting(tomaton).activeActors = 'sum(context.scores) < 100 ? actors : []'), []],
					['must compile', (tomaton) => (waiting(tomaton).activeActors = '[context.actor]'), [`${ACTIVE}: No such key: actor`]],
				]);
			});

			describe('its assigns', () => {
				check([
					['are checked', (tomaton) => (waiting(tomaton).assigns[0].value = "'next'"), [`${START}.assigns.0.value: must produce int, but produces string`]],
					['read who sent the action and the action', (tomaton) => waiting(tomaton).assigns.push({ path: 'context.scores[actorIndex]', value: 'action.count * 2' }), []],
					// The action has no guard of its own: this is where a tomaton judges what was sent.
					[
						'judge what was sent: a value may depend on whether the action is allowed',
						(tomaton) => (waiting(tomaton).assigns[0].value = 'action.count in [1, 2] ? context.scores[actorIndex] + action.count : context.scores[actorIndex] - 10'),
						[],
					],
					['cannot read a field the action does not have', (tomaton) => (waiting(tomaton).assigns[0].value = 'action.card'), [`${START}.assigns.0.value: No such key: card`]],
					['cannot read the name of the state: only the view, the info and the result can', (tomaton) => (waiting(tomaton).assigns[0].value = "state == 'start' ? 0 : 1"), [`${START}.assigns.0.value: Unknown variable: state`]],
					['may call an impure function in a value', (tomaton) => waiting(tomaton).assigns.push({ path: 'context.currentActorIndex', value: 'random(0, size(actors) - 1)' }), []],
					['may be left out', (tomaton) => delete waiting(tomaton).assigns, []],
				]);
			});

			describe('its `showView`', () => {
				check([
					['may be left out', (tomaton) => delete waiting(tomaton).showView, []],
					['reads who sent the action and the action', (tomaton) => (waiting(tomaton).showView = 'action.count == 3 && actorIndex == 0'), []],
					['must produce true or false', (tomaton) => (waiting(tomaton).showView = 'action.count'), [`${START}.showView: must produce bool, but produces int`]],
					['cannot call an impure function', (tomaton) => (waiting(tomaton).showView = 'random(0, 1) == 0'), [`${START}.showView: ${IMPURE_ONLY_IN_ASSIGNS}`]],
				]);
			});

			describe('its transitions', () => {
				check([
					['may lead back to the state itself: that is how the tomaton stays', (tomaton) => (waiting(tomaton).next = [{ target: 'start' }]), []],
					['a target must be a state of the main function', (tomaton) => (waiting(tomaton).next[0].target = 'nowhere'), [`${START}.next.0.target: there is no state named "nowhere"`]],
					['a target cannot be a state of the init function', (tomaton) => (waiting(tomaton).next[0].target = 'dealt'), [`${START}.next.0.target: there is no state named "dealt"`]],
					['a guard must produce true or false', (tomaton) => (waiting(tomaton).next[0].guard = 'size(context.deck)'), [`${START}.next.0.guard: must produce bool, but produces int`]],
					['a guard reads who sent the action and the action', (tomaton) => (waiting(tomaton).next[0].guard = 'action.count == 3 && actorIndex == 0'), []],
					['a guard cannot call an impure function', (tomaton) => (waiting(tomaton).next[0].guard = 'random(0, 1) == 0'), [`${START}.next.0.guard: ${IMPURE_ONLY_IN_ASSIGNS}`]],
					['a guard may call a pure one', (tomaton) => (waiting(tomaton).next[0].guard = 'sum(context.scores) < 100'), []],
				]);
			});

			it('is checked in this order: who is active, its assigns, `showView`, where it leads', () => {
				const allWrong = (tomaton: Draft): void => {
					waiting(tomaton).activeActors = '1';
					waiting(tomaton).assigns[0].value = "'x'";
					waiting(tomaton).next[0].target = 'nowhere';
				};
				const withActiveActorsRight = (tomaton: Draft): void => {
					allWrong(tomaton);
					waiting(tomaton).activeActors = 'actors';
				};
				const withAssignsGone = (tomaton: Draft): void => {
					withActiveActorsRight(tomaton);
					delete waiting(tomaton).assigns;
				};
				expect(refusedAfter(allWrong)).toEqual([`${START}.activeActors: must produce list<int>, but produces int`]);
				expect(refusedAfter(withActiveActorsRight)).toEqual([`${START}.assigns.0.value: must produce int, but produces string`]);
				expect(refusedAfter(withAssignsGone)).toEqual([`${START}.next.0.target: there is no state named "nowhere"`]);
			});
		});

		describe('a final state', () => {
			check([
				['its assigns are checked', (tomaton) => (mainStates(tomaton).over.assigns[0].value = '1'), [`${OVER}.assigns.0.value: must produce bool, but produces int`]],
				['it may have no assigns', (tomaton) => delete mainStates(tomaton).over.assigns, []],
				['its assigns may call an impure function', (tomaton) => mainStates(tomaton).over.assigns.push({ path: 'context.deck', value: 'shuffle(context.deck)' }), []],
				['its assigns read who sent the action and the action', (tomaton) => mainStates(tomaton).over.assigns.push({ path: 'context.scores[actorIndex]', value: 'action.count' }), []],
			]);
		});
	});

	it('checks the init function before the main function', () => {
		expect(
			refusedAfter((tomaton) => {
				initStates(tomaton).start.assigns[0].value = '0';
				mainStates(tomaton).advanceActor.assigns[0].value = "'next'";
			}),
		).toEqual([`${INIT_START}.assigns.0.value: must produce list<Card>, but produces int`]);
	});

	it('checks the names of a function first, then each of its states in the order the tomaton writes them', () => {
		const wrongEverywhere = (tomaton: Draft): void => {
			waiting(tomaton).activeActors = '1';
			mainStates(tomaton).advanceActor.assigns[0].value = "'next'";
			mainStates(tomaton).over.assigns[0].value = '1';
		};
		expect(
			refusedAfter((tomaton) => {
				wrongEverywhere(tomaton);
				mainStates(tomaton)['not-a-name'] = { type: 'final' };
			}),
		).toEqual(['mainFunction.states.not-a-name: "not-a-name" cannot be used as a state name']);
		expect(refusedAfter(wrongEverywhere)).toEqual([`${START}.activeActors: must produce list<int>, but produces int`]);
	});
});

describe('checkStateNames', () => {
	const names = (states: Record<string, unknown>) => reasonsFrom(checkStateNames({ states, path: 'states' }));

	it('passes states that have a `start` and names an author may use', () => {
		expect(names({ start: {}, done: {} })).toEqual([]);
	});

	it('reports at the path it is given, so that the states of something other than a tomaton can be checked', () => {
		expect(names({ done: {} })).toEqual(['states: there must be a state named "start"']);
		expect(names({ start: {}, 'not a name': {} })).toEqual(['states.not a name: "not a name" cannot be used as a state name']);
	});
});

describe('checkNext', () => {
	const next = (transitions: ReadonlyArray<{ readonly guard?: string; readonly target: string }>) =>
		reasonsFrom(checkNext({ celDefinition: celDefinitions().init, transitions, states: { start: {}, done: {} }, path: 'states.start.next' }));

	it('passes transitions whose targets exist and whose guards produce true or false', () => {
		expect(next([{ guard: 'context.currentActorIndex == 0', target: 'done' }, { target: 'start' }])).toEqual([]);
	});

	it('refuses a target that is not among the states it is given', () => {
		expect(next([{ target: 'elsewhere' }])).toEqual(['states.start.next.0.target: there is no state named "elsewhere"']);
	});

	it('refuses a guard that does not produce true or false, in the CEL definition it is given', () => {
		expect(next([{ target: 'done' }, { guard: 'context.currentActorIndex', target: 'done' }])).toEqual(['states.start.next.1.guard: must produce bool, but produces int']);
		expect(next([{ guard: 'actorIndex == 0', target: 'done' }])).toEqual(['states.start.next.0.guard: Unknown variable: actorIndex']);
	});
});
