/**
 * The spec: what an author reads to write a tomaton. The JSON Schema files in
 * `spec/` are generated here from the same definitions the validator checks
 * with.
 *
 * A JSON Schema can only describe the shape of the JSON, so this file adds,
 * in words, what the system provides to expressions and the rules that need
 * more than shape. They go into the tomaton schema and the agent schema under
 * `x-tomaton`, which is our own key and means nothing to a JSON Schema
 * validator.
 */
import { Effect, Schema } from 'effect';
import {
	BUILT_IN_FUNCTIONS,
	Definition,
	LIMITS,
	MAX_CONTEXT_BYTES,
	MAX_TOMATON_BYTES,
	MAX_RUNNING_CONTEXT_BYTES,
	MAX_TRANSITIONS_TAKEN,
	MAX_VIEWS_PER_STOP,
	InitStateForms,
	MainStateForms,
	NAME_PATTERN,
	SYSTEM_VARIABLES,
	TypeForms,
} from '../definitions/index.ts';
import { MAX_AGENT_BYTES, AGENT_VARIABLES, AgentDefinition, AgentStateForms } from '../definitions/agent.ts';
import { MAX_STATES } from '../definitions/state.ts';
import { CEL_RESERVED, CEL_TYPE_NAMES } from '../names.ts';

