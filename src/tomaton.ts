/** Making a tomaton of a definition that was validated (`validateTomaton`). What is done with one is `proceed` and `extract`. */
import { Effect } from 'effect';
import { entryOf, makeBase, makeObjectClasses, makeTo } from './cel/environment.ts';
import { ensureNoMistakes, failAt, type InvalidTomaton } from './failure.ts';
import { makeRunnable } from './runnable.ts';
import { NO_EXPRESSION_LIMITS } from './types/limits.ts';
import type { Implementations, Tomaton, TomatonDefinition } from './types/tomaton_types.ts';
import { makeCodecs } from './types/value_codecs.ts';

/** Checks that every function the definition declares was provided. */
const checkFunctionsProvided = ({ definition, functions }: { readonly definition: TomatonDefinition; readonly functions: Implementations }): Effect.Effect<void, InvalidTomaton> =>
	ensureNoMistakes(Object.keys(definition.functions)
		.filter((name) => entryOf({ entries: functions, name }) === undefined)
		.map((name) => failAt({ definitionPath: ['functions', name], message: 'is not provided' })));

/**
 * Makes a tomaton of a definition and of the code of the functions it declares,
 * which may come with others.
 *
 * The definition is trusted: it must have passed `validateTomaton` before. One
 * that did not is not refused here, and may then fail while it runs, or call
 * `text.matches(pattern)`, whose time has no bound.
 */
export const makeTomatonEffect: (_: { readonly definition: TomatonDefinition; readonly functions: Implementations }) => Effect.Effect<Tomaton, InvalidTomaton> = Effect.fn(function* ({ definition, functions }) {
	yield* checkFunctionsProvided({ definition, functions });
	const classes = makeObjectClasses(definition);
	const base = yield* makeBase({ definition, limits: NO_EXPRESSION_LIMITS, classes });
	const codecs = yield* makeCodecs({ definition, classes });
	const { states, extractors } = yield* makeRunnable({ definition, functions, classes, base, to: makeTo(definition.states) });
	return { codecs, states, extractors };
});
