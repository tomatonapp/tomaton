import { Data } from 'effect';

/** An expression that does not compile, or that failed while it ran. */
export class CelError extends Data.TaggedError('CelError')<{ readonly message: string }> {}

/** What the CEL library, or a conversion, says went wrong. */
export const toCelError = (error: unknown): CelError => {
	if (typeof error === 'object' && error !== null) {
		const { summary, message } = error as { summary?: unknown; message?: unknown };
		if (typeof summary === 'string') {
			return new CelError({ message: summary });
		}
		if (typeof message === 'string') {
			return new CelError({ message });
		}
	}
	return new CelError({ message: String(error) });
};
