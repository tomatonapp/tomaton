/** Reading every type declaration of a tomaton: its context, its view, its info and its action. */
import { Effect, Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { Definition } from '../../definitions/index.ts';
import { readActionType, readTypes, requireStruct } from '../tomaton_types.ts';
import { makeTypeParser } from '../parser.ts';
import { typeName } from '../type.ts';

const struct = (properties: Record<string, unknown> = {}) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const INTEGER = { type: 'integer' };
const TEXT = { type: 'string', maxLength: 10 };
const UNLIMITED_TEXT = { type: 'string' };

/** A tomaton with no types to speak of, changed by `change`. Only its type declarations matter here. */
const tomatonWith = (change: (tomaton: any) => void): Definition => {
	const tomaton: any = {
		schemaVersion: 1,
		actors: { min: 1, max: 2 },
		$defs: {},
		actionSchema: struct(),
		initialAction: {},
		initFunction: { states: { start: { type: 'final' } } },
		mainFunction: {
			contextSchema: struct(),
			initialContext: {},
			states: { start: { type: 'wait', activeActors: 'actors', next: [{ target: 'start' }] } },
			viewSchema: struct(),
			view: {},
			infoSchema: struct(),
			info: {},
			result: '[]',
		},
	};
	change(tomaton);
	return Schema.decodeUnknownSync(Definition)(tomaton);
};

const typesOf = (change: (tomaton: any) => void) => Effect.runSync(readTypes(tomatonWith(change)));
const refused = (change: (tomaton: any) => void): ReadonlyArray<string> =>
	Effect.runSync(Effect.flip(readTypes(tomatonWith(change)))).reasons.map((reason) => `${reason.path}: ${reason.message}`);

/** The fields of a struct, each with the CEL spelling of its type. */
const fieldsOf = (type: { readonly fields: Readonly<Record<string, Parameters<typeof typeName>[0]>> }) => Object.fromEntries(Object.entries(type.fields).map(([field, inner]) => [field, typeName(inner)]));

describe('readTypes', () => {
	it('names the context `Context` and the view `View`', () => {
		const types = typesOf((tomaton) => {
			tomaton.mainFunction.contextSchema = struct({ currentActorIndex: INTEGER, words: { type: 'array', maxItems: 8, items: TEXT } });
			tomaton.mainFunction.viewSchema = struct({ myWord: TEXT });
		});
		expect(types.contextType.name).toBe('Context');
		expect(fieldsOf(types.contextType)).toEqual({ currentActorIndex: 'int', words: 'list<string>' });
		expect(types.viewType.name).toBe('View');
		expect(fieldsOf(types.viewType)).toEqual({ myWord: 'string' });
	});

	it('names the info `Info`', () => {
		const types = typesOf((tomaton) => (tomaton.mainFunction.infoSchema = struct({ isCurrentActor: { type: 'boolean' } })));
		expect(types.infoType.name).toBe('Info');
		expect(fieldsOf(types.infoType)).toEqual({ isCurrentActor: 'bool' });
	});

	it('names the action `Action`', () => {
		const types = typesOf((tomaton) => (tomaton.actionSchema = struct({ target: INTEGER })));
		expect(types.actionType.name).toBe('Action');
		expect(fieldsOf(types.actionType)).toEqual({ target: 'int' });
	});

	it('lists every struct CEL must be told about, each after the structs its fields use', () => {
		const types = typesOf((tomaton) => {
			tomaton.$defs.Card = struct({ rank: INTEGER });
			tomaton.$defs.Unused = struct();
			tomaton.mainFunction.contextSchema = struct({ deck: { type: 'array', maxItems: 52, items: { $ref: '#/$defs/Card' } }, top: struct({ card: { $ref: '#/$defs/Card' } }) });
			tomaton.mainFunction.viewSchema = struct({ top: { $ref: '#/$defs/Card' } });
			tomaton.mainFunction.infoSchema = struct({ hand: struct({ card: { $ref: '#/$defs/Card' } }) });
			tomaton.actionSchema = struct({ card: { $ref: '#/$defs/Card' } });
		});
		// `$defs` first, then the context with the struct written inside it, then the view, then the info with its own, then the action.
		expect(types.structs.map((found) => found.name)).toEqual(['Card', 'Unused', 'Context_top', 'Context', 'View', 'Info_hand', 'Info', 'Action']);
	});

	it('accepts a context, a view, the info and the action given as a reference to a struct, which keep the name of that struct', () => {
		const types = typesOf((tomaton) => {
			tomaton.$defs.Grid = struct({ cells: { type: 'array', maxItems: 9, items: INTEGER } });
			tomaton.mainFunction.contextSchema = { $ref: '#/$defs/Grid' };
			tomaton.mainFunction.viewSchema = { $ref: '#/$defs/Grid' };
			tomaton.mainFunction.infoSchema = { $ref: '#/$defs/Grid' };
			tomaton.actionSchema = { $ref: '#/$defs/Grid' };
		});
		expect(types.contextType.name).toBe('Grid');
		expect([types.viewType, types.infoType, types.actionType].every((type) => type === types.contextType)).toBe(true);
		expect(types.structs.map((found) => found.name)).toEqual(['Grid']);
	});

	describe('each must be a struct', () => {
		const NOT_A_STRUCT = 'must be an object with "properties"';

		it.each<readonly [string, (tomaton: any) => void, ReadonlyArray<string>]>([
			['a context that is a number', (tomaton) => (tomaton.mainFunction.contextSchema = INTEGER), [`mainFunction.contextSchema: the context ${NOT_A_STRUCT}`]],
			['a context that is a list', (tomaton) => (tomaton.mainFunction.contextSchema = { type: 'array', maxItems: 1, items: INTEGER }), [`mainFunction.contextSchema: the context ${NOT_A_STRUCT}`]],
			['a view that is a string', (tomaton) => (tomaton.mainFunction.viewSchema = TEXT), [`mainFunction.viewSchema: the view ${NOT_A_STRUCT}`]],
			['info that is a boolean', (tomaton) => (tomaton.mainFunction.infoSchema = { type: 'boolean' }), [`mainFunction.infoSchema: the info ${NOT_A_STRUCT}`]],
			['an action that is a number', (tomaton) => (tomaton.actionSchema = INTEGER), [`actionSchema: the action ${NOT_A_STRUCT}`]],
			[
				'a context that refers to a type that is not a struct',
				(tomaton) => {
					tomaton.$defs.Score = INTEGER;
					tomaton.mainFunction.contextSchema = { $ref: '#/$defs/Score' };
				},
				[`mainFunction.contextSchema: the context ${NOT_A_STRUCT}`],
			],
		])('%s', (_label, change, expected) => {
			expect(refused(change)).toEqual(expected);
		});
	});

	describe('a mistake in a declaration is reported where it is written', () => {
		const NEEDS_LIMIT = 'a string needs "maxLength", or "enum"';

		it.each<readonly [string, (tomaton: any) => void, ReadonlyArray<string>]>([
			['in `$defs`', (tomaton) => (tomaton.$defs.Word = UNLIMITED_TEXT), [`$defs.Word.maxLength: ${NEEDS_LIMIT}`]],
			['in the context', (tomaton) => (tomaton.mainFunction.contextSchema = struct({ word: UNLIMITED_TEXT })), [`mainFunction.contextSchema.properties.word.maxLength: ${NEEDS_LIMIT}`]],
			['in the view', (tomaton) => (tomaton.mainFunction.viewSchema = struct({ word: UNLIMITED_TEXT })), [`mainFunction.viewSchema.properties.word.maxLength: ${NEEDS_LIMIT}`]],
			['in the info', (tomaton) => (tomaton.mainFunction.infoSchema = struct({ word: UNLIMITED_TEXT })), [`mainFunction.infoSchema.properties.word.maxLength: ${NEEDS_LIMIT}`]],
			['in the action', (tomaton) => (tomaton.actionSchema = struct({ word: UNLIMITED_TEXT })), [`actionSchema.properties.word.maxLength: ${NEEDS_LIMIT}`]],
			[
				'a view with a field left out of `required`, like any struct',
				(tomaton) => (tomaton.mainFunction.viewSchema = { ...struct({ word: TEXT }), required: [] }),
				['mainFunction.viewSchema.required: "required" must list every field, and "word" is left out: a struct has no optional fields'],
			],
		])('%s', (_label, change, expected) => {
			expect(refused(change)).toEqual(expected);
		});
	});

	describe('names the system makes up cannot be taken by `$defs`', () => {
		it.each(['Context', 'View', 'Info', 'Action', 'Context_top', 'View_top', 'Info_top', 'Action_top'])('%s', (name) => {
			expect(refused((tomaton) => (tomaton.$defs[name] = struct()))).toEqual([`$defs.${name}: "${name}" cannot be used as a type name`]);
		});
	});

	it('stops at the first declaration that is wrong: `$defs`, then the context, then the view, then the info, then the action', () => {
		const allWrong = (tomaton: any): void => {
			tomaton.$defs.Word = UNLIMITED_TEXT;
			tomaton.mainFunction.contextSchema = INTEGER;
			tomaton.mainFunction.viewSchema = INTEGER;
			tomaton.mainFunction.infoSchema = INTEGER;
			tomaton.actionSchema = INTEGER;
		};
		expect(refused(allWrong)).toEqual(['$defs.Word.maxLength: a string needs "maxLength", or "enum"']);
		expect(
			refused((tomaton) => {
				allWrong(tomaton);
				tomaton.$defs = {};
			}),
		).toEqual(['mainFunction.contextSchema: the context must be an object with "properties"']);
		expect(
			refused((tomaton) => {
				allWrong(tomaton);
				tomaton.$defs = {};
				tomaton.mainFunction.contextSchema = struct();
			}),
		).toEqual(['mainFunction.viewSchema: the view must be an object with "properties"']);
		expect(
			refused((tomaton) => {
				allWrong(tomaton);
				tomaton.$defs = {};
				tomaton.mainFunction.contextSchema = struct();
				tomaton.mainFunction.viewSchema = struct();
			}),
		).toEqual(['mainFunction.infoSchema: the info must be an object with "properties"']);
	});
});

describe('requireStruct', () => {
	const parsed = (schema: unknown) =>
		Effect.runSync(
			makeTypeParser({ Card: struct({ rank: INTEGER }) } as never).pipe(
				Effect.flatMap((parser) => requireStruct({ parser, schema: schema as never, path: 'contextSchema', name: 'Context', what: 'the context' })),
				Effect.match({ onSuccess: (type) => type.name, onFailure: (invalid) => invalid.reasons.map((reason) => `${reason.path}: ${reason.message}`).join('\n') }),
			),
		);

	it('gives a struct declared in place, under the name it is given', () => {
		expect(parsed(struct({ currentActorIndex: INTEGER }))).toBe('Context');
	});

	it('gives the struct a `$ref` leads to, under its own name', () => {
		expect(parsed({ $ref: '#/$defs/Card' })).toBe('Card');
	});

	it('fails for anything else, naming what was to be a struct', () => {
		expect(parsed(INTEGER)).toBe('contextSchema: the context must be an object with "properties"');
	});
});

describe('readActionType', () => {
	const read = (actionSchema: unknown) =>
		Effect.runSync(
			makeTypeParser({ Vote: struct({ target: INTEGER }) } as never).pipe(
				Effect.flatMap((parser) => readActionType({ parser, actionSchema: actionSchema as never })),
				Effect.match({ onSuccess: (type) => `${type.name}: ${JSON.stringify(fieldsOf(type))}`, onFailure: (invalid) => invalid.reasons.map((reason) => `${reason.path}: ${reason.message}`).join('\n') }),
			),
		);

	it('gives the action declared in place as `Action`', () => {
		expect(read(struct({ count: INTEGER }))).toBe('Action: {"count":"int"}');
	});

	it('gives the action a `$ref` leads to under its name in `$defs`, which an agent\'s context can name too', () => {
		expect(read({ $ref: '#/$defs/Vote' })).toBe('Vote: {"target":"int"}');
	});

	it('fails for an action that is not a struct, at `actionSchema`', () => {
		expect(read(INTEGER)).toBe('actionSchema: the action must be an object with "properties"');
	});
});
