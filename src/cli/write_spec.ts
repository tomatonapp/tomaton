#!/usr/bin/env node
/**
 * Writes the generated files in the package's `spec/`, as `spec/generate.ts`
 * generates them from the definitions.
 *
 *   tomaton-spec
 *   npm run spec          (in a clone of the package)
 *
 * Run it after changing a definition, a description or a rule, and commit
 * what it changed.
 */
import { writeFileSync } from 'node:fs';
import { Console, Effect } from 'effect';
import { specFiles } from '../spec/generate.ts';

const folder = new URL('../../spec/', import.meta.url);

const writeSpecFile = ({ name, text }: { readonly name: string; readonly text: string }) =>
	Effect.sync(() => writeFileSync(new URL(name, folder), text)).pipe(Effect.andThen(Console.log(`wrote tomaton/spec/${name}`)));

const main = specFiles.pipe(Effect.flatMap((files) => Effect.forEach(Object.entries(files), ([name, text]) => writeSpecFile({ name, text }), { discard: true })));

Effect.runSync(main);
