import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { demoClient } from '../apps/demo-client/main.ts';
import { CommerceJournal } from '../apps/demo-client/journal.ts';

test('browser pages identify the shopper, permit same-origin logout and reject null/foreign form origins', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ucp-session-'));
  const file = path.join(dir, 'journal.sqlite');
  const app = await demoClient({ origin: 'https://platform.example', businessProfileUrl: 'https://business.example/.well-known/ucp',
    login: { issuer: 'https://identity.example/', clientId: 'ucp', clientSecret: 'test-secret', audience: 'https://business.example/mcp' }, journalPath: file });
  const journal = new CommerceJournal(file);
  const raw = randomBytes(32).toString('base64url');
  const id = createHash('sha256').update(raw).digest('hex');
  const headers = { host: 'platform.example', cookie: `__Host-smo_ucp=${raw}` };
  try {
    const login = await app.inject({ url: '/login', headers: { host: 'platform.example' } });
    assert.equal(new URL(String(login.headers.location)).searchParams.get('prompt'), 'login');
    assert.match(new URL(String(login.headers.location)).searchParams.get('scope')!, /email/);
    journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires,account) VALUES(?,?,?,?,?,?)')
      .run(id, 'owner', 'private-token', 'csrf-value', Date.now() + 60000, 'buyer@example.test');
    for (const url of ['/', '/shopping']) {
      const page = await app.inject({ url, headers });
      assert.equal(page.statusCode, 200);
      assert.equal(page.headers['referrer-policy'], 'same-origin');
      assert.match(page.body, /Signed in as buyer@example.test/);
      assert(!page.body.includes('Sign in to shop'));
      assert(!page.body.includes('private-token'));
      assert.match(page.body, /href="#content"/);
      assert.match(page.body, /:focus-visible/);
    }
    const pendingKey = randomUUID();
    journal.prepare({ owner: 'owner', key: pendingKey, endpoint: 'https://business.example/ucp', method: 'POST', path: '/carts', body: { line_items: [] } });
    const pendingPage = await app.inject({ url: '/shopping', headers });
    assert.match(pendingPage.body, /role="status">A request is pending/);
    assert.match(pendingPage.body, /action="\/commerce\/recover"/);
    assert(!pendingPage.body.includes('private-token'));
    const invalid = await app.inject({ method: 'POST', url: '/commerce/action', headers: { ...headers, origin: 'https://platform.example' },
      payload: { csrf: 'csrf-value', key: 'invalid-key', action: 'create', private_field: 'must-never-display' } });
    assert.equal(invalid.statusCode, 400);
    assert.match(invalid.body, /role="alert" tabindex="-1" autofocus/);
    assert.match(invalid.body, /invalid_input/);
    assert(!invalid.body.includes('must-never-display'));
    for (const origin of ['null', 'https://foreign.example']) {
      const result = await app.inject({ method: 'POST', url: '/logout', headers: { ...headers, origin }, payload: { csrf: 'csrf-value' } });
      assert.equal(result.statusCode, 403);
      assert(journal.db.prepare('SELECT 1 FROM sessions WHERE id=?').get(id));
    }
    const logout = await app.inject({ method: 'POST', url: '/logout', headers: { ...headers, origin: 'https://platform.example' }, payload: { csrf: 'csrf-value' } });
    assert.equal(logout.statusCode, 302);
    assert.equal((await app.inject({ url: '/shopping', headers })).statusCode, 401);
  } finally { journal.close(); await app.close(); await rm(dir, { recursive: true, force: true }); }
});

test('client restart clears login sessions but preserves shopper request recovery', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'ucp-restart-'));
  const file = path.join(dir, 'journal.sqlite');
  const journal = new CommerceJournal(file);
  const key = randomUUID();
  journal.prepare({ owner: 'owner', key, endpoint: 'https://business.example/ucp', method: 'POST', path: '/carts', body: { line_items: [] } });
  journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires) VALUES(?,?,?,?,?)').run('old', 'owner', 'token', 'csrf', Date.now() + 60000);
  journal.db.prepare('INSERT INTO logins(id,verifier,nonce,expires) VALUES(?,?,?,?)').run('old', 'verifier', 'nonce', Date.now() + 60000);
  const app = await demoClient({ origin: 'https://platform.example', businessProfileUrl: 'https://business.example/.well-known/ucp',
    login: { issuer: 'https://identity.example/', clientId: 'ucp', clientSecret: 'test-secret', audience: 'https://business.example/mcp' }, journalPath: file });
  try {
    assert.equal(journal.db.prepare('SELECT count(*) AS n FROM sessions').get()!.n, 0);
    assert.equal(journal.db.prepare('SELECT count(*) AS n FROM logins').get()!.n, 0);
    assert(journal.get('owner', key));
  } finally { await app.close(); journal.close(); await rm(dir, { recursive: true, force: true }); }
});
