/** A tomaton action: the one action of a tomaton as it is sent, read as the tomaton's `actionSchema`. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { fromCel } from '../../cel/convert.ts';
import { evaluate } from '../expressions.ts';
import { type TomatonAction, evaluatorOfAction, readAction } from '../tomaton_action.ts';
import { toRunningState } from '../session_state.ts';
import { failureOf, given, runnable, started, take } from './tomaton.ts';

const tomaton = runnable();
const running = given(toRunningState({ tomaton, sessionState: started(tomaton) }));

describe('readAction', () => {
	it("gives the action in CEL's form, as the tomaton's action type", () => {
		const read = given(readAction({ tomaton, action: take(2) }));
		expect(Effect.runSync(fromCel({ value: read, type: tomaton.types.actionType }))).toEqual({ count: 2 });
	});

	it.each<readonly [string, TomatonAction, string]>([
		['a field of the wrong type', { count: 'two' }, 'action.count: Expected number'],
		['a field outside the limits of its type', take(4), 'action.count: Expected a value less than or equal to 3'],
		['a field its type does not have', { count: 1, extra: 1 }, 'action.extra: unknown key'],
		['a field missing', {}, 'action.count: Missing key'],
	])('refuses %s', (_label, action, message) => {
		const failure = failureOf(readAction({ tomaton, action }));
		expect(failure.refused).toBe('invalid_action');
		expect(failure.message).toContain(message);
	});

	it('refuses what is not an object at all', () => {
		expect(failureOf(readAction({ tomaton, action: 3 as unknown as TomatonAction })).refused).toBe('invalid_action');
	});
});

describe('evaluatorOfAction', () => {
	const evaluator = (action: TomatonAction, actorIndex = 1) => evaluatorOfAction({ tomaton, running, actorIndex, action });
	const read = ({ action, expression }: { readonly action: TomatonAction; readonly expression: string }) =>
		given(evaluate({ evaluator: given(evaluator(action)), context: running.context, expression, path: 'test' }));

	it("gives the main function's CEL definition, the one its states were checked in", () => {
		expect(given(evaluator(take(2))).celDefinition).toBe(tomaton.celDefinitions.main);
	});

	it('gives who sent the action, what was sent, and the actors', () => {
		expect(read({ action: take(2), expression: 'action.count' })).toBe(2n);
		expect(read({ action: take(2), expression: 'actorIndex' })).toBe(1n);
		expect(read({ action: take(2), expression: 'actors' })).toEqual([0n, 1n, 2n]);
	});

	it('reads any action that fits the type: whether the action is one the rules allow is not asked here', () => {
		// Three cards from a deck that may hold fewer: the tomaton deals with that in its assigns.
		expect(read({ action: take(3), expression: 'action.count' })).toBe(3n);
	});

	it('refuses an action that does not match `actionSchema`', () => {
		expect(failureOf(evaluator(take(4))).refused).toBe('invalid_action');
	});
});
