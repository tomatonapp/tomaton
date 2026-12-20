/** The two ways the engine says no. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { CelError } from '../../cel/error.ts';
import { TomatonFailed, REFUSAL_REASONS, Refused, failTomaton, refuse, toTomatonFailed } from '../failure.ts';

describe('refuse', () => {
	it('fails with a `Refused` that holds the reason and the message', () => {
		const refused = Effect.runSync(Effect.flip(refuse({ reason: 'session_over', message: 'the session is over' })));
		expect(refused).toBeInstanceOf(Refused);
		expect(refused._tag).toBe('Refused');
		expect({ reason: refused.reason, message: refused.message }).toEqual({ reason: 'session_over', message: 'the session is over' });
	});

	it('stops what comes after it', () => {
		const reached: Array<string> = [];
		const program = Effect.gen(function* () {
			reached.push('before');
			yield* refuse({ reason: 'not_an_actor', message: 'no' });
			reached.push('after');
		});
		expect(Effect.runSync(Effect.flip(program)).reason).toBe('not_an_actor');
		expect(reached).toEqual(['before']);
	});
});

describe('failTomaton', () => {
	it('fails with a `TomatonFailed` that holds where the rule is written and what went wrong', () => {
		const failed = Effect.runSync(Effect.flip(failTomaton({ path: 'mainFunction.result', message: 'division by zero' })));
		expect(failed).toBeInstanceOf(TomatonFailed);
		expect(failed._tag).toBe('TomatonFailed');
		expect({ path: failed.path, message: failed.message }).toEqual({ path: 'mainFunction.result', message: 'division by zero' });
	});
});

describe('the two can be told apart', () => {
	const either = (broken: boolean): Effect.Effect<never, Refused | TomatonFailed> => (broken ? failTomaton({ path: 'here', message: 'broke' }) : refuse({ reason: 'not_active', message: 'not now' }));
	const handled = (broken: boolean): string =>
		Effect.runSync(
			either(broken).pipe(
				Effect.catchTags({
					Refused: (refused) => Effect.succeed(`tell the actor: ${refused.message}`),
					TomatonFailed: (failed) => Effect.succeed(`tell the author: ${failed.path}: ${failed.message}`),
				}),
			),
		);

	it('by their tag, so a caller can answer an actor one way and report a broken tomaton another', () => {
		expect(handled(false)).toBe('tell the actor: not now');
		expect(handled(true)).toBe('tell the author: here: broke');
	});
});

describe('the reasons something is refused', () => {
	it('are these', () => {
		expect([...REFUSAL_REASONS]).toEqual(['actor_count', 'session_state', 'session_over', 'not_an_actor', 'not_active', 'invalid_action']);
	});
});

describe('toTomatonFailed', () => {
	it('turns what CEL said into a failure of the tomaton at a path', () => {
		const failed = toTomatonFailed('mainFunction.states.start.next.0.guard')(new CelError({ message: 'No such key: index out of bounds, index 5 >= size 2' }));
		expect(failed).toBeInstanceOf(TomatonFailed);
		expect({ path: failed.path, message: failed.message }).toEqual({ path: 'mainFunction.states.start.next.0.guard', message: 'No such key: index out of bounds, index 5 >= size 2' });
	});
});
