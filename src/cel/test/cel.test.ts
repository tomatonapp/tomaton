/**
 * From a tomaton's type declarations to what CEL knows: what CEL is told (each
 * struct as a name and its fields, each variable as a name and a type, each
 * function the system provides as its signatures), and what it then says
 * about expressions.
 */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { makeTypeParser } from '../../types/parser.ts';
import { type TomatonTypeDeclarations, cardTomaton, markGrid, oddWord } from '../../types/test/tomatons.ts';
import { type Type, typeName } from '../../types/type.ts';
import { type Cel, type CelDefinition, compileExpression, hasImpureFunctions, declarationOf, evaluateCompiled, evaluateCompiledImpure, celDefinitionWithImpureFunctions, makeCel, makeCelDefinition, celDefinitionWith, toCel } from '../cel.ts';
import { fromCel } from '../convert.ts';
import { seedRandom } from '../random.ts';

/** Reads a tomaton's declarations, by the name each is given. */
const read = ({ defs, declarations }: TomatonTypeDeclarations) =>
	Effect.runSync(
		Effect.gen(function* () {
			const parser = yield* makeTypeParser(defs);
			const types: Record<string, Type> = {};
			for (const [name, declared] of Object.entries(declarations)) {
				types[name] = yield* parser.parse({ declared, path: name, name });
			}
			return { types, structs: parser.structs };
		}),
	);

/** Reads a tomaton's declarations and gives CEL its struct types, as the validator does. */
const given = (tomaton: TomatonTypeDeclarations) => {
	const { types, structs } = read(tomaton);
	return { types, structs, cel: makeCel(structs) };
};

const INT: Type = { kind: 'int' };
const ACTORS: Type = { kind: 'list', items: INT };

/** The type CEL gives an expression, or `refused: <why>`. `withImpureFunctions` compiles it as the value of an assign is, where `shuffle` and `random` are known. */
const typed = ({ cel, variables, expression, withImpureFunctions = false }: { readonly cel: Cel; readonly variables: Readonly<Record<string, Type>>; readonly expression: string; readonly withImpureFunctions?: boolean }): string => {
	const celDefinition = withImpureFunctions ? celDefinitionWithImpureFunctions(makeCelDefinition({ cel, variables })) : makeCelDefinition({ cel, variables });
	return Effect.runSync(compileExpression({ celDefinition, expression }).pipe(Effect.match({ onSuccess: (compiled) => compiled.type, onFailure: (error) => `refused: ${error.message}` })));
};

/** A variable as CEL is told it: its name and its type in CEL's spelling. */
const spelled = (variables: Readonly<Record<string, Type>>): Readonly<Record<string, string>> =>
	Object.fromEntries(Object.entries(variables).map(([name, type]) => [name, typeName(type)]));

describe('what CEL is told about the types of a tomaton', () => {
	it('the grid of marks', () => {
		// In the tomaton: $defs has Actor (integer 0 to 1), Mark (X or O) and Cell ('', X or O).
		// None is a struct, so none is declared to CEL; each is `int` or `string` where it is used.
		expect(given(markGrid).structs.map(declarationOf)).toEqual([
			{ name: 'Context', fields: { cells: 'list<string>', marks: 'list<string>', currentActorIndex: 'int', highestScoringActorIndex: 'int' } },
			{ name: 'Action', fields: { cell: 'int' } },
			{ name: 'View', fields: { cells: 'list<string>', myMark: 'string', isCurrentActor: 'bool' } },
		]);
	});

	it('Odd Word', () => {
		// `WordPair` and `OddWordAction` are structs in `$defs`: each is declared under its own name, before `Context`.
		// The action is a `$ref` to `OddWordAction`, so it is not declared again.
		expect(given(oddWord()).structs.map(declarationOf)).toEqual([
			{ name: 'WordPair', fields: { majority: 'string', minority: 'string' } },
			{ name: 'OddWordAction', fields: { target: 'int' } },
			{ name: 'Context', fields: { pairs: 'list<WordPair>', odd: 'int', words: 'list<string>', ready: 'list<bool>', votes: 'list<int>', oddCaught: 'bool' } },
			{ name: 'View', fields: { ready: 'list<bool>', myWord: 'string', myVote: 'int', words: 'list<string>', votes: 'list<int>', odd: 'int', oddCaught: 'bool' } },
			{ name: 'Info', fields: { voting: 'bool', myWord: 'string' } },
		]);
	});

	it('a card tomaton', () => {
		// `Hand` is a list of `Card`, so it is not declared: it is `list<Card>` where it is used.
		// `lastTrick` is a struct written inline, declared under a name made from where it is.
		expect(given(cardTomaton).structs.map(declarationOf)).toEqual([
			{ name: 'Card', fields: { suit: 'string', rank: 'int' } },
			{ name: 'Context_lastTrick', fields: { highestScoringActorIndex: 'int', cards: 'list<Card>' } },
			{ name: 'Context', fields: { deck: 'list<Card>', hands: 'list<list<Card>>', scores: 'list<int>', lastTrick: 'Context_lastTrick' } },
		]);
	});

	it('the variables of a state of the main function in the grid of marks', () => {
		const { types } = given(markGrid);
		const variables = { context: types.Context!, actors: ACTORS, actorIndex: INT, action: types.Action! };
		expect(spelled(variables)).toEqual({ context: 'Context', actors: 'list<int>', actorIndex: 'int', action: 'Action' });
	});
});

