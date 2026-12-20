/** The assigns of a state: each path is a place in the context, and each value fits what is there. */
import { describe, expect, it } from 'vitest';
import { checkAssigns } from '../assigns.ts';
import { IMPURE_ONLY_IN_ASSIGNS, reasonsFrom, celDefinitions } from './tomaton.ts';

const { init, main } = celDefinitions();
const NOT_A_PLACE = 'must name a place inside `context`: a field, or an item picked with [...], such as context.score or context.items[0]';

interface Written {
	readonly path: string;
	readonly value: string;
}

/** Why one assign is refused, in the CEL definition of the init function's states unless another is given. */
const refusedBy = ({ path, value }: Written, celDefinition = init): ReadonlyArray<string> => reasonsFrom(checkAssigns({ celDefinition, assigns: [{ path, value }], path: 'assigns' }));

describe('checkAssigns', () => {
	it('accepts no assigns, and none given at all', () => {
		expect(reasonsFrom(checkAssigns({ celDefinition: init, assigns: [], path: 'assigns' }))).toEqual([]);
		expect(reasonsFrom(checkAssigns({ celDefinition: init, assigns: undefined, path: 'assigns' }))).toEqual([]);
	});

	describe('a path that is a place in the context', () => {
		it.each<readonly [string, Written]>([
			['a field', { path: 'context.currentActorIndex', value: '1' }],
			['a field that holds a list', { path: 'context.scores', value: '[1, 2]' }],
			['an item of a list', { path: 'context.scores[0]', value: '5' }],
			['an item picked by an expression', { path: 'context.scores[context.currentActorIndex]', value: '5' }],
			['an item picked by arithmetic', { path: 'context.scores[(context.currentActorIndex + 1) % size(actors)]', value: '5' }],
			['a field of a struct', { path: 'context.top.rank', value: '7' }],
			['a field of a struct in a list', { path: 'context.deck[0].suit', value: "'hearts'" }],
			['a list inside a list', { path: 'context.hands[0]', value: 'context.deck' }],
			['an item two lists deep', { path: 'context.hands[0][1]', value: 'context.top' }],
			['a field three segments in', { path: 'context.hands[0][1].rank', value: '3' }],
			['a whole struct', { path: 'context.top', value: 'context.deck[0]' }],
			['a path written in brackets', { path: '(context.currentActorIndex)', value: '1' }],
		])('%s', (_label, written) => {
			expect(refusedBy(written)).toEqual([]);
		});
	});

	describe('a path that is not a place in the context', () => {
		it.each<readonly [string, string]>([
			['the whole context: nothing inside it is named', 'context'],
			['another variable', 'actors[0]'],
			['arithmetic', 'context.currentActorIndex + 1'],
			['a call', 'size(context.deck)'],
			['an item of something computed', 'context.deck.filter(card, card.rank > 3)[0]'],
			['a choice between two places', 'context.over ? context.currentActorIndex : context.scores[0]'],
			['a number', '1'],
		])('%s', (_label, path) => {
			expect(refusedBy({ path, value: '1' })).toEqual([`assigns.0.path: ${NOT_A_PLACE}`]);
		});

		it.each<readonly [string, string, string]>([
			// CEL reads a struct with text in brackets, and takes any index hidden with `dyn`. Neither says which place is written.
			['a field picked with text in brackets', 'context["currentActorIndex"]', 'assigns.0.path: an index in a path must be a whole number, but ["currentActorIndex"] produces string'],
			['a field picked by text that is only known when the tomaton runs', 'context[context.note]', 'assigns.0.path: an index in a path must be a whole number, but [context.note] produces string'],
			['a field of a struct deeper in, picked with text', 'context.top["rank"]', 'assigns.0.path: an index in a path must be a whole number, but ["rank"] produces string'],
			['an index hidden with `dyn`', 'context.scores[dyn(0)]', 'assigns.0.path: an index in a path must be a whole number, but [dyn(0)] produces dyn'],
			['an index hidden with `dyn` that is not even a number', "context.scores[dyn('a')]", 'assigns.0.path: an index in a path must be a whole number, but [dyn("a")] produces dyn'],
		])('is refused when a `[...]` in it is not a whole number: %s', (_label, path, expected) => {
			expect(refusedBy({ path, value: '1' })).toEqual([expected]);
		});

		it.each<readonly [string, string, string]>([
			['a field that does not exist', 'context.nowhere', 'assigns.0.path: No such key: nowhere'],
			['a field of something that has none', 'context.currentActorIndex.value', "assigns.0.path: Cannot index type 'int'"],
			['a list picked with text', "context.scores['first']", "assigns.0.path: List index must be int, got 'string'"],
			['a syntax mistake', 'context.', 'assigns.0.path: Expected IDENTIFIER, got EOF'],
		])('is refused by CEL before that, when it does not compile: %s', (_label, path, expected) => {
			expect(refusedBy({ path, value: '1' })).toEqual([expected]);
		});
	});

	describe('a value that fits the place', () => {
		it.each<readonly [string, Written]>([
			['an empty list for a list of structs', { path: 'context.deck', value: '[]' }],
			['an empty list for a list of lists', { path: 'context.hands', value: '[]' }],
			['a list built for each actor', { path: 'context.scores', value: 'actors.map(p, 0)' }],
			['a list of empty lists', { path: 'context.hands', value: 'actors.map(p, [])' }],
			['a filtered copy, which is how a list is shortened', { path: 'context.deck', value: 'context.deck.filter(card, card != context.top)' }],
			['a list with one more', { path: 'context.deck', value: 'context.deck + [context.top]' }],
			['a choice with both branches of the type', { path: 'context.currentActorIndex', value: 'context.over ? 0 : context.currentActorIndex + 1' }],
			['a value named inside the expression', { path: 'context.currentActorIndex', value: 'cel.bind(n, size(actors), (context.currentActorIndex + 1) % n)' }],
			['a value that ends in a comment', { path: 'context.currentActorIndex', value: '0 // back to the first actor' }],
			['a path that ends in a comment', { path: 'context.currentActorIndex // who acts now', value: '0' }],
		])('%s', (_label, written) => {
			expect(refusedBy(written)).toEqual([]);
		});
	});

	describe('a value that does not fit the place', () => {
		it.each<readonly [string, Written, string]>([
			['text for a whole number', { path: 'context.currentActorIndex', value: "'one'" }, 'must produce int, but produces string'],
			['a whole number for true or false', { path: 'context.over', value: '1' }, 'must produce bool, but produces int'],
			['a fraction for a whole number', { path: 'context.currentActorIndex', value: '1.5' }, 'must produce int, but produces double'],
			['one item for a list', { path: 'context.deck', value: 'context.top' }, 'must produce list<Card>, but produces Card'],
			['a list for one item', { path: 'context.scores[0]', value: 'context.scores' }, 'must produce int, but produces list<int>'],
			['a list of the wrong items', { path: 'context.deck', value: '[1, 2]' }, 'must produce list<Card>, but produces list<int>'],
			['a list of lists for a list', { path: 'context.deck', value: 'context.hands' }, 'must produce list<Card>, but produces list<list<Card>>'],
			['a value hidden with `dyn`', { path: 'context.currentActorIndex', value: 'dyn(1)' }, 'must produce int, but produces dyn'],
			// Nothing is ever removed from the context, so null is only a value of the wrong type.
			['null, to remove a field', { path: 'context.note', value: 'null' }, 'must produce string, but produces null'],
			['null, to remove an item of a list', { path: 'context.deck[0]', value: 'null' }, 'must produce Card, but produces null'],
		])('%s', (_label, written, expected) => {
			expect(refusedBy(written)).toEqual([`assigns.0.value: ${expected}`]);
		});

		it.each<readonly [string, string, string]>([
			['a field that does not exist', 'context.nowhere', 'assigns.0.value: No such key: nowhere'],
			['a value that might be null', 'context.over ? null : 1', "assigns.0.value: Ternary branches must have the same type, got 'null' and 'int'"],
			['a variable the init function does not have', 'actorIndex', 'assigns.0.value: Unknown variable: actorIndex'],
		])('is refused by CEL before that, when it does not compile: %s', (_label, value, expected) => {
			expect(refusedBy({ path: 'context.currentActorIndex', value })).toEqual([expected]);
		});
	});

	describe('the impure functions', () => {
		it.each<readonly [string, Written]>([
			['`shuffle` as the whole value', { path: 'context.deck', value: 'shuffle(context.deck)' }],
			['`random` as the whole value', { path: 'context.currentActorIndex', value: 'random(0, 3)' }],
			['inside a larger value', { path: 'context.currentActorIndex', value: '(context.currentActorIndex + random(1, 3)) % size(actors)' }],
			['once for each actor', { path: 'context.scores', value: 'actors.map(p, random(1, 6))' }],
			['one on the result of the other', { path: 'context.top', value: 'shuffle(context.deck)[random(0, 1)]' }],
		])('may be called in a value: %s', (_label, written) => {
			expect(refusedBy(written)).toEqual([]);
		});

		it('may not be called in a path, which only says where to write', () => {
			expect(refusedBy({ path: 'context.scores[random(0, 3)]', value: '1' })).toEqual([`assigns.0.path: ${IMPURE_ONLY_IN_ASSIGNS}`]);
		});

		it('must still produce the type of the place', () => {
			expect(refusedBy({ path: 'context.currentActorIndex', value: 'shuffle(actors)' })).toEqual(['assigns.0.value: must produce int, but produces list<int>']);
			expect(refusedBy({ path: 'context.deck', value: 'shuffle(context.scores)' })).toEqual(['assigns.0.value: must produce list<Card>, but produces list<int>']);
		});
	});

	describe('in a state of the main function', () => {
		it('a path and a value may read who sent the action and the action', () => {
			expect(refusedBy({ path: 'context.scores[actorIndex]', value: 'context.scores[actorIndex] + action.count' }, main)).toEqual([]);
		});

		it('the action cannot be written to: it is not in the context', () => {
			expect(refusedBy({ path: 'action.count', value: '1' }, main)).toEqual([`assigns.0.path: ${NOT_A_PLACE}`]);
		});
	});

	describe('in a state of the init function', () => {
		it('neither a path nor a value may read who sent the action: none did', () => {
			expect(refusedBy({ path: 'context.scores[actorIndex]', value: '1' })).toEqual(['assigns.0.path: Unknown variable: actorIndex']);
		});

		it('nor the action', () => {
			expect(refusedBy({ path: 'context.currentActorIndex', value: 'action.count' })).toEqual(['assigns.0.value: Unknown variable: action']);
		});
	});

	describe('several assigns', () => {
		const good = { path: 'context.currentActorIndex', value: '0' };

		it('are each checked, and the reason says which one it is about', () => {
			expect(reasonsFrom(checkAssigns({ celDefinition: init, assigns: [good, good, { path: 'context.currentActorIndex', value: 'true' }], path: 'mainFunction.states.start.assigns' }))).toEqual([
				'mainFunction.states.start.assigns.2.value: must produce int, but produces bool',
			]);
		});

		it('stop at the first one that is wrong', () => {
			const assigns = [good, { path: 'context.nowhere', value: '0' }, { path: 'context.currentActorIndex', value: 'true' }];
			expect(reasonsFrom(checkAssigns({ celDefinition: init, assigns, path: 'assigns' }))).toEqual(['assigns.1.path: No such key: nowhere']);
		});

		it('have the path checked before the value, in each', () => {
			expect(refusedBy({ path: 'context.nowhere', value: 'also.nowhere' })).toEqual(['assigns.0.path: No such key: nowhere']);
		});
	});
});
