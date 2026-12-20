/** What the package gives to code outside it. */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Effect, Schema } from 'effect';
import { describe, expect, it } from 'vitest';
import packageJson from '../../package.json' with { type: 'json' };
import oddWordJson from '../../test/odd-word.json' with { type: 'json' };
import oddWordAgentJson from '../../test/odd-word.agent.json' with { type: 'json' };
import * as tomaton from '../index.ts';
import { pickUp, proceededInMemory, taker } from './pick_up.ts';

/** Whether a file's text imports from one of Node's own modules (`node:fs`, `node:path`, ...). */
const isImportingFromNode = (file: string): boolean => /(?:\bfrom|\bimport)\s*\(?\s*['"]node:/.test(readFileSync(file, 'utf8'));

/** Every source file of the package in `folder` and the folders inside it, by its path from `folder`; the `test` folders, which hold tests and their helpers, are left out. */
const sourceFilesIn = (folder: string): ReadonlyArray<string> =>
	readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts') && !file.split(sep).includes('test'));

/** Every file of the package that `entry` imports, and that those import, `entry` included: what an import of `entry` loads. */
const filesReachedFrom = (entry: string): ReadonlySet<string> => {
	const reached = new Set<string>();
	const toVisit = [entry];
	for (let file = toVisit.pop(); file !== undefined; file = toVisit.pop()) {
		if (!reached.has(file)) {
			reached.add(file);
			const imported = [...readFileSync(file, 'utf8').matchAll(/from '(\.{1,2}\/[^']+\.ts)'/g)].map((found) => join(dirname(file), found[1] ?? ''));
			toVisit.push(...imported);
		}
	}
	return reached;
};

/**
 * Performs scenes while the agent actors send: each agent the scene waits for is
 * asked with its state and submits what it sends, and the scene is performed
 * once it is ready. Stops when the session is over or waits for someone with
 * no agent actor (`undefined` in `actors`).
 */
const proceedWhileAgentsSend = ({ sequencer, actors }: { readonly sequencer: tomaton.ActionSequencer; readonly actors: ReadonlyArray<tomaton.AgentActor | undefined> }) =>
	Effect.gen(function* () {
		while (!sequencer.isOver) {
			for (const actorIndex of sequencer.actorsYetToSubmit) {
				const actor = actors[actorIndex];
				const state = sequencer.actorStates[actorIndex];
				if (actor !== undefined && state !== undefined) {
					yield* sequencer.submit({ actorIndex, scene: sequencer.scene, action: yield* actor.chooseAction(state) });
				}
			}
			if (!sequencer.isSceneReady) {
				return;
			}
			yield* sequencer.performScene();
		}
	});

describe('@tomatonapp/tomaton', () => {
	it('exports the definitions, the checks, the engine, agents and a session in memory, with what each fails with', () => {
		expect(Object.keys(tomaton).sort()).toEqual(
			[
				'Definition',
				'TomatonFailed',
				'InvalidTomaton',
				'InvalidReason',
				'reasonsOf',
				'REFUSAL_REASONS',
				'Refused',
				'SessionState',
				'AUDIENCE',
				'readTomaton',
				'sendAction',
				'startSession',
				'validateTomaton',
				'viewOf',
				'infoOf',
				'AgentDefinition',
				'InvalidAgent',
				'AgentFailed',
				'chooseAgentAction',
				'readAgent',
				'DEFAULT_SCENE_LIMIT',
				'ActionSequencer',
				'TomatonRunner',
				'SessionRecorder',
				'StoredRecorder',
				'keptViewsOf',
				'actorActionsOf',
				'secretLineOf',
				'independentSeedsOf',
				'rootSeedCountOf',
				'rootSeedsOf',
				'SEEDS_REFUSALS',
				'Seeds',
				'SeedsRefused',
				'seedsOf',
				'toJsonLines',
				'ACTION_SEQUENCER_REFUSALS',
				'ActionSequencerRefused',
				'AgentActor',
				'ActorFailed',
				'StoredActionSequencer',
				'StoredAgentActor',
				'RECORD_REFUSALS',
				'RecordRefused',
				'checkIsActorOrAudience',
				'requireActorCount',
				'shownEndingOf',
				'shownSessionOf',
				'shownViewsOf',
			].sort(),
		);
	});

	it("reaches no file that imports from Node's own modules, so an app's frontend may import it", () => {
		const reached = filesReachedFrom(fileURLToPath(new URL('../index.ts', import.meta.url)));
		expect(reached.size).toBeGreaterThan(40);
		expect([...reached].filter(isImportingFromNode)).toEqual([]);
	});

	it("has no file outside cli/, the command line, that imports from Node's own modules", () => {
		const sourceFolder = fileURLToPath(new URL('..', import.meta.url));
		const outsideCli = sourceFilesIn(sourceFolder).filter((file) => !file.startsWith(`cli${sep}`));
		expect(outsideCli.length).toBeGreaterThan(60);
		expect(outsideCli.filter((file) => isImportingFromNode(join(sourceFolder, file)))).toEqual([]);
	});

	it('has one entry for code, and a second, `test`, for the tests of other packages: keeping a session between its actions is @tomatonapp/session-service, and keeping one as files the devkit; each names its built files, and its sources under the condition `tomatonapp-sources`', () => {
		expect(packageJson.exports).toEqual({
			'.': { 'tomatonapp-sources': './src/index.ts', types: './dist/index.d.ts', default: './dist/index.js' },
			'./test': { 'tomatonapp-sources': './src/test/pick_up.ts', types: './dist/test/pick_up.d.ts', default: './dist/test/pick_up.js' },
		});
	});

	it('names its programs by their built files, each of whose sources Node runs as a program', () => {
		expect(packageJson.bin).toEqual({ 'tomaton-validate': './dist/cli/validate.js', 'tomaton-spec': './dist/cli/write_spec.js' });
		const sourceFolder = fileURLToPath(new URL('..', import.meta.url));
		const programSources = Object.values(packageJson.bin).map((built) => join(sourceFolder, built.replace('./dist/', '').replace(/\.js$/, '.ts')));
		expect(programSources.map((file) => readFileSync(file, 'utf8').split('\n')[0])).toEqual(['#!/usr/bin/env node', '#!/usr/bin/env node']);
	});

	it('gives the tests of other packages, by its entry `test`, Pick Up and its agent as JSON the package reads, and a session of them proceeded in memory', () => {
		const read = Effect.runSync(tomaton.readTomaton(pickUp()));
		const agent = Effect.runSync(tomaton.readAgent({ tomaton: read, input: taker() }));
		const { sequencer } = proceededInMemory({ tomaton: read, agents: [agent, agent], seeds: tomaton.seedsOf({ seed: 1, actorCount: 2 }) });
		expect(sequencer.isOver).toBe(true);
	});

	it('runs a tomaton among agents through what it exports alone', () => {
		const proceeded = Effect.gen(function* () {
			const read = yield* tomaton.readTomaton(structuredClone(oddWordJson));
			const agent = yield* tomaton.readAgent({ tomaton: read, input: structuredClone(oddWordAgentJson) });
			const seeds = tomaton.seedsOf({ seed: 1, actorCount: 3 });
			const recorder = tomaton.SessionRecorder.open();
			const sequencer = yield* tomaton.ActionSequencer.open({ tomaton: read, actorCount: 3, seed: seeds.sessionSeed, orderSeed: seeds.orderSeed, recorder });
			recorder.watch(sequencer.progressStore);
			yield* proceedWhileAgentsSend({ sequencer, actors: seeds.actorSeeds.map((seed) => new tomaton.AgentActor({ agent, seed })) });
			return { runner: sequencer.runner, record: recorder.record };
		});
		const { runner, record } = Effect.runSync(proceeded);
		expect(runner.isOver).toBe(true);
		expect(tomaton.actorActionsOf(record)).toHaveLength(6);
		expect(Schema.is(tomaton.SessionState)(runner.stored)).toBe(true);
	});

	it('proceeds a session with a person through what it exports alone, stored as JSON and resumed between two actions', () => {
		const proceeded = Effect.gen(function* () {
			const read = yield* tomaton.readTomaton(structuredClone(oddWordJson));
			const agent = yield* tomaton.readAgent({ tomaton: read, input: structuredClone(oddWordAgentJson) });
			const seeds = yield* tomaton.independentSeedsOf({ actorCount: 3, rootSeeds: Array.from({ length: tomaton.rootSeedCountOf(3) }, (_, place) => place * 7919) });
			const recorder = tomaton.SessionRecorder.open();
			const sequencer = yield* tomaton.ActionSequencer.open({ tomaton: read, actorCount: 3, seed: seeds.sessionSeed, orderSeed: seeds.orderSeed, recorder });
			recorder.watch(sequencer.progressStore);
			const agentActors = [1, 2].map((actorIndex) => new tomaton.AgentActor({ agent, seed: seeds.actorSeeds[actorIndex] ?? [] }));
			yield* proceedWhileAgentsSend({ sequencer, actors: [undefined, ...agentActors] });
			const stored = JSON.parse(JSON.stringify({ sequencer: sequencer.stored, recorder: recorder.stored, agentActors: agentActors.map(({ stored }) => stored) }));
			const resumedRecorder = tomaton.SessionRecorder.resume({ stored: yield* Schema.decodeUnknownEffect(tomaton.StoredRecorder)(stored.recorder) });
			const resumed = yield* tomaton.ActionSequencer.resume({ tomaton: read, stored: yield* Schema.decodeUnknownEffect(tomaton.StoredActionSequencer)(stored.sequencer), recorder: resumedRecorder });
			resumedRecorder.watch(resumed.progressStore);
			// In Odd Word, an action sent while the actors discuss says that its actor is ready, whatever its target.
			yield* resumed.submit({ actorIndex: 0, scene: resumed.scene, action: { target: -1 } });
			yield* resumed.performScene();
			return { agentActors: stored.agentActors.map((kept: unknown) => Schema.is(tomaton.StoredAgentActor)(kept)), record: resumedRecorder.record };
		});
		const { agentActors, record } = Effect.runSync(proceeded);
		// The sequencer applies the actions of a scene in an order of its own, so they are compared by actor.
		const taken = tomaton.actorActionsOf(record).map(({ actorIndex, action }) => [actorIndex, action] as const);
		expect(agentActors).toEqual([true, true]);
		expect([...taken].sort(([one], [other]) => one - other)).toEqual([
			[0, { target: -1 }],
			[1, { target: -1 }],
			[2, { target: -1 }],
		]);
	});

	it('fails for an agent with the exported error, told apart by its tag', () => {
		const refused = Effect.gen(function* () {
			const read = yield* tomaton.readTomaton(structuredClone(oddWordJson));
			return yield* tomaton.readAgent({ tomaton: read, input: {} });
		});
		const error = Effect.runSync(Effect.flip(refused));
		expect(error).toBeInstanceOf(tomaton.InvalidAgent);
		expect(error._tag === 'InvalidAgent' && error.reasons.every(Schema.is(tomaton.InvalidReason))).toBe(true);
	});

	it('runs a tomaton through what it exports alone', () => {
		const oneAction = Effect.gen(function* () {
			const read = yield* tomaton.readTomaton(structuredClone(oddWordJson));
			const handed: Array<ReadonlyArray<tomaton.ViewsTaken>> = [];
			const recorder: tomaton.ViewRecorder = { recordViews: (viewsTaken) => handed.push(viewsTaken) };
			const started = yield* tomaton.startSession({ tomaton: read, actorCount: 3, seed: [1, 2, 3, 4], recorder });
			const next = yield* tomaton.sendAction({ tomaton: read, sessionState: started.sessionState, actorIndex: 0, action: { target: -1 }, recorder });
			return {
				next,
				handed,
				shown: yield* tomaton.viewOf({ tomaton: read, sessionState: next.sessionState, actorIndex: tomaton.AUDIENCE }),
				info: yield* tomaton.infoOf({ tomaton: read, sessionState: next.sessionState, actorIndex: 0 }),
			};
		});
		const { next, handed, shown, info } = Effect.runSync(oneAction);
		expect(Schema.is(tomaton.SessionState)(next.sessionState)).toBe(true);
		expect(handed.at(-1)?.at(-1)?.audienceView).toEqual(shown);
		expect(shown.ready).toEqual([true, false, false]);
		expect(info.voting).toBe(false);
	});

	it('fails in the engine with the exported errors, told apart by their tag', () => {
		const refused = Effect.gen(function* () {
			const read = yield* tomaton.readTomaton(structuredClone(oddWordJson));
			return yield* tomaton.startSession({ tomaton: read, actorCount: 99, seed: [1], recorder: { recordViews: () => undefined } });
		});
		const error = Effect.runSync(Effect.flip(refused));
		expect(error).toBeInstanceOf(tomaton.Refused);
		expect(error._tag === 'Refused' && tomaton.REFUSAL_REASONS.includes(error.reason)).toBe(true);
	});

	it('checks a tomaton through what it exports alone', () => {
		const definition: tomaton.Definition = Effect.runSync(tomaton.validateTomaton(structuredClone(oddWordJson)));
		expect(definition.schemaVersion).toBe(1);
		expect(Schema.is(tomaton.Definition)(definition)).toBe(true);
	});

	it('fails with the exported error, holding reasons of the exported shape', () => {
		const error = Effect.runSync(Effect.flip(tomaton.validateTomaton({})));
		expect(error).toBeInstanceOf(tomaton.InvalidTomaton);
		const reasons: ReadonlyArray<tomaton.InvalidReason> = error.reasons;
		expect(reasons.every(Schema.is(tomaton.InvalidReason))).toBe(true);
		expect(reasons.length).toBeGreaterThan(0);
	});
});
