/**
 * An agent as an actor: it is shown its state, and gives the action it sends.
 * It holds what an agent has that lasts beyond a question: its context and
 * its random state.
 *
 * It watches nothing, holds no store and knows of no sequencer.
 */
import { Effect, Schema } from 'effect';
import { type RandomState, seedRandom } from '../cel/random.ts';
import { CelCompatibleObject } from '../definitions/cel_schema.ts';
import { SessionState } from '../engine/session_state.ts';
import { chooseAgentAction } from '../agent/choose_action.ts';
import type { ActorState } from '../agent/actor_state.ts';
import type { ValidAgent } from '../agent/valid_agent.ts';
import type { Resumes } from './resumes.ts';

/** An actor could not choose its action. `path` says where in an agent's JSON, when the failure is in its rules. */
export class ActorFailed extends Schema.TaggedError<ActorFailed>()('ActorFailed', { actorIndex: Schema.Int, path: Schema.String, message: Schema.String }) {}

/** What is stored of an agent actor, as plain JSON. The agent itself is not: it is read again from its JSON, and given back when the actor is resumed. */
export const StoredAgentActor = Schema.Struct({
	/** The agent's context as its last question left it, or its `initialContext` before it was asked. It is checked against the agent's type when it is next asked. */
	context: CelCompatibleObject,
	/** The random state the agent draws from next: four 32-bit numbers, as a session state holds the session's. */
	random: SessionState.fields.random,
});
export type StoredAgentActor = typeof StoredAgentActor.Type;

export class AgentActor {
	readonly agent: ValidAgent;
	#context: StoredAgentActor['context'];
	#random: RandomState;

	/** `seed` is up to four 32-bit numbers, from which everything this agent draws follows, whatever any other actor does. Its context starts from the agent's `initialContext`, and is its own: one agent that is several actors has a context for each. */
	constructor({ agent, seed }: { readonly agent: ValidAgent; readonly seed: ReadonlyArray<number> }) {
		this.agent = agent;
		this.#context = agent.definition.mainFunction.initialContext;
		this.#random = seedRandom(seed);
	}

	/** The agent actor that was stored as `stored`, running `agent` again: it goes on from the context it kept, and draws on from where it was left. */
	static resume({ agent, stored }: { readonly agent: ValidAgent; readonly stored: StoredAgentActor }): AgentActor {
		const actor = new AgentActor({ agent, seed: [] });
		actor.#context = stored.context;
		// A random state is not a seed: seeding with it would draw something else.
		actor.#random = stored.random;
		return actor;
	}

	/** The agent's context as its last question left it, as JSON. It must stay on the server, like a session state. */
	get context(): StoredAgentActor['context'] {
		return this.#context;
	}

	/** The random state the agent draws from next. It must stay on the server, like a session state. */
	get random(): RandomState {
		return this.#random;
	}

	/** What is stored of the actor, for resuming it. It must stay on the server, like a session state. */
	get stored(): StoredAgentActor {
		return { context: this.#context, random: this.#random };
	}

	/**
	 * Shows the agent its state, one where it is active, and gives the action
	 * it sends for it, keeping the context and the random state the agent left.
	 * It always gives one: there is no sending nothing. A failure of the
	 * agent's own rules is the actor's (`ActorFailed`).
	 */
	chooseAction(state: ActorState) {
		return Effect.suspend(() => chooseAgentAction({ agent: this.agent, state, context: this.#context, random: this.#random })).pipe(
			Effect.map(({ action, context, random }) => {
				this.#context = context as StoredAgentActor['context'];
				this.#random = random;
				return action;
			}),
			Effect.catchTag('AgentFailed', ({ path, message }) => Effect.fail(new ActorFailed({ actorIndex: state.actorIndex, path, message }))),
		);
	}
}

AgentActor satisfies Resumes<StoredAgentActor, { readonly agent: ValidAgent }>;
