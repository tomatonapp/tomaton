/**
 * Reading one type declaration: turning it into a `Type`, following each
 * `$ref`, so every type has exactly one CEL type. The forms a declaration is
 * written in are in `definitions/cel_schema.ts`.
 */
import { Effect } from 'effect';
import { type CelSchema, LIMITS, type TypeForms } from '../definitions/index.ts';
import { type InvalidTomaton, joinPath, invalid } from '../invalid_reason.ts';
import { isSafeName, isSafeTypeName } from '../names.ts';
import type { StructType, Type } from './type.ts';

const REF_PREFIX = '#/$defs/';

/** Type names the platform uses itself, which `$defs` may not redefine. */
const RESERVED_TYPE_NAMES = new Set(['Context', 'View', 'Info', 'Action']);
const RESERVED_TYPE_PREFIXES = ['Context_', 'View_', 'Info_', 'Action_', 'Local_', 'Args_', 'Param_', 'Returns_'];

type Declared<Form extends keyof typeof TypeForms> = (typeof TypeForms)[Form]['Type'];

/** A declaration, with where it is: its path in the tomaton's JSON, the CEL name to give it if it is a struct, and how many types deep it sits. */
interface Nested {
	readonly declared: CelSchema;
	readonly path: string;
	readonly name: string;
	readonly depth: number;
}

const TOO_DEEP = `types may be nested at most ${LIMITS.nesting} levels deep`;

/** How many levels of types are inside a type: 0 for a string, 1 for a list of strings. Remembered, because a named type is shared by everything that refers to it. */
const heights = new WeakMap<Type, number>();
const heightOf = (type: Type): number => {
	if (type.kind !== 'list' && type.kind !== 'struct') {
		return 0;
	}
	const known = heights.get(type);
	if (known !== undefined) {
		return known;
	}
	const inside = type.kind === 'list' ? [type.items] : Object.values(type.fields);
	const height = Math.max(0, ...inside.map((part) => 1 + heightOf(part)));
	heights.set(type, height);
	return height;
};

export interface TypeParser {
	/** Parses one declaration. `name` is the CEL type name to give it if it turns out to be a struct declared inline. */
	readonly parse: (options: { readonly declared: CelSchema; readonly path: string; readonly name: string }) => Effect.Effect<Type, InvalidTomaton>;
	/** Every struct type seen so far, in declaration order. */
	readonly structs: ReadonlyArray<StructType>;
}

/** Checks that every name in `$defs` can be the name of a type. */
const checkDefNames = Effect.fn(function* (defs: Readonly<Record<string, CelSchema>> | undefined) {
	for (const name of Object.keys(defs ?? {})) {
		const reserved = RESERVED_TYPE_NAMES.has(name) || RESERVED_TYPE_PREFIXES.some((prefix) => name.startsWith(prefix));
		if (!isSafeTypeName(name) || reserved) {
			return yield* invalid({ path: joinPath('$defs', name), message: `"${name}" cannot be used as a type name` });
		}
	}
});

/**
 * Creates a parser bound to one definition's `$defs`. Every entry of `$defs`
 * is parsed up front, so a mistake in an unused type is still found. A
 * declaration arrives here already read as one of the forms, so what is left
 * to check is what a form cannot say about itself: where a `$ref` leads,
 * that no type contains itself, how deep types nest, and a few rules between
 * the keys of one declaration.
 */
