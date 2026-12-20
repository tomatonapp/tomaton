/**
 * The states of a tomaton: those of its init function and those of its main
 * function, their names, and where each can go next.
 *
 * A state is checked as the form its `type` names (`definitions/`). Which
 * keys each form may have is said by the forms themselves, so nothing here
 * checks that. What an expression may read is decided by the CEL definition
 * it is compiled in (`valid_tomaton.ts`).
 */
import { Effect } from 'effect';
import type { Definition, TransitionDefinition } from '../../definitions/index.ts';
import type { CelDefinition } from '../../cel/cel.ts';
import { invalid, joinPath } from '../../invalid_reason.ts';
import { isSafeName } from '../../names.ts';
import { checkAssigns } from './assigns.ts';
import type { TomatonCelDefinitions, ValidTomaton } from '../valid_tomaton.ts';
import { BOOL, ACTORS, checkProduces } from './expressions.ts';

type InitState = Definition['initFunction']['states'][string];
type MainState = Definition['mainFunction']['states'][string];
type TransientState = Extract<MainState, { readonly type: 'transient' }>;
type WaitState = Extract<MainState, { readonly type: 'wait' }>;
type FinalState = Extract<MainState | InitState, { readonly type: 'final' }>;

/** The states of one function, by name. Only the names are used, to check that a target exists. */
type StateNames = Readonly<Record<string, unknown>>;

/** What every check of a state is given. `states` is the states of the state's function, and `path` where the state is written. */
interface Checked<Form> {
	readonly celDefinitions: TomatonCelDefinitions;
	readonly states: StateNames;
	readonly state: Form;
	readonly path: string;
}

/** Checks a list of transitions: each target exists, and each guard produces true or false. */
export const checkNext = Effect.fn(function* ({
	celDefinition,
	transitions,
	states,
	path,
}: {
	readonly celDefinition: CelDefinition;
	readonly transitions: ReadonlyArray<TransitionDefinition>;
	readonly states: StateNames;
	readonly path: string;
}) {
	for (const [index, transition] of transitions.entries()) {
		if (!Object.hasOwn(states, transition.target)) {
			return yield* invalid({ path: joinPath(path, index, 'target'), message: `there is no state named "${transition.target}"` });
		}
		if (transition.guard !== undefined) {
			yield* checkProduces({ celDefinition, expression: transition.guard, path: joinPath(path, index, 'guard'), expected: BOOL });
		}
	}
});

/** Checks the names of the states: one is `start`, and each can be used as a state name. */
export const checkStateNames = Effect.fn(function* ({ states, path }: { readonly states: StateNames; readonly path: string }) {
	if (!Object.hasOwn(states, 'start')) {
		return yield* invalid({ path, message: 'there must be a state named "start"' });
	}
	for (const name of Object.keys(states)) {
		if (!isSafeName(name)) {
			return yield* invalid({ path: joinPath(path, name), message: `"${name}" cannot be used as a state name` });
		}
	}
});

/** Checks that the init function can finish: some state of it is final. */
const checkInitFunctionEnds = ({ states }: { readonly states: StateNames & Definition['initFunction']['states'] }) =>
	Object.values(states).some((state) => state.type === 'final')
		? Effect.void
		: invalid({ path: 'initFunction.states', message: 'there must be a state with "type": "final": the init function finishes only when it reaches one' });

/** Checks that the main function begins in a state that waits: the tomaton is in `start` when the init function has finished, and goes on only through the action. */
const checkStartWaits = ({ states }: { readonly states: Definition['mainFunction']['states'] }) =>
	states.start?.type === 'wait'
		? Effect.void
		: invalid({ path: 'mainFunction.states.start', message: '"start" must be a state that waits ("type": "wait"): the tomaton is there when the init function has finished, and goes on only when an actor sends the action' });

/** Checks a transient state: its assigns, then where it goes, both in `celDefinition`. */
const checkTransientState = Effect.fn(function* ({ celDefinition, states, state, path }: Omit<Checked<TransientState>, 'celDefinitions'> & { readonly celDefinition: CelDefinition }) {
	yield* checkAssigns({ celDefinition, assigns: state.assigns, path: joinPath(path, 'assigns') });
	yield* checkNext({ celDefinition, transitions: state.next, states, path: joinPath(path, 'next') });
});

/** Checks the `showView` of a state of the main function, when it has one: it produces true or false, in `main`, where an impure function is refused as it is in a guard. */
const checkShowView = ({ celDefinition, showView, path }: { readonly celDefinition: CelDefinition; readonly showView: string | undefined; readonly path: string }) =>
	showView === undefined ? Effect.void : checkProduces({ celDefinition, expression: showView, path: joinPath(path, 'showView'), expected: BOOL });

