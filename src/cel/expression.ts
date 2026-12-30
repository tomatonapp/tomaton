/** What checking an expression and running it share: compiling it in an environment, and reading a path. */
import type { ASTNode, Environment } from '@marcbachmann/cel-js';
import { CONTEXT } from '../types/name.ts';

/** An expression compiled in an environment, which it holds on to for as long as it is kept itself. */
export interface Compiled {
	/** The type it gives, as CEL writes it. */
	readonly type: string;
	readonly run: (values: Readonly<Record<string, unknown>>) => unknown;
	readonly ast: ASTNode;
}

/** Compiles an expression, which finds its type. Plain, and throws what the library does. */
export const compile = ({ environment, text }: { readonly environment: Environment; readonly text: string }): Compiled => {
	const parsed = environment.parse(text);
	const { valid, type, error } = parsed.check();
	if (!valid || type === undefined) {
		throw error ?? new Error('has no type');
	}
	return { type, run: (values) => parsed(values), ast: parsed.ast };
};

/** The segments of a path that names a place inside the context, such as `chosen` and the index `actorIndex` of `ctx.chosen[actorIndex]`, or `undefined` when it names none. */
export const segmentsOf = (node: ASTNode): ReadonlyArray<string | ASTNode> | undefined => {
	if (node.op !== '.' && node.op !== '[]') {
		return undefined;
	}
	const [inner, segment] = node.args;
	const before = inner.op === 'id' && inner.args === CONTEXT ? [] : segmentsOf(inner);
	return before === undefined ? undefined : [...before, segment];
};
