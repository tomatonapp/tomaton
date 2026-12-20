/**
 * A small agent for the tests of `agent/`, written for the small tomaton of the
 * engine's tests (`engine/test/tomaton.ts`): when its actor is current it
 * takes as many cards as the deck still holds, up to three, and passes when
 * it would take none.
 *
 * It has what asking an agent has to get right: a rule of the tomaton worked
 * out from the info, a transient state that leads to a final state, an action
 * written field by field in its context, and a count of the times it was asked,
 * which only a context kept from one question to the next can hold.
 */
import { Effect } from 'effect';
import type { TomatonFailed, Refused } from '../../engine/failure.ts';
import { infoOf } from '../../engine/index.ts';
import { type SessionState, toRunningState } from '../../engine/session_state.ts';
import { isActiveOf } from '../../engine/is_active.ts';
import { type Draft, runnable } from '../../engine/test/tomaton.ts';
import type { ValidTomaton } from '../../validator/valid_tomaton.ts';
import type { InvalidAgent, AgentFailed } from '../failure.ts';
import type { ActorState } from '../actor_state.ts';
import { readAgent } from '../read.ts';
import type { ValidAgent } from '../valid_agent.ts';

export type { Draft } from '../../engine/test/tomaton.ts';

const struct = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const list = ({ of, upTo }: { readonly of: unknown; readonly upTo: number }) => ({ type: 'array', maxItems: upTo, items: of });
const WHOLE = { type: 'integer' };

export const taker = (): Draft => ({
	schemaVersion: 1,
	mainFunction: {
		contextSchema: struct({
			counts: list({ of: WHOLE, upTo: 3 }),
			action: { $ref: '#/$defs/Pick' },
			asked: { type: 'integer', minimum: 0, maximum: 1000 },
			note: { type: 'string', maxLength: 20 },
		}),
		initialContext: { counts: [], action: { count: 0 }, asked: 0, note: '' },
		states: {
			start: {
				type: 'transient',
				assigns: [
					{ path: 'context.action', value: 'initialAction' },
					{ path: 'context.asked', value: 'context.asked + 1' },
					{ path: 'context.counts', value: '[3, 2, 1].filter(n, n <= info.deckSize)' },
				],
				next: [{ guard: 'size(context.counts) > 0', target: 'take' }, { target: 'done' }],
			},
			take: { type: 'transient', assigns: [{ path: 'context.action.count', value: 'context.counts[0]' }], next: [{ target: 'done' }] },
			done: { type: 'final', assigns: [{ path: 'context.note', value: "'done'" }], action: 'context.action' },
		},
	},
});

/** The small agent after `change`, as JSON an author could have written. */
export const changedTaker = (change: (agent: Draft) => void = () => {}): Draft => {
	const agent = taker();
	change(agent);
	return agent;
};

const lineOf = ({ path, message }: { readonly path: string; readonly message: string }): string => `${path}: ${message}`;

/** The small agent after `change`, read for `tomaton`. The change must leave it valid. */
export const validTaker = ({ tomaton = runnable(), change = () => {} }: { readonly tomaton?: ValidTomaton; readonly change?: (agent: Draft) => void } = {}): ValidAgent =>
	Effect.runSync(readAgent({ tomaton, input: changedTaker(change) }).pipe(Effect.mapError((invalid: InvalidAgent) => new Error(invalid.reasons.map(lineOf).join('\n')))));

/** Why the small agent is invalid after `change`, one `path: message` line each. Empty when it is valid. */
export const reasonsAfter = ({ tomaton = runnable(), change }: { readonly tomaton?: ValidTomaton; readonly change: (agent: Draft) => void }): ReadonlyArray<string> =>
	Effect.runSync(readAgent({ tomaton, input: changedTaker(change) }).pipe(Effect.match({ onSuccess: () => [], onFailure: (invalid) => invalid.reasons.map(lineOf) })));

type Failure = Refused | TomatonFailed | AgentFailed;

/** What an Effect of `agent/` gives, when it must succeed. */
export const given = <A>(effect: Effect.Effect<A, Failure>): A => Effect.runSync(effect);

/** How an Effect of `agent/` fails, when it must: who is at fault, with the reason or the path, and the message. */
export const failureOf = (effect: Effect.Effect<unknown, Failure>): Record<string, string> => {
	const failed = Effect.runSync(Effect.flip(effect));
	switch (failed._tag) {
		case 'Refused':
			return { refused: failed.reason, message: failed.message };
		case 'TomatonFailed':
			return { tomatonFailed: failed.path, message: failed.message };
		case 'AgentFailed':
			return { agentFailed: failed.path, message: failed.message };
	}
};

/** The state of one actor of a session as its tomaton shows it: its info, and whether it is active, worked out whether or not it is active. */
export const stateAt = ({ tomaton, sessionState, actorIndex }: { readonly tomaton: ValidTomaton; readonly sessionState: SessionState; readonly actorIndex: number }): ActorState => {
	const running = given(toRunningState({ tomaton, sessionState }));
	return { actorIndex, actorCount: running.actorCount, info: given(infoOf({ tomaton, sessionState, actorIndex })), isActive: given(isActiveOf({ tomaton, running, actorIndex })) };
};
