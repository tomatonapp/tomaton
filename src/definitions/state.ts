/**
 * What the states of a tomaton and of an agent are made of: the transient state,
 * and the parts the other forms share with it, since the init function, the
 * main function and an agent all have transient states. The `wait` and `final`
 * forms are in `init_function.ts`, `main_function.ts` and `agent.ts`.
 */
import { Schema } from 'effect';
import { Cel, Name, optional, required } from './shared.ts';

export const MAX_STATES = 500;
const MAX_ASSIGNS = 50;
const MAX_TRANSITIONS_OF_STATE = 50;

export const Assigns = Schema.Array(
	Schema.Struct({
		path: required({
			schema: Cel,
			description:
				'Where to write, as the CEL expression that reads that place: `context.current`, `context.votes[actorIndex]`, `context.stocks[actorIndex].items`. It may only step into fields and pick items with `[...]`, starting from `context`.',
		}),
		value: required({
			schema: Cel,
			description:
				'CEL giving what to write. Must produce the type found at `path`. This is the one place that may call `shuffle` and `random`.',
		}),
	}),
).check(Schema.isMaxLength(MAX_ASSIGNS));

const Transition = Schema.Struct({
	guard: optional({ schema: Cel, description: 'CEL -> bool. The transition is taken only when true.' }),
	target: required({ schema: Name, description: 'The state to go to, in the same function.' }),
});

/** Refuses a list of transitions whose last one has a guard: nothing would say where to go when no guard is true. */
const endsWithoutGuard = Schema.makeFilter((transitions: ReadonlyArray<typeof Transition.Type>) =>
	transitions.at(-1)?.guard === undefined
		? undefined
		: 'the last transition must have no "guard": it says where to go when no guard is true',
);

/** `next`, as a transient state and a state that waits have it: transitions whose last one has no guard, so that it always leads somewhere. */
export const Next = Schema.Array(Transition).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_TRANSITIONS_OF_STATE), endsWithoutGuard);

/** `assigns`, as it appears wherever a state has it. */
export const assigns = optional({
	schema: Assigns,
	description: 'Writes to the context, in order. Each sees the changes of the ones before it. Nothing else writes.',
});

/** `showView`, as a transient state and a state that waits of the main function have it. */
export const showView = optional({
	schema: Cel,
	description:
		'CEL -> bool. Whether everyone is shown the view once this state\'s `assigns` have run and `next` has chosen where to go: the view of each actor and of the audience is taken, with `state` the name of this state, and shown to each whose view differs from the one they were last shown. It reads what `assigns` read and cannot call `shuffle` or `random`. Left out, it is false. Where the tomaton stops the view is taken whatever this says: so in a state that waits, an action that leads back to it takes the same view twice when this gives true, and the second is shown to nobody; write the condition the view is wanted under, such as the guard of the transition that leads on, to spare it. At most 10 views are taken from one stop of the tomaton to the next, the stop\'s included: one more fails the tomaton.',
});

/** `type` on a final state. */
export const final = required({ schema: Schema.Literal('final'), description: 'Marks the state as one that ends the session.' });

/** The form of a state that does its work and goes on. */
export const TransientState = Schema.Struct({
	type: required({ schema: Schema.Literal('transient'), description: 'Marks the state as one that does its work and goes on without waiting.' }),
	assigns,
	next: required({
		schema: Next,
		description:
			'Where to go, checked in order after `assigns`. The first transition whose guard is true, or that has no guard, is taken. A transient state never waits, so the last transition must have no guard.',
	}),
}).annotate({ description: 'A state that does its work and goes on. On entering it: `assigns`, then `next`. It never waits for actors.' });
