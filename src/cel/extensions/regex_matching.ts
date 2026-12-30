/**
 * Matching a text against a regular expression.
 *
 * CEL has `matches(text, pattern)` and `text.matches(pattern)`, both by RE2,
 * whose time grows with the text and no faster. This library has the second
 * alone and runs it by JavaScript's `RegExp`, where a pattern such as `(a+)+$`
 * takes twice as long for each letter more. So the first is added, by RE2, and
 * the second is refused in a definition (`validation/forbidden_calls.ts`).
 */
import type { Environment } from '@marcbachmann/cel-js';
import { RE2JS } from 're2js';

/** Lets the expressions of `environment` call `matches(text, pattern)`, which says whether the pattern is anywhere in the text. A pattern RE2 does not take fails the run. */
export const registerSafeMatches = ({ environment }: { readonly environment: Environment }): void => {
	environment.registerFunction('matches(string, string): bool', (text: string, pattern: string) => RE2JS.compile(pattern).test(text));
};
