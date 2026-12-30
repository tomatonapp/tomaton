import { Effect, Schema } from 'effect';

/** A tomaton's own rules or an extractor failed while they ran. `path` says where: a place in the definition, such as `states.start.next` or `extractors.isOver`, or `context` or `input`. The context the caller holds is as it was. */
export class TomatonFailed extends Schema.TaggedError<TomatonFailed>()('TomatonFailed', { path: Schema.String, message: Schema.String }) {}

/** One thing that is wrong in the definition of a tomaton, and where, such as `states.takeOne.assigns[0].value`. */
export const Mistake = Schema.Struct({ path: Schema.String, message: Schema.String });
export type Mistake = typeof Mistake.Type;

/** The definition of a tomaton is not valid, with everything one step of making it found wrong. */
export class InvalidTomaton extends Schema.TaggedError<InvalidTomaton>()('InvalidTomaton', { mistakes: Schema.NonEmptyArray(Mistake) }) {}

/** The one mistake a step stops at, as the failure of it all. */
export const invalidTomatonOf = (mistake: Mistake): InvalidTomaton => new InvalidTomaton({ mistakes: [mistake] });

/** The steps to a place in a definition. */
export type DefinitionPath = ReadonlyArray<string | number>;

/** Writes the steps as text: `['states', 'takeOne', 'assigns', 0]` is `states.takeOne.assigns[0]`. */
export const writeDefinitionPath = (steps: DefinitionPath): string =>
	steps.map((step, index) => (typeof step === 'number' ? `[${step}]` : `${index === 0 ? '' : '.'}${step}`)).join('');

export const failAt = ({ definitionPath, message }: { readonly definitionPath: DefinitionPath; readonly message: string }): Effect.Effect<never, Mistake> => Effect.fail({ path: writeDefinitionPath(definitionPath), message });

/** Makes every check, also after one fails, and fails with all the mistakes they find. */
export const ensureNoMistakes = (checks: ReadonlyArray<Effect.Effect<unknown, Mistake>>): Effect.Effect<void, InvalidTomaton> =>
	Effect.validate(checks, (checking) => checking, { discard: true }).pipe(Effect.mapError((mistakes) => new InvalidTomaton({ mistakes })));
