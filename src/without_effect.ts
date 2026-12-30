/** The four functions for a caller without Effect: each does its work at once, and throws the `InvalidTomaton` or the `TomatonFailed` that its Effect fails with. */
import { Effect } from 'effect';
import { extractEffect } from './extract.ts';
import { proceedEffect } from './proceed.ts';
import { makeTomatonEffect } from './tomaton.ts';
import type { CelObject, CelValue } from './types/cel_schema.ts';
import type { Tomaton, TomatonDefinition } from './types/tomaton_types.ts';
import { validateTomatonEffect } from './validation/validate_tomaton.ts';

/** Gives a definition, which may be any JSON, with its type, and refuses one with something wrong in it. */
export const validateTomaton = (call: Parameters<typeof validateTomatonEffect>[0]): TomatonDefinition => Effect.runSync(validateTomatonEffect(call));

/** Makes a tomaton of a definition that was validated, which is trusted and not checked again. */
export const makeTomaton = (call: Parameters<typeof makeTomatonEffect>[0]): Tomaton => Effect.runSync(makeTomatonEffect(call));

/** Gives the context after one input. The one handed in stays as it was, also when it throws. Nothing stops it from outside, so states without an end run for ever unless `limits.states` is given. */
export const proceed = (call: Parameters<typeof proceedEffect>[0]): CelObject => Effect.runSync(proceedEffect(call));

/** Gives the value of each named extractor under its name, and changes nothing. */
export const extract = <const Name extends string>(call: Parameters<typeof extractEffect<Name>>[0]): { readonly [Extracted in Name]: CelValue } => Effect.runSync(extractEffect(call));
