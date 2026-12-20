/**
 * What the system provides to a tomaton's expressions: variables it fills in,
 * and functions an expression can call. The validator reads the names and
 * the functions' signatures; the spec prints all of it.
 */

export const SYSTEM_VARIABLES = {
	actors: {
		provides:
			'The actor indices, always [0, 1, ..., n - 1] for a session with n actors. Set when the session starts and never changes. The number of actors is size(actors).',
		type: 'list<int>',
		readableIn: ['the init function', 'the main function', 'view', 'info', 'result'],
		writable: 'no',
	},
	actorIndex: {
		provides:
			'In the states of the main function, the index of the actor who sent the action. In the view and in `info`, the index of the actor who looks; -1 in the view for the audience, who take no part. Added by the system, never taken from what an actor sends.',
		type: 'int',
		readableIn: ['the `assigns` and `next` of the states of the main function', 'view', 'info'],
		writable: 'no',
	},
	action: {
		provides: 'The action the actor sent, of the type of `actionSchema`. Every state of the main function is entered after an action, so it is the action that started the advance.',
		type: '`actionSchema`',
		readableIn: ['the `assigns` and `next` of the states of the main function'],
		writable: 'no',
	},
	state: {
		provides: "The name of the state of the main function the tomaton is in.",
		type: 'string',
		readableIn: ['view', 'info', 'result'],
		writable: 'no',
	},
	context: {
		provides: "The tomaton's data, as it is now.",
		type: '`mainFunction.contextSchema`',
		readableIn: ['the init function', 'the main function', 'view', 'info', 'result'],
		writable: 'only by `assigns`',
	},
} as const;

/**
 * The functions the system provides, the only ones a tomaton can call besides
 * CEL's own. `signatures` is how CEL is told about each, once for every type
 * it takes; `A` stands for any type. A `pure` function gives the same result
 * for the same arguments and changes nothing, so it may be called anywhere;
 * an impure one, `shuffle` or `random`, uses up part of the session's random
 * sequence, so it may be called only where the tomaton changes.
 */
export const BUILT_IN_FUNCTIONS = {
	shuffle: {
		signatures: ['shuffle(list<A>): list<A>'],
		params: { list: 'a list of any type' },
		returns: 'a list of the same type, with the same items in random order',
		pure: false,
		callableIn: 'the `value` of an assign',
	},
	random: {
		signatures: ['random(int, int): int'],
		params: { min: 'int', max: 'int' },
		returns: 'an int from min to max, both included. min must not be greater than max, and the range may hold at most 4294967296 numbers',
		pure: false,
		callableIn: 'the `value` of an assign',
	},
	sum: {
		signatures: ['sum(list<int>): int', 'sum(list<double>): double'],
		params: { list: 'a list of int, or a list of double' },
		returns: 'the total of the items, of the same type as they are; 0 for an empty list',
		pure: true,
		callableIn: 'any expression',
	},
} as const;
