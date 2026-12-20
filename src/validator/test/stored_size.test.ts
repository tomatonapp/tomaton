/** How much room a value takes where it is stored. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { checkStoredSize } from '../stored_size.ts';

/** The reason a value is too large, as a `path: message` line, or `fits`. */
const checked = ({ value, limit, path = 'here', what = 'the thing' }: { readonly value: unknown; readonly limit: number; readonly path?: string; readonly what?: string }): string =>
	Effect.runSync(
		checkStoredSize({ value, limit, path, what }).pipe(Effect.match({ onSuccess: () => 'fits', onFailure: (error) => error.reasons.map((reason) => `${reason.path}: ${reason.message}`).join('\n') })),
	);

describe('checkStoredSize', () => {
	it('measures the value as JSON without whitespace', () => {
		// {"a":[1,2]} is 11 characters, however it was written.
		expect(checked({ value: { a: [1, 2] }, limit: 11 })).toBe('fits');
		expect(checked({ value: { a: [1, 2] }, limit: 10 })).toBe('here: the thing may take at most 10 bytes as JSON without whitespace, and this one takes 11');
	});

	it('accepts a value exactly at the limit, and refuses one byte more', () => {
		expect(checked({ value: 'x'.repeat(98), limit: 100 })).toBe('fits');
		expect(checked({ value: 'x'.repeat(99), limit: 100 })).toBe('here: the thing may take at most 100 bytes as JSON without whitespace, and this one takes 101');
	});

	it('counts bytes, not characters: text outside ASCII takes more', () => {
		// "あ" is one character and three bytes; with its quotes, five.
		expect(checked({ value: 'あ', limit: 5 })).toBe('fits');
		expect(checked({ value: 'あ', limit: 4 })).toBe('here: the thing may take at most 4 bytes as JSON without whitespace, and this one takes 5');
		// An emoji is two UTF-16 units and four bytes.
		expect(checked({ value: '🎲', limit: 6 })).toBe('fits');
		expect(checked({ value: '🎲', limit: 5 })).not.toBe('fits');
	});

	it('counts the quotes and escapes JSON adds', () => {
		// "a\"b" : a, an escaped quote, b, and the two quotes around.
		expect(checked({ value: 'a"b', limit: 6 })).toBe('fits');
		expect(checked({ value: 'a"b', limit: 5 })).not.toBe('fits');
	});

	it('names what is too large and where it is', () => {
		expect(checked({ value: [1, 2, 3], limit: 1, path: 'mainFunction.initialContext', what: 'the context' })).toBe(
			'mainFunction.initialContext: the context may take at most 1 bytes as JSON without whitespace, and this one takes 7',
		);
	});

	it.each<readonly [string, unknown, number]>([
		['an empty object', {}, 2],
		['an empty list', [], 2],
		['a number', 12345, 5],
		['true', true, 4],
		['nested values', { hands: [[1], []], open: false }, 31],
	])('%s takes the bytes its JSON has', (_label, value, bytes) => {
		expect(checked({ value, limit: bytes })).toBe('fits');
		expect(checked({ value, limit: bytes - 1 })).not.toBe('fits');
	});
});
