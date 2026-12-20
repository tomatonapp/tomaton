/** The initial context of a tomaton complies with the type declared for it, and is not too large to store. */
import { Effect } from 'effect';
import { MAX_CONTEXT_BYTES } from '../../definitions/index.ts';
import { decode } from '../../invalid_reason.ts';
import { checkStoredSize } from '../stored_size.ts';
import type { ValidTomaton } from '../valid_tomaton.ts';

/** Checks `initialContext` against `contextSchema`, and against the size a context may have. */
export const checkInitialContext = Effect.fn(function* ({ schemas, definition }: Pick<ValidTomaton, 'schemas' | 'definition'>) {
	const { initialContext } = definition.mainFunction;
	yield* decode({ schema: schemas.context, value: initialContext, path: 'mainFunction.initialContext' });
	yield* checkStoredSize({ value: initialContext, limit: MAX_CONTEXT_BYTES, path: 'mainFunction.initialContext', what: 'the context' });
});
