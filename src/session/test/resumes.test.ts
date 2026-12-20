/** What it is for a class to be stored and resumed: a check made by the compiler, which these classes pass or fail. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import type { Resumes } from '../resumes.ts';

interface Stored {
	readonly count: number;
}

class Counter {
	readonly #count: number;
	private constructor(count: number) {
		this.#count = count;
	}
	get stored(): Stored {
		return { count: this.#count };
	}
	static resume({ stored }: { readonly name: string; readonly stored: Stored }): Counter {
		return new Counter(stored.count);
	}
}

class EffectCounter {
	get stored(): Stored {
		return { count: 0 };
	}
	static resume(_: { readonly stored: Stored }) {
		return Effect.succeed(new EffectCounter());
	}
}

class WithoutStored {
	static resume(_: { readonly stored: Stored }): WithoutStored {
		return new WithoutStored();
	}
}

class WithoutResume {
	get stored(): Stored {
		return { count: 0 };
	}
}

class StoresSomethingElse {
	get stored(): { readonly name: string } {
		return { name: '' };
	}
	static resume(_: { readonly stored: Stored }): StoresSomethingElse {
		return new StoresSomethingElse();
	}
}

class NeedsMoreThanStored {
	get stored(): Stored {
		return { count: 0 };
	}
	static resume(_: { readonly stored: Stored & { readonly extra: number } }): NeedsMoreThanStored {
		return new NeedsMoreThanStored();
	}
}

describe('Resumes', () => {
	it('is satisfied by a class whose `resume` takes what its `stored` gives, at once or as an Effect, with a private constructor', () => {
		Counter satisfies Resumes<Stored, { readonly name: string }>;
		EffectCounter satisfies Resumes<Stored, {}>;
		expect(Counter.resume({ name: 'a', stored: { count: 3 } }).stored).toEqual({ count: 3 });
	});

	it('is not satisfied by a class without a `stored` getter, without `resume`, with a getter of another type, or with a `resume` that needs more', () => {
		// @ts-expect-error: no `stored` getter.
		WithoutStored satisfies Resumes<Stored, {}>;
		// @ts-expect-error: no `resume`.
		WithoutResume satisfies Resumes<Stored, {}>;
		// @ts-expect-error: `stored` gives something `resume` does not take.
		StoresSomethingElse satisfies Resumes<Stored, {}>;
		// @ts-expect-error: `resume` needs a field `stored` does not give.
		NeedsMoreThanStored satisfies Resumes<Stored, {}>;
		expect(true).toBe(true);
	});
});
