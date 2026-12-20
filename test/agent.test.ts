/**
 * A whole agent, read against its tomaton and taking part in a session
 * proceeded in memory as whoever keeps a session proceeds it:
 * `odd-word.agent.json`, the agent for `odd-word.json`.
 */
import { Ajv2020 } from 'ajv/dist/2020.js';
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import oddWordAgentJson from './odd-word.agent.json';
import { type TomatonRunner, type SessionRecord, type AgentActor, type ActorAction, actorActionsOf, readTomaton, readAgent, seedsOf, sendAction, startSession, type ViewRecorder } from '../src/index.ts';
import { proceededInMemory } from '../src/session/test/actors.ts';
import { specFiles } from '../src/spec/generate.ts';
import { type Draft, changed, oddWord } from './helpers.ts';

/** A recorder that keeps nothing, for a session whose views a test does not read. */
const IGNORING_RECORDER: ViewRecorder = { recordViews: () => undefined };

const tomaton = Effect.runSync(readTomaton(oddWord()));
const agentJson = (): Draft => structuredClone(oddWordAgentJson);
const changedAgent = (change: (agent: Draft) => void): Draft => {
	const agent = agentJson();
	change(agent);
	return agent;
};

/** Why an agent is invalid for Odd Word, one `path: message` line each. Empty when it is valid. */
const reasonLines = (input: unknown): ReadonlyArray<string> =>
	Effect.runSync(readAgent({ tomaton, input }).pipe(Effect.match({ onSuccess: () => [], onFailure: (invalid) => invalid.reasons.map((reason) => `${reason.path}: ${reason.message}`) })));

/** A session as far as agents took it: its runner, its record, the actions its record says the tomaton applied, and its agent actors, each with the context it kept. */
interface ProceededSession {
	readonly runner: TomatonRunner;
	readonly record: SessionRecord;
	readonly actorActions: ReadonlyArray<ActorAction>;
	readonly agentActors: ReadonlyArray<AgentActor | undefined>;
}

interface SessionAmongAgents {
	readonly actorCount: number;
	readonly seed: number;
	readonly input?: unknown;
}

/** Odd Word with the agent in every actor, proceeded in memory as far as agents take it, which is to its end. */
const proceededAmongAgents = ({ actorCount, seed, input = agentJson() }: SessionAmongAgents): ProceededSession => {
	const agent = Effect.runSync(readAgent({ tomaton, input }));
	const { sequencer, recorder, agentActors } = proceededInMemory({ tomaton, agents: Array.from({ length: actorCount }, () => agent), seeds: seedsOf({ seed, actorCount }) });
	return { runner: sequencer.runner, record: recorder.record, actorActions: actorActionsOf(recorder.record), agentActors };
};
const contextOf = (runner: TomatonRunner): Draft => runner.stored.context;
const states = (agent: Draft): Draft => agent.mainFunction.states;

describe('the example agent', () => {
	it('is valid for Odd Word', () => {
		expect(reasonLines(agentJson())).toEqual([]);
	});

	it('matches the generated agent spec', () => {
		const generated = Effect.runSync(specFiles);
		const ajv = new Ajv2020({ strict: false, allErrors: true });
		ajv.addFormat('cel', () => true);
		ajv.addSchema(JSON.parse(generated['type.schema.json'] ?? ''));
		const matchesSpec = ajv.compile(JSON.parse(generated['agent.schema.json'] ?? ''));
		expect(matchesSpec(agentJson())).toBe(true);
		expect(matchesSpec(changedAgent((agent) => (agent.mainFunction.states.start.type = 'wait')))).toBe(false);
	});
});

