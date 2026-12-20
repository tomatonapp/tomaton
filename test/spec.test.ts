/**
 * The JSON Schema files in `spec/` are generated from the definitions the
 * validator checks with. These tests check that the files on disk are the
 * generated ones, and record what a JSON Schema validator can and cannot
 * tell about a tomaton from them.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { Environment } from '@marcbachmann/cel-js';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { specFiles } from '../src/spec/generate.ts';
import { type Draft, changed, initStates, reasonsOf, mainStates as states } from './helpers.ts';

const generated = Effect.runSync(specFiles);
const onDisk = (name: string): string => readFileSync(new URL(`../spec/${name}`, import.meta.url), 'utf8');

// The spec carries its rules and system variables under `x-tomaton`, which is not a JSON Schema keyword.
const ajv = new Ajv2020({ strict: false, allErrors: true });

// The spec marks every expression with the format "cel". Given a parser under that name, a JSON
// Schema validator checks the syntax of expressions too. It still knows nothing about their types.
const cel = new Environment();
ajv.addFormat('cel', (source) => {
	try {
		cel.parse(source);
		return true;
	} catch {
		return false;
	}
});

// The tomaton spec refers to the type spec by its file name, which is also its `$id`. A JSON Schema
// validator does not open files itself, so it is given both. The type spec also works by itself.
const isType = ajv.addSchema(JSON.parse(generated['type.schema.json']!)).getSchema('type.schema.json')!;
const matchesSpec = ajv.compile(JSON.parse(generated['tomaton.schema.json']!));

/** The transient state of Odd Word's init function that deals, and the two states of its main function that wait: where the actors get ready, and the vote. */
const deal = (tomaton: Draft): Draft => initStates(tomaton).start;
const ready = (tomaton: Draft): Draft => states(tomaton).start;
const vote = (tomaton: Draft): Draft => states(tomaton).vote;
const struct = (properties: Record<string, unknown>): Draft => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });

type Change = readonly [label: string, change: (tomaton: Draft) => void];

describe('the files in spec/', () => {
	it.each(Object.keys(generated))('%s is what `npm run spec` writes', (name) => {
		expect(onDisk(name)).toBe(generated[name]);
	});

	it('are the generated files and nothing else', () => {
		expect(readdirSync(new URL('../spec/', import.meta.url)).sort()).toEqual(Object.keys(generated).sort());
	});

	it('refer to the type spec wherever a type is declared, and nowhere to a leftover placeholder', () => {
		expect(generated['tomaton.schema.json']).toContain('"$ref": "type.schema.json"');
		expect(generated['type.schema.json']).toContain('"$ref": "#"');
		for (const text of Object.values(generated)) {
			expect(text).not.toMatch(/\$defs\/Type/);
		}
	});
});

describe('the spec and the validator both accept', () => {
	it.each<Change>([
		['the example tomaton', () => {}],
		[
			'a string with "enum", a list of it and a "description"',
			(tomaton) => {
				tomaton.$defs.Mark = { type: 'string', enum: ['X', 'O'], description: 'what an actor places' };
				tomaton.mainFunction.contextSchema.properties.marks = { type: 'array', maxItems: 8, items: { $ref: '#/$defs/Mark' } };
				tomaton.mainFunction.contextSchema.required.push('marks');
				tomaton.mainFunction.initialContext.marks = [];
			},
		],
		['a final state that is nothing but its type', (tomaton) => delete states(tomaton).reveal.assigns],
		['an init function that is nothing but a final "start"', (tomaton) => (tomaton.initFunction = { states: { start: { type: 'final' } } })],
		['a state that waits without "assigns"', (tomaton) => delete ready(tomaton).assigns],
		['a state that waits for anyone', (tomaton) => (vote(tomaton).activeActors = 'actors')],
		['a state that waits that shows no view on the way', (tomaton) => delete vote(tomaton).showView],
		['a transient state that shows the view once its assigns have run', (tomaton) => (states(tomaton).vote.showView = 'context.votes.all(v, v != -1)')],
		['a state that waits whose `next` leads elsewhere when no guard is true', (tomaton) => (vote(tomaton).next = [{ guard: 'action.target == 0', target: 'start' }, { target: 'reveal' }])],
		['an action type written inline', (tomaton) => (tomaton.actionSchema = tomaton.$defs.OddWordAction)],
	])('%s', (_label, change) => {
		const tomaton = changed(change);
		expect(matchesSpec(tomaton)).toBe(true);
		expect(reasonsOf(tomaton)).toEqual([]);
	});
});