const RULES = [
	'Types: every CEL expression is type-checked against the schemas. The `guard` of a transition produces bool; `activeActors` produces list<int>; an assign\'s `value` produces the type found at its `path`; a field of `view` produces its type in `viewSchema`, and a field of `info` its type in `infoSchema`; `result` produces list<int>.',
	'Values: `initialContext` must match `contextSchema`, and `initialAction` must match `actionSchema`. Limits that depend on a value (`maxItems`, `maxLength`, `enum`, `minimum`, `maximum`) are checked again each time the tomaton stops: when it waits for its actors, and when it ends. A value may be outside them while the tomaton is running, as long as it is back within them by then. When it is not, whatever led there fails as a whole and nothing changes.',
	'Writing: an assign names the one place it changes with `path`, written as the CEL expression that reads that place. It starts at `context` and may only step into fields and pick items with `[...]`: `context.votes[actorIndex]`, `context.stocks[actorIndex].items`. Anything else, such as a function call or `+`, is not a place and is refused. CEL itself cannot build a struct, so a struct is changed field by field. Each `[...]` must give a whole number that picks an item the list has: a write never makes a list longer, and a field is written as `.name`, never as `["name"]`.',
	"Nothing is absent: every field of a struct is listed in its `required`, there is no map, and there is no null, so a value of a type has exactly one shape and an assign can change a value but never remove it. A tomaton that wants \"nothing here\" stores a value that says so, such as `-1` or `''`. To shorten a list, assign it a filtered copy of itself. For one value per actor, use a list with one item for each actor; for a fixed set of names, a struct with one field for each. The view, the info and the action are no exception: every field of each is always given.",
	`Size: a tomaton definition takes at most ${MAX_TOMATON_BYTES} bytes (1 MB), measured as JSON without whitespace in UTF-8. The context takes at most ${MAX_CONTEXT_BYTES} bytes (512 KB) measured the same way, at the start and each time the tomaton stops. While the tomaton is running it may grow to ${MAX_RUNNING_CONTEXT_BYTES} bytes (1 MB), checked each time a state has done its assigns; a tomaton that grows its data past that is stopped. The limits a type declares on its own values do not add up to this: a list of long strings can be a valid type and still be too large to hold.`,
	'Structs: `contextSchema`, `viewSchema`, `infoSchema` and `actionSchema` must each be a struct, written inline or as a `$ref` to one.',
	`References: a \`$ref\` must name an entry of \`$defs\`. A type must not contain itself, whether directly, through a list, or through other types, and types nest at most ${LIMITS.nesting} levels deep, counting the levels inside a type that is referred to. A reference may lead through at most ${LIMITS.nesting} other named types. A JSON Schema cannot follow a \`$ref\` inside the tomaton it checks, so this schema accepts such a tomaton and the validator refuses it.`,
	'The action: a tomaton has one action, of the type `actionSchema` declares, which every actor sends whenever the tomaton waits for them. A tomaton whose actors do different things gives the action a field that says which, and fields for what goes with each. `initialAction` is a whole action, which the tomaton\'s agents read (they can copy it, since an expression cannot build a struct); the tomaton\'s own expressions do not read it. A tomaton whose agents keep an action in their context declares the action in `$defs` and refers to it from `actionSchema`, so that an agent\'s `contextSchema` can name its type.',
	'Two functions: `initFunction` runs once, when a session starts, and `mainFunction` runs from then on. Each has `states`, with a state named `start` where it begins, and each has its own state names: a `target` names a state of the same function. Every state has a `type`, which says which form it is written in. A `transient` state has `assigns` and `next`. A `final` state has `assigns` and nothing after them. A `wait` state, in the main function only, has `activeActors` and `next`, and may have `assigns`. A `transient` and a `wait` state of the main function may have `showView`.',
	'The init function: its states are `transient` and `final`, and it has at least one `final` state. It runs from its `start` to a `final` state, which ends the init function, not the tomaton, and then the tomaton is in `start` of the main function. Its expressions read `context` and `actors`: no action has been sent yet. No view is shown while it runs.',
	"The main function: its states are `transient`, `wait` and `final`, and its `start` is a `wait` state, which is where every session first stops. A `final` state of the main function ends the session. Every state of the main function but `start` is entered only on from an action, so its `assigns` and `next` read the action that started the advance, as `action`, and who sent it, as `actorIndex`, besides `context` and `actors`.",
	`Transient states: a \`transient\` state never waits. On entering it, its \`assigns\` run and then its \`next\` is checked in order, and the last transition of its \`next\` must have no guard, so that it always leads somewhere: a \`transient\` and a \`wait\` state alike. Transient states that lead back to one another are how a tomaton loops. Each state entered is a transition taken, and the start of a session, the init function included, or one action, may take at most ${MAX_TRANSITIONS_TAKEN} transitions before the tomaton stops again; a tomaton that takes more is stopped, as probably going round without end.`,
	"Waiting: `wait` states are the only place a tomaton stops for its actors. Nothing runs on entering one. When an actor sends the action, `activeActors` says whether that actor is active now, then the state does what a `transient` state does on being entered: its `assigns` run, then its `next` is checked in order. As in a transient state, the last transition of its `next` must have no guard, so the action always leads somewhere: to go on waiting in the same state, the last transition names that state as its target (`{ \"target\": \"vote\" }` in the state `vote`). Coming back to it is entering it, where nothing runs, and the tomaton stops there again. A `wait` state is left only through an action.",
	"Active actors: every `wait` state has `activeActors`, which gives the actors who are active now as a list of actor indices: `[context.current]`, `actors`, `actors.filter(p, context.votes[p] == -1)`. It is worked out from `context` and `actors` alone, before anyone has sent anything, so it cannot read `actorIndex` or `action` and cannot call `shuffle` or `random`. That is what tells the system who a tomaton is waiting for. Who acts next belongs in `activeActors`, and so does anything else that decides whether an actor is active at all, whatever is sent: `context.rolled ? [] : [context.current]`. Each time the tomaton stops in a `wait` state its `activeActors` is worked out: each index must be an actor of the session, and it must name someone, because a state where nobody is active would never be left. An actor who may have nothing to do needs a way to pass, which is an action like any other.",
	'Sending: the action comes from one of the actors of the session. One sent when the session is over, from an actor `activeActors` does not name, or that does not match `actionSchema` is refused, and nothing changes. Every other action is applied.',
	"Actions against the rules: nothing refuses an action for what was sent with it, as long as it matches `actionSchema`. Actors are taken to know the rules, and the tomaton judges each action itself and decides what an action that is not allowed costs: it may change nothing, or count it against whoever sent it. A state's `assigns` run in order and each sees what the ones before it wrote, so a judgement that several of them need is written to the context by the first, and the later ones and the guards of `next` read it there: `context.allowed ? action.target : context.votes[actorIndex]`. What a type can say, such as the range of a number, is better said by `actionSchema`: what does not match it is refused before the tomaton sees it.",
	'Targets: a `target` must name a state of the same function.',
	'Functions: a tomaton has no functions of its own. An expression may call the built-ins listed here and the functions CEL itself has, such as `size`. `sum(list)` gives the total of a list of numbers and, being pure, may be called anywhere, a guard, the view and the info included. To give a value a name inside one expression, use `cel.bind(name, value, expression)`. To keep a value between expressions, write it to the context.',
	"Randomness: CEL has none. `shuffle` and `random` take their randomness from the session's seed, so a session can be given again from its seed and its accepted actions. They are impure: each call uses up part of the session's random sequence, so they may be called only in the `value` of an assign, anywhere inside that expression: `actors.map(p, random(1, 6))` gives each actor a number of their own. A guard, `activeActors`, `showView`, an assign's `path`, the view, the info and `result` cannot call them. `sum` is pure, so it is not restricted.",
	'Reading: `context` and `actors` can be read everywhere. `actorIndex` and `action` exist in the `assigns`, `showView` and `next` of every state of the main function, and `actorIndex` also in the view and the info. The init function and `activeActors` read neither. `state` exists in the view, the info and `result`, and is always the name of a state of the main function.',
	"View: every tomaton has a `view` and a `viewSchema`, with the same field names; each field of `view` is the CEL that gives its value. Nothing of the context is shown unless a field exposes it, and no field is ever left out. To keep something from an actor, give a value that says nothing, chosen by who asks or by the state: `state == 'reveal' ? context.odd : -1`, `actorIndex < 0 ? '' : context.words[actorIndex]`. That value must fit the field's type, so the type has to allow it. The view reads `context`, `actors`, `actorIndex` and `state`. `actorIndex` is -1 for the audience.",
	`Views shown: the view is what people watch the session by, and it is shown where the tomaton stops and wherever the tomaton says so on the way. The view is taken where the tomaton stops, and after each state of the main function whose \`showView\` gives true once its \`assigns\` have run and its \`next\` has chosen where to go (the \`wait\` state the action was sent in, and each \`transient\` state after it). An action that leads back to the \`wait\` state it was sent in stops there, so when that state's \`showView\` gives true the same view is taken twice, and the second is shown to nobody: write the condition the view is wanted under, such as the guard of the transition that leads on, to spare it. \`showView\` is a CEL expression giving a bool, read as a guard is, with \`action\` and \`actorIndex\`; left out, it is false. Each time the view is taken, the view of every actor and of the audience is worked out, with \`state\` the state that has just finished, and shown to each whose view differs from the one they were last shown: whoever records the session leaves out a view equal to the one before. Two views are compared as JSON. The view may be taken at most ${MAX_VIEWS_PER_STOP} times from one stop to the next, the stop's included: a \`showView\` that gives true once more fails the tomaton, so one action shows someone none, or up to ${MAX_VIEWS_PER_STOP} views. The start of a session shows everyone one, where the main function's \`start\` waits. A view that fails to evaluate, or does not fit \`viewSchema\`, wherever it is taken, fails whatever led there. A view is only for the animation: a frontend draws it and plays the view change from the one before, and nothing chooses an action from it.`,
	"Info: every tomaton has an `info` and an `infoSchema`, written as the view is: the same field names, and the CEL that gives each field. The info is what an actor chooses the action from: an agent reads it, and a person's frontend shows it, whether or not they are active now. It reads `context`, `actors`, `actorIndex` and `state`, and is worked out for an actor only, never for the audience. It is worked out where the tomaton stops, when it is asked for, and is not shown as the tomaton runs. It must show whatever the rules read that an actor may know. What an actor knows comes from its info, and from nothing else of the tomaton: an agent reads its info only, and a person's frontend offers actions from the info, never from the view. So everything an actor needs to choose its action is in its info, also when the view happens to show it too.",
	'Result: every tomaton has a `result`, worked out once when the tomaton reaches a final state and shown to everyone. It gives one score for each actor, a whole number, in the order of `actors`. A higher score is better. It reads `context`, `actors` and `state` but not `actorIndex`, so it is the same for everyone. That the list has exactly one number for each actor, each small enough for JSON to hold, is checked when the session ends: an action that would end the session with any other result fails, so a session never ends without one.',
	'Errors: a tomaton that breaks any rule here is refused, with the first rule it breaks.',
	"Running: when a tomaton runs, there are two ways for something not to happen, and either way nothing changes. An action that is not allowed now is refused: the session is over, it does not come from an actor, `activeActors` does not name the actor, or it does not match `actionSchema`. An action against the rules is not among them: the tomaton takes it and deals with it. And the tomaton itself can fail: an expression fails while it runs (an index outside its list, a division by zero, a guard that cannot be worked out), too many states are entered, the context grows too large or is outside its type when the tomaton stops, the tomaton stops to wait where `activeActors` names someone who is not an actor or names nobody, a `showView` gives true more often than the views allowed from one stop to the next, a view taken cannot be worked out, or the result is not one number for each actor. A failure is a mistake in the tomaton and is reported with where it is written.",
	'Names: a name an author chooses must match the pattern and must not be one of `namesNotAllowed`. A name in `$defs` must also have more than one letter and not be the name of one of CEL\'s own types.',
];

