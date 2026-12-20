/**
 * Everything that is checked against a tomaton's types: its initial context and
 * initial action, its expressions, and what refers from one part of the tomaton
 * to another.
 */
import { Effect } from 'effect';
import type { ValidTomaton } from '../valid_tomaton.ts';
import { checkResult } from './result.ts';
import { checkInitialContext } from './initial_context.ts';
import { checkInitialAction } from './initial_action.ts';
import { checkStates } from './states.ts';
import { checkInfo, checkView } from './view.ts';

/** Runs the rules in order on a tomaton that was put together with `assembleTomaton`. The first one that finds the tomaton invalid stops the rest. */
export const checkRules = Effect.fn(function* (tomaton: ValidTomaton) {
	yield* checkInitialContext(tomaton);
	yield* checkInitialAction(tomaton);
	yield* checkStates(tomaton);
	yield* checkView(tomaton);
	yield* checkInfo(tomaton);
	yield* checkResult(tomaton);
});
