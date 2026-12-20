/** The state of an actor as the expressions of an agent read it. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { compileExpression, toCel } from '../../cel/cel.ts';
import { fromCel } from '../../cel/convert.ts';
import { evaluate } from '../../engine/expressions.ts';
import type { SessionState } from '../../engine/session_state.ts';
import { runnable, started, withCardsLeft } from '../../engine/test/tomaton.ts';
import type { Type } from '../../types/type.ts';
import type { ValidTomaton } from '../../validator/valid_tomaton.ts';
import { type ActorState, evaluatorOfAgent } from '../actor_state.ts';
import { failureOf, given, stateAt, validTaker } from './agent.ts';

const INTS: Type = { kind: 'list', items: { kind: 'int' } };

/** The evaluator of the small agent as actor `actorIndex` of a session, with the agent and the state it is asked with. */
const agentAsActor = ({ tomaton = runnable(), sessionState = started(tomaton), actorIndex = 0 }: { readonly tomaton?: ValidTomaton; readonly sessionState?: SessionState; readonly actorIndex?: number } = {}) => {
	const agent = validTaker({ tomaton });
	const state = stateAt({ tomaton, sessionState, actorIndex });
	return { agent, state, evaluator: given(evaluatorOfAgent({ agent, state })) };
};

/** What an expression of the agent gives for the state it is asked with, as JSON of `type`. The agent's own context is its initial one. */
const read = ({ actor = agentAsActor(), expression, type }: { readonly actor?: ReturnType<typeof agentAsActor>; readonly expression: string; readonly type: Type }): unknown => {
	const context = given(toCel({ cel: actor.agent.cel, value: actor.agent.definition.mainFunction.initialContext, type: actor.agent.types.contextType }).pipe(Effect.orDie));
	const value = given(evaluate({ evaluator: actor.evaluator, context, expression, path: 'test' }));
	return given(fromCel({ value, type }).pipe(Effect.orDie));
};

/** Why an expression cannot be compiled where the agent's expressions are. */
const refusalOf = (expression: string): string =>
	Effect.runSync(Effect.flip(compileExpression({ celDefinition: agentAsActor().evaluator.celDefinition, expression }))).message;

describe('the state of an actor', () => {
	it('is its info and whether it is active, with its index and the number of actors', () => {
		expect(agentAsActor().state).toEqual({ actorIndex: 0, actorCount: 3, info: { isCurrentActor: true, deckSize: 6, myScore: 0 }, isActive: true });
	});

	it('says an actor is not active while the tomaton waits for another', () => {
		expect(agentAsActor({ actorIndex: 1 }).state.isActive).toBe(false);
	});
});

describe('what an agent is given to read', () => {
	it("the tomaton's info for its actor", () => {
		expect(read({ expression: 'info.deckSize', type: { kind: 'int' } })).toBe(6);
		expect(read({ expression: 'info.isCurrentActor', type: { kind: 'bool' } })).toBe(true);
		expect(read({ actor: agentAsActor({ actorIndex: 1 }), expression: 'info.isCurrentActor', type: { kind: 'bool' } })).toBe(false);
	});

	it("the tomaton's initial action", () => {
		expect(read({ expression: 'initialAction.count', type: { kind: 'int' } })).toBe(0);
	});

	it('its index and the actors', () => {
		const actor = agentAsActor({ sessionState: { ...started(), context: { ...started().context, currentActorIndex: 2 } }, actorIndex: 2 });
		expect(read({ actor, expression: 'actorIndex', type: { kind: 'int' } })).toBe(2);
		expect(read({ actor, expression: 'actors', type: INTS })).toEqual([0, 1, 2]);
	});

	it('only its own score: the info is worked out for its actor', () => {
		const scored = { ...started(), context: { ...started().context, scores: [4, 7, 0] } };
		expect(read({ actor: agentAsActor({ sessionState: scored, actorIndex: 1 }), expression: 'info.myScore', type: { kind: 'int' } })).toBe(7);
	});

	it('neither the view nor the actions by name: they are not given to an agent', () => {
		expect(refusalOf('view')).toBe('Unknown variable: view');
		expect(refusalOf('available')).toBe('Unknown variable: available');
	});
});

describe('working out what the rules allow', () => {
	it('is done from the info, which is all the agent knows of the session', () => {
		// Six cards are in the deck, and at most three may be taken.
		expect(read({ expression: '[1, 2, 3].filter(n, n <= info.deckSize)', type: INTS })).toEqual([1, 2, 3]);
		const twoLeft = withCardsLeft({ sessionState: started(), count: 2 });
		expect(read({ actor: agentAsActor({ sessionState: twoLeft }), expression: '[1, 2, 3].filter(n, n <= info.deckSize)', type: INTS })).toEqual([1, 2]);
	});

	it('cannot be asked of the tomaton: nothing says whether an action is allowed', () => {
		expect(refusalOf('accepts_TAKE(2)')).toContain("found no matching overload for 'accepts_TAKE(int)'");
	});
});

describe('evaluatorOfAgent', () => {
	it("fails the tomaton when the info does not fit the tomaton's `infoSchema`: the tomaton gave it", () => {
		const { agent, state } = agentAsActor();
		const unfit: ActorState = { ...state, info: { isCurrentActor: true, deckSize: 6 } };
		expect(failureOf(evaluatorOfAgent({ agent, state: unfit }))).toEqual({ tomatonFailed: 'mainFunction.info', message: '"myScore" is missing from a value of type Info' });
	});

	it('makes evaluators that each read their own session: one is not changed by the other', () => {
		const tomaton = runnable();
		const full = agentAsActor({ tomaton });
		const twoLeft = agentAsActor({ tomaton, sessionState: withCardsLeft({ sessionState: started(tomaton), count: 2 }) });
		expect(read({ actor: full, expression: '3 <= info.deckSize', type: { kind: 'bool' } })).toBe(true);
		expect(read({ actor: twoLeft, expression: '3 <= info.deckSize', type: { kind: 'bool' } })).toBe(false);
		expect(read({ actor: full, expression: '3 <= info.deckSize', type: { kind: 'bool' } })).toBe(true);
	});
});
