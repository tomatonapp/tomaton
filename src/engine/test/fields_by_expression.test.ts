/** A struct worked out field by field, each field by its own expression: the view, or the info. */
import { describe, expect, it } from 'vitest';
import type { CelEvaluator } from '../../cel/cel.ts';
import { structOfExpressions } from '../fields_by_expression.ts';
import { toRunningState } from '../session_state.ts';
import { failureOf, given, runnable, started } from './tomaton.ts';

const tomaton = runnable();
const running = given(toRunningState({ tomaton, sessionState: started(tomaton) }));
const infoEvaluator: CelEvaluator = { celDefinition: tomaton.celDefinitions.info, values: { actors: running.actors, actorIndex: 1n, state: running.state } };
const viewEvaluator: CelEvaluator = { celDefinition: tomaton.celDefinitions.view, values: { actors: running.actors, actorIndex: 1n, state: running.state } };

/** The info of actor 1 where the small tomaton first waits, with `expressions` in place of the tomaton's own. */
const infoWith = (expressions: Readonly<Record<string, string>>) =>
	structOfExpressions({ evaluator: infoEvaluator, context: running.context, expressions, structType: tomaton.types.infoType, schema: tomaton.schemas.info, key: 'info' });
const INFO = tomaton.definition.mainFunction.info;

describe('structOfExpressions', () => {
	it('gives each field of the struct its expression worked out, as plain JSON', () => {
		expect(given(infoWith(INFO))).toEqual({ isCurrentActor: false, deckSize: 6, myScore: 0 });
	});

	it('gives the fields in the order the type declares them, whatever order the expressions are written in', () => {
		const reordered = { myScore: INFO.myScore ?? '', deckSize: INFO.deckSize ?? '', isCurrentActor: INFO.isCurrentActor ?? '' };
		expect(Object.keys(given(infoWith(reordered)))).toEqual(['isCurrentActor', 'deckSize', 'myScore']);
	});

	it('works out the view the same way, under its own key', () => {
		const view = given(structOfExpressions({ evaluator: viewEvaluator, context: running.context, expressions: tomaton.definition.mainFunction.view, structType: tomaton.types.viewType, schema: tomaton.schemas.view, key: 'view' }));
		expect(view).toMatchObject({ phase: 'start', currentActorIndex: 0, deckSize: 6, myHand: [] });
	});

	it('fails the tomaton at the field whose expression fails, under the key it was given', () => {
		expect(failureOf(infoWith({ ...INFO, myScore: 'context.scores[9]' }))).toEqual({ failed: 'mainFunction.info.myScore', message: 'No such key: index out of bounds, index 9 >= size 3' });
	});

	it('fails the tomaton at the field that does not fit its schema, naming the schema', () => {
		expect(failureOf(infoWith({ ...INFO, deckSize: '99' }))).toEqual({ failed: 'mainFunction.info.deckSize', message: 'does not fit "infoSchema": Expected a value less than or equal to 52' });
	});

	it('fails the tomaton for a whole number too large for JSON to hold exactly', () => {
		expect(failureOf(infoWith({ ...INFO, myScore: '9007199254740993' }))).toEqual({ failed: 'mainFunction.info.myScore', message: 'integer is too large' });
	});
});
