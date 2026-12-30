/** How large a context is while a tomaton proceeds, and the check that it is not too large. */

/** A number and a boolean take the same, however they are written. */
const NUMBER_SIZE = 8;

/** Makes a function that gives the size of a frozen value in CEL's form, in about as many bytes as its JSON has. It remembers that of each object and list, since an assign keeps every one it does not change. */
const makeSizeOf = (): ((value: unknown) => number) => {
	/** Weak, so that a context nothing else holds any more is not kept for its size. */
	const measured = new WeakMap<object, number>();

	const measure = (value: object): number =>
		Array.isArray(value)
			? value.reduce<number>((size, item) => size + sizeOf(item) + 1, 2)
			: Object.entries(value).reduce((size, [field, item]) => size + field.length + 4 + sizeOf(item), 2);

	const sizeOf = (value: unknown): number => {
		if (typeof value === 'string') {
			return value.length + 2;
		}
		if (typeof value !== 'object' || value === null) {
			return NUMBER_SIZE;
		}
		const size = measured.get(value) ?? measure(value);
		measured.set(value, size);
		return size;
	};

	return sizeOf;
};

/** Throws for a context that is too large. */
export type SizeCheck = (ctx: object) => void;

/** Makes the check of one call of `proceed`. Without a limit it measures nothing. */
export const makeSizeCheck = (contextBytes: number | undefined): SizeCheck => {
	if (contextBytes === undefined) {
		return () => {};
	}
	const sizeOf = makeSizeOf();
	return (ctx) => {
		if (sizeOf(ctx) > contextBytes) {
			throw new Error(`the context is larger than ${contextBytes} bytes`);
		}
	};
};
