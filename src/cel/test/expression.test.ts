import { serialize } from '@marcbachmann/cel-js';
import { expect, it } from 'vitest';
import { environmentOf } from '../environment.ts';
import { compile, segmentsOf } from '../expression.ts';
import { makingOf } from '../../test/making.ts';

const compiledOf = (text: string) => compile({ environment: environmentOf({ scope: ['ctx', 'actorIndex'], making: makingOf() }), text });

it('compiles an expression, which has a type and runs', () => {
	const { type, run } = compiledOf('actorIndex + 1');
	expect([type, run({ actorIndex: 1n }), run({ actorIndex: 2n })]).toEqual(['int', 2n, 3n]);
});

it.each(['1 +', 'nobody', '1 + "a"'])('throws for %s, before it runs', (text) => {
	expect(() => compiledOf(text)).toThrow();
});

it.each([
	{ text: 'ctx.stones', segments: ['stones'] },
	{ text: 'ctx.last.weight', segments: ['last', 'weight'] },
	{ text: 'ctx.taken[actorIndex + 1]', segments: ['taken', 'actorIndex + 1'] },
	{ text: 'ctx', segments: undefined },
	{ text: 'actorIndex', segments: undefined },
	{ text: 'ctx.stones + 1', segments: undefined },
])('reads the segments of $text', ({ text, segments }) => {
	expect(segmentsOf(compiledOf(text).ast)?.map((segment) => (typeof segment === 'string' ? segment : serialize(segment)))).toEqual(segments);
});