const NOT_DECIDED_YET = ['Events the platform sends by itself, such as time running out or an actor leaving.'];

const AGENT_RULES = [
	"Belonging: an agent is written for one tomaton and is read together with it. Its expressions are type-checked against that tomaton: `info` has the type of the tomaton's `infoSchema`, `initialAction` and the `action` of a final state have the type of the tomaton's `actionSchema`, and `contextSchema` may refer to the tomaton's `$defs` with `$ref`. An agent has no `$defs` of its own.",
	'Being asked: an agent is asked when the tomaton waits and it is active. It is asked for the action, and the action it gives is sent to the tomaton as that actor, like a person\'s action. Several actions in a row are several questions, each with the info as it is by then.',
	"What it reads: `info`, `initialAction`, `actorIndex`, `actors` and its own `context`, in every expression. `info` is the tomaton's info for its actor, what a person in its place chooses the action from; `initialAction` is the tomaton's. It cannot read the tomaton's context, its view, nor anything else a person in its place could not see. Of the tomaton, an agent reads its `info` and nothing else: everything an actor needs to choose its action is in its info, and a view is only for the animation.",
	"Knowing the rules: an agent is taken to know the rules of its tomaton. Nothing tells it whether an action is allowed: it works that out from `info`, as a person would, so `actors.filter(p, p != actorIndex)` is everyone the agent may vote for in a tomaton where nobody votes for themselves. The tomaton takes whatever the agent sends that matches its `actionSchema`, and decides itself what an action against the rules costs.",
	`States: an agent's states are under \`mainFunction.states\`, with a state named \`start\`, where it begins each time it is asked, and at least one \`final\` state. A state is \`transient\` or \`final\`, written as in a tomaton: \`assigns\`, then for a transient state \`next\`, whose last transition has no guard. There is no \`wait\`: an agent never waits for anyone. An agent has no init function. The limits are a tomaton's own: at most ${MAX_STATES} states, and at most ${MAX_TRANSITIONS_TAKEN} transitions taken for one question, as a tomaton may take for one action.`,
	"Memory: an agent's context is kept from one question to the next, and stored with the session. It starts from `initialContext` when the session is opened, and each question starts from the context the last one left. So an agent writes a working field before it reads it, where it wants it fresh, and copies `initialAction` into its context where it wants a fresh action to fill in.",
	"The action: every `final` state has `action`, one expression whose value is of the tomaton's action type, which is the action the agent sends. An agent always sends an action: there is no sending nothing. An expression cannot build a struct, so `action` gives an action the agent already holds: `initialAction`, or one it keeps in its context and has written field by field (`context.action`). The action is checked against the tomaton's `actionSchema` before it is sent: one outside the limits of its type is a failure of the agent, and nothing is sent. Whether the action is one the rules allow is not checked.",
	"Randomness: `shuffle` and `random` may be called in the `value` of an assign, as in a tomaton. They draw from a random state of the agent's own, apart from the session's: what an agent draws never changes what the tomaton will draw, and a session is still given again from its seed and its actions alone.",
	`Size: an agent definition takes at most ${MAX_AGENT_BYTES} bytes (1 MB), measured as JSON without whitespace in UTF-8, and \`initialContext\` at most ${MAX_CONTEXT_BYTES} bytes (512 KB). While an action is worked out the context may grow to ${MAX_RUNNING_CONTEXT_BYTES} bytes (1 MB). Since it is kept, the context is checked when the agent reaches a final state against the limits \`contextSchema\` declares on its values (\`maxItems\`, \`maxLength\`, ranges) and against ${MAX_CONTEXT_BYTES} bytes, as a tomaton's is when the tomaton stops.`,
	"Failing: when an agent's own rules fail while it is asked (an expression fails, too many states are entered, the action does not match `actionSchema`, the context does not fit its type when it reaches a final state), nothing is sent. The failure is reported with where it is written in the agent, and ends the session: a tomaton with an agent that fails cannot go on by itself, so an agent should be run against itself before it is used.",
	'Errors: an agent that breaks any rule here is refused when it is read, with the first rule it breaks. Types, values, writing, names and what `shuffle`, `random` and `sum` do are as in a tomaton: see `x-tomaton` in `tomaton.schema.json`.',
];

