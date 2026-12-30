import { Schema } from 'effect';
import { expect, it } from 'vitest';
import { isWrittenAs } from '../pattern.ts';
import { readsAs } from './reads_as.ts';

const schema = Schema.String.check(isWrittenAs({ pattern: /^#\/[a-z]+$/, message: 'must be written so' }));

it('refuses what is written in another way', () => {
	expect(readsAs({ schema, value: '#/card' })).toBe('read');
	expect(readsAs({ schema, value: '#/2' })).toBe('must be written so');
});

it('is in the spec, where Effect alone leaves a pattern out', () => {
	expect(Schema.toJsonSchemaDocument(schema).schema).toEqual({ type: 'string', pattern: '^#\\/[a-z]+$' });
	expect(Schema.toJsonSchemaDocument(Schema.String.check(Schema.isPattern(/^a$/))).schema).toEqual({ type: 'string' });
});
