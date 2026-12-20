# Conventions

How code is written in every package of Tomaton: `tomaton`, `tomaton-app`, `session-service`, `session-controller` and `devkit`. Each package's `README.md` says what holds in that package beside these; how the packages fit together is in [`docs/architecture.md`](docs/architecture.md).

## The three checks

A change is done when all three pass, in the package it changes and in those that depend on it:

- `npm run lint`: Biome with one rule, that an `if`, an `else` or a loop has a block, written over several lines. Biome's formatter is off, and `--write` is never used: its fix puts the braces on one line.
- `npm run typecheck`: TypeScript over the package's sources and tests.
- `npm test`: the package's tests, with Vitest.

## Effect

- **A function returns an Effect unless it has a reason not to.** What stays plain:
  - what a library calls and expects a plain answer from: schema builders, predicates, CEL's callbacks, constructors;
  - conversions wrapped once inside one CEL call;
  - small pure helpers.
- **A function gives back a real value or fails.** It never returns `undefined` to mean "this went wrong": what goes wrong fails the Effect.
- **A class is for the few long-lived things that hold state and react to one another**, such as the four of `tomaton/src/session/`. Errors are classes too. Everything else is plain data with functions that return Effects.
- **A service is only for something any depth of the code may need** without each layer handing it down. A value one step computes for the next is an argument.
- The session controller and the pages of the devkit are React, with Effect where it makes a file plainer.

## Writing code

- **Named arguments**: a function with two or more parameters takes them as one object, so every call shows the name of each argument.
- **Descriptive names**: a name says what a function does or what a variable holds, so that a call explains itself without opening the function.
- **One function, one thing**: each function does one thing, at one level of detail.
- **Existing terms are kept**: one thing has one word, the one the code already has for it, and never a synonym.
- **Concise comments**: a comment states the responsibility of what it is on, in a sentence or two, and nothing that the name, the types or git already say. A comment that is not at the rule yet is brought to it when a change touches the code it is on.
- **Imports end in `.ts`**, so that Node runs the sources without a build.
- **Chained calls are written one to a line.** The repository has no formatter.

## Tests

- **Every source file has a test file of its own**, in a `test` folder beside it and named after it. A change to a file comes with a change to its test file.
- Each folder's tests share one helper where they need the same things, such as a small tomaton made to be run.

## Words

The concept is an automaton, told to people as the theatre: a tomaton is a script that reacts, its actors perform their actions scene by scene, and the one with the highest score is the best performer.

- A **tomaton** is acted on by **actors**, each a person or an **agent**. An actor sends an **action**; the tomaton applies it by its **rules**.
- A **session** is one go of a tomaton from its start to its end, made of **scenes**. Whoever is shown it and is none of its actors is its **audience**.
- A **tomaton app**, or **app**, is a tomaton with its agents, its frontend, its words and its pictures. A frontend draws on a **stage**.
- The **result** is one score for each actor, a whole number, and a higher score is better.

The words of games are not used in code, in the format or in a guide: game, play, player, NPC, match, board game, win, opponent, turn. An app's own title, rules and words may use them. What stays: others' words that look alike (Vitest's `toMatch`, a browser's `play()`), "play" and "pause" of a session's playback, and "turn" as an everyday verb.

## Documentation

- **A folder's guide is its `README.md`**, an overview of what a reader cannot quickly learn from the code itself:
  - what the folder is for, and what is not its to do;
  - where things are: its files or folders, a line each;
  - what holds there: the rules the code must keep, each with its reason;
  - its commands and how it is tested.
- It does not walk through each function: the code and its comments say that.
- **It says what holds now**, with no history and no dates: not what a name was before, nor when something was added or removed.
- What several packages share is in one of them: this file and `docs/architecture.md` in `tomaton`, and the frame and the guide to writing an app in `tomaton-app`'s `docs/`.
- When a change alters what a guide describes, the guide is changed with it.
