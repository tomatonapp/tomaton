/** The views taken while a tomaton runs: everyone's view at once, each time, whether or not it changed. */
import { describe, expect, it } from 'vitest';
import type { ValidTomaton } from '../../validator/valid_tomaton.ts';
import { type RunningState, toRunningState } from '../session_state.ts';
import { AUDIENCE, viewAt } from '../view.ts';
import { takeViews } from '../views_taken.ts';
import { type Draft, failureOf, given, runnable, started } from './tomaton.ts';

const tomaton = runnable();

/**
 * A session of the small tomaton just started, taken up for `from`, in the state
 * `state`, as a transient state could have left it. A session is taken up for
 * the tomaton it is run with, since each tomaton has CEL classes of its own for its
 * structs; a tomaton whose view fails cannot start one, so it takes up the small
 * tomaton's.
 */
const runningAt = ({ from = tomaton, state = 'deal' }: { readonly from?: ValidTomaton; readonly state?: string } = {}): RunningState => ({
	...given(toRunningState({ tomaton: from, sessionState: started(tomaton) })),
	state,
});

describe('takeViews', () => {
	it('takes the view of each actor, in actor order, and of the audience, as the session is now', () => {
		const running = runningAt();
		const taken = given(takeViews({ tomaton, running }));
		expect(taken.views).toEqual([0, 1, 2].map((actorIndex) => given(viewAt({ tomaton, running, actorIndex }))));
		expect(taken.audienceView).toEqual(given(viewAt({ tomaton, running, actorIndex: AUDIENCE })));
	});

	it('works each view out with `state` the state the session is in', () => {
		const taken = given(takeViews({ tomaton, running: runningAt({ state: 'deal' }) }));
		expect(taken.views.map((view) => (view as Draft).phase)).toEqual(['deal', 'deal', 'deal']);
		expect((taken.audienceView as Draft).phase).toBe('deal');
	});

	it('takes everyone\'s view, also a view equal to one taken before: it leaves nothing out', () => {
		const running = runningAt({ state: 'start' });
		expect(given(takeViews({ tomaton, running }))).toEqual(given(takeViews({ tomaton, running })));
	});

	it('fails the tomaton when an actor\'s view cannot be worked out', () => {
		const careless = runnable((draft) => (draft.mainFunction.view.myHand = 'context.hands[actorIndex]'));
		expect(failureOf(takeViews({ tomaton: careless, running: runningAt({ from: careless }) }))).toEqual({
			failed: 'mainFunction.view.myHand',
			message: 'No such key: index out of bounds, index -1 < 0',
		});
	});
});
