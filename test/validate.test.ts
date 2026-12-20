import { describe, expect, it } from 'vitest';
import { type Case, type Draft, changed, initStates, mainStates as states, reasonLines, oddWord } from './helpers.ts';

/** The transient state of Odd Word's init function that deals, and the two states of its main function that wait: where the actors get ready, and the vote. */
const deal = (tomaton: Draft): Draft => initStates(tomaton).start;
const ready = (tomaton: Draft): Draft => states(tomaton).start;
const vote = (tomaton: Draft): Draft => states(tomaton).vote;
const IMPURE_ONLY_IN_ASSIGNS = '"shuffle" and "random" give a different result each time, so they can only be called in the "value" of an assign';

/** Runs each case: the change is applied to a valid tomaton, and exactly the expected reasons must come back. */
const check = (cases: ReadonlyArray<Case>): void => {
	it.each(cases)('%s', (_label, change, expected) => {
		expect(reasonLines(changed(change))).toEqual(expected);
	});
};

describe('a valid tomaton', () => {
	check([
		['the example in the spec has no reasons', () => {}, []],
		['an empty list fits any list', (tomaton) => deal(tomaton).assigns.push({ path: 'context.words', value: '[]' }), []],
		['a state that waits may leave out "assigns"', (tomaton) => delete ready(tomaton).assigns, []],
		['the "next" of a state that waits may read who sent the action and what was sent', (tomaton) => (vote(tomaton).next[0].guard = 'action.target == actorIndex'), []],
		['the last transition of a state that waits may lead back to it, or anywhere else', (tomaton) => (vote(tomaton).next = [{ guard: 'context.odd == 0', target: 'start' }, { target: 'reveal' }]), []],
		[
			'the last transition of a state that waits has no guard: an action always leads somewhere, back to the state itself to stay',
			(tomaton) => vote(tomaton).next.pop(),
			['mainFunction.states.vote.next: the last transition must have no "guard": it says where to go when no guard is true'],
		],
		['a value can be given a name inside one expression', (tomaton) => (vote(tomaton).assigns[0].value = 'cel.bind(target, action.target, target in actors && target != actorIndex ? target : -2)'), []],
		[
			'a transient state of the main function reads the action that started the advance, and who sent it',
			(tomaton) => {
				states(tomaton).count = { type: 'transient', assigns: [{ path: 'context.votes[actorIndex]', value: 'action.target in actors ? action.target : -2' }], next: [{ target: 'reveal' }] };
				vote(tomaton).next[0].target = 'count';
			},
			[],
		],
		['so does a final state of the main function', (tomaton) => states(tomaton).reveal.assigns.push({ path: 'context.odd', value: 'action.target == actorIndex ? context.odd : context.odd' }), []],
		['an init function with nothing to prepare is a final "start"', (tomaton) => (tomaton.initFunction = { states: { start: { type: 'final' } } }), []],
		[
			'a struct inside a list can be changed',
			(tomaton) => states(tomaton).reveal.assigns.push({ path: 'context.pairs[0].majority', value: "'plum'" }),
			[],
		],
	]);
});

describe('shape', () => {
	check([
		['an unknown key is refused', (tomaton) => (ready(tomaton).who = 'true'), ['mainFunction.states.start.who: unknown key']],
		['the main function is required', (tomaton) => delete tomaton.mainFunction, ['mainFunction: Missing key']],
		['the init function is required', (tomaton) => delete tomaton.initFunction, ['initFunction: Missing key']],
		['the init function holds nothing but its states', (tomaton) => (tomaton.initFunction.view = {}), ['initFunction.view: unknown key']],
		['the version of the format is required', (tomaton) => delete tomaton.schemaVersion, ['schemaVersion: Missing key']],
		['and must be the one this validator knows', (tomaton) => (tomaton.schemaVersion = 3), ['schemaVersion: Expected 1']],
		['the format before it, numbered 2, is not read', (tomaton) => (tomaton.schemaVersion = 2), ['schemaVersion: Expected 1']],
		['a tomaton has no name: its title is words for people, in an app', (tomaton) => (tomaton.name = 'Odd Word'), ['name: unknown key']],
		['min actors must not exceed max', (tomaton) => (tomaton.actors = { min: 5, max: 3 }), ['actors: "min" must not be greater than "max"']],
		['a tomaton needs the type of its action', (tomaton) => delete tomaton.actionSchema, ['actionSchema: Missing key']],
		['and its initial action', (tomaton) => delete tomaton.initialAction, ['initialAction: Missing key']],
		['a tomaton has one action, so no "actions" by name', (tomaton) => (tomaton.actions = {}), ['actions: unknown key']],
		['a tomaton needs a view', (tomaton) => delete tomaton.mainFunction.view, ['mainFunction.view: Missing key']],
		['a tomaton needs the type of its view', (tomaton) => delete tomaton.mainFunction.viewSchema, ['mainFunction.viewSchema: Missing key']],
		['the view must be a struct', (tomaton) => (tomaton.mainFunction.viewSchema = { type: 'integer' }), ['mainFunction.viewSchema: the view must be an object with "properties"']],
		['a tomaton needs info', (tomaton) => delete tomaton.mainFunction.info, ['mainFunction.info: Missing key']],
		['and the type of its info', (tomaton) => delete tomaton.mainFunction.infoSchema, ['mainFunction.infoSchema: Missing key']],
		['the info must be a struct', (tomaton) => (tomaton.mainFunction.infoSchema = { type: 'integer' }), ['mainFunction.infoSchema: the info must be an object with "properties"']],
		['a tomaton needs a result', (tomaton) => delete tomaton.mainFunction.result, ['mainFunction.result: Missing key']],
		['a tomaton has no functions of its own', (tomaton) => (tomaton.functions = {}), ['functions: unknown key']],
	]);

	it('refuses something that is not an object', () => {
		expect(reasonLines('a tomaton')).toHaveLength(1);
	});
});