const AGENT_NOT_DECIDED_YET = [
	'Watching the session when it is not asked.',
	'Looking ahead: what the tomaton would look like after an action.',
	'How a published app says which agents it has, and how one takes part in a room.',
];

const TYPE_DESCRIPTION = `How a data type is declared in a tomaton: the form every schema in a tomaton takes (\`contextSchema\`, \`viewSchema\`, \`infoSchema\`, \`actionSchema\`, and each entry of \`$defs\`). It is a small subset of JSON Schema, chosen so that every accepted type has exactly one CEL type. Any keyword not listed for a form is refused, except \`description\`. There is no null, no union and no map: an object is always a struct. This schema checks one declaration at a time and cannot follow a \`$ref\`, so some rules are left to the validator: a \`$ref\` must name an entry of the tomaton's \`$defs\`; a type must not contain itself, directly, through a list, or through other types; every field of a struct must be listed in its \`required\`; types nest at most ${LIMITS.nesting} levels deep; a string needs \`maxLength\` or \`enum\`; and \`minimum\` must not be greater than \`maximum\`.`;

const JSON_SCHEMA_DRAFT = 'https://json-schema.org/draft/2020-12/schema';

const toJsonSchema = (schema: Schema.Top) => Schema.toJsonSchemaDocument(schema, { onExcessProperty: 'error' });

