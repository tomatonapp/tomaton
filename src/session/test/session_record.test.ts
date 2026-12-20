/** The record of a session: its lines in the order things happened, and the recorder that puts them together from the views the engine hands it and the progress the sequencer says. */
import { Schema } from 'effect';
import * as AtomRef from 'effect/reactivity/AtomRef';
import { describe, expect, it } from 'vitest';
import type { TomatonAction } from '../../engine/tomaton_action.ts';
import type { ViewsTaken } from '../../engine/views_taken.ts';
import type { Failed, Progress } from '../session_progress.ts';
import { type SessionRecord, SessionRecorder, type StartLine, StoredRecorder, type SceneLine, keptViewsOf, actorActionsOf, secretLineOf, toJsonLines } from '../session_record.ts';
import { PASS, SEEDS, take } from './actors.ts';

/** Everyone's view taken once, for two actors, which `at` tells apart from every other. */
const takenAt = (at: number | string): ViewsTaken => ({ views: [0, 1].map((actorIndex) => ({ seenBy: actorIndex, at })), audienceView: { seenBy: -1, at } });
/** Everyone's view taken once, with actor 0's and the audience's at `at`, and actor 1's left where it was at the start. */
const takenAtForActor0 = (at: number | string): ViewsTaken => ({ views: [{ seenBy: 0, at }, { seenBy: 1, at: 0 }], audienceView: { seenBy: -1, at } });

const START: Progress = { type: 'start' };
const SCENE: Progress = { type: 'scene', scene: 1, actions: [{ actorIndex: 1, action: take(2) }, { actorIndex: 0, action: PASS }] };
const NOTHING_TAKEN: Progress = { type: 'scene', scene: 2, actions: [] };
const END: Progress = { type: 'end', scenes: 2, result: [0, 1] };
const FAILED: Progress = { type: 'failed', scene: 3, failure: { type: 'actor', actorIndex: 1, path: 'states.take.assigns.0.value', message: 'no such key' } };

/** The line of the start of a session whose views were taken at 0. */
const START_LINE: StartLine = { type: 'start', views: [[{ seenBy: 0, at: 0 }], [{ seenBy: 1, at: 0 }]], audienceViews: [{ seenBy: -1, at: 0 }] };

/** A recorder of a session just opened: the engine handed it the views of the start, taken at 0, and it watches a store that holds the start. */
const recording = () => {
	const recorder = SessionRecorder.open();
	recorder.recordViews([takenAt(0)]);
	const progressStore = AtomRef.make<Progress | undefined>(START);
	recorder.watch(progressStore);
	return { progressStore, recorder };
};

/** The recorder of `recording`, after the scene `SCENE`: its first action took the view twice, at 1 and 2, changing only actor 0's, and its second once, at 3. */
const recordingAfterScene = () => {
	const { progressStore, recorder } = recording();
	recorder.recordViews([takenAtForActor0(1), takenAtForActor0(2)]);
	recorder.recordViews([takenAt(3)]);
	progressStore.set(SCENE);
	return { progressStore, recorder };
};

/** The actions of the `scene` line at `index` of a record. */
const actionsAt = ({ record, index }: { readonly record: SessionRecord; readonly index: number }) => {
	const line = record[index];
	return line?.type === 'scene' ? line.actions : [];
};

describe('SessionRecorder.open', () => {
	it('has a record of no line until it watches a store', () => {
		expect(SessionRecorder.open().record).toEqual([]);
	});

	it('has kept no view yet: what is stored of it says nothing of any actor', () => {
		expect(SessionRecorder.open().stored).toEqual({ lastViews: [], lastAudienceView: undefined });
	});
});

describe('watch', () => {
	it('adds what the store holds now as a line, the start, with the views of the first advance the engine handed over, one each', () => {
		expect(recording().recorder.record).toEqual([START_LINE]);
	});

	it('adds nothing for a store that holds nothing, as a resumed sequencer\'s does', () => {
		const recorder = SessionRecorder.open();
		recorder.watch(AtomRef.make<Progress | undefined>(undefined));
		expect(recorder.record).toEqual([]);
	});

	it('adds each thing that happens as a line, as soon as it happens and in the order it happened', () => {
		const { progressStore, recorder } = recordingAfterScene();
		expect(recorder.record).toHaveLength(2);
		progressStore.set(NOTHING_TAKEN);
		progressStore.set(END);
		expect(recorder.record.map((line) => line.type)).toEqual(['start', 'scene', 'scene', 'end']);
	});
});

