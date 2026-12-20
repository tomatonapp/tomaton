/** The `actors` section: how many actors a tomaton takes. */
import { Schema } from 'effect';
import { required } from './shared.ts';

export const MAX_ACTORS = 100;

const count = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MAX_ACTORS }));

export const actors = required({
	schema: Schema.Struct({ min: required({ schema: count, description: 'The fewest actors.' }), max: required({ schema: count, description: 'The most actors.' }) }),
	description: 'How many actors the tomaton takes. `min` must not be greater than `max`.',
});
