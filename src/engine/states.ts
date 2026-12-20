/**
 * Going from state to state: the init function, once, when a session starts,
 * and the main function, from an action to where the tomaton stops, a state
 * that waits for its actors or a final one.
 *
 * A transient state is passed through on being entered, and the state that
 * waits the tomaton stopped in when the action arrives in it, the same way: its
 * `assigns`, then its `next`, which always leads somewhere, back to the state
 * itself when the tomaton is to go on waiting there.
 */
import type { CelEvaluator } from '../cel/cel.ts';
import { Effect } from 'effect';
import { type AssignDefinition, type Definition, MAX_TRANSITIONS_TAKEN, type TransitionDefinition } from '../definitions/index.ts';
import { joinPath } from '../invalid_reason.ts';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import type { WaitState } from './active_actors.ts';
import { applyAssigns } from './assigns.ts';
import { isTrue } from './expressions.ts';
import { failTomaton } from './failure.ts';
import type { RunningState } from './session_state.ts';
import { viewsTakenAfterState } from './show_view.ts';
import type { ViewsTaken } from './views_taken.ts';

type State = Definition['initFunction']['states'][string] | Definition['mainFunction']['states'][string];

/** The states of one function of a tomaton, where they are written, and what their expressions are run in. */
export interface FunctionStates {
	/** Where the states are written: `initFunction` or `mainFunction`. */
	readonly key: 'initFunction' | 'mainFunction';
	readonly states: Readonly<Record<string, State>>;
	readonly evaluator: CelEvaluator;
}

/** The states of the init function, which read the tomaton's data and its actors. */
export const initStatesOf = ({ tomaton, running }: { readonly tomaton: ValidTomaton; readonly running: RunningState }): FunctionStates => ({
	key: 'initFunction',
	states: tomaton.definition.initFunction.states,
	evaluator: { celDefinition: tomaton.celDefinitions.init, values: { actors: running.actors } },
});

/** The states of the main function, run in `evaluator`: the one of the action that started the advance (`evaluatorOfAction`). */
export const mainStatesOf = ({ tomaton, evaluator }: { readonly tomaton: ValidTomaton; readonly evaluator: CelEvaluator }): FunctionStates => ({
	key: 'mainFunction',
	states: tomaton.definition.mainFunction.states,
	evaluator,
});

/**
 * Where a list of transitions leads: the target of the first whose guard is
 * true, or that has no guard. The last transition of a `next` has no guard,
 * so one always applies in a tomaton that was checked; when none does, the
 * tomaton fails, at `path`.
 */
export const targetOf = Effect.fnUntraced(function* ({
	evaluator,
	context,
	transitions,
	path,
}: {
	readonly evaluator: CelEvaluator;
	readonly context: unknown;
	readonly transitions: ReadonlyArray<TransitionDefinition>;
	readonly path: string;
}) {
	for (const [index, transition] of transitions.entries()) {
		if (transition.guard === undefined || (yield* isTrue({ evaluator, context, expression: transition.guard, path: joinPath(path, index, 'guard') }))) {
			return transition.target;
		}
	}
	return yield* failTomaton({ path, message: 'no transition applies' });
});

/** Counts one more transition taken, on entering a state. Fails a tomaton that has taken more than `MAX_TRANSITIONS_TAKEN` since the work started: it is probably going round without end. */
const countTransitionTaken = ({ running, path }: { readonly running: RunningState; readonly path: string }) =>
	running.transitionsTaken >= MAX_TRANSITIONS_TAKEN
		? failTomaton({ path, message: `more than ${MAX_TRANSITIONS_TAKEN} transitions were taken without the tomaton stopping to wait for its actors; the transient states probably lead back to one another without end` })
		: Effect.succeed<RunningState>({ ...running, transitionsTaken: running.transitionsTaken + 1 });

/** A state that goes on, a transient state or a state that waits: its `assigns`, and its `next`, which always leads somewhere. */
interface LeadingState {
	readonly assigns?: ReadonlyArray<AssignDefinition>;
	readonly next: ReadonlyArray<TransitionDefinition>;
}

/** Passes through a state that goes on, written at `path`: its `assigns`, then its `next`. */
const passThroughState = Effect.fnUntraced(function* ({
	evaluator,
	running,
	state,
	path,
}: {
	readonly evaluator: CelEvaluator;
	readonly running: RunningState;
	readonly state: LeadingState;
	readonly path: string;
}) {
	const written = yield* applyAssigns({ evaluator, running, assigns: state.assigns, path: joinPath(path, 'assigns') });
	const next = yield* targetOf({ evaluator, context: written.context, transitions: state.next, path: joinPath(path, 'next') });
	const passed: Passed = { running: written, next };
	return passed;
});

/** What passing through a state gives: the session after its assigns, still in that state, and the state its `next` leads to. */
interface Passed {
	readonly running: RunningState;
	readonly next: string;
}

