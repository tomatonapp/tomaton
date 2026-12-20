/** The view and `info`: every field of `viewSchema`, and of `infoSchema`, is given by an expression of the type declared for it. */
import { describe, expect, it } from 'vitest';
import { checkInfo, checkView } from '../view.ts';
import { type Draft, IMPURE_ONLY_IN_ASSIGNS, checkable, reasonsFrom } from './tomaton.ts';

/** Why the view of the small tomaton is refused after `change`. */
const refusedAfter = (change: (tomaton: Draft) => void): ReadonlyArray<string> => {
	return reasonsFrom(checkView(checkable(change)));
};

const view = (tomaton: Draft): Draft => tomaton.mainFunction.view;
const schema = (tomaton: Draft): Draft => tomaton.mainFunction.viewSchema;
/** Declares one more field in `viewSchema`, required like every field. */
const declare = ({ tomaton, field, type }: { readonly tomaton: Draft; readonly field: string; readonly type: unknown }): void => {
	schema(tomaton).properties[field] = type;
	schema(tomaton).required.push(field);
};

type Case = readonly [label: string, change: (tomaton: Draft) => void, expected: ReadonlyArray<string>];
const check = (cases: ReadonlyArray<Case>): void => {
	it.each(cases)('%s', (_label, change, expected) => {
		expect(refusedAfter(change)).toEqual(expected);
	});
};

describe('checkView', () => {
	it('accepts the small tomaton', () => {
		expect(refusedAfter(() => {})).toEqual([]);
	});

	it('accepts a view that shows nothing', () => {
		expect(
			refusedAfter((tomaton) => {
				tomaton.mainFunction.viewSchema = { type: 'object', additionalProperties: false, properties: {} };
				tomaton.mainFunction.view = {};
			}),
		).toEqual([]);
	});

	describe('`view` and `viewSchema` list the same fields', () => {
		check([
			['a declared field with no expression', (tomaton) => delete view(tomaton).deckSize, ['mainFunction.view: "viewSchema" declares the field "deckSize", but "view" does not give it']],
			['an expression for a field that is not declared', (tomaton) => (view(tomaton).secret = 'context.deck'), ['mainFunction.view.secret: "secret" is not a field of "viewSchema"']],
			[
				'a field declared and given',
				(tomaton) => {
					declare({ tomaton, field: 'over', type: { type: 'boolean' } });
					view(tomaton).over = 'context.over';
				},
				[],
			],
			[
				'a field renamed on one side only: the missing one is reported first',
				(tomaton) => {
					view(tomaton).cards = view(tomaton).deckSize;
					delete view(tomaton).deckSize;
				},
				['mainFunction.view: "viewSchema" declares the field "deckSize", but "view" does not give it'],
			],
			['a field whose name every JavaScript object has is not taken as given', (tomaton) => (view(tomaton).toString = 'context.currentActorIndex'), ['mainFunction.view.toString: "toString" is not a field of "viewSchema"']],
		]);
	});

	describe('a field produces the type declared for it', () => {
		check([
			['a whole number for a whole number', (tomaton) => (view(tomaton).currentActorIndex = 'size(actors)'), []],
			['a list of structs for a list of structs', (tomaton) => (view(tomaton).myHand = 'context.deck'), []],
			['an empty list for a list', (tomaton) => (view(tomaton).myHand = '[]'), []],
			['text for a whole number', (tomaton) => (view(tomaton).currentActorIndex = "'first'"), ['mainFunction.view.currentActorIndex: must produce int, but produces string']],
			['one item for a list', (tomaton) => (view(tomaton).myHand = 'context.top'), ['mainFunction.view.myHand: must produce list<Card>, but produces Card']],
			['a list of lists for a list', (tomaton) => (view(tomaton).myHand = 'context.hands'), ['mainFunction.view.myHand: must produce list<Card>, but produces list<list<Card>>']],
			['a field that does not exist in the context', (tomaton) => (view(tomaton).currentActorIndex = 'context.scene'), ['mainFunction.view.currentActorIndex: No such key: scene']],
			[
				'a struct, shown whole',
				(tomaton) => {
					declare({ tomaton, field: 'top', type: { $ref: '#/$defs/Card' } });
					view(tomaton).top = 'context.top';
				},
				[],
			],
		]);
	});

	describe('keeping something from an actor', () => {
		check([
			['a value that says nothing, chosen by who asks', (tomaton) => (view(tomaton).myHand = 'actorIndex < 0 ? [] : context.hands[actorIndex]'), []],
			['a value that says nothing, chosen by the state', (tomaton) => (view(tomaton).deckSize = "state == 'over' ? size(context.deck) : -1"), []],
			['both branches must have the field\'s type', (tomaton) => (view(tomaton).deckSize = "state == 'over' ? size(context.deck) : ''"), ["mainFunction.view.deckSize: Ternary branches must have the same type, got 'int' and 'string'"]],
			['null is not a way to say nothing', (tomaton) => (view(tomaton).deckSize = "state == 'over' ? size(context.deck) : null"), ["mainFunction.view.deckSize: Ternary branches must have the same type, got 'int' and 'null'"]],
			['nor is null on its own', (tomaton) => (view(tomaton).deckSize = 'null'), ['mainFunction.view.deckSize: must produce int, but produces null']],
		]);
	});

	describe('what a field may read', () => {
		check([
			['the context and the actors', (tomaton) => (view(tomaton).currentActorIndex = 'context.currentActorIndex + size(actors)'), []],
			['who is looking', (tomaton) => (view(tomaton).currentActorIndex = 'actorIndex'), []],
			['the name of the state', (tomaton) => (view(tomaton).phase = "state == 'start' ? 'your move' : state"), []],
			['not an action: the view is not computed for one', (tomaton) => (view(tomaton).currentActorIndex = 'action.count'), ['mainFunction.view.currentActorIndex: Unknown variable: action']],
			['a pure function', (tomaton) => (view(tomaton).currentActorIndex = 'sum(context.scores)'), []],
			// The view is computed on every request, for every actor. A call that changed the random sequence would change the tomaton by looking at it.
			['not an impure function', (tomaton) => (view(tomaton).myHand = 'shuffle(context.deck)'), [`mainFunction.view.myHand: ${IMPURE_ONLY_IN_ASSIGNS}`]],
			['not `random`, even deep inside', (tomaton) => (view(tomaton).currentActorIndex = 'context.scores[random(0, 1)]'), [`mainFunction.view.currentActorIndex: ${IMPURE_ONLY_IN_ASSIGNS}`]],
		]);
	});

	it('checks the names first, then each field in the order `viewSchema` declares them', () => {
		const wrongTypes = (tomaton: Draft): void => {
			view(tomaton).phase = '1';
			view(tomaton).currentActorIndex = "'first'";
		};
		expect(
			refusedAfter((tomaton) => {
				wrongTypes(tomaton);
				view(tomaton).secret = 'context.deck';
			}),
		).toEqual(['mainFunction.view.secret: "secret" is not a field of "viewSchema"']);
		expect(refusedAfter(wrongTypes)).toEqual(['mainFunction.view.currentActorIndex: must produce int, but produces string']);
	});
});

