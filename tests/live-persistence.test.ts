import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { liveDataRoot, persistentPostgres, parseLiveState } from '../scripts/local-postgres.ts';
import { database } from '../apps/api/db.ts';

test('live state file: only a complete state with a real password and token is accepted', () => {
  const good = { password: 'p'.repeat(16), retailerToken: 't'.repeat(36) };
  assert.deepEqual(parseLiveState(JSON.stringify(good)), good);
  for (const bad of ['', 'not json', '{}', JSON.stringify({ ...good, password: 'short' }), JSON.stringify({ ...good, retailerToken: 'short' }), JSON.stringify({ password: 1, retailerToken: 2 })])
    assert.equal(parseLiveState(bad), undefined, bad);
});

test('live data folder: a second retailer keeps its own folder inside .cache, and reset can never reach outside it', () => {
  const cwd = path.resolve('repo-root'); const cache = path.join(cwd, '.cache');
  assert.equal(liveDataRoot(undefined, { cwd }), path.join(cache, 'live'));
  assert.equal(liveDataRoot('  ', { cwd }), path.join(cache, 'live'));
  assert.equal(liveDataRoot('.cache/live-demo-tenant', { cwd, emptyCatalog: true }), path.join(cache, 'live-demo-tenant'));
  for (const bad of ['.', '.cache', '..', '../elsewhere', '.cache/../src', path.resolve('/tmp/x')])
    assert.throws(() => liveDataRoot(bad, { cwd }), /inside \.cache/, bad);
  assert.throws(() => liveDataRoot('.cache/live', { cwd, emptyCatalog: true }), /cannot use the main/);
  assert.throws(() => liveDataRoot(undefined, { cwd, emptyCatalog: true }), /its own LIVE_DATA_DIR/);
});

test('persistent live database: data and retailer token survive a restart, and reset starts clean', { timeout: 240000 }, async () => {
  const root = path.resolve('.cache', 'live-test', randomUUID());
  const running: { stop(): Promise<void> }[] = [];
  const open = async (reset = false) => { const pg = await persistentPostgres({ root, reset }); running.push(pg.postgres); return pg; };
  const stop = async (pg: Awaited<ReturnType<typeof open>>) => { await pg.postgres.stop(); running.pop(); };
  try {
    const first = await open();
    assert.equal(first.created, true);
    assert.equal(Buffer.from(first.sourceSecretsKey,'base64').length,32);
    const before = database(first.retailerUrl);
    await before.query("INSERT INTO snapshots(revision,items) VALUES (91,'[]')");
    await before.end(); await stop(first);

    const second = await open();
    assert.equal(second.created, false); assert.equal(second.retailerToken, first.retailerToken);
    assert(second.sourceSecretsKey===first.sourceSecretsKey);
    const after = database(second.retailerUrl);
    assert.equal((await after.query('SELECT 1 FROM snapshots WHERE revision=91')).rowCount, 1);
    await after.end(); await stop(second);

    const third = await open(true);
    assert.equal(third.created, true); assert.notEqual(third.retailerToken, first.retailerToken);
    assert(third.sourceSecretsKey!==first.sourceSecretsKey);
    const clean = database(third.retailerUrl);
    assert.equal((await clean.query('SELECT 1 FROM snapshots WHERE revision=91')).rowCount, 0);
    await clean.end(); await stop(third);
  } finally {
    for (const postgres of running.reverse()) await postgres.stop().catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
});
