/**
 * The runner: one session of one tomaton, and nothing about who takes part. It
 * answers for one actor at a time, and applies one action at a time.
 *
 * It never waits: every Effect of it can be run with `Effect.runSync`. The
 * session state, and with it everything a tomaton hides, stays inside: `stored`
 * is the one way to it. An action that is refused, or a tomaton that fails,
 * leaves the runner exactly as it was.
 */
import { Effect } from 'effect';
import { type ViewRecorder, infoOf, sendAction, startSession } from '../engine/index.ts';
import { isActiveOf } from '../engine/is_active.ts';
import type { TomatonAction } from '../engine/tomaton_action.ts';
import { type SessionState, toRunningState } from '../engine/session_state.ts';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import type { Resumes } from './resumes.ts';

/** A tomaton action with the actor who sends it. */
export interface ActorAction {
	readonly actorIndex: number;
	readonly action: TomatonAction;
}

/** What a runner is made from. */
interface Held {
	readonly tomaton: ValidTomaton;
	readonly sessionState: SessionState;
	readonly recorder: ViewRecorder;
}

export class TomatonRunner {
	readonly tomaton: ValidTomaton;
	#sessionState: SessionState;
	/** Whom the engine hands the views the tomaton takes: the runner gives no view, and holds none. */
	readonly #recorder: ViewRecorder;

	private constructor({ tomaton, sessionState, recorder }: Held) {
		this.tomaton = tomaton;
		this.#sessionState = sessionState;
		this.#recorder = recorder;
	}

	/** Opens a runner and starts its session for `actorCount` actors, handing the views of the start to `recorder`, which the runner keeps for every action after. `seed` is up to four 32-bit numbers; the runner does not keep it, since from then on the session draws from the random state in its session state. */
	static open({ tomaton, actorCount, seed, recorder }: { readonly tomaton: ValidTomaton; readonly actorCount: number; readonly seed: ReadonlyArray<number>; readonly recorder: ViewRecorder }) {
		return startSession({ tomaton, actorCount, seed, recorder }).pipe(Effect.map(({ sessionState }) => new TomatonRunner({ tomaton, sessionState, recorder })));
	}

	/** A runner for a session that was stored: the same tomaton, the session state that was stored of the runner (`stored`), and the recorder of the session, which is not stored with it. Nothing is applied again, and nothing is checked until the runner is used. */
	static resume({ tomaton, stored, recorder }: { readonly tomaton: ValidTomaton; readonly stored: SessionState; readonly recorder: ViewRecorder }): TomatonRunner {
		return new TomatonRunner({ tomaton, sessionState: stored, recorder });
	}

	/** What is stored of the runner, for resuming it: its session state, plain JSON. It must stay on the server: it holds what the tomaton hides and every draw to come. */
	get stored(): SessionState {
		return this.#sessionState;
	}

	get actorCount(): number {
		return this.#sessionState.actorCount;
	}

	/** How the session ended, one whole number for each actor; `undefined` while the session goes on. */
	get result(): ReadonlyArray<number> | undefined {
		return this.#sessionState.result;
	}

	get isOver(): boolean {
		return this.#sessionState.result !== undefined;
	}

	/** What one actor chooses its action from now: the tomaton's info for that actor. Refused for someone who is not an actor. */
	infoOf(actorIndex: number) {
		return Effect.suspend(() => infoOf({ tomaton: this.tomaton, sessionState: this.#sessionState, actorIndex }));
	}

	/** Whether one actor is active now, which says nothing about what the rules allow. Someone who is not an actor is not. */
	isActive(actorIndex: number) {
		return Effect.suspend(() => toRunningState({ tomaton: this.tomaton, sessionState: this.#sessionState })).pipe(Effect.flatMap((running) => isActiveOf({ tomaton: this.tomaton, running, actorIndex })));
	}

	/**
	 * Sends the action to the tomaton as an actor. When the tomaton refuses it or
	 * fails, the Effect fails, the runner is as it was, and the recorder was
	 * handed nothing. The runner keeps no list of the actions the tomaton applied:
	 * that is the record's.
	 */
	sendAction({ actorIndex, action }: ActorAction) {
		return Effect.suspend(() => sendAction({ tomaton: this.tomaton, sessionState: this.#sessionState, actorIndex, action, recorder: this.#recorder })).pipe(
			Effect.map(({ sessionState }) => {
				this.#sessionState = sessionState;
			}),
		);
	}
}

TomatonRunner satisfies Resumes<SessionState, { readonly tomaton: ValidTomaton; readonly recorder: ViewRecorder }>;
