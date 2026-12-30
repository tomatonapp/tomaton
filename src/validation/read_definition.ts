/** Reading a definition by its form alone, which validating one begins with. */
import { Array as Arr, Effect, Schema, SchemaIssue } from 'effect';
import { InvalidTomaton, type Mistake, writeDefinitionPath } from '../failure.ts';
import type { DefinitionLimits } from '../types/limits.ts';
import { makeTomatonDefinition, type TomatonDefinition } from '../types/tomaton_types.ts';

const formatIssue = SchemaIssue.makeFormatterStandardSchemaV1();

const mistakeFromIssue = ({ path = [], message }: ReturnType<typeof formatIssue>['issues'][number]): Mistake => {
	const steps = path.map((step) => (typeof step === 'object' ? step.key : step)).map((step) => (typeof step === 'number' ? step : String(step)));
	return { path: writeDefinitionPath(steps), message };
};

/** Everything a schema found wrong, each once: it reads `start` twice, as the state there must be and as one of the states. */
const mistakesFromIssue = (issue: SchemaIssue.Issue): ReadonlyArray<Mistake> => Arr.dedupe(formatIssue(issue).issues.map(mistakeFromIssue));

/** Gives what was handed over as a `TomatonDefinition` when it has the form of one, within the limits, and fails with everything that is not. It compiles nothing: an expression is only a text here. */
export const readDefinition = ({ given, limits }: { readonly given: unknown; readonly limits: DefinitionLimits }): Effect.Effect<TomatonDefinition, InvalidTomaton> =>
	Schema.decodeUnknownEffect(makeTomatonDefinition(limits), { onExcessProperty: 'error', errors: 'all' })(given).pipe(
		Effect.mapError(({ issue }) => {
			const [first = { path: '', message: 'cannot be read' }, ...others] = mistakesFromIssue(issue);
			return new InvalidTomaton({ mistakes: [first, ...others] });
		}),
	);
