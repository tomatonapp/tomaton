/**
 * A session in memory: how it stands for each actor, what the actors send,
 * and its record.
 *
 * It is three classes, the runner, the sequencer that holds it and the agent
 * actor, with the recorder beside them. Only one thing watches a store: the
 * recorder watches the sequencer's progress. Who takes part and when a
 * scene is performed are whoever keeps the session's. The classes read and check
 * nothing an author wrote: the tomaton and the agents are read first (`readTomaton`,
 * `readAgent`).
 *
 * In reading order:
 *
 *   resumes.ts           what it is for a class to be stored and resumed
 *   tomaton_runner.ts    `TomatonRunner`: the session alone
 *   session_progress.ts  how a session proceeds, as the sequencer says it
 *   action_sequencer.ts  `ActionSequencer`: each actor's state, the actions submitted, and the scene
 *   agent_actor.ts       `AgentActor`: an agent as an actor
 *   seeds.ts             every seed of a session
 *   session_record.ts    the record of a session, and `SessionRecorder`
 *   shown_session.ts  a record as one viewer may play it back
 */
export { DEFAULT_SCENE_LIMIT, ActionSequencer, ACTION_SEQUENCER_REFUSALS, ActionSequencerRefused, StoredActionSequencer, type SubmittedActions } from './action_sequencer.ts';
export { TomatonRunner, type ActorAction } from './tomaton_runner.ts';
export type { End, Failed, SessionFailure, Progress, ProgressStore, Start, Scene } from './session_progress.ts';
export {
	type SessionRecord,
	SessionRecorder,
	type SessionViews,
	type AppliedAction,
	type RecordLine,
	type StartLine,
	StoredRecorder,
	type SceneLine,
	keptViewsOf,
	actorActionsOf,
	secretLineOf,
	toJsonLines,
} from './session_record.ts';
export { AgentActor, ActorFailed, StoredAgentActor } from './agent_actor.ts';
export type { HasStored, Resumes } from './resumes.ts';
export { independentSeedsOf, rootSeedCountOf, rootSeedsOf, SEEDS_REFUSALS, Seeds, SeedsRefused, seedsOf } from './seeds.ts';
export {
	checkIsActorOrAudience,
	RECORD_REFUSALS,
	RecordRefused,
	requireActorCount,
	type ShownSession,
	type ShownViews,
	shownEndingOf,
	shownSessionOf,
	shownViewsOf,
} from './shown_session.ts';
