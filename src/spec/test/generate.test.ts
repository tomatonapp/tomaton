/** The text of the generated spec files, as the generator itself writes it. What a JSON Schema validator makes of them, and that the files on disk are the generated ones, is `tomaton/test/spec.test.ts`'s. */
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import {
	BUILT_IN_FUNCTIONS,
	LIMITS,
	MAX_CONTEXT_BYTES,
	MAX_EXPRESSION_LENGTH,
	MAX_TOMATON_BYTES,
	MAX_ACTORS,
	MAX_RUNNING_CONTEXT_BYTES,
	MAX_TRANSITIONS_TAKEN,
	MAX_VIEWS_PER_STOP,
	NAME_PATTERN,
	SCHEMA_VERSION,
	SYSTEM_VARIABLES,
} from '../../definitions/index.ts';
import { MAX_AGENT_BYTES, AGENT_VARIABLES } from '../../definitions/agent.ts';
import { CEL_RESERVED, CEL_TYPE_NAMES } from '../../names.ts';
import { specFiles } from '../generate.ts';

const files = Effect.runSync(specFiles);
const tomatonText = files['tomaton.schema.json'] ?? '';
const agentText = files['agent.schema.json'] ?? '';
const typeText = files['type.schema.json'] ?? '';
const tomaton = JSON.parse(tomatonText);
const agent = JSON.parse(agentText);
const type = JSON.parse(typeText);
const xTomaton = tomaton['x-tomaton'];
const agentXTomaton = agent['x-tomaton'];

/** Every object anywhere inside a JSON value, the value itself included. */
const objectsIn = (node: unknown): ReadonlyArray<Record<string, unknown>> => {
	if (Array.isArray(node)) {
		return node.flatMap(objectsIn);
	}
	if (typeof node !== 'object' || node === null) {
		return [];
	}
	return [node as Record<string, unknown>, ...Object.values(node).flatMap(objectsIn)];
};

