/**
 * The type parser on its own: one declaration in, one type out, with the
 * tomaton's `$defs` beside it. These tests give it declarations directly, so
 * they need no whole tomaton.
 */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import type { CelSchema } from '../../definitions/index.ts';
import { makeTypeParser } from '../parser.ts';
import { type StructType, typeName } from '../type.ts';
import { type TomatonTypeDeclarations, cardTomaton, markGrid, oddWord } from './tomatons.ts';

type Defs = Readonly<Record<string, CelSchema>>;

/** A declaration to parse, and the tomaton's `$defs` when it has any. */
interface Given {
	readonly declared: CelSchema;
	readonly defs?: Defs | undefined;
}

/** Parses `declared`, found at `root` and named `Root`, with the given `$defs`. */
const parsing = ({ declared, defs }: Given) =>
	Effect.gen(function* () {
		const parser = yield* makeTypeParser(defs);
		const type = yield* parser.parse({ declared, path: 'root', name: 'Root' });
		return { type, structs: parser.structs };
	});

/** What a declaration that must be accepted comes to. */
const parse = (given: Given) => Effect.runSync(parsing(given));

/** The reason a declaration that must be refused gives, as a `path: message` line. The parser stops at the first one, so there is one. */
const refuse = (given: Given): ReadonlyArray<string> =>
	Effect.runSync(Effect.flip(parsing(given))).reasons.map((reason) => `${reason.path}: ${reason.message}`);

/** The CEL spelling of what a declaration comes to. */
const spelled = (given: Given): string => typeName(parse(given).type);

/** A struct as it must be written: every field listed in `required`. */
const struct = (properties: Record<string, CelSchema>): CelSchema => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const structRequiring = ({ properties, required }: { readonly properties: Record<string, CelSchema>; readonly required: ReadonlyArray<string> }): CelSchema => ({
	type: 'object',
	properties,
	required,
	additionalProperties: false,
});
const list = (items: CelSchema): CelSchema => ({ type: 'array', items, maxItems: 4 });
const ref = (name: string): CelSchema => ({ $ref: `#/$defs/${name}` });
const INTEGER: CelSchema = { type: 'integer' };
const TEXT: CelSchema = { type: 'string', maxLength: 10 };

const names = (structs: ReadonlyArray<StructType>): ReadonlyArray<string> => structs.map((found) => found.name);

/** The structs found in a tomaton's declarations, each with the CEL spelling of its fields, in the order CEL must be told them. */
const structsOf = ({ defs, declarations }: TomatonTypeDeclarations): ReadonlyArray<readonly [string, Readonly<Record<string, string>>]> =>
	Effect.runSync(
		Effect.gen(function* () {
			const parser = yield* makeTypeParser(defs);
			for (const [name, declared] of Object.entries(declarations)) {
				yield* parser.parse({ declared, path: name, name });
			}
			return parser.structs.map((found) => [found.name, Object.fromEntries(Object.entries(found.fields).map(([field, type]) => [field, typeName(type)]))] as const);
		}),
	);

// The declarations themselves are in `tomatons.ts`. What CEL makes of them is tested in `cel/test/cel.test.ts`.
describe('the types of a whole tomaton', () => {
	it('the grid of marks: `Actor`, `Mark` and `Cell` are not structs, so they are `int` and `string` where they are used', () => {
		expect(structsOf(markGrid)).toEqual([
			['Context', { cells: 'list<string>', marks: 'list<string>', currentActorIndex: 'int', highestScoringActorIndex: 'int' }],
			['Action', { cell: 'int' }],
			['View', { cells: 'list<string>', myMark: 'string', isCurrentActor: 'bool' }],
		]);
	});

	it('Odd Word: `WordPair` and `OddWordAction` are structs in `$defs`, so they keep their names and come before `Context`; the action, a `$ref`, is `OddWordAction`', () => {
		expect(structsOf(oddWord())).toEqual([
			['WordPair', { majority: 'string', minority: 'string' }],
			['OddWordAction', { target: 'int' }],
			['Context', { pairs: 'list<WordPair>', odd: 'int', words: 'list<string>', ready: 'list<bool>', votes: 'list<int>', oddCaught: 'bool' }],
			['View', { ready: 'list<bool>', myWord: 'string', myVote: 'int', words: 'list<string>', votes: 'list<int>', odd: 'int', oddCaught: 'bool' }],
			['Info', { voting: 'bool', myWord: 'string' }],
		]);
	});

	it('a card tomaton: `lastTrick` is a struct written inline, so it is named after where it is', () => {
		expect(structsOf(cardTomaton)).toEqual([
			['Card', { suit: 'string', rank: 'int' }],
			['Context_lastTrick', { highestScoringActorIndex: 'int', cards: 'list<Card>' }],
			['Context', { deck: 'list<Card>', hands: 'list<list<Card>>', scores: 'list<int>', lastTrick: 'Context_lastTrick' }],
		]);
	});
});

