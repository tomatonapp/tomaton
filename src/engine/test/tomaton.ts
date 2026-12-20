/**
 * A small tomaton for the tests of the engine, made to be run: actors take
 * cards from a shuffled deck in actor order, and the ranks they take are
 * their score. Its one action is `{ count }`: how many cards to take, where 0 is a
 * pass, and an actor who asks for more cards than the deck holds takes what
 * is left.
 *
 * It has what the engine has to get right: a shuffle in its init function,
 * a transient state that loops (`deal` runs once for each card taken), an
 * action that leads back to the state that waits (a pass), writes into a list,
 * into a list inside a list and into a struct, a final state with an assign, a
 * view that shows each actor their own hand only, so that a transient state
 * changes some views and not others, and info for each actor.
 */
import { Effect } from 'effect';
import type { InvalidTomaton } from '../../invalid_reason.ts';
import { readTomaton } from '../../validator/index.ts';
import type { ValidTomaton } from '../../validator/valid_tomaton.ts';
import type { TomatonFailed, Refused } from '../failure.ts';
import { type TomatonAction, sendAction, startSession } from '../index.ts';
import type { SessionState } from '../session_state.ts';
import type { ViewRecorder, ViewsTaken } from '../views_taken.ts';

/** A tomaton a test edits freely before it is read. */
export type Draft = any;

const struct = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const list = ({ of, upTo }: { readonly of: unknown; readonly upTo: number }) => ({ type: 'array', maxItems: upTo, items: of });
const CARD = { $ref: '#/$defs/Card' };
const WHOLE = { type: 'integer' };
const NEXT_ACTOR_INDEX = '(context.currentActorIndex + 1) % size(actors)';

/** The action that takes `count` cards. */
export const take = (count: number): TomatonAction => ({ count });
/** The action that passes: it takes no card. */
export const PASS: TomatonAction = { count: 0 };

export const pickUp = (): Draft => ({
	schemaVersion: 1,
	actors: { min: 2, max: 4 },
	$defs: {
		Card: struct({ rank: { type: 'integer', minimum: 1, maximum: 13 }, suit: { type: 'string', enum: ['hearts', 'spades'] } }),
		Pick: struct({ count: { type: 'integer', minimum: 0, maximum: 3 } }),
	},
	actionSchema: { $ref: '#/$defs/Pick' },
	initialAction: { count: 0 },
	initFunction: {
		states: {
			start: {
				type: 'transient',
				assigns: [
					{ path: 'context.deck', value: 'shuffle(context.deck)' },
					{ path: 'context.hands', value: 'actors.map(p, [])' },
					{ path: 'context.scores', value: 'actors.map(p, 0)' },
				],
				next: [{ target: 'dealt' }],
			},
			dealt: { type: 'final' },
		},
	},
	mainFunction: {
		contextSchema: struct({
			deck: list({ of: CARD, upTo: 52 }),
			hands: list({ of: list({ of: CARD, upTo: 52 }), upTo: 4 }),
			scores: list({ of: WHOLE, upTo: 4 }),
			currentActorIndex: { type: 'integer', minimum: 0, maximum: 3 },
			toTake: { type: 'integer', minimum: 0, maximum: 3 },
			top: CARD,
			picksMade: { type: 'integer', minimum: 0, maximum: 100 },
		}),
		initialContext: {
			deck: [1, 2, 3, 4, 5, 6].map((rank) => ({ rank, suit: 'hearts' })),
			hands: [],
			scores: [],
			currentActorIndex: 0,
			toTake: 0,
			top: { rank: 13, suit: 'spades' },
			picksMade: 0,
		},
		states: {
			// A pass leads back to `start`, with the next actor current.
			start: {
				type: 'wait',
				activeActors: '[context.currentActorIndex]',
				assigns: [
					{ path: 'context.toTake', value: 'action.count <= size(context.deck) ? action.count : size(context.deck)' },
					{ path: 'context.currentActorIndex', value: `context.toTake == 0 ? ${NEXT_ACTOR_INDEX} : context.currentActorIndex` },
				],
				// Everyone is shown the view once the cards to take are known, and after each card and each pick: a test takes these away to see the views where the tomaton stops alone.
				showView: 'true',
				next: [{ guard: 'context.toTake > 0', target: 'deal' }, { target: 'start' }],
			},
			// One card from the deck to the hand of the current actor. It leads back to itself until `toTake` is used up.
			deal: {
				type: 'transient',
				assigns: [
					{ path: 'context.top', value: 'context.deck[0]' },
					{ path: 'context.hands[context.currentActorIndex]', value: 'context.hands[context.currentActorIndex] + [context.top]' },
					{ path: 'context.scores[context.currentActorIndex]', value: 'context.scores[context.currentActorIndex] + context.top.rank' },
					{ path: 'context.deck', value: 'context.deck.filter(card, card != context.top)' },
					{ path: 'context.toTake', value: 'context.toTake - 1' },
				],
				showView: 'true',
				next: [{ guard: 'context.toTake > 0', target: 'deal' }, { guard: 'size(context.deck) == 0', target: 'over' }, { target: 'advanceActor' }],
			},
			advanceActor: {
				type: 'transient',
				assigns: [
					{ path: 'context.currentActorIndex', value: NEXT_ACTOR_INDEX },
					{ path: 'context.picksMade', value: 'context.picksMade + 1' },
				],
				showView: 'true',
				next: [{ target: 'start' }],
			},
			over: { type: 'final', assigns: [{ path: 'context.picksMade', value: 'context.picksMade + 1' }] },
		},
		viewSchema: struct({
			phase: { type: 'string', maxLength: 20 },
			currentActorIndex: { type: 'integer', minimum: 0, maximum: 3 },
			deckSize: { type: 'integer', minimum: 0, maximum: 52 },
			myHand: list({ of: CARD, upTo: 52 }),
			handSizes: list({ of: WHOLE, upTo: 4 }),
			top: CARD,
		}),
		view: {
			phase: 'state',
			currentActorIndex: 'context.currentActorIndex',
			deckSize: 'size(context.deck)',
			myHand: 'actorIndex < 0 ? [] : context.hands[actorIndex]',
			handSizes: 'context.hands.map(hand, size(hand))',
			top: 'context.top',
		},
		infoSchema: struct({ isCurrentActor: { type: 'boolean' }, deckSize: { type: 'integer', minimum: 0, maximum: 52 }, myScore: WHOLE }),
		info: {
			isCurrentActor: 'context.currentActorIndex == actorIndex',
			deckSize: 'size(context.deck)',
			myScore: 'context.scores[actorIndex]',
		},
		result: 'context.scores',
	},
});

