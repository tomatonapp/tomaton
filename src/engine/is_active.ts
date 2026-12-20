/**
 * Whether one actor is active now, answered without anything happening:
 * `sendAction` answers it only by trying. It says who is active, and nothing
 * about what the rules allow.
 */
import { Effect } from 'effect';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import { activeActorsOf } from './active_actors.ts';
import type { RunningState } from './session_state.ts';

/**
 * Whether an actor is active now: the tomaton waits, and its `activeActors`
 * names them. False when the session is over, and for anyone who is not an
 * actor. It works on a session already taken up (`running`), so asking about
 * every actor of one session converts its context once.
 */
export const isActiveOf = ({ tomaton, running, actorIndex }: { readonly tomaton: ValidTomaton; readonly running: RunningState; readonly actorIndex: number }) =>
	activeActorsOf({ tomaton, running }).pipe(Effect.map((actors) => actors.includes(actorIndex)));
