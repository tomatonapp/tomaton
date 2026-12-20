import { Effect } from 'effect';
import oddWordJson from './odd-word.json';
import { type InvalidReason, validateTomaton } from '../src/index.ts';

/** A tomaton that a test edits freely, including into shapes the format forbids. That is why it is untyped. */
export type Draft = any;

/** A fresh copy of the valid tomaton in `odd-word.json`. */
export const oddWord = (): Draft => structuredClone(oddWordJson);

/** Applies `change` to a copy of Odd Word and returns the tomaton. */
export const changed = (change: (tomaton: Draft) => void): Draft => {
	const tomaton = oddWord();
	change(tomaton);
	return tomaton;
};

/** Why a tomaton is invalid; nothing when it is valid. The check stops at the first error, so this is one reason, or all that one schema found. */
export const reasonsOf = (tomaton: unknown): ReadonlyArray<InvalidReason> =>
	Effect.runSync(validateTomaton(tomaton).pipe(Effect.match({ onSuccess: () => [], onFailure: (invalid) => invalid.reasons })));

/** The reasons of a tomaton, one `path: message` line each. */
export const reasonLines = (tomaton: unknown): ReadonlyArray<string> => reasonsOf(tomaton).map((reason) => `${reason.path}: ${reason.message}`);

/** A change to Odd Word, and the reasons it must cause. */
export type Case = readonly [label: string, change: (tomaton: Draft) => void, expected: ReadonlyArray<string>];

export const mainStates = (tomaton: Draft): Draft => tomaton.mainFunction.states;
export const initStates = (tomaton: Draft): Draft => tomaton.initFunction.states;
