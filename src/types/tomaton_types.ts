/** Reading every type declaration of a tomaton: its context, its view, its info and its action. */
import { Effect } from 'effect';
import type { CelSchema, Definition } from '../definitions/index.ts';
import { invalid } from '../invalid_reason.ts';
import { type TypeParser, makeTypeParser } from './parser.ts';
import type { StructType } from './type.ts';

/** What the type declarations of a tomaton come to, for checking its expressions. */
export interface TomatonTypes {
	/** Every struct type CEL must be told about, each after the structs its fields use. */
	readonly structs: ReadonlyArray<StructType>;
	readonly contextType: StructType;
	readonly viewType: StructType;
	readonly infoType: StructType;
	/** The type of the one action an actor sends. */
	readonly actionType: StructType;
}

/** Reads a declaration that must be a struct. `what` names it in the reason when it is not one. */
export const requireStruct = Effect.fn(function* ({
	parser,
	schema,
	path,
	name,
	what,
}: {
	readonly parser: TypeParser;
	readonly schema: CelSchema;
	readonly path: string;
	readonly name: string;
	readonly what: string;
}) {
	const type = yield* parser.parse({ declared: schema, path, name });
	if (type.kind !== 'struct') {
		return yield* invalid({ path, message: `${what} must be an object with "properties"` });
	}
	return type;
});

/** Reads the type of the tomaton's one action, which must be a struct. Its name is `Action` unless it is a `$ref`, which keeps the name it has in `$defs`. */
export const readActionType = ({ parser, actionSchema }: { readonly parser: TypeParser; readonly actionSchema: CelSchema }) =>
	requireStruct({ parser, schema: actionSchema, path: 'actionSchema', name: 'Action', what: 'the action' });

/** Reads every type declaration of a tomaton. */
export const readTypes = Effect.fn(function* (definition: Definition) {
	const main = definition.mainFunction;
	const parser = yield* makeTypeParser(definition.$defs);
	const contextType = yield* requireStruct({ parser, schema: main.contextSchema, path: 'mainFunction.contextSchema', name: 'Context', what: 'the context' });
	const viewType = yield* requireStruct({ parser, schema: main.viewSchema, path: 'mainFunction.viewSchema', name: 'View', what: 'the view' });
	const infoType = yield* requireStruct({ parser, schema: main.infoSchema, path: 'mainFunction.infoSchema', name: 'Info', what: 'the info' });
	const actionType = yield* readActionType({ parser, actionSchema: definition.actionSchema });
	const types: TomatonTypes = { structs: parser.structs, contextType, viewType, infoType, actionType };
	return types;
});
