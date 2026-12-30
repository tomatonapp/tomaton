/** What CEL's library can call and no expression of a definition may. */
import type { ASTNode } from '@marcbachmann/cel-js';

interface ForbiddenCall {
	/** How it is called: `call` is `name(…)`, and `rcall` is `value.name(…)`. */
	readonly op: 'call' | 'rcall';
	readonly name: string;
	readonly message: string;
}

const FORBIDDEN_CALLS: ReadonlyArray<ForbiddenCall> = [
	// The library runs it by JavaScript's `RegExp`, whose time has no bound.
	{ op: 'rcall', name: 'matches', message: 'may not call text.matches(pattern): write matches(text, pattern)' },
	// A mistake it hides is found in the middle of a session, and everything here has a type that is known.
	{ op: 'call', name: 'dyn', message: 'may not call dyn(value): it hides the type of the value from the check' },
];

const isNode = (part: unknown): part is ASTNode => typeof part === 'object' && part !== null && 'op' in part;

const forbiddenBy = (node: ASTNode): ForbiddenCall | undefined => FORBIDDEN_CALLS.find(({ op, name }) => node.op === op && node.args[0] === name);

/** The first forbidden call in an expression, or in any part of one, as a mistake tells it, or `undefined`. CEL writes the name of what it calls out and never works it out, so none is missed. */
export const forbiddenCallIn = (part: unknown): string | undefined => {
	if (Array.isArray(part)) {
		for (const inner of part) {
			const found = forbiddenCallIn(inner);
			if (found !== undefined) {
				return found;
			}
		}
		return undefined;
	}
	return isNode(part) ? (forbiddenBy(part)?.message ?? forbiddenCallIn(part.args)) : undefined;
};