/** Checks a transient state of the main function in the order it runs: its assigns, whether the view is shown after them, then where it goes, all in `celDefinition`. */
const checkMainTransientState = Effect.fn(function* ({ celDefinition, states, state, path }: Omit<Checked<TransientState>, 'celDefinitions'> & { readonly celDefinition: CelDefinition }) {
	yield* checkAssigns({ celDefinition, assigns: state.assigns, path: joinPath(path, 'assigns') });
	yield* checkShowView({ celDefinition, showView: state.showView, path });
	yield* checkNext({ celDefinition, transitions: state.next, states, path: joinPath(path, 'next') });
});

/** Checks a final state: its assigns, in `celDefinition`. */
const checkFinalState = ({ celDefinition, state, path }: Omit<Checked<FinalState>, 'celDefinitions'> & { readonly celDefinition: CelDefinition }) =>
	checkAssigns({ celDefinition, assigns: state.assigns, path: joinPath(path, 'assigns') });

/**
 * Checks a state that waits in the order it runs: who is active, then its
 * assigns, then whether the view is shown after them, then where it leads.
 * All but the first read who sent the action and what was sent, in `main`.
 * `activeActors` may not: who is active is worked out before anyone has
 * sent anything, so it is checked in `init`, where `actorIndex` and
 * `action` are unknown variables.
 */
const checkWaitState = Effect.fn(function* ({ celDefinitions, states, state, path }: Checked<WaitState>) {
	yield* checkProduces({ celDefinition: celDefinitions.init, expression: state.activeActors, path: joinPath(path, 'activeActors'), expected: ACTORS });
	yield* checkAssigns({ celDefinition: celDefinitions.main, assigns: state.assigns, path: joinPath(path, 'assigns') });
	yield* checkShowView({ celDefinition: celDefinitions.main, showView: state.showView, path });
	yield* checkNext({ celDefinition: celDefinitions.main, transitions: state.next, states, path: joinPath(path, 'next') });
});

/** Checks one state of the init function, as the form its `type` names. Everything in it is read in `init`, where `actorIndex` and `action` are unknown variables: nothing has been sent when it runs. */
const checkInitState = ({ celDefinitions, state, ...rest }: Checked<InitState>) => {
	switch (state.type) {
		case 'transient':
			return checkTransientState({ ...rest, celDefinition: celDefinitions.init, state });
		case 'final':
			return checkFinalState({ ...rest, celDefinition: celDefinitions.init, state });
	}
};

/** Checks one state of the main function, as the form its `type` names. */
const checkMainState = ({ celDefinitions, state, ...rest }: Checked<MainState>) => {
	switch (state.type) {
		case 'transient':
			return checkMainTransientState({ ...rest, celDefinition: celDefinitions.main, state });
		case 'wait':
			return checkWaitState({ ...rest, celDefinitions, state });
		case 'final':
			return checkFinalState({ ...rest, celDefinition: celDefinitions.main, state });
	}
};

/** Checks the states of the init function: their names, that one is final, and each state. */
const checkInitFunction = Effect.fn(function* ({ celDefinitions, definition }: Pick<ValidTomaton, 'celDefinitions' | 'definition'>) {
	const { states } = definition.initFunction;
	yield* checkStateNames({ states, path: 'initFunction.states' });
	yield* checkInitFunctionEnds({ states });
	for (const [stateName, state] of Object.entries(states)) {
		yield* checkInitState({ celDefinitions, states, state, path: joinPath('initFunction', 'states', stateName) });
	}
});

/** Checks the states of the main function: their names, that `start` waits, and each state. */
const checkMainFunction = Effect.fn(function* ({ celDefinitions, definition }: Pick<ValidTomaton, 'celDefinitions' | 'definition'>) {
	const { states } = definition.mainFunction;
	yield* checkStateNames({ states, path: 'mainFunction.states' });
	yield* checkStartWaits({ states });
	for (const [stateName, state] of Object.entries(states)) {
		yield* checkMainState({ celDefinitions, states, state, path: joinPath('mainFunction', 'states', stateName) });
	}
});

/** Checks every state of a tomaton: those of the init function, then those of the main function. */
export const checkStates = Effect.fn(function* (tomaton: Pick<ValidTomaton, 'celDefinitions' | 'definition'>) {
	yield* checkInitFunction(tomaton);
	yield* checkMainFunction(tomaton);
});
