/** What states are made of: assigns, transitions, and the transient state. */
import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { Assigns, MAX_STATES, Next, TransientState, assigns, final } from '../state.ts';
import { type Case, reasonLinesOf } from './reason_lines.ts';

const check = ({ schema, cases }: { readonly schema: Schema.ConstraintDecoder<unknown>; readonly cases: ReadonlyArray<Case> }): void => {
	it.each(cases)('%s', (_label, value, expected) => {
		expect(reasonLinesOf({ schema, value })).toEqual(expected);
	});
};

const assign = { path: 'context.currentActorIndex', value: 'context.currentActorIndex + 1' };
const go = { target: 'vote' };

describe('assigns', () => {
	check({
		schema: Assigns,
		cases: [
			['none', [], []],
			['one', [assign], []],
			['as many as allowed', Array(50).fill(assign), []],
			['one too many', Array(51).fill(assign), [': Expected a value with a length of at most 50']],
			['without a value', [{ path: 'context.currentActorIndex' }], ['0.value: Missing key']],
			['without a path', [assign, { value: '1' }], ['1.path: Missing key']],
			['with an empty value', [{ path: 'context.currentActorIndex', value: '' }], ['0.value: Expected a value with a length between 1 and 2000']],
			['with a key from the old format', [{ ...assign, when: 'true' }], ['0.when: Expected no excess property']],
			['a single assign that is not in a list', assign, [': Expected array']],
		],
	});

	it('as a key of a state is optional', () => {
		const State = Schema.Struct({ assigns });
		expect(reasonLinesOf({ schema: State, value: {} })).toEqual([]);
		expect(reasonLinesOf({ schema: State, value: { assigns: [assign] } })).toEqual([]);
	});
});

/** What is said of a `next` whose last transition has a guard. */
const LAST_HAS_NO_GUARD = 'the last transition must have no "guard": it says where to go when no guard is true';

describe('transitions', () => {
	check({
		schema: Next,
		cases: [
			['one with no guard', [go], []],
			['guarded ones, then one without', [{ guard: 'context.currentActorIndex == 0', target: 'discuss' }, go], []],
			// The list always leads somewhere, in a transient state and in a state that waits alike: one that stays names itself last.
			['all guarded', [{ guard: 'context.currentActorIndex == 0', target: 'discuss' }], [`: ${LAST_HAS_NO_GUARD}`]],
			['guarded ones, then one without that ends with a guard', [go, { guard: 'context.currentActorIndex == 0', target: 'discuss' }], [`: ${LAST_HAS_NO_GUARD}`]],
			['as many as allowed', Array(50).fill(go), []],
			['one too many', Array(51).fill(go), [': Expected a value with a length of at most 50']],
			['none', [], [': Expected a value with a length of at least 1']],
			['without a target', [{ guard: 'true' }], ['0.target: Missing key']],
			['with an empty guard', [{ guard: '', target: 'vote' }], ['0.guard: Expected a value with a length between 1 and 2000']],
			['with another key', [{ target: 'vote', assigns: [] }], ['0.assigns: Expected no excess property']],
		],
	});
});

describe('a transient state', () => {
	check({
		schema: TransientState,
		cases: [
			['that only goes on', { type: 'transient', next: [go] }, []],
			['with assigns', { type: 'transient', assigns: [assign], next: [go] }, []],
			['that branches and ends without a guard', { type: 'transient', next: [{ guard: 'context.currentActorIndex == 0', target: 'discuss' }, go] }, []],
			['without `next`', { type: 'transient' }, ['next: Missing key']],
			['with an empty `next`', { type: 'transient', next: [] }, ['next: Expected a value with a length of at least 1']],
			[
				'whose last transition has a guard: nothing says where to go when it is false',
				{ type: 'transient', next: [go, { guard: 'context.currentActorIndex == 0', target: 'discuss' }] },
				[`next: ${LAST_HAS_NO_GUARD}`],
			],
			['whose only transition has a guard', { type: 'transient', next: [{ guard: 'true', target: 'vote' }] }, [`next: ${LAST_HAS_NO_GUARD}`]],
			['that accepts actions: a transient state never waits', { type: 'transient', next: [go], on: {} }, ['on: Expected no excess property']],
			['of another type', { type: 'wait', next: [go] }, ['type: Expected "transient"']],
		],
	});
});

describe('the marker of a final state', () => {
	check({
		schema: Schema.Struct({ type: final }),
		cases: [
			['is `final`', { type: 'final' }, []],
			['and nothing else', { type: 'end' }, ['type: Expected "final"']],
			['and is required', {}, ['type: Missing key']],
		],
	});
});

describe('the number of states', () => {
	it('is at most 500', () => {
		expect(MAX_STATES).toBe(500);
	});
});
