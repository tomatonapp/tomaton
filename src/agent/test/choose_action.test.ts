/** Choosing the action an agent sends. */
import { describe, expect, it } from 'vitest';
import { seedRandom } from '../../cel/random.ts';
import { MAX_CONTEXT_BYTES } from '../../definitions/index.ts';
import { sendAction } from '../../engine/index.ts';
import type { SessionState } from '../../engine/session_state.ts';
import { IGNORING_RECORDER, frozen, runnable, started, withCardsLeft } from '../../engine/test/tomaton.ts';
import type { ValidTomaton } from '../../validator/valid_tomaton.ts';
import { chooseAgentAction } from '../choose_action.ts';
import type { ActorState } from '../actor_state.ts';
import { type Draft, failureOf, given, stateAt, validTaker } from './agent.ts';

const RANDOM = seedRandom([5]);

/**
 * What the small agent, after `change`, chooses to send as one actor, from
 * that actor's state in the session and the context it is given (its
 * initial context unless a test gives one). Actor 0 is the current actor in
 * a session just started.
 */
const choose = ({
	tomaton = runnable(),
	sessionState,
	actorIndex = 0,
	change = () => {},
	context,
}: { readonly tomaton?: ValidTomaton; readonly sessionState?: SessionState; readonly actorIndex?: number; readonly change?: (agent: Draft) => void; readonly context?: unknown } = {}) => {
	const agent = validTaker({ tomaton, change });
	const state = stateAt({ tomaton, sessionState: sessionState ?? started(tomaton), actorIndex });
	return chooseAgentAction({ agent, state, context: context ?? agent.definition.mainFunction.initialContext, random: RANDOM });
};

/** A session just started where only `count` cards are left in the deck. */
const cardsLeft = (count: number): SessionState => withCardsLeft({ sessionState: started(), count });

/** Changes the small agent so that the card count it takes is the first it may take the first time it is asked, and the last after that: what it sends depends on what its context kept. */
const takesLessOnceAsked = (agent: Draft) => {
	agent.mainFunction.states.take.assigns[0].value = 'context.asked == 1 ? context.counts[0] : context.counts[size(context.counts) - 1]';
};

/** A list of `count` whole numbers from 0, written as CEL. */
const rangeOf = (count: number): string => `[${Array.from({ length: count }, (_, index) => index).join(', ')}]`;

/** Changes the small agent so that its final state fills its context with 32 × 32 strings of 600 characters: within the limits of its type, and larger than a context may be. */
const fillsItsContext = (agent: Draft) => {
	const text = { type: 'string', maxLength: 600 };
	agent.mainFunction.contextSchema.properties.big = { type: 'array', maxItems: 32, items: { type: 'array', maxItems: 32, items: text } };
	agent.mainFunction.contextSchema.required.push('big');
	agent.mainFunction.initialContext.big = [];
	agent.mainFunction.states.done.assigns.push({ path: 'context.big', value: `${rangeOf(32)}.map(i, ${rangeOf(32)}.map(j, '${'x'.repeat(600)}'))` });
};

describe('chooseAgentAction', () => {
	it("gives the action its final state's `action` gives", () => {
		expect(given(choose()).action).toEqual({ count: 3 });
	});

	it("gives the tomaton's initial action as it is when the final state gives `initialAction`", () => {
		expect(given(choose({ change: (agent) => (agent.mainFunction.states.done.action = 'initialAction') })).action).toEqual({ count: 0 });
	});

	it('gives its action from the session as it is: with two cards left, it takes two', () => {
		expect(given(choose({ sessionState: cardsLeft(2) })).action).toEqual({ count: 2 });
	});

	it('gives an action the tomaton then applies', () => {
		const tomaton = runnable();
		const sessionState = started(tomaton);
		const { action } = given(choose({ tomaton, sessionState }));
		const context: Draft = given(sendAction({ tomaton, sessionState, actorIndex: 0, action, recorder: IGNORING_RECORDER })).sessionState.context;
		expect(context.hands[0]).toHaveLength(3);
	});

	it('changes nothing it is given', () => {
		const tomaton = runnable();
		const agent = validTaker({ tomaton });
		const state = frozen(stateAt({ tomaton, sessionState: started(tomaton), actorIndex: 0 }));
		const context = frozen(structuredClone(agent.definition.mainFunction.initialContext));
		expect(() => given(chooseAgentAction({ agent, state, context, random: RANDOM }))).not.toThrow();
	});

	it('gives the same action for the same state, context and random state', () => {
		const drawing = (agent: Draft) => (agent.mainFunction.states.take.assigns[0].value = 'shuffle(context.counts)[0]');
		expect(given(choose({ change: drawing }))).toEqual(given(choose({ change: drawing })));
	});

	it('is not stopped for an action against the rules: with two cards left it gives three, and the tomaton deals with it', () => {
		expect(given(choose({ sessionState: cardsLeft(2), change: (agent) => (agent.mainFunction.states.take.assigns[0].value = '3') })).action).toEqual({ count: 3 });
	});
});

describe('the context chooseAgentAction gives', () => {
	it('is the one its states left, as JSON', () => {
		expect(given(choose()).context).toEqual({ counts: [3, 2, 1], action: { count: 3 }, asked: 1, note: 'done' });
	});

	it('is where the next question starts: an agent given the context the last one left counts on from it', () => {
		const first = given(choose());
		expect(given(choose({ context: first.context })).context).toMatchObject({ asked: 2 });
	});

	it('lets an agent that counts the times it was asked give another action the second time', () => {
		const first = given(choose({ change: takesLessOnceAsked }));
		const second = given(choose({ change: takesLessOnceAsked, context: first.context }));
		expect([first.action, second.action]).toEqual([{ count: 3 }, { count: 1 }]);
	});

	it('is the same question after question when the agent is given its initial context each time', () => {
		expect(given(choose({ change: takesLessOnceAsked })).action).toEqual(given(choose({ change: takesLessOnceAsked })).action);
	});
});

