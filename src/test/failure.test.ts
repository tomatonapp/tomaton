import { Effect } from 'effect';
import { expect, it } from 'vitest';
import { failAt, invalidTomatonOf, writeDefinitionPath, ensureNoMistakes, TomatonFailed } from '../failure.ts';

it('is a failure an Effect is told by its tag, which says where and why', () => {
	const failing: Effect.Effect<never, TomatonFailed> = Effect.fail(new TomatonFailed({ path: 'isOver', message: 'no such field' }));
	const said = failing.pipe(Effect.catchTag('TomatonFailed', ({ path, message }) => Effect.succeed(`${path}: ${message}`)));
	expect(Effect.runSync(said)).toBe('isOver: no such field');
});

it('writes a place as it is read in code', () => {
	expect(writeDefinitionPath(['states', 'takeOne', 'assigns', 0, 'value'])).toBe('states.takeOne.assigns[0].value');
	expect(writeDefinitionPath([])).toBe('');
});

it('makes every check and fails with all the mistakes they find, or with none succeeds', () => {
	const wrong = [failAt({ definitionPath: ['states', 'start'], message: 'one' }), Effect.void, failAt({ definitionPath: ['context'], message: 'two' })];
	expect(Effect.runSync(Effect.flip(ensureNoMistakes(wrong))).mistakes).toEqual([{ path: 'states.start', message: 'one' }, { path: 'context', message: 'two' }]);
	expect(Effect.runSync(ensureNoMistakes([Effect.void]))).toBeUndefined();
});

it('makes one mistake the failure of it all', () => {
	const mistake = { path: '$defs.Card', message: 'one' };
	expect(invalidTomatonOf(mistake).mistakes).toEqual([mistake]);
});
