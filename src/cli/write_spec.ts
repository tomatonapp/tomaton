/**
 * Writes the spec of a definition.
 *
 *   npm run spec                                     docs/tomaton.spec.json, with the default limits
 *   npm run spec -- '<limits as JSON>' <file>        one with limits of your own, such as '{"name":{"length":64}}'
 *
 * Exits with 0 once it is written, and 2 when it is called in another way.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Console, Data, Effect } from 'effect';
import { makeDefinitionSpec } from '../spec/definition_spec.ts';
import type { GivenDefinitionLimits } from '../types/limits.ts';

const OUR_FILE = fileURLToPath(new URL('../../docs/tomaton.spec.json', import.meta.url));

const USAGE = `usage: npm run spec
       npm run spec -- '<limits as JSON>' <file>`;

class NotWritten extends Data.TaggedError('NotWritten')<{ readonly reason: string }> {}

// `npm run` moves to the folder of the package.json; a path is meant from where the command was typed.
const startedIn = process.env.INIT_CWD ?? process.cwd();

/** Makes the spec with `limits`, a JSON text, and writes it to `file`. */
const writeSpec = ({ limits, file }: { readonly limits: string; readonly file: string }) => Effect.try({
	try: () => {
		const spec = makeDefinitionSpec({ limits: JSON.parse(limits) as GivenDefinitionLimits });
		writeFileSync(file, `${JSON.stringify(spec, null, '\t')}\n`);
	},
	catch: (error) => new NotWritten({ reason: error instanceof Error ? error.message : String(error) }),
}).pipe(Effect.andThen(Console.log(`wrote ${file}`)));

/** Limits without a file are refused, so that ours is written with the defaults alone. */
const run = ([limits, file, ...others]: ReadonlyArray<string>) => {
	if (limits === undefined) {
		return writeSpec({ limits: '{}', file: OUR_FILE });
	}
	if (file === undefined || others.length > 0) {
		return Effect.fail(new NotWritten({ reason: USAGE }));
	}
	return writeSpec({ limits, file: resolve(startedIn, file) });
};

const main = run(process.argv.slice(2)).pipe(
	Effect.as(0),
	Effect.catchTag('NotWritten', ({ reason }) => Console.error(reason).pipe(Effect.as(2))),
);

process.exitCode = Effect.runSync(main);
