import { Environment } from '@marcbachmann/cel-js';
import { describe, expect, it } from 'vitest';
import { type ObjectClass, registerObjectBuilding } from '../object_building.ts';

class Card {}
class Hand {}

const TYPES = {
	Card: { ObjectClass: Card as ObjectClass, fields: { suit: 'string', rank: 'int' } },
	Hand: { ObjectClass: Hand as ObjectClass, fields: { owner: 'int', cards: 'list<Card>' } },
};

const environmentOf = () => {
	const environment = new Environment();
	for (const [name, { ObjectClass, fields }] of Object.entries(TYPES)) {
		environment.registerType(name, { ctor: ObjectClass, fields });
		registerObjectBuilding({ environment, name, fields, ObjectClass });
	}
	return environment.registerVariable('n', 'int');
};

const cardOf = (fields: { readonly suit: string; readonly rank: bigint }) => Object.assign(new Card(), fields);

describe('building an object', () => {
	it.each([
		{ expression: 'Card("S", n + 1)', type: 'Card', gives: cardOf({ suit: 'S', rank: 6n }) },
		{ expression: 'Card("S", n).rank + 1', type: 'int', gives: 6n },
		{ expression: 'Hand(1, [Card("S", 3)])', type: 'Hand', gives: Object.assign(new Hand(), { owner: 1n, cards: [cardOf({ suit: 'S', rank: 3n })] }) },
		{ expression: 'Hand(1, [])', type: 'Hand', gives: Object.assign(new Hand(), { owner: 1n, cards: [] }) },
		{ expression: '[1, 2].map(i, Card("S", i * n))', type: 'list<Card>', gives: [cardOf({ suit: 'S', rank: 5n }), cardOf({ suit: 'S', rank: 10n })] },
		{ expression: 'Hand(1, [Card("S", 3), Card("H", 1)]).cards.filter(card, card.rank > 2)', type: 'list<Card>', gives: [cardOf({ suit: 'S', rank: 3n })] },
	])('$expression is a $type', ({ expression, type, gives }) => {
		expect(environmentOf().check(expression)).toMatchObject({ valid: true, type });
		expect(environmentOf().evaluate(expression, { n: 5n })).toStrictEqual(gives);
	});

	it.each(['Card("S")', 'Card("S", 3, 4)', 'Card("S", "3")', 'Card(3, "S")', 'Hand(1, [3])', 'Card({"suit": "S"})'])('%s is refused', (expression) => {
		expect(environmentOf().check(expression).error?.message).toContain('found no matching overload');
	});
});

it('is still what the library lacks: it cannot read how CEL builds one', () => {
	expect(environmentOf().check('Card{suit: "S", rank: 3}').valid).toBe(false);
});
