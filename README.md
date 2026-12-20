# `@tomatonapp/tomaton`: the tomaton format

The tomaton format, its validator and the engine that runs a tomaton: an automaton that several actors act on, which changes its state by its rules on each action and gives each actor their info.
Its agents, actors written as data, have a format of their own, and the classes of `src/session/` hold a session in memory.

```sh
npm install github:tomatonapp/tomaton
```

**The format's spec** is the JSON Schema files of [`spec/`](spec/): `tomaton.schema.json` for a tomaton, `agent.schema.json` for an agent, and `type.schema.json` for a type either declares. They are written from the definitions of `src/definitions/`; what a JSON Schema cannot say is in words under `x-tomaton`, and the validator enforces it. "A tomaton in short" below is the format in a page.

Changes from outside are not taken. A security problem is reported as [`SECURITY.md`](https://github.com/tomatonapp/tomaton/blob/main/SECURITY.md) says.

`@tomatonapp/tomaton` holds the tomaton format, the validator for it, the engine that runs a tomaton in it, a format for agents with what reads and runs one, and the classes that hold a session in memory together with who each actor is. It is the only format: apps, `@tomatonapp/tomaton-app` and `@tomatonapp/session-service` use it.

Not this package's: keeping a session between its actions. That is `session-service/`, and the devkit's artifacts.

More, each beside its code: [`src/engine/README.md`](src/engine/README.md) (the engine), [`src/session/README.md`](src/session/README.md) (a session in memory, the record of a session, storing and resuming) and [`src/cel/README.md`](src/cel/README.md) (the CEL definitions). How the packages fit together is in [`docs/architecture.md`](docs/architecture.md), how code is written here in [`CONVENTIONS.md`](CONVENTIONS.md), and how an app is written in the format in [`tomaton-app`'s `docs/writing-an-app.md`](https://github.com/tomatonapp/tomaton-app/blob/main/docs/writing-an-app.md).

## Where things are

The folders of `src/` depend one way only:

`definitions` ← `types` ← `cel` ← `validator` ← `engine` ← `agent` ← `session` ← `cli`

| Folder | Holds |
|---|---|
| `definitions/` | the format, as Effect schemas, one file per section of a tomaton; imports nothing from `validator` |
| `types/` | a tomaton's type declarations turned into what CEL needs, and schemas for checking values |
| `cel/` | the only code that talks to the CEL library |
| `validator/` | `validateTomaton` and `readTomaton`; `rules/` checks everything against the tomaton's types |
| `engine/` | runs a `ValidTomaton` |
| `agent/` | the agent format's reader and runner |
| `session/` | `TomatonRunner`, `ActionSequencer`, `AgentActor`, `SessionRecorder` |
| `cli/` | the programs `tomaton-validate` and `tomaton-spec`; the only folder that imports from `node:` |
| `spec/` (in `src/`) | the generator of the JSON Schema files |

`src/index.ts` is the entry and lists every file in reading order; a second entry, `@tomatonapp/tomaton/test` (`src/test/pick_up.ts`), is for the tests of other packages ("Commands and tests"). `invalid_reason.ts` and `names.ts` are at the top level, used by all. `tomaton/spec/` holds the generated JSON Schema files and nothing else.

## A tomaton in short

A tomaton is its one action, an init function, and a main function holding its data, its states, its view, its info and its result. It says `"schemaVersion": 1`: the format's version, not the tomaton's own. `SCHEMA_VERSION` is raised when a change makes valid tomatons invalid; a tomaton with any other number is refused.

**States**
- A `transient` state runs its `assigns`, then its `next`. Transient states that lead back to one another are how a tomaton loops.
- A `wait` state is where the tomaton stops for its actors. `activeActors` is a CEL expression giving the **active actors**, who may send the action now. Its `assigns` and `next` run on the action one of them sends.
- A `final` state ends its function: the session, in the main function.
- The init function has `transient` and `final` states and runs once when a session starts. The main function's `start` is a `wait` state.
- The last transition of a `next` has no guard. A `wait` state that stays where it is says so with a transition back to itself.

**Actions**
- **`activeActors` is all that decides whether an action is applied: an action has no guard of its own.** Whatever an active actor sends is applied, as long as it fits `actionSchema`. Actors are taken to know the rules; the tomaton judges what was sent itself, in its `assigns` and guards, and decides what an action that is not allowed costs.
- `activeActors` reads `context` and `actors` only, so who a tomaton is waiting for is known before anyone sends anything.
- A tomaton whose action takes several forms says which in a field of the action, since there is one action.
- **Where several actors are active, each sends one action for the scene, and the actions are applied one at a time**, in an order shuffled from a seed of the session's, never the order they were sent in. Each is applied as any action is: the `wait` state's `assigns` and `next` run on it, and the next action meets the context that one left. An action whose sender is no longer active by then is dropped. So who sent first never matters, and no two actions are applied at once: a tomaton in which everyone chooses together keeps each choice in its context, and acts on them all once the last has come.

**Data**
- A type has exactly one shape: no map, no null, no union, and every field of a struct is required.
- **Nothing in the context is ever absent or removed.** An assign writes one value to one place and never removes one. A tomaton that wants "nothing here" stores a value that says so (`-1`, `''`).
- An assign's `path` is the CEL expression that reads the place, such as `context.votes[actorIndex]`. Each `[...]` must be a whole number.
- Actors are known to the rules by index, never by id.
- **A tomaton has no functions of its own.** The only functions are the built-ins: `shuffle` and `random`, which use up the session's random sequence and may be called only in the `value` of an assign, and `sum`, which is pure.

**What an actor sees and knows**
- The `view` is one CEL expression for each field of `viewSchema`. No field is ever left out: to keep something from an actor, the expression gives a value that says nothing.
- A view is taken where the tomaton stops, and wherever a state's `showView` gives true on the way, at most `MAX_VIEWS_PER_STOP` (10) times from one stop to the next. Every view taken must work.
- **What an actor knows comes from its `info`, and a view is only for the animation.** An agent reads its `info` and nothing else; a person's UX offers actions from the `info`, never from the view. The `info` is worked out for one actor when asked for, and is not shown and not recorded.
- The `result` is one CEL expression giving one score for each actor, a whole number. A higher score is better. It is worked out once, at a final state.

## An agent in short

An agent is an actor of one tomaton, written as data like the tomaton. The format is in [`src/definitions/agent.ts`](https://github.com/tomatonapp/tomaton/blob/main/src/definitions/agent.ts), and `src/agent/` reads an agent and chooses its action; its `index.ts` lists the files in reading order.

- It is asked one thing: the tomaton waits and you are active, so what do you send?
- It is given what a person in its place chooses from and nothing more: `info`, `initialAction` (the tomaton's), `actorIndex` and `actors`.
- It gives one action, always. There is no sending nothing. Several actions in a row are several questions.
- It works the action out in a main function of its own, written like a tomaton's `transient` and `final` states but with no `wait`, over a context of its own. The tomaton's context cannot be read.
- The final state it reaches gives the action. An expression cannot build a struct, so it gives an action that is already somewhere: `initialAction` as it is, or one the agent keeps in its context and writes field by field (`context.action`).

What holds of agents:

- **An agent is taken to know the rules of its tomaton.** Nothing tells it whether an action is allowed, and it cannot ask: it works that out from its `info`, as a person would. So the info has to hold whatever the rules read that an actor may know. The tomaton takes whatever an agent sends that fits `actionSchema`.
- **An agent keeps its context.** It starts from `initialContext` when the session is opened, and each question starts from where the last left it. So an agent writes a working field before it reads it where it wants it fresh.
- **An agent's `shuffle` and `random` draw from a random state that is not the session's.** Each agent actor has its own, from its own seed. So an agent never changes what the tomaton will draw, and a session is given again from its seed and actions alone, without running any agent.
- **`src/agent/` never touches a session state.** An agent is asked with an `ActorState` (`agent/actor_state.ts`: `actorIndex`, `actorCount`, `info`, `isActive`). Whoever holds the session works the state out and keeps the context.
- **`chooseAgentAction({ agent, state, context, random })` is pure** (`agent/choose_action.ts`): it gives `{ action, context, random }`. An agent is asked only when its actor is active.
- **What is checked**: the context it is given against the agent's `contextSchema`, since it comes back from storage; the action against `actionSchema`; the context it leaves against `contextSchema` and `MAX_CONTEXT_BYTES`. Whether the action is one the rules allow is not checked.
- **Failures**: `readAgent({ tomaton, input })` gives a `ValidAgent` or fails with `InvalidAgent` (`agent/failure.ts`). Choosing an action fails with `AgentFailed { path, message }` when the agent's own rules fail, and with `TomatonFailed` when the info the tomaton gave does not fit its own type.
- An agent has a `Cel` of its own (`agent/agent_types.ts`), so a value passes between the tomaton and the agent as JSON. Its rules (`agent/rules.ts`) reuse the tomaton's checks of assigns and transitions.
- The limits on an agent's states are the tomaton's own, from the same constants.

Not decided yet, and listed in the agent spec: watching the session when it is not asked, looking ahead at what an action would lead to, and how a published app says which agents it has.

## What holds here

- **The engine runs a `ValidTomaton` and nothing else**, so it cannot be handed a definition nobody checked. `readTomaton(json)` gives one; `validateTomaton(json)` gives the typed definition.
- **An error stops the check.** Anything that makes a tomaton impossible to compile fails the Effect at once (`invalid({ path, message })`). A function gives back a real value or fails; it never returns `undefined` to mean "this went wrong". There are no warnings: errors are not collected.
- **Sizes**: a definition is at most 64 levels deep and 1 MB as JSON (`MAX_TOMATON_BYTES`), with at most 500 states in a function (`MAX_STATES`), an agent's too; the context at most 512 KB (`MAX_CONTEXT_BYTES`), checked after every write too.
- **A tomaton and an agent have no name of their own.** A title and an agent's name are words for people, kept in an app's display strings ([`tomaton-app/README.md`](https://github.com/tomatonapp/tomaton-app/blob/main/README.md)).
- **The files in `tomaton/spec/` are generated**: change the definitions and run `npm run spec`; they are never edited by hand. A test fails when they are out of date. What a JSON Schema cannot say is carried in words under `x-tomaton`, and enforced by the validator.
- **A place that holds a type is read as the one form its `type` names**, not as a union of forms, because a failed union reports what every form disliked. A state is read the same way (`oneForm`).
- **There is no hand-written value checker.** Whether a value fits its declared type is checked with a schema Effect builds from the tomaton's own declaration (`types/value_schema.ts`).
- **The entry imports nothing of Node's own**, so an app's frontend may import it. Tests check it.
- **The four classes of `session/` are the only code here that holds state between calls.** Everything else is plain data with functions that return Effects, as [`CONVENTIONS.md`](CONVENTIONS.md) says of every package, which also says what may stay a plain function.

## Building and installing

- **The package is built to JavaScript and type declarations**, in `dist/`, which git ignores: `npm run build` (`tsc -p tsconfig.build.json`, which rewrites the `.ts` of each relative import to `.js`). `prepare` runs it, so npm builds the package when it installs it from git, and a clone is built by `npm install`. Node runs no `.ts` file inside `node_modules`, so an installed package runs what was built.
- What is built is `src/` without its tests, but for `test/pick_up.ts`, the entry `test`, and the helpers it gives. An installed package holds `dist/`, `spec/` and the guides: this README, `docs/`, `CONVENTIONS.md` and the READMEs of `src/` (`files`). So every relative link of a guide leads to a file that is there in `node_modules` too, which `test/markdown_links.test.ts` holds; a file an installed package does not hold, a source file or the security policy, is linked by its address on GitHub.
- **Each entry of `exports` names the built files, and the sources under the condition `tomatonapp-sources`.** A copy installed into `node_modules` is never resolved with it. A linked copy (a workspace, or `npm link`) is, so it runs from its sources with no build between an edit and its effect: whatever resolves the package there is told the condition ([`docs/architecture.md`](docs/architecture.md) says how, tool by tool). A tool that is not told it reads `dist/`, which is out of date or missing.
- **Its programs** (`bin`) are `tomaton-validate <file.json>...`, which checks a tomaton's JSON, and `tomaton-spec`, which writes the package's `spec/`; a usage line names the program. Installed, they run the built `cli/`, as `npm run tomaton:validate` does in a clone of [the devkit](https://github.com/tomatonapp/devkit/blob/main/README.md), where an app is made; in a clone of this package, `npm run validate` and `npm run spec` run their sources.

## Commands and tests

- In a clone, `npm install` installs what the package needs and builds it, and `npm run lint`, `npm run typecheck` and `npm test` are its three checks ([`CONVENTIONS.md`](CONVENTIONS.md)), which `.github/workflows/check.yml` runs on every push.
- `npm run validate -- <file.json>...` checks a tomaton's JSON. `npm run spec` writes `spec/`. `npm run build` builds the package. In the repository the packages are developed in, `npm run tomaton:validate` and `npm run tomaton:spec` run the same from its root.
- Every source file has a test file in a `test` folder beside it, named after it. Each folder's tests share one helper (for example `engine/test/tomaton.ts`, Pick Up, a small tomaton made to be run, one actor active at a time).
- The tests of other packages take what they share from the entry `@tomatonapp/tomaton/test`, by name: Pick Up; its agent (`agent/test/agent.ts`); Pick Up with everyone active at once; and `proceededInMemory` (`session/test/actors.ts`), a session proceeded in memory among agents. The session service's, the devkit's and the site's tests run Pick Up, and compare their records with a session proceeded straight through by `proceededInMemory`.
- Whole tomatons are in `tomaton/test/`: Odd Word (`odd-word.json`, and its agent, `odd-word.agent.json`), a tomaton written by hand for the validator's tests, which change it one mistake at a time, and no example of the format; the generated JSON Schema compared with the validator; Odd Word run to its result and run again from its seed.
- Not unit-tested: `cli/write_spec.ts`, which would overwrite the spec files.
