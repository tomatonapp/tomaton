/** Checking an agent definition against the tomaton it is for. */
import { Effect } from 'effect';
import { MAX_AGENT_BYTES, AgentDefinition } from '../definitions/agent.ts';
import { decode } from '../invalid_reason.ts';
import { checkDepth } from '../validator/index.ts';
import { checkStoredSize } from '../validator/stored_size.ts';
import type { ValidTomaton } from '../validator/valid_tomaton.ts';
import { InvalidAgent } from './failure.ts';
import { readAgentTypes } from './agent_types.ts';
import { checkAgentRules } from './rules.ts';
import { assembleAgent } from './valid_agent.ts';

/** The steps of reading an agent, in order. Each fails as the tomaton's validator does, which they share most of their checks with. */
const readChecked = Effect.fnUntraced(function* ({ tomaton, input }: { readonly tomaton: ValidTomaton; readonly input: unknown }) {
	yield* checkDepth(input);
	yield* checkStoredSize({ value: input, limit: MAX_AGENT_BYTES, path: '', what: 'an agent definition' });
	const definition = yield* decode({ schema: AgentDefinition, value: input });
	const types = yield* readAgentTypes({ tomaton, definition });
	const agent = yield* assembleAgent({ tomaton, definition, types });
	yield* checkAgentRules(agent);
	return agent;
});

/** Reads `input`, the JSON an author wrote for an agent, for `tomaton`. Succeeds with the agent as it is asked for actions, or fails with `InvalidAgent` at the first thing wrong. */
export const readAgent = Effect.fn('readAgent')(function* (given: { readonly tomaton: ValidTomaton; readonly input: unknown }) {
	return yield* readChecked(given).pipe(Effect.mapError(({ reasons }) => new InvalidAgent({ reasons })));
});
