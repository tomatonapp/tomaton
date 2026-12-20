/** The pieces every section is written with: a described key, a value in one of several forms, a name, and a CEL expression. */
import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { Cel, MAX_EXPRESSION_LENGTH, NAME_PATTERN, Name, oneForm, optional, required, specOnly } from '../shared.ts';
import { type Case, reasonLinesOf } from './reason_lines.ts';

const specOf = (schema: Schema.Top) => Schema.toJsonSchemaDocument(schema);

describe('required and optional keys', () => {
	const Keys = Schema.Struct({
		must: required({ schema: Schema.String, description: 'Must be given.' }),
		may: optional({ schema: Schema.String, description: 'May be left out.' }),
	});

	it.each<Case>([
		['both given', { must: 'a', may: 'b' }, []],
		['the optional one left out', { must: 'a' }, []],
		['the required one left out', { may: 'b' }, ['must: Missing key']],
		['an optional key cannot be given as undefined: it is there or it is not', { must: 'a', may: undefined }, ['may: Expected string']],
	])('%s', (_label, value, expected) => {
		expect(reasonLinesOf({ schema: Keys, value })).toEqual(expected);
	});

	it('put the description of each key in the spec, and say which key is required', () => {
		const { schema } = specOf(Keys);
		expect(schema).toMatchObject({
			required: ['must'],
			properties: { must: { type: 'string', allOf: [{ description: 'Must be given.' }] }, may: { type: 'string', allOf: [{ description: 'May be left out.' }] } },
		});
	});
});

describe('oneForm: a value written in the form its `type` names', () => {
	const forms = {
		circle: Schema.Struct({ type: Schema.Literal('circle'), radius: Schema.Number }),
		square: Schema.Struct({ type: Schema.Literal('square'), side: Schema.Number }),
	};
	const Shape = oneForm({ identifier: 'Shape', forms });
	const WHICH = '"type" must be one of "circle", "square"';

	it.each<Case>([
		['a value in the first form', { type: 'circle', radius: 1 }, []],
		['a value in the second form', { type: 'square', side: 2 }, []],
		// A union would also say what `square` dislikes about this value. Only the form that `type` names is consulted.
		['a mistake is reported against the named form only', { type: 'circle', side: 1 }, ['side: Expected no excess property', 'radius: Missing key']],
		['a `type` that names no form', { type: 'triangle' }, [`type: ${WHICH}`]],
		['no `type`', { radius: 1 }, [`type: ${WHICH}`]],
		['a `type` that is not a string', { type: 1 }, [`type: ${WHICH}`]],
		['a `type` that names something every JavaScript object has', { type: 'toString' }, [`type: ${WHICH}`]],
		['a string', 'circle', [': expected an object with "type"']],
		['a list', [], [': expected an object with "type"']],
		['null', null, [': expected an object with "type"']],
	])('%s', (_label, value, expected) => {
		expect(reasonLinesOf({ schema: Shape, value })).toEqual(expected);
	});

	it('gives back the value as the form it was read as', () => {
		expect(Schema.decodeUnknownSync(Shape)({ type: 'square', side: 2 })).toEqual({ type: 'square', side: 2 });
	});

	it('is one named, empty definition to the spec generator, which `spec/generate.ts` fills in', () => {
		const { schema, definitions } = specOf(Schema.Struct({ shape: Shape }));
		expect(schema).toMatchObject({ properties: { shape: { $ref: '#/$defs/ShapeEncoded' } } });
		expect(definitions).toEqual({ ShapeEncoded: {} });
	});
});

describe('specOnly: something the spec says and the validator checks itself', () => {
	const Lowercase = Schema.String.check(specOnly({ pattern: '^[a-z]+$' }));

	it('never refuses a value', () => {
		expect(reasonLinesOf({ schema: Lowercase, value: 'NOT LOWERCASE' })).toEqual([]);
	});

	it('adds its fragment to the generated JSON Schema', () => {
		expect(specOf(Lowercase).schema).toEqual({ type: 'string', pattern: '^[a-z]+$' });
	});
});

describe('Name', () => {
	it('is any string when decoded: the validator checks names, so it can say what kind of name is wrong', () => {
		expect(reasonLinesOf({ schema: Name, value: 'not a name!' })).toEqual([]);
		expect(reasonLinesOf({ schema: Name, value: 5 })).toEqual([': Expected string']);
	});

	it('shows the pattern in the spec', () => {
		expect(specOf(Name).schema).toEqual({ type: 'string', pattern: NAME_PATTERN });
	});

	it.each([
		['a', true],
		['castVote', true],
		['CAST_VOTE', true],
		['_hidden', true],
		['actor2', true],
		['2actors', false],
		['cast-vote', false],
		['cast vote', false],
		['', false],
		['naïve', false],
		['a.b', false],
	])('the pattern: %j matches is %s', (name, matches) => {
		expect(new RegExp(NAME_PATTERN).test(name)).toBe(matches);
	});
});

describe('Cel', () => {
	const LENGTH = `: Expected a value with a length between 1 and ${MAX_EXPRESSION_LENGTH}`;

	it.each<Case>([
		['an expression', 'context.currentActorIndex == actorIndex', []],
		['one character', '1', []],
		// Whether it is valid CEL is the validator's job; the definition only says it is text of a sensible length.
		['text that is not CEL at all', 'this is not ) CEL', []],
		['the longest allowed', 'x'.repeat(MAX_EXPRESSION_LENGTH), []],
		['one character too long', 'x'.repeat(MAX_EXPRESSION_LENGTH + 1), [LENGTH]],
		['nothing', '', [LENGTH]],
		['a number', 5, [': Expected Cel']],
		['an object', { value: '1' }, [': Expected Cel']],
	])('%s', (_label, value, expected) => {
		expect(reasonLinesOf({ schema: Cel, value })).toEqual(expected);
	});

	it('is 2,000 characters at most', () => {
		expect(MAX_EXPRESSION_LENGTH).toBe(2_000);
	});

	it('is one definition in the spec, marked with the format `cel`', () => {
		const { schema, definitions } = specOf(Cel);
		expect(schema).toEqual({ $ref: '#/$defs/Cel' });
		expect(definitions.Cel).toMatchObject({ type: 'string', minLength: 1, maxLength: MAX_EXPRESSION_LENGTH, format: 'cel' });
	});
});