describe('types and initial context', () => {
	check([
		['the context must be a struct', (tomaton) => (tomaton.mainFunction.contextSchema = { type: 'integer' }), ['mainFunction.contextSchema: the context must be an object with "properties"']],
		['the action must be a struct', (tomaton) => (tomaton.actionSchema = { type: 'integer' }), ['actionSchema: the action must be an object with "properties"']],
		['written inline or named in "$defs"', (tomaton) => (tomaton.actionSchema = tomaton.$defs.OddWordAction), []],
		[
			'a list needs a size limit',
			(tomaton) => delete tomaton.mainFunction.contextSchema.properties.words.maxItems,
			['mainFunction.contextSchema.properties.words.maxItems: Missing key'],
		],
		[
			'a size limit has an upper bound',
			(tomaton) => (tomaton.mainFunction.contextSchema.properties.words.maxItems = 5000),
			['mainFunction.contextSchema.properties.words.maxItems: Expected a value between 0 and 1000'],
		],
		[
			'a string needs a length limit or fixed values',
			(tomaton) => delete tomaton.$defs.WordPair.properties.majority.maxLength,
			['$defs.WordPair.properties.majority.maxLength: a string needs "maxLength", or "enum"'],
		],
		['a range must not be upside down', (tomaton) => (tomaton.$defs.Actor = { type: 'integer', minimum: 9, maximum: 1 }), ['$defs.Actor: "minimum" must not be greater than "maximum"']],
		[
			'a keyword outside the subset is refused',
			(tomaton) => (tomaton.$defs.WordPair.properties.majority.pattern = 'a'),
			['$defs.WordPair.properties.majority.pattern: unknown key'],
		],
		['"required" may not repeat a name', (tomaton) => tomaton.$defs.WordPair.required.push('majority'), ['$defs.WordPair.required: Expected an array with unique items']],
		[
			'a field of the action needs a supported type',
			(tomaton) => (tomaton.$defs.OddWordAction.properties.target = { type: 'whatever' }),
			['$defs.OddWordAction.properties.target.type: "type" must be one of "string", "integer", "number", "boolean", "array", "object"'],
		],
		[
			'a type cannot contain itself',
			(tomaton) => (tomaton.$defs.Node = { type: 'object', additionalProperties: false, properties: { next: { $ref: '#/$defs/Node' } } }),
			['$defs.Node.properties.next.$ref: the type "Node" refers to itself, and recursive types are not supported'],
		],
		[
			'a type cannot contain itself through a list',
			(tomaton) => (tomaton.$defs.Tree = { type: 'object', additionalProperties: false, properties: { children: { type: 'array', maxItems: 4, items: { $ref: '#/$defs/Tree' } } } }),
			['$defs.Tree.properties.children.items.$ref: the type "Tree" refers to itself, and recursive types are not supported'],
		],
		[
			'a type cannot contain itself through another type',
			(tomaton) => {
				tomaton.$defs.Hen = { type: 'object', additionalProperties: false, properties: { egg: { $ref: '#/$defs/Egg' } } };
				tomaton.$defs.Egg = { type: 'object', additionalProperties: false, properties: { hen: { $ref: '#/$defs/Hen' } } };
			},
			['$defs.Egg.properties.hen.$ref: the type "Hen" refers to itself, and recursive types are not supported'],
		],
		[
			'a reference must name an entry of "$defs"',
			(tomaton) => (tomaton.mainFunction.contextSchema.properties.odd = { $ref: '#/$defs/Nobody' }),
			['mainFunction.contextSchema.properties.odd.$ref: "$ref" must point to an entry of "$defs", written as "#/$defs/Name"'],
		],
		[
			'types nest at most 16 levels deep',
			(tomaton) => {
				let type: Draft = { type: 'integer' };
				for (let depth = 0; depth < 18; depth++) {
					type = { type: 'array', maxItems: 1, items: type };
				}
				tomaton.$defs.Deep = type;
			},
			[`$defs.Deep${'.items'.repeat(17)}: types may be nested at most 16 levels deep`],
		],
		[
			'JSON nested absurdly deep is refused without being read',
			(tomaton) => {
				let type: Draft = { type: 'integer' };
				for (let depth = 0; depth < 20_000; depth++) {
					type = { type: 'array', maxItems: 1, items: type };
				}
				tomaton.$defs.Deep = type;
			},
			[': a definition may be nested at most 64 levels deep'],
		],
		['a type must be an object', (tomaton) => (tomaton.mainFunction.contextSchema.properties.odd = 'integer'), ['mainFunction.contextSchema.properties.odd: expected a schema object']],
		['the initial context must match its type', (tomaton) => (tomaton.mainFunction.initialContext.odd = 'x'), ['mainFunction.initialContext.odd: Expected Actor']],
		[
			'the initial context must keep to the limits of its type',
			(tomaton) => (tomaton.mainFunction.initialContext.words = Array(9).fill('apple')),
			['mainFunction.initialContext.words: Expected a value with a length of at most 8'],
		],
		['the initial context has every required field', (tomaton) => delete tomaton.mainFunction.initialContext.odd, ['mainFunction.initialContext.odd: Missing key']],
		['the initial context has no field its type lacks', (tomaton) => (tomaton.mainFunction.initialContext.extra = 1), ['mainFunction.initialContext.extra: unknown key']],
		[
			'"__proto__" is not a key',
			(tomaton) => (tomaton.mainFunction.initialContext.words = JSON.parse('[{ "__proto__": 1 }]')),
			['mainFunction.initialContext.words.0.__proto__: unknown key'],
		],
		['the initial context is an object', (tomaton) => (tomaton.mainFunction.initialContext = []), ['mainFunction.initialContext: Expected object']],
		[
			'there is no null in the initial context',
			(tomaton) => (tomaton.mainFunction.initialContext.words = ['apple', null]),
			['mainFunction.initialContext.words.1: expected a string, a number, true or false, a list or an object; there is no null'],
		],
		['the initial action must match its type', (tomaton) => (tomaton.initialAction.target = 'x'), ['initialAction.target: Expected number']],
		['and keep to the limits of its type', (tomaton) => (tomaton.initialAction.target = 9), ['initialAction.target: Expected a value less than or equal to 7']],
		['the initial action has every field', (tomaton) => delete tomaton.initialAction.target, ['initialAction.target: Missing key']],
		['and no field its type lacks', (tomaton) => (tomaton.initialAction.extra = 1), ['initialAction.extra: unknown key']],
	]);
});

