/** How the names in a definition are written: that of a type starts with a capital letter, and every other with a lowercase one, so that none of ours is taken for the other. */
import { Schema } from 'effect';
import type { DefinitionLimits } from './limits.ts';
import { isWrittenAs } from './pattern.ts';

/** The names of ours that a scope lists: the context, and the states to go to. */
export const CONTEXT = 'ctx';
export const TO = 'to';

const NAME_PATTERN = /^[a-z][A-Za-z0-9_]*$/;
const TYPE_NAME_PATTERN = /^[A-Z][A-Za-z0-9_]*$/;

/** Words the pattern takes that are no names: those CEL reads as something else, and those every JavaScript object has, such as `constructor`. */
const WORDS_NOT_ALLOWED = new Set([
	...['true', 'false', 'null', 'in', 'as', 'break', 'const', 'continue', 'else', 'for', 'function'],
	...['if', 'import', 'let', 'loop', 'package', 'namespace', 'return', 'var', 'void', 'while', 'prototype'],
	...Object.getOwnPropertyNames(Object.prototype).filter((word) => NAME_PATTERN.test(word)),
]);

const isShortEnough = ({ length }: DefinitionLimits['name']) => Schema.isMaxLength(length, { message: `a name must have ${length} characters or fewer` });

/** The name of anything but a type, of so many characters at most. None starts with `_`, which ours do. */
export const makeName = (limits: DefinitionLimits['name']) => Schema.String.check(
	isWrittenAs({ pattern: NAME_PATTERN, message: 'a name must be letters, digits and "_", and start with a lowercase letter: only a type starts with a capital' }),
	isShortEnough(limits),
	Schema.makeFilter((name: string) => (WORDS_NOT_ALLOWED.has(name) ? 'cannot be used as a name' : undefined), { toJsonSchema: () => ({ not: { enum: [...WORDS_NOT_ALLOWED] } }) }),
);
export type Name = ReturnType<typeof makeName>;

/** What CEL has under a bare name: its functions, its types, and `matches`, which we add. */
const NAMES_OF_CEL = new Set([
	...['bool', 'bytes', 'cel', 'double', 'duration', 'dyn', 'google', 'has', 'int', 'list'],
	...['map', 'matches', 'null_type', 'optional', 'size', 'string', 'timestamp', 'type', 'uint'],
]);

const whyTaken = (name: string): string | undefined => {
	switch (name) {
		case CONTEXT:
			return 'is a name of ours: in an expression it is the context';
		case TO:
			return 'is a name of ours: in an expression it is the states to go to';
		default:
			return NAMES_OF_CEL.has(name) ? 'is a name CEL has already' : undefined;
	}
};

/** The name of what an expression uses by that name alone, an input or a function: none is taken already, so that a name means one thing. */
export const makeNameInScope = (limits: DefinitionLimits['name']) => makeName(limits).check(
	Schema.makeFilter(whyTaken, { toJsonSchema: () => ({ not: { enum: [CONTEXT, TO, ...NAMES_OF_CEL] } }) }),
);

/** The name of a type. None is a word CEL reserves, since those are lowercase. Its two letters are counted in characters, as a JSON Schema counts them, or the spec would say less. */
export const makeTypeName = (limits: DefinitionLimits['name']) => Schema.String.check(
	isWrittenAs({ pattern: TYPE_NAME_PATTERN, message: 'the name of a type must be letters, digits and "_", and start with a capital letter' }),
	isShortEnough(limits),
	Schema.isMinCodePoints(2, { message: 'the name of a type needs two letters or more: CEL reads one letter as any type' }),
);
export type TypeName = ReturnType<typeof makeTypeName>;

/** Values of one kind, each under a name. */
export const recordByName = <Value extends Schema.Constraint>({ name, value }: { readonly name: Name | TypeName; readonly value: Value }) => Schema.Record(Schema.String, value).check(Schema.isPropertyNames(name));
