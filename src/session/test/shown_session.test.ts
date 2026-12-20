/** A recorded session as one actor, or the audience, may play it back: their own views, and nothing secret; and the entries and the ending of any lines of a record. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { AUDIENCE } from '../../engine/view.ts';
import { type SessionRecord, type SessionViews, type RecordLine, type StartLine, type SceneLine, secretLineOf } from '../session_record.ts';
import { RECORD_REFUSALS, type RecordRefused, shownEndingOf, shownSessionOf, shownViewsOf } from '../shown_session.ts';
import { runnable } from '../../engine/test/tomaton.ts';
import { validTaker } from '../../agent/test/agent.ts';
import { PASS, proceededInMemory, SEEDS, take } from './actors.ts';

/** A view of one viewer (an actor, or `AUDIENCE`), which `at` tells apart from every other of theirs. */
const viewOf = ({ seenBy, at }: { readonly seenBy: number; readonly at: string }) => ({ seenBy, at });
/** What one action showed: for actor 0, actor 1 and the audience, the moments at which each was shown a view, none for one who was shown nothing. */
const shown = ({ actor0, actor1, audience }: { readonly actor0: ReadonlyArray<string>; readonly actor1: ReadonlyArray<string>; readonly audience: ReadonlyArray<string> }): SessionViews => ({
	views: [actor0.map((at) => viewOf({ seenBy: 0, at })), actor1.map((at) => viewOf({ seenBy: 1, at }))],
	audienceViews: audience.map((at) => viewOf({ seenBy: AUDIENCE, at })),
});

const START: StartLine = { type: 'start', ...shown({ actor0: ['start'], actor1: ['start'], audience: ['start'] }) };
/** Actor 1 takes two cards, which everyone sees twice; then actor 0 passes, which changes actor 1's view alone. */
const FIRST_SCENE: SceneLine = {
	type: 'scene',
	scene: 1,
	actions: [
		{ actorIndex: 1, action: take(2), ...shown({ actor0: ['first card', 'second card'], actor1: ['first card', 'second card'], audience: ['first card', 'second card'] }) },
		{ actorIndex: 0, action: PASS, ...shown({ actor0: [], actor1: ['pass'], audience: [] }) },
	],
};
const EMPTY_SCENE: SceneLine = { type: 'scene', scene: 2, actions: [] };
/** Actor 0 takes a card, which actor 1 does not see. */
const LAST_SCENE: SceneLine = { type: 'scene', scene: 3, actions: [{ actorIndex: 0, action: take(1), ...shown({ actor0: ['last take'], actor1: [], audience: ['last take'] }) }] };
const END: RecordLine = { type: 'end', scenes: 3, result: [0, 1] };

/** A session proceeded to its end: its `secret` line, every seed, is the last line, after the `end`. */
const RECORD: SessionRecord = [START, FIRST_SCENE, EMPTY_SCENE, LAST_SCENE, END, secretLineOf(SEEDS)];

const shownSession = ({ record = RECORD, actorIndex }: { readonly record?: SessionRecord; readonly actorIndex: number }) => Effect.runSync(shownSessionOf({ record, actorIndex }));
const refused = ({ record = RECORD, actorIndex }: { readonly record?: SessionRecord; readonly actorIndex: number }): Pick<RecordRefused, 'reason' | 'message'> => {
	const { reason, message } = Effect.runSync(Effect.flip(shownSessionOf({ record, actorIndex })));
	return { reason, message };
};
/** Each entry of a shown session, as the moments its views were shown at. */
const momentsOf = ({ record = RECORD, actorIndex }: { readonly record?: SessionRecord; readonly actorIndex: number }) =>
	shownSession({ record, actorIndex }).views.map(({ views }) => views.map((view) => (view as { at: string }).at));
