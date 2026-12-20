/**
 * The `mainFunction` section: the tomaton's data, its states, its view, what an
 * actor chooses its action from (`info`), and its result.
 */
import { Schema } from 'effect';
import { Cel, Name, oneForm, optional, required } from './shared.ts';
import { MAX_STATES, Next, TransientState, assigns, final, showView } from './state.ts';
import { CelSchema, CelCompatibleObject } from './cel_schema.ts';

const WaitMainState = Schema.Struct({
	type: required({ schema: Schema.Literal('wait'), description: 'Marks the state as one where the tomaton stops and waits for actors to send the action.' }),
	activeActors: required({
		schema: Cel,
		description:
			'CEL -> list of int. The actors who are active now, as actor indices: `[context.current]` for one actor at a time, `actors` for anyone, `actors.filter(p, context.votes[p] == -1)` for those who have yet to vote. It is worked out before anyone sends anything, so it reads `context` and `actors` but neither `actorIndex` nor `action`, and it cannot call `shuffle` or `random`. Whenever the tomaton stops here it must name someone: a state where nobody is active would never be left.',
	}),
	assigns,
	showView,
	next: required({
		schema: Next,
		description:
			'Where the action leads, checked in order after `assigns`. The first transition whose guard is true, or that has no guard, is taken. As in a transient state, the last transition must have no guard, so the action always leads somewhere: to stay in this state and go on waiting, the last transition names this state as its target. Coming back to it is entering it, and nothing runs on entering a state that waits.',
	}),
}).annotate({
	description:
		"A state where the tomaton waits for actors. Nothing happens on entering it. When an actor `activeActors` names sends the action, this state does what a transient state does on being entered, in this order: `assigns`, then `next`, then `showView`, which read who sent it as `actorIndex` and what was sent as `action`. `activeActors` is the only thing that decides whether the action is applied: whatever an actor it names sends is applied, as long as it fits `actionSchema`. Nothing here refuses an action for being against the rules. The tomaton judges the action itself, in its `assigns` and `next`, and decides what one that is not allowed costs. The action always leads through `next`, back to this state when the tomaton is to go on waiting here.",
});

const FinalMainState = Schema.Struct({
	type: final,
	assigns,
}).annotate({
	description: 'A state that ends the session. On entering it its `assigns` run, and the session is over: it has no `next` and applies no action. How it ended is said by `result`, beside the view.',
});

/** A transient state of the main function, which may also say that everyone is shown the view after it (`showView`). */
const TransientMainState = Schema.Struct({ ...TransientState.fields, showView }).annotate({
	description: 'A state that does its work and goes on. On entering it: `assigns`, then `next`, and then, when `showView` gives true, everyone is shown the view. It never waits for actors.',
});

/** The forms a state is written in, by its `type`. */
export const MainStateForms = { transient: TransientMainState, wait: WaitMainState, final: FinalMainState } as const;

const MainState = oneForm({ identifier: 'MainState', forms: MainStateForms });

export const mainFunction = Schema.Struct({
	contextSchema: required({ schema: CelSchema, description: "The type of the tomaton's data. Must be a struct." }),
	initialContext: required({ schema: CelCompatibleObject, description: "The tomaton's data when a session starts. Must match `contextSchema`." }),
	states: required({
		schema: Schema.Record(Name, MainState).check(Schema.isMaxProperties(MAX_STATES)),
		description:
			"The states of the tomaton, by name. When the init function has finished the tomaton is in `start`, which must exist and must be a `wait`. Every other state is entered after an action, so the `assigns` and `next` of every state read who sent it as `actorIndex` and what was sent as `action`. The name of the state the tomaton is in is what the view, `info` and the result read as `state`.",
	}),
	viewSchema: required({
		schema: CelSchema,
		description: 'The type of what an actor is shown, which is only for the animation. Must be a struct with exactly the fields of `view`.',
	}),
	view: required({
		schema: Schema.Record(Name, Cel),
		description:
			"What an actor is shown: for each field, the CEL that gives its value, computed for the actor who asks. Nothing of the context is shown unless a field here exposes it. A field is always there; to keep something from an actor, give a value that says nothing, chosen by who asks or by the state: `state == 'reveal' ? context.odd : -1`. Every tomaton has a view. A view is only for the animation: a frontend draws it and plays the view change from the one before, and nothing chooses an action from it, so whatever an actor needs to know is in `info`, also when the view shows it too.",
	}),
	infoSchema: required({
		schema: CelSchema,
		description: 'The type of what an actor chooses its action from, and all an actor knows of the tomaton. Must be a struct with exactly the fields of `info`.',
	}),
	info: required({
		schema: Schema.Record(Name, Cel),
		description:
			"What an actor chooses its action from: for each field, the CEL that gives its value, computed for that actor. An agent is given it, and so is a person's UX; it is never recorded, and the audience has none. What an actor knows comes from its info and from nothing else of the tomaton: an agent reads its info only, and a UX offers actions from it, never from the view, so everything an actor needs to choose its action is here. It reads what the view reads, and `actorIndex` is always an actor.",
	}),
	result: required({
		schema: Cel,
		description:
			'CEL -> list of int. How the session ended: one score for each actor, a whole number, in the order of `actors`. A higher score is better. It is worked out once, when the tomaton reaches a final state, and shown to everyone, so it reads `context`, `actors` and `state` but not `actorIndex`.',
	}),
}).annotate({ description: "The tomaton: its data, its states, its view, what an actor chooses from, and its result." });
