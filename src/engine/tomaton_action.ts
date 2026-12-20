/**
 * A tomaton action: the one action of a tomaton as it is sent, read as the tomaton's
 * `actionSchema`. What was sent only has to fit `actionSchema`: whether it is
 * an action the rules allow is not asked here, since the tomaton judges that
 * itself, in the `assigns` and `next` of its states.
 */
import { Effect } from 'effect';
import { type CelEvaluator, toCel } from '../cel/cel.ts';
import { decode } from '../invalid_reason.ts';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import { refuse } from './failure.ts';
import type { RunningState } from './session_state.ts';

/**
 * The one action of a tomaton as it is sent: a JSON object, which until it is
 * read with `readAction` is only what someone sent, and may be anything. It
 * does not say who sends it: with the actor it is an `ActorAction`.
 */
export type TomatonAction = { readonly [field: string]: unknown };

/** The action in CEL's form, for expressions to read as `action`. Refuses what does not match `actionSchema`. */
export const readAction = Effect.fnUntraced(function* ({ tomaton, action }: { readonly tomaton: ValidTomaton; readonly action: TomatonAction }) {
	const decoded = yield* decode({ schema: tomaton.schemas.action, value: action, path: 'action' }).pipe(
		Effect.catch(({ reasons }) => refuse({ reason: 'invalid_action', message: reasons.map((reason) => `${reason.path}: ${reason.message}`).join('; ') })),
	);
	return yield* toCel({ cel: tomaton.cel, value: decoded, type: tomaton.types.actionType }).pipe(Effect.catch(({ message }) => refuse({ reason: 'invalid_action', message })));
});

/** What the `assigns` and `next` of the states of the main function read while they run on from one action: what the init function reads, who sent the action, and the action. */
export const evaluatorOfAction = Effect.fnUntraced(function* ({ tomaton, running, actorIndex, action }: { readonly tomaton: ValidTomaton; readonly running: RunningState; readonly actorIndex: number; readonly action: TomatonAction }) {
	const evaluator: CelEvaluator = {
		celDefinition: tomaton.celDefinitions.main,
		values: { actors: running.actors, actorIndex: BigInt(actorIndex), action: yield* readAction({ tomaton, action }) },
	};
	return evaluator;
});