describe('the views of a scene', () => {
	it('records the actions of a scene in the order they were applied, each with the views of one advance, in the order the engine handed them over', () => {
		const actions = actionsAt({ record: recordingAfterScene().recorder.record, index: 1 });
		expect(actions.map(({ actorIndex, action }) => ({ actorIndex, action }))).toEqual([
			{ actorIndex: 1, action: take(2) },
			{ actorIndex: 0, action: PASS },
		]);
		expect(actions.map(({ audienceViews }) => audienceViews.map((view) => (view as { at: number }).at))).toEqual([[1, 2], [3]]);
	});

	it('keeps of the views one advance took, for each actor and the audience apart, those that differ from the last kept for them: none, one or several', () => {
		const [first] = actionsAt({ record: recordingAfterScene().recorder.record, index: 1 });
		expect([first?.views, first?.audienceViews]).toEqual([
			[[{ seenBy: 0, at: 1 }, { seenBy: 0, at: 2 }], []],
			[
				{ seenBy: -1, at: 1 },
				{ seenBy: -1, at: 2 },
			],
		]);
	});

	it('leaves out a view equal to the last one kept for that viewer, also when it was kept in an earlier run, and is another object', () => {
		const { progressStore, recorder } = recording();
		recorder.recordViews([takenAt(0), takenAt(0)]);
		recorder.recordViews([takenAt(1), takenAt(1)]);
		progressStore.set(SCENE);
		const actions = actionsAt({ record: recorder.record, index: 1 });
		expect(actions.map(({ views, audienceViews }) => [views.map((viewsOfOne) => viewsOfOne.length), audienceViews.length])).toEqual([
			[[0, 0], 0],
			[[1, 1], 1],
		]);
	});

	it('keeps a view that comes back after another, since it differs from the last one kept', () => {
		const { progressStore, recorder } = recording();
		recorder.recordViews([takenAt(1), takenAt(0)]);
		recorder.recordViews([takenAt(0)]);
		progressStore.set(SCENE);
		const actions = actionsAt({ record: recorder.record, index: 1 });
		expect(actions.map(({ audienceViews }) => audienceViews.map((view) => (view as { at: number }).at))).toEqual([[1, 0], []]);
	});

	it('writes each line with its keys in the order a record has always had them', () => {
		const lines = toJsonLines(recordingAfterScene().recorder.record).split('\n');
		expect(Object.keys(JSON.parse(lines[0] ?? '{}'))).toEqual(['type', 'views', 'audienceViews']);
		expect(Object.keys(JSON.parse(lines[1] ?? '{}'))).toEqual(['type', 'scene', 'actions']);
		expect(Object.keys(JSON.parse(lines[1] ?? '{}').actions[0])).toEqual(['actorIndex', 'action', 'views', 'audienceViews']);
	});
});

describe('the lines that have no view', () => {
	it('records a scene in which the tomaton applied nothing, with no actions', () => {
		const { progressStore, recorder } = recordingAfterScene();
		progressStore.set(NOTHING_TAKEN);
		expect(recorder.record.at(-1)).toEqual({ type: 'scene', scene: 2, actions: [] });
	});

	it('records the end as how many scenes were performed and the result, with no view', () => {
		const { progressStore, recorder } = recording();
		progressStore.set(END);
		expect(recorder.record.at(-1)).toEqual({ type: 'end', scenes: 2, result: [0, 1] });
	});

	it('records a failure in place of the end: the scene the session stopped in, and why, with no view and no result', () => {
		const { progressStore, recorder } = recordingAfterScene();
		progressStore.set(NOTHING_TAKEN);
		progressStore.set(FAILED);
		expect(recorder.record.map((line) => line.type)).toEqual(['start', 'scene', 'scene', 'failed']);
		expect(recorder.record.at(-1)).toEqual(FAILED);
	});

	it('writes no seed, not even once the session is over: the secret line is for whoever keeps the session to add', () => {
		const { progressStore, recorder } = recordingAfterScene();
		progressStore.set(END);
		expect(recorder.record.map((line) => line.type)).toEqual(['start', 'scene', 'end']);
	});
});

describe('when the engine and the sequencer do not count the same', () => {
	it('fails loudly when a scene has more actions than advances were handed over', () => {
		const { progressStore, recorder } = recording();
		recorder.recordViews([takenAt(1)]);
		expect(() => progressStore.set(SCENE)).toThrow('the recorder holds the views of 1 runs of the tomaton, and the sequencer says scene 1, which took the views of 2');
	});

	it('fails loudly when the session ends with views handed over for no line', () => {
		const { progressStore, recorder } = recording();
		recorder.recordViews([takenAt(1)]);
		expect(() => progressStore.set(END)).toThrow('the sequencer says the session ended, which took the views of 0');
	});
});

