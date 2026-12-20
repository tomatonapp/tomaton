/**
 * Agents: actors of a tomaton that are written as data and run by the system.
 * An agent is read against the tomaton it is for, once, and then asked what it
 * sends whenever the tomaton waits and its actor is active.
 *
 *   ../definitions/agent.ts  the format: what an agent definition looks like
 *   failure.ts               the two ways an agent is at fault: `InvalidAgent` and `AgentFailed`
 *   agent_types.ts           the types its expressions are checked against
 *   valid_agent.ts           `ValidAgent`: a checked agent with its CEL definition
 *   rules.ts                 everything checked against its types and its tomaton
 *   read.ts                  `readAgent`: the steps, in order
 *   actor_state.ts           `ActorState`, and the evaluator of an agent for one
 *   states.ts                its states, run from `start` to a final one
 *   choose_action.ts         `chooseAgentAction`: from an actor's state and the agent's context to one action
 */
export { type AgentAction, chooseAgentAction } from './choose_action.ts';
export { InvalidAgent, AgentFailed } from './failure.ts';
export type { ActorState } from './actor_state.ts';
export { readAgent } from './read.ts';
export type { ValidAgent } from './valid_agent.ts';