describe('each form becomes one CEL type', () => {
	it.each<readonly [string, CelSchema, string]>([
		['a string with a length', TEXT, 'string'],
		['a string with an enum', { type: 'string', enum: ['X', 'O'] }, 'string'],
		['an integer', INTEGER, 'int'],
		['an integer with a range', { type: 'integer', minimum: 0, maximum: 7 }, 'int'],
		['an integer whose range is one number', { type: 'integer', minimum: 3, maximum: 3 }, 'int'],
		['a number', { type: 'number' }, 'double'],
		['a boolean', { type: 'boolean' }, 'bool'],
		['a list', list(TEXT), 'list<string>'],
		['a struct', struct({ score: INTEGER }), 'Root'],
		['a list of lists of lists', list(list(list({ type: 'boolean' }))), 'list<list<list<bool>>>'],
	])('%s', (_label, declared, expected) => {
		expect(spelled({ declared })).toBe(expected);
	});

	it('keeps the fields of a struct', () => {
		expect(parse({ declared: struct({ score: INTEGER, label: TEXT }) }).type).toEqual({
			kind: 'struct',
			name: 'Root',
			fields: { score: { kind: 'int' }, label: { kind: 'string' } },
		});
	});

	it('drops size limits, which are checked on values and mean nothing to CEL', () => {
		expect(parse({ declared: { type: 'array', items: { type: 'string', maxLength: 3 }, maxItems: 9 } }).type).toEqual({ kind: 'list', items: { kind: 'string' } });
	});

	it('accepts a struct with no fields', () => {
		expect(parse({ declared: struct({}) }).type).toEqual({ kind: 'struct', name: 'Root', fields: {} });
	});
});

describe('a struct written inline is named after where it is', () => {
	it.each<readonly [string, CelSchema, ReadonlyArray<string>]>([
		['the declaration itself', struct({}), ['Root']],
		['a field', struct({ hand: struct({}) }), ['Root_hand', 'Root']],
		['the items of a list', list(struct({})), ['Root_item']],
		['a list in a field', struct({ cards: list(struct({})) }), ['Root_cards_item', 'Root']],
		['a field of a field', struct({ a: struct({ b: struct({}) }) }), ['Root_a_b', 'Root_a', 'Root']],
	])('%s', (_label, declared, expected) => {
		expect(names(parse({ declared }).structs)).toEqual(expected);
	});

	it('lists a struct after the structs its fields use, the order CEL must be told them in', () => {
		const { structs } = parse({ declared: struct({ pair: ref('Pair') }), defs: { Pair: struct({ card: ref('Card') }), Card: struct({ rank: INTEGER }) } });
		expect(names(structs)).toEqual(['Card', 'Pair', 'Root']);
	});
});

