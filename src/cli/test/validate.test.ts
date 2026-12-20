/**
 * The command line: `tomaton-validate <file.json>...`.
 *
 * It ends the process with an exit code, so it is tested as it is used: run
 * as a program, on files written for the test.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import oddWordJson from '../../../test/odd-word.json' with { type: 'json' };

const CLI = fileURLToPath(new URL('../validate.ts', import.meta.url));

let folder: string;
beforeAll(() => {
	folder = mkdtempSync(join(tmpdir(), 'tomaton-cli-'));
});
afterAll(() => {
	rmSync(folder, { recursive: true, force: true });
});

/** Writes `text` as a file in the test's folder and gives back its name. */
const fileWith = ({ name, text }: { readonly name: string; readonly text: string }): string => {
	writeFileSync(join(folder, name), text);
	return name;
};

const tomatonFile = ({ name, change = () => {} }: { readonly name: string; readonly change?: (tomaton: any) => void }): string => {
	const tomaton: any = structuredClone(oddWordJson);
	change(tomaton);
	return fileWith({ name, text: JSON.stringify(tomaton) });
};

/** Runs the command on `files`, as if typed in the test's folder. */
const run = (...files: ReadonlyArray<string>) => {
	// `npm run` sets INIT_CWD to where the command was typed; the paths given are meant from there.
	const result = spawnSync(process.execPath, [CLI, ...files], { encoding: 'utf8', env: { ...process.env, INIT_CWD: folder, NODE_NO_WARNINGS: '1' } });
	return { exitCode: result.status, out: result.stdout, err: result.stderr };
};

describe('tomaton-validate', () => {
	it('says a valid file is valid, and exits with 0', () => {
		const file = tomatonFile({ name: 'valid.json' });
		expect(run(file)).toEqual({ exitCode: 0, out: 'valid.json: valid\n', err: '' });
	});

	it('says why a file is invalid, with where, and exits with 1', () => {
		const file = tomatonFile({ name: 'wrong-result.json', change: (tomaton) => (tomaton.mainFunction.result = "'nobody'") });
		expect(run(file)).toEqual({
			exitCode: 1,
			out: '',
			err: 'wrong-result.json: invalid for 1 reason\n  mainFunction.result: must produce list<int>, but produces string\n',
		});
	});

	it('lists every reason when a schema found several, and counts them', () => {
		const file = tomatonFile({
			name: 'two-reasons.json',
			change: (tomaton) => {
				delete tomaton.actionSchema;
				tomaton.extra = 1;
			},
		});
		expect(run(file).err).toBe('two-reasons.json: invalid for 2 reasons\n  extra: unknown key\n  actionSchema: Missing key\n');
	});

	it('calls a reason about the tomaton as a whole "(top level)"', () => {
		const file = fileWith({ name: 'list.json', text: '[]' });
		expect(run(file).err).toBe('list.json: invalid for 1 reason\n  (top level): Expected object\n');
	});

	it('says when a file is not JSON, and exits with 1', () => {
		const file = fileWith({ name: 'broken.json', text: '{ "name": ' });
		const { exitCode, out, err } = run(file);
		expect(exitCode).toBe(1);
		expect(out).toBe('');
		expect(err).toMatch(/^broken\.json: cannot be read as JSON \(.+\)\n$/);
	});

	it('says when a file does not exist, and exits with 1', () => {
		const { exitCode, err } = run('nowhere.json');
		expect(exitCode).toBe(1);
		expect(err).toMatch(/^nowhere\.json: cannot be read as JSON \(.*no such file.*\)\n$/i);
	});

	it('checks every file given, and exits with 1 when any is invalid', () => {
		const good = tomatonFile({ name: 'good.json' });
		const bad = tomatonFile({ name: 'bad.json', change: (tomaton) => (tomaton.actors = { min: 5, max: 2 }) });
		const { exitCode, out, err } = run(good, bad, good);
		expect(exitCode).toBe(1);
		expect(out).toBe('good.json: valid\ngood.json: valid\n');
		expect(err).toBe('bad.json: invalid for 1 reason\n  actors: "min" must not be greater than "max"\n');
	});

	it('exits with 0 when every file is valid', () => {
		const first = tomatonFile({ name: 'first.json' });
		const second = tomatonFile({ name: 'second.json' });
		expect(run(first, second).exitCode).toBe(0);
	});

	it('accepts a path that is not relative to the folder it was run in', () => {
		const file = tomatonFile({ name: 'absolute.json' });
		const absolute = join(folder, file);
		expect(run(absolute)).toEqual({ exitCode: 0, out: `${absolute}: valid\n`, err: '' });
	});

	it('says how to use it when no file is given, and exits with 2', () => {
		expect(run()).toEqual({ exitCode: 2, out: '', err: 'usage: tomaton-validate <file.json>...\n' });
	});
});
