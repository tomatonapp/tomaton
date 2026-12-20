/**
 * The `initFunction` section: the states a session runs once, when it starts,
 * before the tomaton first waits for its actors. They read the tomaton's data and
 * its actors, and nothing about an action: no action has been sent yet.
 */
import { Schema } from 'effect';
import { Name, oneForm, required } from './shared.ts';
import { MAX_STATES, TransientState, assigns } from './state.ts';

const FinalInitState = Schema.Struct({
	type: required({ schema: Schema.Literal('final'), description: 'Marks the state as one that ends the init function. It does not end the session.' }),
	assigns,
}).annotate({
	description: 'A state that ends the init function. On entering it its `assigns` run, and the tomaton is then in `start` of the main function.',
});

/** The forms a state of the init function is written in, by its `type`. There is no `wait`: nothing is sent before the init function has finished. */
export const InitStateForms = { transient: TransientState, final: FinalInitState } as const;

const InitState = oneForm({ identifier: 'InitState', forms: InitStateForms });

export const initFunction = Schema.Struct({
	states: required({
		schema: Schema.Record(Name, InitState).check(Schema.isMaxProperties(MAX_STATES)),
		description:
			'The states the session runs when it starts, by name. It begins in `start`, which must exist, and must reach a `final` state. A state is `transient` or `final`; there is no `wait`. They read `context` and `actors`, never `actorIndex` or `action`. Their names are their own: a `next` leads only to a state of the init function.',
	}),
}).annotate({
	description:
		'What a session does once, when it starts, before the tomaton first waits for its actors: it sets its context up for the number of actors. A tomaton with nothing to prepare has `{ "states": { "start": { "type": "final" } } }`.',
});
