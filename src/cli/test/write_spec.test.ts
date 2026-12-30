/** It is run as a program, as it is used. Run without arguments it writes the file of `docs/`, which `definition_spec.test.ts` holds to the code. */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { makeDefinitionSpec } from '../../spec/definition_spec.ts';

const CLI = fileURLToPath(new URL('../write_spec.ts', import.meta.url));

let folder: string;
beforeAll(() => {
	folder = mkdtempSync(join(tmpdir(), 'tomaton-spec-'));
});
afterAll(() => {
	rmSync(folder, { recursive: true, force: true });
});

const run = (...given: ReadonlyArray<string>) => spawnSync(process.execPath, [CLI, ...given], { cwd: folder, encoding: 'utf8', env: { ...process.env, INIT_CWD: folder } });

it('writes a spec with the limits it is given, from the folder it is typed in', () => {
	const { status, stdout } = run('{"name":{"length":64}}', 'mine.json');
	expect(status).toBe(0);
	expect(stdout).toBe(`wrote ${join(folder, 'mine.json')}\n`);
	expect(JSON.parse(readFileSync(join(folder, 'mine.json'), 'utf8'))).toEqual(makeDefinitionSpec({ limits: { name: { length: 64 } } }));
});

it('refuses limits with no file, which would be written over ours', () => {
	const { status, stderr } = run('{"name":{"length":64}}');
	expect(status).toBe(2);
	expect(stderr).toContain('usage: npm run spec');
});

it.each([
	['{"name":{"length":0}}', 'limits.name.length must be a whole number of 1 or more, but is 0'],
	['name 64', 'is not valid JSON'],
])('writes nothing for %s', (limits, reason) => {
	const { status, stderr } = run(limits, 'wrong.json');
	expect(status).toBe(2);
	expect(stderr).toContain(reason);
	expect(existsSync(join(folder, 'wrong.json'))).toBe(false);
});