/** The small tomaton after `change`, read as the engine takes it. The change must leave the tomaton valid. */
export const runnable = (change: (tomaton: Draft) => void = () => {}): ValidTomaton => {
	const tomaton = pickUp();
	change(tomaton);
	return Effect.runSync(readTomaton(tomaton).pipe(Effect.mapError((invalid: InvalidTomaton) => new Error(invalid.reasons.map((reason) => `${reason.path}: ${reason.message}`).join('\n')))));
};

export const SEED = [1, 2, 3, 4];

/** What an Effect of the engine gives, when it must succeed. */
export const given = <A>(effect: Effect.Effect<A, Refused | TomatonFailed>): A => Effect.runSync(effect);

/** How an Effect of the engine fails, when it must: its kind, its reason or path, and its message. */
export const failureOf = (effect: Effect.Effect<unknown, Refused | TomatonFailed>): Record<string, string> => {
	const failed = Effect.runSync(Effect.flip(effect));
	return failed._tag === 'Refused' ? { refused: failed.reason, message: failed.message } : { failed: failed.path, message: failed.message };
};

/** A recorder that keeps nothing, for a test that reads no views: the engine requires one. */
export const IGNORING_RECORDER: ViewRecorder = { recordViews: () => {} };

/** A recorder that keeps what it is handed: `handed`, the views of each advance, in the order the advances were handed over. */
export interface KeepingRecorder extends ViewRecorder {
	readonly handed: ReadonlyArray<ReadonlyArray<ViewsTaken>>;
}

export const makeKeepingRecorder = (): KeepingRecorder => {
	const handed: Array<ReadonlyArray<ViewsTaken>> = [];
	return {
		handed,
		recordViews: (viewsTaken) => {
			handed.push(viewsTaken);
		},
	};
};

/** A session of the small tomaton with three actors, just started: where it stopped. */
export const started = (tomaton: ValidTomaton = runnable()): SessionState => given(startSession({ tomaton, actorCount: 3, seed: SEED, recorder: IGNORING_RECORDER })).sessionState;

/** The session state after one actor sent one action. */
export const after = ({ tomaton, sessionState, actorIndex, action }: { readonly tomaton: ValidTomaton; readonly sessionState: SessionState; readonly actorIndex: number; readonly action: TomatonAction }): SessionState =>
	given(sendAction({ tomaton, sessionState, actorIndex, action, recorder: IGNORING_RECORDER })).sessionState;

/** A session as `sessionState` has it, with only the first `count` cards of its deck left. */
export const withCardsLeft = ({ sessionState, count }: { readonly sessionState: SessionState; readonly count: number }): SessionState => {
	const context: Draft = sessionState.context;
	return { ...sessionState, context: { ...context, deck: context.deck.slice(0, count) } };
};

/** Freezes a value and everything in it, so that changing it in place would throw. */
export const frozen = <A>(value: A): A => {
	if (typeof value === 'object' && value !== null) {
		for (const inner of Object.values(value)) {
			frozen(inner);
		}
		Object.freeze(value);
	}
	return value;
};