describe('names', () => {
	check([
		['a state may not be named after a CEL word', (tomaton) => (states(tomaton).return = { type: 'final' }), ['mainFunction.states.return: "return" cannot be used as a state name']],
		['nor a state of the init function', (tomaton) => (initStates(tomaton).return = { type: 'final' }), ['initFunction.states.return: "return" cannot be used as a state name']],
	]);
});

describe('states', () => {
	const ONE_OF_THREE = '"type" must be one of "transient", "wait", "final"';
	const ONE_OF_TWO = '"type" must be one of "transient", "final"';

	check([
		[
			'the main function needs a "start" state',
			(tomaton) => {
				states(tomaton).begin = states(tomaton).start;
				delete states(tomaton).start;
			},
			['mainFunction.states: there must be a state named "start"'],
		],
		[
			'and so does the init function',
			(tomaton) => {
				initStates(tomaton).begin = initStates(tomaton).start;
				delete initStates(tomaton).start;
			},
			['initFunction.states: there must be a state named "start"'],
		],
		[
			'the "start" of the main function must wait',
			(tomaton) => (states(tomaton).start = { type: 'transient', next: [{ target: 'vote' }] }),
			['mainFunction.states.start: "start" must be a state that waits ("type": "wait"): the tomaton is there when the init function has finished, and goes on only when an actor sends the action'],
		],
		['a state that waits needs "next": it is left only through it', (tomaton) => delete ready(tomaton).next, ['mainFunction.states.start.next: Missing key']],
		[
			'the init function needs a final state',
			(tomaton) => (initStates(tomaton).dealt = { type: 'transient', next: [{ target: 'start' }] }),
			['initFunction.states: there must be a state with "type": "final": the init function finishes only when it reaches one'],
		],
		['the init function never waits', (tomaton) => (initStates(tomaton).dealt = { type: 'wait', activeActors: 'actors' }), [`initFunction.states.dealt.type: ${ONE_OF_TWO}`]],
		['every state says what it is', (tomaton) => delete ready(tomaton).type, [`mainFunction.states.start.type: ${ONE_OF_THREE}`]],
		['"type" is one of three words', (tomaton) => (states(tomaton).reveal.type = 'finl'), [`mainFunction.states.reveal.type: ${ONE_OF_THREE}`]],
		['a state is an object', (tomaton) => (states(tomaton).start = 'wait'), ['mainFunction.states.start: expected an object with "type"']],
		['a transition must point at a state', (tomaton) => (deal(tomaton).next = [{ target: 'nowhere' }]), ['initFunction.states.start.next.0.target: there is no state named "nowhere"']],
		['of its own function: the init function cannot lead into the main function', (tomaton) => (deal(tomaton).next = [{ target: 'vote' }]), ['initFunction.states.start.next.0.target: there is no state named "vote"']],
		['nor the main function back into the init function', (tomaton) => (vote(tomaton).next[0].target = 'dealt'), ['mainFunction.states.vote.next.0.target: there is no state named "dealt"']],
	]);

	describe('a transient state', () => {
		check([
			['needs "next"', (tomaton) => delete deal(tomaton).next, ['initFunction.states.start.next: Missing key']],
			['needs a way out, so an empty "next" is refused', (tomaton) => (deal(tomaton).next = []), ['initFunction.states.start.next: Expected a value with a length of at least 1']],
			[
				'cannot end on a guarded transition',
				(tomaton) => (deal(tomaton).next = [{ guard: 'true', target: 'dealt' }]),
				['initFunction.states.start.next: the last transition must have no "guard": it says where to go when no guard is true'],
			],
			['names nobody who is active', (tomaton) => (deal(tomaton).activeActors = 'actors'), ['initFunction.states.start.activeActors: unknown key']],
			['shows no view: none is shown while the init function runs', (tomaton) => (deal(tomaton).showView = 'true'), ['initFunction.states.start.showView: unknown key']],
			['has no result of its own', (tomaton) => (deal(tomaton).result = '[1]'), ['initFunction.states.start.result: unknown key']],
		]);
	});

	describe('a state that waits', () => {
		check([
			['needs "activeActors"', (tomaton) => delete ready(tomaton).activeActors, ['mainFunction.states.start.activeActors: Missing key']],
			['has no actions by name', (tomaton) => (ready(tomaton).on = {}), ['mainFunction.states.start.on: unknown key']],
			['has no result of its own', (tomaton) => (vote(tomaton).result = '[1]'), ['mainFunction.states.vote.result: unknown key']],
			['leads only to states that exist', (tomaton) => (ready(tomaton).next[0].target = 'nowhere'), ['mainFunction.states.start.next.0.target: there is no state named "nowhere"']],
			['cannot have an empty "next"', (tomaton) => (ready(tomaton).next = []), ['mainFunction.states.start.next: Expected a value with a length of at least 1']],
			['may show the view once its assigns have run, as the vote does', (tomaton) => (ready(tomaton).showView = 'context.ready.all(r, r)'), []],
			['shows the view only for true or false', (tomaton) => (vote(tomaton).showView = 'action.target'), ['mainFunction.states.vote.showView: must produce bool, but produces int']],
		]);
	});

	describe('a final state', () => {
		check([
			['cannot have "next"', (tomaton) => (states(tomaton).reveal.next = [{ target: 'start' }]), ['mainFunction.states.reveal.next: unknown key']],
			['names nobody who is active', (tomaton) => (states(tomaton).reveal.activeActors = 'actors'), ['mainFunction.states.reveal.activeActors: unknown key']],
			['gives no action: that is an agent\'s final state', (tomaton) => (states(tomaton).reveal.action = 'context.odd'), ['mainFunction.states.reveal.action: unknown key']],
			['only ends the session: the result is said beside the view, not here', (tomaton) => (states(tomaton).reveal.result = '[1]'), ['mainFunction.states.reveal.result: unknown key']],
			['may have nothing but its type', (tomaton) => delete states(tomaton).reveal.assigns, []],
			['ends the init function, in the init function', (tomaton) => (initStates(tomaton).dealt.next = [{ target: 'start' }]), ['initFunction.states.dealt.next: unknown key']],
			['says no "showView": the view is shown where the tomaton stops anyway', (tomaton) => (states(tomaton).reveal.showView = 'true'), ['mainFunction.states.reveal.showView: unknown key']],
		]);
	});
});