describe('stored, and SessionRecorder.resume', () => {
	it('stores the last view kept for each actor, in actor order, and for the audience', () => {
		expect(recordingAfterScene().recorder.stored).toEqual({
			lastViews: [
				{ seenBy: 0, at: 3 },
				{ seenBy: 1, at: 3 },
			],
			lastAudienceView: { seenBy: -1, at: 3 },
		});
	});

	it('is plain JSON, read back by its schema', () => {
		const { stored } = recordingAfterScene().recorder;
		expect(Schema.decodeUnknownSync(StoredRecorder)(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
	});

	it('resumes with an empty record: what came before was kept when the session was stored', () => {
		const resumed = SessionRecorder.resume({ stored: recordingAfterScene().recorder.stored });
		resumed.watch(AtomRef.make<Progress | undefined>(undefined));
		expect(resumed.record).toEqual([]);
	});

	it('resumes comparing from where it was stored, so it keeps what the recorder that went on keeps', () => {
		const { progressStore, recorder } = recordingAfterScene();
		const resumed = SessionRecorder.resume({ stored: JSON.parse(JSON.stringify(recorder.stored)) });
		const resumedStore = AtomRef.make<Progress | undefined>(undefined);
		resumed.watch(resumedStore);
		const third: Progress = { type: 'scene', scene: 2, actions: [{ actorIndex: 0, action: take(1) }] };
		for (const [each, store] of [[recorder, progressStore], [resumed, resumedStore]] as const) {
			each.recordViews([takenAt(3), takenAtForActor0(4)]);
			store.set(third);
		}
		expect(resumed.record).toEqual(recorder.record.slice(2));
		expect(actionsAt({ record: resumed.record, index: 0 })[0]?.views.map((views) => views.length)).toEqual([1, 1]);
	});
});

describe('keptViewsOf', () => {
	it('keeps for each viewer the views that differ from the one kept before each, and gives the last kept for each after them', () => {
		const kept = keptViewsOf({ viewsTaken: [takenAt(0), takenAtForActor0(1)], lastViews: { views: [{ seenBy: 0, at: 0 }], audienceView: undefined } });
		expect(kept).toEqual({
			sessionViews: { views: [[{ seenBy: 0, at: 1 }], [{ seenBy: 1, at: 0 }]], audienceViews: [{ seenBy: -1, at: 0 }, { seenBy: -1, at: 1 }] },
			lastViews: { views: [{ seenBy: 0, at: 1 }, { seenBy: 1, at: 0 }], audienceView: { seenBy: -1, at: 1 } },
		});
	});

	it('keeps nothing of an advance that took no view, and leaves the last views as they were', () => {
		const lastViews = { views: [1, 2], audienceView: 3 };
		expect(keptViewsOf({ viewsTaken: [], lastViews })).toEqual({ sessionViews: { views: [], audienceViews: [] }, lastViews: { views: [], audienceView: 3 } });
	});
});

describe('record', () => {
	it('is the lines so far: what is recorded after does not change one taken before', () => {
		const { progressStore, recorder } = recording();
		const before = recorder.record;
		recorder.recordViews([takenAt(1)]);
		recorder.recordViews([takenAt(2)]);
		progressStore.set(SCENE);
		expect(before).toHaveLength(1);
		expect(recorder.record).toHaveLength(2);
	});
});

describe('secretLineOf', () => {
	it('is the line of every seed, as a secret, which ends the record of a session proceeded to its end', () => {
		expect(secretLineOf(SEEDS)).toEqual({ type: 'secret', sessionSeed: [7, 0, 0, 0], orderSeed: [7, 1, 0, 0], actorSeeds: [[7, 2, 0, 0], [7, 2, 1, 0]] });
	});
});

/** A `scene` line of `scene` whose actions each showed everyone one view. */
const sceneLine = ({ scene, actions }: { readonly scene: number; readonly actions: ReadonlyArray<readonly [actorIndex: number, action: TomatonAction]> }): SceneLine => ({
	type: 'scene',
	scene,
	actions: actions.map(([actorIndex, action]) => ({ actorIndex, action, views: [[{ scene }], [{ scene }]], audienceViews: [{ scene }] })),
});

describe('toJsonLines', () => {
	const failedOnALineBreak: Failed = { type: 'failed', scene: 3, failure: { type: 'tomaton', path: 'states.start', message: 'a\nb' } };
	const record: SessionRecord = [START_LINE, sceneLine({ scene: 1, actions: [[1, take(2)]] }), { type: 'scene', scene: 2, actions: [] }, failedOnALineBreak, secretLineOf(SEEDS)];

	it('writes each line as JSON on a line of its own, in order', () => {
		const lines = toJsonLines(record).split('\n');
		expect(lines).toHaveLength(6);
		expect(lines.slice(0, 5).map((line) => JSON.parse(line))).toEqual(record);
	});

	it('ends every line with a line break, the last one too, so more can be added after', () => {
		expect(toJsonLines(record).endsWith('}\n')).toBe(true);
	});

	it('is empty for a record with no lines', () => {
		expect(toJsonLines([])).toBe('');
	});
});

describe('actorActionsOf', () => {
	it('gives every action the tomaton applied in a recorded session, with its actor and without the views after it, in the order they were applied', () => {
		const record: SessionRecord = [
			START_LINE,
			sceneLine({ scene: 1, actions: [[1, take(2)], [0, PASS]] }),
			{ type: 'scene', scene: 2, actions: [] },
			sceneLine({ scene: 3, actions: [[0, take(1)]] }),
			{ type: 'end', scenes: 3, result: [0, 1] },
		];
		expect(actorActionsOf(record)).toEqual([
			{ actorIndex: 1, action: take(2) },
			{ actorIndex: 0, action: PASS },
			{ actorIndex: 0, action: take(1) },
		]);
	});

	it('gives none for a session in which nothing was applied yet', () => {
		expect(actorActionsOf(recording().recorder.record)).toEqual([]);
	});
});
