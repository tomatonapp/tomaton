/** The two ways an agent is at fault. A mistake of the tomaton the agent is for is still the tomaton's: asking an agent can also fail with the engine's `TomatonFailed`. */
import { Effect, Schema } from 'effect';
import type { TomatonFailed } from '../engine/failure.ts';
import { InvalidReason } from '../invalid_reason.ts';

/**
 * An agent definition that was refused when it was read. It holds one reason,
 * except when a schema refused a value, which says everything wrong with
 * that value at once. `path` of a reason says where in the agent's JSON it is,
 * for example `mainFunction.states.done.action`.
 */
export class InvalidAgent extends Schema.TaggedError<InvalidAgent>()('InvalidAgent', { reasons: Schema.Array(InvalidReason) }) {}

/**
 * The agent's own rules failed while it was working out an action: nothing was
 * sent, and the session is as it was. `path` says where in the agent's JSON the
 * rule that failed is written, for example
 * `mainFunction.states.pick.assigns.0.value`.
 */
export class AgentFailed extends Schema.TaggedError<AgentFailed>()('AgentFailed', { path: Schema.String, message: Schema.String }) {}

/** Stops: the agent's own rules failed, at `path`. */
export const failAgent = ({ path, message }: { readonly path: string; readonly message: string }): Effect.Effect<never, AgentFailed> => Effect.fail(new AgentFailed({ path, message }));

/** A `TomatonFailed` as a failure of the agent: the agent's states are run with what runs a tomaton's, and the path it reports at is then in the agent's JSON, where the mistake is the agent's. */
export const toAgentFailed = ({ path, message }: TomatonFailed): AgentFailed => new AgentFailed({ path, message });
