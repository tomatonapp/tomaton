/** What the system provides to expressions. */
import { describe, expect, it } from 'vitest';
import { NAME_PATTERN } from '../shared.ts';
import { BUILT_IN_FUNCTIONS, SYSTEM_VARIABLES } from '../system.ts';

describe('the variables', () => {
	it('are these five', () => {
		expect(Object.keys(SYSTEM_VARIABLES)).toEqual(['actors', 'actorIndex', 'action', 'state', 'context']);
	});

	it('are each described: what it holds, its type, where it can be read and whether it can be written', () => {
		for (const variable of Object.values(SYSTEM_VARIABLES)) {
			expect(variable.provides).not.toBe('');
			expect(variable.type).not.toBe('');
			expect(variable.readableIn.length).toBeGreaterThan(0);
			expect(variable.writable).not.toBe('');
		}
	});

	it('can be written in one case only: the context, by assigns', () => {
		const writable = Object.entries(SYSTEM_VARIABLES).filter(([, variable]) => variable.writable !== 'no');
		expect(writable.map(([name, variable]) => [name, variable.writable])).toEqual([['context', 'only by `assigns`']]);
	});

	it('say where each is readable, which is what the validator gives each CEL definition', () => {
		expect(SYSTEM_VARIABLES.context.readableIn).toEqual(['the init function', 'the main function', 'view', 'info', 'result']);
		expect(SYSTEM_VARIABLES.actors.readableIn).toEqual(['the init function', 'the main function', 'view', 'info', 'result']);
		// Not in the init function, nor in `activeActors`: who is active is worked out before anyone has sent anything.
		expect(SYSTEM_VARIABLES.actorIndex.readableIn).toEqual(['the `assigns` and `next` of the states of the main function', 'view', 'info']);
		expect(SYSTEM_VARIABLES.action.readableIn).toEqual(['the `assigns` and `next` of the states of the main function']);
		expect(SYSTEM_VARIABLES.state.readableIn).toEqual(['view', 'info', 'result']);
	});
});

describe('the built-in functions', () => {
	it('are these three', () => {
		expect(Object.keys(BUILT_IN_FUNCTIONS)).toEqual(['shuffle', 'random', 'sum']);
	});

	it('are pure or not: `shuffle` and `random` use up the random sequence, `sum` changes nothing', () => {
		expect(Object.entries(BUILT_IN_FUNCTIONS).map(([name, fn]) => [name, fn.pure])).toEqual([
			['shuffle', false],
			['random', false],
			['sum', true],
		]);
	});

	it('say where each may be called, in step with whether it is pure', () => {
		for (const fn of Object.values(BUILT_IN_FUNCTIONS)) {
			expect(fn.callableIn).toBe(fn.pure ? 'any expression' : 'the `value` of an assign');
		}
	});

	it('give CEL a signature for every type each takes', () => {
		expect(BUILT_IN_FUNCTIONS.shuffle.signatures).toEqual(['shuffle(list<A>): list<A>']);
		expect(BUILT_IN_FUNCTIONS.random.signatures).toEqual(['random(int, int): int']);
		expect(BUILT_IN_FUNCTIONS.sum.signatures).toEqual(['sum(list<int>): int', 'sum(list<double>): double']);
	});

	it('have signatures that start with their own name', () => {
		for (const [name, fn] of Object.entries(BUILT_IN_FUNCTIONS)) {
			for (const signature of fn.signatures) {
				expect(signature.startsWith(`${name}(`)).toBe(true);
			}
		}
	});
});

describe('the names the system takes', () => {
	const names = [...Object.keys(SYSTEM_VARIABLES), ...Object.keys(BUILT_IN_FUNCTIONS)];

	it('are all different', () => {
		expect(new Set(names).size).toBe(names.length);
	});

	it('all look like names an author could have chosen, which is why the spec lists them as not allowed', () => {
		for (const name of names) {
			expect(name).toMatch(new RegExp(NAME_PATTERN));
		}
	});
});