export const makeTypeParser = Effect.fn(function* (defs: Readonly<Record<string, CelSchema>> | undefined) {
	const resolved = new Map<string, Type>();
	const resolving = new Set<string>();
	const structs: Array<StructType> = [];
	const structNames = new Set<string>();

	const parseString = Effect.fn(function* ({ declared, path }: { readonly declared: Declared<'string'>; readonly path: string }) {
		if (declared.maxLength === undefined && declared.enum === undefined) {
			return yield* invalid({ path: joinPath(path, 'maxLength'), message: 'a string needs "maxLength", or "enum"' });
		}
		return { kind: 'string' } as const;
	});

	const parseInteger = Effect.fn(function* ({ declared, path }: { readonly declared: Declared<'integer'>; readonly path: string }) {
		if (declared.minimum !== undefined && declared.maximum !== undefined && declared.minimum > declared.maximum) {
			return yield* invalid({ path, message: '"minimum" must not be greater than "maximum"' });
		}
		return { kind: 'int' } as const;
	});

	const parseStruct = ({ declared, path, name, depth }: Nested & { readonly declared: Declared<'struct'> }): Effect.Effect<Type, InvalidTomaton> =>
		Effect.gen(function* () {
			const fields: Record<string, Type> = {};
			for (const [field, fieldDeclared] of Object.entries(declared.properties)) {
				const fieldPath = joinPath(path, 'properties', field);
				if (!isSafeName(field)) {
					return yield* invalid({ path: fieldPath, message: `"${field}" cannot be used as a field name` });
				}
				fields[field] = yield* parseDeclaration({ declared: fieldDeclared, path: fieldPath, name: `${name}_${field}`, depth: depth + 1 });
			}
			const required = declared.required ?? [];
			if (!required.every((field) => Object.hasOwn(declared.properties, field))) {
				return yield* invalid({ path: joinPath(path, 'required'), message: '"required" must be a list of names from "properties"' });
			}
			const leftOut = Object.keys(declared.properties).find((field) => !required.includes(field));
			if (leftOut !== undefined) {
				return yield* invalid({ path: joinPath(path, 'required'), message: `"required" must list every field, and "${leftOut}" is left out: a struct has no optional fields` });
			}
			if (structNames.has(name)) {
				return yield* invalid({ path, message: `the type name "${name}" is already in use` });
			}
			const struct: StructType = { kind: 'struct', name, fields };
			structNames.add(name);
			structs.push(struct);
			return struct;
		});

	const parseRef = ({ declared, path, depth }: { readonly declared: Declared<'ref'>; readonly path: string; readonly depth: number }): Effect.Effect<Type, InvalidTomaton> =>
		Effect.gen(function* () {
			const name = declared.$ref.startsWith(REF_PREFIX) ? declared.$ref.slice(REF_PREFIX.length) : '';
			const target = defs !== undefined && Object.hasOwn(defs, name) ? defs[name] : undefined;
			if (target === undefined) {
				return yield* invalid({ path: joinPath(path, '$ref'), message: `"$ref" must point to an entry of "$defs", written as "${REF_PREFIX}Name"` });
			}
			const type = yield* resolveDef({ name, declared: target, path: joinPath(path, '$ref') });
			// The levels inside the named type count too: it stands here in full.
			if (depth + heightOf(type) > LIMITS.nesting) {
				return yield* invalid({ path: joinPath(path, '$ref'), message: TOO_DEEP });
			}
			return type;
		});

	const resolveDef = ({ name, declared, path }: { readonly name: string; readonly declared: CelSchema; readonly path: string }): Effect.Effect<Type, InvalidTomaton> =>
		Effect.gen(function* () {
			const known = resolved.get(name);
			if (known !== undefined) {
				return known;
			}
			if (resolving.has(name)) {
				return yield* invalid({ path, message: `the type "${name}" refers to itself, and recursive types are not supported` });
			}
			// Each type being read adds to how deep this code is in itself, so a
			// long chain is stopped here, before it is followed to its end.
			if (resolving.size > LIMITS.nesting) {
				return yield* invalid({ path, message: `a reference may lead through at most ${LIMITS.nesting} other named types` });
			}
			resolving.add(name);
			const type = yield* parseDeclaration({ declared, path: joinPath('$defs', name), name, depth: 0 });
			resolving.delete(name);
			resolved.set(name, type);
			return type;
		});

	const parseDeclaration = ({ declared, path, name, depth }: Nested): Effect.Effect<Type, InvalidTomaton> =>
		Effect.gen(function* () {
			if (depth > LIMITS.nesting) {
				return yield* invalid({ path, message: TOO_DEEP });
			}
			if ('$ref' in declared) {
				return yield* parseRef({ declared, path, depth });
			}
			switch (declared.type) {
				case 'string':
					return yield* parseString({ declared, path });
				case 'integer':
					return yield* parseInteger({ declared, path });
				case 'number':
					return { kind: 'double' };
				case 'boolean':
					return { kind: 'bool' };
				case 'array':
					return { kind: 'list', items: yield* parseDeclaration({ declared: declared.items, path: joinPath(path, 'items'), name: `${name}_item`, depth: depth + 1 }) };
				case 'object':
					return yield* parseStruct({ declared, path, name, depth });
			}
		});

	yield* checkDefNames(defs);
	for (const [name, declared] of Object.entries(defs ?? {})) {
		yield* resolveDef({ name, declared, path: joinPath('$defs', name) });
	}

	const parser: TypeParser = { parse: (options) => parseDeclaration({ ...options, depth: 0 }), structs };
	return parser;
});
