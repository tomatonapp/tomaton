/** How a session proceeds: its start, each scene performed and its end, or its failure, and the store they are kept in. */
import * as AtomRef from 'effect/reactivity/AtomRef';
import { describe, expect, it } from 'vitest';
import type { End, Failed, SessionFailure, Progress, ProgressStore, Start, Scene } from '../session_progress.ts';

const START: Start = { type: 'start' };
const SCENE: Scene = { type: 'scene', scene: 1, actions: [{ actorIndex: 1, action: { count: 0 } }, { actorIndex: 0, action: { count: 2 } }] };
const END: End = { type: 'end', scenes: 1, result: [0, 1] };
const FAILED: Failed = { type: 'failed', scene: 2, failure: { type: 'actor', actorIndex: 0, path: 'states.choose.assigns.0.value', message: 'no such key' } };

/** What one thing that happened says of itself, in a word or two. */
const sayingOf = (progress: Progress): string => {
	switch (progress.type) {
		case 'start':
			return 'start';
		case 'scene':
			return `scene ${progress.scene}`;
		case 'end':
			return `end after ${progress.scenes}`;
		case 'failed':
			return `failed in ${progress.scene}`;
	}
};

describe('the store of progress', () => {
	it('holds the last thing that happened', () => {
		const store: ProgressStore = AtomRef.make<Progress | undefined>(START);
		expect(store.value).toBe(START);
	});

	it('may hold nothing, until something happens', () => {
		const store: ProgressStore = AtomRef.make<Progress | undefined>(undefined);
		expect(store.value).toBeUndefined();
	});

	it('calls whoever watches it with each thing that happens, at once and in order', () => {
		const writableStore = AtomRef.make<Progress | undefined>(START);
		const store: ProgressStore = writableStore;
		const happened: Array<string> = [];
		store.subscribe((progress) => happened.push(progress === undefined ? 'nothing' : sayingOf(progress)));
		writableStore.set(SCENE);
		writableStore.set({ type: 'scene', scene: 2, actions: [] });
		writableStore.set(END);
		expect(happened).toEqual(['scene 1', 'scene 2', 'end after 1']);
	});

	it('says which kind of thing happened with `type`, which tells what else it holds', () => {
		expect([START, SCENE, END, FAILED].map(sayingOf)).toEqual(['start', 'scene 1', 'end after 1', 'failed in 2']);
	});
});

describe('what is said', () => {
	it('says that the session started, and nothing else: no scene, since the start is not a scene, and no view, since views are the recorder\'s', () => {
		expect(Object.keys(START)).toEqual(['type']);
	});

	it('holds, for each action of a scene performed, the actor who sent it and the action, in the order they were applied, and no view', () => {
		expect(SCENE.actions.map((actorAction) => Object.keys(actorAction))).toEqual([
			['actorIndex', 'action'],
			['actorIndex', 'action'],
		]);
		expect(SCENE.actions.map(({ actorIndex }) => actorIndex)).toEqual([1, 0]);
	});

	it('says no view at the end', () => {
		expect(['views' in END, 'audienceViews' in END]).toEqual([false, false]);
	});

	it('says, when the session failed, the scene it stopped in and why, with no view and no result', () => {
		expect(['views' in FAILED, 'result' in FAILED, FAILED.scene]).toEqual([false, false, 2]);
	});

	it("says why a session failed in one of three ways: the tomaton's rules, on an action or on none, an actor's, or the scene limit", () => {
		const failures: ReadonlyArray<SessionFailure> = [
			{ type: 'tomaton', actorAction: { actorIndex: 1, action: { count: 0 } }, path: 'mainFunction.states.start.assigns.0.value', message: 'no such key' },
			{ type: 'tomaton', path: 'mainFunction.view.hand', message: 'no such key' },
			{ type: 'actor', actorIndex: 0, path: 'states.choose.assigns.0.value', message: 'no such key' },
			{ type: 'scene_limit', sceneLimit: 10_000 },
		];
		expect(failures.map(({ type }) => type)).toEqual(['tomaton', 'tomaton', 'actor', 'scene_limit']);
	});
});