describe('one mistake at a time', () => {
	it.each<readonly [string, (agent: Draft) => void, ReadonlyArray<string>]>([
		['a version of the format other than 1', (agent) => (agent.schemaVersion = 2), ['schemaVersion: Expected 1']],
		['its states at the top, as the format before had them', (agent) => (agent.states = agent.mainFunction.states), ['states: unknown key']],
		['an init function, which an agent does not have', (agent) => (agent.initFunction = { states: { start: { type: 'final', action: 'initialAction' } } }), ['initFunction: unknown key']],
		['a name of the action apart from the action, as the format before had', (agent) => (agent.getEventName = "'READY'"), ['getEventName: unknown key']],
		['a state that waits', (agent) => (states(agent).done = { type: 'wait', activeActors: 'actors' }), ['mainFunction.states.done.type: "type" must be one of "transient", "final"']],
		['no final state', (agent) => (states(agent).done = { type: 'transient', next: [{ target: 'done' }] }), ['mainFunction.states: there must be a state with "type": "final": an agent has its action only when it reaches one']],
		['a final state that gives no action', (agent) => delete states(agent).done.action, ['mainFunction.states.done.action: Missing key']],
		['a final state that gives something other than an action', (agent) => (states(agent).done.action = 'context.action.target'), ['mainFunction.states.done.action: must produce OddWordAction, but produces int']],
		['a transition to a state that is not there', (agent) => (states(agent).start.next[1].target = 'finished'), ['mainFunction.states.start.next.1.target: there is no state named "finished"']],
		["reading the tomaton's hidden data", (agent) => (states(agent).chooseTarget.assigns[1].value = 'context.odd'), ['mainFunction.states.chooseTarget.assigns.1.value: No such key: odd']],
		['reading the view, which an agent is not given', (agent) => (states(agent).start.next[0].guard = "view.myWord != ''"), ['mainFunction.states.start.next.0.guard: Unknown variable: view']],
		['reading a field the info does not have', (agent) => (states(agent).start.next[0].guard = 'info.odd >= 0'), ['mainFunction.states.start.next.0.guard: No such key: odd']],
		['asking which actions are available, which an agent is no longer told', (agent) => (states(agent).start.next[0].guard = "'CAST_VOTE' in available"), ['mainFunction.states.start.next.0.guard: Unknown variable: available']],
		['writing a field the action does not have', (agent) => (states(agent).chooseTarget.assigns[1].path = 'context.action.actor'), ['mainFunction.states.chooseTarget.assigns.1.path: No such key: actor']],
		['a type the tomaton does not have', (agent) => (agent.mainFunction.contextSchema.properties.targets.items = { $ref: '#/$defs/Seat' }), ['mainFunction.contextSchema.properties.targets.items.$ref: "$ref" must point to an entry of "$defs", written as "#/$defs/Name"']],
		['initial context that does not fit its type', (agent) => (agent.mainFunction.initialContext.action.target = 8), ['mainFunction.initialContext.action.target: Expected a value less than or equal to 7']],
	])('%s is refused', (_label, change, expected) => {
		expect(reasonLines(changedAgent(change))).toEqual(expected);
	});

	it("is read against the tomaton it is given: the same agent is refused for a tomaton whose action names its field something else, since the action in its initial context no longer fits", () => {
		const renamed = Effect.runSync(
			readTomaton(
				changed((draft) => {
					draft.$defs.OddWordAction.required = ['actor'];
					draft.$defs.OddWordAction.properties = { actor: draft.$defs.OddWordAction.properties.target };
					draft.initialAction = { actor: -1 };
					draft.mainFunction.states.vote.assigns[0].value = 'action.actor in actors && action.actor != actorIndex ? action.actor : -2';
				}),
			),
		);
		const reasons = Effect.runSync(readAgent({ tomaton: renamed, input: agentJson() }).pipe(Effect.match({ onSuccess: () => [], onFailure: (invalid) => invalid.reasons })));
		expect(reasons.map((reason) => reason.path)).toEqual(['mainFunction.initialContext.action.target', 'mainFunction.initialContext.action.actor']);
	});
});