describe('what CEL then knows about expressions', () => {
	describe('the grid of marks, in a state of the main function', () => {
		const { cel, types } = given(markGrid);
		const variables = { context: types.Context!, actors: ACTORS, actorIndex: INT, action: types.Action! };

		it.each([
			['context', 'Context'],
			['context.cells', 'list<string>'],
			['context.cells[action.cell]', 'string'],
			["context.cells[action.cell] == ''", 'bool'],
			['context.marks[actorIndex]', 'string'],
			['context.currentActorIndex == actorIndex', 'bool'],
			['(context.currentActorIndex + 1) % size(actors)', 'int'],
			["context.cells.all(cell, cell != '')", 'bool'],
			["context.cells.map(cell, cell == 'X')", 'list<bool>'],
			["context.cells.filter(cell, cell != '')", 'list<string>'],
			// Mistakes, caught from the types alone, before any tomaton is run.
			['context.grid', 'refused: No such key: grid'],
			['action.row', 'refused: No such key: row'],
			['context.cells[0] + 1', 'refused: no such overload: string + int'],
			['context.cells["a"]', "refused: List index must be int, got 'string'"],
			['context.currentActorIndex + 1.5', 'refused: no such overload: int + double'],
		])('%s  is  %s', (expression, expected) => {
			expect(typed({ cel, variables, expression })).toBe(expected);
		});
	});

	describe('a card tomaton', () => {
		const { cel, types } = given(cardTomaton);
		const variables = { context: types.Context!, actors: ACTORS };

		it.each([
			['context.deck[0]', 'Card'],
			['context.deck[0].rank', 'int'],
			['context.hands[0]', 'list<Card>'],
			['context.hands[0][1].suit', 'string'],
			['context.scores[0]', 'int'],
			['context.lastTrick', 'Context_lastTrick'],
			['context.lastTrick.cards', 'list<Card>'],
			['context.lastTrick.cards.map(card, card.rank)', 'list<int>'],
			['context.hands.map(hand, size(hand))', 'list<int>'],
			['context.deck.exists(card, card.rank == 13)', 'bool'],
			// Two cards can be compared, because `==` is registered for every struct type.
			['context.deck[0] == context.deck[1]', 'bool'],
			['context.deck[0] == context.lastTrick', 'refused: no such overload: Card == Context_lastTrick'],
			['context.deck[0].colour', 'refused: No such key: colour'],
			['context.hands[0].rank', "refused: List index must be int, got 'string'"],
		])('%s  is  %s', (expression, expected) => {
			expect(typed({ cel, variables, expression })).toBe(expected);
		});
	});

	describe('Odd Word, in a state of the main function', () => {
		const { cel, types } = given(oddWord());
		const variables = { context: types.Context!, actors: ACTORS, actorIndex: INT, action: types.Action! };

		it.each([
			['action.target', 'int'],
			['context.pairs[0].majority', 'string'],
			['context.pairs.map(pair, pair.minority)', 'list<string>'],
			['context.votes[actorIndex] == -1 && action.target != actorIndex', 'bool'],
			['context.votes.filter(vote, vote == context.odd)', 'list<int>'],
		])('%s  is  %s', (expression, expected) => {
			expect(typed({ cel, variables, expression })).toBe(expected);
		});
	});

	it('a variable an expression was not given is unknown to it', () => {
		const { cel, types } = given(markGrid);
		expect(typed({ cel, variables: { context: types.Context! }, expression: 'actorIndex == 0' })).toBe('refused: Unknown variable: actorIndex');
	});
});

describe('what CEL knows about the functions the system provides', () => {
	const { cel, types } = given(cardTomaton);
	const variables = { context: types.Context!, actors: ACTORS };

	describe('in a CEL definition that may call the impure functions, as the value of an assign is', () => {
		it.each([
			// `shuffle` gives back a list of whatever it was given.
			['shuffle(context.deck)', 'list<Card>'],
			['shuffle(context.deck)[0].rank', 'int'],
			['shuffle(actors)', 'list<int>'],
			['random(1, 6)', 'int'],
			['actors.map(p, random(1, 6))', 'list<int>'],
			// Mistakes, caught from the signatures alone.
			['shuffle(context.lastTrick)', "refused: found no matching overload for 'shuffle(Context_lastTrick)'"],
			["random('a', 6)", "refused: found no matching overload for 'random(string, int)'"],
			// The pure functions are known here too.
			['sum(shuffle(actors))', 'int'],
		])('%s  is  %s', (expression, expected) => {
			expect(typed({ cel, variables, expression, withImpureFunctions: true })).toBe(expected);
		});
	});

	describe('in any other CEL definition', () => {
		it.each([
			// `sum` totals whole numbers or fractions, and gives back the same kind.
			['sum(context.deck.map(card, card.rank))', 'int'],
			['sum(context.hands.map(hand, size(hand)))', 'int'],
			['sum([1.5, 2.5])', 'double'],
			['sum(context.deck.map(card, card.rank)) <= 21', 'bool'],
			['sum(context.deck)', "refused: found no matching overload for 'sum(list<Card>)'"],
			// The impure functions are not known at all, like a function that does not exist.
			['shuffle(context.deck)', "refused: found no matching overload for 'shuffle(list<Card>)'"],
			['random(1, 6)', "refused: found no matching overload for 'random(int, int)'"],
			['actors.map(p, random(1, 6))', "refused: found no matching overload for 'random(int, int)'"],
			// A tomaton has no functions of its own.
			['lowest(context.deck)', "refused: found no matching overload for 'lowest(list<Card>)'"],
		])('%s  is  %s', (expression, expected) => {
			expect(typed({ cel, variables, expression })).toBe(expected);
		});
	});

	it('a CEL definition that may call the impure functions keeps that when it is given more variables', () => {
		const celDefinition = celDefinitionWith({ celDefinition: celDefinitionWithImpureFunctions(makeCelDefinition({ cel, variables })), variables: { actorIndex: INT } });
		expect(Effect.runSync(compileExpression({ celDefinition, expression: 'random(0, actorIndex)' })).type).toBe('int');
	});
});

