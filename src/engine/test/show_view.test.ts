/** Where a state says that everyone's view is taken: its `showView`, and how many times the view may be taken from one stop to the next. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { MAX_VIEWS_PER_STOP } from '../../definitions/index.ts';
import { evaluatorOfAction } from '../tomaton_action.ts';
import { type RunningState, toRunningState } from '../session_state.ts';
import { checkViewsTaken, takesView, viewsTakenAfterState } from '../show_view.ts';
import { type ViewsTaken, takeViews } from '../views_taken.ts';
import { type Draft, failureOf, given, runnable, started, take } from './tomaton.ts';

const tomaton = runnable();
const PATH = 'mainFunction.states.deal';

/** The session just started, in the state `deal`, as a transient state could have left it. */
const atDeal = (): RunningState => ({ ...given(toRunningState({ tomaton, sessionState: started(tomaton) })), state: 'deal' });
const evaluator = given(evaluatorOfAction({ tomaton, running: atDeal(), actorIndex: 0, action: take(1) }));
/** The views an advance took, when it took everyone's view `times` times. */
const takenTimes = (times = 0): ReadonlyArray<ViewsTaken> => {
	const taken = given(takeViews({ tomaton, running: given(toRunningState({ tomaton, sessionState: started(tomaton) })) }));
	return Array.from({ length: times }, () => taken);
};

describe('takesView', () => {
	it('is false for a state without `showView`', () => {
		expect(given(takesView({ evaluator, running: atDeal(), showView: undefined, path: PATH }))).toBe(false);
	});

	it('is what `showView` gives on the context as it is now', () => {
		expect(given(takesView({ evaluator, running: atDeal(), showView: 'context.currentActorIndex == 0', path: PATH }))).toBe(true);
		expect(given(takesView({ evaluator, running: atDeal(), showView: 'context.currentActorIndex == 1', path: PATH }))).toBe(false);
	});

	it('fails the tomaton at the `showView` when it cannot be worked out', () => {
		expect(failureOf(takesView({ evaluator, running: atDeal(), showView: 'context.deck[9].rank > 0', path: PATH })).failed).toBe(`${PATH}.showView`);
	});
});

describe('checkViewsTaken', () => {
	it(`lets the view be taken while it was taken fewer than ${MAX_VIEWS_PER_STOP - 1} times, leaving one for the stop`, () => {
		expect(() => Effect.runSync(checkViewsTaken({ viewsTaken: takenTimes(MAX_VIEWS_PER_STOP - 2), path: PATH }))).not.toThrow();
	});

	it(`fails the tomaton at the \`showView\` once the view was taken ${MAX_VIEWS_PER_STOP - 1} times`, () => {
		expect(failureOf(checkViewsTaken({ viewsTaken: takenTimes(MAX_VIEWS_PER_STOP - 1), path: PATH }))).toEqual({
			failed: `${PATH}.showView`,
			message: `more than ${MAX_VIEWS_PER_STOP} views from one stop to the next: "showView" was true ${MAX_VIEWS_PER_STOP} times since the tomaton last stopped`,
		});
	});
});

describe('viewsTakenAfterState', () => {
	const after = (showView: string | undefined, viewsTaken: ReadonlyArray<ViewsTaken> = takenTimes(1)) =>
		viewsTakenAfterState({ tomaton, evaluator, running: atDeal(), showView, path: PATH, viewsTaken });

	it('takes everyone\'s view once more when `showView` gives true, after those taken before', () => {
		const taken = given(after('true'));
		expect(taken).toHaveLength(2);
		expect(taken[0]).toEqual(takenTimes(1)[0]);
		expect(taken[1]?.views.map((view) => (view as Draft).phase)).toEqual(['deal', 'deal', 'deal']);
		expect((taken[1]?.audienceView as Draft).phase).toBe('deal');
	});

	it('takes nothing when `showView` gives false, or is left out', () => {
		expect(given(after('false'))).toEqual(takenTimes(1));
		expect(given(after(undefined))).toEqual(takenTimes(1));
	});

	it('fails the tomaton when `showView` gives true once too often', () => {
		expect(failureOf(after('true', takenTimes(MAX_VIEWS_PER_STOP - 1))).failed).toBe(`${PATH}.showView`);
	});

	it('does not count a view not taken: `showView` false leaves room for later ones', () => {
		expect(given(after('false', takenTimes(MAX_VIEWS_PER_STOP - 1)))).toHaveLength(MAX_VIEWS_PER_STOP - 1);
	});
});