/** Why `info` of the small tomaton is refused after `change`. */
const infoRefusedAfter = (change: (tomaton: Draft) => void): ReadonlyArray<string> => {
	return reasonsFrom(checkInfo(checkable(change)));
};

const info = (tomaton: Draft): Draft => tomaton.mainFunction.info;
const infoSchema = (tomaton: Draft): Draft => tomaton.mainFunction.infoSchema;

const checkInfoCases = (cases: ReadonlyArray<Case>): void => {
	it.each(cases)('%s', (_label, change, expected) => {
		expect(infoRefusedAfter(change)).toEqual(expected);
	});
};

describe('checkInfo', () => {
	it('accepts the small tomaton', () => {
		expect(infoRefusedAfter(() => {})).toEqual([]);
	});

	it('accepts info that says nothing', () => {
		expect(
			infoRefusedAfter((tomaton) => {
				tomaton.mainFunction.infoSchema = { type: 'object', additionalProperties: false, properties: {} };
				tomaton.mainFunction.info = {};
			}),
		).toEqual([]);
	});

	describe('`info` and `infoSchema` list the same fields', () => {
		checkInfoCases([
			['a declared field with no expression', (tomaton) => delete info(tomaton).deckSize, ['mainFunction.info: "infoSchema" declares the field "deckSize", but "info" does not give it']],
			['an expression for a field that is not declared', (tomaton) => (info(tomaton).secret = 'context.deck'), ['mainFunction.info.secret: "secret" is not a field of "infoSchema"']],
			[
				'a field declared and given',
				(tomaton) => {
					infoSchema(tomaton).properties.myHand = { type: 'array', maxItems: 52, items: { $ref: '#/$defs/Card' } };
					infoSchema(tomaton).required.push('myHand');
					info(tomaton).myHand = 'context.hands[actorIndex]';
				},
				[],
			],
		]);
	});

	describe('a field produces the type declared for it', () => {
		checkInfoCases([
			['a whole number for a whole number', (tomaton) => (info(tomaton).deckSize = 'size(actors)'), []],
			['text for a whole number', (tomaton) => (info(tomaton).deckSize = "'many'"), ['mainFunction.info.deckSize: must produce int, but produces string']],
			['a whole number for true or false', (tomaton) => (info(tomaton).isCurrentActor = 'context.currentActorIndex'), ['mainFunction.info.isCurrentActor: must produce bool, but produces int']],
		]);
	});

	describe('what a field may read', () => {
		checkInfoCases([
			['the context and the actors', (tomaton) => (info(tomaton).deckSize = 'size(context.deck) + size(actors)'), []],
			['whose info it is', (tomaton) => (info(tomaton).isCurrentActor = 'actorIndex == context.currentActorIndex'), []],
			['the name of the state', (tomaton) => (info(tomaton).isCurrentActor = "state == 'start' && actorIndex == context.currentActorIndex"), []],
			['not the action: info is worked out where the tomaton stops, for no action', (tomaton) => (info(tomaton).deckSize = 'action.count'), ['mainFunction.info.deckSize: Unknown variable: action']],
			['a pure function', (tomaton) => (info(tomaton).deckSize = 'sum(context.scores)'), []],
			['not an impure function', (tomaton) => (info(tomaton).deckSize = 'random(0, 1)'), [`mainFunction.info.deckSize: ${IMPURE_ONLY_IN_ASSIGNS}`]],
		]);
	});

	it('checks the names first, then each field in the order `infoSchema` declares them', () => {
		const wrongTypes = (tomaton: Draft): void => {
			info(tomaton).deckSize = "'many'";
			info(tomaton).isCurrentActor = '1';
		};
		expect(
			infoRefusedAfter((tomaton) => {
				wrongTypes(tomaton);
				info(tomaton).secret = 'context.deck';
			}),
		).toEqual(['mainFunction.info.secret: "secret" is not a field of "infoSchema"']);
		expect(infoRefusedAfter(wrongTypes)).toEqual(['mainFunction.info.isCurrentActor: must produce bool, but produces int']);
	});
});
