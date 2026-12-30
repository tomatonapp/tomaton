/** The limits of a definition, each of which has a default, and those of proceeding, which have none. Whoever makes the call sets them. */

/** How large one expression may be. All but its length are counted by the CEL library. */
export interface ExpressionLimits {
	/** Its characters. A long one overflows the stack, since `1 + 1 + 1` is an addition inside another. */
	readonly length: number;
	/** The parts it is parsed into: `1 + 2` has three. */
	readonly nodes: number;
	/** Parentheses, branches of `?:` and steps such as `[0][0]` inside each other. */
	readonly depth: number;
	/** The items of a list that is written out, and of no list it reads. */
	readonly listItems: number;
	/** The entries of a map that is written out. */
	readonly mapEntries: number;
	/** The arguments of one call. */
	readonly arguments: number;
}

export interface DefinitionLimits {
	/** Of every name a definition declares. */
	readonly name: {
		/** Its characters. */
		readonly length: number;
	};
	/** Of every description of a type or an object. */
	readonly description: {
		/** Its characters. */
		readonly length: number;
	};
	readonly expression: ExpressionLimits;
}

/** The limits a caller sets, each of which may be left out. */
export type GivenDefinitionLimits = { readonly [Kind in keyof DefinitionLimits]?: Partial<DefinitionLimits[Kind]> };

/** Those that CEL's library has are its own defaults, written here so that an update of it changes nothing. */
export const DEFAULT_DEFINITION_LIMITS: DefinitionLimits = {
	name: { length: 1_000 },
	description: { length: 1_000 },
	expression: { length: 2_000, nodes: 100_000, depth: 250, listItems: 1_000, mapEntries: 1_000, arguments: 32 },
};

/** For an expression that was validated before, so that what was taken then is never refused after. */
export const NO_EXPRESSION_LIMITS: ExpressionLimits = { length: Infinity, nodes: Infinity, depth: Infinity, listItems: Infinity, mapEntries: Infinity, arguments: Infinity };

/** Validating compiles an expression of our own, `true ? _wanted : _given`, within the same limits, so these two need at least 10. */
const LEAST_FOR_OUR_OWN = 10;

const LEAST: DefinitionLimits = {
	name: { length: 1 },
	description: { length: 1 },
	expression: { length: 1, nodes: LEAST_FOR_OUR_OWN, depth: LEAST_FOR_OUR_OWN, listItems: 1, mapEntries: 1, arguments: 1 },
};

/** Throws for a limit that is too small or no whole number: the library stops at exactly 0, so -1 and 1.5 would switch one off, and nothing is more than `NaN`. No mistake of a definition, but of the code that gives the limit. */
const checkLimit = ({ name, limit, least }: { readonly name: string; readonly limit: unknown; readonly least: number | undefined }): void => {
	if (least === undefined) {
		throw new Error(`limits.${name} is no limit`);
	}
	if (!Number.isSafeInteger(limit) || Number(limit) < least) {
		throw new Error(`limits.${name} must be a whole number of ${least} or more, but is ${limit}`);
	}
};

const checkLimits = ({ kind, limits }: { readonly kind: keyof DefinitionLimits; readonly limits: object }): void => {
	const least = new Map<string, number>(Object.entries(LEAST[kind]));
	for (const [name, limit] of Object.entries(limits)) {
		checkLimit({ name: `${kind}.${name}`, limit, least: least.get(name) });
	}
};

/** What was given, over what is there otherwise. One given as `undefined` is as one left out. */
const over = <Limits extends object>({ given, defaults }: { readonly given: Partial<Limits> | undefined; readonly defaults: Limits }): Limits =>
	({ ...defaults, ...Object.fromEntries(Object.entries(given ?? {}).filter(([, limit]) => limit !== undefined)) });

/** Every limit: the one that was given, or its default. Throws when one cannot be a limit. */
export const withDefaultLimits = ({ name, description, expression }: GivenDefinitionLimits = {}): DefinitionLimits => {
	const limits: DefinitionLimits = {
		name: over({ given: name, defaults: DEFAULT_DEFINITION_LIMITS.name }),
		description: over({ given: description, defaults: DEFAULT_DEFINITION_LIMITS.description }),
		expression: over({ given: expression, defaults: DEFAULT_DEFINITION_LIMITS.expression }),
	};
	checkLimits({ kind: 'name', limits: limits.name });
	checkLimits({ kind: 'description', limits: limits.description });
	checkLimits({ kind: 'expression', limits: limits.expression });
	return limits;
};

/** How far one call of `proceed` may go. One that is left out limits nothing. */
export interface ProceedLimits {
	/** The states it may enter, `start` among them and `final` not. */
	readonly states?: number | undefined;
	/** The size of the context, in about as many bytes as its JSON has. */
	readonly contextBytes?: number | undefined;
}

const LEAST_FOR_PROCEEDING = new Map([['states', 1], ['contextBytes', 1]]);

/** Throws for a limit of proceeding that cannot be one, which would otherwise limit nothing without a word. */
export const checkProceedLimits = (limits: ProceedLimits): void => {
	for (const [name, limit] of Object.entries(limits)) {
		if (limit !== undefined) {
			checkLimit({ name, limit, least: LEAST_FOR_PROCEEDING.get(name) });
		}
	}
};
