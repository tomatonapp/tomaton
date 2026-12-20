/** How much room a value takes where it is stored, and the check that it is not too much. */
import { Effect } from 'effect';
import { invalid } from '../invalid_reason.ts';

/** The bytes a value takes as it is stored: JSON without whitespace, in UTF-8. */
const storedBytesOf = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

/** Checks that `value` takes at most `limit` bytes when stored. `what` names it in the reason, such as "a tomaton definition". */
export const checkStoredSize = Effect.fn(function* ({ value, limit, path, what }: { readonly value: unknown; readonly limit: number; readonly path: string; readonly what: string }) {
	const bytes = storedBytesOf(value);
	if (bytes > limit) {
		return yield* invalid({ path, message: `${what} may take at most ${limit} bytes as JSON without whitespace, and this one takes ${bytes}` });
	}
});
