/** The initial action of a tomaton is a whole action: it complies with the tomaton's `actionSchema`. */
import { Effect } from 'effect';
import { decode } from '../../invalid_reason.ts';
import type { ValidTomaton } from '../valid_tomaton.ts';

/** Checks `initialAction` against `actionSchema`. */
export const checkInitialAction = Effect.fn(function* ({ schemas, definition }: Pick<ValidTomaton, 'schemas' | 'definition'>) {
	yield* decode({ schema: schemas.action, value: definition.initialAction, path: 'initialAction' });
});