/** A place where a type is declared comes out of the generator as a reference to a definition named `Type`, the identifier of `CelSchema`. Each file replaces that with where "a type" is really described: the type file, or the file itself. */
const TYPE_REFERENCE = /"#\/\$defs\/Type\w*"/g;
const isTypePlaceholder = (definition: string): boolean => definition.startsWith('Type');

/**
 * Schemas written in one of several forms picked by `type` (`oneForm` in
 * `definitions/shared.ts`), by the name each has in the spec. The generator
 * cannot see inside one: it leaves an empty definition named
 * `<name>Encoded`. Each is described here as any of its forms.
 */
const ONE_FORM = { InitState: Object.values(InitStateForms), MainState: Object.values(MainStateForms), AgentState: Object.values(AgentStateForms) } as const;
const isOneFormPlaceholder = (definition: string): boolean => Object.keys(ONE_FORM).some((name) => definition === `${name}Encoded`);
const withOneFormNames = (text: string): string => Object.keys(ONE_FORM).reduce((result, name) => result.replaceAll(`"#/$defs/${name}Encoded"`, `"#/$defs/${name}"`), text);

/**
 * Writes flat what the generator wraps in `allOf`: a key's description
 * beside its schema, `{ ...schema, "allOf": [{ "description": ... }] }`, and
 * a described reference, `{ "allOf": [{ "$ref": ... }, { "description": ... }] }`.
 * Both mean the same written flat, which is easier to read.
 */
const flattenAllOf = (node: unknown): unknown => {
	if (Array.isArray(node)) {
		return node.map(flattenAllOf);
	}
	if (typeof node !== 'object' || node === null) {
		return node;
	}
	const { allOf, ...rest } = Object.fromEntries(Object.entries(node).map(([key, value]) => [key, flattenAllOf(value)]));
	if (allOf === undefined) {
		return rest;
	}
	const parts = allOf as ReadonlyArray<Record<string, unknown>>;
	const keys = [...Object.keys(rest), ...parts.flatMap((part) => Object.keys(part))];
	const mergeable = parts.every((part) => Object.keys(part).every((key) => key === 'description' || key === '$ref')) && new Set(keys).size === keys.length;
	return mergeable ? Object.assign(rest, ...parts) : { ...rest, allOf };
};

