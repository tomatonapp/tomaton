import { type ASTNode, serialize } from '@marcbachmann/cel-js';

/**
 * Where an assign writes. CEL has no notion of a place to write to, but an
 * expression that only steps into fields and picks items reads exactly one
 * place, so an assign's path is written as that expression.
 */
export interface Place {
	/** The variable the path starts at, for example `context`. */
	readonly root: string;
	readonly segments: ReadonlyArray<Segment>;
}

/** One segment of a path into a value: a field of a struct, or the item of a list that the CEL expression `at` picks. */
export type Segment = { readonly field: string } | { readonly at: string };

/** The place an expression names, or `undefined` when it is not one. */
export const placeOf = (node: ASTNode): Place | undefined => {
	if (node.op === 'id') {
		return { root: node.args, segments: [] };
	}
	if (node.op !== '.' && node.op !== '[]') {
		return undefined;
	}
	const inner = placeOf(node.args[0]);
	if (inner === undefined) {
		return undefined;
	}
	const segment: Segment = node.op === '.' ? { field: node.args[1] } : { at: serialize(node.args[1]) };
	return { root: inner.root, segments: [...inner.segments, segment] };
};
