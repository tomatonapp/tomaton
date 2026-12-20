/** The `assigns` of a state: each path is a place in the context, and each value fits what is there. */
import { Effect } from 'effect';
import type { AssignDefinition } from '../../definitions/index.ts';
import { type CelDefinition, celDefinitionWithImpureFunctions } from '../../cel/cel.ts';
import { invalid, joinPath } from '../../invalid_reason.ts';
import type { Place } from '../../cel/place.ts';
import { compile, typeIfCompiles } from './expressions.ts';

/**
 * Checks that every `[...]` of a path picks an item of a list by a whole
 * number. CEL alone would also take a struct read with text in brackets,
 * `context["current"]`, and an index hidden with `dyn`, neither of which
 * says, when the tomaton is checked, which place is written; a field is
 * written as `.current`.
 */
const checkIndexes = Effect.fn(function* ({ celDefinition, place, path }: { readonly celDefinition: CelDefinition; readonly place: Place; readonly path: string }) {
	for (const segment of place.segments) {
		if ('at' in segment) {
			const type = yield* typeIfCompiles({ celDefinition, expression: segment.at });
			if (type !== 'int') {
				return yield* invalid({ path, message: `an index in a path must be a whole number, but [${segment.at}] produces ${type ?? 'nothing that compiles'}` });
			}
		}
	}
});

/**
 * Checks one assign: its path names a place inside `context`, and its value
 * fits the type CEL says is there. The value is the one place in a tomaton that
 * may call `shuffle` and `random`, so it is compiled in a CEL definition
 * made with them, and the path is not. `null` fits no place, because no type
 * holds it: nothing is ever removed from the context.
 */
const checkAssign = Effect.fn(function* ({ celDefinition, assign, path }: { readonly celDefinition: CelDefinition; readonly assign: AssignDefinition; readonly path: string }) {
	const pathAt = joinPath(path, 'path');
	const valueAt = joinPath(path, 'value');
	const destination = yield* compile({ celDefinition, expression: assign.path, path: pathAt });
	const { place } = destination;
	if (place === undefined || place.root !== 'context' || place.segments.length === 0) {
		return yield* invalid({ path: pathAt, message: 'must name a place inside `context`: a field, or an item picked with [...], such as context.score or context.items[0]' });
	}
	yield* checkIndexes({ celDefinition, place, path: pathAt });
	const valueCelDefinition = celDefinitionWithImpureFunctions(celDefinition);
	const value = yield* compile({ celDefinition: valueCelDefinition, expression: assign.value, path: valueAt });
	// Let CEL decide whether the value fits: both branches of `?:` must have
	// the same type. This also accepts `[]` for any list.
	const fits = yield* typeIfCompiles({ celDefinition: valueCelDefinition, expression: `true ? (${assign.path}\n) : (${assign.value}\n)` });
	if (fits !== destination.type) {
		return yield* invalid({ path: valueAt, message: `must produce ${destination.type}, but produces ${value.type}` });
	}
});

/** Checks the assigns of a state, in order. */
export const checkAssigns = Effect.fn(function* ({
	celDefinition,
	assigns,
	path,
}: {
	readonly celDefinition: CelDefinition;
	readonly assigns: ReadonlyArray<AssignDefinition> | undefined;
	readonly path: string;
}) {
	for (const [index, assign] of (assigns ?? []).entries()) {
		yield* checkAssign({ celDefinition, assign, path: joinPath(path, index) });
	}
});
