/**
 * The shape of an agent definition: an actor of one tomaton that is written as
 * data, like the tomaton itself.
 *
 * An agent is asked one thing, again and again: "the tomaton waits, and you may
 * send the action; what do you send?" It gives one action, always, which it
 * works out in a main function of its own, written like a tomaton's but with no
 * state that waits, over a context of its own that is kept from one question
 * to the next.
 *
 * An agent belongs to one tomaton: its expressions are checked against that
 * tomaton's `info`, action and `$defs`, so it is read together with the tomaton
 * (`agent/`). This file only says what one looks like.
 */
import { Schema } from 'effect';
import { CelCompatibleObject, CelSchema } from './cel_schema.ts';
import { Cel, Name, oneForm, required } from './shared.ts';
import { MAX_STATES, TransientState, assigns } from './state.ts';

/** The version of the agent format these definitions describe. Raise it when a change makes agents that were valid invalid. */
export const AGENT_SCHEMA_VERSION = 1;

/** The most an agent definition may take where it is stored: 1 MB, as JSON without whitespace. */
export const MAX_AGENT_BYTES = 1_048_576;

const FinalAgentState = Schema.Struct({
	type: required({ schema: Schema.Literal('final'), description: 'Marks the state as one where the agent has finished working out its action.' }),
	assigns,
	action: required({
		schema: Cel,
		description:
			"CEL giving the action to send, of the type of the tomaton's `actionSchema`. An expression cannot build a struct, so it gives an action that is already somewhere: `initialAction` as it is, or an action the agent keeps in its context and writes field by field in its `assigns` (`context.action`).",
	}),
}).annotate({
	description: 'A state that ends the working out. On entering it its `assigns` run, and then its `action` gives the action to send.',
});

/** The forms a state of an agent is written in, by its `type`. There is no `wait`: an agent never waits for anyone. */
export const AgentStateForms = { transient: TransientState, final: FinalAgentState } as const;

const AgentState = oneForm({ identifier: 'AgentState', forms: AgentStateForms });

export const AgentDefinition = Schema.Struct({
	schemaVersion: required({
		schema: Schema.Literal(AGENT_SCHEMA_VERSION),
		description: `The version of this format the agent is written in. It must be ${AGENT_SCHEMA_VERSION}, the only version there is.`,
	}),
	mainFunction: required({
		schema: Schema.Struct({
			contextSchema: required({
				schema: CelSchema,
				description:
					"The type of the agent's own data. Must be a struct. It may refer to the types in the tomaton's `$defs`, which is how it holds a value of one of the tomaton's struct types, such as an action.",
			}),
			initialContext: required({
				schema: CelCompatibleObject,
				description:
					"The agent's data when the session is opened. Must match `contextSchema`. It is kept from one question to the next: each question starts from where the last one left it.",
			}),
			states: required({
				schema: Schema.Record(Name, AgentState).check(Schema.isMaxProperties(MAX_STATES)),
				description:
					'The states the agent goes through to work out its action, by name. It begins in `start` each time it is asked, which must exist, and must reach a `final` state, whose `action` gives the action. A state is `transient` or `final`; there is no `wait`.',
			}),
		}),
		description: "The agent's data and the states it works its action out in. An agent has no init function.",
	}),
}).annotate({
	title: 'Tomaton agent definition',
	description:
		"The JSON an author writes to define an agent: an actor of one tomaton that is run by the system. It is asked what to send whenever the tomaton waits and it is active. It is given the tomaton's `info` for its actor, works the action out in states of its own, and gives it in the `action` of the final state it reaches. Every string marked CEL is an expression in the Common Expression Language, checked against the tomaton it is for. `x-tomaton` at the end lists what the system provides to its expressions and the rules beyond shape.",
});

export type AgentDefinition = typeof AgentDefinition.Type;

/** The variables the system provides to every expression of an agent. */
export const AGENT_VARIABLES = {
	info: {
		provides: "What the tomaton gives the agent's actor to choose its action from: the tomaton's `info`, worked out for this actor. It is all the agent knows of the session.",
		type: "the tomaton's `infoSchema`",
		writable: 'no',
	},
	initialAction: {
		provides: "The tomaton's `initialAction`: a whole action, to start the action the agent sends from.",
		type: "the tomaton's `actionSchema`",
		writable: 'no',
	},
	actorIndex: {
		provides: "The agent's index among the actors of the session.",
		type: 'int',
		writable: 'no',
	},
	actors: {
		provides: 'The actor indices, always [0, 1, ..., n - 1] for a session with n actors.',
		type: 'list<int>',
		writable: 'no',
	},
	context: {
		provides: "The agent's own data, as it is now. It starts from `initialContext` when the session is opened, and each question starts from where the last one left it. It is not the tomaton's context, which an agent cannot read.",
		type: '`mainFunction.contextSchema`',
		writable: 'only by `assigns`',
	},
} as const;
