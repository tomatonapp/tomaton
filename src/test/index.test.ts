import { expect, it } from 'vitest';
import * as entry from '../index.ts';

it('gives out the failures, the default limits and the functions, and beside them types alone', () => {
	expect(Object.keys(entry).sort()).toEqual(['DEFAULT_DEFINITION_LIMITS', 'InvalidTomaton', 'TomatonFailed', 'extract', 'extractEffect', 'implementationsOf', 'makeDefinitionSpec', 'makeTomaton', 'makeTomatonEffect', 'makeTomatonFunction', 'proceed', 'proceedEffect', 'signaturesOf', 'validateTomaton', 'validateTomatonEffect']);
});
