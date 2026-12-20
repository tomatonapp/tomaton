/**
 * The record of a session: enough to play it back, scene by scene, without
 * running the tomaton again, and the recorder that puts it together.
 *
 * A record holds every actor's views, so it says together what no single
 * actor may know: it stays on the server like a session state. It holds no
 * seed while its session goes on, since a seed gives away every draw still
 * to come.
 */
import { Schema } from 'effect';
import type { ViewRecorder, ViewsTaken } from '../engine/views_taken.ts';
import type { ActorAction } from './tomaton_runner.ts';
import type { End, Failed, Progress, ProgressStore, Scene } from './session_progress.ts';
import type { Resumes } from './resumes.ts';
import type { Seeds } from './seeds.ts';

/** What everyone was shown by one advance of the tomaton, as a record keeps it. A view is in it only when it differs from the one before it, so none when theirs did not change. */
export interface SessionViews {
	/** For each actor, in actor order, the views that actor was shown. An actor may be shown their own only. */
	readonly views: ReadonlyArray<ReadonlyArray<unknown>>;
	/** The views the audience was shown. Anyone may be shown them. */
	readonly audienceViews: ReadonlyArray<unknown>;
}

/** The `start` line: the session has started, with what everyone is shown before the first scene, one view each. */
export interface StartLine extends SessionViews {
	readonly type: 'start';
}

/** An action the tomaton applied, as a `scene` line holds it: with the actor who sent it, and the views it showed everyone. */
export interface AppliedAction extends ActorAction, SessionViews {}

/** A `scene` line: a scene was performed, with the actions the tomaton applied in it, in the order it applied them, each with the views it showed everyone. */
export interface SceneLine extends Omit<Scene, 'actions'> {
	readonly actions: ReadonlyArray<AppliedAction>;
}

/** One line of a record: one thing that happened in the session, with the views it showed, or, once it is over, its `secret`. */
export type RecordLine = ({ readonly type: 'secret' } & Seeds) | StartLine | SceneLine | End | Failed;

/**
 * A session as it went: its lines, in the order things happened, so a reader
 * goes from the top and can stop anywhere. First `start`, then a `scene` for
 * each scene performed, and `end`, or `failed` for a session that failed; and
 * last, once the session is over, `secret`. A session still going on has none
 * of the last three.
 */
export type SessionRecord = ReadonlyArray<RecordLine>;

/** Every action the tomaton applied in a recorded session, each with the actor who sent it, in the order they were applied. Nothing else keeps them, and with the session's seed they give the same session again through the engine alone. */
export const actorActionsOf = (record: SessionRecord): ReadonlyArray<ActorAction> =>
	record.flatMap((line) => (line.type === 'scene' ? line.actions.map(({ actorIndex, action }): ActorAction => ({ actorIndex, action })) : []));

/** The last line of the record of a session that is over: every seed of the session, which nobody may be shown, not after the session either. Whoever keeps the session adds it after the `end` line, or the `failed` line, and never before the session is over. */
export const secretLineOf = (seeds: Seeds): RecordLine => ({ type: 'secret', ...seeds });

/** A record as JSON Lines: each line as JSON on a line of its own, in order. */
export const toJsonLines = (record: SessionRecord): string => record.map((line) => `${JSON.stringify(line)}\n`).join('');

/** What is stored of a recorder, as plain JSON: the last view it kept for each viewer, which the next views are compared with. They are every actor's views, so like a session state they stay on the server. */
export const StoredRecorder = Schema.Struct({
	/** The last view kept for each actor, in actor order. */
	lastViews: Schema.Array(Schema.Unknown),
	/** The last view kept for the audience. */
	lastAudienceView: Schema.Unknown,
});
export type StoredRecorder = typeof StoredRecorder.Type;

/** The last view kept for each viewer: each actor's, in actor order, and the audience's; `undefined` for one who was kept none yet. */
interface LastViews {
	readonly views: ReadonlyArray<unknown>;
	readonly audienceView: unknown;
}

/** Whether two views are the same: they are compared as JSON. A view is built field by field in the order its type declares, so two equal views have the same JSON, also after a trip through storage. */
const isSameView = ({ view, last }: { readonly view: unknown; readonly last: unknown }): boolean => JSON.stringify(view) === JSON.stringify(last);

/** Of the views of one viewer, in order, those that differ from the one kept before each; and the last view kept, after them. */
const keptViewsOfViewer = ({ views, last }: { readonly views: ReadonlyArray<unknown>; readonly last: unknown }): { readonly kept: ReadonlyArray<unknown>; readonly last: unknown } => {
	const kept: Array<unknown> = [];
	let lastKept = last;
	for (const view of views) {
		if (!isSameView({ view, last: lastKept })) {
			kept.push(view);
			lastKept = view;
		}
	}
	return { kept, last: lastKept };
};

/** The actor indices of the views one advance took. */
const actorIndicesOf = (viewsTaken: ReadonlyArray<ViewsTaken>): ReadonlyArray<number> => Array.from({ length: viewsTaken[0]?.views.length ?? 0 }, (_, index) => index);

