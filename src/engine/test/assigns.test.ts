/** Doing the assigns of a state. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { fromCel } from '../../cel/convert.ts';
import { MAX_RUNNING_CONTEXT_BYTES } from '../../definitions/index.ts';
import { applyAssigns } from '../assigns.ts';
import { type RunningState, toRunningState } from '../session_state.ts';
import { type Draft, failureOf, given, runnable, started } from './tomaton.ts';
import { type CelEvaluator, toCel } from '../../cel/cel.ts';

const tomaton = runnable();
const running = given(toRunningState({ tomaton, sessionState: started(tomaton) }));
const state: CelEvaluator = { celDefinition: tomaton.celDefinitions.init, values: { actors: running.actors } };
const take: CelEvaluator = {
	celDefinition: tomaton.celDefinitions.main,
	values: { actors: running.actors, actorIndex: 2n, action: Effect.runSync(toCel({ cel: tomaton.cel, value: { count: 3 }, type: tomaton.types.actionType })) },
};
const AT = 'mainFunction.states.deal.assigns';

interface Written {
	readonly path: string;
	readonly value: string;
}

/** The context as JSON after `assigns`, done from a session that has just started. */
const contextAfter = (assigns: ReadonlyArray<Written>, evaluator: CelEvaluator = state): Draft =>
	Effect.runSync(fromCel({ value: given(applyAssigns({ evaluator, running, assigns, path: AT })).context, type: tomaton.types.contextType }));
const failureAfter = (assigns: ReadonlyArray<Written>): Record<string, string> => failureOf(applyAssigns({ evaluator: state, running, assigns, path: AT }));
const before: Draft = Effect.runSync(fromCel({ value: running.context, type: tomaton.types.contextType }));