describe('who is active', () => {
	check([
		['may be anyone', (tomaton) => (ready(tomaton).activeActors = 'actors'), []],
		['or nobody, as far as the validator can tell: only a tomaton that runs shows a dead end', (tomaton) => (ready(tomaton).activeActors = '[]'), []],
		['must be a list of actors', (tomaton) => (ready(tomaton).activeActors = '!context.ready[0]'), ['mainFunction.states.start.activeActors: must produce list<int>, but produces bool']],
		[
			'is decided before anyone sends, so it cannot read who did',
			(tomaton) => (ready(tomaton).activeActors = 'actors.filter(p, p == actorIndex)'),
			['mainFunction.states.start.activeActors: Unknown variable: actorIndex'],
		],
		['nor what was sent', (tomaton) => (vote(tomaton).activeActors = '[action.target]'), ['mainFunction.states.vote.activeActors: Unknown variable: action']],
		[
			'is checked before the assigns',
			(tomaton) => {
				vote(tomaton).activeActors = 'context.odd';
				vote(tomaton).assigns[0].value = "'nobody'";
			},
			['mainFunction.states.vote.activeActors: must produce list<int>, but produces int'],
		],
		// `activeActors` alone decides whether the action is applied, and the tomaton judges what was sent in its assigns and transitions.
		['a state that waits has no guard of its own', (tomaton) => (vote(tomaton).guard = 'action.target != actorIndex'), ['mainFunction.states.vote.guard: unknown key']],
	]);
});

describe('the action', () => {
	check([
		['has the fields of its type, and no other', (tomaton) => (vote(tomaton).assigns[0].value = 'action.cell'), ['mainFunction.states.vote.assigns.0.value: No such key: cell']],
		['a broken expression is reported where it is', (tomaton) => (vote(tomaton).next[0].guard = 'context.votes.all(v, v !='), ['mainFunction.states.vote.next.0.guard: Unexpected token: EOF']],
		['a misspelled field is caught', (tomaton) => (vote(tomaton).next[0].guard = 'context.vots.all(v, v != -1)'), ['mainFunction.states.vote.next.0.guard: No such key: vots']],
		['a transition must produce true or false', (tomaton) => (vote(tomaton).next[0].guard = 'action.target'), ['mainFunction.states.vote.next.0.guard: must produce bool, but produces int']],
	]);
});