const toSpecText = ({ document, typeIsAt }: { readonly document: unknown; readonly typeIsAt: string }): string =>
	`${withOneFormNames(JSON.stringify(flattenAllOf(document), null, '\t')).replace(TYPE_REFERENCE, JSON.stringify(typeIsAt))}\n`;

const typeSpec = (): unknown => ({
	$schema: JSON_SCHEMA_DRAFT,
	$id: 'type.schema.json',
	title: 'Tomaton data type',
	description: TYPE_DESCRIPTION,
	...toJsonSchema(Schema.Union(Object.values(TypeForms))).schema,
});

/** A definition as a JSON Schema: its title and description, its shape, and the definitions the shape refers to. `oneForms` names the states it is written with, each described as any of its forms. */
const describedDefinition = ({ definition, oneForms }: { readonly definition: Schema.Top; readonly oneForms: ReadonlyArray<keyof typeof ONE_FORM> }) => {
	const { schema, definitions } = toJsonSchema(definition);
	const { title, description, ...shape } = schema;
	const described = oneForms.map((name) => ({ name, ...toJsonSchema(Schema.Union(ONE_FORM[name])) }));
	const allDefinitions = {
		...definitions,
		...Object.assign({}, ...described.map((form) => form.definitions)),
		...Object.fromEntries(described.map((form) => [form.name, form.schema])),
	};
	return { title, description, shape, $defs: Object.fromEntries(Object.entries(allDefinitions).filter(([name]) => !isTypePlaceholder(name) && !isOneFormPlaceholder(name))) };
};

const tomatonSpec = (): unknown => {
	const { title, description, shape, $defs } = describedDefinition({ definition: Definition, oneForms: ['InitState', 'MainState'] });
	return {
		$schema: JSON_SCHEMA_DRAFT,
		$id: 'tomaton.schema.json',
		title,
		description,
		...shape,
		$defs,
		'x-tomaton': {
			description: 'What the system provides to expressions, and the rules that publishing checks beyond the shape above.',
			variables: SYSTEM_VARIABLES,
			builtInFunctions: BUILT_IN_FUNCTIONS,
			namesNotAllowed: {
				pattern: NAME_PATTERN,
				systemNames: [...Object.keys(SYSTEM_VARIABLES), ...Object.keys(BUILT_IN_FUNCTIONS)],
				celReservedWords: [...CEL_RESERVED],
				celTypeNames: [...CEL_TYPE_NAMES],
				other: "Names of JavaScript's built-in object members, such as `constructor` and `toString`.",
				reservedStateName: '`start` is the state each function of a tomaton begins in.',
			},
			rules: RULES,
			notDecidedYet: NOT_DECIDED_YET,
		},
	};
};

const agentSpec = (): unknown => {
	const { title, description, shape, $defs } = describedDefinition({ definition: AgentDefinition, oneForms: ['AgentState'] });
	return {
		$schema: JSON_SCHEMA_DRAFT,
		$id: 'agent.schema.json',
		title,
		description,
		...shape,
		$defs,
		'x-tomaton': {
			description: 'What the system provides to the expressions of an agent, and the rules that reading one checks beyond the shape above.',
			variables: AGENT_VARIABLES,
			builtInFunctions: BUILT_IN_FUNCTIONS,
			rules: AGENT_RULES,
			notDecidedYet: AGENT_NOT_DECIDED_YET,
		},
	};
};

/** The text of every generated file in `spec/`, by file name. */
export const specFiles = Effect.sync(
	(): Readonly<Record<string, string>> => ({
		'tomaton.schema.json': toSpecText({ document: tomatonSpec(), typeIsAt: 'type.schema.json' }),
		'agent.schema.json': toSpecText({ document: agentSpec(), typeIsAt: 'type.schema.json' }),
		'type.schema.json': toSpecText({ document: typeSpec(), typeIsAt: '#' }),
	}),
);