describe('what plain CEL offers in place of functions of our own', () => {
	const { cel, types } = given(cardTomaton);
	const variables = { context: types.Context!, actors: ACTORS };
	const ranks = 'context.hands[0].map(card, card.rank)';

	it.each([
		['a name for a value inside one expression', `cel.bind(top, ${ranks}.filter(r, ${ranks}.all(other, other <= r)), size(top))`, 'int'],
		['the largest of a list', `${ranks}.filter(r, ${ranks}.all(other, other <= r))[0]`, 'int'],
		['how many items pass a test', `${ranks}.filter(r, r > 10).size()`, 'int'],
	])('%s', (_label, expression, expected) => {
		expect(typed({ cel, variables, expression })).toBe(expected);
	});
});

describe('a CEL definition', () => {
	const { cel, types } = given(markGrid);
	const context = types.Context!;

	it('holds the variables it was made with', () => {
		expect(makeCelDefinition({ cel, variables: { context, actors: ACTORS } }).variables).toEqual({ context, actors: ACTORS });
	});

	it('gives a new CEL definition when variables are added, and is not changed itself', () => {
		const state = makeCelDefinition({ cel, variables: { context } });
		const action = celDefinitionWith({ celDefinition: state, variables: { actorIndex: INT } });
		expect(Object.keys(action.variables)).toEqual(['context', 'actorIndex']);
		expect(Object.keys(state.variables)).toEqual(['context']);
		expect(typed({ cel, variables: action.variables, expression: 'context.currentActorIndex == actorIndex' })).toBe('bool');
		expect(typed({ cel, variables: state.variables, expression: 'context.currentActorIndex == actorIndex' })).toBe('refused: Unknown variable: actorIndex');
	});

	it('lets a variable that is added replace one of the same name', () => {
		const celDefinition = celDefinitionWith({ celDefinition: makeCelDefinition({ cel, variables: { currentActorIndex: INT } }), variables: { currentActorIndex: { kind: 'string' } } });
		expect(Effect.runSync(compileExpression({ celDefinition, expression: 'currentActorIndex' })).type).toBe('string');
	});

	it('gives a new CEL definition when the impure functions are allowed, and is not changed itself', () => {
		const plain = makeCelDefinition({ cel, variables: { actors: ACTORS } });
		const assignValue = celDefinitionWithImpureFunctions(plain);
		expect(Effect.runSync(compileExpression({ celDefinition: assignValue, expression: 'shuffle(actors)' })).type).toBe('list<int>');
		expect(typed({ cel, variables: plain.variables, expression: 'shuffle(actors)' })).toBe("refused: found no matching overload for 'shuffle(list<int>)'");
	});

	it('does not share variables with another CEL definition of the same tomaton', () => {
		const first = makeCelDefinition({ cel, variables: { a: INT } });
		const second = makeCelDefinition({ cel, variables: { b: INT } });
		expect(Effect.runSync(compileExpression({ celDefinition: first, expression: 'a' })).type).toBe('int');
		expect(Effect.runSync(Effect.flip(compileExpression({ celDefinition: second, expression: 'a' }))).message).toBe('Unknown variable: a');
	});
});

describe('a compiled expression', () => {
	const { cel, types } = given(markGrid);
	const celDefinition = makeCelDefinition({ cel, variables: { context: types.Context!, actors: ACTORS, actorIndex: INT } });
	const compiled = (expression: string) => Effect.runSync(compileExpression({ celDefinition, expression }));

	it('keeps the expression as it was written', () => {
		expect(compiled('context.currentActorIndex  ==  actorIndex').source).toBe('context.currentActorIndex  ==  actorIndex');
	});

	it('has the place it names, when it names one', () => {
		expect(compiled('context.cells[actorIndex]').place).toEqual({ root: 'context', segments: [{ field: 'cells' }, { at: 'actorIndex' }] });
		expect(compiled('context.currentActorIndex + 1').place).toBeUndefined();
	});

	it.each([
		['1 + 2', 'int'],
		['1.5', 'double'],
		["'X'", 'string'],
		['true', 'bool'],
		['[1, 2]', 'list<int>'],
		["['X', 'O']", 'list<string>'],
		['null', 'null'],
		// An empty list has no item type of its own; where it is used decides.
		['[]', 'list<T>'],
		['dyn(1)', 'dyn'],
	])('%s  is  %s', (expression, expected) => {
		expect(compiled(expression).type).toBe(expected);
	});
});

