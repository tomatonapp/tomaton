/** Reading an agent definition against the tomaton it is for: the steps, in order. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { MAX_AGENT_BYTES } from '../../definitions/agent.ts';
import { type Draft as TomatonDraft, runnable } from '../../engine/test/tomaton.ts';
import { InvalidAgent } from '../failure.ts';
import { readAgent } from '../read.ts';
import { changedTaker, reasonsAfter, taker } from './agent.ts';

const tomaton = runnable();

/** Changes the small tomaton so that its action is declared inline, a type of its own named `Action`, and not the `Pick` of its `$defs`. */
const declareActionInline = (draft: TomatonDraft) => {
	draft.actionSchema = draft.$defs.Pick;
};

describe('readAgent', () => {
	it('gives the agent as it is asked: typed, with the tomaton and its CEL definition', () => {
		const agent = Effect.runSync(readAgent({ tomaton, input: taker() }));
		expect(agent.definition.schemaVersion).toBe(1);
		expect(agent.tomaton).toBe(tomaton);
		expect(Object.keys(agent.celDefinition.variables)).toEqual(['context', 'info', 'initialAction', 'actorIndex', 'actors']);
	});

	it('does not change what it is given', () => {
		const input = taker();
		const before = structuredClone(input);
		Effect.runSync(readAgent({ tomaton, input }));
		expect(input).toEqual(before);
	});

	it("fails with `InvalidAgent`, and never with the tomaton's own `InvalidTomaton`", () => {
		const failed = Effect.runSync(Effect.flip(readAgent({ tomaton, input: {} })));
		expect(failed).toBeInstanceOf(InvalidAgent);
		expect(failed._tag).toBe('InvalidAgent');
	});

	it('says everything wrong with the shape at once', () => {
		expect(
			reasonsAfter({
				change: (agent) => {
					delete agent.mainFunction;
					agent.extra = 1;
					agent.schemaVersion = 2;
				},
			}),
		).toEqual(['extra: unknown key', 'schemaVersion: Expected 1', 'mainFunction: Missing key']);
	});

	it('refuses a final state without `action`: an agent always gives one', () => {
		expect(reasonsAfter({ change: (agent) => delete agent.mainFunction.states.done.action })).toEqual(['mainFunction.states.done.action: Missing key']);
	});

	it.each<readonly [string, (agent: any) => void, string]>([
		['the shape', (agent) => (agent.mainFunction.states.start.type = 'wait'), 'mainFunction.states.start.type: "type" must be one of "transient", "final"'],
		[
			'the types',
			(agent) => (agent.mainFunction.contextSchema.properties.asked = { $ref: '#/$defs/Nope' }),
			'mainFunction.contextSchema.properties.asked.$ref: "$ref" must point to an entry of "$defs", written as "#/$defs/Name"',
		],
		['the rules', (agent) => (agent.mainFunction.states.done.action = '1'), 'mainFunction.states.done.action: must produce Pick, but produces int'],
	])('stops at %s when that is where the first mistake is', (_label, change, expected) => {
		expect(reasonsAfter({ change })).toEqual([expected]);
	});

	it('checks the shape before the types, and the types before the rules', () => {
		const everythingWrong = (agent: any) => {
			agent.mainFunction.contextSchema.properties.asked = { $ref: '#/$defs/Nope' };
			agent.mainFunction.states.done.action = '1';
		};
		expect(reasonsAfter({ change: everythingWrong })).toEqual(['mainFunction.contextSchema.properties.asked.$ref: "$ref" must point to an entry of "$defs", written as "#/$defs/Name"']);
	});

	it('refuses a definition nested too deeply, before reading it', () => {
		let deep: unknown = 1;
		for (let level = 0; level < 70; level++) {
			deep = { inner: deep };
		}
		expect(reasonsAfter({ change: (agent) => (agent.mainFunction.initialContext.deep = deep) })).toEqual([': a definition may be nested at most 64 levels deep']);
	});

	it('refuses a definition too large to store', () => {
		const reasons = reasonsAfter({ change: (agent) => (agent.name = 'x'.repeat(MAX_AGENT_BYTES)) });
		expect(reasons).toHaveLength(1);
		expect(reasons[0]).toMatch(/^: an agent definition may take at most 1048576 bytes as JSON without whitespace, and this one takes \d+$/);
	});

	it('reads the same agent differently for another tomaton: it is checked against the tomaton it is given', () => {
		// The agent's context holds a `Pick`, which is no longer the type of the action, so the initial action no longer goes into it.
		expect(reasonsAfter({ tomaton: runnable(declareActionInline), change: () => {} })).toEqual(['mainFunction.states.start.assigns.0.value: must produce Pick, but produces Action']);
		expect(Effect.runSync(readAgent({ tomaton, input: changedTaker() })).definition.schemaVersion).toBe(1);
	});
});
