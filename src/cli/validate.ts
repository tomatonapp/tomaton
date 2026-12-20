#!/usr/bin/env node
/**
 * Checks tomaton definition files from the command line.
 *
 *   tomaton-validate <file.json>...
 *   npm run validate -- <file.json>...      (in a clone of the package)
 *
 * Prints every reason a file is invalid, with where it is in the JSON. Exits
 * with 0 when every file is valid and 1 otherwise.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Console, Data, Effect } from 'effect';
import type { InvalidReason } from '../invalid_reason.ts';
import { validateTomaton } from '../validator/index.ts';

class Unreadable extends Data.TaggedError('Unreadable')<{ readonly reason: string }> {}

// `npm run` moves to the folder of the package.json; paths are meant from where the command was typed.
const startedIn = process.env.INIT_CWD ?? process.cwd();

const readJson = (file: string) =>
	Effect.try({
		try: (): unknown => JSON.parse(readFileSync(resolve(startedIn, file), 'utf8')),
		catch: (error) => new Unreadable({ reason: error instanceof Error ? error.message : String(error) }),
	});

const reasonLine = ({ path, message }: { readonly path: string; readonly message: string }) => `  ${path === '' ? '(top level)' : path}: ${message}`;

const counted = ({ count, noun }: { readonly count: number; readonly noun: string }) => `${count} ${count === 1 ? noun : `${noun}s`}`;

const printInvalid = ({ file, reasons }: { readonly file: string; readonly reasons: ReadonlyArray<InvalidReason> }) =>
	Console.error([`${file}: invalid for ${counted({ count: reasons.length, noun: 'reason' })}`, ...reasons.map(reasonLine)].join('\n'));

/** Checks one file, says what it found, and gives back whether the file is a valid tomaton. */
const checkFile = (file: string) =>
	readJson(file).pipe(
		Effect.flatMap(validateTomaton),
		Effect.andThen(Console.log(`${file}: valid`)),
		Effect.as(true),
		Effect.catchTags({
			Unreadable: ({ reason }) => Console.error(`${file}: cannot be read as JSON (${reason})`).pipe(Effect.as(false)),
			InvalidTomaton: ({ reasons }) => printInvalid({ file, reasons }).pipe(Effect.as(false)),
		}),
	);

const main = Effect.gen(function* () {
	const files = process.argv.slice(2);
	if (files.length === 0) {
		yield* Console.error('usage: tomaton-validate <file.json>...');
		return 2;
	}
	const valid = yield* Effect.forEach(files, checkFile);
	return valid.every(Boolean) ? 0 : 1;
});

process.exit(Effect.runSync(main));