describe('an expression that does not compile', () => {
	const { cel, types } = given(markGrid);
	const variables = { context: types.Context!, actors: ACTORS };

	it.each([
		['context.currentActorIndex +', 'refused: Unexpected token: EOF'],
		['(context.currentActorIndex', 'refused: Expected RPAREN, got EOF'],
		["context.currentActorIndex == 'X'", 'refused: no such overload: int == string'],
		["true ? 1 : 'one'", "refused: Ternary branches must have the same type, got 'int' and 'string'"],
		["[1, 'one']", "refused: List elements must have the same type, expected type 'int' but found 'string'"],
		['context.currentActorIndex.size()', "refused: found no matching overload for 'int.size()'"],
	])('%s  is  %s', (expression, expected) => {
		expect(typed({ cel, variables, expression })).toBe(expected);
	});

	it('is refused past 2,000 characters, before CEL reads it', () => {
		const long = (length: number) => `${'1 + '.repeat((length - 1) / 4)}1`.padEnd(length, ' ');
		expect(typed({ cel, variables, expression: long(2_000) })).toBe('int');
		expect(typed({ cel, variables, expression: long(2_001) })).toBe('refused: expression is longer than 2000 characters');
	});

	it.each([
		['more than 100 items written out in a list', `[${Array(101).fill('1').join(', ')}]`],
		['more than 16 arguments in a call', `sum(${Array(17).fill('1').join(', ')})`],
		['brackets nested past 64 levels', `${'('.repeat(70)}1${')'.repeat(70)}`],
	])('is refused for its size: %s', (_label, expression) => {
		expect(typed({ cel, variables, expression })).toMatch(/^refused: /);
	});

	it('fails with a `CelError` holding one line', () => {
		const error = Effect.runSync(Effect.flip(compileExpression({ celDefinition: makeCelDefinition({ cel, variables }), expression: 'context.nowhere' })));
		expect(error._tag).toBe('CelError');
		expect(error.message).toBe('No such key: nowhere');
	});
});

describe('structs of a tomaton, in expressions', () => {
	const { cel, types } = given(cardTomaton);
	const variables = { context: types.Context! };

	it.each([
		// CEL has no equality for types of our own; `Cel` registers one for every struct type of the tomaton.
		['context.deck[0] == context.deck[1]', 'bool'],
		['context.deck[0] != context.deck[1]', 'bool'],
		['context.deck[0] in context.deck', 'bool'],
		['context.lastTrick == context.lastTrick', 'bool'],
		['context.deck[0] == context.lastTrick', 'refused: no such overload: Card == Context_lastTrick'],
		['context.deck[0] == 1', 'refused: no such overload: Card == int'],
		['context.deck[0] < context.deck[1]', 'refused: no such overload: Card < Card'],
	])('%s  is  %s', (expression, expected) => {
		expect(typed({ cel, variables, expression })).toBe(expected);
	});

	it('cannot be made in an expression: CEL has no way to write one', () => {
		expect(typed({ cel, variables, expression: "Card{rank: 1, suit: 'hearts'}" })).toMatch(/^refused: /);
	});

	it('are known to CEL only when `Cel` was given them: without, a field of one cannot be read', () => {
		const untold = makeCel([]);
		expect(typed({ cel: untold, variables, expression: 'context.deck' })).toMatch(/^refused: /);
		expect(typed({ cel, variables, expression: 'context.deck' })).toBe('list<Card>');
	});
});

