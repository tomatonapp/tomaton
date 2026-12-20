/** An agent as an actor: it is shown its state, and gives the action it sends. */
import { Effect, Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { seedRandom } from '../../cel/random.ts';
import { runnable, started as startedSession } from '../../engine/test/tomaton.ts';
import type { ActorState } from '../../agent/actor_state.ts';
import { type Draft, stateAt } from '../../agent/test/agent.ts';
import type { ValidTomaton } from '../../validator/valid_tomaton.ts';
import { AgentActor, ActorFailed, StoredAgentActor } from '../agent_actor.ts';
import { PASS, agentActor, take } from './actors.ts';

const tomaton = runnable();
/** The state of one actor in a session of the small tomaton just started, where actor 0 is active. */
const stateOf = ({ actorIndex, of = tomaton }: { readonly actorIndex: number; readonly of?: ValidTomaton }): ActorState => stateAt({ tomaton: of, sessionState: startedSession(of), actorIndex });
const drawing = (agent: Draft) => (agent.mainFunction.states.take.assigns[0].value = 'shuffle(context.counts)[0]');
const broken = (agent: Draft) => (agent.mainFunction.states.take.assigns[0].value = 'context.counts[9]');
/** Takes three cards the first time it is asked and one every time after: only a context kept from one question to the next tells the two apart. */
const remembering = (agent: Draft) => (agent.mainFunction.states.take.assigns[0].value = 'context.asked == 1 ? 3 : 1');

describe('ActorFailed', () => {
	it('says which actor, where in an agent, and what went wrong', () => {
		const failed = new ActorFailed({ actorIndex: 2, path: 'mainFunction.states.pick', message: 'no' });
		expect(failed._tag).toBe('ActorFailed');
		expect({ actorIndex: failed.actorIndex, path: failed.path, message: failed.message }).toEqual({ actorIndex: 2, path: 'mainFunction.states.pick', message: 'no' });
	});
});

describe('AgentActor', () => {
	it('keeps the agent it runs, and with it the tomaton that agent was read for', () => {
		const actor = agentActor({ tomaton });
		expect(actor.agent.definition.schemaVersion).toBe(1);
		expect(actor.agent.tomaton).toBe(tomaton);
	});
});

describe('chooseAction', () => {
	it('gives the action its agent works out for the state it is shown: the one the final state it reaches gives', () => {
		expect(Effect.runSync(agentActor({ tomaton }).chooseAction(stateOf({ actorIndex: 0 })))).toEqual(take(3));
	});

	it("gives the tomaton's initial action when its agent's final state gives that", () => {
		const passing = agentActor({ tomaton, change: (agent) => (agent.mainFunction.states.done.action = 'initialAction') });
		expect(Effect.runSync(passing.chooseAction(stateOf({ actorIndex: 0 })))).toEqual(PASS);
	});

	it("fails as that actor when the action its agent gives does not fit the tomaton's action", () => {
		const greedy = agentActor({ tomaton, change: (agent) => (agent.mainFunction.states.take.assigns[0].value = '9') });
		const failed = Effect.runSync(Effect.flip(greedy.chooseAction(stateOf({ actorIndex: 0 }))));
		expect(failed._tag === 'ActorFailed' && [failed.actorIndex, failed.path]).toEqual([0, 'mainFunction.states.done.action.count']);
	});

	it('fails as that actor when it is shown a state where it is not active: it is asked only when it is active', () => {
		const failed = Effect.runSync(Effect.flip(agentActor({ tomaton }).chooseAction(stateOf({ actorIndex: 1 }))));
		expect(failed).toEqual(new ActorFailed({ actorIndex: 1, path: '', message: 'actor 1 is not active now, so its agent is not to be asked' }));
	});

	it('gives the same action again for the same state, when its agent draws nothing and reads nothing it kept', () => {
		const actor = agentActor({ tomaton });
		const actions = [1, 2].map(() => Effect.runSync(actor.chooseAction(stateOf({ actorIndex: 0 }))));
		expect(actions).toEqual([take(3), take(3)]);
	});

	it('does nothing until its Effect is run', () => {
		const actor = agentActor({ tomaton, seed: [4], change: drawing });
		const making = actor.chooseAction(stateOf({ actorIndex: 0 }));
		expect(actor.random).toEqual(seedRandom([4]));
		Effect.runSync(making);
		expect(actor.random).not.toEqual(seedRandom([4]));
	});
});

describe('the context of an agent actor', () => {
	it("starts as its agent's initial context", () => {
		expect(agentActor({ tomaton }).context).toEqual({ counts: [], action: { count: 0 }, asked: 0, note: '' });
	});

	it('is kept from one question to the next: the agent counts the times it was asked', () => {
		const actor = agentActor({ tomaton });
		const asked = [1, 2, 3].map(() => {
			Effect.runSync(actor.chooseAction(stateOf({ actorIndex: 0 })));
			return (actor.context as Draft).asked;
		});
		expect(asked).toEqual([1, 2, 3]);
	});

	it('is as the agent left it when it reached its final state', () => {
		const actor = agentActor({ tomaton });
		Effect.runSync(actor.chooseAction(stateOf({ actorIndex: 0 })));
		expect(actor.context).toEqual({ counts: [3, 2, 1], action: { count: 3 }, asked: 1, note: 'done' });
	});

	it('lets an agent give a different action for the same state the second time it is asked', () => {
		const actor = agentActor({ tomaton, change: remembering });
		const actions = [1, 2].map(() => Effect.runSync(actor.chooseAction(stateOf({ actorIndex: 0 }))));
		expect(actions).toEqual([take(3), take(1)]);
	});

	it('is its own for each agent actor, also when two run the same agent', () => {
		const [asked, notAsked] = [agentActor({ tomaton }), agentActor({ tomaton })];
		Effect.runSync(asked.chooseAction(stateOf({ actorIndex: 0 })));
		expect([(asked.context as Draft).asked, (notAsked.context as Draft).asked]).toEqual([1, 0]);
	});
});

describe('the random state of an agent actor', () => {
	it('starts as its seed gives it', () => {
		expect(agentActor({ tomaton, seed: [4] }).random).toEqual(seedRandom([4]));
	});

	it('is kept after what its agent drew, and left alone when the agent drew nothing', () => {
		const [still, drew] = [agentActor({ tomaton, seed: [4] }), agentActor({ tomaton, seed: [4], change: drawing })];
		Effect.runSync(still.chooseAction(stateOf({ actorIndex: 0 })));
		Effect.runSync(drew.chooseAction(stateOf({ actorIndex: 0 })));
		expect(still.random).toEqual(seedRandom([4]));
		expect(drew.random).not.toEqual(seedRandom([4]));
	});

	/** What one agent actor sends when it is shown the same state eight times in a row. */
	const actionsOf = (seed: number): ReadonlyArray<string> => {
		const actor = agentActor({ tomaton, seed: [seed], change: drawing });
		return [1, 2, 3, 4, 5, 6, 7, 8].map(() => JSON.stringify(Effect.runSync(actor.chooseAction(stateOf({ actorIndex: 0 })))));
	};

	it('is drawn on from where it was left: the second action is not the first drawn again', () => {
		expect(new Set(actionsOf(1)).size).toBeGreaterThan(1);
	});

	it('gives the same actions from the same seed, and others from another', () => {
		expect(actionsOf(1)).toEqual(actionsOf(1));
		expect(actionsOf(1)).not.toEqual(actionsOf(2));
	});
});

describe('when its agent fails', () => {
	it("it fails as that actor when the agent's own rules fail, with where in the agent", () => {
		const failed = Effect.runSync(Effect.flip(agentActor({ tomaton, change: broken }).chooseAction(stateOf({ actorIndex: 0 }))));
		expect(failed._tag).toBe('ActorFailed');
		expect(failed._tag === 'ActorFailed' && [failed.actorIndex, failed.path]).toEqual([0, 'mainFunction.states.take.assigns.0.value']);
	});

	it('it fails as the tomaton when the info it is shown is not one the tomaton could have given', () => {
		const state = { ...stateOf({ actorIndex: 0 }), info: { deckSize: 'six' } };
		const failed = Effect.runSync(Effect.flip(agentActor({ tomaton }).chooseAction(state)));
		expect(failed._tag).toBe('TomatonFailed');
		expect(failed._tag === 'TomatonFailed' && failed.path).toBe('mainFunction.info');
	});

	it('it keeps the random state it had', () => {
		const actor = agentActor({ tomaton, seed: [4], change: broken });
		Effect.runSync(Effect.flip(actor.chooseAction(stateOf({ actorIndex: 0 }))));
		expect(actor.random).toEqual(seedRandom([4]));
	});

	it('it keeps the context it had', () => {
		const actor = agentActor({ tomaton, change: broken });
		Effect.runSync(Effect.flip(actor.chooseAction(stateOf({ actorIndex: 0 }))));
		expect(actor.context).toEqual({ counts: [], action: { count: 0 }, asked: 0, note: '' });
	});
});

describe('stored', () => {
	it("is the agent's context as its last question left it, and the random state it draws from next", () => {
		const actor = agentActor({ tomaton, seed: [4], change: drawing });
		Effect.runSync(actor.chooseAction(stateOf({ actorIndex: 0 })));
		expect(actor.stored).toEqual({ context: actor.context, random: actor.random });
	});

	it('is plain JSON that its schema reads back as it was', () => {
		const actor = agentActor({ tomaton, seed: [4] });
		Effect.runSync(actor.chooseAction(stateOf({ actorIndex: 0 })));
		expect(Schema.decodeUnknownSync(StoredAgentActor)(JSON.parse(JSON.stringify(actor.stored)))).toEqual(actor.stored);
	});

	it('has a context: one stored without it is not a stored agent actor', () => {
		const { random } = agentActor({ tomaton }).stored;
		expect(Schema.is(StoredAgentActor)({ random })).toBe(false);
	});
});

describe('AgentActor.resume', () => {
	it('gives an actor whose `stored` is the one it was resumed from, running the agent it was given', () => {
		const actor = agentActor({ tomaton, seed: [4], change: drawing });
		const resumed = AgentActor.resume({ agent: actor.agent, stored: actor.stored });
		expect(resumed.stored).toEqual(actor.stored);
		expect(resumed.agent).toBe(actor.agent);
	});

	it('draws on from where the stored actor was left, not from the stored random state as a seed', () => {
		const actor = agentActor({ tomaton, seed: [4], change: drawing });
		Effect.runSync(actor.chooseAction(stateOf({ actorIndex: 0 })));
		const resumed = AgentActor.resume({ agent: actor.agent, stored: actor.stored });
		const choices = [1, 2, 3, 4, 5, 6].map(() => [Effect.runSync(actor.chooseAction(stateOf({ actorIndex: 0 }))), Effect.runSync(resumed.chooseAction(stateOf({ actorIndex: 0 })))]);
		expect(choices.map(([left]) => left)).toEqual(choices.map(([, right]) => right));
		expect(resumed.random).toEqual(actor.random);
	});

	it('goes on from the context it kept, not from the initial context', () => {
		const actor = agentActor({ tomaton, change: remembering });
		Effect.runSync(actor.chooseAction(stateOf({ actorIndex: 0 })));
		const resumed = AgentActor.resume({ agent: actor.agent, stored: Schema.decodeUnknownSync(StoredAgentActor)(JSON.parse(JSON.stringify(actor.stored))) });
		expect(resumed.context).toEqual(actor.context);
		expect(Effect.runSync(resumed.chooseAction(stateOf({ actorIndex: 0 })))).toEqual(take(1));
	});

	it('fails as that actor, when it is next asked, with a stored context that does not fit its agent', () => {
		const actor = agentActor({ tomaton });
		const resumed = AgentActor.resume({ agent: actor.agent, stored: { ...actor.stored, context: { asked: 'never' } } });
		const failed = Effect.runSync(Effect.flip(resumed.chooseAction(stateOf({ actorIndex: 0 }))));
		expect(failed._tag === 'ActorFailed' && [failed.actorIndex, failed.path]).toEqual([0, 'mainFunction.contextSchema']);
	});
});
