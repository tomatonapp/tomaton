# `tomaton/src/cel/`: the code that talks to the CEL library

This folder is the only code that talks to the CEL library: compiling and running expressions (`cel.ts`), values in CEL's form (`convert.ts`), the place an assign's path names (`place.ts`), the seeded generator (`random.ts`) and the bodies of the built-ins (`builtins.ts`). The package as a whole is in [`tomaton/README.md`](../../README.md).

## The four things of `cel.ts`

All four are data, with functions of the file that are given them. None has a method.

| Thing | Is |
|---|---|
| `Cel` | what the CEL library was told about one tomaton: its environment, and the class of each struct. Made by `makeCel`, never changed |
| `CelDefinition` | one place where expressions are written: the typed variables an expression there may read, the built-in functions it may call, and what was compiled in it so far |
| `CompiledExpression` | an expression's text, its type, the place it names, and what the library parsed |
| `CelEvaluator` | a `CelDefinition` with the value of each of its variables except `context`: what the engine makes for the init function, one action, the view, the info, the result, or one question to an agent |

## What holds here

- **CEL definitions are made once and shared.** `makeCelDefinitions` (`validator/valid_tomaton.ts`) makes the definition of every place in a tomaton: `init` (`context`, `actors`), `main` (plus `actorIndex` and `action`), `view` and `info` (plus `actorIndex` and `state`) and `result` (plus `state`). The validator checks in them and the engine runs in the same ones, so an expression gets exactly what it was checked against.
- **A CEL definition remembers what it compiled**, so the engine compiles nothing the validator already did, and a transient state that loops is compiled once. This only works because the definitions are kept: a new CEL definition is never made where one of these would do.
- **Where `shuffle` and `random` may be called is decided as what may be read is.** Every definition has the pure built-ins (`sum`). The two impure ones are only in a definition made with `celDefinitionWithImpureFunctions`, which is made for an assign's `value` and nothing else.
- **There is no flag for it and no second definition is kept.** The one with the impure functions is made each time it is needed and thrown away. That costs nothing measurable: an expression is compiled in its `parent` first, where it is kept; only one that really calls `shuffle` or `random` is compiled in the definition itself.
- **A definition made by adding must only add**, and never change the type of a name it has: what compiles with fewer names means the same with more.
- **No random state is kept here.** Whoever owns one hands it to `evaluateCompiledImpure` and is given the state after ([`src/engine/README.md`](../engine/README.md)).
- Which built-in is pure is its `pure` flag in `definitions/system.ts`.
