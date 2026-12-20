/**
 * Doing the assigns of a state or an action: each writes one value to one
 * place in the context, and each sees what the ones before it wrote.
 */
import { Effect } from 'effect';
import { type CelEvaluator, compileExpression } from '../cel/cel.ts';
import { type Key, jsonBytesOf, withValueAt } from '../cel/convert.ts';
import { toCelError } from '../cel/error.ts';
import type { Segment } from '../cel/place.ts';
import { type AssignDefinition, MAX_RUNNING_CONTEXT_BYTES } from '../definitions/index.ts';
import { joinPath } from '../invalid_reason.ts';
import { evaluate, evaluateImpure } from './expressions.ts';
import { failTomaton, toTomatonFailed } from './failure.ts';
import type { RunningState } from './session_state.ts';

/** What every part of doing an assign is given. `path` is where the assign's own `path` is written in the tomaton. */
interface Doing {
	readonly evaluator: CelEvaluator;
	readonly running: RunningState;
	readonly path: string;
}

/** One segment of a path as a key into the context: a field as it is, an index worked out now. */
const keyOf = ({ evaluator, running, path, segment }: Doing & { readonly segment: Segment }) => {
	if ('field' in segment) {
		return Effect.succeed<Key>({ field: segment.field });
	}
	return evaluate({ evaluator, context: running.context, expression: segment.at, path }).pipe(
		// The validator has seen that an index is a whole number; this is the same check on the value itself.
		Effect.flatMap((index) => (typeof index === 'bigint' ? Effect.succeed<Key>({ index }) : failTomaton({ path, message: `the index [${segment.at}] is not a whole number` }))),
	);
};

/** The place an assign writes to, as keys into the context. Each `[...]` of the path is worked out against the context as it is now. */
const keysOf = Effect.fnUntraced(function* ({ evaluator, running, path, expression }: Doing & { readonly expression: string }) {
	const { place } = yield* compileExpression({ celDefinition: evaluator.celDefinition, expression }).pipe(Effect.mapError(toTomatonFailed(path)));
	if (place === undefined) {
		return yield* failTomaton({ path, message: 'is not a place in the context' });
	}
	return yield* Effect.forEach(place.segments, (segment) => keyOf({ evaluator, running, path, segment }));
});

/** Does one assign. Gives the session with the value written into a copy of its context, and the random state after. */
const applyAssign = Effect.fnUntraced(function* ({ evaluator, running, assign, path }: Omit<Doing, 'path'> & { readonly assign: AssignDefinition; readonly path: string }) {
	const pathAt = joinPath(path, 'path');
	const keys = yield* keysOf({ evaluator, running, path: pathAt, expression: assign.path });
	const drawn = yield* evaluateImpure({ evaluator, context: running.context, expression: assign.value, path: joinPath(path, 'value'), random: running.random });
	const context = yield* Effect.try({ try: () => withValueAt({ container: running.context, keys, value: drawn.value }), catch: toCelError }).pipe(Effect.mapError(toTomatonFailed(pathAt)));
	const written: RunningState = { ...running, context, random: drawn.state };
	return written;
});

/**
 * Fails a tomaton whose context has grown past what a running tomaton may hold
 * (`MAX_RUNNING_CONTEXT_BYTES`). The limits of the context's type are only
 * looked at when the tomaton stops, so without this a tomaton that keeps growing
 * its data would be stopped by running out of memory, with no reason given.
 */
const checkRunningSize = ({ running, path }: { readonly running: RunningState; readonly path: string }) =>
	jsonBytesOf(running.context) > MAX_RUNNING_CONTEXT_BYTES
		? failTomaton({ path, message: `the context grew past ${MAX_RUNNING_CONTEXT_BYTES} bytes while the tomaton was running` })
		: Effect.void;

/** Does the assigns of a state or an action, in order, then checks how large the context has become. `path` is where the list is written in the tomaton. */
export const applyAssigns = Effect.fnUntraced(function* ({ evaluator, running, assigns, path }: Doing & { readonly assigns: ReadonlyArray<AssignDefinition> | undefined }) {
	if (assigns === undefined || assigns.length === 0) {
		return running;
	}
	let current = running;
	for (const [index, assign] of assigns.entries()) {
		current = yield* applyAssign({ evaluator, running: current, assign, path: joinPath(path, index) });
	}
	yield* checkRunningSize({ running: current, path });
	return current;
});
