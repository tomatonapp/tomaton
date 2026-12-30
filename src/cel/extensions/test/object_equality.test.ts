import { Environment } from '@marcbachmann/cel-js';
import { describe, expect, it } from 'vitest';
import { registerObjectEquality } from '../object_equality.ts';

/** Cards and hands of cards, which can be compared when `isExtended`. */
const environmentOf = ({ isExtended }: { readonly isExtended: boolean }) => {
	const environment = new Environment();
	const types = { Card: { suit: 'string', rank: 'int' }, Hand: { top: 'Card', cards: 'list<Card>' } };
	for (const [name, fields] of Object.entries(types)) {
		environment.registerType(name, { fields });
		if (isExtended) {
			registerObjectEquality({ environment, name });
		}
	}
	return environment
		.registerVariable('card', 'Card')
		.registerVariable('same', 'Card')
		.registerVariable('other', 'Card')
		.registerVariable('hand', 'Hand')
		.registerVariable('sameHand', 'Hand')
		.registerVariable('otherHand', 'Hand');
};

const card = (rank: bigint) => ({ suit: 'S', rank });
/** Each object is made anew, so that no two are equal by being one. */
const valuesOf = () => ({
	card: card(3n),
	same: card(3n),
	other: card(4n),
	hand: { top: card(3n), cards: [card(1n), card(2n)] },
	sameHand: { top: card(3n), cards: [card(1n), card(2n)] },
	otherHand: { top: card(3n), cards: [card(1n), card(9n)] },
});

const resultOf = ({ expression, isExtended = true }: { readonly expression: string; readonly isExtended?: boolean }) => environmentOf({ isExtended }).evaluate(expression, valuesOf());

describe('two objects', () => {
	it.each([
		{ expression: 'card == same', gives: true },
		{ expression: 'card == other', gives: false },
		{ expression: 'card != same', gives: false },
		{ expression: 'card != other', gives: true },
		{ expression: 'card in [other, same]', gives: true },
		{ expression: 'card in [other]', gives: false },
		{ expression: '[card] == [same]', gives: true },
		{ expression: 'hand == sameHand', gives: true },
		{ expression: 'hand == otherHand', gives: false },
		{ expression: 'hand.top == card', gives: true },
	])('are compared by content: $expression', ({ expression, gives }) => {
		expect(environmentOf({ isExtended: true }).check(expression)).toMatchObject({ valid: true, type: 'bool' });
		expect(resultOf({ expression })).toBe(gives);
	});

	it('of two types are not compared', () => {
		expect(environmentOf({ isExtended: true }).check('card == hand').valid).toBe(false);
	});
});

it('is still what the library lacks', () => {
	expect(environmentOf({ isExtended: false }).check('card == same').valid).toBe(false);
	expect(resultOf({ expression: 'card in [same]', isExtended: false })).toBe(false);
});