describe('a reference stands for the type it names', () => {
	it.each<readonly [string, CelSchema, Defs, string]>([
		['to a simple type', ref('Actor'), { Actor: { type: 'integer', minimum: 0, maximum: 7 } }, 'int'],
		['to a struct, which keeps its own name', ref('Card'), { Card: struct({ rank: INTEGER }) }, 'Card'],
		['inside a list', list(ref('Card')), { Card: struct({}) }, 'list<Card>'],
		['to a reference to a type', ref('Seat'), { Seat: ref('Actor'), Actor: INTEGER }, 'int'],
		['to a type declared after the one that uses it', ref('Hand'), { Hand: list(ref('Card')), Card: struct({}) }, 'list<Card>'],
	])('%s', (_label, declared, defs, expected) => {
		expect(spelled({ declared, defs })).toBe(expected);
	});

	it('gives the same struct however often it is referred to, and lists it once', () => {
		const { type, structs } = parse({ declared: struct({ first: ref('Card'), second: ref('Card') }), defs: { Card: struct({ rank: INTEGER }) } });
		const root = type as StructType;
		expect(root.fields.first).toBe(root.fields.second);
		expect(names(structs)).toEqual(['Card', 'Root']);
	});

	it('reads every entry of `$defs`, used or not', () => {
		expect(names(parse({ declared: INTEGER, defs: { Unused: struct({}) } }).structs)).toEqual(['Unused']);
	});
});

describe('a declaration is refused', () => {
	it.each<readonly [string, CelSchema, ReadonlyArray<string>]>([
		['a string with neither a length nor an enum', { type: 'string' }, ['root.maxLength: a string needs "maxLength", or "enum"']],
		['an integer whose minimum is above its maximum', { type: 'integer', minimum: 5, maximum: 1 }, ['root: "minimum" must not be greater than "maximum"']],
		['a field name CEL reserves', struct({ in: INTEGER }), ['root.properties.in: "in" cannot be used as a field name']],
		['a field name JavaScript objects already have', struct({ constructor: INTEGER }), ['root.properties.constructor: "constructor" cannot be used as a field name']],
		['a required field that is not declared', structRequiring({ properties: { score: INTEGER }, required: ['total'] }), ['root.required: "required" must be a list of names from "properties"']],
		['a mistake inside a list', list({ type: 'string' }), ['root.items.maxLength: a string needs "maxLength", or "enum"']],
		[
			'only the first mistake in a struct',
			struct({ a: { type: 'string' }, b: { type: 'integer', minimum: 2, maximum: 1 } }),
			['root.properties.a.maxLength: a string needs "maxLength", or "enum"'],
		],
	])('%s', (_label, declared, expected) => {
		expect(refuse({ declared })).toEqual(expected);
	});
});

describe('every field of a struct is required', () => {
	const LEFT_OUT = (field: string) => `"required" must list every field, and "${field}" is left out: a struct has no optional fields`;
	const scoreOnly = structRequiring({ properties: { score: INTEGER, label: TEXT }, required: ['score'] });

	it.each<readonly [string, CelSchema, ReadonlyArray<string>]>([
		['a field left out of "required"', scoreOnly, [`root.required: ${LEFT_OUT('label')}`]],
		['no "required" at all', { type: 'object', properties: { score: INTEGER }, additionalProperties: false }, [`root.required: ${LEFT_OUT('score')}`]],
		['a field left out in a struct inside a list', list(scoreOnly), [`root.items.required: ${LEFT_OUT('label')}`]],
		['a field left out in a struct inside a field', struct({ card: scoreOnly }), [`root.properties.card.required: ${LEFT_OUT('label')}`]],
	])('refuses %s', (_label, declared, expected) => {
		expect(refuse({ declared })).toEqual(expected);
	});

	it('refuses it in a named type, where the type is declared', () => {
		expect(refuse({ declared: ref('Card'), defs: { Card: scoreOnly } })).toEqual([`$defs.Card.required: ${LEFT_OUT('label')}`]);
	});

});

