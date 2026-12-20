/** The one action of a tomaton: `actionSchema` and `initialAction`. */
import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { actionSchema, initialAction } from '../actions.ts';
import { type Case, reasonLinesOf } from './reason_lines.ts';

const Section = Schema.Struct({ actionSchema, initialAction });
const VOTE = { type: 'object', additionalProperties: false, required: ['target'], properties: { target: { type: 'integer' } } };

describe('actionSchema', () => {
	it.each<Case>([
		['a struct written inline', { actionSchema: VOTE, initialAction: { target: -1 } }, []],
		['a struct that refers to a named type', { actionSchema: { $ref: '#/$defs/Vote' }, initialAction: { target: -1 } }, []],
		// That the action is a struct is checked by the validator with the tomaton's types in hand.
		['a type that is not a struct, which only the validator refuses', { actionSchema: { type: 'integer' }, initialAction: {} }, []],
		['is required', { initialAction: {} }, ['actionSchema: Missing key']],
		['must be a type declaration', { actionSchema: { type: 'vote' }, initialAction: {} }, ['actionSchema.type: "type" must be one of "string", "integer", "number", "boolean", "array", "object"']],
	])('%s', (_label, value, expected) => {
		expect(reasonLinesOf({ schema: Section, value })).toEqual(expected);
	});
});

describe('initialAction', () => {
	it.each<Case>([
		// That it matches `actionSchema` is checked by the validator, which knows the type.
		['an object of any fields, which only the validator checks against the action type', { actionSchema: VOTE, initialAction: { anything: 'goes' } }, []],
		['is required', { actionSchema: VOTE }, ['initialAction: Missing key']],
		['must be an object', { actionSchema: VOTE, initialAction: [] }, ['initialAction: Expected object']],
	])('%s', (_label, value, expected) => {
		expect(reasonLinesOf({ schema: Section, value })).toEqual(expected);
	});

	it('holds no null, which no type allows', () => {
		expect(reasonLinesOf({ schema: Section, value: { actionSchema: VOTE, initialAction: { target: null } } })).not.toEqual([]);
	});
});
