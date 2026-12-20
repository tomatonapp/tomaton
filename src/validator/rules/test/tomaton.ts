/**
 * A small tomaton for the tests of the rules, and what each rule is given.
 *
 * Actors take cards from a deck in actor order. It has a named struct, a list of
 * lists, one action (`count`, where 0 is a pass), an init function with a
 * transient state and a final state, and a main function with all three kinds
 * of state: enough for every rule to have something to check.
 */
import { Effect, Schema } from 'effect';
import { Definition } from '../../../definitions/index.ts';
import type { InvalidTomaton } from '../../../invalid_reason.ts';
import { readTypes } from '../../../types/tomaton_types.ts';
import { type TomatonCelDefinitions, type ValidTomaton, assembleTomaton } from '../../valid_tomaton.ts';

/** A tomaton a test edits freely, including into shapes a rule must refuse. That is why it is untyped. */
export type Draft = any;

const struct = (properties: Record<string, unknown>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const list = ({ of, upTo }: { readonly of: unknown; readonly upTo: number }) => ({ type: 'array', maxItems: upTo, items: of });
const CARD = { $ref: '#/$defs/Card' };

export const takeACard = (): Draft => ({
	schemaVersion: 1,
	actors: { min: 2, max: 4 },
	$defs: {
		Card: struct({ rank: { type: 'integer', minimum: 1, maximum: 13 }, suit: { type: 'string', enum: ['hearts', 'spades'] } }),
		Take: struct({ count: { type: 'integer', minimum: 0, maximum: 3 } }),
	},
	actionSchema: { $ref: '#/$defs/Take' },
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
			scores: list({ of: { type: 'integer' }, upTo: 4 }),
			currentActorIndex: { type: 'integer', minimum: 0, maximum: 3 },
			note: { type: 'string', maxLength: 20 },
			top: CARD,
			over: { type: 'boolean' },
		}),
		initialContext: {
			deck: [
				{ rank: 1, suit: 'hearts' },
				{ rank: 2, suit: 'spades' },
			],
			hands: [],
			scores: [],
			currentActorIndex: 0,
			note: '',
			top: { rank: 13, suit: 'spades' },
			over: false,
		},
		states: {
			start: {
				type: 'wait',
				activeActors: '[context.currentActorIndex]',
				assigns: [{ path: 'context.scores[actorIndex]', value: 'context.scores[actorIndex] + (action.count <= size(context.deck) ? action.count : 0)' }],
				next: [{ guard: 'size(context.deck) == 0', target: 'over' }, { guard: 'action.count > 0', target: 'advanceActor' }, { target: 'start' }],
			},
			advanceActor: { type: 'transient', assigns: [{ path: 'context.currentActorIndex', value: '(context.currentActorIndex + 1) % size(actors)' }], next: [{ target: 'start' }] },
			over: { type: 'final', assigns: [{ path: 'context.over', value: 'true' }] },
		},
		viewSchema: struct({ currentActorIndex: { type: 'integer' }, deckSize: { type: 'integer' }, myHand: list({ of: CARD, upTo: 52 }), phase: { type: 'string', maxLength: 20 } }),
		view: {
			currentActorIndex: 'context.currentActorIndex',
			deckSize: 'size(context.deck)',
			myHand: 'actorIndex < 0 ? [] : context.hands[actorIndex]',
			phase: 'state',
		},
		infoSchema: struct({ isCurrentActor: { type: 'boolean' }, deckSize: { type: 'integer' } }),
		info: {
			isCurrentActor: 'context.currentActorIndex == actorIndex',
			deckSize: 'size(context.deck)',
		},
		result: 'context.scores',
	},
});

/** The small tomaton after `change`, put together as the rules are given it, with no rule run yet. The change must leave the shape and the types valid: these tests are about the rules that come after. */
export const checkable = (change: (tomaton: Draft) => void = () => {}): ValidTomaton => {
	const tomaton = takeACard();
	change(tomaton);
	const definition = Schema.decodeUnknownSync(Definition, { onExcessProperty: 'error' })(tomaton);
	return Effect.runSync(Effect.flatMap(readTypes(definition), (types) => assembleTomaton({ definition, types })));
};

/** The CEL definitions the rules compile expressions in, for the small tomaton. */
export const celDefinitions = (): TomatonCelDefinitions => checkable().celDefinitions;

/** Why a check refused, one `path: message` line each. Empty when it passed. */
export const reasonsFrom = (check: Effect.Effect<unknown, InvalidTomaton>): ReadonlyArray<string> =>
	Effect.runSync(check.pipe(Effect.match({ onSuccess: () => [], onFailure: (error) => error.reasons.map((reason) => `${reason.path}: ${reason.message}`) })));

export const IMPURE_ONLY_IN_ASSIGNS = '"shuffle" and "random" give a different result each time, so they can only be called in the "value" of an assign';
