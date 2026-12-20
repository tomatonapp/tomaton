/** Running one expression of a tomaton, in the CEL definition it was checked in. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { seedRandom } from '../../cel/random.ts';
import { evaluate, evaluateImpure, isTrue } from '../expressions.ts';
import { failureOf, given, runnable } from './tomaton.ts';
import { type CelEvaluator, toCel } from '../../cel/cel.ts';

const tomaton = runnable();
const contextOf = (json: Record<string, unknown>): unknown => Effect.runSync(toCel({ cel: tomaton.cel, value: { ...tomaton.definition.mainFunction.initialContext, ...json }, type: tomaton.types.contextType }));
const context = contextOf({ scores: [5, 9, 0], currentActorIndex: 1 });
const state: CelEvaluator = { celDefinition: tomaton.celDefinitions.init, values: { actors: [0n, 1n, 2n] } };
const take: CelEvaluator = { celDefinition: tomaton.celDefinitions.main, values: { actors: [0n, 1n, 2n], actorIndex: 1n, action: Effect.runSync(toCel({ cel: tomaton.cel, value: { count: 2 }, type: tomaton.types.actionType })) } };
const PATH = 'mainFunction.states.start.next.0.guard';
const random = seedRandom([1, 2, 3, 4]);

describe('evaluate', () => {
	it.each<readonly [string, unknown]>([
		['context.currentActorIndex', 1n],
		['context.scores[context.currentActorIndex] + 1', 10n],
		['size(actors)', 3n],
		['context.deck[0].suit', 'hearts'],
		['context.scores.map(score, score > 3)', [true, true, false]],
		['sum(context.scores)', 14n],
	])('gives what the expression gives, in CEL\'s form: %s', (expression, expected) => {
		expect(given(evaluate({ evaluator: state, context, expression, path: PATH }))).toEqual(expected);
	});

	it('reads the context it is given with each call, since assigns change it between two expressions', () => {
		const other = contextOf({ scores: [1, 1, 1], currentActorIndex: 2 });
		expect(given(evaluate({ evaluator: state, context: other, expression: 'context.currentActorIndex', path: PATH }))).toBe(2n);
		expect(given(evaluate({ evaluator: state, context, expression: 'context.currentActorIndex', path: PATH }))).toBe(1n);
	});

	it('reads the other variables of the place: who sent an action and what was sent', () => {
		expect(given(evaluate({ evaluator: take, context, expression: 'actorIndex == context.currentActorIndex && action.count <= size(context.deck)', path: PATH }))).toBe(true);
		expect(given(evaluate({ evaluator: take, context, expression: 'action.count + actorIndex', path: PATH }))).toBe(3n);
	});

	it.each<readonly [string, string]>([
		['context.scores[7]', 'No such key: index out of bounds, index 7 >= size 3'],
		['context.currentActorIndex / 0', 'division by zero'],
		// The init function has no `actorIndex`: this would not have passed the validator, and it is not run either.
		['actorIndex == 0', 'Unknown variable: actorIndex'],
		// `shuffle` is not known where an expression may not call the impure functions.
		['shuffle(context.deck)', "found no matching overload for 'shuffle(list<Card>)'"],
	])('fails the tomaton, at the path of the expression, when it fails: %s', (expression, message) => {
		expect(failureOf(evaluate({ evaluator: state, context, expression, path: PATH }))).toEqual({ failed: PATH, message });
	});
});

describe('evaluateImpure', () => {
	it('gives the value with the random state after', () => {
		const drawn = given(evaluateImpure({ evaluator: state, context, expression: 'random(1, 6)', path: PATH, random }));
		expect(typeof drawn.value).toBe('bigint');
		expect(drawn.state).not.toEqual(random);
	});

	it('gives the same for the same random state, and goes on from the state it is given', () => {
		const first = given(evaluateImpure({ evaluator: state, context, expression: 'shuffle(context.deck).map(card, card.rank)', path: PATH, random }));
		expect(given(evaluateImpure({ evaluator: state, context, expression: 'shuffle(context.deck).map(card, card.rank)', path: PATH, random }))).toEqual(first);
		const second = given(evaluateImpure({ evaluator: state, context, expression: 'shuffle(context.deck).map(card, card.rank)', path: PATH, random: first.state }));
		expect(second.value).not.toEqual(first.value);
	});

	it('leaves the random state as it was for an expression that draws nothing', () => {
		expect(given(evaluateImpure({ evaluator: state, context, expression: 'context.currentActorIndex + 1', path: PATH, random }))).toEqual({ value: 2n, state: random });
	});

	it('reads the other variables of the place too', () => {
		expect(given(evaluateImpure({ evaluator: take, context, expression: 'action.count * 2', path: PATH, random })).value).toBe(4n);
	});

	it('fails the tomaton at the path of the expression', () => {
		expect(failureOf(evaluateImpure({ evaluator: state, context, expression: 'random(6, 1)', path: PATH, random }))).toEqual({
			failed: PATH,
			message: 'random(6, 1): the first number must not be greater than the second',
		});
	});
});

describe('isTrue', () => {
	it.each<readonly [string, boolean]>([
		['context.currentActorIndex == 1', true],
		['context.currentActorIndex == 2', false],
		['context.scores.all(score, score >= 0)', true],
		['size(context.deck) == 0', false],
	])('%s  is  %s', (expression, expected) => {
		expect(given(isTrue({ evaluator: state, context, expression, path: PATH }))).toBe(expected);
	});

	it('holds only for exactly true: a guard is never true by being some other value', () => {
		expect(given(isTrue({ evaluator: state, context, expression: 'context.currentActorIndex', path: PATH }))).toBe(false);
		expect(given(isTrue({ evaluator: state, context, expression: "'true'", path: PATH }))).toBe(false);
	});

	it('fails the tomaton when the guard fails: a guard that cannot be worked out is not a guard that is false', () => {
		expect(failureOf(isTrue({ evaluator: state, context, expression: 'context.scores[9] == 0', path: PATH }))).toEqual({
			failed: PATH,
			message: 'No such key: index out of bounds, index 9 >= size 3',
		});
	});
});
