import { Environment } from '@marcbachmann/cel-js';
import { describe, expect, it } from 'vitest';
import { registerSafeMatches } from '../../cel/extensions/regex_matching.ts';
import { forbiddenCallIn } from '../forbidden_calls.ts';

const ENVIRONMENT = new Environment().registerVariable('text', 'string').registerVariable('texts', 'list<string>').registerVariable('anything', 'dyn');
registerSafeMatches({ environment: ENVIRONMENT });

describe('text.matches(pattern)', () => {
	const isFound = (expression: string) => forbiddenCallIn(ENVIRONMENT.parse(expression).ast) === 'may not call text.matches(pattern): write matches(text, pattern)';

	it.each([
		'text.matches("a")',
		'text\n.matches ("a") // a comment',
		'!text.matches("a")',
		'(text + "b").matches(text) ? 1 : 2',
		'texts.exists(item, item.matches("a"))',
		'cel.bind(item, text, item.matches("a"))',
		'{"key": [text.matches("a")]}',
		'Card("S", text.matches("a"))',
		'texts[text.matches("a") ? 0 : 1]',
		'anything.matches("a")',
		'{"key": text}.key.matches("a")',
	])('is found in %s', (expression) => {
		expect(isFound(expression)).toBe(true);
	});

	it.each(['matches(text, "a")', 'text.size() > 0', '"text.matches(1)" == text', 'anything.matches', 'texts.map(matches, matches + "a")', '"mat" + "ches"'])('is not found in %s', (expression) => {
		expect(isFound(expression)).toBe(false);
	});

	it.each(['text["mat" + "ches"]("a")', 'text["matches"]("a")', '("mat" + "ches")(text, "a")', 'text.("matches")("a")', 'text.`matches`("a")', 'text.mat\\u0063hes("a")', 'text.?matches("a")'])('has no other way to be written: %s is no CEL', (expression) => {
		expect(() => isFound(expression)).toThrow();
	});

	it.each(['text.matches', 'texts.map(item, text.matches)'])('is no value to be handed on: %s', (expression) => {
		expect(() => ENVIRONMENT.evaluate(expression, { text: 'a', texts: ['a'] })).toThrow();
	});
});

describe('dyn(value)', () => {
	const isFound = (expression: string) => forbiddenCallIn(ENVIRONMENT.parse(expression).ast)?.startsWith('may not call dyn(value)') ?? false;

	it.each(['dyn(1)', 'dyn (1) + 1', 'texts[dyn(0)]', '[1].map(n, dyn(n))', '{"key": dyn(text)}', 'size([dyn(1), dyn("a")])', 'texts.exists(item, dyn(item) > 3)', 'dyn(text).size()'])('is found in %s', (expression) => {
		expect(isFound(expression)).toBe(true);
	});

	it.each(['anything.dyn', '"dyn(1)"', 'texts.map(dyn, dyn + "a")', 'text'])('is not found in %s', (expression) => {
		expect(isFound(expression)).toBe(false);
	});
});
