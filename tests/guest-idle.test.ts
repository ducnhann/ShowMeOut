import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { localPostgres } from '../scripts/local-postgres.ts';
import { database, scoped } from '../apps/api/db.ts';
import { guestOwner, guestToken, issueGuestSession, scheduleGuestCleanup } from '../apps/api/guest-shopping.ts';
import { apiServer } from '../apps/api/server.ts';
import { AppError } from '../packages/contracts/errors.ts';
import { DEFAULT_GUEST_IDLE_MINUTES, guestIdleMinutes } from '../packages/contracts/guest-session.ts';
import { CommerceJournal } from '../apps/demo-client/journal.ts';
import { registerGuestClient } from '../apps/demo-client/guest.ts';
import type { Scope } from '../packages/contracts/catalog.ts';

const minutesLeft = (value: unknown) => (new Date(String(value)).getTime() - Date.now()) / 60000;

test('guest idle timeout is one setting: 30 minutes unless GUEST_IDLE_MINUTES says otherwise', () => {
  assert.equal(DEFAULT_GUEST_IDLE_MINUTES, 30);
  assert.equal(guestIdleMinutes({}), 30); assert.equal(guestIdleMinutes({ GUEST_IDLE_MINUTES: ' 5 ' }), 5);
  for (const bad of ['0', '-1', '1.5', 'abc', '1441']) assert.throws(() => guestIdleMinutes({ GUEST_IDLE_MINUTES: bad }), /GUEST_IDLE_MINUTES/);
});

test('API guest sessions slide on use and an idle guest loses its carts, checkouts and settled history', { timeout: 120000 }, async () => {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' }; const client = 'mcp';
  try {
    await scoped(pool, scope, db => db.query('INSERT INTO tenants VALUES ($1,$2) ON CONFLICT DO NOTHING', [scope.tenant, scope.environment]));
    const issued = await issueGuestSession(pool, scope, client, 'idle-ip');
    assert(Math.abs(minutesLeft(issued.expiresAt) - 30) < 1, issued.expiresAt);
    const owner = await guestOwner(pool, scope, client, issued.shoppingSession);
    const guestId = owner.subject.slice(6);
    // Each use pushes the deadline out again.
    await scoped(pool, scope, db => db.query("UPDATE guest_sessions SET expires_at=now()+interval '1 minute' WHERE id=$1", [guestId]));
    await guestOwner(pool, scope, client, issued.shoppingSession);
    const slid = await scoped(pool, scope, db => db.query('SELECT expires_at FROM guest_sessions WHERE id=$1', [guestId]));
    assert(minutesLeft(slid.rows[0].expires_at) > 29);

    // Some shopping state of this guest: a settled cart operation with its cart, an uncertain one and a UCP request.
    await scoped(pool, scope, async db => {
      const settled = (await db.query(`INSERT INTO operation_intents(tenant_id,environment,subject,client_id,slot,kind,request_hash,input,state)
        VALUES($1,$2,$3,$4,'cart:create','create_cart','h','{}','succeeded') RETURNING id`, [scope.tenant, scope.environment, owner.subject, client])).rows[0].id;
      await db.query(`INSERT INTO operation_intents(tenant_id,environment,subject,client_id,slot,kind,request_hash,input,state)
        VALUES($1,$2,$3,$4,'cart:other','replace_cart','h','{}','unknown_outcome')`, [scope.tenant, scope.environment, owner.subject, client]);
      await db.query(`INSERT INTO owned_resources(tenant_id,environment,subject,client_id,kind,retailer_id,operation_id,expires_at,state)
        VALUES($1,$2,$3,$4,'cart',$5,$6,now()+interval '1 day','{"status":"active"}')`, [scope.tenant, scope.environment, owner.subject, client, randomUUID(), settled]);
      await db.query(`INSERT INTO ucp_requests(tenant_id,environment,subject,client_id,key,operation_id,method,path,input)
        VALUES($1,$2,$3,$4,$5,$6,'POST','/ucp/carts','{}')`, [scope.tenant, scope.environment, owner.subject, client, randomUUID(), settled]);
      await db.query("UPDATE guest_sessions SET expires_at=now()-interval '1 second' WHERE id=$1", [guestId]);
    });
    // Idle past the deadline: the proof is refused as expired and cannot be replayed into a fresh owner.
    await assert.rejects(guestOwner(pool, scope, client, issued.shoppingSession), /shopping_session_expired/);
    await assert.rejects(issueGuestSession(pool, scope, client, 'idle-ip', issued.shoppingSession), /shopping_session_expired/);
    // The next session start deletes the idle guest's state; only the uncertain operation (with a revoked grant) is kept.
    const next = await issueGuestSession(pool, scope, client, 'idle-ip');
    const left = await scoped(pool, scope, async db => ({
      resources: (await db.query('SELECT count(*)::int AS n FROM owned_resources WHERE subject=$1', [owner.subject])).rows[0].n,
      requests: (await db.query('SELECT count(*)::int AS n FROM ucp_requests WHERE subject=$1', [owner.subject])).rows[0].n,
      intents: (await db.query('SELECT state FROM operation_intents WHERE subject=$1', [owner.subject])).rows.map(row => row.state),
      grant: (await db.query('SELECT status FROM commerce_grants WHERE subject=$1', [owner.subject])).rows[0]?.status }));
    assert.deepEqual(left, { resources: 0, requests: 0, intents: ['unknown_outcome'], grant: 'revoked' });
    // A day later the session tombstone goes too; the new guest is untouched.
    await scoped(pool, scope, db => db.query("UPDATE guest_sessions SET expires_at=now()-interval '2 days' WHERE id=$1", [guestId]));
    await issueGuestSession(pool, scope, client, 'idle-ip');
    const sessions = await scoped(pool, scope, db => db.query('SELECT id FROM guest_sessions'));
    assert(!sessions.rows.some(row => row.id === guestId));
    assert.equal((await guestOwner(pool, scope, client, next.shoppingSession)).client, client);
  } finally {
    await pool.end(); await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true });
  }
});

