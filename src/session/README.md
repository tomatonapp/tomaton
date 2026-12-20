# `tomaton/src/session/`: a session in memory

This folder holds a session in memory: the runner, the sequencer that holds it, the agent actor, and the recorder beside them. These four classes are the only code in `tomaton/` that holds state between calls. Their methods return Effects. They stay classes: closures and bare data were tried for them and dropped, so they are not converted again. The package as a whole is in [`tomaton/README.md`](../../README.md).

**Not this folder's**: who takes part, when each actor is asked, and when a scene is performed. Those are whoever keeps the session's: the session service's calls and the keeper that makes them ([`session-service/README.md`](https://github.com/tomatonapp/session-service/blob/main/README.md), [`docs/architecture.md`](../../docs/architecture.md)).

## Where things are

| File | Holds |
|---|---|
| `tomaton_runner.ts` | `TomatonRunner`: a tomaton and its session state, and nothing about who takes part |
| `action_sequencer.ts` | `ActionSequencer`: each actor's state, the actions submitted, the scene, the scene limit |
| `session_progress.ts` | what the sequencer says of how a session proceeds |
| `agent_actor.ts` | `AgentActor`: an agent as an actor, with the context and random state it kept |
| `session_record.ts` | the record of a session, and `SessionRecorder` |
| `shown_session.ts` | a record cut down to what one actor, or the audience, may see |
| `resumes.ts` | how the four classes are stored and resumed |

## Who knows what

- **Only one thing watches anything**: the recorder watches the sequencer's progress. The sequencer watches nothing; an actor watches nothing and holds no store.
- No actor sees what another sent. The sequencer and the actors do not know of each other.
- The sequencer does not know whether an actor is an agent or a person. A person is no class: whoever keeps the session knows which actors have an agent.
- The sequencer knows nothing of views. They go from the engine to the recorder, through the runner.
- The runner's session state stays inside: `stored` is the one way to it.

## A scene

- **Scenes are counted from 1.** Scene 0 is the start, before any scene. Once the session is over, `scene` is one more than the scenes performed.
- An actor is asked with its `ActorState` and gives back one `TomatonAction`. **There is no sending nothing**: an actor who is not active is not asked, and an actor who passes sends an action that says so.
- `submit({ actorIndex, scene, action })` keeps what an actor sends and applies nothing. `isSceneReady` says whether the session is not over and every active actor has submitted.
- `performScene()` puts the actions in actor order, shuffles them from the sequencer's own `orderSeed`, and passes them to the runner one at a time, dropping any the tomaton refuses. So who submitted first does not matter. A scene is counted every time, also when the tomaton applied nothing.
- **The actors are asked once a scene**: each actor's state is worked out once the scene before was performed.
- **The scene limit is the sequencer's**: `sceneLimit` (`DEFAULT_SCENE_LIMIT`, 10,000) is given to `open` and `resume` and not stored. A session in which that many scenes were performed ends in failure, which stops actors that send to one another without end.
- **A failure ends a session**, however it comes: the tomaton's rules failed in `performScene`, an agent could not choose its action (`endSessionInFailure`), or the scene limit was reached. The actions applied before stand. A `SessionFailure` is `{ type: 'tomaton' | 'actor' | 'scene_limit', … }`.

Three names are built on "action" and no others: a `TomatonAction` is an action as it is sent, an `ActorAction` is one with the actor who sends it, and `SubmittedActions` is what the sequencer holds for the scene.

## How a session proceeds

The sequencer's `progressStore` says the session as a whole, one thing at a time, and holds no view: `start`; `scene { scene, actions }` for each scene performed, with the actions the tomaton applied in the order it applied them; then `end { scenes, result }`, or in its place `failed { scene, failure }`.

- The stores are Effect's `AtomRef`, the one reactive library `tomaton/` uses; no other is added. It is synchronous, and it does not tell its watchers of a value equal to the one it holds, so it is not used to pass on things that may repeat.
- **Whatever holds a store has a name that ends in `Store`.**
- A store holds only the last thing, so whoever wants the whole session watches it before anyone sends anything.

## The record of a session

A `SessionRecord` is what is kept to play a session back without running the tomaton again: a list of lines in the order things happened, written as JSON Lines (`toJsonLines`). Every line has a `type`: `start`, a `scene` for each scene performed, `end` or `failed`, and last, once the session is over, `secret` (every seed).

- **The order is part of the format.** A reader goes from the top, can stop anywhere, and finds a line by its `type`.
- **A record names nobody.** The number of actors is the number of views of the `start` line.
- **No view is in a record twice.** The recorder keeps, for each actor and for the audience apart, each view that differs from the last it kept for them, compared as JSON.
- **A record holds no seed while its session goes on.** A seed that leaks gives away every draw still to come. Whoever keeps the session keeps the seeds, and adds `secretLineOf(seeds)` right after the `end` or `failed`, in the same write.
- **The whole record stays on the server**, like a session state: it holds every actor's view. An actor may be shown their own views only; the audience's may be shown to anyone.
- A session is given again by its `sessionSeed` and the actions of its `scene` lines (`actorActionsOf(record)`), through the engine alone. Nothing else keeps the actions: the runner keeps no list of them.
- `SessionRecorder` puts the record together from two sources: it is the engine's `ViewRecorder`, handed the views of each advance that ended well, and it watches the sequencer's `progressStore`. The two count the same, and it throws when they do not.
- An action the tomaton refused is in no line.
- A record is large and repetitive, so whoever keeps a finished one stores it compressed, as a file and not as a row of a database.

## A record as one actor or the audience sees it

A record is never handed to anyone whole. `shownSessionOf({ record, actorIndex })` cuts it down to what one actor, or the audience (`AUDIENCE`, -1), may see: a `ShownSession`.

- **Only the views are in it**: no action, not even the actor's own, because an action can say what the views hide. A viewer works out what happened from the change between two views.
- `failed` says the scene the session stopped in and not why, which names places in the tomaton's and the agents' JSON.
- It fails with `RecordRefused` (`not_an_actor`, `no_start`).
- Its two halves, `shownViewsOf` and `shownEndingOf`, work on any lines of a record. A `LiveSession` is made with them ([`session-service/README.md`](https://github.com/tomatonapp/session-service/blob/main/README.md)).

## Storing and resuming a session

The runner, the sequencer, the agent actor and the recorder are stored and resumed the same way: a `stored` getter gives one plain JSON value, described by an Effect schema (`SessionState`, `StoredActionSequencer`, `StoredAgentActor`, `StoredRecorder`), and a static `resume({ ..., stored })` makes the class again from it, **applying and asking nothing again**.

- Under each class a line `… satisfies Resumes<…>` makes the compiler refuse a class whose `resume` does not take what its `stored` gives (`resumes.ts`).
- What can be worked out from the runner is not stored: each actor's state is worked out on resuming. Nor is the progress, nor the scene limit, which whoever resumes gives again.
- Whoever resumes a session resumes the recorder first, resumes the sequencer with it and has it watch, and resumes each agent actor when it asks it.
- A stored value is read back with its schema before it is trusted, and stays on the server.
- **A session stored and resumed between every action gives the same record as one proceeded straight through.** This folder's, the session service's and the devkit's tests check it.

## Tests

The tests proceed a session among agents in memory with `proceededInMemory` (`test/actors.ts`): a sequencer, a recorder, agent actors, and a loop that asks each agent the scene waits for and performs the scene once it is ready.
