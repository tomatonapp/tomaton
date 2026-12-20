/**
 * The tomaton format: tomatons described as data, and the engine that
 * runs them. It is plain TypeScript with no dependency on Cloudflare,
 * storage or HTTP.
 *
 * The folders depend one way only:
 *
 *   definitions  <-  types  <-  cel  <-  validator  <-  engine  <-  agent  <-  session  <-  cli
 *
 * `cli/` is the only folder whose files import from Node's own modules, and
 * nothing in this entry reaches it. It has no `index.ts`: no folder comes
 * after it to import from it, and both its files are programs, which run as
 * soon as they are imported.
 *
 * Reading order:
 *
 *   ../test/odd-word.json               a whole tomaton written by hand, which the validator's tests change
 *   ../test/odd-word.agent.json         an agent for it
 *
 *   definitions/index.ts                the format: the shape of a tomaton, which file holds each section, and the limits
 *   definitions/shared.ts               a name, a CEL expression, and how a key is described
 *   definitions/cel_schema.ts           how a data type is declared, and `$defs`
 *   definitions/actors.ts               `actors`
 *   definitions/actions.ts              `actionSchema` and `initialAction`: the one action of a tomaton
 *   definitions/state.ts                what a state is made of: its `type`, `assigns`, `next`, and the transient form
 *   definitions/init_function.ts        `initFunction`: the states that run once, when a session starts
 *   definitions/main_function.ts        `mainFunction`: context, states that wait or end, view, info, result
 *   definitions/system.ts               the variables and functions the system provides
 *   definitions/agent.ts                the format of an agent, and what the system provides to one
 *
 *   invalid_reason.ts                   why a tomaton is invalid: `InvalidTomaton`, and `invalid`, which stops the check
 *   names.ts                            which names an author may use
 *
 *   types/type.ts                       a type as CEL knows it
 *   types/parser.ts                     one type declaration to a type: `$ref`, self-containing types, nesting
 *   types/tomaton_types.ts                 all of a tomaton's declarations: context, view, info, action
 *   types/value_schema.ts               the Effect schema built from one of the tomaton's own declarations
 *
 *   cel/cel.ts                          `Cel`, `CelDefinition` and `CompiledExpression`: compiling an expression for one place, and running it
 *   cel/place.ts                        reading an assign's path as a place
 *   cel/convert.ts                      values in CEL's form: from JSON and back, compared, measured, written into a copy
 *   cel/random.ts                       the seeded generator behind `shuffle` and `random`
 *   cel/builtins.ts                     what `shuffle`, `random` and `sum` do when they are run
 *   cel/error.ts                        `CelError`
 *
 *   validator/index.ts                  `readTomaton` and `validateTomaton`: the steps, in order
 *   validator/valid_tomaton.ts             `ValidTomaton`: a checked tomaton with its types, its CEL definitions and its value schemas
 *   validator/rules/index.ts            everything checked against the tomaton's types, in order
 *   validator/rules/expressions.ts      an expression compiles in its CEL definition and produces the type its place needs
 *   validator/rules/initial_context.ts  `initialContext`
 *   validator/rules/initial_action.ts   `initialAction`
 *   validator/rules/assigns.ts          a path is a place, and the value fits it; only the value may call `shuffle` and `random`
 *   validator/rules/states.ts           the states of the init function and of the main function
 *   validator/rules/view.ts             the view against `viewSchema`, and the info against `infoSchema`
 *   validator/rules/result.ts           the result: one whole number for each actor
 *   validator/stored_size.ts            how much room a value takes where it is stored
 *
 *   engine/index.ts                     `startSession`, `sendAction`, `viewOf`, `infoOf`: the whole of running a tomaton
 *   engine/failure.ts                   the two ways to fail: `Refused` and `TomatonFailed`
 *   engine/session_state.ts             `SessionState`, and the check of the context when the tomaton stops
 *   engine/expressions.ts               running one expression in the CEL definition it was checked in
 *   engine/assigns.ts                   doing assigns: the value, the place, the write into a copy
 *   engine/fields_by_expression.ts      a struct worked out field by field: the view, or the info
 *   engine/view.ts                      what one actor is shown
 *   engine/info.ts                      what one actor chooses its action from
 *   engine/views_taken.ts               `ViewsTaken` and `ViewRecorder`: the views taken while a tomaton runs, and whom they are handed
 *   engine/show_view.ts                 `showView`: where a state says everyone's view is taken, and how often at most
 *   engine/states.ts                    going from state to state: the init function, and the main function until the tomaton stops
 *   engine/active_actors.ts             who is active: the `activeActors` of the state that waits
 *   engine/tomaton_action.ts               `TomatonAction`: the action as it is sent, read as the tomaton's `actionSchema`
 *   engine/is_active.ts                 whether one actor is active now
 *   engine/result.ts                    the result, when the tomaton stops in a final state
 *
 *   agent/index.ts                      `readAgent` and `chooseAgentAction`: the whole of an agent, with the order to read its files in
 *   session/index.ts                    `TomatonRunner`, `ActionSequencer`, `AgentActor` and `SessionRecorder`: a session, its actors' actions and its record, with the order to read its files in
 *
 *   spec/generate.ts                    the JSON Schema files in ../spec, generated from the definitions
 *
 *   cli/validate.ts                     `tomaton-validate <file.json>...` (`npm run validate` in a clone)
 *   cli/write_spec.ts                   `tomaton-spec` (`npm run spec` in a clone)
 *
 *   test/pick_up.ts                     the entry `@tomatonapp/tomaton/test`: Pick Up, its agent and a session proceeded in memory, for the tests of other packages
 */
export { Definition } from './definitions/index.ts';
export { AgentDefinition } from './definitions/agent.ts';
export { InvalidTomaton, InvalidReason, reasonsOf } from './invalid_reason.ts';
export { readTomaton, validateTomaton } from './validator/index.ts';
export type { ValidTomaton } from './validator/valid_tomaton.ts';
export {
	TomatonFailed,
	REFUSAL_REASONS,
	Refused,
	type RefusalReason,
	type TomatonAction,
	SessionState,
	type Stopped,
	type ViewRecorder,
	type ViewsTaken,
	AUDIENCE,
	infoOf,
	sendAction,
	startSession,
	viewOf,
} from './engine/index.ts';
export { InvalidAgent, type AgentAction, AgentFailed, type ActorState, type ValidAgent, chooseAgentAction, readAgent } from './agent/index.ts';
export {
	DEFAULT_SCENE_LIMIT,
	type HasStored,
	type Resumes,
	StoredActionSequencer,
	StoredAgentActor,
	ActionSequencer,
	TomatonRunner,
	type SessionRecord,
	SessionRecorder,
	ACTION_SEQUENCER_REFUSALS,
	ActionSequencerRefused,
	AgentActor,
	type ActorAction,
	actorActionsOf,
	secretLineOf,
	independentSeedsOf,
	rootSeedCountOf,
	rootSeedsOf,
	SEEDS_REFUSALS,
	Seeds,
	SeedsRefused,
	seedsOf,
	type Failed,
	type SessionFailure,
	type Progress,
	type ProgressStore,
	type RecordLine,
	ActorFailed,
	type SubmittedActions,
	toJsonLines,
	RECORD_REFUSALS,
	RecordRefused,
	type SessionViews,
	type AppliedAction,
	type StartLine,
	StoredRecorder,
	type SceneLine,
	keptViewsOf,
	type ShownSession,
	type ShownViews,
	shownEndingOf,
	shownSessionOf,
	shownViewsOf,
	checkIsActorOrAudience,
	requireActorCount,
} from './session/index.ts';
