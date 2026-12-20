/** A tomaton's data types as CEL knows them. `parser.ts` builds these from the declarations an author writes. */

/** A type as CEL knows it. Size limits are not part of it; they are checked on values, by `valueSchema`. */
export type Type = { readonly kind: 'string' | 'int' | 'double' | 'bool' } | ListType | StructType;

export interface ListType {
	readonly kind: 'list';
	readonly items: Type;
}
export interface StructType {
	readonly kind: 'struct';
	/** The CEL type name: the `$defs` name, or one generated from where the struct is declared. */
	readonly name: string;
	/** Its fields. Every one is always there: a struct has no optional fields. */
	readonly fields: Readonly<Record<string, Type>>;
}

/** The CEL spelling of a type, for example `list<list<Item>>`. */
export const typeName = (type: Type): string => {
	switch (type.kind) {
		case 'string':
		case 'int':
		case 'double':
		case 'bool':
			return type.kind;
		case 'list':
			return `list<${typeName(type.items)}>`;
		case 'struct':
			return type.name;
	}
};

