# How the packages fit together

A tomaton is an automaton that several actors act on: given an action, it changes its state by its rules and gives each actor their info. An actor is a person or an agent, and an agent is an automaton too: given info, it gives an action. A tomaton app is a tomaton with its agents, its frontend, its words and its pictures.

## The packages

Each package is a repository of its own, named as the package. A path that starts with a package's name (`tomaton/src/engine/`) is in that package's repository.

| Package | Repository | Holds |
|---|---|---|
| `@tomatonapp/tomaton` | [`tomaton`](../README.md) | the tomaton format, its validator, the engine that runs a tomaton, agents, and a session in memory |
| `@tomatonapp/tomaton-app` | [`tomaton-app`](https://github.com/tomatonapp/tomaton-app/blob/main/README.md) | what an app holds, its checks and its build, and the guide to [writing an app](https://github.com/tomatonapp/tomaton-app/blob/main/docs/writing-an-app.md) |
| `@tomatonapp/session-service` | [`session-service`](https://github.com/tomatonapp/session-service/blob/main/README.md) | a session kept in a SQLite database and proceeded one call at a time |
| `@tomatonapp/session-controller` | [`session-controller`](https://github.com/tomatonapp/session-controller/blob/main/README.md) | the site's side of a room, in the browser |
| `@tomatonapp/devkit` | [`devkit`](https://github.com/tomatonapp/devkit/blob/main/README.md) | an app served and run on this computer |

The site, which serves apps to everyone, is built on the same packages. Its code is not among them.

## What depends on what

- Nothing in `tomaton/` imports another package.
- `tomaton-app/` and `session-service/` each depend on `tomaton/`.
- `session-controller/` depends on nothing of ours: it declares the shapes it reads of a session and an app, and the devkit's tests check that theirs fit.
- `devkit/` depends on `tomaton-app/`, `session-service/` and `session-controller/`, and its source imports nothing of `tomaton/` itself.
- The site depends on `tomaton-app/`, `session-service/` and `session-controller/`.
- **A package names another by its repository** (`"@tomatonapp/tomaton": "github:tomatonapp/tomaton"`), so that whoever installs one has npm fetch the others, and so does `npm install` in a clone of the devkit, where an app is made.
- **Each package is built when it is installed**, since Node runs no `.ts` file of a copy in `node_modules`: `prepare` runs the build, so npm builds a package it installs from git (each package's `README.md`, "Building and installing"). Each entry of `exports` names the built files, and the sources under the condition `tomatonapp-sources`.
- **Developed together, the packages are linked and read from their sources**, as workspaces of one repository or by `npm link`. A link is a folder outside `node_modules`, so Node runs its `.ts` sources as they are, since imports end in `.ts`. Each tool is told the condition, so that nothing reads a build and an edit of a package's sources takes effect with none:
  - Node, by `--conditions=tomatonapp-sources`, in `NODE_OPTIONS` or as `node-options` of an `.npmrc`, which holds for every `npm run`, `npm test` and `npx` started there; a bare `node` started by hand is not told;
  - TypeScript, by `customConditions` in each `tsconfig.json` that reaches a package, an app's included;
  - Vitest, by `ssr.resolve.conditions` in each `vitest.config.ts`, which adds the condition where Node reads the packages from their sources and not otherwise;
  - Vite, by `resolve.conditions`: the devkit's, which serves its pages from their sources and builds them, sets it when Node reads the session controller from its sources;
  - esbuild, which bundles an app's frontend, by the conditions Node was started with.
- **A package's build does not wait for the builds of the packages it imports**: it reads them through their links (`preserveSymlinks`), from their sources, so linked packages may all be built at once.
- **An installed copy has no sources**, only what its build wrote: TypeScript, told the condition, takes its built files when the sources are not there, and Node, esbuild, Vite's build and Vitest, which would not, are never told it where the packages are installed, the devkit's Vite and each package's Vitest included, since they follow Node. So a clone of one package alone, with the others installed from their repositories, needs no condition and no `.npmrc`.
- **Each package's test of its entries checks that every `@tomatonapp/…` entry it imports is read from its sources where that package is linked**, since a tool that was not told the condition would read a `dist/` silently, out of date or missing; and from its build where it is installed. A package is linked where its folder in `node_modules` is a link.
- **The main entries of `tomaton/`, `tomaton-app/` and `session-service/` import nothing of Node's own**, so a Worker or an app's frontend may import them. What needs Node is in one folder of each (`tomaton/src/cli/`, `tomaton-app/src/cli/`, `session-service/src/node/`), and tests check it.

## A session, from the engine to the frame

Each layer knows only what it needs, and hands the rest to the one above it.

1. **The engine** ([`tomaton/src/engine/`](../src/engine/README.md)) runs a checked tomaton: four functions over a session state, changing nothing they are given, with no clock, no storage and no randomness but the seed it is given. The same tomaton, seed and actions always give the same session.
2. **A session in memory** ([`tomaton/src/session/`](../src/session/README.md)): the runner, the action sequencer, the agent actor and the recorder. The sequencer gathers the actions of a scene and performs it; the recorder writes the record of the session. Each is stored as plain JSON and resumed from it.
3. **The session service** ([`session-service/`](https://github.com/tomatonapp/session-service/blob/main/README.md)) keeps those values in SQLite tables, resumes them for each call and has them proceed, each call in one transaction.
4. **The keeper**: the devkit, or a room on the site. It knows who each actor is (a person or an agent, and their name), asks each agent when the scene waits for it, performs a scene once it is ready, and holds a call to its time where it has one.
5. **The session controller** ([`session-controller/`](https://github.com/tomatonapp/session-controller/blob/main/README.md)), in the browser, follows a room over its socket, sends a person's action as a request, and plays the views in the frame.
6. **The frame** ([`frame.md`](https://github.com/tomatonapp/tomaton-app/blob/main/docs/frame.md)) is the app's own frontend, which draws each view and asks a person for the action.

## What holds across them

- **Who takes part, when each actor is asked and when a scene is performed are the keeper's.** The engine and the session classes know an actor by its index, and the session service's tables do too; which actors have an agent is the keeper's to know.
- **A time limit wraps a call from outside.** Neither the app, the engine nor the session service knows of a time; the keeper holds a call to its time and rolls it back once the time has passed ([`devkit/README.md`](https://github.com/tomatonapp/devkit/blob/main/README.md), "A session in a database").
- **What stays on the server**: a session state, the whole record of a session, and the seeds while the session goes on, since a seed that leaks gives away every draw still to come. An actor is shown their own views only, and the audience's may be shown to anyone ([`tomaton/src/session/README.md`](../src/session/README.md), "The record of a session").
- **What an actor knows comes from its info, and a view is only for the animation.** An agent reads its info and nothing else, and a person's UX offers actions from the info, never from the view.
- **A session stored and resumed between every action gives the same record as one proceeded straight through.** The tests of `tomaton/src/session/`, of the session service and of the devkit check it.

## Tests that cross packages

A package gives the tests of the others what its own tests share by an entry of its own, `test`, which they import by name and never by a path:

- `@tomatonapp/tomaton/test` (`tomaton/src/test/pick_up.ts`): Pick Up, the small tomaton of the engine's tests, one actor active at a time, which the session service's, the devkit's and the site's tests run; its agent; Pick Up with everyone active at once, for a test of several actors sending for one scene; and `proceededInMemory`, a session proceeded in memory among agents, which those tests compare their records with.
- `@tomatonapp/tomaton-app/test` (`tomaton-app/src/test/test_app.ts`): the small app made from Pick Up and its agent, which the devkit's and the site's tests serve.

And one test holds packages to each other: `devkit/src/test/messages_agree.test.ts`, which compiles the session controller's file of messages, found by its entry `@tomatonapp/session-controller/messages`, with an app's generated frontend types, to check that the two say the same, and that the session service's `LiveSession` fits the session controller's.
