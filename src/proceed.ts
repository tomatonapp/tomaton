/** Proceeding a tomaton: one input goes from state to state, and the context changes on its way. */
import { Effect } from 'effect';
import { withValueAt } from './cel/assign.ts';
import { StateName } from './cel/environment.ts';
import { makeSizeCheck, type SizeCheck } from './context_size.ts';
import { type DefinitionPath, TomatonFailed } from './failure.ts';
import { decodeContextAndInput, failedIn, runAt, type Values } from './running.ts';
import type { CelObject } from './types/cel_schema.ts';
import { checkProceedLimits, type ProceedLimits } from './types/limits.ts';
import { FINAL, type RunnableAssign, type RunnableExpression, type RunnableState, START, type Tomaton } from './types/tomaton_types.ts';

/** Gives the context after one assign, whose path and value are both worked out from the context before it. */
const runAssign = Effect.fn(function* ({ assign, input, ctx, checkSize, definitionPath }: { readonly assign: RunnableAssign; readonly input: Values; readonly ctx: object; readonly checkSize: SizeCheck; readonly definitionPath: DefinitionPath }) {
	const values = { ...input, ctx };
	const pathAt = [...definitionPath, 'path'];
	const segments = yield* runAt({ definitionPath: pathAt, run: () => assign.path.segmentsFor(values) });
	const value = yield* runAt({ definitionPath: [...definitionPath, 'value'], run: () => assign.value.run(values) });
	const after = yield* runAt({ definitionPath: pathAt, run: () => withValueAt({ container: ctx, segments, value }) });
	yield* runAt({ definitionPath, run: () => checkSize(after) });
	return after;
});

/** The name of the state a `next` gives. It throws on anything else, which only a definition that was not validated gives. */
const getNextName = ({ next, values }: { readonly next: RunnableExpression; readonly values: Values }): string => {
	const given = next.run(values);
	if (!(given instanceof StateName)) {
		throw new Error('gives no state');
	}
	return given.name;
};

/** Does the assigns of one state in order, and gives the context after them with the name of the state to go to. */
const runState = Effect.fn(function* ({ state, input, ctx: before, checkSize, definitionPath }: { readonly state: RunnableState; readonly input: Values; readonly ctx: object; readonly checkSize: SizeCheck; readonly definitionPath: DefinitionPath }) {
	let ctx = before;
	for (const [index, assign] of state.assigns.entries()) {
		ctx = yield* runAssign({ assign, input, ctx, checkSize, definitionPath: [...definitionPath, 'assigns', index] });
	}
	const values = { ...input, ctx };
	const nextName = yield* runAt({ definitionPath: [...definitionPath, 'next'], run: () => getNextName({ next: state.next, values }) });
	return { ctx, nextName };
});

/**
 * Gives the context after one input, which enters at `start` and goes on until
 * a state gives `final`. The one handed in stays as it was, also when it fails.
 *
 * Without `limits.states`, states that lead to each other without an end run
 * for ever, until the Effect is interrupted.
 */
export const proceedEffect: (_: { readonly tomaton: Tomaton; readonly context: CelObject; readonly input: CelObject; readonly limits?: ProceedLimits }) => Effect.Effect<CelObject, TomatonFailed> = Effect.fn(function* ({ tomaton: { codecs, states }, context, input: given, limits = {} }) {
	checkProceedLimits(limits);
	const { input, ctx: before } = yield* decodeContextAndInput({ codecs, context, input: given });
	const checkSize = makeSizeCheck(limits.contextBytes);
	yield* runAt({ definitionPath: ['context'], run: () => checkSize(before) });
	const { states: mostStates = Infinity } = limits;
	let ctx: object = before;
	let name = START;
	let enteredCount = 0;
	while (name !== FINAL) {
		enteredCount += 1;
		if (enteredCount > mostStates) {
			return yield* new TomatonFailed({ path: 'states', message: `went through more than ${mostStates} states` });
		}
		const state = states[name];
		if (state === undefined) {
			return yield* new TomatonFailed({ path: 'states', message: `there is no state "${name}"` });
		}
		({ ctx, nextName: name } = yield* runState({ state, input, ctx, checkSize, definitionPath: ['states', name] }));
	}
	return yield* codecs.context.encode(ctx).pipe(Effect.mapError(failedIn('context')));
});
