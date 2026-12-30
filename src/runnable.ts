/**
 * Makes the states and the extractors of a valid definition ready to run.
 *
 * All expressions share one environment, which has every name a scope lists:
 * that each uses only its own was found when the definition was validated. An
 * expression is compiled the first time it is run, so one that never runs
 * costs nothing.
 */
import { type Environment, serialize } from '@marcbachmann/cel-js';
import { Effect } from 'effect';
import { environmentOf, type Making, reasonOf } from './cel/environment.ts';
import { compile, segmentsOf } from './cel/expression.ts';
import { type InvalidTomaton, invalidTomatonOf } from './failure.ts';
import type { RunnableExpression, RunnablePath, RunnableState, State, Tomaton, TomatonDefinition } from './types/tomaton_types.ts';

/** Every name that some scope lists. */
const namesInScopes = ({ states, extractors }: TomatonDefinition): ReadonlyArray<string> => {
	const expressions = [...Object.values(states).flatMap(({ assigns, next }) => [...assigns.flatMap(({ path, value }) => [path, value]), next]), ...Object.values(extractors)];
	return [...new Set(expressions.flatMap(({ scope }) => scope))];
};

/** Calls `make` the first time, and gives what it made each time. */
const once = <Value extends object>(make: () => Value): (() => Value) => {
	let made: Value | undefined;
	return () => (made ??= make());
};

const expressionOf = ({ environment, text }: { readonly environment: Environment; readonly text: string }): RunnableExpression => {
	const compiled = once(() => ({ run: compile({ environment, text }).run }));
	return { run: (values) => compiled().run(values) };
};

const pathOf = ({ environment, text }: { readonly environment: Environment; readonly text: string }): RunnablePath => {
	const segments = once(() => {
		const found = segmentsOf(compile({ environment, text }).ast);
		if (found === undefined) {
			throw new Error(`"${text}" names no place in the context`);
		}
		return found.map((segment) => (typeof segment === 'string' ? segment : expressionOf({ environment, text: serialize(segment) })));
	});
	return { segmentsFor: (values) => segments().map((segment) => (typeof segment === 'string' ? segment : segment.run(values))) };
};

const stateOf = ({ environment, state: { assigns, next } }: { readonly environment: Environment; readonly state: State }): RunnableState => ({
	assigns: assigns.map(({ path, value }) => ({ path: pathOf({ environment, text: path.expression }), value: expressionOf({ environment, text: value.expression }) })),
	next: expressionOf({ environment, text: next.expression }),
});

/** Makes the states and the extractors ready to run. Fails when a scope lists a name there is not, and finds nothing else wrong. */
export const makeRunnable = Effect.fn(function* (making: Making): Effect.fn.Return<Pick<Tomaton, 'states' | 'extractors'>, InvalidTomaton> {
	const { states, extractors } = making.definition;
	const environment = yield* Effect.try({
		try: () => environmentOf({ scope: namesInScopes(making.definition), making }),
		catch: (error) => invalidTomatonOf({ path: '', message: reasonOf(error) }),
	});
	return {
		states: Object.fromEntries(Object.entries(states).map(([name, state]) => [name, stateOf({ environment, state })])),
		extractors: Object.fromEntries(Object.entries(extractors).map(([name, { expression }]) => [name, expressionOf({ environment, text: expression })])),
	};
});
