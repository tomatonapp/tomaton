/** What the CEL library says went wrong, as one error with one message. */
import { Environment } from '@marcbachmann/cel-js';
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { CelError, toCelError } from '../error.ts';

/** What the library throws, or reports, for an expression that does not compile. */
const libraryErrorFor = (expression: string): unknown => {
	try {
		const checked = new Environment().parse(expression).check();
		return checked.error;
	} catch (error) {
		return error;
	}
};

describe('toCelError', () => {
	it('gives a `CelError`, which code can tell from other errors by its tag', () => {
		const error = toCelError(new Error('boom'));
		expect(error).toBeInstanceOf(CelError);
		expect(error._tag).toBe('CelError');
	});

	it.each<readonly [string, unknown, string]>([
		['an Error', new Error('boom'), 'boom'],
		// The library's errors carry a one-line `summary`; their `message` adds the source with a marker under it.
		['an error with a summary: the summary, which is one line', { summary: 'Unknown variable: scores', message: 'Unknown variable: scores\n\n> 1 | scores' }, 'Unknown variable: scores'],
		['an error with only a message', { message: 'expected a list' }, 'expected a list'],
		['a summary that is not text is passed over for the message', { summary: 5, message: 'expected a list' }, 'expected a list'],
		['text that was thrown', 'out of range', 'out of range'],
		['a number that was thrown', 42, '42'],
		['null', null, 'null'],
		['nothing', undefined, 'undefined'],
	])('%s', (_label, thrown, expected) => {
		expect(toCelError(thrown).message).toBe(expected);
	});

	it('keeps to one line what the library says about an expression that cannot be parsed', () => {
		expect(toCelError(libraryErrorFor('1 +')).message).toBe('Unexpected token: EOF');
	});

	it('keeps to one line what the library says about an expression that does not type-check', () => {
		expect(toCelError(libraryErrorFor('scores + 1')).message).toBe('Unknown variable: scores');
	});

	it('can be failed with and caught by its tag', () => {
		const program = Effect.fail(toCelError(new Error('boom'))).pipe(Effect.catchTag('CelError', (error) => Effect.succeed(`caught: ${error.message}`)));
		expect(Effect.runSync(program)).toBe('caught: boom');
	});
});
