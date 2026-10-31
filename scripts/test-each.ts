// Runs each test file in its own Node process, one after another, and prints one line per file and a total. On Windows the single
// `pnpm test` run can hang (embedded PostgreSQL under OneDrive, many files at once); one file at a time finishes. A failing file's
// output is printed in full. Arguments narrow the run to files whose name contains one of them: `pnpm test:each store orders`.
import { spawn } from 'node:child_process';
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const filters = process.argv.slice(2);
const files = (await readdir(path.join(root, 'tests'))).filter(name => name.endsWith('.test.ts'))
  .filter(name => !filters.length || filters.some(filter => name.includes(filter))).sort();
if (!files.length) { console.error('No test file matches ' + filters.join(', ')); process.exit(1); }

const runFile = (file: string) => new Promise<{ code: number; output: string; ms: number }>(resolve => {
  const started = Date.now(); let output = '';
  const child = spawn(process.execPath, ['--import', 'tsx', '--test', path.join('tests', file)], { cwd: root, env: process.env });
  child.stdout.on('data', chunk => { output += chunk; }); child.stderr.on('data', chunk => { output += chunk; });
  child.on('close', code => resolve({ code: code ?? 1, output, ms: Date.now() - started }));
});
// Each test database is a data directory under .cache/postgres that the test stops but keeps; after a file's process has exited,
// the directories it created are deleted so repeated runs do not fill the disk (tens of GB, and OneDrive syncs them on Windows).
const databases = path.join(root, '.cache', 'postgres');
const databaseDirs = async () => new Set(await readdir(databases).catch(() => [] as string[]));
const count = (output: string, name: string) => Number(output.match(new RegExp(`^# ${name} (\\d+)`, 'm'))?.[1] ?? 0);

let passed = 0, failed = 0; const failing: string[] = [];
for (const [index, file] of files.entries()) {
  const before = await databaseDirs();
  const result = await runFile(file);
  for (const name of await databaseDirs()) if (!before.has(name)) await rm(path.join(databases, name), { recursive: true, force: true }).catch(() => undefined);
  const pass = count(result.output, 'pass'), fail = count(result.output, 'fail');
  passed += pass; failed += fail;
  const ok = result.code === 0;
  if (!ok) failing.push(file);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${String(index + 1).padStart(2)}/${files.length} ${file} · ${pass} passed${fail ? `, ${fail} failed` : ''} · ${(result.ms / 1000).toFixed(1)}s`);
  if (!ok) console.log(result.output.trimEnd().split('\n').map(line => '    ' + line).join('\n'));
}
console.log(`\n${files.length - failing.length}/${files.length} files passed · ${passed} tests passed, ${failed} failed`);
if (failing.length) { console.log('Failing files: ' + failing.join(', ')); process.exit(1); }