describe('the spec and the validator both refuse', () => {
	it.each<Change>([
		['an unknown key at the top', (tomaton) => (tomaton.views = {})],
		['an unknown key on a state that waits', (tomaton) => (ready(tomaton).who = 'true')],
		['a state that waits without "activeActors"', (tomaton) => delete ready(tomaton).activeActors],
		['"activeActors" written out as a list, not as an expression', (tomaton) => (ready(tomaton).activeActors = [0, 1, 2])],
		['actions by name under "on", as the format before had', (tomaton) => (ready(tomaton).on = { READY: { from: 'actors' } })],
		['no main function', (tomaton) => delete tomaton.mainFunction],
		['no init function', (tomaton) => delete tomaton.initFunction],
		['an init function with no states', (tomaton) => delete tomaton.initFunction.states],
		['a state without "type"', (tomaton) => delete deal(tomaton).type],
		['a state with a "type" that is none of the three', (tomaton) => (states(tomaton).reveal.type = 'stop')],
		['a state of the init function that waits', (tomaton) => (initStates(tomaton).dealt = { type: 'wait', activeActors: 'actors' })],
		['a transient state without "next"', (tomaton) => delete deal(tomaton).next],
		['a transient state with an empty "next"', (tomaton) => (deal(tomaton).next = [])],
		['a transient state with "activeActors"', (tomaton) => (deal(tomaton).activeActors = 'actors')],
		['a state that waits without "next"', (tomaton) => delete ready(tomaton).next],
		['a state that waits with an empty "next"', (tomaton) => (ready(tomaton).next = [])],
		['a final state with "next"', (tomaton) => (states(tomaton).reveal.next = [{ target: 'start' }])],
		['a final state with "activeActors"', (tomaton) => (states(tomaton).reveal.activeActors = 'actors')],
		['a final state with "showView": the view is shown where the tomaton stops anyway', (tomaton) => (states(tomaton).reveal.showView = 'true')],
		['a transient state of the init function with "showView": no view is shown while it runs', (tomaton) => (deal(tomaton).showView = 'true')],
		['"showView" that is not an expression', (tomaton) => (vote(tomaton).showView = true)],
		["a final state with an agent's \"action\"", (tomaton) => (states(tomaton).reveal.action = 'context.odd')],
		['"result" on a state', (tomaton) => (states(tomaton).reveal.result = '[1]')],
		['no result', (tomaton) => delete tomaton.mainFunction.result],
		['a result that is not an expression', (tomaton) => (tomaton.mainFunction.result = [1, 0, 1])],
		['functions of its own', (tomaton) => (tomaton.functions = {})],
		['actions by name, as the format before had', (tomaton) => (tomaton.actions = { READY: {} })],
		['no type for the action', (tomaton) => delete tomaton.actionSchema],
		['no initial action', (tomaton) => delete tomaton.initialAction],
		['an initial action that is not an object', (tomaton) => (tomaton.initialAction = 3)],
		['no view', (tomaton) => delete tomaton.mainFunction.view],
		['no type for the view', (tomaton) => delete tomaton.mainFunction.viewSchema],
		['no info', (tomaton) => delete tomaton.mainFunction.info],
		['no type for the info', (tomaton) => delete tomaton.mainFunction.infoSchema],
		['an info field that is not an expression', (tomaton) => (tomaton.mainFunction.info.voting = true)],
		['an empty name', (tomaton) => (tomaton.name = '')],
		['more than 100 actors', (tomaton) => (tomaton.actors.max = 101)],
		['no actors', (tomaton) => (tomaton.actors.min = 0)],
		['an action type with an unsupported keyword', (tomaton) => (tomaton.actionSchema.pattern = 'x')],
		['"return" on a final state', (tomaton) => (states(tomaton).reveal.return = '1')],
		['the old "calls" on a state', (tomaton) => (states(tomaton).start.calls = { order: { fn: 'shuffle', args: { list: 'actors' } } })],
		['the old "calls" on a state that waits', (tomaton) => (ready(tomaton).calls = {})],
		['an assign without "value"', (tomaton) => delete states(tomaton).reveal.assigns[0].value],
		['an assign with an empty path', (tomaton) => (states(tomaton).reveal.assigns[0].path = '')],
		['a path written as a list', (tomaton) => (states(tomaton).reveal.assigns[0].path = ['oddCaught'])],
		['a path that is not valid CEL', (tomaton) => (states(tomaton).reveal.assigns[0].path = 'context.pairs[0')],
		[
			'more than 50 assigns',
			(tomaton) => {
				for (let count = 0; count < 50; count++) {
					deal(tomaton).assigns.push({ path: 'context.odd', value: '0' });
				}
			},
		],
		['a transition without "target"', (tomaton) => delete deal(tomaton).next[0].target],
		['an empty expression', (tomaton) => (vote(tomaton).next[0].guard = '')],
		['an expression that is not valid CEL', (tomaton) => (vote(tomaton).next[0].guard = 'context.votes.all(v, v !=')],
		['a tomaton without the version of the format', (tomaton) => delete tomaton.schemaVersion],
		['a version of the format that does not exist', (tomaton) => (tomaton.schemaVersion = 3)],
		['the format before this one, numbered 2', (tomaton) => (tomaton.schemaVersion = 2)],
		['a tomaton with a name, which is words for people in an app', (tomaton) => (tomaton.name = 'Odd Word')],
		['a state that waits with a guard of its own', (tomaton) => (vote(tomaton).guard = 'action.target != actorIndex')],
		['a view field that is not valid CEL', (tomaton) => (tomaton.mainFunction.view.ready = 'context.ready +')],
		['an expression longer than 2000 characters', (tomaton) => (vote(tomaton).next[0].guard = `true${' && true'.repeat(300)}`)],
		['a view field that is not an expression', (tomaton) => (tomaton.mainFunction.view.odd = { value: 'context.odd' })],
		['a list without "maxItems"', (tomaton) => delete tomaton.mainFunction.contextSchema.properties.words.maxItems],
		['a struct that allows other fields', (tomaton) => delete tomaton.$defs.WordPair.additionalProperties],
		['a struct that repeats a required name', (tomaton) => tomaton.$defs.WordPair.required.push('majority')],
		['a type that is not in the subset', (tomaton) => (tomaton.$defs.Actor = { type: 'null' })],
	])('%s', (_label, change) => {
		const tomaton = changed(change);
		expect(matchesSpec(tomaton)).toBe(false);
		expect(reasonsOf(tomaton)).not.toEqual([]);
	});
});