describe('a reference is refused', () => {
	const MISSING = '"$ref" must point to an entry of "$defs", written as "#/$defs/Name"';

	it.each<readonly [string, CelSchema, Defs | undefined, ReadonlyArray<string>]>([
		['to a name that is not in `$defs`', ref('Nobody'), { Card: struct({}) }, [`root.$ref: ${MISSING}`]],
		['when the tomaton has no `$defs`', ref('Card'), undefined, [`root.$ref: ${MISSING}`]],
		['written some other way', { $ref: 'Card' }, { Card: struct({}) }, [`root.$ref: ${MISSING}`]],
		['pointing below a type', { $ref: '#/$defs/Card/properties/rank' }, { Card: struct({ rank: INTEGER }) }, [`root.$ref: ${MISSING}`]],
		['inside a field', struct({ card: ref('Nobody') }), undefined, [`root.properties.card.$ref: ${MISSING}`]],
	])('%s', (_label, declared, defs, expected) => {
		expect(refuse({ declared, defs })).toEqual(expected);
	});
});

describe('a type that contains itself is refused', () => {
	const itself = (name: string) => `the type "${name}" refers to itself, and recursive types are not supported`;

	it.each<readonly [string, Defs, ReadonlyArray<string>]>([
		['directly', { Node: struct({ next: ref('Node') }) }, [`$defs.Node.properties.next.$ref: ${itself('Node')}`]],
		['through a list', { Tree: struct({ children: list(ref('Tree')) }) }, [`$defs.Tree.properties.children.items.$ref: ${itself('Tree')}`]],
		['through another type', { Hen: struct({ egg: ref('Egg') }), Egg: struct({ hen: ref('Hen') }) }, [`$defs.Egg.properties.hen.$ref: ${itself('Hen')}`]],
		['through three types', { Rock: list(ref('Paper')), Paper: list(ref('Scissors')), Scissors: list(ref('Rock')) }, [`$defs.Scissors.items.$ref: ${itself('Rock')}`]],
		['as a name for itself', { Same: ref('Same') }, [`$defs.Same.$ref: ${itself('Same')}`]],
	])('%s', (_label, defs, expected) => {
		expect(refuse({ declared: INTEGER, defs })).toEqual(expected);
	});

	it('is not confused by a type used twice, which is not a loop', () => {
		expect(spelled({ declared: struct({ left: ref('Card'), right: list(ref('Card')) }), defs: { Card: struct({}) } })).toBe('Root');
	});
});

describe('nesting', () => {
	const nested = (levels: number): CelSchema => Array.from({ length: levels }).reduce<CelSchema>((inner) => list(inner), INTEGER);

	it('accepts 16 levels', () => {
		expect(spelled({ declared: nested(16) })).toBe(`${'list<'.repeat(16)}int${'>'.repeat(16)}`);
	});

	it('refuses 17', () => {
		expect(refuse({ declared: nested(17) })).toEqual([`root${'.items'.repeat(17)}: types may be nested at most 16 levels deep`]);
	});

	it('counts the levels inside a named type where it is used', () => {
		expect(spelled({ declared: list(ref('Deep')), defs: { Deep: nested(15) } })).toBe(`${'list<'.repeat(16)}int${'>'.repeat(16)}`);
		expect(refuse({ declared: list(ref('Deep')), defs: { Deep: nested(16) } })).toEqual(['root.items.$ref: types may be nested at most 16 levels deep']);
	});

	/** `count` named types, each a list of the one before: D1 is one level deep, D17 seventeen. */
	const chain = ({ count, order }: { readonly count: number; readonly order: 'shallowest first' | 'deepest first' }): Defs => {
		const entries = Array.from({ length: count + 1 }, (_, index): [string, CelSchema] => [`D${index}`, index === 0 ? INTEGER : list(ref(`D${index - 1}`))]);
		return Object.fromEntries(order === 'shallowest first' ? entries : entries.reverse());
	};

	it('accepts named types that add up to 16 levels', () => {
		expect(spelled({ declared: ref('D16'), defs: chain({ count: 16, order: 'shallowest first' }) })).toBe(`${'list<'.repeat(16)}int${'>'.repeat(16)}`);
		expect(spelled({ declared: ref('D16'), defs: chain({ count: 16, order: 'deepest first' }) })).toBe(`${'list<'.repeat(16)}int${'>'.repeat(16)}`);
	});

	it('refuses named types that add up to more, at the first one that goes too deep', () => {
		expect(refuse({ declared: INTEGER, defs: chain({ count: 30, order: 'shallowest first' }) })).toEqual(['$defs.D17.items.$ref: types may be nested at most 16 levels deep']);
	});

	it('refuses a long chain of named types without following it to the end', () => {
		for (const order of ['shallowest first', 'deepest first'] as const) {
			expect(refuse({ declared: INTEGER, defs: chain({ count: 20_000, order }) }).length).toBeGreaterThan(0);
		}
	});
});