describe('running an expression', () => {
	const { cel, types } = given(cardTomaton);
	const context = types.Context!;
	const celDefinition = makeCelDefinition({ cel, variables: { context, actors: ACTORS } });
	const tomaton = {
		deck: [
			{ suit: 'hearts', rank: 1 },
			{ suit: 'spades', rank: 13 },
			{ suit: 'hearts', rank: 7 },
		],
		hands: [[{ suit: 'spades', rank: 2 }], []],
		scores: [5, 9],
		lastTrick: { highestScoringActorIndex: 1, cards: [] },
	};
	/** The values of the CEL definition's variables in CEL's form, made once, as an advance of the engine makes them. */
	const values = { context: Effect.runSync(toCel({ cel, value: tomaton, type: context })), actors: [0n, 1n] };
	const run = (expression: string): unknown => Effect.runSync(Effect.flatMap(compileExpression({ celDefinition, expression }), (compiled) => evaluateCompiled({ compiled, values })));
	const failure = (expression: string): string => Effect.runSync(Effect.flip(Effect.flatMap(compileExpression({ celDefinition, expression }), (compiled) => evaluateCompiled({ compiled, values })))).message;

	it.each<readonly [string, unknown]>([
		// Whole numbers are BigInt in CEL's form; text, fractions and true or false are as in JSON.
		['context.scores[0] + 1', 6n],
		['size(context.deck)', 3n],
		['context.deck[1].suit', 'spades'],
		['context.deck[0].rank < context.deck[1].rank', true],
		['context.lastTrick.highestScoringActorIndex == 1', true],
		['context.scores.map(score, score * 2)', [10n, 18n]],
		['context.deck.filter(card, card.suit == \'hearts\').map(card, card.rank)', [1n, 7n]],
		['actors.map(p, context.scores[p])', [5n, 9n]],
		['context.hands.map(hand, size(hand))', [1n, 0n]],
		['context.scores + [1]', [5n, 9n, 1n]],
		['cel.bind(best, context.scores.filter(s, context.scores.all(o, o <= s))[0], best)', 9n],
		['1.5 + 1.0', 2.5],
		['context.deck.exists(card, card.rank == 13) ? \'king\' : \'none\'', 'king'],
	])('%s', (expression, expected) => {
		expect(run(expression)).toEqual(expected);
	});

	it('gives a struct as an instance of its class, which `fromCel` makes JSON of', () => {
		const card = run('context.deck[2]');
		expect(Object.getPrototypeOf(card)).not.toBe(Object.prototype);
		expect(Effect.runSync(fromCel({ value: card, type: types.Context!.kind === 'struct' ? (context as any).fields.deck.items : context }))).toEqual({ suit: 'hearts', rank: 7 });
	});

	it('compares structs by what they hold, with the `==` registered for each struct type', () => {
		expect(run('context.deck[0] == context.deck[0]')).toBe(true);
		expect(run('context.deck[0] == context.deck[2]')).toBe(false);
		expect(run('context.deck[2] in context.deck')).toBe(true);
		expect(run('context.hands[0][0] in context.deck')).toBe(false);
	});

	it.each<readonly [string, string]>([
		['context.deck[5].rank', 'No such key: index out of bounds, index 5 >= size 3'],
		['context.scores[-1]', 'No such key: index out of bounds, index -1 < 0'],
		['context.scores[0] / 0', 'division by zero'],
		['context.scores[0] % 0', 'modulo by zero'],
		['9223372036854775807 + context.scores[0]', 'integer overflow: 9223372036854775812'],
		['sum([9223372036854775807, context.scores[0]])', 'integer overflow: 9223372036854775812'],
		// `&&` does not hide a failure on its right when its left does not decide.
		['size(context.deck) > 0 && context.deck[9].rank == 1', 'No such key: index out of bounds, index 9 >= size 3'],
	])('%s  fails with one line: %s', (expression, expected) => {
		expect(failure(expression)).toBe(expected);
	});

	it('does not run the right of `&&` when the left decides', () => {
		expect(run('size(context.deck) > 5 && context.deck[9].rank == 1')).toBe(false);
	});

	it('refuses a value that is not in CEL\'s form, such as the JSON it was made from', () => {
		const compiled = Effect.runSync(compileExpression({ celDefinition, expression: 'context.scores[0] + 1' }));
		expect(Effect.runSync(Effect.flip(evaluateCompiled({ compiled, values: { context: tomaton, actors: [0n, 1n] } })))._tag).toBe('CelError');
	});

	it('does not change the values it is given', () => {
		const before = JSON.stringify(Effect.runSync(fromCel({ value: values.context, type: context })));
		run('context.scores.map(score, score + 1)');
		run('context.deck + context.deck');
		expect(JSON.stringify(Effect.runSync(fromCel({ value: values.context, type: context })))).toBe(before);
	});
});

describe('toCel', () => {
	const { cel, types } = given(cardTomaton);

	it('makes instances of the classes this `Cel` registered, which another `Cel` would not accept', () => {
		const card = { suit: 'hearts', rank: 3 };
		const cardType = (types.Context as any).fields.deck.items as Type;
		const mine = Effect.runSync(toCel({ cel, value: card, type: cardType }));
		const other = given(cardTomaton);
		const celDefinitionOf = (which: Cel) => makeCelDefinition({ cel: which, variables: { card: (which === cel ? cardType : (other.types.Context as any).fields.deck.items) as Type } });
		expect(Effect.runSync(Effect.flatMap(compileExpression({ celDefinition: celDefinitionOf(cel), expression: 'card.rank' }), (compiled) => evaluateCompiled({ compiled, values: { card: mine } })))).toBe(3n);
		expect(Effect.runSync(Effect.flip(Effect.flatMap(compileExpression({ celDefinition: celDefinitionOf(other.cel), expression: 'card.rank' }), (compiled) => evaluateCompiled({ compiled, values: { card: mine } }))))._tag).toBe('CelError');
	});

	it('fails, and does not throw, for a value that is not what its type says', () => {
		expect(Effect.runSync(Effect.flip(toCel({ cel, value: 1.5, type: INT })))._tag).toBe('CelError');
	});
});

