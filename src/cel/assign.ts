/** What an assign does to the context, which CEL cannot do itself: it only reads. */
import { produce } from 'immer';

type Key = string | number;
type Container = Record<Key, unknown>;

/** A segment as JavaScript's key: a field by its name, and an index, which CEL has as a `bigint`, as a number. */
const keyOf = (segment: unknown): Key => (typeof segment === 'string' ? segment : Number(segment));

/** Fails on an index that has no item in its list, so that a write never makes a list longer. */
const checkIndex = ({ container, key }: { readonly container: Container; readonly key: Key }): void => {
	if (typeof key === 'number' && Array.isArray(container) && (key < 0 || key >= container.length)) {
		throw new Error(`the index ${key} is outside a list of ${container.length}`);
	}
};

/**
 * Gives a copy of `container`, in CEL's form, with `value` at the place that
 * `segments` lead to, one at least: the name of each field, and each index. It
 * is frozen, and shares with `container` what is not on the way there. Plain,
 * and throws on an index outside its list. That each field is there was found
 * when the definition was validated.
 */
export const withValueAt = ({ container, segments, value }: { readonly container: object; readonly segments: ReadonlyArray<unknown>; readonly value: unknown }): object =>
	produce(container, (draft) => {
		const keys = segments.map(keyOf);
		let pointer = draft as Container;
		for (const [position, key] of keys.entries()) {
			checkIndex({ container: pointer, key });
			if (position === keys.length - 1) {
				pointer[key] = value;
			} else {
				pointer = pointer[key] as Container;
			}
		}
	});
