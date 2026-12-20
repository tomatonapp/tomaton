# `tomaton/src/engine/`: the engine

The engine runs a `ValidTomaton`. It is four functions, all Effects that change nothing they are given, with nothing kept between calls. It knows nothing of HTTP, storage or Cloudflare, and reads no clock and no source of randomness: the seed is given once, so the same tomaton, seed and actions always give the same session. The package as a whole is in [`tomaton/README.md`](../../README.md).

## The four functions

| Function | Gives |
|---|---|
| `startSession({ tomaton, actorCount, seed, recorder })` | where the tomaton stopped (`Stopped`, with the `sessionState`) |
| `sendAction({ tomaton, sessionState, actorIndex, action, recorder })` | the same, after one action |
| `viewOf({ tomaton, sessionState, actorIndex })` | an actor's view as the session stands |
| `infoOf({ tomaton, sessionState, actorIndex })` | an actor's info as the session stands |

- A **`SessionState`** (`session_state.ts`) is how a session stands as a whole, and everything a caller stores: `state`, `context`, `actorCount`, `random` and, once the session is over, `result`. **It must stay on the server.** An `ActorState` is how it stands for one actor.
- The views taken on the way are handed to `recorder`, a `ViewRecorder` (`views_taken.ts`), once the advance has ended well: every view in order, each time everyone's. Never for an advance that was refused or failed. The recorder is required.
- `is_active.ts` and `active_actors.ts` answer whether an actor is active now without sending anything. They are for `session/` and are not exported from the package.

## Two ways to fail

Either way the caller's session state is still the truth (`failure.ts`).

- **`Refused { reason, message }`**: what was asked is not allowed now. Wrong actor count, session over, sender not an actor, sender not active (`not_active`), an action that does not fit `actionSchema` (`invalid_action`), or a session state this tomaton could not have given. An action against the tomaton's rules is not among them: the tomaton applies it and deals with it.
- **`TomatonFailed { path, message }`**: the tomaton's own rules failed while running, with `path` pointing into the tomaton's JSON. Any expression that fails is `TomatonFailed`, never counted as false. It does not end the session: the action did not happen.

## How an advance works

- The context is converted to CEL's form once (`toCel`), every expression of the advance reads it in that form, and it is converted back once when the tomaton stops (`fromCel`).
- A session while the engine works on it is its **running state** (`RunningState`), taken up by `toRunningState` and given back by `toSessionState`. It never leaves the engine. An agent that is asked has a running state too, so its assigns run as a tomaton's do.
- An assign writes into a copy (`withValueAt` of `cel/convert.ts`): only what lies on the way to the place is copied. **A value in CEL's form is never changed in place.**
- An index must be inside its list: a write never makes a list longer.
- **The random state sits in a slot for the length of one synchronous evaluation** (`runDrawing` in `cel/cel.ts`), since the CEL library calls `shuffle` and `random` with their arguments and nothing else. It must never hold a state across a `yield*`.

## What is checked when

- **While a tomaton runs**: the size of the context after each state's assigns (`MAX_RUNNING_CONTEXT_BYTES`, 1 MB), and the number of transitions taken, one for each state entered (`MAX_TRANSITIONS_TAKEN`, 10,000, per call).
- **When the tomaton stops** (`toSessionState`): the context against its type's limits and `MAX_CONTEXT_BYTES` (512 KB); in a state that waits, its `activeActors` (each index an actor, and someone named, since a state where nobody is active is never left); in a final state the result; and the view of each actor and of the audience.
- So a value may be outside its type's limits in the middle of an advance, as long as it is back by the time the tomaton stops.
- Nothing bounds the work of one expression: the CEL library has no budget for that, and the platform's limits are the stop.

## Speed

The functions called for every assign of every state (`expressions.ts`, `assigns.ts`, `states.ts`) are written with `Effect.fnUntraced`, or as a plain pipe: `Effect.fn` measured about four times slower there. `Effect.fn('name')` is kept for the four entry points.