describe('specFiles', () => {
	it('gives the three files of the spec, by name', () => {
		expect(Object.keys(files)).toEqual(['tomaton.schema.json', 'agent.schema.json', 'type.schema.json']);
	});

	it('gives the same text every time, so a file changes only when the format does', () => {
		expect(Effect.runSync(specFiles)).toEqual(files);
	});

	it.each(Object.entries(files))('%s is JSON indented with tabs, ending in one newline', (_name, text) => {
		expect(() => JSON.parse(text)).not.toThrow();
		expect(text).toBe(`${JSON.stringify(JSON.parse(text), null, '\t')}\n`);
	});

	it.each([tomaton, agent, type])('each says which JSON Schema it is written in, and has an `$id` that is its file name', (document) => {
		expect(document.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
		expect(Object.keys(files)).toContain(document.$id);
		expect(document.title).not.toBe('');
		expect(document.description).not.toBe('');
	});
});

describe('the type spec', () => {
	it('is any of the seven forms a type is declared in', () => {
		expect(type.anyOf).toHaveLength(7);
		const whichType = (form: any): string => form.properties.type?.enum[0] ?? '$ref';
		expect(type.anyOf.map(whichType)).toEqual(['string', 'integer', 'number', 'boolean', 'array', 'object', '$ref']);
	});

	it('describes each form, and refuses keywords it does not list', () => {
		for (const form of type.anyOf) {
			expect(form.description).not.toBe('');
			expect(form.additionalProperties).toBe(false);
		}
	});

	it('refers to itself wherever a type holds another type', () => {
		const [list, struct] = [type.anyOf[4], type.anyOf[5]];
		expect(list.properties.items).toEqual({ $ref: '#' });
		expect(struct.properties.properties.patternProperties[NAME_PATTERN]).toEqual({ $ref: '#' });
	});

	it('states the limits an author cannot exceed', () => {
		expect(type.anyOf[0].properties.maxLength).toMatchObject({ minimum: 0, maximum: LIMITS.maxLength });
		expect(type.anyOf[4].properties.maxItems).toMatchObject({ minimum: 0, maximum: LIMITS.maxItems });
		expect(type.description).toContain(`types nest at most ${LIMITS.nesting} levels deep`);
	});

	it('says in words what only the validator can check', () => {
		for (const rule of ['a `$ref` must name an entry', 'a type must not contain itself', 'every field of a struct must be listed in its `required`', 'a string needs `maxLength` or `enum`', '`minimum` must not be greater than `maximum`']) {
			expect(type.description).toContain(rule);
		}
	});

	it('has no map: an object is a struct', () => {
		expect(type.description).toContain('no map');
		expect(typeText).not.toContain('maxProperties');
		const struct = type.anyOf[5];
		expect(struct.properties.additionalProperties).toEqual({ type: 'boolean', enum: [false] });
		expect(struct.required).toEqual(['type', 'properties', 'additionalProperties']);
	});
});

describe('the tomaton spec', () => {
	it('requires the sections of a tomaton, and no others', () => {
		expect(tomaton.required).toEqual(['schemaVersion', 'actors', 'actionSchema', 'initialAction', 'initFunction', 'mainFunction']);
		expect(Object.keys(tomaton.properties)).toEqual(['schemaVersion', 'actors', '$defs', 'actionSchema', 'initialAction', 'initFunction', 'mainFunction']);
		expect(tomaton.additionalProperties).toBe(false);
	});

	it('says which version of the format it describes, as the one value `schemaVersion` may have', () => {
		expect(tomaton.properties.schemaVersion).toMatchObject({ type: 'number', enum: [SCHEMA_VERSION] });
		expect(tomaton.properties.schemaVersion.description).toContain('not the version of the tomaton itself');
	});

	it('requires every part of the main function', () => {
		expect(tomaton.properties.mainFunction.required).toEqual(['contextSchema', 'initialContext', 'states', 'viewSchema', 'view', 'infoSchema', 'info', 'result']);
	});

	it('requires the states of the init function, and nothing else in it', () => {
		expect(tomaton.properties.initFunction.required).toEqual(['states']);
		expect(tomaton.properties.initFunction.additionalProperties).toBe(false);
	});

	it('refers to the type spec, by its file name, wherever a type is declared', () => {
		const main = tomaton.properties.mainFunction.properties;
		expect(main.contextSchema.$ref).toBe('type.schema.json');
		expect(main.viewSchema.$ref).toBe('type.schema.json');
		expect(main.infoSchema.$ref).toBe('type.schema.json');
		expect(tomaton.properties.actionSchema.$ref).toBe('type.schema.json');
		expect(tomaton.properties.$defs.patternProperties[NAME_PATTERN]).toEqual({ $ref: 'type.schema.json' });
	});

	it('describes a state of the main function as any of its three forms, under one name', () => {
		const forms = tomaton.$defs.MainState.anyOf;
		expect(forms.map((form: any) => form.properties.type.enum[0])).toEqual(['transient', 'wait', 'final']);
		expect(tomaton.properties.mainFunction.properties.states.patternProperties[NAME_PATTERN]).toEqual({ $ref: '#/$defs/MainState' });
	});

	it('describes a state of the init function as a transient state or a final state, under a name of its own', () => {
		const forms = tomaton.$defs.InitState.anyOf;
		expect(forms.map((form: any) => form.properties.type.enum[0])).toEqual(['transient', 'final']);
		expect(tomaton.properties.initFunction.properties.states.patternProperties[NAME_PATTERN]).toEqual({ $ref: '#/$defs/InitState' });
	});

	it('requires `activeActors` and `next` of a state that waits', () => {
		const wait = tomaton.$defs.MainState.anyOf.find((form: any) => form.properties.type.enum[0] === 'wait');
		expect(wait.required).toEqual(['type', 'activeActors', 'next']);
		expect(Object.keys(wait.properties)).toEqual(['type', 'activeActors', 'assigns', 'showView', 'next']);
		expect(wait.properties.activeActors.$ref).toBe('#/$defs/Cel');
	});

	it('lets a transient state and a state that waits of the main function say `showView`, and no state of the init function', () => {
		const formOf = (forms: any[], type: string) => forms.find((form: any) => form.properties.type.enum[0] === type);
		expect(formOf(tomaton.$defs.MainState.anyOf, 'transient').properties.showView.$ref).toBe('#/$defs/Cel');
		expect(formOf(tomaton.$defs.MainState.anyOf, 'wait').required).not.toContain('showView');
		expect(formOf(tomaton.$defs.MainState.anyOf, 'final').properties).not.toHaveProperty('showView');
		expect(formOf(tomaton.$defs.InitState.anyOf, 'transient').properties).not.toHaveProperty('showView');
	});

	it('leaves no placeholder of the generator behind', () => {
		expect(Object.keys(tomaton.$defs).filter((name) => name.startsWith('Type') || name.endsWith('Encoded'))).toEqual([]);
		for (const text of [tomatonText, typeText]) {
			expect(text).not.toMatch(/\$defs\/Type/);
			expect(text).not.toMatch(/Encoded"/);
		}
	});

	it('writes each description beside what it describes, not wrapped in `allOf`', () => {
		// An `allOf` that holds something else is left as it is: the rule that no key of a value is `__proto__`.
		const wrapped = [tomaton, type].flatMap(objectsIn).flatMap((node) => (Array.isArray(node.allOf) ? (node.allOf as ReadonlyArray<Record<string, unknown>>) : []));
		expect(wrapped.flatMap((part) => Object.keys(part)).filter((key) => key === 'description' || key === '$ref')).toEqual([]);
		expect(wrapped.every((part) => JSON.stringify(part) === '{"not":{"const":"__proto__"}}')).toBe(true);
		expect(tomaton.properties.schemaVersion.description).toContain('The version of this format the tomaton is written in.');
		expect(tomaton.properties.mainFunction.properties.result.description).toContain('one score for each actor');
	});

	it('describes every key an author can write', () => {
		const undescribed = (properties: Record<string, any>) => Object.entries(properties).filter(([, schema]) => typeof schema.description !== 'string').map(([key]) => key);
		expect(undescribed(tomaton.properties)).toEqual([]);
		expect(undescribed(tomaton.properties.mainFunction.properties)).toEqual([]);
		expect(undescribed(tomaton.properties.initFunction.properties)).toEqual([]);
		for (const form of [...tomaton.$defs.MainState.anyOf, ...tomaton.$defs.InitState.anyOf]) {
			expect(undescribed(form.properties)).toEqual([]);
		}
	});

	it('marks every expression as CEL, through one definition', () => {
		expect(tomaton.$defs.Cel).toMatchObject({ type: 'string', format: 'cel', minLength: 1, maxLength: MAX_EXPRESSION_LENGTH });
		const main = tomaton.properties.mainFunction.properties;
		expect(main.result.$ref).toBe('#/$defs/Cel');
		expect(main.view.patternProperties[NAME_PATTERN]).toEqual({ $ref: '#/$defs/Cel' });
		expect(main.info.patternProperties[NAME_PATTERN]).toEqual({ $ref: '#/$defs/Cel' });
		const expressions = objectsIn(tomaton).filter((node) => node.$ref === '#/$defs/Cel');
		// A guard and the path and value of an assign in each form that has them, `activeActors`, a view field, an info field and the result.
		expect(expressions.length).toBeGreaterThanOrEqual(9);
	});

	it('states the limits the schema checks', () => {
		expect(tomaton.properties.actors.properties.max).toMatchObject({ minimum: 1, maximum: MAX_ACTORS });
		expect(tomaton.properties.mainFunction.properties.states.maxProperties).toBe(500);
		expect(tomaton.properties.initFunction.properties.states.maxProperties).toBe(500);
	});

	it('refuses a map, null and `hiddenWhen` by having no place for them', () => {
		expect(tomatonText).not.toContain('hiddenWhen');
		expect(tomatonText).not.toContain('"functions"');
		expect(tomatonText).not.toContain('"actions"');
		expect(objectsIn(tomaton).some((node) => node.type === 'null')).toBe(false);
	});
});

describe('what the tomaton spec says in words, under `x-tomaton`', () => {
	it('has the variables and the built-in functions exactly as the definitions state them', () => {
		expect(xTomaton.variables).toEqual(SYSTEM_VARIABLES);
		expect(xTomaton.builtInFunctions).toEqual(BUILT_IN_FUNCTIONS);
	});

	it('lists the names an author cannot use', () => {
		expect(xTomaton.namesNotAllowed.pattern).toBe(NAME_PATTERN);
		expect(xTomaton.namesNotAllowed.systemNames).toEqual(['actors', 'actorIndex', 'action', 'state', 'context', 'shuffle', 'random', 'sum']);
		expect(xTomaton.namesNotAllowed.celReservedWords).toEqual([...CEL_RESERVED]);
		expect(xTomaton.namesNotAllowed.celTypeNames).toEqual([...CEL_TYPE_NAMES]);
		expect(xTomaton.namesNotAllowed.reservedStateName).toContain('`start` is the state each function of a tomaton begins in');
	});

	it('gives each rule a subject before a colon, each subject once', () => {
		const subjects = xTomaton.rules.map((rule: string) => rule.slice(0, rule.indexOf(':')));
		expect(subjects).toEqual([
			'Types',
			'Values',
			'Writing',
			'Nothing is absent',
			'Size',
			'Structs',
			'References',
			'The action',
			'Two functions',
			'The init function',
			'The main function',
			'Transient states',
			'Waiting',
			'Active actors',
			'Sending',
			'Actions against the rules',
			'Targets',
			'Functions',
			'Randomness',
			'Reading',
			'View',
			'Views shown',
			'Info',
			'Result',
			'Errors',
			'Running',
			'Names',
		]);
	});

	const ruleAbout = (subject: string): string => xTomaton.rules.find((rule: string) => rule.startsWith(`${subject}:`)) ?? '';

	it('states the sizes with the numbers the validator uses', () => {
		expect(ruleAbout('Size')).toContain(`${MAX_TOMATON_BYTES} bytes (1 MB)`);
		expect(ruleAbout('Size')).toContain(`${MAX_CONTEXT_BYTES} bytes (512 KB)`);
		expect(ruleAbout('Size')).toContain(`${MAX_RUNNING_CONTEXT_BYTES} bytes (1 MB)`);
		expect(ruleAbout('Transient states')).toContain(`at most ${MAX_TRANSITIONS_TAKEN} transitions`);
		expect(ruleAbout('References')).toContain(`at most ${LIMITS.nesting} levels deep`);
		expect(ruleAbout('Views shown')).toContain(`at most ${MAX_VIEWS_PER_STOP} times from one stop to the next`);
		expect(ruleAbout('Views shown')).toContain(`up to ${MAX_VIEWS_PER_STOP} views`);
	});

	it.each([
		['Nothing is absent', 'there is no map'],
		['Nothing is absent', 'there is no null'],
		['Nothing is absent', 'To shorten a list, assign it a filtered copy of itself'],
		['View', 'no field is ever left out'],
		['View', '`actorIndex` is -1 for the audience'],
		['Randomness', 'They are impure'],
		['Randomness', '`sum` is pure'],
		['Functions', 'a tomaton has no functions of its own'],
		['Result', 'A higher score is better'],
		['Result', 'not `actorIndex`'],
		['The action', 'a tomaton has one action'],
		['The action', "the tomaton's own expressions do not read it"],
		['Two functions', 'each has its own state names'],
		['The init function', 'it has at least one `final` state'],
		['The init function', 'No view is shown while it runs'],
		['The main function', 'its `start` is a `wait` state'],
		['The main function', 'read the action that started the advance, as `action`, and who sent it, as `actorIndex`'],
		['Transient states', 'the last transition of its `next` must have no guard'],
		['Waiting', 'the last transition names that state as its target'],
		['Waiting', '`activeActors` says whether that actor is active now'],
		['Active actors', 'before anyone has sent anything'],
		['Active actors', 'cannot read `actorIndex` or `action`'],
		['Active actors', 'each index must be an actor of the session'],
		['Active actors', 'it must name someone'],
		['Active actors', 'needs a way to pass'],
		['Sending', 'from an actor `activeActors` does not name'],
		['Sending', 'Every other action is applied'],
		['Actions against the rules', 'nothing refuses an action for what was sent with it'],
		['Actions against the rules', 'decides what an action that is not allowed costs'],
		['Actions against the rules', 'written to the context by the first'],
		['Reading', 'The init function and `activeActors` read neither'],
		['Views shown', 'shown to each whose view differs from the one they were last shown'],
		['Views shown', 'The start of a session shows everyone one'],
		['Views shown', 'left out, it is false'],
		['Views shown', 'a `showView` that gives true once more fails the tomaton'],
		['Views shown', 'wherever it is taken, fails whatever led there'],
		['Two functions', 'may have `showView`'],
		['Reading', '`showView`'],
		['Randomness', '`showView`'],
		['Info', 'never for the audience'],
		['Info', 'is not shown as the tomaton runs'],
		['Running', 'An action against the rules is not among them'],
		['Running', '`activeActors` does not name the actor'],
		['Running', 'names nobody'],
		['Running', 'either way nothing changes'],
		['Values', '`initialAction` must match `actionSchema`'],
		['Values', 'each time the tomaton stops'],
		['Values', 'back within them by then'],
		['Writing', 'a write never makes a list longer'],
		['Result', 'a session never ends without one'],
	])('the rule about %s says: %s', (subject, words) => {
		expect(ruleAbout(subject)).toContain(words);
	});

	it('mentions nothing the format no longer has', () => {
		const words = JSON.stringify(xTomaton);
		for (const gone of ['hiddenWhen', 'localContext', 'args.', 'helper', 'removes what is at', '`from`', '`on`', 'payload']) {
			expect(words).not.toContain(gone);
		}
	});

	it('says what is not decided yet', () => {
		expect(xTomaton.notDecidedYet).toHaveLength(1);
		// The limit of transitions taken is decided, and agents have a format of their own, so neither is on the list.
		expect(xTomaton.notDecidedYet.join(' ')).not.toContain('transitions');
		expect(xTomaton.notDecidedYet.join(' ')).not.toMatch(/agent/iu);
	});
});

describe('the agent spec', () => {
	const main = agent.properties.mainFunction;

	it('requires every section of an agent, and has no others', () => {
		expect(agent.required).toEqual(['schemaVersion', 'mainFunction']);
		expect(Object.keys(agent.properties)).toEqual(['schemaVersion', 'mainFunction']);
		expect(agent.additionalProperties).toBe(false);
	});

	it('requires every part of its main function, and has no others', () => {
		const parts = ['contextSchema', 'initialContext', 'states'];
		expect(main.required).toEqual(parts);
		expect(Object.keys(main.properties)).toEqual(parts);
		expect(main.additionalProperties).toBe(false);
	});

	it('describes a state as a transient state or a final state, and has no state that waits', () => {
		expect(main.properties.states.patternProperties[NAME_PATTERN]).toEqual({ $ref: '#/$defs/AgentState' });
		const whichType = (form: any): string => form.properties.type.enum[0];
		expect(agent.$defs.AgentState.anyOf.map(whichType)).toEqual(['transient', 'final']);
		expect(agentText).not.toContain('"wait"');
	});

	it('refers to the type spec for the type of its context', () => {
		expect(main.properties.contextSchema.$ref).toBe('type.schema.json');
	});

	it('requires the `action` of a final state, as CEL', () => {
		const final = agent.$defs.AgentState.anyOf.find((form: any) => form.properties.type.enum[0] === 'final');
		expect(final.required).toEqual(['type', 'action']);
		expect(final.properties.action.$ref).toBe('#/$defs/Cel');
	});

	it('has neither `getEventName` nor `payloads`: the final state gives the action', () => {
		expect(agentText).not.toContain('getEventName');
		expect(agentText).not.toContain('payloads');
	});

	it('describes every key an author can write', () => {
		const undescribed = (properties: Record<string, any>) => Object.entries(properties).filter(([, schema]) => typeof schema.description !== 'string').map(([key]) => key);
		expect(undescribed(agent.properties)).toEqual([]);
		expect(undescribed(main.properties)).toEqual([]);
		for (const form of agent.$defs.AgentState.anyOf) {
			expect(undescribed(form.properties)).toEqual([]);
		}
	});

	it('has no leftover placeholder, nor the states of a tomaton', () => {
		expect(Object.keys(agent.$defs).filter((name) => name.startsWith('Type') || name.endsWith('Encoded'))).toEqual([]);
		expect(Object.keys(agent.$defs)).not.toContain('MainState');
		expect(Object.keys(agent.$defs)).not.toContain('InitState');
		expect(Object.keys(tomaton.$defs)).not.toContain('AgentState');
	});
});

describe('what the agent spec says in words, under `x-tomaton`', () => {
	it('has the variables exactly as the definitions state them', () => {
		expect(agentXTomaton.variables).toEqual(AGENT_VARIABLES);
	});

	it('has the built-in functions of a tomaton and no other: an agent has no way to ask its tomaton about an action', () => {
		expect(agentXTomaton.builtInFunctions).toEqual(BUILT_IN_FUNCTIONS);
		expect(Object.keys(agentXTomaton.builtInFunctions)).toEqual(['shuffle', 'random', 'sum']);
	});

	it('gives each rule a subject before a colon, each subject once', () => {
		const subjects = agentXTomaton.rules.map((rule: string) => rule.slice(0, rule.indexOf(':')));
		expect(subjects).toEqual(['Belonging', 'Being asked', 'What it reads', 'Knowing the rules', 'States', 'Memory', 'The action', 'Randomness', 'Size', 'Failing', 'Errors']);
	});

	const ruleAbout = (subject: string): string => agentXTomaton.rules.find((rule: string) => rule.startsWith(`${subject}:`)) ?? '';

	it('states the limits with the numbers the code uses', () => {
		expect(ruleAbout('States')).toContain(`at most ${MAX_TRANSITIONS_TAKEN} transitions taken for one question`);
		expect(ruleAbout('States')).toContain('at most 500 states,');
		expect(agent.properties.mainFunction.properties.states.maxProperties).toBe(tomaton.properties.mainFunction.properties.states.maxProperties);
		expect(ruleAbout('Size')).toContain(`${MAX_AGENT_BYTES} bytes (1 MB)`);
		expect(ruleAbout('Size')).toContain(`${MAX_CONTEXT_BYTES} bytes (512 KB)`);
		expect(ruleAbout('Size')).toContain(`${MAX_RUNNING_CONTEXT_BYTES} bytes (1 MB)`);
	});

	it.each([
		['Belonging', 'An agent has no `$defs` of its own'],
		['Belonging', "the `action` of a final state have the type of the tomaton's `actionSchema`"],
		['Being asked', 'it is active'],
		['What it reads', "It cannot read the tomaton's context, its view"],
		['Knowing the rules', 'Nothing tells it whether an action is allowed'],
		['Knowing the rules', 'decides itself what an action against the rules costs'],
		['States', 'There is no `wait`'],
		['States', 'An agent has no init function'],
		['Memory', 'kept from one question to the next'],
		['Memory', 'each question starts from the context the last one left'],
		['The action', 'there is no sending nothing'],
		['The action', 'An expression cannot build a struct'],
		['The action', "checked against the tomaton's `actionSchema` before it is sent"],
		['The action', 'Whether the action is one the rules allow is not checked'],
		['Randomness', "apart from the session's"],
		['Size', 'the context is checked when the agent reaches a final state'],
		['Failing', 'the context does not fit its type when it reaches a final state'],
		['Failing', 'nothing is sent'],
	])('the rule about %s says: %s', (subject, words) => {
		expect(ruleAbout(subject)).toContain(words);
	});

	it('says what is not decided yet', () => {
		expect(agentXTomaton.notDecidedYet).toHaveLength(3);
		// An agent's context is kept between two questions, so memory is not on the list.
		expect(agentXTomaton.notDecidedYet.join(' ')).not.toContain('Memory');
		expect(agentXTomaton.notDecidedYet.join(' ')).toContain('Looking ahead');
	});
});