describe('names in `$defs`', () => {
	it.each<readonly [string, Defs, ReadonlyArray<string>]>([
		['the name of the context type', { Context: struct({}) }, ['$defs.Context: "Context" cannot be used as a type name']],
		['the name of the view type', { View: struct({}) }, ['$defs.View: "View" cannot be used as a type name']],
		['the name of the info type', { Info: struct({}) }, ['$defs.Info: "Info" cannot be used as a type name']],
		['the name of the action type', { Action: struct({}) }, ['$defs.Action: "Action" cannot be used as a type name']],
		['a name the system could make up for a struct inside the info', { Info_hand: struct({}) }, ['$defs.Info_hand: "Info_hand" cannot be used as a type name']],
		['a name the system could make up for a struct inside the action', { Action_VOTE: struct({}) }, ['$defs.Action_VOTE: "Action_VOTE" cannot be used as a type name']],
		['a name the system could make up for a parameter', { Param_f_x: INTEGER }, ['$defs.Param_f_x: "Param_f_x" cannot be used as a type name']],
		['a word CEL reserves', { in: INTEGER }, ['$defs.in: "in" cannot be used as a type name']],
		['the name of one of CEL\'s own types', { list: struct({}) }, ['$defs.list: "list" cannot be used as a type name']],
		['another of them, even for a type that is not a struct', { int: INTEGER }, ['$defs.int: "int" cannot be used as a type name']],
		['a single letter, which CEL reads as a type that stands for any type', { T: struct({}) }, ['$defs.T: "T" cannot be used as a type name']],
		['a name that is not an identifier', { 'my-type': INTEGER }, ['$defs.my-type: "my-type" cannot be used as a type name']],
		[
			'a name already made up for an inline struct',
			{ Hand: struct({ top: struct({}) }), Hand_top: struct({}) },
			['$defs.Hand_top: the type name "Hand_top" is already in use'],
		],
	])('refuses %s', (_label, defs, expected) => {
		expect(refuse({ declared: INTEGER, defs })).toEqual(expected);
	});

	it('are checked before anything refers to them', () => {
		expect(refuse({ declared: ref('Context'), defs: { Context: struct({}) } })).toEqual(['$defs.Context: "Context" cannot be used as a type name']);
	});

	it('reports a mistake in a named type where the type is declared, not where it is used', () => {
		expect(refuse({ declared: struct({ a: ref('Bad'), b: ref('Bad') }), defs: { Bad: { type: 'string' } } })).toEqual(['$defs.Bad.maxLength: a string needs "maxLength", or "enum"']);
	});

	it('reports a mistake in a named type nothing uses', () => {
		expect(refuse({ declared: INTEGER, defs: { Bad: { type: 'string' } } })).toEqual(['$defs.Bad.maxLength: a string needs "maxLength", or "enum"']);
	});

	it('refuses two inline structs given the same name', () => {
		const twice = Effect.gen(function* () {
			const parser = yield* makeTypeParser(undefined);
			yield* parser.parse({ declared: struct({}), path: 'first', name: 'Same' });
			yield* parser.parse({ declared: struct({}), path: 'second', name: 'Same' });
		});
		expect(Effect.runSync(Effect.flip(twice)).reasons).toEqual([{ path: 'second', message: 'the type name "Same" is already in use' }]);
	});
});
