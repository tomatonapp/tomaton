import { Effect } from 'effect';
import { expect, it } from 'vitest';
import { readDefinition } from '../read_definition.ts';
import { DEFAULT_DEFINITION_LIMITS } from '../../types/limits.ts';
import { as, makingOf, objectOf } from '../../test/making.ts';

const { definition } = makingOf();
const mistakesOf = ({ given, limits = DEFAULT_DEFINITION_LIMITS }: { readonly given: unknown; readonly limits?: typeof DEFAULT_DEFINITION_LIMITS }) =>
	Effect.runSync(readDefinition({ given, limits }).pipe(Effect.match({ onSuccess: () => [], onFailure: ({ mistakes }) => mistakes.map(({ path, message }) => `${path}: ${message}`) })));

it('gives back what has the form of a definition, whatever its expressions say', () => {
	const given = { ...definition, extractors: { broken: { ...as('1 +', 'nobody'), returns: { type: 'integer' } } } };
	expect(Effect.runSync(readDefinition({ given, limits: DEFAULT_DEFINITION_LIMITS }))).toEqual(given);
});

it('tells everything that is not in the form, each once and with its place', () => {
	const { input: _, ...given } = { ...definition, more: 1, states: { start: { assigns: [{ path: as('ctx.stones', 'ctx') }], next: as('to.final', 'to') } }, context: objectOf({ 'a b': { type: 'integer' } }) };
	expect(mistakesOf({ given }).sort()).toEqual(['context.properties.a b: a name must be letters, digits and "_", and start with a lowercase letter: only a type starts with a capital', 'input: Missing key', 'more: Expected no excess property', 'states.start.assigns[0].value: Missing key']);
});

it('holds it to the limits', () => {
	const limits = { ...DEFAULT_DEFINITION_LIMITS, name: { length: 5 } };
	expect(mistakesOf({ given: definition, limits })).toContainEqual(expect.stringContaining('must have 5 characters or fewer'));
});