describe('what an expression may read', () => {
	check([
		[
			'"actorIndex" exists only in the main function, the view and the info',
			(tomaton) => deal(tomaton).assigns.push({ path: 'context.odd', value: 'actorIndex' }),
			['initFunction.states.start.assigns.5.value: Unknown variable: actorIndex'],
		],
		['and so does "action": the init function runs before anyone sends', (tomaton) => deal(tomaton).assigns.push({ path: 'context.odd', value: 'action.target' }), ['initFunction.states.start.assigns.5.value: Unknown variable: action']],
		[
			'the "next" of the init function sees no action',
			(tomaton) => deal(tomaton).next.unshift({ guard: 'actorIndex == 0', target: 'dealt' }),
			['initFunction.states.start.next.0.guard: Unknown variable: actorIndex'],
		],
		['"state" exists only in the view, the info and the result', (tomaton) => (ready(tomaton).next[0].guard = "state == 'x'"), ['mainFunction.states.start.next.0.guard: Unknown variable: state']],
		['the initial action is for agents: the init function does not read it', (tomaton) => deal(tomaton).assigns.push({ path: 'context.odd', value: 'initialAction.target' }), ['initFunction.states.start.assigns.5.value: Unknown variable: initialAction']],
		['nor does the main function', (tomaton) => (vote(tomaton).assigns[0].value = 'initialAction.target'), ['mainFunction.states.vote.assigns.0.value: Unknown variable: initialAction']],
	]);
});

describe('function calls', () => {
	/** The assign in the final state of Odd Word. Its value is a bool. */
	const caught = (tomaton: Draft): Draft => states(tomaton).reveal.assigns[0];
	const CAUGHT = 'mainFunction.states.reveal.assigns.0.value';

	check([
		["a function of CEL's own can be called", (tomaton) => (caught(tomaton).value = 'size(context.votes) == 3'), []],
		['a tomaton has no functions of its own to call', (tomaton) => (caught(tomaton).value = 'votesFor(0) == 1'), [`${CAUGHT}: found no matching overload for 'votesFor(int)'`]],
		['"sum" gives the total of a list of whole numbers', (tomaton) => (caught(tomaton).value = 'sum(context.votes) == 1'), []],
		['or of a list of fractions, as a fraction', (tomaton) => (caught(tomaton).value = 'sum([0.5, 1.5]) == 2.0'), []],
		['the total has the type of the items', (tomaton) => (caught(tomaton).value = 'sum([0.5, 1.5]) == 2'), [`${CAUGHT}: no such overload: double == int`]],
		['"sum" takes numbers only', (tomaton) => (caught(tomaton).value = 'sum(context.words) == 1'), [`${CAUGHT}: found no matching overload for 'sum(list<string>)'`]],
		['"sum" is pure, so a guard may call it', (tomaton) => (vote(tomaton).next[0].guard = 'sum(context.votes) < 100'), []],
		['and so may the view', (tomaton) => (tomaton.mainFunction.view.myVote = 'sum(context.votes)'), []],
		['and the info', (tomaton) => (tomaton.mainFunction.info.voting = 'sum(context.votes) < 0'), []],
		['and the result', (tomaton) => (tomaton.mainFunction.result = 'actors.map(p, sum(context.votes))'), []],
	]);
});

describe('"shuffle" and "random"', () => {
	const odd = (tomaton: Draft): Draft => deal(tomaton).assigns[1];
	const ODD = 'initFunction.states.start.assigns.1.value';

	describe('what they take and give', () => {
		check([
			['"shuffle" takes a list', (tomaton) => (odd(tomaton).value = 'shuffle(context.odd)[0]'), [`${ODD}: found no matching overload for 'shuffle(int)'`]],
			['the result of "shuffle" has the type of its list', (tomaton) => (odd(tomaton).value = 'shuffle(actors)'), [`${ODD}: must produce int, but produces list<int>`]],
			['so an item of it has the type of an item', (tomaton) => (odd(tomaton).value = 'shuffle(actors)[0]'), []],
			['"random" needs both ends of its range', (tomaton) => (odd(tomaton).value = 'random(1)'), [`${ODD}: found no matching overload for 'random(int)'`]],
			['"random" needs whole numbers', (tomaton) => (odd(tomaton).value = "random('a', 6)"), [`${ODD}: found no matching overload for 'random(string, int)'`]],
			['the result of "random" is a whole number', (tomaton) => (deal(tomaton).assigns[3].value = 'random(0, 1)'), ['initFunction.states.start.assigns.3.value: must produce list<bool>, but produces int']],
		]);
	});

	describe('may be called in the value of an assign', () => {
		check([
			['in a transient state', (tomaton) => (odd(tomaton).value = 'random(0, 7)'), []],
			['anywhere inside the value, once for each actor here', (tomaton) => deal(tomaton).assigns.push({ path: 'context.votes', value: 'actors.map(p, random(0, 7))' }), []],
			['in a state that waits', (tomaton) => ready(tomaton).assigns.push({ path: 'context.odd', value: 'random(0, 7)' }), []],
			['in a final state', (tomaton) => states(tomaton).reveal.assigns.push({ path: 'context.odd', value: 'shuffle(actors)[0]' }), []],
		]);
	});

	describe('may be called nowhere else', () => {
		check([
			['not in who is active', (tomaton) => (ready(tomaton).activeActors = '[random(0, 2)]'), [`mainFunction.states.start.activeActors: ${IMPURE_ONLY_IN_ASSIGNS}`]],
			['not in the "next" of a state that waits', (tomaton) => (ready(tomaton).next[0].guard = 'random(0, 1) == 0'), [`mainFunction.states.start.next.0.guard: ${IMPURE_ONLY_IN_ASSIGNS}`]],
			[
				'not in the "next" of a transient state',
				(tomaton) => deal(tomaton).next.unshift({ guard: 'shuffle(actors)[0] == 0', target: 'dealt' }),
				[`initFunction.states.start.next.0.guard: ${IMPURE_ONLY_IN_ASSIGNS}`],
			],
			['not in the path of an assign', (tomaton) => (ready(tomaton).assigns[0].path = 'context.ready[random(0, 1)]'), [`mainFunction.states.start.assigns.0.path: ${IMPURE_ONLY_IN_ASSIGNS}`]],
			['not in the result', (tomaton) => (tomaton.mainFunction.result = 'actors.map(p, random(0, 9))'), [`mainFunction.result: ${IMPURE_ONLY_IN_ASSIGNS}`]],
			['not in the view', (tomaton) => (tomaton.mainFunction.view.odd = 'random(0, 7)'), [`mainFunction.view.odd: ${IMPURE_ONLY_IN_ASSIGNS}`]],
			['not in the info', (tomaton) => (tomaton.mainFunction.info.voting = 'random(0, 1) == 0'), [`mainFunction.info.voting: ${IMPURE_ONLY_IN_ASSIGNS}`]],
			[
				'a misplaced call with something else wrong is reported as CEL finds it',
				(tomaton) => (ready(tomaton).next[0].guard = "random('a', 1) == 0"),
				["mainFunction.states.start.next.0.guard: found no matching overload for 'random(string, int)'"],
			],
		]);
	});
});