describe('the random state chooseAgentAction gives', () => {
	it('is unchanged when the agent drew nothing', () => {
		expect(given(choose()).random).toEqual(RANDOM);
	});

	it("is never the session's: what an agent draws leaves the tomaton's own draws as they were", () => {
		const sessionState = started();
		given(choose({ sessionState, change: (agent) => (agent.mainFunction.states.take.assigns[0].value = 'shuffle(context.counts)[0]') }));
		expect(sessionState.random).toEqual(started().random);
	});
});

describe('chooseAgentAction asked for an actor who is not active', () => {
	it('fails the agent: it is asked only when its actor is active', () => {
		// Actor 0 is the current actor.
		expect(failureOf(choose({ actorIndex: 1 }))).toEqual({ agentFailed: '', message: 'actor 1 is not active now, so its agent is not to be asked' });
	});

	it('fails the agent once the session is over, where nobody is active', () => {
		const over: SessionState = { ...started(), state: 'over', result: [0, 0, 0] };
		expect(failureOf(choose({ sessionState: over }))).toEqual({ agentFailed: '', message: 'actor 0 is not active now, so its agent is not to be asked' });
	});
});

describe("chooseAgentAction fails as the agent's mistake, and gives no action", () => {
	it('when one of its states fails, with where it is written', () => {
		expect(failureOf(choose({ change: (agent) => (agent.mainFunction.states.take.assigns[0].value = 'context.counts[9]') })).agentFailed).toBe('mainFunction.states.take.assigns.0.value');
	});

	it('when the `action` of its final state fails', () => {
		const failsOnRead = (agent: Draft) => (agent.mainFunction.states.done.action = 'context.counts[9] > 0 ? context.action : initialAction');
		expect(failureOf(choose({ change: failsOnRead })).agentFailed).toBe('mainFunction.states.done.action');
	});

	it("when the action does not match the tomaton's `actionSchema`", () => {
		// A count is at most 3, which the type of the action says and CEL does not know.
		const failure = failureOf(choose({ change: (agent) => (agent.mainFunction.states.take.assigns[0].value = '7') }));
		expect(failure.agentFailed).toMatch(/^mainFunction\.states\.done\.action/);
		expect(failure.message).toMatch(/^does not fit the tomaton's "actionSchema": /);
	});

	it('when the context it is given does not fit its type', () => {
		expect(failureOf(choose({ context: { counts: [], asked: 0, note: '' } }))).toEqual({
			agentFailed: 'mainFunction.contextSchema',
			message: 'the context the agent kept does not fit its type: context.action: Missing key',
		});
	});

	it("when the context it is given has a field of another type, or outside its type's limits", () => {
		expect(failureOf(choose({ context: { counts: [], action: { count: 0 }, asked: 'many', note: '' } })).agentFailed).toBe('mainFunction.contextSchema');
		expect(failureOf(choose({ context: { counts: [], action: { count: 9 }, asked: 0, note: '' } })).agentFailed).toBe('mainFunction.contextSchema');
	});

	it("when its context is outside its type's limits once it reaches a final state, since the context is kept", () => {
		// `counts` holds at most three numbers.
		const failure = failureOf(choose({ change: (agent) => (agent.mainFunction.states.start.assigns[2].value = '[3, 2, 1, 0]') }));
		expect(failure.agentFailed).toBe('mainFunction.states.done');
		expect(failure.message).toMatch(/^the context no longer fits its type when the agent has its action: /);
	});

	it(`when its context takes more than ${MAX_CONTEXT_BYTES} bytes once it reaches a final state`, () => {
		expect(failureOf(choose({ change: fillsItsContext }))).toEqual({
			agentFailed: 'mainFunction.states.done',
			message: `the context may take at most ${MAX_CONTEXT_BYTES} bytes as JSON when the agent has its action, and it takes more`,
		});
	});
});

describe('chooseAgentAction works from the state it is given', () => {
	const tomaton = runnable();
	const agent = validTaker({ tomaton });
	const { initialContext } = agent.definition.mainFunction;
	const stateOfFirst = (): ActorState => stateAt({ tomaton, sessionState: started(tomaton), actorIndex: 0 });

	it('alone: the info and whether it is active are all it reads', () => {
		// An actor told the deck is empty takes nothing, and passes.
		const emptyDeck: ActorState = { ...stateOfFirst(), info: { ...(stateOfFirst().info as Draft), deckSize: 0 } };
		expect(given(chooseAgentAction({ agent, state: emptyDeck, context: initialContext, random: RANDOM })).action).toEqual({ count: 0 });
	});

	it('fails the agent for a state that says the actor is not active', () => {
		expect(failureOf(chooseAgentAction({ agent, state: { ...stateOfFirst(), isActive: false }, context: initialContext, random: RANDOM })).agentFailed).toBe('');
	});

	it("fails the tomaton when the info does not fit the tomaton's `infoSchema`: the tomaton gave it", () => {
		const unfit: ActorState = { ...stateOfFirst(), info: { isCurrentActor: true, deckSize: 6 } };
		expect(failureOf(chooseAgentAction({ agent, state: unfit, context: initialContext, random: RANDOM })).tomatonFailed).toBe('mainFunction.info');
	});
});