describe('running an expression that may call the impure functions', () => {
	const { cel, types } = given(cardTomaton);
	const context = types.Context!;
	const assignValue = celDefinitionWithImpureFunctions(makeCelDefinition({ cel, variables: { context, actors: ACTORS } }));
	const tomaton = { deck: [1, 2, 3, 4, 5, 6, 7, 8].map((rank) => ({ suit: 'hearts', rank })), hands: [], scores: [0, 0], lastTrick: { highestScoringActorIndex: 0, cards: [] } };
	const values = { context: Effect.runSync(toCel({ cel, value: tomaton, type: context })), actors: [0n, 1n, 2n, 3n] };
	const random = seedRandom([1, 2, 3, 4]);
	const drawn = ({ expression, from = random }: { readonly expression: string; readonly from?: typeof random }) =>
		Effect.runSync(Effect.flatMap(compileExpression({ celDefinition: assignValue, expression }), (compiled) => evaluateCompiledImpure({ compiled, values, random: from })));

	it('gives the value and the random state after', () => {
		const { value, state } = drawn({ expression: 'random(1, 6)' });
		expect(typeof value).toBe('bigint');
		expect(value as bigint).toBeGreaterThanOrEqual(1n);
		expect(value as bigint).toBeLessThanOrEqual(6n);
		expect(state).not.toEqual(random);
	});

	it('gives the same value and state for the same state, however often it is run', () => {
		expect(drawn({ expression: 'shuffle(context.deck).map(card, card.rank)' })).toEqual(drawn({ expression: 'shuffle(context.deck).map(card, card.rank)' }));
	});

	it('goes on from the state it is given: the next draw differs', () => {
		const first = drawn({ expression: 'random(0, 1000000)' });
		const second = drawn({ expression: 'random(0, 1000000)', from: first.state });
		expect(second.value).not.toBe(first.value);
	});

	it('draws once for each call, in the order the calls are made', () => {
		const each = drawn({ expression: 'actors.map(p, random(0, 1000000))' });
		expect(new Set(each.value as Array<bigint>).size).toBe(4);
		// Four draws one after another reach the same state as four in one expression.
		let state = random;
		const oneByOne: Array<unknown> = [];
		for (let draw = 0; draw < 4; draw++) {
			const next = drawn({ expression: 'random(0, 1000000)', from: state });
			oneByOne.push(next.value);
			state = next.state;
		}
		expect(each.value).toEqual(oneByOne);
		expect(each.state).toEqual(state);
	});

	it('shuffles a list of structs, keeping every one', () => {
		const { value } = drawn({ expression: 'shuffle(context.deck).map(card, card.rank)' });
		expect([...(value as Array<bigint>)].sort()).toEqual([1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n]);
		expect(value).not.toEqual([1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n]);
	});

	it('gives back the state unchanged when nothing drew', () => {
		expect(drawn({ expression: 'size(context.deck) + 1' })).toEqual({ value: 9n, state: random });
	});

	it('fails with what the function says for a range it cannot draw from', () => {
		const failed = Effect.runSync(Effect.flip(Effect.flatMap(compileExpression({ celDefinition: assignValue, expression: 'random(6, 1)' }), (compiled) => evaluateCompiledImpure({ compiled, values, random }))));
		expect(failed.message).toBe('random(6, 1): the first number must not be greater than the second');
	});

	it('cannot be run without a random state: `evaluateCompiled` refuses a call that draws', () => {
		const compiled = Effect.runSync(compileExpression({ celDefinition: assignValue, expression: 'random(1, 6)' }));
		expect(Effect.runSync(Effect.flip(evaluateCompiled({ compiled, values }))).message).toBe('`shuffle` and `random` can be run only with the random state of a session');
	});

	it('keeps no random state once the expression has run, whether it gave a value or failed', () => {
		const draws = Effect.runSync(compileExpression({ celDefinition: assignValue, expression: 'random(1, 6)' }));
		const fails = Effect.runSync(compileExpression({ celDefinition: assignValue, expression: 'random(6, 1)' }));
		Effect.runSync(evaluateCompiledImpure({ compiled: draws, values, random }));
		expect(Effect.runSync(Effect.flip(evaluateCompiled({ compiled: draws, values }))).message).toContain('only with the random state of a session');
		Effect.runSync(Effect.flip(evaluateCompiledImpure({ compiled: fails, values, random })));
		expect(Effect.runSync(Effect.flip(evaluateCompiled({ compiled: draws, values }))).message).toContain('only with the random state of a session');
	});
});

describe('where the random state is while an expression runs', () => {
	const { cel } = given(markGrid);
	const plain = makeCelDefinition({ cel, variables: { actors: ACTORS } });
	const compiledIn = ({ celDefinition, expression }: { readonly celDefinition: typeof plain; readonly expression: string }) => Effect.runSync(compileExpression({ celDefinition, expression }));
	const values = { actors: [0n, 1n, 2n] };
	const random = seedRandom([1, 2, 3, 4]);

	it('is a place of its own for each expression that may draw, and there is none for one that may not', () => {
		const first = compiledIn({ celDefinition: celDefinitionWithImpureFunctions(plain), expression: 'random(1, 6)' });
		const second = compiledIn({ celDefinition: celDefinitionWithImpureFunctions(plain), expression: 'shuffle(actors)' });
		expect(first.drawing).toEqual({ state: undefined });
		expect(second.drawing).toEqual({ state: undefined });
		expect(first.drawing).not.toBe(second.drawing);
		expect(compiledIn({ celDefinition: plain, expression: 'size(actors)' }).drawing).toBeUndefined();
	});

	it('is not in the `Cel`: two expressions of one tomaton draw without one touching what the other is given', () => {
		const first = compiledIn({ celDefinition: celDefinitionWithImpureFunctions(plain), expression: 'random(0, 1000000)' });
		const second = compiledIn({ celDefinition: celDefinitionWithImpureFunctions(plain), expression: 'random(0, 1000000) + 0' });
		const alone = Effect.runSync(evaluateCompiledImpure({ compiled: first, values, random }));
		Effect.runSync(evaluateCompiledImpure({ compiled: second, values, random: seedRandom([9]) }));
		expect(Effect.runSync(evaluateCompiledImpure({ compiled: first, values, random }))).toEqual(alone);
	});

	it('is given back as it was by an expression compiled where nothing may draw', () => {
		const compiled = compiledIn({ celDefinition: plain, expression: 'size(actors)' });
		expect(Effect.runSync(evaluateCompiledImpure({ compiled, values, random }))).toEqual({ value: 3n, state: random });
	});
});