describe('assigns', () => {
	const notAPlace = 'must name a place inside `context`: a field, or an item picked with [...], such as context.score or context.items[0]';
	/** The assign that picks the odd one: a whole number is written to `context.odd`. */
	const first = (tomaton: Draft): Draft => deal(tomaton).assigns[1];
	const markReady = (tomaton: Draft): Draft => ready(tomaton).assigns[0];
	const FIRST = 'initFunction.states.start.assigns.1';

	check([
		['the index of a path can be any expression', (tomaton) => (markReady(tomaton).path = 'context.ready[(actorIndex + 1) % size(actors)]'), []],
		['the field must exist', (tomaton) => (first(tomaton).path = 'context.oddd'), [`${FIRST}.path: No such key: oddd`]],
		['the value must have the type at the path', (tomaton) => (first(tomaton).value = "'me'"), [`${FIRST}.value: must produce int, but produces string`]],
		['a list is indexed by a whole number', (tomaton) => (markReady(tomaton).path = "context.ready['a']"), ["mainFunction.states.start.assigns.0.path: List index must be int, got 'string'"]],
		['the index reads only what exists at that place', (tomaton) => (first(tomaton).path = 'context.votes[action.target]'), [`${FIRST}.path: Unknown variable: action`]],
		['a path starts at "context"', (tomaton) => (first(tomaton).path = 'odd'), [`${FIRST}.path: Unknown variable: odd`]],
		['a path cannot be the whole context', (tomaton) => (first(tomaton).path = 'context'), [`${FIRST}.path: ${notAPlace}`]],
		['a sum is not a place', (tomaton) => (first(tomaton).path = 'context.odd + 1'), [`${FIRST}.path: ${notAPlace}`]],
		['a function call is not a place', (tomaton) => (first(tomaton).path = 'context.words.size()'), [`${FIRST}.path: ${notAPlace}`]],
		['a choice between places is not a place', (tomaton) => (first(tomaton).path = 'true ? context.odd : context.odd'), [`${FIRST}.path: ${notAPlace}`]],
		['"actors" cannot be written to', (tomaton) => (first(tomaton).path = 'actors[0]'), [`${FIRST}.path: ${notAPlace}`]],
		['a broken path is reported as CEL reports it', (tomaton) => (first(tomaton).path = 'context.odd['), [`${FIRST}.path: Unexpected token: EOF`]],
		[
			'a wrong path is reported before a wrong value',
			(tomaton) => {
				first(tomaton).path = 'context.oddd';
				first(tomaton).value = 'nope';
			},
			[`${FIRST}.path: No such key: oddd`],
		],
		['there is nowhere to write but the context', (tomaton) => (first(tomaton).path = 'localContext.i'), [`${FIRST}.path: Unknown variable: localContext`]],
		[
			'at most 50 assigns in one place',
			(tomaton) => {
				for (let count = 0; count < 50; count++) {
					deal(tomaton).assigns.push({ path: 'context.odd', value: '0' });
				}
			},
			['initFunction.states.start.assigns: Expected a value with a length of at most 50'],
		],
	]);
});