// A JSON Schema describes the shape of one value. These rules need more than
// that, so the spec states them in words under `x-tomaton.rules` and lets
// such a tomaton through. The validator is what refuses it.
describe('only the validator refuses', () => {
	it.each<Change>([
		[
			'no "start" state in the main function',
			(tomaton) => {
				states(tomaton).begin = states(tomaton).start;
				delete states(tomaton).start;
			},
		],
		['a "start" of the main function that does not wait', (tomaton) => (states(tomaton).start = { type: 'transient', next: [{ target: 'vote' }] })],
		['an init function with no final state', (tomaton) => (initStates(tomaton).dealt = { type: 'transient', next: [{ target: 'start' }] })],
		['a transition from the init function into the main function', (tomaton) => (deal(tomaton).next = [{ target: 'vote' }])],
		['an initial action that does not match the type of the action', (tomaton) => (tomaton.initialAction.target = 9)],
		['an action type that is not a struct', (tomaton) => (tomaton.actionSchema = { type: 'integer' })],
		['a string without "maxLength" or "enum"', (tomaton) => delete tomaton.$defs.WordPair.properties.majority.maxLength],
		['an expression of the wrong type', (tomaton) => (vote(tomaton).next[0].guard = 'context.odd')],
		['an assign to a field that does not exist', (tomaton) => (states(tomaton).reveal.assigns[0].path = 'context.nowhere')],
		['an assign to something that is not a place', (tomaton) => (states(tomaton).reveal.assigns[0].path = 'context.odd + 1')],
		['an assign of the wrong type', (tomaton) => (states(tomaton).reveal.assigns[0].value = '1')],
		['a transient state that ends on a guarded transition', (tomaton) => (deal(tomaton).next = [{ guard: 'true', target: 'dealt' }])],
		['a state that waits that ends on a guarded transition', (tomaton) => vote(tomaton).next.pop()],
		['a transition to a state that does not exist', (tomaton) => (ready(tomaton).next[0].target = 'nowhere')],
		['a call of a function that does not exist', (tomaton) => (vote(tomaton).next[0].guard = 'votesOf(action.target) == 0')],
		['a call of a built-in with the wrong arguments', (tomaton) => (deal(tomaton).assigns[1].value = "random('a', 6)")],
		['an assign of null', (tomaton) => states(tomaton).reveal.assigns.push({ path: 'context.odd', value: 'null' })],
		['a struct with a field left out of "required"', (tomaton) => tomaton.$defs.WordPair.required.pop()],
		['a view with a field left out of "required"', (tomaton) => tomaton.mainFunction.viewSchema.required.pop()],
		['info without a field its type declares', (tomaton) => delete tomaton.mainFunction.info.myWord],
		['info that reads the action', (tomaton) => (tomaton.mainFunction.info.voting = 'action.target == 0')],
		['a result that is not a list of whole numbers', (tomaton) => (tomaton.mainFunction.result = "actors.map(p, 'ann')")],
		['a result that depends on who is looking', (tomaton) => (tomaton.mainFunction.result = 'actors.map(p, actorIndex)')],
		['"random" in a guard', (tomaton) => (ready(tomaton).next[0].guard = 'random(0, 1) == 0')],
		['"activeActors" that is not a list of actors', (tomaton) => (ready(tomaton).activeActors = '!context.ready[0]')],
		['"activeActors" that reads who sent the action', (tomaton) => (ready(tomaton).activeActors = '[actorIndex]')],
		['"activeActors" that reads what was sent', (tomaton) => (vote(tomaton).activeActors = '[action.target]')],
		['"random" in "activeActors"', (tomaton) => (ready(tomaton).activeActors = '[random(0, 2)]')],
		['"showView" that is not true or false', (tomaton) => (vote(tomaton).showView = 'action.target')],
		['"random" in "showView"', (tomaton) => (vote(tomaton).showView = 'random(0, 1) == 0')],
		['the init function reading the action', (tomaton) => deal(tomaton).assigns.push({ path: 'context.odd', value: 'action.target' })],
		['"shuffle" in the view', (tomaton) => (tomaton.mainFunction.view.votes = 'shuffle(context.votes)')],
		['"random" in the result', (tomaton) => (tomaton.mainFunction.result = 'actors.map(p, random(0, 1))')],
		['a state named after a CEL word', (tomaton) => (states(tomaton).return = { type: 'final' })],
		['a type that contains itself', (tomaton) => (tomaton.$defs.Node = struct({ value: { type: 'integer' }, next: { $ref: '#/$defs/Node' } }))],
		['a type that contains itself through a list', (tomaton) => (tomaton.$defs.Tree = struct({ children: { type: 'array', maxItems: 4, items: { $ref: '#/$defs/Tree' } } }))],
		[
			'a type that contains itself through another type',
			(tomaton) => {
				tomaton.$defs.Hen = struct({ egg: { $ref: '#/$defs/Egg' } });
				tomaton.$defs.Egg = struct({ hen: { $ref: '#/$defs/Hen' } });
			},
		],
		['a type that is only a name for itself', (tomaton) => (tomaton.$defs.Loop = { $ref: '#/$defs/Loop' })],
	])('%s', (_label, change) => {
		const tomaton = changed(change);
		expect(matchesSpec(tomaton)).toBe(true);
		expect(reasonsOf(tomaton)).not.toEqual([]);
	});
});