/** Whose every view of a shown session is, as the `seenBy` of each. */
const seenByOf = (actorIndex: number): ReadonlySet<number> => new Set(shownSession({ actorIndex }).views.flatMap(({ views }) => views.map((view) => (view as { seenBy: number }).seenBy)));

describe('shownSessionOf', () => {
	it('gives the views of the start, then those each action the tomaton applied showed, in the order they were applied', () => {
		expect(momentsOf({ actorIndex: AUDIENCE })).toEqual([['start'], ['first card', 'second card'], ['last take']]);
	});

	it('gives each entry its scene: 0 for the start, and for an action the scene it was applied in, counted from 1', () => {
		expect(shownSession({ actorIndex: AUDIENCE }).views.map(({ scene }) => scene)).toEqual([0, 1, 3]);
	});

	it("leaves out another actor's action that showed this one nothing", () => {
		expect(momentsOf({ actorIndex: 1 })).toEqual([['start'], ['first card', 'second card'], ['pass']]);
	});

	it('leaves out an actor\'s own action that showed them nothing', () => {
		expect(momentsOf({ actorIndex: 0 })).toEqual([['start'], ['first card', 'second card'], ['last take']]);
	});

	it.each([0, 1, AUDIENCE])('gives %i no action at all, not even their own: what a tomaton shows of an action is in the views it showed', (actorIndex) => {
		const { views } = shownSession({ actorIndex });
		expect(views.map((entry) => Object.keys(entry))).toEqual(views.map(() => ['scene', 'views']));
		expect(JSON.stringify(views)).not.toContain('action');
	});

	it("gives the audience the audience's views, and an actor that actor's own views only", () => {
		expect(seenByOf(AUDIENCE)).toEqual(new Set([AUDIENCE]));
		expect(seenByOf(1)).toEqual(new Set([1]));
		expect(seenByOf(0)).toEqual(new Set([0]));
	});

	it('says what anyone may be told of the session, whose views they are and how it ended, and nothing of its seeds, which end the record of a finished session', () => {
		const session = shownSession({ actorIndex: 1 });
		expect([session.actorIndex, session.result]).toEqual([1, [0, 1]]);
		expect(Object.keys(session)).toEqual(['actorIndex', 'views', 'result']);
		expect(JSON.stringify(session)).not.toContain('Seed');
	});

	it('finds each line by its type, so it gives the same wherever the secret line is', () => {
		const [start, ...rest] = RECORD;
		const secretSecond: SessionRecord = [start as RecordLine, secretLineOf(SEEDS), ...rest.slice(0, -1)];
		expect(shownSession({ record: secretSecond, actorIndex: 0 })).toEqual(shownSession({ actorIndex: 0 }));
	});

	it('has no result for a session that was not proceeded to its end', () => {
		const session = shownSession({ record: [START, FIRST_SCENE, EMPTY_SCENE], actorIndex: AUDIENCE });
		expect('result' in session).toBe(false);
		expect('failed' in session).toBe(false);
		expect(session.views).toHaveLength(2);
	});

	it('says of a session that failed the scene it stopped in, and not why: why names places in the JSON of the tomaton and the agents', () => {
		const failed: RecordLine = { type: 'failed', scene: 3, failure: { type: 'tomaton', actorAction: { actorIndex: 0, action: take(1) }, path: 'mainFunction.states.start.assigns.0.value', message: 'no such key' } };
		const record: SessionRecord = [START, FIRST_SCENE, EMPTY_SCENE, { type: 'scene', scene: 3, actions: [] }, failed, secretLineOf(SEEDS)];
		const session = shownSession({ record, actorIndex: 0 });
		expect([session.failed, 'result' in session, session.views.length]).toEqual([{ scene: 3 }, false, 2]);
		expect(JSON.stringify(session)).not.toContain('mainFunction');
	});

	it('gives the one view of a session in which no action was applied yet', () => {
		expect(shownSession({ record: [START], actorIndex: 0 }).views).toEqual([{ scene: 0, views: [{ seenBy: 0, at: 'start' }] }]);
	});

	it("is what a recorder records, cut for the audience: the start's view, then each view an action showed the audience, in order", () => {
		const tomaton = runnable();
		const agent = validTaker({ tomaton });
		const record = proceededInMemory({ tomaton, agents: [agent, agent], seeds: SEEDS }).recorder.record;
		const shownToTheAudience = record.flatMap((line) =>
			line.type === 'start' ? line.audienceViews : line.type === 'scene' ? line.actions.flatMap(({ audienceViews }) => audienceViews) : [],
		);
		const session = shownSession({ record, actorIndex: AUDIENCE });
		expect(session.views.flatMap(({ views }) => views)).toEqual(shownToTheAudience);
		expect(shownToTheAudience.length).toBeGreaterThan(session.views.length);
	});

	it('gives the entries of the record and how it ended, as shownViewsOf and shownEndingOf give them', () => {
		const session = shownSession({ actorIndex: 1 });
		expect(session.views).toEqual(shownViewsOf({ record: RECORD, actorIndex: 1 }));
		expect(session.result).toEqual(shownEndingOf(RECORD).result);
	});

	describe('refuses', () => {
		it.each([2, -2, 0.5])('to be shown as %d, which is neither an actor nor the audience', (actorIndex) => {
			expect(refused({ actorIndex })).toEqual({ reason: 'not_an_actor', message: `there is no actor ${actorIndex} in a session of 2; the audience asks with -1` });
		});

		it('a record without its start line', () => {
			expect(refused({ record: [FIRST_SCENE], actorIndex: AUDIENCE }).reason).toBe('no_start');
		});

		it('for one of two reasons', () => {
			expect([...RECORD_REFUSALS]).toEqual(['no_start', 'not_an_actor']);
		});
	});
});