describe('Odd Word among agents alone', () => {
	it.each([3, 4, 8])('is taken to the end by %d of them', (actorCount) => {
		const { runner } = proceededAmongAgents({ actorCount, seed: 1 });
		expect(runner.isOver).toBe(true);
		expect(runner.stored.state).toBe('reveal');
		expect(runner.stored.result).toHaveLength(actorCount);
	});

	it('has everyone ready first, with the initial action, then everyone vote: two actions from each actor', () => {
		const { actorActions } = proceededAmongAgents({ actorCount: 4, seed: 1 });
		expect(actorActions.map((actorAction) => (actorAction.action.target === -1 ? 'ready' : 'vote'))).toEqual(['ready', 'ready', 'ready', 'ready', 'vote', 'vote', 'vote', 'vote']);
		// The sequencer waits for all four before it applies any, so each scene is every actor once, in a drawn order.
		expect(actorActions.slice(0, 4).map((actorAction) => actorAction.actorIndex).sort()).toEqual([0, 1, 2, 3]);
		expect(actorActions.slice(4).map((actorAction) => actorAction.actorIndex).sort()).toEqual([0, 1, 2, 3]);
	});

	it('applies the actions of one scene in an order that is drawn, not actor order every time', () => {
		const orders = [1, 2, 3, 4, 5, 6].map((seed) => proceededAmongAgents({ actorCount: 4, seed }).actorActions.slice(0, 4).map((actorAction) => actorAction.actorIndex).join(''));
		expect(new Set(orders).size).toBeGreaterThan(1);
	});

	it('never votes for itself: it knows the rules, and works out whom it may vote for', () => {
		for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
			const votes: ReadonlyArray<number> = contextOf(proceededAmongAgents({ actorCount: 5, seed }).runner).votes;
			expect(votes.every((target, voter) => target !== voter && target >= 0 && target < 5)).toBe(true);
		}
	});

	it('votes differently from one seed to another: its choice is drawn', () => {
		const votesOf = (seed: number): string => JSON.stringify(contextOf(proceededAmongAgents({ actorCount: 6, seed }).runner).votes);
		expect(new Set([1, 2, 3, 4, 5].map(votesOf)).size).toBeGreaterThan(1);
	});

	it('gives the same session again from the same seeds', () => {
		expect(proceededAmongAgents({ actorCount: 5, seed: 3 }).actorActions).toEqual(proceededAmongAgents({ actorCount: 5, seed: 3 }).actorActions);
	});

	it('is given again by its seed and the actions of its record, without any agent', () => {
		const { runner, actorActions } = proceededAmongAgents({ actorCount: 4, seed: 2 });
		const appliedAgain = Effect.runSync(
			Effect.gen(function* () {
				let { sessionState } = yield* startSession({ tomaton, actorCount: 4, seed: [2], recorder: IGNORING_RECORDER });
				for (const { actorIndex, action } of actorActions) {
					({ sessionState } = yield* sendAction({ tomaton, sessionState, actorIndex, action, recorder: IGNORING_RECORDER }));
				}
				return sessionState;
			}),
		);
		expect(appliedAgain).toEqual(runner.stored);
	});

	it("leaves the tomaton's own draws as they are: the odd one is the one the session's seed gives, whatever the agents drew", () => {
		const drawnByTomaton: Draft = Effect.runSync(startSession({ tomaton, actorCount: 4, seed: [5], recorder: IGNORING_RECORDER })).sessionState.context;
		expect(contextOf(proceededAmongAgents({ actorCount: 4, seed: 5 }).runner).odd).toBe(drawnByTomaton.odd);
	});

	it('gives each agent a random sequence of its own: they do not all vote alike', () => {
		const votes: ReadonlyArray<number> = contextOf(proceededAmongAgents({ actorCount: 8, seed: 1 }).runner).votes;
		expect(new Set(votes).size).toBeGreaterThan(1);
	});

	it('keeps each agent its context from one question to the next, stored with its actor: it holds the action it sent last', () => {
		const { runner, agentActors } = proceededAmongAgents({ actorCount: 4, seed: 1 });
		const votes: ReadonlyArray<number> = contextOf(runner).votes;
		expect(agentActors.map((actor) => (actor?.stored.context as Draft).action)).toEqual(votes.map((target) => ({ target })));
	});
});

describe('an agent whose action does not fit the type of the action', () => {
	it('fails the session as its actor, and nothing is sent: the shape of an action is checked before it is sent', () => {
		// It votes for actor 9, which the action's type does not allow.
		const outOfRange = changedAgent((agent) => (states(agent).chooseTarget.assigns[1].value = '9'));
		const { record, actorActions } = proceededAmongAgents({ actorCount: 3, seed: 1, input: outOfRange });
		expect(actorActions.filter(({ action }) => action.target !== -1)).toEqual([]);
		expect(record.at(-1)).toMatchObject({
			type: 'failed',
			failure: { type: 'actor', actorIndex: 0, path: 'mainFunction.states.done.action.target', message: `does not fit the tomaton's "actionSchema": Expected a value less than or equal to 7` },
		});
	});
});