test('idle guest shopping is deleted on a timer too, without anyone opening a new session, and the timer stops with the API', { timeout: 120000 }, async () => {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' };
  try {
    await scoped(pool, scope, db => db.query('INSERT INTO tenants VALUES ($1,$2) ON CONFLICT DO NOTHING', [scope.tenant, scope.environment]));
    const issued = await issueGuestSession(pool, scope, 'mcp', 'timer-ip'); const owner = await guestOwner(pool, scope, 'mcp', issued.shoppingSession);
    await scoped(pool, scope, async db => {
      const op = (await db.query(`INSERT INTO operation_intents(tenant_id,environment,subject,client_id,slot,kind,request_hash,input,state)
        VALUES($1,$2,$3,$4,'cart:create','create_cart','h','{}','succeeded') RETURNING id`, [scope.tenant, scope.environment, owner.subject, 'mcp'])).rows[0].id;
      await db.query(`INSERT INTO owned_resources(tenant_id,environment,subject,client_id,kind,retailer_id,operation_id,expires_at,state)
        VALUES($1,$2,$3,$4,'cart',$5,$6,now()+interval '1 day','{"status":"active"}')`, [scope.tenant, scope.environment, owner.subject, 'mcp', randomUUID(), op]);
      await db.query("UPDATE guest_sessions SET expires_at=now()-interval '1 second'");
    });
    const resources = async () => (await scoped(pool, scope, db => db.query('SELECT count(*)::int AS n FROM owned_resources'))).rows[0].n as number;
    assert.equal(await resources(), 1);
    assert.throws(() => scheduleGuestCleanup(pool, scope, 10), /at least one second/);
    const errors: unknown[] = []; const cleanup = scheduleGuestCleanup(pool, scope, 1000, error => errors.push(error));
    for (let tries = 0; tries < 50 && await resources(); tries++) await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(await resources(), 0); assert.deepEqual(errors, []);
    await cleanup.stop();
    // The API starts the timer when it is ready and stops it on close (0 turns it off); a closed API leaves no timer running.
    for (const minutes of [undefined, 0]) {
      const api = apiServer(pool, { origin: 'http://127.0.0.1:1', issuer: 'https://identity.example/', scope, guestShopping: true, guestCleanupMinutes: minutes,
        authenticate: async () => { throw new AppError('unauthorized', 401); } });
      await api.ready(); await api.close();
    }
  } finally {
    await pool.end(); await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true });
  }
});

test('web agent guest: browser-session cookie, sliding idle deadline, and an idle guest starts over', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'guest-idle-'));
  const journal = new CommerceJournal(path.join(directory, 'journal.sqlite'));
  const app = Fastify(); registerGuestClient(app, journal); app.get('/', async () => 'ok');
  try {
    const first = await app.inject({ url: '/', headers: { host: 'shop.example' } });
    const setCookie = String(first.headers['set-cookie']);
    assert.match(setCookie, /^__Host-smo_guest=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax$/); // No Max-Age: closing the browser ends it.
    const cookie = setCookie.split(';')[0]!;
    const row = () => journal.db.prepare('SELECT id,expires FROM guests').all() as { id: string; expires: number }[];
    assert.equal(row().length, 1); assert(Math.abs((row()[0]!.expires - Date.now()) / 60000 - 30) < 1);
    journal.db.prepare('UPDATE guests SET expires=?').run(Date.now() + 60000);
    const again = await app.inject({ url: '/', headers: { host: 'shop.example', cookie } });
    assert.equal(again.headers['set-cookie'], undefined); // Still the same guest...
    assert((row()[0]!.expires - Date.now()) / 60000 > 29); // ...whose deadline slid on this request.
    // Idle past the deadline: the guest's saved chat is deleted and a new guest (new cookie) starts.
    const owner = row()[0]!.id;
    journal.db.prepare('INSERT INTO chat_messages(owner,role,text) VALUES(?,?,?)').run(owner, 'user', 'tee');
    journal.db.prepare('UPDATE guests SET expires=?').run(Date.now() - 1);
    const later = await app.inject({ url: '/', headers: { host: 'shop.example', cookie } });
    assert.notEqual(String(later.headers['set-cookie']).split(';')[0], cookie);
    assert.equal((journal.db.prepare('SELECT count(*) AS n FROM chat_messages WHERE owner=?').get(owner) as { n: number }).n, 0);
    assert(!row().some(entry => entry.id === owner));
  } finally {
    await app.close(); journal.db.close(); await rm(directory, { recursive: true, force: true });
  }
});
