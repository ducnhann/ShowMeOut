import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';
import { checkPort, checkTenant, watchTunnel } from '../scripts/dev.ts';

test('the launcher refuses occupied ports and leaves the owner running', async () => {
  const owner = createServer().listen(0, '127.0.0.1');
  await once(owner, 'listening');
  const address = owner.address();
  assert(address && typeof address === 'object');
  try {
    await assert.rejects(checkPort(address.port), /EADDRINUSE/);
    assert(owner.listening);
  } finally {
    await new Promise<void>(resolve => owner.close(() => resolve()));
  }
  await checkPort(address.port);
});

test('tenant mode requires separate data, journal and identity', () => {
  const main = { TENANT_ID: 'main' };
  const demo = { TENANT_ID: 'demo', LIVE_EMPTY_CATALOG: '1', LIVE_DATA_DIR: '.cache/live-demo', CLIENT_JOURNAL_PATH: '.cache/demo/journal.sqlite' };
  checkTenant(main, demo);
  for (const bad of [{ TENANT_ID: 'MAIN' }, { LIVE_DATA_DIR: '.cache/live' }, { LIVE_EMPTY_CATALOG: '0' },
    { CLIENT_JOURNAL_PATH: '.cache/demo/../ucp-client/journal.sqlite' }]) {
    assert.throws(() => checkTenant(main, { ...demo, ...bad }));
  }
});

test('a failed ngrok agent stops its siblings and reports only the error code', {timeout: 10000}, async t => {
  const stop = new AbortController();
  t.after(() => stop.abort());
  const fake = (code: string) => spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const agent = fake(`console.log('noise'); console.log(JSON.stringify({msg:'started tunnel', url:'https://agent.example'})); setInterval(()=>{}, 1000)`);
  const first = watchTunnel(agent, 3200, 'https://agent.example', 'agent.yml', stop);
  await first.ready;
  assert.equal(agent.killed, false);
  const other = fake("console.error('private-account ERR_NGROK_334');process.exitCode=1");
  const second = watchTunnel(other, 3100, 'https://api.example', 'api.yml', stop);
  await assert.rejects(second.ready, /ERR_NGROK_334/);
  assert.doesNotMatch(String(stop.signal.reason), /private-account/);
  await Promise.all([first.closed, second.closed]);
  assert(agent.killed);
});

test('a rejected dev command returns a failing exit code without touching the database', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/dev.ts', '--reset'],
    { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Reset and disposable databases/);
  assert.doesNotMatch(result.stderr, /TypeError/);
});
