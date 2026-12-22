import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

test('a process removes only its temporary databases after cold restore', async t => {
  await mkdir('.cache', { recursive: true });
  const cwd = await mkdtemp(path.resolve('.cache', 'pg-test-'));
  t.after(() => rm(cwd, { recursive: true, force: true, maxRetries: 5 }));
  const root = path.join(cwd, '.cache', 'postgres');
  await mkdir(path.join(root, 'other-run'), { recursive: true });
  await promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
    import { localPostgres } from './scripts/local-postgres.ts';
    process.chdir(process.argv[1]);
    const source = await localPostgres();
    await source.postgres.stop();
    const copy = await localPostgres({ directory: source.directory, password: new URL(source.adminUrl).password });
    await copy.postgres.stop();
  `, cwd], { windowsHide: true, timeout: 120000 });
  assert.deepEqual(await readdir(root), ['other-run']);
});