/** What a record keeps of the views one advance took: for each actor and for the audience, each view that differs from the last kept for them, and the last view kept for each after that. */
export const keptViewsOf = ({ viewsTaken, lastViews }: { readonly viewsTaken: ReadonlyArray<ViewsTaken>; readonly lastViews: LastViews }): { readonly sessionViews: SessionViews; readonly lastViews: LastViews } => {
	const actors = actorIndicesOf(viewsTaken).map((actorIndex) => keptViewsOfViewer({ views: viewsTaken.map((taken) => taken.views[actorIndex]), last: lastViews.views[actorIndex] }));
	const audience = keptViewsOfViewer({ views: viewsTaken.map((taken) => taken.audienceView), last: lastViews.audienceView });
	return {
		sessionViews: { views: actors.map((actor) => actor.kept), audienceViews: audience.kept },
		lastViews: { views: actors.map((actor) => actor.last), audienceView: audience.last },
	};
};

/** Takes the first `count` of `waiting`, the views kept of advances not yet in a line, failing loudly when there are not exactly that many: the engine hands over the views of the advances the sequencer says, so the two always count the same. */
const takeWaitingViews = ({ waiting, count, saying }: { readonly waiting: Array<SessionViews>; readonly count: number; readonly saying: string }): ReadonlyArray<SessionViews> => {
	if (waiting.length !== count) {
		throw new Error(`the recorder holds the views of ${waiting.length} runs of the tomaton, and the sequencer says ${saying}, which took the views of ${count}`);
	}
	return waiting.splice(0, count);
};

/** The line of one thing the sequencer said, with the views it showed put in, taken from `waiting`. */
const lineOf = ({ progress, waiting }: { readonly progress: Progress; readonly waiting: Array<SessionViews> }): RecordLine => {
	switch (progress.type) {
		case 'start': {
			const [sessionViews] = takeWaitingViews({ waiting, count: 1, saying: 'the start' });
			const line: StartLine = { type: 'start', ...(sessionViews as SessionViews) };
			return line;
		}
		case 'scene': {
			const sessionViews = takeWaitingViews({ waiting, count: progress.actions.length, saying: `scene ${progress.scene}` });
			const line: SceneLine = { type: 'scene', scene: progress.scene, actions: progress.actions.map((actorAction, index): AppliedAction => ({ ...actorAction, ...(sessionViews[index] as SessionViews) })) };
			return line;
		}
		case 'end':
		case 'failed':
			takeWaitingViews({ waiting, count: 0, saying: `the session ${progress.type === 'end' ? 'ended' : 'failed'}` });
			return progress;
	}
};

/** What a recorder is made from. */
interface Held {
	readonly lines: ReadonlyArray<RecordLine>;
	readonly lastViews: LastViews;
}

/**
 * Puts the record of one session together from two sources: the views the
 * engine hands it, as its `ViewRecorder`, and what the sequencer says in its
 * `progressStore`, which it watches. It knows no sequencer and no session.
 */
export class SessionRecorder implements ViewRecorder {
	readonly #lines: Array<RecordLine>;
	/** The last view kept for each viewer: what the next views are compared with. */
	#lastViews: LastViews;
	/** The views kept of each advance the engine handed over, in order, waiting for the line the sequencer says them in. */
	readonly #waiting: Array<SessionViews> = [];

	private constructor({ lines, lastViews }: Held) {
		this.#lines = [...lines];
		this.#lastViews = lastViews;
	}

	/**
	 * A recorder of a session about to be opened. Make it before the session is
	 * opened: the engine hands it the views of the start. It is given no
	 * seed, and its record never holds one.
	 */
	static open(): SessionRecorder {
		return new SessionRecorder({ lines: [], lastViews: { views: [], audienceView: undefined } });
	}

	/** The recorder that was stored as `stored`, of a session that has just been resumed: it compares the views from where it was, and its record is only what happens from then on, since the lines before were kept when the session was stored. */
	static resume({ stored }: { readonly stored: StoredRecorder }): SessionRecorder {
		return new SessionRecorder({ lines: [], lastViews: { views: stored.lastViews, audienceView: stored.lastAudienceView } });
	}

	/** What is stored of the recorder, for resuming it. A recorder is stored between scenes, when no views wait for their line. It must stay on the server, as a session state must. */
	get stored(): StoredRecorder {
		return { lastViews: [...this.#lastViews.views], lastAudienceView: this.#lastViews.audienceView };
	}

	/** Keeps of the views one advance of the tomaton took those that differ from the last kept for each viewer, until the sequencer says what the advance was. The engine calls it, once for each advance that ended well. */
	recordViews(viewsTaken: ReadonlyArray<ViewsTaken>): void {
		const kept = keptViewsOf({ viewsTaken, lastViews: this.#lastViews });
		this.#lastViews = kept.lastViews;
		this.#waiting.push(kept.sessionViews);
	}

	/** Watches the sequencer's store of how the session proceeds: what it holds now (the `start` of a session just opened, nothing for one that was resumed) and each thing it is given from then on is added as a line, with the views it showed. */
	watch(progressStore: ProgressStore): void {
		this.#addLine(progressStore.value);
		progressStore.subscribe((happened) => this.#addLine(happened));
	}

	/** Adds the line of what the sequencer said, when it said something. */
	#addLine(progress: Progress | undefined): void {
		if (progress !== undefined) {
			this.#lines.push(lineOf({ progress, waiting: this.#waiting }));
		}
	}

	/** The session as recorded so far. */
	get record(): SessionRecord {
		return [...this.#lines];
	}
}

SessionRecorder satisfies Resumes<StoredRecorder, Record<never, never>>;
