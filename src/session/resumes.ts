/**
 * What it is for a class of `session/` to be stored and resumed: a
 * `stored` getter gives one plain JSON value, and a static `resume` makes
 * the class again from it, with whatever cannot be stored beside it, and
 * applies nothing again.
 *
 * A line such as `AgentActor satisfies Resumes<StoredAgentActor, { readonly
 * agent: ValidAgent }>` under a class makes the compiler refuse one whose
 * `resume` does not take what its `stored` gives. It cannot say that
 * resuming gives back the same session: the tests of each class say that.
 */
import type { Effect } from 'effect';

/** Something that gives what is stored of it. */
export interface HasStored<Stored> {
	readonly stored: Stored;
}

/**
 * The static side of a class that is stored and resumed: `resume` takes
 * what `stored` gives, with `Given` beside it, and gives back something
 * whose `stored` is of the same type, at once or as an Effect. It is a
 * property that holds a function, not a method: TypeScript compares the
 * parameters of a method loosely, and would let through a `resume` that
 * needs more than `stored` gives.
 */
export interface Resumes<Stored, Given> {
	readonly resume: (given: Given & HasStored<Stored>) => HasStored<Stored> | Effect.Effect<HasStored<Stored>, unknown>;
}