describe('what is made here is data', () => {
	const { cel } = given(markGrid);
	const celDefinition = makeCelDefinition({ cel, variables: { actors: ACTORS } });

	it('a `Cel` is what the library was told, and the class of each struct', () => {
		expect(Object.keys(cel)).toEqual(['base', 'classes']);
		expect(cel.classes.size).toBe(given(markGrid).structs.length);
	});

	it('a CEL definition is its `Cel`, its variables, its functions, what it compiled, and the one it was made from', () => {
		expect(Object.keys(celDefinition)).toEqual(['cel', 'variables', 'functions', 'compiled', 'parent']);
		expect(celDefinition.cel).toBe(cel);
		expect(celDefinition.functions).toEqual(['sum']);
		expect(celDefinition.parent).toBeUndefined();
	});

	it('one with the impure functions lists them after the others, and has the same keys', () => {
		const withImpure = celDefinitionWithImpureFunctions(celDefinition);
		expect(Object.keys(withImpure)).toEqual(Object.keys(celDefinition));
		expect(withImpure.functions).toEqual(['sum', 'shuffle', 'random']);
		expect([hasImpureFunctions(celDefinition), hasImpureFunctions(withImpure)]).toEqual([false, true]);
	});

	it('a CEL definition keeps what was compiled in it where anyone can see it, by the text', () => {
		const fresh = makeCelDefinition({ cel, variables: { actors: ACTORS } });
		expect(fresh.compiled.size).toBe(0);
		const compiled = Effect.runSync(compileExpression({ celDefinition: fresh, expression: 'size(actors)' }));
		expect([...fresh.compiled]).toEqual([['size(actors)', compiled]]);
	});

	it('a compiled expression is its text, its type, its place, and what the library made of it', () => {
		const compiled = Effect.runSync(compileExpression({ celDefinition, expression: 'size(actors)' }));
		expect(Object.keys(compiled)).toEqual(['source', 'type', 'place', 'parsed', 'drawing']);
		expect([compiled.source, compiled.type, compiled.place]).toEqual(['size(actors)', 'int', undefined]);
	});

	it('none of the three holds a function of ours: the only one is the expression the library parsed', () => {
		const compiled = Effect.runSync(compileExpression({ celDefinition, expression: 'size(actors)' }));
		const functionsIn = (thing: object) => Object.entries(thing).filter(([, value]) => typeof value === 'function').map(([key]) => key);
		expect([functionsIn(cel), functionsIn(celDefinition), functionsIn(compiled)]).toEqual([[], [], ['parsed']]);
	});
});

describe('a CEL definition remembers what it compiled', () => {
	const { cel, types } = given(markGrid);
	const context = types.Context!;

	it('gives the very same compiled expression for the same text', () => {
		const celDefinition = makeCelDefinition({ cel, variables: { context } });
		expect(Effect.runSync(compileExpression({ celDefinition, expression: 'context.currentActorIndex + 1' }))).toBe(Effect.runSync(compileExpression({ celDefinition, expression: 'context.currentActorIndex + 1' })));
	});

	it('compiles again when the text differs, even by a space', () => {
		const celDefinition = makeCelDefinition({ cel, variables: { context } });
		expect(Effect.runSync(compileExpression({ celDefinition, expression: 'context.currentActorIndex  + 1' }))).not.toBe(Effect.runSync(compileExpression({ celDefinition, expression: 'context.currentActorIndex + 1' })));
	});

	it('does not remember a text that failed: asked again, it fails again', () => {
		const celDefinition = makeCelDefinition({ cel, variables: { context } });
		expect(Effect.runSync(Effect.flip(compileExpression({ celDefinition, expression: 'context.nowhere' }))).message).toBe('No such key: nowhere');
		expect(Effect.runSync(Effect.flip(compileExpression({ celDefinition, expression: 'context.nowhere' }))).message).toBe('No such key: nowhere');
	});

	it('remembers for itself only: another CEL definition compiles the same text again, since the text can mean something else there', () => {
		const asInt = makeCelDefinition({ cel, variables: { value: INT } });
		const asText = makeCelDefinition({ cel, variables: { value: { kind: 'string' } } });
		const first = Effect.runSync(compileExpression({ celDefinition: asInt, expression: 'value' }));
		expect(Effect.runSync(compileExpression({ celDefinition: asText, expression: 'value' }))).not.toBe(first);
		expect([first.type, Effect.runSync(compileExpression({ celDefinition: asText, expression: 'value' })).type]).toEqual(['int', 'string']);
		// A CEL definition with more variables is another CEL definition.
		expect(Effect.runSync(compileExpression({ celDefinition: celDefinitionWith({ celDefinition: asInt, variables: { other: INT } }), expression: 'value' }))).not.toBe(first);
	});

	it('does not share what it compiled with one that has other variables, also when it was made from it', () => {
		const plain = makeCelDefinition({ cel, variables: { actors: ACTORS } });
		expect(celDefinitionWith({ celDefinition: plain, variables: { actorIndex: INT } }).parent).toBeUndefined();
	});
});