describe('shownViewsOf', () => {
	it("gives the entries of some lines of a record, those lines' own: the scenes one action added, without the start", () => {
		expect(shownViewsOf({ record: [FIRST_SCENE, EMPTY_SCENE], actorIndex: 0 })).toEqual([{ scene: 1, views: [viewOf({ seenBy: 0, at: 'first card' }), viewOf({ seenBy: 0, at: 'second card' })] }]);
	});

	it('gives the entries of every part of a record, put together, as those of the whole', () => {
		const parts: ReadonlyArray<SessionRecord> = [[START], [FIRST_SCENE], [EMPTY_SCENE], [LAST_SCENE, END, secretLineOf(SEEDS)]];
		expect(parts.flatMap((record) => shownViewsOf({ record, actorIndex: 1 }))).toEqual(shownSession({ actorIndex: 1 }).views);
	});

	it('gives nothing for lines that hold no start and no action that showed this one a view', () => {
		expect(shownViewsOf({ record: [EMPTY_SCENE, END], actorIndex: AUDIENCE })).toEqual([]);
		expect(shownViewsOf({ record: [LAST_SCENE], actorIndex: 1 })).toEqual([]);
	});

	it('checks no index: one the session does not have is shown no view', () => {
		expect(shownViewsOf({ record: RECORD, actorIndex: 5 }).flatMap(({ views }) => views)).toEqual([]);
	});
});

describe('shownEndingOf', () => {
	it('gives the result once the lines hold the end', () => {
		expect(shownEndingOf([LAST_SCENE, END, secretLineOf(SEEDS)])).toEqual({ result: [0, 1] });
	});

	it('gives the scene a session failed in once the lines hold the failed, and not why', () => {
		const failed: RecordLine = { type: 'failed', scene: 3, failure: { type: 'scene_limit', sceneLimit: 3 } };
		expect(shownEndingOf([LAST_SCENE, failed])).toEqual({ failed: { scene: 3 } });
	});

	it('gives nothing for lines that hold neither', () => {
		expect(shownEndingOf([START, FIRST_SCENE])).toEqual({});
	});
});
