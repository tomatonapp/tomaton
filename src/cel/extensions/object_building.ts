/**
 * Building an object in an expression.
 *
 * CEL has `Card{suit: "S", rank: 3}`, which this library's parser cannot read.
 * Ours is `Card("S", 3)`, a function like any other: the library holds what it
 * is given to the types of the fields, and works each out before it is called.
 */
import type { Environment } from '@marcbachmann/cel-js';

/** The class of one object type, by which CEL knows an object of it. It has nothing of its own. */
export type ObjectClass = new () => Record<string, unknown>;

/** Lets the expressions of `environment` build an object of the type `name`, which is registered already with its `ObjectClass`. Every field is given, in the order of `fields`, each of which has its type as CEL writes it. */
export const registerObjectBuilding = ({ environment, name, fields, ObjectClass }: { readonly environment: Environment; readonly name: string; readonly fields: Readonly<Record<string, string>>; readonly ObjectClass: ObjectClass }): void => {
	const fieldNames = Object.keys(fields);
	environment.registerFunction(`${name}(${Object.values(fields).join(', ')}): ${name}`, (...values: ReadonlyArray<unknown>) => {
		const built = new ObjectClass();
		for (const [index, field] of fieldNames.entries()) {
			built[field] = values[index];
		}
		return built;
	});
};
