/** Reading the place an expression names: where an assign writes. */
import { Environment } from '@marcbachmann/cel-js';
import { describe, expect, it } from 'vitest';
import { type Place, placeOf } from '../place.ts';

/** The place `expression` names, read from how CEL parses it. */
const placeIn = (expression: string): Place | undefined => placeOf(new Environment().parse(expression).ast);

describe('placeOf', () => {
	it.each<readonly [string, Place]>([
		['context.currentActorIndex', { root: 'context', segments: [{ field: 'currentActorIndex' }] }],
		['context.lastTrick.cards', { root: 'context', segments: [{ field: 'lastTrick' }, { field: 'cards' }] }],
		['context.votes[0]', { root: 'context', segments: [{ field: 'votes' }, { at: '0' }] }],
		// The index can be any expression. It is kept as it was written, to be evaluated when the tomaton runs.
		['context.votes[actorIndex]', { root: 'context', segments: [{ field: 'votes' }, { at: 'actorIndex' }] }],
		['context.votes[size(actors) - 1]', { root: 'context', segments: [{ field: 'votes' }, { at: 'size(actors) - 1' }] }],
		['context.grid[0][1]', { root: 'context', segments: [{ field: 'grid' }, { at: '0' }, { at: '1' }] }],
		[
			'context.hands[actorIndex].cards[action.card].rank',
			{ root: 'context', segments: [{ field: 'hands' }, { at: 'actorIndex' }, { field: 'cards' }, { at: 'action.card' }, { field: 'rank' }] },
		],
		// Brackets around a place do not make it something else.
		['(context.currentActorIndex)', { root: 'context', segments: [{ field: 'currentActorIndex' }] }],
		['(context.votes)[0]', { root: 'context', segments: [{ field: 'votes' }, { at: '0' }] }],
	])('%s  names a place', (expression, expected) => {
		expect(placeIn(expression)).toEqual(expected);
	});

	it('a variable by itself is a place with no segments, which an assign refuses: there is nothing inside it to write to', () => {
		expect(placeIn('context')).toEqual({ root: 'context', segments: [] });
	});

	it('gives the variable the path starts at, whichever it is: that it is `context` is for the assign to check', () => {
		expect(placeIn('actors[0]')?.root).toBe('actors');
		expect(placeIn('action.target')?.root).toBe('action');
	});

	it.each([
		['context.currentActorIndex + 1', 'arithmetic'],
		['-context.currentActorIndex', 'a negation'],
		['!context.done', 'a negation of true or false'],
		['size(context.votes)', 'a call of a function'],
		['context.votes.size()', 'a call of a method'],
		['has(context.currentActorIndex)', 'a test for a field'],
		['context.votes.filter(v, v > 0)[0]', 'an item of something computed'],
		['true ? context.a : context.b', 'a choice between two places'],
		['[1, 2][0]', 'an item of a list written out'],
		['1', 'a number'],
		["'hearts'", 'a string'],
		['context.currentActorIndex == 1', 'a comparison'],
	])('%s  is not a place: it is %s', (expression) => {
		expect(placeIn(expression)).toBeUndefined();
	});

	it('is not a place when anything along the way is not', () => {
		expect(placeIn('shuffle(context.deck)[0].rank')).toBeUndefined();
		expect(placeIn('(context.currentActorIndex + 1).x')).toBeUndefined();
	});
});
