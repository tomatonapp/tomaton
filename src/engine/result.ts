/** How a session ended: one whole number for each actor. */
import { Effect } from 'effect';
import { fromCel } from '../cel/convert.ts';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import { ACTORS } from '../validator/rules/expressions.ts';
import { evaluate } from './expressions.ts';
import { failTomaton } from './failure.ts';
import type { RunningState } from './session_state.ts';

const PATH = 'mainFunction.result';

/**
 * Works out the result of a tomaton that has reached a final state. Fails the
 * tomaton when it is not exactly one whole number for each actor, each small
 * enough for JSON to hold, which can only be known now: the action that would
 * have ended the session fails, so a session never ends without a result.
 */
export const resultOf = Effect.fnUntraced(function* ({ tomaton, running }: { readonly tomaton: ValidTomaton; readonly running: RunningState }) {
	const evaluator = { celDefinition: tomaton.celDefinitions.result, values: { actors: running.actors, state: running.state } };
	const value = yield* evaluate({ evaluator, context: running.context, expression: tomaton.definition.mainFunction.result, path: PATH });
	const result = (yield* fromCel({ value, type: ACTORS }).pipe(Effect.catch(({ message }) => failTomaton({ path: PATH, message })))) as ReadonlyArray<number>;
	if (result.length !== running.actorCount) {
		return yield* failTomaton({ path: PATH, message: `must give one whole number for each of the ${running.actorCount} actors, but gives ${result.length}` });
	}
	return result;
});
