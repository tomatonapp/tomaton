/**
 * Comparing two objects by their content.
 *
 * CEL defines `==` for all types. This library has none for a type that is
 * registered: it refuses `card == card`, and `card in cards` gives false for an
 * equal card without a word. With this, `==`, `!=` and `in` do what CEL says.
 */
import type { Environment } from '@marcbachmann/cel-js';

/** The fields of an object with their values. The library's own objects are Maps, which read a field only when it is asked for or when all are gone through. */
const entriesOf = (object: object): ReadonlyArray<readonly [unknown, unknown]> => (object instanceof Map ? [...object] : Object.entries(object));

/** Whether two values of CEL have the same content, however deep. CEL calls it, so it is plain. */
const haveSameContent = ({ left, right }: { readonly left: unknown; readonly right: unknown }): boolean => {
	if (left === right) {
		return true;
	}
	if (Array.isArray(left) && Array.isArray(right)) {
		return left.length === right.length && left.every((item, index) => haveSameContent({ left: item, right: right[index] }));
	}
	if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null || Array.isArray(left) || Array.isArray(right)) {
		return false;
	}
	const leftEntries = entriesOf(left);
	const rightValues = new Map(entriesOf(right));
	return leftEntries.length === rightValues.size && leftEntries.every(([field, value]) => rightValues.has(field) && haveSameContent({ left: value, right: rightValues.get(field) }));
};

/** Lets the expressions of `environment` compare two objects of the type `name`, which is registered already. */
export const registerObjectEquality = ({ environment, name }: { readonly environment: Environment; readonly name: string }): void => {
	environment.registerOperator(`${name} == ${name}`, (left: unknown, right: unknown) => haveSameContent({ left, right }));
};
