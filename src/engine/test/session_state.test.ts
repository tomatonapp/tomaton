/** Where a session stands: as a caller stores it, and while the engine works on it. */
import { Effect, Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { MAX_CONTEXT_BYTES } from '../../definitions/index.ts';
import { type RunningState, SessionState, actorsOf, toRunningState, toSessionState, Uint32 } from '../session_state.ts';
import { type Draft, PASS, SEED, after, failureOf, frozen, given, runnable, started } from './tomaton.ts';
import { toCel } from '../../cel/cel.ts';

const tomaton = runnable();
const isSessionState = Schema.is(SessionState);

describe('Uint32', () => {
	it('takes a whole number from 0 to 2^32 - 1, and nothing else', () => {
		const isUint32 = Schema.is(Uint32);
		expect([0, 1, 2 ** 32 - 1].map(isUint32)).toEqual([true, true, true]);
		expect([-1, 2 ** 32, 1.5, Number.NaN].map(isUint32)).toEqual([false, false, false, false]);
	});
});

describe('SessionState', () => {
	const sessionState = started();

	it('is what the engine gives, and still is after being stored as JSON and read back', () => {
		expect(isSessionState(sessionState)).toBe(true);
		const stored: unknown = JSON.parse(JSON.stringify(sessionState));
		expect(stored).toEqual(sessionState);
		expect(Schema.decodeUnknownSync(SessionState)(stored)).toEqual(sessionState);
	});

	it('holds the state, the context, how many take part and the random state; a result only once the session is over', () => {
		expect(Object.keys(sessionState)).toEqual(['state', 'context', 'actorCount', 'random']);
		expect(sessionState.state).toBe('start');
		expect(sessionState.actorCount).toBe(3);
		expect(sessionState.random).toHaveLength(4);
	});

	it.each<readonly [string, (sessionState: any) => void]>([
		['no state', (changed) => delete changed.state],
		['a context that is a list', (changed) => (changed.context = [])],
		['null in the context', (changed) => (changed.context.currentActorIndex = null)],
		['no actors', (changed) => (changed.actorCount = 0)],
		['half an actor', (changed) => (changed.actorCount = 2.5)],
		['a random state of three numbers', (changed) => (changed.random = [1, 2, 3])],
		['a random state with a number that is not 32 bits', (changed) => (changed.random = [1, 2, 3, 2 ** 32])],
		['a random state with a negative number', (changed) => (changed.random = [1, 2, 3, -1])],
		['a result with a fraction', (changed) => (changed.result = [1.5, 0, 0])],
		['a result that is one number', (changed) => (changed.result = 3)],
	])('is not %s', (_label, change) => {
		const changed = structuredClone(sessionState);
		change(changed);
		expect(isSessionState(changed)).toBe(false);
	});
});

describe('actorsOf', () => {
	it('gives the actor indices as expressions read them: whole numbers from 0, in CEL\'s form', () => {
		expect(actorsOf(3)).toEqual([0n, 1n, 2n]);
		expect(actorsOf(1)).toEqual([0n]);
	});
});

describe('toRunningState', () => {
	const sessionState = started();

	it('takes up the session where the session state left it, with the context in CEL\'s form and no transitions taken yet', () => {
		const running = given(toRunningState({ tomaton, sessionState }));
		expect(running.state).toBe('start');
		expect(running.random).toEqual(sessionState.random);
		expect(running.actorCount).toBe(3);
		expect(running.actors).toEqual([0n, 1n, 2n]);
		expect(running.transitionsTaken).toBe(0);
		// Whole numbers are BigInt and a struct is an instance of its class.
		const context = running.context as any;
		expect(context.currentActorIndex).toBe(0n);
		expect(context.scores).toEqual([0n, 0n, 0n]);
		expect(Object.getPrototypeOf(context.deck[0])).not.toBe(Object.prototype);
	});

	it('does not change the session state', () => {
		const before = structuredClone(sessionState);
		given(toRunningState({ tomaton, sessionState: frozen(structuredClone(sessionState)) }));
		expect(sessionState).toEqual(before);
	});

	it.each<readonly [string, (sessionState: any) => void, string]>([
		['a state the tomaton does not have', (changed) => (changed.state = 'lobby'), 'this tomaton has no state named "lobby"'],
		// The init function's states are not where a session stops: a session state names a state of the main function.
		['a state of the init function', (changed) => (changed.state = 'dealt'), 'this tomaton has no state named "dealt"'],
		// Every JavaScript object has a `constructor`; a tomaton has no state of that name.
		['a state named after something every object has', (changed) => (changed.state = 'constructor'), 'this tomaton has no state named "constructor"'],
		['a context without one of its fields', (changed) => delete changed.context.currentActorIndex, 'the context of the session state does not fit this tomaton: "currentActorIndex" is missing from a value of type Context'],
		['a context with a fraction where a whole number is', (changed) => (changed.context.currentActorIndex = 0.5), 'the context of the session state does not fit this tomaton: The number 0.5 cannot be converted to a BigInt because it is not an integer'],
	])('refuses a session state this tomaton could not have given: %s', (_label, change, message) => {
		const changed: any = structuredClone(sessionState);
		change(changed);
		expect(failureOf(toRunningState({ tomaton, sessionState: changed }))).toEqual({ refused: 'session_state', message });
	});
});

describe('toSessionState', () => {
	/** The session after `change` to its context, as if assigns had written it, in the state `state`. */
	const stopped = ({ change = () => {}, state = 'start', from = tomaton }: { readonly change?: (context: Draft) => void; readonly state?: string; readonly from?: typeof tomaton } = {}): RunningState => {
		const sessionState = started(from);
		const context: Draft = structuredClone(sessionState.context);
		change(context);
		const running = given(toRunningState({ tomaton: from, sessionState: { ...sessionState, context: { ...sessionState.context, currentActorIndex: 0 } } }));
		// The changed context goes in as CEL holds it, without the check `toRunningState` makes of a session state.
		const inCelForm = Effect.runSync(toCel({ cel: from.cel, value: context, type: from.types.contextType }).pipe(Effect.orElseSucceed(() => context)));
		return { ...running, state, context: inCelForm };
	};

	it('gives the context back as JSON, exactly as it was', () => {
		const sessionState = started();
		expect(given(toSessionState({ tomaton, running: given(toRunningState({ tomaton, sessionState })) }))).toEqual(sessionState);
	});

	it('has no result while the tomaton waits', () => {
		expect(Object.hasOwn(given(toSessionState({ tomaton, running: stopped() })), 'result')).toBe(false);
	});

	it('has the result once the tomaton has stopped in a final state', () => {
		const over = given(toSessionState({ tomaton, running: stopped({ state: 'over', change: (context) => (context.scores = [4, 9, 8]) }) }));
		expect(over.state).toBe('over');
		expect(over.result).toEqual([4, 9, 8]);
	});

	describe('holds the context to the limits of its type, which nothing checked while the tomaton ran', () => {
		const AT = 'mainFunction.states.start';
		const NO_LONGER_FITS = 'the context no longer fits its type when the tomaton stops here: ';

		it.each<readonly [string, (context: Draft) => void, string]>([
			['a number above its range', (context) => (context.currentActorIndex = 4), 'context.currentActorIndex: Expected a value less than or equal to 3'],
			['a number below its range', (context) => (context.toTake = -1), 'context.toTake: Expected a value greater than or equal to 0'],
			['a list longer than allowed', (context) => (context.scores = [0, 0, 0, 0, 0]), 'context.scores: Expected a value with a length of at most 4'],
			['a value outside its range inside a struct in a list', (context) => (context.deck[2].rank = 14), 'context.deck.2.rank: Expected a value less than or equal to 13'],
			['text that is not one of its fixed values', (context) => (context.top.suit = 'clubs'), 'context.top.suit: Expected "hearts" | "spades"'],
			[
				'several at once, all reported',
				(context) => {
					context.currentActorIndex = 9;
					context.toTake = 9;
				},
				'context.currentActorIndex: Expected a value less than or equal to 3; context.toTake: Expected a value less than or equal to 3',
			],
		])('%s', (_label, change, message) => {
			expect(failureOf(toSessionState({ tomaton, running: stopped({ change }) }))).toEqual({ failed: AT, message: NO_LONGER_FITS + message });
		});

		it('says which state the tomaton stopped in', () => {
			expect(failureOf(toSessionState({ tomaton, running: stopped({ state: 'over', change: (context) => (context.currentActorIndex = 4) }) })).failed).toBe('mainFunction.states.over');
		});

		it('refuses a whole number too large for JSON to hold exactly', () => {
			const running = stopped();
			const tooLarge = { ...running, context: Object.assign(Object.create(Object.getPrototypeOf(running.context)), running.context, { picksMade: 2n ** 60n }) };
			expect(failureOf(toSessionState({ tomaton, running: tooLarge }))).toEqual({ failed: AT, message: `${NO_LONGER_FITS}integer is too large` });
		});
	});

	describe('holds the context to the size a stored context may have', () => {
		/** The small tomaton with a `log` of up to 1,000 lines of up to 1,000 characters. */
		const withLog = runnable((draft) => {
			draft.mainFunction.contextSchema.properties.log = { type: 'array', maxItems: 1000, items: { type: 'string', maxLength: 1000 } };
			draft.mainFunction.contextSchema.required.push('log');
			draft.mainFunction.initialContext.log = [];
		});
		const logOf = (lines: number) => (context: Draft) => (context.log = Array(lines).fill('x'.repeat(1000)));

		it('accepts one within 512 KB', () => {
			expect(given(toSessionState({ tomaton: withLog, running: stopped({ from: withLog, change: logOf(500) }) })).context.log).toHaveLength(500);
		});

		it('refuses one past it, though every value is within the limits of its type', () => {
			expect(failureOf(toSessionState({ tomaton: withLog, running: stopped({ from: withLog, change: logOf(600) }) }))).toEqual({
				failed: 'mainFunction.states.start',
				message: `the context may take at most ${MAX_CONTEXT_BYTES} bytes as JSON when the tomaton stops, and it takes more`,
			});
		});
	});

	describe('checks, where the tomaton stops to wait, that someone is active', () => {
		const AT = 'mainFunction.states.start';
		/** The small tomaton where `activeActors` of `start` is `expression`. */
		const withActiveActors = (expression: string) =>
			runnable((draft) => {
				draft.mainFunction.states.start.activeActors = expression;
			});

		it('fails the tomaton when `activeActors` names nobody', () => {
			const deadEnd = withActiveActors('context.picksMade == 0 ? [context.currentActorIndex] : []');
			const stuck = stopped({ from: deadEnd, change: (context) => (context.picksMade = 1) });
			expect(failureOf(toSessionState({ tomaton: deadEnd, running: stuck }))).toEqual({
				failed: AT,
				message: 'the tomaton waits here, but "activeActors" names nobody, so nobody could ever send anything',
			});
		});

		it('fails the tomaton when `activeActors` names someone who is not an actor', () => {
			// A `currentActorIndex` of 3 fits its type, and names nobody in a session of three.
			expect(failureOf(toSessionState({ tomaton, running: stopped({ change: (context) => (context.currentActorIndex = 3) }) }))).toEqual({
				failed: `${AT}.activeActors`,
				message: 'there is no actor 3 in a session of 3',
			});
		});

		it('looks at the context first: one outside its type is reported before who is active', () => {
			expect(failureOf(toSessionState({ tomaton, running: stopped({ change: (context) => (context.currentActorIndex = 7) }) })).failed).toBe(AT);
		});

		it('does not ask in a final state, which applies no action', () => {
			// With a `currentActorIndex` of 3 the `activeActors` of `start` would fail; the session has ended, so nobody asks.
			const over = given(toSessionState({ tomaton, running: stopped({ state: 'over', change: (context) => ((context.currentActorIndex = 3), (context.scores = [4, 9, 8])) }) }));
			expect(over.result).toEqual([4, 9, 8]);
		});
	});

	it('gives a session state the next call can take up: stored, read back and run on', () => {
		const first = after({ tomaton, sessionState: started(), actorIndex: 0, action: PASS });
		const readBack = Schema.decodeUnknownSync(SessionState)(JSON.parse(JSON.stringify(first)));
		expect(after({ tomaton, sessionState: readBack, actorIndex: 1, action: PASS }).context.currentActorIndex).toBe(2);
	});

	it('keeps the seed out of it: only the state of the generator is stored', () => {
		expect(started().random).not.toEqual(SEED);
	});
});
