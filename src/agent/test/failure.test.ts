/** The two ways an agent is at fault. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { TomatonFailed } from '../../engine/failure.ts';
import { InvalidAgent, AgentFailed, failAgent, toAgentFailed } from '../failure.ts';

describe('InvalidAgent', () => {
	it('holds the reasons a definition was refused, each with where it is', () => {
		const invalid = new InvalidAgent({ reasons: [{ path: 'mainFunction.states.done.action', message: 'must produce Pick, but produces int' }] });
		expect(invalid._tag).toBe('InvalidAgent');
		expect(invalid.reasons).toEqual([{ path: 'mainFunction.states.done.action', message: 'must produce Pick, but produces int' }]);
	});
});

describe('failAgent', () => {
	it('fails with `AgentFailed`, holding where the rule is written and what went wrong', () => {
		const failed = Effect.runSync(Effect.flip(failAgent({ path: 'mainFunction.states.start', message: 'no' })));
		expect(failed).toBeInstanceOf(AgentFailed);
		expect({ path: failed.path, message: failed.message }).toEqual({ path: 'mainFunction.states.start', message: 'no' });
	});
});

describe('toAgentFailed', () => {
	it('keeps the path and the message of what the engine reported, as a failure of the agent', () => {
		const failed = toAgentFailed(new TomatonFailed({ path: 'mainFunction.states.start.assigns.0.value', message: 'index out of bounds' }));
		expect(failed._tag).toBe('AgentFailed');
		expect({ path: failed.path, message: failed.message }).toEqual({ path: 'mainFunction.states.start.assigns.0.value', message: 'index out of bounds' });
	});
});