describe('a CEL definition with the impure functions is made from another, which is its parent', () => {
	const { cel } = given(markGrid);
	const compiledIn = ({ celDefinition, expression }: { readonly celDefinition: CelDefinition; readonly expression: string }) => Effect.runSync(compileExpression({ celDefinition, expression }));

	it('is a new one each time it is made, with the same variables and the one it was made from as its parent', () => {
		const plain = makeCelDefinition({ cel, variables: { actors: ACTORS } });
		const withImpure = celDefinitionWithImpureFunctions(plain);
		expect(withImpure).not.toBe(celDefinitionWithImpureFunctions(plain));
		expect([withImpure.parent, withImpure.variables, withImpure.cel]).toEqual([plain, plain.variables, plain.cel]);
		expect(withImpure.parent).toBe(plain);
	});

	it('is given back as it is when it has them already', () => {
		const withImpure = celDefinitionWithImpureFunctions(makeCelDefinition({ cel, variables: { actors: ACTORS } }));
		expect(celDefinitionWithImpureFunctions(withImpure)).toBe(withImpure);
	});

	it('leaves the one it was made from as it was: `shuffle` and `random` are still unknown there', () => {
		const plain = makeCelDefinition({ cel, variables: { actors: ACTORS } });
		celDefinitionWithImpureFunctions(plain);
		expect(plain.functions).toEqual(['sum']);
		expect(Effect.runSync(Effect.flip(compileExpression({ celDefinition: plain, expression: 'shuffle(actors)' })))._tag).toBe('CelError');
	});

	it('finds what its parent compiled: the very same compiled expression', () => {
		const plain = makeCelDefinition({ cel, variables: { actors: ACTORS } });
		const kept = compiledIn({ celDefinition: plain, expression: 'size(actors)' });
		expect(compiledIn({ celDefinition: celDefinitionWithImpureFunctions(plain), expression: 'size(actors)' })).toBe(kept);
	});

	it('compiles in its parent first, which keeps it: one made later finds it there, and it itself keeps nothing', () => {
		const plain = makeCelDefinition({ cel, variables: { actors: ACTORS } });
		const first = celDefinitionWithImpureFunctions(plain);
		const compiled = compiledIn({ celDefinition: first, expression: 'size(actors)' });
		expect(plain.compiled.get('size(actors)')).toBe(compiled);
		expect(first.compiled.size).toBe(0);
		expect(compiledIn({ celDefinition: celDefinitionWithImpureFunctions(plain), expression: 'size(actors)' })).toBe(compiled);
		// It needs nothing that was added, so it has no slot to draw from.
		expect(compiled.drawing).toBeUndefined();
	});

	it('compiles for itself only what needs the functions that were added: its parent keeps nothing of it', () => {
		const plain = makeCelDefinition({ cel, variables: { actors: ACTORS } });
		const withImpure = celDefinitionWithImpureFunctions(plain);
		const compiled = compiledIn({ celDefinition: withImpure, expression: 'shuffle(actors)' });
		expect(compiled.type).toBe('list<int>');
		expect(withImpure.compiled.get('shuffle(actors)')).toBe(compiled);
		expect(plain.compiled.size).toBe(0);
		// Kept, it gives the same one again. Made again, it compiles again: what it compiled went with it.
		expect(compiledIn({ celDefinition: withImpure, expression: 'shuffle(actors)' })).toBe(compiled);
		expect(compiledIn({ celDefinition: celDefinitionWithImpureFunctions(plain), expression: 'shuffle(actors)' })).not.toBe(compiled);
	});

	it('fails with its own reason for a text that compiles nowhere, and remembers nothing compiled', () => {
		const plain = makeCelDefinition({ cel, variables: { actors: ACTORS } });
		const withImpure = celDefinitionWithImpureFunctions(plain);
		expect(Effect.runSync(Effect.flip(compileExpression({ celDefinition: withImpure, expression: 'shuffle(nobody)' }))).message).toBe('Unknown variable: nobody');
		expect([plain.compiled.size, withImpure.compiled.size]).toEqual([0, 0]);
	});

	it('runs what its parent compiled as the value of an assign: nothing is drawn, and the random state is as it was', () => {
		const plain = makeCelDefinition({ cel, variables: { actors: ACTORS } });
		const compiled = compiledIn({ celDefinition: celDefinitionWithImpureFunctions(plain), expression: 'size(actors)' });
		const random = seedRandom([7]);
		expect(Effect.runSync(evaluateCompiledImpure({ compiled, values: { actors: [0n, 1n] }, random }))).toEqual({ value: 2n, state: random });
	});
});