describe('nothing is ever absent', () => {
	const MAP = { type: 'object', maxProperties: 4, additionalProperties: { type: 'boolean' } };
	const LEFT_OUT = (field: string) => `"required" must list every field, and "${field}" is left out: a struct has no optional fields`;
	const assign = (written: { path: string; value: string }) => (tomaton: Draft): void => {
		deal(tomaton).assigns.push(written);
	};
	const VALUE = 'initFunction.states.start.assigns.5.value';

	check([
		[
			'a field of the context cannot be optional',
			(tomaton) => (tomaton.mainFunction.contextSchema.properties.note = { type: 'string', maxLength: 20 }),
			[`mainFunction.contextSchema.required: ${LEFT_OUT('note')}`],
		],
		['nor a field of a named type', (tomaton) => tomaton.$defs.WordPair.required.pop(), [`$defs.WordPair.required: ${LEFT_OUT('minority')}`]],
		['nor a field of the action', (tomaton) => (tomaton.$defs.OddWordAction.required = []), [`$defs.OddWordAction.required: ${LEFT_OUT('target')}`]],
		[
			'a map is not a type',
			(tomaton) => (tomaton.mainFunction.contextSchema.properties.flags = MAP),
			['mainFunction.contextSchema.properties.flags: an object must be a struct, with "properties": there is no map type. Use a list, or a struct with one field for each key'],
		],
		['null is not a value, so an assign cannot remove a field', assign({ path: 'context.odd', value: 'null' }), [`${VALUE}: must produce int, but produces null`]],
		['nor an item of a list', assign({ path: 'context.words[0]', value: 'null' }), [`${VALUE}: must produce string, but produces null`]],
		['a value that only might be null is refused by CEL itself', assign({ path: 'context.odd', value: 'context.odd == 0 ? null : 1' }), [`${VALUE}: Ternary branches must have the same type, got 'null' and 'int'`]],
		['a list is shortened by assigning it a filtered copy of itself', assign({ path: 'context.words', value: "context.words.filter(word, word != '')" }), []],
	]);
});

describe('result', () => {
	const result = (expression: string) => (tomaton: Draft): void => {
		tomaton.mainFunction.result = expression;
	};

	check([
		['is one whole number for each actor', result('actors.map(p, p == context.odd ? 3 : 0)'), []],
		['may read the state the session ended in', result("actors.map(p, state == 'reveal' ? 1 : 0)"), []],
		['is a list, not one number', result('1'), ['mainFunction.result: must produce list<int>, but produces int']],
		['is whole numbers', result("actors.map(p, 'ann')"), ['mainFunction.result: must produce list<int>, but produces list<string>']],
		['is the same for everyone, so it cannot read who is looking', result('actors.map(p, p == actorIndex ? 1 : 0)'), ['mainFunction.result: Unknown variable: actorIndex']],
		['cannot read an action', result('actors.map(p, action.target)'), ['mainFunction.result: Unknown variable: action']],
	]);
});

describe('view', () => {
	check([
		[
			'every field of "viewSchema" must be given',
			(tomaton) => delete tomaton.mainFunction.view.odd,
			['mainFunction.view: "viewSchema" declares the field "odd", but "view" does not give it'],
		],
		[
			'a view field must be declared in "viewSchema"',
			(tomaton) => (tomaton.mainFunction.view.secret = 'context.odd'),
			['mainFunction.view.secret: "secret" is not a field of "viewSchema"'],
		],
		['a field must produce its type', (tomaton) => (tomaton.mainFunction.view.odd = 'context.words'), ['mainFunction.view.odd: must produce int, but produces list<string>']],
		['whichever branch is taken', (tomaton) => (tomaton.mainFunction.view.odd = "state == 'reveal' ? context.odd : ''"), ["mainFunction.view.odd: Ternary branches must have the same type, got 'int' and 'string'"]],
		[
			'a field cannot be left out of the view: there is no "hiddenWhen"',
			(tomaton) => (tomaton.mainFunction.view.odd = { value: 'context.odd', hiddenWhen: "state != 'reveal'" }),
			['mainFunction.view.odd: Expected Cel'],
		],
		[
			'and every field of "viewSchema" is required, like any other struct',
			(tomaton) => tomaton.mainFunction.viewSchema.required.pop(),
			['mainFunction.viewSchema.required: "required" must list every field, and "oddCaught" is left out: a struct has no optional fields'],
		],
		['the view cannot read an action', (tomaton) => (tomaton.mainFunction.view.odd = 'action.target'), ['mainFunction.view.odd: Unknown variable: action']],
	]);
});

describe('info', () => {
	check([
		['every field of "infoSchema" must be given', (tomaton) => delete tomaton.mainFunction.info.myWord, ['mainFunction.info: "infoSchema" declares the field "myWord", but "info" does not give it']],
		['a field of the info must be declared in "infoSchema"', (tomaton) => (tomaton.mainFunction.info.odd = 'context.odd'), ['mainFunction.info.odd: "odd" is not a field of "infoSchema"']],
		['a field must produce its type', (tomaton) => (tomaton.mainFunction.info.voting = 'context.odd'), ['mainFunction.info.voting: must produce bool, but produces int']],
		[
			'and every field of "infoSchema" is required, like any other struct',
			(tomaton) => tomaton.mainFunction.infoSchema.required.pop(),
			['mainFunction.infoSchema.required: "required" must list every field, and "myWord" is left out: a struct has no optional fields'],
		],
		['may read whose it is and the state the tomaton is in', (tomaton) => (tomaton.mainFunction.info.voting = "state == 'vote' && context.votes[actorIndex] == -1"), []],
		['cannot read an action', (tomaton) => (tomaton.mainFunction.info.voting = 'action.target == 0'), ['mainFunction.info.voting: Unknown variable: action']],
	]);
});

