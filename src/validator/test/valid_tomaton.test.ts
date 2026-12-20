/** What the rules check a tomaton with and the engine runs it with: its CEL definitions, its value schemas, and CEL told its types. */
import { Effect, Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import oddWordJson from '../../../test/odd-word.json' with { type: 'json' };
import { Definition } from '../../definitions/index.ts';
import { readTypes } from '../../types/tomaton_types.ts';
import { typeName } from '../../types/type.ts';
import { assembleTomaton, makeCelDefinitions } from '../valid_tomaton.ts';
import { compileExpression, celDefinitionWithImpureFunctions, toCel } from '../../cel/cel.ts';

/** Odd Word after `change`, put together and not yet checked by any rule. */
const assembled = (change: (tomaton: any) => void = () => {}) => {
	const tomaton: any = structuredClone(oddWordJson);
	change(tomaton);
	const definition = Schema.decodeUnknownSync(Definition)(tomaton);
	return Effect.runSync(Effect.flatMap(readTypes(definition), (types) => assembleTomaton({ definition, types })));
};

/** The variables of a CEL definition, each with the CEL spelling of its type. */
const variablesOf = (celDefinition: { readonly variables: Readonly<Record<string, Parameters<typeof typeName>[0]>> }): Record<string, string> =>
	Object.fromEntries(Object.entries(celDefinition.variables).map(([name, type]) => [name, typeName(type)]));

describe('makeCelDefinitions: what an expression may read in each place', () => {
	const { celDefinitions } = assembled();

	it('the init function, and who is active, read the tomaton\'s data and its actors', () => {
		expect(variablesOf(celDefinitions.init)).toEqual({ context: 'Context', actors: 'list<int>' });
	});

	it('a state of the main function also reads who sent the action and the action', () => {
		expect(variablesOf(celDefinitions.main)).toEqual({ context: 'Context', actors: 'list<int>', actorIndex: 'int', action: 'OddWordAction' });
	});

	it('the view reads who is looking and the name of the state', () => {
		expect(variablesOf(celDefinitions.view)).toEqual({ context: 'Context', actors: 'list<int>', actorIndex: 'int', state: 'string' });
	});

	it('the info reads, as the view does, whose info it is and the name of the state', () => {
		expect(variablesOf(celDefinitions.info)).toEqual({ context: 'Context', actors: 'list<int>', actorIndex: 'int', state: 'string' });
	});

	it('the result reads the name of the state, and not who is looking: it is the same for everyone', () => {
		expect(variablesOf(celDefinitions.result)).toEqual({ context: 'Context', actors: 'list<int>', state: 'string' });
	});

	it('names the action by the type `actionSchema` declares, an inline one as `Action`', () => {
		const inline = assembled((draft) => (draft.actionSchema = draft.$defs.OddWordAction)).celDefinitions;
		expect(variablesOf(inline.main).action).toBe('Action');
	});

	it('no CEL definition may call the impure functions until it is asked to', () => {
		for (const celDefinition of [celDefinitions.init, celDefinitions.main, celDefinitions.view, celDefinitions.info, celDefinitions.result]) {
			expect(Effect.runSync(Effect.flip(compileExpression({ celDefinition, expression: 'random(0, 1)' })))._tag).toBe('CelError');
		}
		expect(Effect.runSync(compileExpression({ celDefinition: celDefinitionWithImpureFunctions(celDefinitions.init), expression: 'random(0, 1)' })).type).toBe('int');
	});

	it('makes CEL definitions that are kept, so each remembers what it compiled for whoever uses it next', () => {
		const first = Effect.runSync(compileExpression({ celDefinition: celDefinitions.init, expression: 'size(actors)' }));
		expect(Effect.runSync(compileExpression({ celDefinition: celDefinitions.init, expression: 'size(actors)' }))).toBe(first);
		// One with `shuffle` and `random` is made each time, and what compiles without them is kept by the one it was made from.
		expect(Effect.runSync(compileExpression({ celDefinition: celDefinitionWithImpureFunctions(celDefinitions.init), expression: 'size(actors)' }))).toBe(first);
		expect(celDefinitionWithImpureFunctions(celDefinitions.init).parent).toBe(celDefinitions.init);
	});

	it('makes its own CEL definitions each time it is called: two tomatons do not share what they compiled', () => {
		const { cel, types } = assembled();
		expect(makeCelDefinitions({ cel, types }).init).not.toBe(makeCelDefinitions({ cel, types }).init);
	});
});

describe('assembleTomaton', () => {
	const tomaton = assembled();

	it('keeps the definition and the types it was given', () => {
		expect(tomaton.definition.schemaVersion).toBe(1);
		expect(tomaton.types.contextType.name).toBe('Context');
	});

	it('tells CEL the struct types of the tomaton, so a value of one can be made and read', () => {
		const pair = Effect.runSync(toCel({ cel: tomaton.cel, value: { majority: 'apple', minority: 'pear' }, type: tomaton.types.structs.find((found) => found.name === 'WordPair')! }));
		expect({ ...(pair as object) }).toEqual({ majority: 'apple', minority: 'pear' });
	});

	it('builds the value schema of the context, of the view, of the info and of the action', () => {
		const accepts = (schema: Schema.Codec<unknown>) => Schema.is(schema);
		expect(accepts(tomaton.schemas.context)(tomaton.definition.mainFunction.initialContext)).toBe(true);
		expect(accepts(tomaton.schemas.context)({ odd: 0 })).toBe(false);
		expect(accepts(tomaton.schemas.view)({ ready: [], myWord: '', myVote: -1, words: [], votes: [], odd: -1, oddCaught: false })).toBe(true);
		expect(accepts(tomaton.schemas.info)({ voting: true, myWord: 'apple' })).toBe(true);
		expect(accepts(tomaton.schemas.info)({ voting: true })).toBe(false);
		expect(accepts(tomaton.schemas.action)({ target: 2 })).toBe(true);
		expect(accepts(tomaton.schemas.action)({ target: 99 })).toBe(false);
	});

	it('runs no rule: a tomaton that breaks one is still put together, for the rules to refuse', () => {
		const broken = assembled((draft) => (draft.mainFunction.result = "'nobody'"));
		expect(broken.definition.mainFunction.result).toBe("'nobody'");
	});
});
