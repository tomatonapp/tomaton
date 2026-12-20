/**
 * A recorded session as one actor, or the audience, may play it back:
 * what is cut from a record so that it can be handed to them as it is.
 *
 * Only that one's views are in it: no seed, no other actor's view, and no
 * action, not even their own, because an action can say what the views hide
 * (a vote in Odd Word says whom it named before the reveal). What a tomaton
 * shows of an action is in the views after it.
 */
import { Effect, Schema } from 'effect';
import { AUDIENCE } from '../engine/view.ts';
import type { End, Failed } from './session_progress.ts';
import type { SessionRecord, SessionViews, AppliedAction, RecordLine, StartLine, SceneLine } from './session_record.ts';

/** Why a record cannot be shown as was asked. */
export const RECORD_REFUSALS = [
	/** The record has no `start` line, which every record starts with: it is not a whole record. */
	'no_start',
	/** The record was to be shown as an actor it does not have. */
	'not_an_actor',
] as const;

export class RecordRefused extends Schema.TaggedError<RecordRefused>()('RecordRefused', { reason: Schema.Literals(RECORD_REFUSALS), message: Schema.String }) {}

const refuse = ({ reason, message }: { readonly reason: (typeof RECORD_REFUSALS)[number]; readonly message: string }) => Effect.fail(new RecordRefused({ reason, message }));

/** One entry of a shown session: the views of the start, or of one action the tomaton applied, and in which scene. */
export interface ShownViews {
	/** The scene the views are of: the one the action was applied in, counted from 1, or 0 for the view the session started with. */
	readonly scene: number;
	/** The views shown, in order: one for the start; one or several for an action. */
	readonly views: ReadonlyArray<unknown>;
}

/** A recorded session as one actor, or the audience, may play it back. */
export interface ShownSession {
	/** Whose views these are: the index of an actor, or `AUDIENCE` (-1) for someone who is not taking part. */
	readonly actorIndex: number;
	/** The views, in the order the session went: the start's, then those of each action the tomaton applied that showed this one a view. */
	readonly views: ReadonlyArray<ShownViews>;
	/** How the session ended, one whole number for each actor. Not there when the record has no `end`. */
	readonly result?: ReadonlyArray<number>;
	/** That the session failed, which ended it without a result, and the scene it stopped in, counted from 1. Not there when the record has no `failed`. Why it failed is not given: it names places in the tomaton's and the agents' JSON. */
	readonly failed?: { readonly scene: number };
}

/** The number of actors of a recorded session, from its `start` line, which shows each actor one view. Fails when there is none. */
export const requireActorCount = (record: SessionRecord) => {
	const line = record.find((candidate): candidate is StartLine => candidate.type === 'start');
	return line === undefined ? refuse({ reason: 'no_start', message: 'the record has no "start" line: every record starts with one' }) : Effect.succeed(line.views.length);
};

/** Checks that `actorIndex` is an actor of a session of `actorCount` actors, or `AUDIENCE`. */
export const checkIsActorOrAudience = ({ actorCount, actorIndex }: { readonly actorCount: number; readonly actorIndex: number }) =>
	actorIndex === AUDIENCE || (Number.isInteger(actorIndex) && actorIndex >= 0 && actorIndex < actorCount)
		? Effect.void
		: refuse({ reason: 'not_an_actor', message: `there is no actor ${actorIndex} in a session of ${actorCount}; the audience asks with ${AUDIENCE}` });

/** What one actor, or the audience, was shown of what everyone was shown: their own views, or the audience's. */
const viewsSeenBy = ({ sessionViews, actorIndex }: { readonly sessionViews: SessionViews; readonly actorIndex: number }): ReadonlyArray<unknown> =>
	actorIndex === AUDIENCE ? sessionViews.audienceViews : (sessionViews.views[actorIndex] ?? []);

/** The view a session started with, as one actor or the audience is shown it, of scene 0: from the `start` line. */
const startingViewsOf = ({ start, actorIndex }: { readonly start: StartLine; readonly actorIndex: number }): ReadonlyArray<ShownViews> => [{ scene: 0, views: viewsSeenBy({ sessionViews: start, actorIndex }) }];

/** The views one action of a scene that was performed showed one actor or the audience. None when it showed them nothing, their own action included. */
const viewsOfAppliedAction = ({ scene, appliedAction, actorIndex }: { readonly scene: number; readonly appliedAction: AppliedAction; readonly actorIndex: number }): ReadonlyArray<ShownViews> => {
	const seen = viewsSeenBy({ sessionViews: appliedAction, actorIndex });
	return seen.length === 0 ? [] : [{ scene, views: seen }];
};

/** The views each action of a scene that was performed showed one actor or the audience. */
const viewsOfScene = ({ scene, actorIndex }: { readonly scene: SceneLine; readonly actorIndex: number }): ReadonlyArray<ShownViews> =>
	scene.actions.flatMap((appliedAction) => viewsOfAppliedAction({ scene: scene.scene, appliedAction, actorIndex }));

/** The entries one line of a record gives one actor or the audience: the start's view, the views of a scene's actions, and nothing for any other line. */
const viewsOfLine = ({ line, actorIndex }: { readonly line: RecordLine; readonly actorIndex: number }): ReadonlyArray<ShownViews> => {
	switch (line.type) {
		case 'start':
			return startingViewsOf({ start: line, actorIndex });
		case 'scene':
			return viewsOfScene({ scene: line, actorIndex });
		default:
			return [];
	}
};

/**
 * The entries of `record` that one actor, or the audience
 * (`AUDIENCE`), is shown, in order. `record` is any lines of a record, the
 * whole of it or the lines one action added, so a room can tell an actor
 * what is new without reading the record again. Whether `actorIndex` is an
 * actor of the session is not checked: an index the session does not have is
 * shown no view.
 */
export const shownViewsOf = ({ record, actorIndex }: { readonly record: SessionRecord; readonly actorIndex: number }): ReadonlyArray<ShownViews> =>
	record.flatMap((line) => viewsOfLine({ line, actorIndex }));

/** How the session ended, when the record has its `end`. */
const resultOf = (record: SessionRecord): Pick<ShownSession, 'result'> => {
	const end = record.find((line): line is End => line.type === 'end');
	return end === undefined ? {} : { result: end.result };
};

/** That the session failed, and the scene it stopped in, when the record has its `failed`: why is not given. */
const failedOf = (record: SessionRecord): Pick<ShownSession, 'failed'> => {
	const failed = record.find((line): line is Failed => line.type === 'failed');
	return failed === undefined ? {} : { failed: { scene: failed.scene } };
};

/** How the session ended, as anyone may be told it, from `record`, any lines of a record: `result` once they hold the `end`, `failed` (the scene it stopped in, and not why) once they hold the `failed`, and neither before. */
export const shownEndingOf = (record: SessionRecord): Pick<ShownSession, 'result' | 'failed'> => ({ ...resultOf(record), ...failedOf(record) });

/** A recorded session as `actorIndex` may play it back: an actor's index for that actor's own views, or `AUDIENCE` (-1) for what someone who is not taking part is shown. Refuses an index the session does not have, and a record without its `start` line. */
export const shownSessionOf = Effect.fn('shownSessionOf')(function* ({ record, actorIndex }: { readonly record: SessionRecord; readonly actorIndex: number }) {
	const actorCount = yield* requireActorCount(record);
	yield* checkIsActorOrAudience({ actorCount, actorIndex });
	const shown: ShownSession = { actorIndex, views: shownViewsOf({ record, actorIndex }), ...shownEndingOf(record) };
	return shown;
});
