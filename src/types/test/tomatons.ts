/**
 * The type declarations of whole tomatons, written as they would be in a tomaton's
 * JSON. `declarations` gives each one the name the validator gives it.
 */
import { Schema } from 'effect';
import oddWordJson from '../../../test/odd-word.json' with { type: 'json' };
import { type CelSchema, Definition } from '../../definitions/index.ts';

export interface TomatonTypeDeclarations {
	readonly defs: Readonly<Record<string, CelSchema>> | undefined;
	readonly declarations: Readonly<Record<string, CelSchema>>;
}

/** Two actors who mark the cells of a grid: named types in `$defs`, and no struct among them. */
export const markGrid: TomatonTypeDeclarations = {
	defs: {
		Actor: { type: 'integer', minimum: 0, maximum: 1 },
		Mark: { type: 'string', enum: ['X', 'O'] },
		Cell: { type: 'string', enum: ['', 'X', 'O'] },
	},
	declarations: {
		Context: {
			type: 'object',
			additionalProperties: false,
			required: ['cells', 'marks', 'currentActorIndex', 'highestScoringActorIndex'],
			properties: {
				cells: { type: 'array', maxItems: 9, items: { $ref: '#/$defs/Cell' } },
				marks: { type: 'array', maxItems: 2, items: { $ref: '#/$defs/Mark' } },
				currentActorIndex: { $ref: '#/$defs/Actor' },
				highestScoringActorIndex: { type: 'integer', minimum: -1, maximum: 1 },
			},
		},
		Action: {
			type: 'object',
			additionalProperties: false,
			required: ['cell'],
			properties: { cell: { type: 'integer', minimum: 0, maximum: 8 } },
		},
		View: {
			type: 'object',
			additionalProperties: false,
			required: ['cells', 'myMark', 'isCurrentActor'],
			properties: {
				cells: { type: 'array', maxItems: 9, items: { $ref: '#/$defs/Cell' } },
				myMark: { $ref: '#/$defs/Mark' },
				isCurrentActor: { type: 'boolean' },
			},
		},
	},
};

/** A tomaton with structs inside lists, a list of lists, and a struct written inline. */
export const cardTomaton: TomatonTypeDeclarations = {
	defs: {
		Card: {
			type: 'object',
			additionalProperties: false,
			required: ['suit', 'rank'],
			properties: { suit: { type: 'string', enum: ['hearts', 'spades'] }, rank: { type: 'integer', minimum: 1, maximum: 13 } },
		},
		Hand: { type: 'array', maxItems: 13, items: { $ref: '#/$defs/Card' } },
	},
	declarations: {
		Context: {
			type: 'object',
			additionalProperties: false,
			required: ['deck', 'hands', 'scores', 'lastTrick'],
			properties: {
				deck: { type: 'array', maxItems: 52, items: { $ref: '#/$defs/Card' } },
				hands: { type: 'array', maxItems: 4, items: { $ref: '#/$defs/Hand' } },
				scores: { type: 'array', maxItems: 4, items: { type: 'integer' } },
				lastTrick: {
					type: 'object',
					additionalProperties: false,
					required: ['highestScoringActorIndex', 'cards'],
					properties: { highestScoringActorIndex: { type: 'integer' }, cards: { $ref: '#/$defs/Hand' } },
				},
			},
		},
	},
};

/** Odd Word, read from `tomaton/test/odd-word.json`. */
export const oddWord = (): TomatonTypeDeclarations => {
	const tomaton = Schema.decodeUnknownSync(Definition)(oddWordJson);
	return {
		defs: tomaton.$defs,
		declarations: { Context: tomaton.mainFunction.contextSchema, View: tomaton.mainFunction.viewSchema, Info: tomaton.mainFunction.infoSchema, Action: tomaton.actionSchema },
	};
};
