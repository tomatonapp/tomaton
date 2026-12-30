import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Environment } from '@marcbachmann/cel-js';
import { describe, expect, it } from 'vitest';
import { registerSafeMatches } from '../regex_matching.ts';

/** A pattern that JavaScript's `RegExp` takes twice as long for with each letter more. */
const SLOW_PATTERN = '^(a+)+$';

const environmentOf = ({ isExtended }: { readonly isExtended: boolean }) => {
	const environment = new Environment().registerVariable('text', 'string').registerVariable('texts', 'list<string>').registerVariable('anything', 'dyn');
	if (isExtended) {
		registerSafeMatches({ environment });
	}
	return environment;
};

describe('matches(text, pattern)', () => {
	const resultOf = ({ text, pattern }: { readonly text: string; readonly pattern: string }) => environmentOf({ isExtended: true }).evaluate(`matches(text, ${JSON.stringify(pattern)})`, { text });

	it.each([
		{ text: 'foobar', pattern: 'foo.*', gives: true },
		{ text: 'foobar', pattern: 'oba', gives: true },
		{ text: 'foobar', pattern: '^oba', gives: false },
		{ text: 'été 7', pattern: '^\\p{L}+ \\d$', gives: true },
		{ text: '', pattern: '', gives: true },
	])('says whether "$pattern" is anywhere in "$text"', ({ text, pattern, gives }) => {
		expect(resultOf({ text, pattern })).toBe(gives);
	});

	it('takes no longer for a pattern that is slow in JavaScript', () => {
		const start = performance.now();
		expect(resultOf({ text: `${'a'.repeat(100_000)}!`, pattern: SLOW_PATTERN })).toBe(false);
		expect(performance.now() - start).toBeLessThan(2_000);
	});

	it.each(['(a)\\1', 'a(?=b)', '[', '(a{1000}){1000}'])('fails on %s, which RE2 does not take', (pattern) => {
		expect(() => resultOf({ text: 'a', pattern })).toThrow('error parsing regexp');
	});

	it('takes two texts and nothing else', () => {
		expect(environmentOf({ isExtended: true }).parse('matches(text, 1)').check().valid).toBe(false);
	});
});

describe('the library alone', () => {
	it('still lacks matches(text, pattern)', () => {
		expect(environmentOf({ isExtended: false }).parse('matches(text, "a")').check().valid).toBe(false);
	});

	it('makes a RegExp of a text in one place, which is text.matches(pattern)', () => {
		const folder = dirname(fileURLToPath(import.meta.resolve('@marcbachmann/cel-js')));
		const lines = readdirSync(folder)
			.filter((file) => file.endsWith('.js'))
			.flatMap((file) => readFileSync(join(folder, file), 'utf8').split('\n'))
			.filter((line) => /\bRegExp\b/.test(line));
		expect(lines.map((line) => line.trim())).toEqual(['return new RegExp(b).test(a)']);
	});
});