describe('applyAssigns', () => {
	it('gives the session as it was when there is nothing to do', () => {
		expect(given(applyAssigns({ evaluator: state, running, assigns: [], path: AT }))).toBe(running);
		expect(given(applyAssigns({ evaluator: state, running, assigns: undefined, path: AT }))).toBe(running);
	});

	describe('writes one value to one place', () => {
		it.each<readonly [string, Written, (context: Draft) => unknown, unknown]>([
			['a field', { path: 'context.currentActorIndex', value: '2' }, (context) => context.currentActorIndex, 2],
			['a whole list', { path: 'context.scores', value: '[7, 8, 9]' }, (context) => context.scores, [7, 8, 9]],
			['an item of a list', { path: 'context.scores[1]', value: '5' }, (context) => context.scores, [0, 5, 0]],
			['an item picked by an expression', { path: 'context.scores[size(actors) - 1]', value: '5' }, (context) => context.scores, [0, 0, 5]],
			['a field of a struct', { path: 'context.top.rank', value: '7' }, (context) => context.top, { rank: 7, suit: 'spades' }],
			['a whole struct', { path: 'context.top', value: 'context.deck[0]' }, (context) => context.top, before.deck[0]],
			['a field of a struct in a list', { path: 'context.deck[1].suit', value: "'spades'" }, (context) => context.deck[1], { ...before.deck[1], suit: 'spades' }],
			['a list inside a list', { path: 'context.hands[2]', value: '[context.top]' }, (context) => context.hands, [[], [], [{ rank: 13, suit: 'spades' }]]],
			['an empty list', { path: 'context.deck', value: '[]' }, (context) => context.deck, []],
		])('%s', (_label, written, read, expected) => {
			expect(read(contextAfter([written]))).toEqual(expected);
		});

		it('and leaves everything else as it was', () => {
			expect(contextAfter([{ path: 'context.scores[1]', value: '5' }])).toEqual({ ...before, scores: [0, 5, 0] });
		});
	});

	it('does them in order, each seeing what the ones before it wrote', () => {
		const context = contextAfter([
			{ path: 'context.currentActorIndex', value: 'context.currentActorIndex + 1' },
			{ path: 'context.currentActorIndex', value: 'context.currentActorIndex + 1' },
			{ path: 'context.scores[context.currentActorIndex]', value: '9' },
		]);
		expect(context.currentActorIndex).toBe(2);
		expect(context.scores).toEqual([0, 0, 9]);
	});

	it('works the place out before the value is written: an index reads the context as it was', () => {
		// The index is `currentActorIndex` as it is before this assign, which is 0, not the value being written.
		expect(contextAfter([{ path: 'context.scores[context.currentActorIndex]', value: '4' }]).scores).toEqual([4, 0, 0]);
	});

	it('reads who sent the action and what was sent, in a state of the main function', () => {
		expect(contextAfter([{ path: 'context.scores[actorIndex]', value: 'action.count * 2' }], take).scores).toEqual([0, 0, 6]);
	});

	it('changes nothing it was given: the session before is still what it was', () => {
		given(applyAssigns({ evaluator: state, running, assigns: [{ path: 'context.deck[0].rank', value: '13' }, { path: 'context.scores', value: '[1, 1, 1]' }], path: AT }));
		expect(Effect.runSync(fromCel({ value: running.context, type: tomaton.types.contextType }))).toEqual(before);
	});

	it('keeps two places apart after one was given the value of the other', () => {
		const context = contextAfter([
			{ path: 'context.hands[0]', value: 'context.deck' },
			{ path: 'context.hands[0][0].rank', value: '13' },
		]);
		expect(context.hands[0][0].rank).toBe(13);
		expect(context.deck[0]).toEqual(before.deck[0]);
	});

	describe('the random state', () => {
		const done = (assigns: ReadonlyArray<Written>): RunningState => given(applyAssigns({ evaluator: state, running, assigns, path: AT }));

		it('is used by an assign that draws, and left after it for the next', () => {
			const twice = done([
				{ path: 'context.currentActorIndex', value: 'random(0, 2)' },
				{ path: 'context.toTake', value: 'random(0, 3)' },
			]);
			expect(twice.random).not.toEqual(running.random);
			// The second draw went on from where the first left the state: together they are two draws, one after the other.
			const first = done([{ path: 'context.currentActorIndex', value: 'random(0, 2)' }]);
			const second = given(applyAssigns({ evaluator: state, running: first, assigns: [{ path: 'context.toTake', value: 'random(0, 3)' }], path: AT }));
			expect(twice.random).toEqual(second.random);
			expect(twice.context).toEqual(second.context);
		});

		it('is as it was after assigns that draw nothing', () => {
			expect(done([{ path: 'context.currentActorIndex', value: 'context.currentActorIndex + 1' }]).random).toBe(running.random);
		});

		it('gives the same shuffle for the same state', () => {
			const shuffle = [{ path: 'context.deck', value: 'shuffle(context.deck)' }];
			expect(contextAfter(shuffle).deck).toEqual(contextAfter(shuffle).deck);
			expect([...contextAfter(shuffle).deck].sort((a, b) => a.rank - b.rank)).toEqual([...before.deck].sort((a: Draft, b: Draft) => a.rank - b.rank));
		});
	});

	describe('fails the tomaton', () => {
		it.each<readonly [string, ReadonlyArray<Written>, Record<string, string>]>([
			[
				'an index one past the end of its list: a write never makes a list longer',
				[{ path: 'context.scores[3]', value: '1' }],
				{ failed: `${AT}.0.path`, message: 'index out of bounds, index 3 >= size 3' },
			],
			['a negative index', [{ path: 'context.scores[context.currentActorIndex - 1]', value: '1' }], { failed: `${AT}.0.path`, message: 'index out of bounds, index -1 < 0' }],
			[
				'an index outside a list on the way to the place',
				[{ path: 'context.hands[5][0]', value: 'context.top' }],
				{ failed: `${AT}.0.path`, message: 'index out of bounds, index 5 >= size 3' },
			],
			['an index that fails to work out', [{ path: 'context.scores[context.currentActorIndex / 0]', value: '1' }], { failed: `${AT}.0.path`, message: 'division by zero' }],
			['a value that fails to work out', [{ path: 'context.currentActorIndex', value: 'context.scores[9]' }], { failed: `${AT}.0.value`, message: 'No such key: index out of bounds, index 9 >= size 3' }],
			['a random range that is upside down', [{ path: 'context.currentActorIndex', value: 'random(3, 0)' }], { failed: `${AT}.0.value`, message: 'random(3, 0): the first number must not be greater than the second' }],
			[
				'the assign that is wrong, by its place in the list',
				[
					{ path: 'context.currentActorIndex', value: '1' },
					{ path: 'context.currentActorIndex', value: '2' },
					{ path: 'context.currentActorIndex', value: '1 / 0' },
				],
				{ failed: `${AT}.2.value`, message: 'division by zero' },
			],
		])('%s', (_label, assigns, expected) => {
			expect(failureAfter(assigns)).toEqual(expected);
		});

		it('at the first assign that fails, without doing the ones after', () => {
			expect(failureAfter([{ path: 'context.currentActorIndex', value: '1 / 0' }, { path: 'context.nowhere', value: '1' }]).failed).toBe(`${AT}.0.value`);
		});
	});

	describe('does not check the limits of the type: that is done when the tomaton stops', () => {
		it('lets a number go out of its range', () => {
			expect(contextAfter([{ path: 'context.currentActorIndex', value: '99' }]).currentActorIndex).toBe(99);
		});

		it('lets a list go past its length', () => {
			expect(contextAfter([{ path: 'context.scores', value: 'context.scores + context.scores' }]).scores).toHaveLength(6);
		});
	});

	describe('stops a context that has grown past what a running tomaton may hold', () => {
		/** The small tomaton with a `log` of long lines, one line in it to begin with. */
		const withLog = runnable((draft) => {
			draft.mainFunction.contextSchema.properties.log = { type: 'array', maxItems: 1000, items: { type: 'string', maxLength: 1000 } };
			draft.mainFunction.contextSchema.required.push('log');
			draft.mainFunction.initialContext.log = ['x'.repeat(1000)];
		});
		const logging = given(toRunningState({ tomaton: withLog, sessionState: started(withLog) }));
		const evaluator: CelEvaluator = { celDefinition: withLog.celDefinitions.init, values: { actors: logging.actors } };
		const doubled = (times: number) => Array.from({ length: times }, () => ({ path: 'context.log', value: 'context.log + context.log' }));

		it('lets it grow up to that', () => {
			// Nine doublings of one line of a thousand characters: about half a megabyte.
			const grown = given(applyAssigns({ evaluator, running: logging, assigns: doubled(9), path: AT }));
			expect((grown.context as Draft).log).toHaveLength(512);
		});

		it('and fails the tomaton past it, at the list of assigns that did it', () => {
			expect(failureOf(applyAssigns({ evaluator, running: logging, assigns: doubled(11), path: AT }))).toEqual({
				failed: AT,
				message: `the context grew past ${MAX_RUNNING_CONTEXT_BYTES} bytes while the tomaton was running`,
			});
		});
	});
});
