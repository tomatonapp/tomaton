/**
 * Whole tomatons, run through the engine as a room would run them: read
 * once, started, then one action at a time, each from the session state the one
 * before gave.
 */
import { Effect, Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import { MAX_RUNNING_CONTEXT_BYTES, MAX_TRANSITIONS_TAKEN } from '../src/definitions/index.ts';
import { type TomatonAction, type TomatonFailed, SessionState, type Refused, type Stopped, type ViewRecorder, type ViewsTaken, infoOf, sendAction, startSession, viewOf } from '../src/engine/index.ts';
import { readTomaton } from '../src/validator/index.ts';
import type { ValidTomaton } from '../src/validator/valid_tomaton.ts';
import { type Draft, changed, oddWord } from './helpers.ts';

const read = (json: unknown): ValidTomaton => Effect.runSync(readTomaton(json));
const given = <A>(effect: Effect.Effect<A, Refused | TomatonFailed>): A => Effect.runSync(effect);
const failureOf = (effect: Effect.Effect<unknown, Refused | TomatonFailed>): Record<string, string> => {
	const failed = Effect.runSync(Effect.flip(effect));
	return failed._tag === 'Refused' ? { refused: failed.reason, message: failed.message } : { failed: failed.path, message: failed.message };
};

/** One action of a session: who sends it, and what. */
type SentAction = readonly [actorIndex: number, action: TomatonAction];
/** Odd Word has one action, `{ target }`. While the actors get ready its target is not read: sending it is saying ready. */
const READY: TomatonAction = { target: -1 };
const vote = (target: number): TomatonAction => ({ target });

/** A recorder that keeps nothing, for an advance whose views a test does not read. */
const IGNORING_RECORDER: ViewRecorder = { recordViews: () => undefined };
/** Where an advance stopped, and every view it took on the way, as the engine hands them to the recorder. */
interface StoppedWithViews {
	readonly sessionState: SessionState;
	readonly viewsTaken: ReadonlyArray<ViewsTaken>;
}
/** Runs the start or an action that must succeed, given a recorder, and gives where it stopped with the views it handed the recorder. */
const withViewsTaken = (run: (recorder: ViewRecorder) => Effect.Effect<Stopped, Refused | TomatonFailed>): StoppedWithViews => {
	const handed: Array<ReadonlyArray<ViewsTaken>> = [];
	const { sessionState } = given(run({ recordViews: (viewsTaken) => handed.push(viewsTaken) }));
	return { sessionState, viewsTaken: handed.flat() };
};
/** Where a session stopped, and the views taken on the way: after the start, then after each action. */
const stopsOf = ({ tomaton, actorCount, seed, actions }: { readonly tomaton: ValidTomaton; readonly actorCount: number; readonly seed: ReadonlyArray<number>; readonly actions: ReadonlyArray<SentAction> }): ReadonlyArray<StoppedWithViews> => {
	const stops = [withViewsTaken((recorder) => startSession({ tomaton, actorCount, seed, recorder }))];
	for (const [actorIndex, action] of actions) {
		const { sessionState } = stops.at(-1) as StoppedWithViews;
		stops.push(withViewsTaken((recorder) => sendAction({ tomaton, sessionState, actorIndex, action, recorder })));
	}
	return stops;
};

/** The session states of a session: after the start, then after each action. */
const sessionStatesOf = (session: { readonly tomaton: ValidTomaton; readonly actorCount: number; readonly seed: ReadonlyArray<number>; readonly actions: ReadonlyArray<SentAction> }): ReadonlyArray<SessionState> =>
	stopsOf(session).map((stopped) => stopped.sessionState);
/** The session state of a start or an action that must succeed. */
const stateOf = (effect: Effect.Effect<Stopped, Refused | TomatonFailed>): SessionState => given(effect).sessionState;
const contextOf = (sessionState: SessionState): Draft => sessionState.context;

describe('Odd Word, run to the end', () => {
	const tomaton = read(oddWord());
	const SEED = [2026, 11, 20, 1];
	const started = stateOf(startSession({ tomaton, actorCount: 4, seed: SEED, recorder: IGNORING_RECORDER }));
	const odd: number = contextOf(started).odd;
	const theOthers = [0, 1, 2, 3].filter((actor) => actor !== odd);
	const shown = (sessionState: SessionState, actorIndex: number): Draft => given(viewOf({ tomaton, sessionState, actorIndex }));
	/** Everyone's view of a session state of four actors, taken once: each actor's, in actor order, and the audience's. */
	const everyonesViewOf = (sessionState: SessionState): ViewsTaken => ({ views: [0, 1, 2, 3].map((actor) => shown(sessionState, actor)), audienceView: shown(sessionState, -1) });

	describe('the start', () => {
		it('picks a pair of words and an odd one in the init function, and waits for everyone to be ready in the main function\'s start', () => {
			expect(started.state).toBe('start');
			expect(odd).toBeGreaterThanOrEqual(0);
			expect(odd).toBeLessThan(4);
			expect(contextOf(started).ready).toEqual([false, false, false, false]);
			expect(contextOf(started).votes).toEqual([-1, -1, -1, -1]);
		});

		it('gives the odd one the other word of the pair, and everyone else the same word', () => {
			const { words, pairs } = contextOf(started);
			expect(words[odd]).toBe(pairs[0].minority);
			for (const actor of theOthers) {
				expect(words[actor]).toBe(pairs[0].majority);
			}
		});

		it('shows each actor their own word, and nobody who the odd one is', () => {
			for (const actor of [0, 1, 2, 3]) {
				expect(shown(started, actor)).toEqual({ ready: [false, false, false, false], myWord: contextOf(started).words[actor], myVote: -1, words: [], votes: [], odd: -1, oddCaught: false });
			}
		});

		it('shows the audience no word at all', () => {
			expect(shown(started, -1)).toEqual({ ready: [false, false, false, false], myWord: '', myVote: -1, words: [], votes: [], odd: -1, oddCaught: false });
		});

		it("takes everyone's view once, where the tomaton first waits", () => {
			const { viewsTaken } = withViewsTaken((recorder) => startSession({ tomaton, actorCount: 4, seed: SEED, recorder }));
			expect(viewsTaken).toEqual([{ views: [0, 1, 2, 3].map((actor) => shown(started, actor)), audienceView: shown(started, -1) }]);
		});
	});

	describe('the info', () => {
		const info = (sessionState: SessionState, actorIndex: number): Draft => given(infoOf({ tomaton, sessionState, actorIndex }));

		it('gives each actor their own word, and says they are not voting yet', () => {
			for (const actor of [0, 1, 2, 3]) {
				expect(info(started, actor)).toEqual({ voting: false, myWord: contextOf(started).words[actor] });
			}
		});

		it('says an actor is voting once everyone is ready', () => {
			const voting = sessionStatesOf({ tomaton, actorCount: 4, seed: SEED, actions: [0, 1, 2, 3].map((actor): SentAction => [actor, READY]) }).at(-1) as SessionState;
			expect(info(voting, 0)).toEqual({ voting: true, myWord: contextOf(voting).words[0] });
		});

		it('is for an actor: the audience has none', () => {
			expect(failureOf(infoOf({ tomaton, sessionState: started, actorIndex: -1 }))).toEqual({
				refused: 'not_an_actor',
				message: 'there is no actor -1 in a session of 4; info is for an actor, so the audience has none',
			});
		});
	});

	describe('getting ready', () => {
		const oneReady = stateOf(sendAction({ tomaton, sessionState: started, actorIndex: 2, action: READY, recorder: IGNORING_RECORDER }));

		it('marks the actor who said so, and goes on waiting for the rest', () => {
			expect(oneReady.state).toBe('start');
			expect(contextOf(oneReady).ready).toEqual([false, false, true, false]);
			expect(shown(oneReady, 0).ready).toEqual([false, false, true, false]);
		});

		it('refuses an actor who is ready already', () => {
			expect(failureOf(sendAction({ tomaton, sessionState: oneReady, actorIndex: 2, action: READY, recorder: IGNORING_RECORDER }))).toEqual({ refused: 'not_active', message: 'actor 2 is not active now' });
		});

		it('applies the action with a target as saying ready all the same: its target is not read', () => {
			const readyWithATarget = stateOf(sendAction({ tomaton, sessionState: oneReady, actorIndex: 0, action: vote(1), recorder: IGNORING_RECORDER }));
			expect(contextOf(readyWithATarget).ready).toEqual([true, false, true, false]);
			expect(contextOf(readyWithATarget).votes).toEqual([-1, -1, -1, -1]);
		});

		it("takes everyone's view where the tomaton stops, which shows everyone who is ready", () => {
			const { viewsTaken } = withViewsTaken((recorder) => sendAction({ tomaton, sessionState: started, actorIndex: 2, action: READY, recorder }));
			expect(viewsTaken).toEqual([everyonesViewOf(oneReady)]);
			expect(viewsTaken[0]?.views.map((view) => (view as { ready: ReadonlyArray<boolean> }).ready)).toEqual([0, 1, 2, 3].map(() => [false, false, true, false]));
		});

		it('moves to the vote when the last actor is ready', () => {
			const sessionStates = sessionStatesOf({ tomaton, actorCount: 4, seed: SEED, actions: [0, 1, 2, 3].map((actor): SentAction => [actor, READY]) });
			expect(sessionStates.map((sessionState) => sessionState.state)).toEqual(['start', 'start', 'start', 'start', 'vote']);
		});
	});

	describe('the vote', () => {
		const voting = sessionStatesOf({ tomaton, actorCount: 4, seed: SEED, actions: [0, 1, 2, 3].map((actor): SentAction => [actor, READY]) }).at(-1) as SessionState;
		const other = (actor: number): number => (actor + 1) % 4;

		it.each<readonly [string, number, TomatonAction, Record<string, string>]>([
			['a vote for nobody an actor could be', 0, vote(9), { refused: 'invalid_action', message: 'action.target: Expected a value less than or equal to 7' }],
			['a vote with no target', 0, {}, { refused: 'invalid_action', message: 'action.target: Missing key' }],
			['a vote from the audience', -1, vote(0), { refused: 'not_an_actor', message: 'there is no actor -1 in a session of 4' }],
		])('refuses %s', (_label, actorIndex, action, expected) => {
			expect(failureOf(sendAction({ tomaton, sessionState: voting, actorIndex, action, recorder: IGNORING_RECORDER }))).toEqual(expected);
		});

		// A vote against the rules is not refused. The tomaton applies it and deals with it: it is spoiled, which is written as -2.
		it.each<readonly [string, number]>([
			['for oneself', 0],
			['for someone who is not taking part', 5],
			['for nobody', -1],
		])('takes a vote %s, and counts it as spoiled', (_label, target) => {
			const spoiled = stateOf(sendAction({ tomaton, sessionState: voting, actorIndex: 0, action: vote(target), recorder: IGNORING_RECORDER }));
			expect(spoiled.state).toBe('vote');
			expect(contextOf(spoiled).votes).toEqual([-2, -1, -1, -1]);
			expect(shown(spoiled, 0).myVote).toBe(-2);
			// It was their vote all the same: they have no second one.
			expect(failureOf(sendAction({ tomaton, sessionState: spoiled, actorIndex: 0, action: vote(1), recorder: IGNORING_RECORDER })).refused).toBe('not_active');
		});

		it('records a vote, shows it to who cast it and to nobody else, and refuses a second one', () => {
			const voted = stateOf(sendAction({ tomaton, sessionState: voting, actorIndex: 1, action: vote(other(1)), recorder: IGNORING_RECORDER }));
			expect(voted.state).toBe('vote');
			expect(shown(voted, 1).myVote).toBe(other(1));
			expect(shown(voted, 0).myVote).toBe(-1);
			expect(shown(voted, 0).votes).toEqual([]);
			// Who has voted is no longer in the state's `activeActors`, so a second vote is refused whatever it is for.
			expect(failureOf(sendAction({ tomaton, sessionState: voted, actorIndex: 1, action: vote(other(other(1))), recorder: IGNORING_RECORDER })).refused).toBe('not_active');
		});

		it("takes everyone's view twice for a vote that leads back to the vote, changed or not: once the vote's assigns have run, then where the tomaton stops, the same again", () => {
			const { sessionState, viewsTaken } = withViewsTaken((recorder) => sendAction({ tomaton, sessionState: voting, actorIndex: 1, action: vote(other(1)), recorder }));
			expect(viewsTaken).toEqual([everyonesViewOf(sessionState), everyonesViewOf(sessionState)]);
			// The vote changed only the view of who cast it.
			expect([0, 1, 2, 3].map((actor) => JSON.stringify(shown(sessionState, actor)) !== JSON.stringify(shown(voting, actor)))).toEqual([false, true, false, false]);
		});

		it("takes everyone's view twice for the last vote: once the vote's assigns have run, then at the reveal where the tomaton stops", () => {
			const actions = [0, 1, 2].map((actor): SentAction => [actor, vote(other(actor))]);
			const lastOpen = sessionStatesOf({ tomaton, actorCount: 4, seed: SEED, actions: [...[0, 1, 2, 3].map((actor): SentAction => [actor, READY]), ...actions] }).at(-1) as SessionState;
			const { sessionState, viewsTaken } = withViewsTaken((recorder) => sendAction({ tomaton, sessionState: lastOpen, actorIndex: 3, action: vote(other(3)), recorder }));
			expect(viewsTaken.map((taken) => taken.views[3])).toEqual([{ ...shown(lastOpen, 3), myVote: other(3) }, shown(sessionState, 3)]);
			expect(viewsTaken.map((taken) => taken.views[0])).toEqual([shown(lastOpen, 0), shown(sessionState, 0)]);
			expect(viewsTaken.map((taken) => taken.audienceView)).toEqual([shown(lastOpen, -1), shown(sessionState, -1)]);
		});
	});

	describe('the end', () => {
		const ready = [0, 1, 2, 3].map((actor): SentAction => [actor, READY]);
		/** A whole session in which everyone votes as `targetOf` says. */
		const sessionWhere = (targetOf: (actor: number) => number): SessionState => sessionStatesOf({ tomaton, actorCount: 4, seed: SEED, actions: [...ready, ...[0, 1, 2, 3].map((actor): SentAction => [actor, vote(targetOf(actor))])] }).at(-1) as SessionState;
		// Everyone votes for the odd one; the odd one, who cannot vote for itself, votes for someone else.
		const caught = sessionWhere((actor) => (actor === odd ? theOthers[0] ?? 0 : odd));
		// Nobody votes for the odd one: everyone votes for the first of the others, who votes for the second.
		const escaped = sessionWhere((actor) => (actor === theOthers[0] ? theOthers[1] ?? 0 : theOthers[0] ?? 0));

		it('comes with the last vote: the tomaton is in its final state and has a result', () => {
			expect(caught.state).toBe('reveal');
			expect(caught.result).toHaveLength(4);
		});

		it('gives a point to everyone but the odd one when the odd one has the most votes', () => {
			expect(contextOf(caught).oddCaught).toBe(true);
			expect(caught.result).toEqual([0, 1, 2, 3].map((actor) => (actor === odd ? 0 : 1)));
		});

		it('gives a point to the odd one alone when someone else has as many votes or more', () => {
			expect(contextOf(escaped).oddCaught).toBe(false);
			expect(escaped.result).toEqual([0, 1, 2, 3].map((actor) => (actor === odd ? 1 : 0)));
		});

		it('costs an actor who spoiled their vote a point, whoever else gets one', () => {
			// As `caught`, but the first of the others votes for themselves.
			const spoiler = theOthers[0] ?? 0;
			const oneSpoiled = sessionWhere((actor) => (actor === spoiler ? spoiler : actor === odd ? spoiler : odd));
			expect(contextOf(oneSpoiled).votes[spoiler]).toBe(-2);
			expect(contextOf(oneSpoiled).oddCaught).toBe(true);
			expect(oneSpoiled.result).toEqual([0, 1, 2, 3].map((actor) => (actor === spoiler ? -1 : actor === odd ? 0 : 1)));
		});

		it('shows everyone everything: the words, the votes and who the odd one was', () => {
			for (const actor of [0, 1, 2, 3, -1]) {
				expect(shown(caught, actor)).toMatchObject({ words: contextOf(caught).words, votes: contextOf(caught).votes, odd, oddCaught: true });
			}
		});

		it('applies no more actions', () => {
			expect(failureOf(sendAction({ tomaton, sessionState: caught, actorIndex: 0, action: READY, recorder: IGNORING_RECORDER }))).toEqual({ refused: 'session_over', message: 'the session is over' });
			expect(failureOf(sendAction({ tomaton, sessionState: caught, actorIndex: 0, action: vote(1), recorder: IGNORING_RECORDER })).refused).toBe('session_over');
		});
	});

	describe('the number of actors', () => {
		it.each([3, 5, 8])('can be %i', (actorCount) => {
			const session = stateOf(startSession({ tomaton, actorCount, seed: SEED, recorder: IGNORING_RECORDER }));
			expect(contextOf(session).words).toHaveLength(actorCount);
			expect(contextOf(session).odd).toBeLessThan(actorCount);
		});

		it.each([2, 9])('cannot be %i', (actorCount) => {
			expect(failureOf(startSession({ tomaton, actorCount, seed: SEED, recorder: IGNORING_RECORDER }))).toEqual({ refused: 'actor_count', message: `this tomaton takes 3 to 8 actors, not ${actorCount}` });
		});
	});
});

describe('a session can be given again from its seed and its actions', () => {
	const tomaton = read(oddWord());
	const actions: ReadonlyArray<SentAction> = [[0, READY], [1, READY], [2, READY], [0, vote(1)], [1, vote(2)], [2, vote(0)]];

	it('gives the same session states every time, the random state included', () => {
		expect(sessionStatesOf({ tomaton, actorCount: 3, seed: [7, 7, 7, 7], actions })).toEqual(sessionStatesOf({ tomaton, actorCount: 3, seed: [7, 7, 7, 7], actions }));
	});

	it('takes the same views every time', () => {
		expect(stopsOf({ tomaton, actorCount: 3, seed: [7, 7, 7, 7], actions }).map((stopped) => stopped.viewsTaken)).toEqual(
			stopsOf({ tomaton, actorCount: 3, seed: [7, 7, 7, 7], actions }).map((stopped) => stopped.viewsTaken),
		);
	});

	it('gives the same session states from a tomaton read a second time', () => {
		expect(sessionStatesOf({ tomaton: read(oddWord()), actorCount: 3, seed: [7, 7, 7, 7], actions })).toEqual(sessionStatesOf({ tomaton, actorCount: 3, seed: [7, 7, 7, 7], actions }));
	});

	it('deals differently for another seed: over many seeds every actor is the odd one sometimes, and every pair is used', () => {
		const starts = Array.from({ length: 200 }, (_, seed) => contextOf(stateOf(startSession({ tomaton, actorCount: 4, seed: [seed], recorder: IGNORING_RECORDER }))));
		expect(new Set(starts.map((context) => context.odd))).toEqual(new Set([0, 1, 2, 3]));
		expect(new Set(starts.map((context) => context.pairs[0].majority))).toEqual(new Set(['apple', 'cat', 'train']));
	});

	it('goes on the same after a session state was stored as JSON and read back in the middle', () => {
		const whole = sessionStatesOf({ tomaton, actorCount: 3, seed: [7, 7, 7, 7], actions });
		let sessionState = Schema.decodeUnknownSync(SessionState)(JSON.parse(JSON.stringify(whole[3])));
		for (const [actorIndex, action] of actions.slice(3)) {
			sessionState = Schema.decodeUnknownSync(SessionState)(JSON.parse(JSON.stringify(stateOf(sendAction({ tomaton, sessionState, actorIndex, action, recorder: IGNORING_RECORDER })))));
		}
		expect(sessionState).toEqual(whole.at(-1));
	});

	it('is not thrown off by actions that were refused in between: they change nothing, not even the random state', () => {
		const withRefusals = (sessionState: SessionState): SessionState => {
			failureOf(sendAction({ tomaton, sessionState, actorIndex: 0, action: { target: 'nobody' }, recorder: IGNORING_RECORDER }));
			failureOf(sendAction({ tomaton, sessionState, actorIndex: 9, action: READY, recorder: IGNORING_RECORDER }));
			return sessionState;
		};
		let sessionState = stateOf(startSession({ tomaton, actorCount: 3, seed: [7, 7, 7, 7], recorder: IGNORING_RECORDER }));
		for (const [actorIndex, action] of actions) {
			sessionState = stateOf(sendAction({ tomaton, sessionState: withRefusals(sessionState), actorIndex, action, recorder: IGNORING_RECORDER }));
		}
		expect(sessionState).toEqual(sessionStatesOf({ tomaton, actorCount: 3, seed: [7, 7, 7, 7], actions }).at(-1));
	});
});

describe('a tomaton that does not stop', () => {
	it(`is stopped after ${MAX_TRANSITIONS_TAKEN} transitions, at the start, in the init function`, () => {
		const endless = read(changed((tomaton) => (tomaton.initFunction.states.start.next = [{ target: 'start' }])));
		const failure = failureOf(startSession({ tomaton: endless, actorCount: 3, seed: [1], recorder: IGNORING_RECORDER }));
		expect(failure.failed).toBe('initFunction.states.start');
		expect(failure.message).toContain(`more than ${MAX_TRANSITIONS_TAKEN} transitions were taken`);
	});

	it('is stopped the same way when an action sets it going, and the session is as it was before the action', () => {
		const endless = read(
			changed((tomaton) => {
				tomaton.mainFunction.states.spin = { type: 'transient', next: [{ target: 'spin' }] };
				tomaton.mainFunction.states.start.next = [{ target: 'spin' }];
			}),
		);
		const sessionState = stateOf(startSession({ tomaton: endless, actorCount: 3, seed: [1], recorder: IGNORING_RECORDER }));
		const before = structuredClone(sessionState);
		expect(failureOf(sendAction({ tomaton: endless, sessionState, actorIndex: 0, action: READY, recorder: IGNORING_RECORDER })).failed).toBe('mainFunction.states.spin');
		expect(sessionState).toEqual(before);
	});

	it('is stopped long before that when it grows its data on the way round, by the size its context reaches', () => {
		// Every time round, the list of words is written twice over.
		const growing = read(
			changed((tomaton) => {
				tomaton.mainFunction.contextSchema.properties.words.maxItems = 1000;
				tomaton.mainFunction.states.spin = { type: 'transient', assigns: [{ path: 'context.words', value: 'context.words + context.words' }], next: [{ target: 'spin' }] };
				tomaton.mainFunction.states.start.next = [{ target: 'spin' }];
			}),
		);
		const sessionState = stateOf(startSession({ tomaton: growing, actorCount: 3, seed: [1], recorder: IGNORING_RECORDER }));
		expect(failureOf(sendAction({ tomaton: growing, sessionState, actorIndex: 0, action: READY, recorder: IGNORING_RECORDER }))).toEqual({
			failed: 'mainFunction.states.spin.assigns',
			message: `the context grew past ${MAX_RUNNING_CONTEXT_BYTES} bytes while the tomaton was running`,
		});
	});
});

describe('the limits of the context\'s type', () => {
	/** Odd Word where saying ready also writes `value` to `context.odd`, which the type holds to 0 to 7. */
	const writingOdd = (assigns: ReadonlyArray<{ readonly path: string; readonly value: string }>) =>
		read(changed((tomaton) => tomaton.mainFunction.states.start.assigns.push(...assigns)));
	const readyIn = (tomaton: ValidTomaton) =>
		sendAction({ tomaton, sessionState: stateOf(startSession({ tomaton, actorCount: 3, seed: [1], recorder: IGNORING_RECORDER })), actorIndex: 0, action: READY, recorder: IGNORING_RECORDER });

	it('are checked when the tomaton stops: a value left outside them fails the action', () => {
		expect(failureOf(readyIn(writingOdd([{ path: 'context.odd', value: '8' }])))).toEqual({
			failed: 'mainFunction.states.start',
			message: 'the context no longer fits its type when the tomaton stops here: context.odd: Expected a value less than or equal to 7',
		});
	});

	it('are not checked in between: a value that goes outside them and is back by the time the tomaton stops is fine', () => {
		const tomaton = writingOdd([
			{ path: 'context.odd', value: 'context.odd + 100' },
			{ path: 'context.odd', value: 'context.odd - 100' },
		]);
		expect(stateOf(readyIn(tomaton)).state).toBe('start');
	});

	it('hold for a list too: one item more than `maxItems` fails the action', () => {
		expect(failureOf(readyIn(writingOdd([{ path: 'context.votes', value: 'context.votes + [0, 0, 0, 0, 0, 0]' }]))).message).toBe(
			'the context no longer fits its type when the tomaton stops here: context.votes: Expected a value with a length of at most 8',
		);
	});
});
