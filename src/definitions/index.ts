/**
 * The shape of a tomaton definition, as an author writes it.
 *
 * This directory is where the format is written down, one file per section
 * of a tomaton. The JSON Schema files in `spec/` are generated from it (see
 * `spec/generate.ts`), descriptions included, so what an author reads and
 * what the validator accepts cannot drift apart.
 *
 * Not everything is said here. Rules that need more than the shape of one
 * value are in `validator/`, which can explain them: what an expression may
 * read, where `shuffle` and `random` may be called, and so on.
 */
import { Schema } from 'effect';
import { actionSchema, initialAction } from './actions.ts';
import { initFunction } from './init_function.ts';
import { mainFunction } from './main_function.ts';
import { actors } from './actors.ts';
import { required } from './shared.ts';
import type { Assigns, Next } from './state.ts';
import { $defs } from './cel_schema.ts';

export { InitStateForms } from './init_function.ts';
export { MainStateForms } from './main_function.ts';
export { MAX_ACTORS } from './actors.ts';
export { MAX_EXPRESSION_LENGTH, NAME_PATTERN } from './shared.ts';
export { BUILT_IN_FUNCTIONS, SYSTEM_VARIABLES } from './system.ts';
export { LIMITS, CelSchema, TypeForms } from './cel_schema.ts';

/**
 * The version of the format these definitions describe. A tomaton says which
 * version it is written in, so that when the format changes, a tomaton written
 * for an older one is recognised as such and not misread as a broken tomaton
 * of the new one. Raise it when a change makes tomatons that were valid invalid.
 */
export const SCHEMA_VERSION = 1;

/** The most a tomaton definition may take where it is stored: 1 MB, as JSON without whitespace. A row of the database that holds it takes 2 MB. */
export const MAX_TOMATON_BYTES = 1_048_576;

/** The most a tomaton's context may take, at the start and after every write: 512 KB, as JSON without whitespace. */
export const MAX_CONTEXT_BYTES = 524_288;

/**
 * The most a context may take while a tomaton is running, between two stops:
 * 1 MB. It is checked each time a state has done its assigns, so a tomaton that
 * keeps growing its data is stopped with a reason and not by running out of
 * memory. When the tomaton stops, the lower `MAX_CONTEXT_BYTES` applies.
 */
export const MAX_RUNNING_CONTEXT_BYTES = 1_048_576;

/**
 * How many transitions one action, or the start of a tomaton (its init function
 * counted with the rest), may take before the tomaton is stopped as probably
 * looping without end: one for each state entered.
 */
export const MAX_TRANSITIONS_TAKEN = 10_000;

/**
 * How many times the view may be taken from one stop of the tomaton to the
 * next: where `showView` is true, and where the tomaton stops. One more fails
 * the tomaton.
 */
export const MAX_VIEWS_PER_STOP = 10;

export const Definition = Schema.Struct({
	schemaVersion: required({
		schema: Schema.Literal(SCHEMA_VERSION),
		description: `The version of this format the tomaton is written in. It must be ${SCHEMA_VERSION}, the only version there is. It is not the version of the tomaton itself: the site numbers those when an app is published.`,
	}),
	actors,
	$defs,
	actionSchema,
	initialAction,
	initFunction,
	mainFunction,
}).annotate({
	title: 'Tomaton definition',
	description:
		'The JSON an author writes to define a tomaton: its actors, its one action, an init function that runs when a session starts, and a main function holding its data, its states, its view, what an actor chooses its action from and its result. Every string marked CEL is an expression in the Common Expression Language. This schema checks the shape of the JSON; `x-tomaton` at the end lists what the system provides to expressions and the rules a shape check cannot express. Next to this file, `type.schema.json` describes how a data type is declared. A tool that checks a tomaton against this schema must be given `type.schema.json` as well.',
});

export type Definition = typeof Definition.Type;
export type AssignDefinition = (typeof Assigns.Type)[number];
export type TransitionDefinition = (typeof Next.Type)[number];
