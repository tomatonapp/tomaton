/** The result: how the session ended, as one whole number for each actor. */
import type { ValidTomaton } from '../valid_tomaton.ts';
import { ACTORS, checkProduces } from './expressions.ts';

/**
 * Checks that `result` produces a list of whole numbers. It is the same for
 * everyone who looks, so its CEL definition has no `actorIndex`: an expression that
 * tries to depend on the viewer is refused as reading an unknown variable.
 * That the list has one number for each actor can only be known when the
 * tomaton runs.
 */
export const checkResult = ({ celDefinitions, definition }: Pick<ValidTomaton, 'celDefinitions' | 'definition'>) =>
	checkProduces({ celDefinition: celDefinitions.result, expression: definition.mainFunction.result, path: 'mainFunction.result', expected: ACTORS });
