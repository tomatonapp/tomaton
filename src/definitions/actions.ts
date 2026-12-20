/**
 * The one action of a tomaton: its type (`actionSchema`), and the action an agent
 * starts from (`initialAction`).
 *
 * A tomaton has one action, which every actor sends whenever the tomaton waits
 * for them. It has one type, a struct with every field required, so what an
 * actor sends always has the same shape, and the tomaton reads in it what the
 * state it waits in needs.
 */
import { CelCompatibleObject, CelSchema } from './cel_schema.ts';
import { required } from './shared.ts';

export const actionSchema = required({
	schema: CelSchema,
	description:
		'The type of the one action an actor sends. Must be a struct, written here or as a `$ref` to one in `$defs`. The states of the main function read it as `action`. Declare it in `$defs` when an agent keeps an action in its own context, so that its `contextSchema` can name the type.',
});

export const initialAction = required({
	schema: CelCompatibleObject,
	description:
		"A whole action, which must match `actionSchema`. An agent reads it as `initialAction`, to start the action it sends from, since an expression cannot build a struct. The tomaton's own expressions do not read it.",
});
