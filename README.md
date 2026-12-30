# Tomaton

A tomaton is an automaton written as JSON. It has a **context**, which is its state, and rules that change the context when an **input** comes in. The rules are expressions of [CEL](https://cel.dev), the Common Expression Language, so a tomaton can be stored, sent and checked as data, and runs no JavaScript of its author's.

You keep the context. A tomaton holds nothing between two calls.

| Function | What it does |
|---|---|
| `validateTomaton` | checks a definition, which may be any JSON, and gives it with its type, or says everything that is wrong in it |
| `makeTomaton` | makes a tomaton, ready to run, of a definition that was validated |
| `proceed` | takes a context and an input, and gives the new context |
| `extract` | takes a context and an input, and gives the values of the extractors you name |

```sh
npm install @tomatonapp/tomaton
```

Changes from outside are not taken. A security problem is reported as [`SECURITY.md`](https://github.com/tomatonapp/tomaton/blob/main/SECURITY.md) says.

Each does its work at once, and throws when it fails. For a program written with [Effect](https://effect.website), each has another that returns an Effect ("With Effect" below).

## An example

Actors take 1 to 3 stones each from a pile, until none is left. Each take is kept, as a `Take`.

```ts
import { extract, makeTomaton, proceed, validateTomaton } from '@tomatonapp/tomaton';

const json = {
	$defs: {
		Take: {
			type: 'object',
			properties: { actorIndex: { type: 'integer' }, count: { type: 'integer' } },
			required: ['actorIndex', 'count'],
			additionalProperties: false,
		},
	},
	context: {
		type: 'object',
		properties: { stones: { type: 'integer' }, takes: { type: 'array', items: { $ref: '#/$defs/Take' } } },
		required: ['stones', 'takes'],
		additionalProperties: false,
	},
	input: {
		type: 'object',
		properties: { actorIndex: { type: 'integer' }, count: { type: 'integer' } },
		required: ['actorIndex', 'count'],
		additionalProperties: false,
	},
	functions: {},
	states: {
		start: {
			assigns: [],
			next: { expression: 'count >= 1 && count <= 3 && count <= ctx.stones ? to.take : to.final', scope: ['count', 'ctx', 'to'] },
		},
		take: {
			assigns: [
				{
					path: { expression: 'ctx.stones', scope: ['ctx'] },
					value: { expression: 'ctx.stones - count', scope: ['ctx', 'count'] },
				},
				{
					path: { expression: 'ctx.takes', scope: ['ctx'] },
					value: { expression: 'ctx.takes + [Take(actorIndex, count)]', scope: ['ctx', 'Take', 'actorIndex', 'count'] },
				},
			],
			next: { expression: 'to.final', scope: ['to'] },
		},
	},
	extractors: {
		isOver: { expression: 'ctx.stones == 0', scope: ['ctx'], returns: { type: 'boolean' } },
		mine: {
			expression: 'ctx.takes.filter(take, take.actorIndex == actorIndex)',
			scope: ['ctx', 'actorIndex'],
			returns: { type: 'array', items: { $ref: '#/$defs/Take' } },
		},
	},
};

const definition = validateTomaton({ definition: json });
const tomaton = makeTomaton({ definition, functions: {} });

const input = { actorIndex: 1, count: 2 };
const context = proceed({ tomaton, context: { stones: 5, takes: [] }, input });
// { stones: 3, takes: [{ actorIndex: 1, count: 2 }] }

const extracted = extract({ tomaton, context, input, extractors: ['isOver', 'mine'] });
// { isOver: false, mine: [{ actorIndex: 1, count: 2 }] }
```

`Take` is a type of `$defs`. The context refers to it by `$ref`, the second assign builds one by `Take(actorIndex, count)` and adds it to the list, and the extractor `mine` gives those of one actor, as plain JSON.

Validate a definition once, when you are given it, and store it. Then make a tomaton of it whenever you need one: `makeTomaton` trusts the definition and does not check it again.

## The definition

| Part | Holds |
|---|---|
| `$defs` | the object types that others refer to, by name |
| `context` | what the rules read and write |
| `input` | what the rules only read, given with each call |
| `functions` | the signatures of functions of yours that expressions may call |
| `states` | the rules |
| `extractors` | what can be read out of a context |

[`docs/tomaton.spec.json`](docs/tomaton.spec.json) is the JSON Schema of it all, for an editor or an AI that writes one.

**States.** Every input enters at `start`. A state does its `assigns` in order, each writing a `value` to a `path` in the context, and each seeing what those before it wrote. Then `next` says which state follows: `to.take`, or `to.final` to end. Nothing is remembered of the states, so the next input enters at `start` again.

**Extractors.** An extractor reads a value out of the context, and changes nothing. Its `expression` reads the context and the input, the same input as `proceed` takes, and `returns` declares the type of the value it gives. In the example, `isOver` gives a `boolean`, and `mine` gives the takes of the actor whose `actorIndex` is in the input.

**Types.** The types are a small part of JSON Schema: `integer`, `number`, `boolean`, `string`, `array` with `items`, and `$ref` to an object of `$defs`. An object inside another is always a `$ref`. An `integer` is within ±(2^53 − 1), and a `number` is never `NaN` or `Infinity`.

**Limits of a type.** A type may have limits, each of which may be left out:

| Type | Limits |
|---|---|
| `integer`, `number` | `minimum`, `maximum` |
| `string` | `maxLength`, in characters, as CEL's `size` counts them; `enum`, the texts it may be, such as `["LIFT", "SANDBAG"]` |
| `array` | `maxItems` |

They are checked when a value comes in or goes out: the context and the input that you hand to `proceed` or `extract`, the context that `proceed` gives back, and what an extractor gives. **An assign does not check them**, so a value may pass its limit on the way and be back within it at the end. If it is not back, `proceed` fails, and names the field of the context and not the assign that wrote it. In the signature of a function they do nothing.

In an expression a text with an `enum` is any text: a comparison with a word that is not in the list is no mistake, and is never true.

A limit is fixed. One that depends on the context, such as taking no more stones than are left, is for the rules to check.

**Descriptions.** A type and an object may each have a `description`, a note for whoever reads the definition: `{ "type": "integer", "minimum": 0, "maximum": 6, "description": "Which line to push" }`. Nothing is checked by it, and nothing runs differently for it.

**No optional fields.** Every field is required, and there is no `null`. So each object has `additionalProperties: false`, and `required` lists all of its fields, in the order of `properties`. With an optional field, a rule would also need a way to take a value away again, as well as to assign one, and we leave that out to keep the code simple. For a value that may be absent, use a dummy value.

**Scope.** Each expression lists every name it uses: `ctx` for the context, a field of the input, a function, a type it builds, and `to` in a `next`. One that is not listed is refused.

**Names.** A type starts with a capital letter and has two letters or more, such as `Card`. Every other name starts with a lowercase letter.

## Expressions

Expressions are CEL, run by [`@marcbachmann/cel-js`](https://github.com/marcbachmann/cel-js). The types of all of them are checked by `validateTomaton`, before anything runs. Three things differ from CEL as you may know it:

- **A text is matched by `matches(text, pattern)`, and never by `text.matches(pattern)`**, which is refused. CEL allows both, but the library runs the second by JavaScript's `RegExp`, where a pattern such as `(a+)+$` can take practically for ever. Ours is run by RE2 ([`re2js`](https://github.com/le0pard/re2js)), whose time grows only with the length of the text. A pattern is therefore written in [RE2's syntax](https://github.com/google/re2/wiki/Syntax), which has no backreferences and no lookaround. One that RE2 does not take is found only when it runs.
- **An object is built by its type's name with its values in order**, `Card("S", 3)`, and not by `Card{suit: "S", rank: 3}`. The order is that of the type's `required`.
- **`dyn(value)` is refused**, since it hides a type from the check.

## Your own functions

What CEL cannot do, such as adding up a list or shuffling one, is a function of yours. It takes values and gives one value back.

```ts
import { implementationsOf, makeTomaton, makeTomatonFunction, signaturesOf, validateTomaton } from '@tomatonapp/tomaton';

const integers = { type: 'array', items: { type: 'integer' } } as const;
const list = { type: 'array', items: { type: 'any', name: 'A' } } as const;

const functions = {
	sum: makeTomatonFunction({ parameters: [integers], returns: { type: 'integer' }, code: (numbers) => numbers.reduce((total, number) => total + number, 0n) }),
	reverse: makeTomatonFunction({ parameters: [list], returns: list, code: (items) => [...items].reverse() }),
};

const definition = validateTomaton({ definition: { ...json, functions: signaturesOf(functions) } });
const tomaton = makeTomaton({ definition, functions: implementationsOf(functions) });
```

`makeTomatonFunction` holds the code to its signature by TypeScript. `{ type: 'any', name: 'A' }` stands for any type, so one `reverse` serves every list: it takes a list of `A` and gives a list of `A`.

The package comes with no function. What one of yours may give back:

| Value | A function you could write |
|---|---|
| a number, a text or a boolean | `sum(ctx.scores)` |
| a new list of those | `range(0, 5)` |
| an object it was handed | `best(ctx.cards)` |
| a new list of objects it was handed, in another order, fewer, or some twice | `shuffle(ctx.deck)` |

It may read anything inside what it is handed, such as a card's `rank`, and keep something of its own outside the tomaton, such as the seed of its random numbers. It sees neither the context nor the input unless they are handed to it. Four rules hold for its code:

1. **An `integer` is a `bigint`**, here alone. Everywhere else you give and get plain JSON.
2. **It gives its value at once**, and never a Promise.
3. **It does not change what it is handed.** The values of the context are handed over as they are, not copied, and one `Card` may be in two places there, so a change would reach the context without an assign. They are therefore frozen, and changing one makes the call fail:

   ```ts
   (items) => items.reverse()       // fails: Cannot assign to read only property '0'
   (items) => [...items].reverse()  // a new list, which is right
   ```

   `sort`, `push`, `splice` and `items[0] = …` fail in the same way. A list that the expression itself made, such as `ctx.cards + [Card("S", 3)]`, is not frozen, but do not rely on it.
4. **It makes and copies no object.** CEL knows a `Card` by its class, which a copy such as `{ ...card, rank: 9n }` has lost. The call then fails once a field of the copy is read or it is kept in the context, and TypeScript does not find it. Let the function give the value alone, and build the object in the expression, as with a function `newRank` of yours: `Card(card.suit, newRank(card.rank))`.

## Failures

| Failure | From | Holds |
|---|---|---|
| `InvalidTomaton` | `validateTomaton`, `makeTomaton` | `mistakes`, each with its `path` in the definition and a `message` |
| `TomatonFailed` | `proceed`, `extract` | a `path`, such as `states.take.assigns[1].value`, and a `message` |

A definition that was validated can still fail while it runs, for example by an index outside a list or a division by zero. The context you hold is never changed, so after a failure you go on with it as it was.

`proceed` and `extract` check the context and the input on each call, and refuse a field that is missing, one too many, one of another type and one past the limits of its type. Both take the whole input, so give a dummy value for a field that an extractor does not read.

## Limits

`validateTomaton` refuses a definition whose names, descriptions or expressions are too large. Each limit has a default, and you may set any of them:

```ts
validateTomaton({ definition: json, limits: { name: { length: 128 }, expression: { depth: 100 } } });
```

| Limit | Default | Counts |
|---|---|---|
| `name.length` | 1,000 | the characters of a name |
| `description.length` | 1,000 | the characters of a `description` |
| `expression.length` | 2,000 | the characters of an expression |
| `expression.nodes` | 100,000 | the parts it is parsed into: `1 + 2` has three |
| `expression.depth` | 250 | parentheses, branches and steps inside each other |
| `expression.listItems` | 1,000 | the items of a list written out in it |
| `expression.mapEntries` | 1,000 | the entries of a map written out in it |
| `expression.arguments` | 32 | the arguments of one call |

The defaults are exported as `DEFAULT_DEFINITION_LIMITS`.

`proceed` takes limits of its own. **They have no default: one you leave out limits nothing.**

```ts
proceed({ tomaton, context, input, limits: { states: 10_000, contextBytes: 1_000_000 } });
```

| Limit | Counts |
|---|---|
| `states` | the states one call enters, `start` among them. Without it, states that lead to each other without an end run for ever |
| `contextBytes` | the size of the context, in about as many bytes as its JSON has, looked at when the call begins and after each assign. Without it, a context may grow until the memory is used up |

Past a limit, `proceed` fails with a `TomatonFailed`, whose `path` is `states`, `context`, or the assign that made the context too large.

**Give both for a definition you do not trust, and run it where it can be stopped from outside**, with a limit of time and of memory: neither limit sees what one expression does while it runs, such as a `map` inside a `map` over a long list.

## With Effect

`validateTomatonEffect`, `makeTomatonEffect`, `proceedEffect` and `extractEffect` take the same arguments and return an Effect, which gives the same value, or fails with the same `InvalidTomaton` or `TomatonFailed`.

```ts
import { Effect } from 'effect';
import { proceedEffect } from '@tomatonapp/tomaton';

const program = proceedEffect({ tomaton, context, input }).pipe(Effect.timeout('3 seconds'));
```

An Effect can be interrupted between two steps, as by the time limit here. `proceed` cannot: once it is called, only its limits stop it.

## Working on this package

`npm install`, `npm test`, `npm run typecheck`, `npm run lint`, and `npm run spec`, which writes `docs/tomaton.spec.json` again. `npm run build` writes `dist/`, which git ignores; `prepare` runs it, so npm builds the package when it installs it from git.

How the packages fit together is in [`tomaton-app`'s `docs/architecture.md`](https://github.com/tomatonapp/tomaton-app/blob/main/docs/architecture.md).

## License

[MIT](LICENSE).
