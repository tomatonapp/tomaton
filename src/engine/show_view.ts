/**
 * Where a state says that everyone's view is taken: its `showView`, a
 * transient state's or a state's that waits, of the main function. It is looked
 * at once the state's `assigns` have run and its `next` has chosen where to go;
 * where the tomaton stops the view is taken anyway.
 */
import { Effect } from 'effect';
import type { CelEvaluator } from '../cel/cel.ts';
import { MAX_VIEWS_PER_STOP } from '../definitions/index.ts';
import { joinPath } from '../invalid_reason.ts';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import { isTrue } from './expressions.ts';
import { failTomaton } from './failure.ts';
import type { RunningState } from './session_state.ts';
import { type ViewsTaken, takeViews } from './views_taken.ts';

/** Whether the state written at `path`, which has just finished, takes the view: false without `showView`, else what it gives on the context as it is now. */
export const takesView = ({ evaluator, running, showView, path }: { readonly evaluator: CelEvaluator; readonly running: RunningState; readonly showView: string | undefined; readonly path: string }) =>
	showView === undefined ? Effect.succeed(false) : isTrue({ evaluator, context: running.context, expression: showView, path: joinPath(path, 'showView') });

/**
 * Checks that the view may be taken once more before the tomaton stops. It is
 * taken at most `MAX_VIEWS_PER_STOP` times from one stop of the tomaton to the
 * next, the stop's included: one more fails the tomaton, at the `showView` of
 * the state at `path`, so nothing is left out without a word.
 */
export const checkViewsTaken = ({ viewsTaken, path }: { readonly viewsTaken: ReadonlyArray<ViewsTaken>; readonly path: string }) =>
	viewsTaken.length < MAX_VIEWS_PER_STOP - 1
		? Effect.void
		: failTomaton({
				path: joinPath(path, 'showView'),
				message: `more than ${MAX_VIEWS_PER_STOP} views from one stop to the next: "showView" was true ${MAX_VIEWS_PER_STOP} times since the tomaton last stopped`,
			});

/** The views taken in the advance so far, once the state at `path` has finished: `viewsTaken`, and everyone's view taken once more when its `showView` gives true. */
export const viewsTakenAfterState = Effect.fnUntraced(function* ({
	tomaton,
	evaluator,
	running,
	showView,
	path,
	viewsTaken,
}: {
	readonly tomaton: ValidTomaton;
	readonly evaluator: CelEvaluator;
	readonly running: RunningState;
	readonly showView: string | undefined;
	readonly path: string;
	readonly viewsTaken: ReadonlyArray<ViewsTaken>;
}) {
	if (!(yield* takesView({ evaluator, running, showView, path }))) {
		return viewsTaken;
	}
	yield* checkViewsTaken({ viewsTaken, path });
	const taken: ReadonlyArray<ViewsTaken> = [...viewsTaken, yield* takeViews({ tomaton, running })];
	return taken;
});