/**
 * Enters the state `name` of `functionStates`: a transient state is passed
 * through, a final state does its assigns, and a state that waits does
 * nothing on being entered. A transient state always goes on; the other two
 * are where the function ends.
 */
const enterState = Effect.fnUntraced(function* ({ functionStates, running, name }: { readonly functionStates: FunctionStates; readonly running: RunningState; readonly name: string }) {
	const path = joinPath(functionStates.key, 'states', name);
	const state: State | undefined = Object.hasOwn(functionStates.states, name) ? functionStates.states[name] : undefined;
	if (state === undefined) {
		return yield* failTomaton({ path, message: `there is no state named "${name}"` });
	}
	const entered: RunningState = { ...(yield* countTransitionTaken({ running, path })), state: name };
	switch (state.type) {
		case 'wait':
			return { running: entered, next: undefined };
		case 'final': {
			const written = yield* applyAssigns({ evaluator: functionStates.evaluator, running: entered, assigns: state.assigns, path: joinPath(path, 'assigns') });
			return { running: written, next: undefined };
		}
		case 'transient':
			return yield* passThroughState({ evaluator: functionStates.evaluator, running: entered, state, path });
	}
});

/** The `showView` of a state, when it has one: only a transient state or a state that waits of the main function may. */
export const showViewOf = (state: State | undefined): string | undefined => (state !== undefined && 'showView' in state ? state.showView : undefined);

/** What entering one state gives: the session in that state, and the state to enter next, none when the function has ended there. */
interface Entered {
	readonly running: RunningState;
	readonly next: string | undefined;
}

/** Runs the init function, from its `start` to one of its final states. Gives the session as that final state left it, still in it: whoever runs it puts the tomaton in `start` of the main function. */
export const advanceThroughInitFunction = Effect.fnUntraced(function* ({ tomaton, running }: { readonly tomaton: ValidTomaton; readonly running: RunningState }) {
	const functionStates = initStatesOf({ tomaton, running });
	let current = running;
	let next: string | undefined = 'start';
	while (next !== undefined) {
		const entered: Entered = yield* enterState({ functionStates, running: current, name: next });
		current = entered.running;
		next = entered.next;
	}
	return current;
});

/**
 * Enters `target` of the main function, and every state after it, until the
 * tomaton stops in a state that waits or in a final one, taking everyone's view
 * after each transient state whose `showView` gives true. `evaluator` is the
 * action's, which every state of the advance reads, and `viewsTaken` what the
 * advance took before `target`. Gives the session where it stopped, and every
 * view the advance took by then; the view where it stopped is not among them.
 */
export const advanceToStop = Effect.fnUntraced(function* ({
	tomaton,
	running,
	target,
	evaluator,
	viewsTaken,
}: {
	readonly tomaton: ValidTomaton;
	readonly running: RunningState;
	readonly target: string;
	readonly evaluator: CelEvaluator;
	readonly viewsTaken: ReadonlyArray<ViewsTaken>;
}) {
	const functionStates = mainStatesOf({ tomaton, evaluator });
	let current = running;
	let taken = viewsTaken;
	let next: string | undefined = target;
	while (next !== undefined) {
		const name: string = next;
		const entered: Entered = yield* enterState({ functionStates, running: current, name });
		current = entered.running;
		next = entered.next;
		// Only a transient state goes on: a state that waits and a final state are where the tomaton stops, and the view there is taken as the stop's.
		if (next !== undefined) {
			const showView = showViewOf(functionStates.states[name]);
			taken = yield* viewsTakenAfterState({ tomaton, evaluator, running: current, showView, path: joinPath('mainFunction', 'states', name), viewsTaken: taken });
		}
	}
	return { running: current, viewsTaken: taken };
});

/**
 * Advances the tomaton from the action that arrived in `state`, the state that
 * waits the tomaton stopped in, until the tomaton stops again, which is back in
 * `state` when its `next` leads there. `evaluator` is the action's. Gives the
 * session where it stopped, and every view the advance took on the way; the
 * view where it stopped is not among them.
 */
export const advanceFromAction = Effect.fnUntraced(function* ({
	tomaton,
	running,
	state,
	evaluator,
}: {
	readonly tomaton: ValidTomaton;
	readonly running: RunningState;
	readonly state: WaitState;
	readonly evaluator: CelEvaluator;
}) {
	const path = joinPath('mainFunction', 'states', running.state);
	const passed = yield* passThroughState({ evaluator, running, state, path });
	const viewsTaken = yield* viewsTakenAfterState({ tomaton, evaluator, running: passed.running, showView: state.showView, path, viewsTaken: [] });
	return yield* advanceToStop({ tomaton, running: passed.running, target: passed.next, evaluator, viewsTaken });
});
