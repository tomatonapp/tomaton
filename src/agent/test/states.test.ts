/** An agent working out its action: its states, from `start` to a final one. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { toCel } from '../../cel/cel.ts';
import { fromCel } from '../../cel/convert.ts';
import { seedRandom } from '../../cel/random.ts';
import { MAX_TRANSITIONS_TAKEN } from '../../definitions/index.ts';
import { actorsOf } from '../../engine/session_state.ts';
import { runnable, started } from '../../engine/test/tomaton.ts';
import { evaluatorOfAgent } from '../actor_state.ts';
import { advanceToFinalState } from '../states.ts';
import { type Draft, failureOf, given, stateAt, validTaker } from './agent.ts';

const tomaton = runnable();
const sessionState = started(tomaton);
const RANDOM = seedRandom([5]);

/** What a test changes about the small agent, and the context it is asked with, as JSON (its initial context unless a test gives one). */
interface Asked {
	readonly change?: (agent: Draft) => void;
	readonly context?: unknown;
}

/** The small agent after `change`, advancing to its final state for the first action of a session, from `context`. */
const advance = ({ change = () => {}, context }: Asked = {}) => {
	const agent = validTaker({ tomaton, change });
	const evaluator = given(evaluatorOfAgent({ agent, state: stateAt({ tomaton, sessionState, actorIndex: 0 }) }));
	const kept = given(toCel({ cel: agent.cel, value: context ?? agent.definition.mainFunction.initialContext, type: agent.types.contextType }).pipe(Effect.orDie));
	return { agent, atFinalState: advanceToFinalState({ agent, evaluator, random: RANDOM, actors: actorsOf(sessionState.actorCount), context: kept }) };
};

/** The context an agent came to, as JSON. */
const contextAfter = (asked: Asked = {}): Draft => {
	const { agent, atFinalState } = advance(asked);
	return given(fromCel({ value: given(atFinalState).context, type: agent.types.contextType }).pipe(Effect.orDie));
};

describe('advanceToFinalState', () => {
	it('runs the states from `start` to a final one, each seeing what the ones before wrote', () => {
		expect(contextAfter()).toEqual({ counts: [3, 2, 1], action: { count: 3 }, asked: 1, note: 'done' });
	});

	it('stops in the final state it reached, which gives the action', () => {
		expect(given(advance().atFinalState).state).toBe('done');
	});

	it('follows the first transition whose guard is true', () => {
		// With nothing it may take, `start` goes straight to `done` and `take` is never entered.
		const nothingToTake = (agent: Draft) => (agent.mainFunction.states.start.assigns[2].value = '[9, 8].filter(n, n <= info.deckSize)');
		expect(contextAfter({ change: nothingToTake })).toEqual({ counts: [], action: { count: 0 }, asked: 1, note: 'done' });
	});

	it('runs the assigns of the final state too', () => {
		const doubling = (agent: Draft) => (agent.mainFunction.states.done.assigns = [{ path: 'context.action.count', value: 'context.action.count * 10' }]);
		expect(contextAfter({ change: doubling }).action).toEqual({ count: 30 });
	});

	it('starts from the context it is given: what the last question left', () => {
		expect(contextAfter({ context: contextAfter() }).asked).toBe(2);
	});

	it('gives the random state as it was when nothing drew', () => {
		expect(given(advance().atFinalState).random).toEqual(RANDOM);
	});

	it('draws from the random state it is given, and gives the state after', () => {
		const drawing = (agent: Draft) => (agent.mainFunction.states.take.assigns[0].value = 'shuffle(context.counts)[0]');
		const first = given(advance({ change: drawing }).atFinalState);
		expect(first.random).not.toEqual(RANDOM);
		expect(given(advance({ change: drawing }).atFinalState).random).toEqual(first.random);
	});

	it('loops with transient states that lead back to themselves', () => {
		const counting = (agent: Draft) => {
			agent.mainFunction.states.start = { type: 'transient', assigns: [{ path: 'context.asked', value: 'context.asked + 1' }], next: [{ guard: 'context.asked < 50', target: 'start' }, { target: 'done' }] };
		};
		expect(contextAfter({ change: counting }).asked).toBe(50);
	});

	describe("fails as the agent's own mistake", () => {
		it('when an expression fails, with where it is written', () => {
			const { atFinalState } = advance({ change: (agent) => (agent.mainFunction.states.take.assigns[0].value = 'context.counts[7]') });
			expect(failureOf(atFinalState)).toEqual({ agentFailed: 'mainFunction.states.take.assigns.0.value', message: 'No such key: index out of bounds, index 7 >= size 3' });
		});

		it('when a guard fails', () => {
			const { atFinalState } = advance({ change: (agent) => (agent.mainFunction.states.start.next[0].guard = 'context.counts[7] > 0') });
			expect(failureOf(atFinalState).agentFailed).toBe('mainFunction.states.start.next.0.guard');
		});

		it('when a write goes outside a list', () => {
			const { atFinalState } = advance({ change: (agent) => (agent.mainFunction.states.take.assigns[0] = { path: 'context.counts[5]', value: '1' }) });
			expect(failureOf(atFinalState).agentFailed).toBe('mainFunction.states.take.assigns.0.path');
		});

		it(`when more than ${MAX_TRANSITIONS_TAKEN} transitions are taken without reaching a final state, the limit a tomaton has for one action`, () => {
			const { atFinalState } = advance({ change: (agent) => (agent.mainFunction.states.take.next = [{ target: 'take' }]) });
			expect(failureOf(atFinalState)).toEqual({
				agentFailed: 'mainFunction.states.take',
				message: `more than ${MAX_TRANSITIONS_TAKEN} transitions were taken without reaching a final state; the transient states probably lead back to one another without end`,
			});
		});
	});
});
