/** The spec of a definition, for whoever writes one: a JSON Schema, made of the very schema a definition is read by. */
import { Schema } from 'effect';
import { type DefinitionLimits, type GivenDefinitionLimits, withDefaultLimits } from '../types/limits.ts';
import { makeTomatonDefinition } from '../types/tomaton_types.ts';

/** What a JSON Schema cannot say, and `validateTomaton` alone checks. */
const RULES_IN_WORDS = [
	'A definition of a tomaton: an automaton over a context. An input enters the state `start`, each state does its assigns and says where to go next, and the trip ends at `final`. An extractor reads a value out of a context.',
	'This describes the form alone. A definition that has it may still be refused by `validateTomaton`, which checks the rest:',
	'- an expression is CEL, and uses only the names its `scope` lists. `to` is listed in a `next` alone;',
	'- a `path` names a place inside the context: it starts at `ctx`, and steps into fields and picks items by a whole number;',
	'- a `value` gives the type of its `path`, a `next` gives a state by `to`, and an extractor gives what it `returns`;',
	'- a `$ref` leads to an object of `$defs`, and no object contains itself;',
	'- no function has the name of an input;',
	'- `required` lists every field of an object, and nothing else, in the order of `properties`;',
	'- an object is built by its name, `Card("S", 3)`, with the value of every field in the order of `required`;',
	'- a text is matched by `matches(text, pattern)`, and never by `text.matches(pattern)`;',
	'- no expression calls `dyn(value)`, which hides a type;',
	'- a `minimum` is not above its `maximum`.',
	'The limits of a type (`minimum`, `maximum`, `maxLength`, `enum`, `maxItems`) hold for the context and the input that are handed in, for the context that `proceed` gives back and for what an extractor gives. An assign may pass them on the way, and in the signature of a function they do nothing.',
];

const limitsInWords = ({ name, description, expression }: DefinitionLimits): string =>
	`The limits this was made with: a name has at most ${name.length} characters, a description at most ${description.length} characters, and an expression at most ${expression.length} characters, ${expression.nodes} parts (\`1 + 2\` has three), ${expression.depth} levels inside each other, ${expression.listItems} items in a list and ${expression.mapEntries} entries in a map that are written out, and ${expression.arguments} arguments in a call. Whoever validates may set others: \`makeDefinitionSpec({ limits })\` makes the spec for those, and so does \`npm run spec -- '<limits as JSON>' <file>\`.`;

/** The JSON Schema of what `validateTomaton` takes with the same limits. One that is left out has its default. */
export const makeDefinitionSpec = ({ limits: given }: { readonly limits?: GivenDefinitionLimits } = {}): Readonly<Record<string, unknown>> => {
	const limits = withDefaultLimits(given);
	const { schema, definitions } = Schema.toJsonSchemaDocument(makeTomatonDefinition(limits), { onExcessProperty: 'error' });
	return {
		$schema: 'https://json-schema.org/draft/2020-12/schema',
		title: 'Tomaton definition',
		description: [...RULES_IN_WORDS, limitsInWords(limits)].join('\n'),
		...schema,
		$defs: definitions,
	};
};
