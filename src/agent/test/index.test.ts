/** What `agent/` gives to the rest of the package. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { seedRandom } from '../../cel/random.ts';
import { sendAction } from '../../engine/index.ts';
import { IGNORING_RECORDER, runnable, started } from '../../engine/test/tomaton.ts';
import * as agents from '../index.ts';
import { stateAt, taker } from './agent.ts';

describe('agent/', () => {
	it('exports reading an agent, asking it, and what each fails with', () => {
		expect(Object.keys(agents).sort()).toEqual(['AgentFailed', 'InvalidAgent', 'chooseAgentAction', 'readAgent']);
	});

	it('runs a whole tomaton with what it exports and the engine: read once, then asked for every action with the state of an actor who is active, and the context it left the last time', () => {
		const wholeSession = Effect.gen(function* () {
			const tomaton = runnable();
			const agent = yield* agents.readAgent({ tomaton, input: taker() });
			let sessionState = started(tomaton);
			let random = seedRandom([1]);
			// Each actor's agent keeps a context of its own.
			const contexts: Array<unknown> = [0, 1, 2].map(() => agent.definition.mainFunction.initialContext);
			const actions: Array<string> = [];
			while (sessionState.result === undefined && actions.length < 20) {
				for (const actorIndex of [0, 1, 2]) {
					const state = stateAt({ tomaton, sessionState, actorIndex });
					// An agent is asked only when it is active.
					if (state.isActive) {
						const agentAction: agents.AgentAction = yield* agents.chooseAgentAction({ agent, state, context: contexts[actorIndex], random });
						random = agentAction.random;
						contexts[actorIndex] = agentAction.context;
						actions.push(`${actorIndex}:${JSON.stringify(agentAction.action)}`);
						sessionState = (yield* sendAction({ tomaton, sessionState, actorIndex, action: agentAction.action, recorder: IGNORING_RECORDER })).sessionState;
					}
				}
			}
			return { actions, sessionState, contexts };
		});
		const { actions, sessionState, contexts } = Effect.runSync(wholeSession);
		// Six cards, three at a time: two actions, and the session is over.
		expect(actions).toEqual(['0:{"count":3}', '1:{"count":3}']);
		expect(contexts.map((context) => (context as { readonly asked: number }).asked)).toEqual([1, 1, 0]);
		expect(sessionState.state).toBe('over');
		expect(sessionState.result?.reduce((total, score) => total + score, 0)).toBe(21);
	});
});