describe('a type nested several levels deep: a list of lists of lists of cards', () => {
	/** Gives Odd Word a `tables` field of type list<list<list<Card>>>, with one card in it, then applies `change`. */
	const nested =
		(change: (tomaton: Draft) => void) =>
		(tomaton: Draft): void => {
			tomaton.$defs.Card = {
				type: 'object',
				additionalProperties: false,
				required: ['suit', 'rank'],
				properties: { suit: { type: 'string', enum: ['hearts', 'spades'] }, rank: { type: 'integer', minimum: 1, maximum: 13 } },
			};
			tomaton.mainFunction.contextSchema.properties.tables = {
				type: 'array',
				maxItems: 4,
				items: { type: 'array', maxItems: 4, items: { type: 'array', maxItems: 5, items: { $ref: '#/$defs/Card' } } },
			};
			tomaton.mainFunction.contextSchema.required.push('tables');
			tomaton.mainFunction.initialContext.tables = [[[{ suit: 'hearts', rank: 3 }]]];
			change(tomaton);
		};
	const table = (tomaton: Draft): Draft => tomaton.mainFunction.initialContext.tables[0];
	const assign = (written: { path: string; value: string }) => nested((tomaton) => deal(tomaton).assigns.push(written));
	const HAND = 'context.tables[0][0]';
	const CARD = `${HAND}[0]`;
	const LAST = 'initFunction.states.start.assigns.5';

	check([
		['is accepted with a starting value of that shape', nested(() => {}), []],
		['a value deep inside the initial context is checked', nested((tomaton) => (table(tomaton)[0][0].rank = 99)), ['mainFunction.initialContext.tables.0.0.0.rank: Expected a value less than or equal to 13']],
		['a field missing deep inside the initial context is found', nested((tomaton) => delete table(tomaton)[0][0].suit), ['mainFunction.initialContext.tables.0.0.0.suit: Missing key']],
		[
			'the size limit of an inner list is kept',
			nested((tomaton) => (table(tomaton)[0] = Array(6).fill({ suit: 'hearts', rank: 1 }))),
			['mainFunction.initialContext.tables.0.0: Expected a value with a length of at most 5'],
		],
		['an object where the inner list should be is refused', nested((tomaton) => (table(tomaton)[0] = { x: 1 })), ['mainFunction.initialContext.tables.0.0: Expected array']],
		['an expression can read all the way in', assign({ path: 'context.odd', value: `${CARD}.rank` }), []],
		['a field that is not there is caught at any depth', assign({ path: 'context.odd', value: `${CARD}.colour` }), [`${LAST}.value: No such key: colour`]],
		['the type found deep inside is the type that counts', assign({ path: 'context.odd', value: `${CARD}.suit` }), [`${LAST}.value: must produce int, but produces string`]],
		['an assign can write to a place deep inside', assign({ path: `${CARD}.rank`, value: '5' }), []],
		['and its value must have the type found there', assign({ path: `${CARD}.rank`, value: "'five'" }), [`${LAST}.value: must produce int, but produces string`]],
		['an assign can replace a whole inner list', assign({ path: HAND, value: `${HAND}.filter(card, card.rank > 3)` }), []],
		['but not with a list of something else', assign({ path: HAND, value: '[1, 2]' }), [`${LAST}.value: must produce list<Card>, but produces list<int>`]],
	]);
});

describe('size', () => {
	const firstReason = (change: (tomaton: Draft) => void): string => reasonLines(changed(change))[0] ?? 'valid';
	/** Gives Odd Word a `notes` field that may hold 1,000 strings of 1,000 characters, and fills it with `count` of them. */
	const notes = (count: number) => (tomaton: Draft): void => {
		tomaton.mainFunction.contextSchema.properties.notes = { type: 'array', maxItems: 1000, items: { type: 'string', maxLength: 1000 } };
		tomaton.mainFunction.contextSchema.required.push('notes');
		tomaton.mainFunction.initialContext.notes = Array(count).fill('x'.repeat(1000));
	};

	it('a tomaton definition takes at most 1 MB', () => {
		expect(firstReason((tomaton) => (tomaton.$defs.Actor.description = 'x'.repeat(1_048_576)))).toMatch(/^: a tomaton definition may take at most 1048576 bytes as JSON without whitespace, and this one takes \d+$/);
	});

	it('characters outside ASCII count for the bytes they take', () => {
		expect(firstReason((tomaton) => (tomaton.$defs.Actor.description = 'あ'.repeat(400_000)))).toMatch(/^: a tomaton definition may take at most 1048576 bytes/);
	});

	it('the initial context takes at most 512 KB, whatever its type allows', () => {
		expect(firstReason(notes(500))).toBe('valid');
		expect(firstReason(notes(600))).toMatch(/^mainFunction.initialContext: the context may take at most 524288 bytes as JSON without whitespace, and this one takes \d+$/);
	});

});

describe('several mistakes at once', () => {
	it('stops at the first one', () => {
		const tomaton = oddWord();
		deal(tomaton).assigns[1].value = "'me'";
		vote(tomaton).next[0].target = 'nowhere';
		tomaton.mainFunction.view.odd = "'nobody'";
		expect(reasonLines(tomaton)).toEqual(['initFunction.states.start.assigns.1.value: must produce int, but produces string']);
	});

	it('lists everything wrong with the shape of the JSON, because one schema finds it all at once', () => {
		const tomaton = oddWord();
		tomaton.nope = 1;
		delete tomaton.actionSchema;
		deal(tomaton).assigns[0].value = "'me'";
		expect(reasonLines(tomaton)).toEqual(['nope: unknown key', 'actionSchema: Missing key']);
	});
});