describe('the type spec on its own', () => {
	it.each<readonly [string, unknown]>([
		['a string with a length limit', { type: 'string', maxLength: 20 }],
		['a string with fixed values', { type: 'string', enum: ['X', 'O'] }],
		['a whole number', { type: 'integer', minimum: 0, maximum: 8 }],
		['a number', { type: 'number' }],
		['true or false', { type: 'boolean' }],
		['a list', { type: 'array', maxItems: 9, items: { type: 'integer' } }],
		['a struct', { type: 'object', additionalProperties: false, required: ['rank', 'suit'], properties: { rank: { type: 'integer' }, suit: { $ref: '#/$defs/Suit' } } }],
		['a list of lists of structs', { type: 'array', maxItems: 3, items: { type: 'array', maxItems: 3, items: struct({ mark: { type: 'string', maxLength: 1 } }) } }],
		['a reference', { $ref: '#/$defs/Card', description: 'the top card' }],
	])('accepts %s', (_label, type) => {
		expect(isType(type)).toBe(true);
	});

	it.each<readonly [string, unknown]>([
		['null', { type: 'null' }],
		['a union of types', { type: ['string', 'integer'] }],
		['"oneOf"', { oneOf: [{ type: 'string', maxLength: 1 }, { type: 'integer' }] }],
		['a list without a size limit', { type: 'array', items: { type: 'integer' } }],
		['a list without an item type', { type: 'array', maxItems: 3 }],
		['a map', { type: 'object', maxProperties: 8, additionalProperties: { type: 'boolean' } }],
		['a struct that allows other fields', { type: 'object', properties: { rank: { type: 'integer' } } }],
		['an unsupported keyword', { type: 'string', maxLength: 5, pattern: '^a' }],
		['a mistake deep inside', { type: 'array', maxItems: 3, items: struct({ marks: { type: 'array', items: { type: 'integer' } } }) }],
		['a field name with a space', struct({ 'top card': { type: 'integer' } })],
		['a reference to outside "$defs"', { $ref: '#/mainFunction/contextSchema' }],
		['a reference to another file', { $ref: 'https://example.com/card.json' }],
		['a reference to the whole document', { $ref: '#' }],
		['something that is not an object', 'string'],
	])('refuses %s', (_label, type) => {
		expect(isType(type)).toBe(false);
	});
});

describe('expressions', () => {
	it('are one definition in the spec, marked as CEL', () => {
		const spec = JSON.parse(generated['tomaton.schema.json']!);
		expect(spec.$defs.Cel).toMatchObject({ type: 'string', format: 'cel', minLength: 1, maxLength: 2000 });
		// Guards, the path and the value of an assign, `activeActors`, `result`, a view field and an info field.
		expect(generated['tomaton.schema.json']!.match(/"\$ref": "#\/\$defs\/Cel"/g)!.length).toBeGreaterThanOrEqual(10);
	});
});
