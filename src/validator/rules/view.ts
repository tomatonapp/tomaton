/**
 * The view and `info`: every field of `viewSchema` is given by an expression
 * of the type declared for it, and so is every field of `infoSchema`.
 *
 * Both are written the same way, a struct and one expression for each of
 * its fields, so one check does both, given which it checks.
 */
import { Effect } from 'effect';
import type { CelDefinition } from '../../cel/cel.ts';
import { invalid, joinPath } from '../../invalid_reason.ts';
import type { StructType } from '../../types/type.ts';
import type { ValidTomaton } from '../valid_tomaton.ts';
import { checkProduces } from './expressions.ts';

/** One of the two parts of the main function written as a struct and an expression for each field. */
interface FieldsByExpression {
	/** The key of the expressions. */
	readonly key: 'view' | 'info';
	/** The key of their type. */
	readonly schemaKey: 'viewSchema' | 'infoSchema';
}

const VIEW: FieldsByExpression = { key: 'view', schemaKey: 'viewSchema' };
const INFO: FieldsByExpression = { key: 'info', schemaKey: 'infoSchema' };

/** Checks that `expressions` give exactly the fields `structType` declares. */
const checkSameFields = Effect.fn(function* ({
	part,
	structType,
	expressions,
}: {
	readonly part: FieldsByExpression;
	readonly structType: StructType;
	readonly expressions: Readonly<Record<string, string>>;
}) {
	for (const field of Object.keys(structType.fields)) {
		if (!Object.hasOwn(expressions, field)) {
			return yield* invalid({ path: joinPath('mainFunction', part.key), message: `"${part.schemaKey}" declares the field "${field}", but "${part.key}" does not give it` });
		}
	}
	for (const field of Object.keys(expressions)) {
		if (!Object.hasOwn(structType.fields, field)) {
			return yield* invalid({ path: joinPath('mainFunction', part.key, field), message: `"${field}" is not a field of "${part.schemaKey}"` });
		}
	}
});

/** Checks one part against its type: the same fields, and each expression produces its field's type in `celDefinition`. */
const checkFieldsByExpression = Effect.fn(function* ({
	part,
	structType,
	expressions,
	celDefinition,
}: {
	readonly part: FieldsByExpression;
	readonly structType: StructType;
	readonly expressions: Readonly<Record<string, string>>;
	readonly celDefinition: CelDefinition;
}) {
	yield* checkSameFields({ part, structType, expressions });
	for (const [field, expected] of Object.entries(structType.fields)) {
		const expression = expressions[field];
		if (expression !== undefined) {
			yield* checkProduces({ celDefinition, expression, path: joinPath('mainFunction', part.key, field), expected });
		}
	}
});

/** Checks the view against `viewSchema`: the same fields, and each expression produces its field's type. */
export const checkView = ({ celDefinitions, types, definition }: Pick<ValidTomaton, 'celDefinitions' | 'types' | 'definition'>) =>
	checkFieldsByExpression({ part: VIEW, structType: types.viewType, expressions: definition.mainFunction.view, celDefinition: celDefinitions.view });

/** Checks `info` against `infoSchema`: the same fields, and each expression produces its field's type. */
export const checkInfo = ({ celDefinitions, types, definition }: Pick<ValidTomaton, 'celDefinitions' | 'types' | 'definition'>) =>
	checkFieldsByExpression({ part: INFO, structType: types.infoType, expressions: definition.mainFunction.info, celDefinition: celDefinitions.info });
