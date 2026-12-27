import {prepareFixtureOperation as prepareOperation} from './fixtures/channels.ts';
import {approveFixtureMapping as approveMapping} from './fixtures/channels.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { localPostgres } from '../scripts/local-postgres.ts';
import { database, scoped } from '../apps/api/db.ts';
import { apiServer } from '../apps/api/server.ts';
import { searchCatalog } from '../apps/api/catalog.ts';
import { commerceControls, setCommerceControl } from '../apps/api/commerce-controls.ts';
import { executeOperation, recoverOperation, setCommerceGrant, readCart } from '../apps/api/operations.ts';
import { retailerOperations } from '../apps/api/retailer.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { defaultMapping, type Scope } from '../packages/contracts/catalog.ts';
import { retailerItems } from '../packages/contracts/retailer-fixture.ts';
import { platformProfile } from '../apps/demo-client/ucp.ts';
import { CommerceJournal } from '../apps/demo-client/journal.ts';
import { dispatchCommerce } from '../apps/demo-client/commerce.ts';
import { AppError } from '../packages/contracts/errors.ts';
import { guestToken, guestOwner, ucpGuestClient } from '../apps/api/guest-shopping.ts';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

test('separate retailer requires a hosted origin when only UCP commerce is enabled', async () => {
  const env: NodeJS.ProcessEnv = { ...process.env, RETAILER_DATABASE_URL: 'postgres://unused@127.0.0.1:1/unused', RETAILER_TOKEN: randomUUID(),
    MCP_COMMERCE_DEMO: 'disabled', UCP_COMMERCE_DEMO: 'enabled' };
  delete env.RETAILER_HOSTED_ORIGIN; delete env.DEMO_BUYER_SUBJECT; delete env.DEMO_BUYER_SECRET;
  await assert.rejects(promisify(execFile)(process.execPath, ['--import', 'tsx', 'apps/mock-retailer/main.ts'],
    { env, timeout: 10000, windowsHide: true }), error => Boolean(error && typeof error === 'object' &&
      'stderr' in error && String(error.stderr).includes('Commerce demo requires RETAILER_HOSTED_ORIGIN')));
});

test('release controls, two-instance limits and isolated cold restore with dispatch disabled', { timeout: 120000 }, async t => {
  const disposers: (() => void | Promise<unknown>)[] = [];
  const own = <T>(resource: T, dispose: (resource: T) => void | Promise<unknown>) => {
    disposers.push(() => dispose(resource)); return resource;
  };
  const closeResources = async () => {
    const errors: unknown[] = [];
    while (disposers.length) {
      try { await disposers.pop()!(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, 'Release resource cleanup failed');
  };
  const source = own(await localPostgres(), value => value.postgres.stop());
  let restored: Awaited<ReturnType<typeof localPostgres>> | undefined;
  let pool = own(database(source.databaseUrl), value => value.end()), secondPool = own(database(source.databaseUrl), value => value.end()),
    retailerDb = own(database(source.retailerUrl), value => value.end());
  const scope: Scope = { tenant: randomUUID(), environment: 'test' };
  const foreign: Scope = { tenant: randomUUID(), environment: 'test' };
  const owner = { subject: 'release-buyer', client: 'ucp' };
  const token = randomUUID(), platformUrl = 'https://platform.example/.well-known/ucp';
  let retailer = own(retailerServer(retailerDb, token), value => value.close());
  let retailerOrigin = '';
  let loss = false, dispatches = 0;
  const adapter = () => {
    const actual = retailerOperations(retailerOrigin, token, true);
    return { ...actual, execute: async (input: Parameters<typeof actual.execute>[0]) => {
      dispatches++;
      const result = await actual.execute(input);
      if (loss) { loss = false; throw new Error('lost_committed_response'); }
      return result;
    } };
  };
  const makeApi = (connection: typeof pool, guestShopping = false) => own(apiServer(connection, { origin: 'https://business.example', issuer: 'https://identity.example/', scope, guestShopping,
    // The /admin gate asks for identity (no scope) and then holds the token to the scopes it was issued with, so the stub must
    // report them: only "Bearer operator" carries catalog:write. The commerce routes still ask for their own scope.
    operatorSubjects: [owner.subject], authenticate: async (authorization, required) => {
      if (required === 'catalog:write' && authorization !== 'Bearer operator') throw new AppError('insufficient_scope', 403);
      return { ...owner, scopes: required ? [required] : authorization === 'Bearer operator' ? ['catalog:read', 'catalog:write'] : ['catalog:read'] };
    }, ucp: { platformProfileUrl: platformUrl, platformProfile: platformProfile(true) },
    ucpCommerce: { retailer: adapter(), buyerSubject: owner.subject, clients: [owner.client] } }), value => value.close());
  let api: ReturnType<typeof apiServer> | undefined, secondApi: ReturnType<typeof apiServer> | undefined, guestApi: ReturnType<typeof apiServer> | undefined;
  const headers = (key: string = randomUUID()) => ({ host: 'business.example', authorization: 'Bearer buyer',
    'ucp-agent': `profile="${platformUrl}"`, 'request-id': randomUUID(), 'idempotency-key': key });
  const directory = path.resolve('.cache/release', randomUUID());
  await mkdir(directory, { recursive: true });
  let journal = own(new CommerceJournal(path.join(directory, 'client.sqlite')), value => value.close());
  try {
    await seedRetailer(retailerDb);
    retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const mapping = await approveMapping(pool, scope, defaultMapping, 'release-operator');
    await approveMapping(pool, foreign, defaultMapping, 'other-operator');
    await enqueueImport(pool, scope, mapping); await runImportJob(pool, scope, retailerOrigin, token, true);
    const variant = (await searchCatalog(pool, scope, 'tee'))[0]!;
    const payload = { line_items: [{ item: { id: variant.id }, quantity: 1 }] };
    api = makeApi(pool); secondApi = makeApi(secondPool);
    let cart: any;
    await t.test('two API instances converge concurrent same-key writes to one retailer effect', async () => {
      const key = randomUUID();
      const responses = await Promise.all(Array.from({ length: 12 }, (_, index) => (index % 2 ? api! : secondApi!)
        .inject({ method: 'POST', url: '/ucp/carts', headers: headers(key), payload })));
      // In-flight requests may report pending; retrying the original key converges after completion.
      assert(responses.every(response => [201,503].includes(response.statusCode)), responses.map(response => response.body).join('\n'));
      const replay = await secondApi!.inject({ method: 'POST', url: '/ucp/carts', headers: headers(key), payload });
      assert.equal(replay.statusCode, 201, replay.body); cart = replay.json();
      assert.equal(dispatches, 1);
      assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM carts')).rows[0].n, 1);
    });
    await t.test('operator authorization, strict controls, audit and runtime-role RLS', async () => {
      assert.equal((await api!.inject({ method: 'PUT', url: '/admin/commerce-controls', headers: headers(),
        payload: { capability: 'cart', writesEnabled: false } })).statusCode, 403);
      assert.equal((await api!.inject({ method: 'PUT', url: '/admin/commerce-controls', headers: { ...headers(), authorization: 'Bearer operator' },
        payload: { capability: 'cart', writesEnabled: false, extra: true } })).statusCode, 400);
      const changed = await api!.inject({ method: 'PUT', url: '/admin/commerce-controls', headers: { ...headers(), authorization: 'Bearer operator' },
        payload: { capability: 'cart', writesEnabled: false } });
      assert.equal(changed.statusCode, 200);
      const controls = await commerceControls(secondPool, scope);
      assert.equal(controls.find(row => row.capability === 'cart')!.writesEnabled, false);
      assert.equal(controls.find(row => row.capability === 'checkout')!.writesEnabled, true);
      assert.equal((await commerceControls(pool, foreign)).find(row => row.capability === 'cart')!.writesEnabled, true);
      assert.equal((await pool.query('SELECT * FROM commerce_controls')).rowCount, 0);
      await assert.rejects(scoped(pool, scope, db => db.query('DELETE FROM commerce_control_events')), /permission denied/);
      assert.equal((await scoped(pool, scope, db => db.query('SELECT count(*)::int AS n FROM commerce_control_events'))).rows[0].n, 1);
    });
    await t.test('shutdown blocks new preparation and previously prepared dispatch; reads survive', async () => {
      const before = dispatches;
      const denied = await secondApi!.inject({ method: 'POST', url: '/ucp/carts', headers: headers(), payload });
      assert.equal(denied.statusCode, 503); assert.equal(denied.json().messages[0].code, 'cart_writes_disabled');
      assert.equal((await api!.inject({ url: `/ucp/carts/${cart.id}`, headers: headers() })).statusCode, 200);
      await setCommerceControl(pool, scope, { capability: 'cart', writesEnabled: true }, 'release-operator');
      const original = (await retailerDb.query('SELECT revision FROM carts WHERE id=$1', [cart.id])).rows[0];
      const cancel = await prepareOperation(pool, scope, owner, { type: 'cancel_cart', cartId: cart.id, expectedRevision: original.revision });
      await setCommerceControl(pool, scope, { capability: 'cart', writesEnabled: false }, 'release-operator');
      await assert.rejects(executeOperation(secondPool, scope, owner, cancel.id, adapter()), /cart_writes_disabled/);
      assert.equal(dispatches, before);
      await setCommerceControl(pool, scope, { capability: 'cart', writesEnabled: true }, 'release-operator');
      assert.equal((await executeOperation(pool, scope, owner, cancel.id, adapter())).state, 'succeeded');
    });
    let blockedCheckoutId = '';
    const checkoutOwner = { subject: owner.subject, client: 'checkout-client' };
    await t.test('checkout shutdown is independent of cart edits and fences prepared checkout dispatch', async () => {
      await setCommerceGrant(pool, scope, checkoutOwner, 'active');
      const create = await prepareOperation(pool, scope, checkoutOwner, { type: 'create_cart', items: [{ variantId: retailerItems[0]!.ma_bien_the, quantity: 1 }] });
      const result = await executeOperation(pool, scope, checkoutOwner, create.id, adapter());
      const ownedCart = result.outcome!.cart as { id: string; revision: number };
      await setCommerceControl(pool, scope, { capability: 'checkout', writesEnabled: false }, 'release-operator');
      await assert.rejects(prepareOperation(pool, scope, checkoutOwner, { type: 'create_checkout', cartId: ownedCart.id, expectedRevision: ownedCart.revision }), /checkout_writes_disabled/);
      const edit = await prepareOperation(pool, scope, checkoutOwner, { type: 'replace_cart', cartId: ownedCart.id, expectedRevision: ownedCart.revision, items: [{ variantId: retailerItems[0]!.ma_bien_the, quantity: 2 }] });
      assert.equal((await executeOperation(pool, scope, checkoutOwner, edit.id, adapter())).state, 'succeeded');
      const current = await readCart(pool, scope, checkoutOwner, ownedCart.id, adapter());
      await setCommerceControl(pool, scope, { capability: 'checkout', writesEnabled: true }, 'release-operator');
      blockedCheckoutId = (await prepareOperation(pool, scope, checkoutOwner, { type: 'create_checkout', cartId: ownedCart.id, expectedRevision: Number(current.revision) })).id;
      await setCommerceControl(pool, scope, { capability: 'checkout', writesEnabled: false }, 'release-operator');
      await assert.rejects(executeOperation(secondPool, scope, checkoutOwner, blockedCheckoutId, adapter()), /checkout_writes_disabled/);
      assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM checkouts')).rows[0].n, 0);
    });
    let pendingKey = '', preparedId = '', restoredCartId = '';
    const guestProof = guestToken(), guestKey = randomUUID();
    const guestJournalOwner = createHash('sha256').update(guestProof).digest('hex');
    let restoreReady = false;
    await t.test('cold backup includes both databases, uncertain UCP request, job lease and request-only client journal', async () => {
      await assert.rejects(localPostgres({ directory: source.directory, password: new URL(source.adminUrl).password }), /Snapshot is still running/);
      guestApi = makeApi(pool, true);
      const guestHeaders = { ...headers(guestKey), 'x-shopping-session': guestProof }; delete (guestHeaders as Partial<typeof guestHeaders>).authorization;
      assert.equal((await guestApi.inject({ method: 'POST', url: '/ucp/shopping-sessions', headers: guestHeaders, payload: {} })).statusCode, 200);
      journal.db.prepare('INSERT INTO guests(id,csrf,expires) VALUES(?,?,?)').run(guestJournalOwner, guestToken(), Date.now() + 86400000);
      journal.prepare({ key: guestKey, owner: guestJournalOwner, endpoint: 'https://business.example/ucp', method: 'POST', path: '/carts', body: payload });
      loss = true;
      assert.equal((await guestApi.inject({ method: 'POST', url: '/ucp/carts', headers: guestHeaders, payload })).statusCode, 503);
      pendingKey = randomUUID();
      journal.prepare({ key: pendingKey, owner: 'release-buyer:ucp', endpoint: 'https://business.example/ucp', method: 'POST', path: '/carts', body: payload });
      loss = true;
      const uncertain = await api!.inject({ method: 'POST', url: '/ucp/carts', headers: headers(pendingKey), payload });
      assert.equal(uncertain.statusCode, 503);
      await setCommerceGrant(pool, scope, { subject: owner.subject, client: 'prepared-client' }, 'active');
      preparedId = (await prepareOperation(pool, scope, { subject: owner.subject, client: 'prepared-client' },
        { type: 'create_cart', items: [{ variantId: retailerItems[0]!.ma_bien_the, quantity: 1 }] })).id;
      await enqueueImport(pool, scope, mapping);
      await scoped(pool, scope, db => db.query("UPDATE jobs SET state='running',lease=gen_random_uuid(),lease_until=now()-interval '1 minute' WHERE state='pending'"));
      for (const capability of ['cart','checkout']) await setCommerceControl(pool, scope, { capability, writesEnabled: false }, 'restore-freeze');
      journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires) VALUES(?,?,?,?,?)').run('session', 'owner', 'must-not-back-up', 'csrf', Date.now()+60000);
      journal.db.prepare('INSERT INTO logins(id,verifier,nonce,expires) VALUES(?,?,?,?)').run('login', 'private-verifier', 'nonce', Date.now()+60000);
      const journalBackup = path.join(directory, 'journal-backup.sqlite');
      journal.backupRequests(journalBackup);
      assert.throws(() => journal.backupRequests(journalBackup), /EEXIST/);
      await closeResources();
      const snapshot = path.join(directory, 'cold-postgres');
      await cp(source.directory, snapshot, { recursive: true, errorOnExist: true, force: false });
      restored = own(await localPostgres({ directory: snapshot, password: new URL(source.adminUrl).password }), value => value.postgres.stop());
      assert.notEqual(restored.directory, source.directory);
      pool = own(database(restored.databaseUrl), value => value.end()); secondPool = own(database(restored.databaseUrl), value => value.end());
      retailerDb = own(database(restored.retailerUrl), value => value.end());
      retailer = own(retailerServer(retailerDb, token), value => value.close()); retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
      api = makeApi(pool); secondApi = makeApi(secondPool); guestApi = makeApi(pool, true);
      await cp(journalBackup, path.join(directory, 'restored-client.sqlite'), { errorOnExist: true, force: false });
      journal = own(new CommerceJournal(path.join(directory, 'restored-client.sqlite')), value => value.close());
      assert.equal(journal.db.prepare('SELECT count(*) AS n FROM sessions').get()!.n, 0);
      assert.equal(journal.db.prepare('SELECT count(*) AS n FROM logins').get()!.n, 0);
      assert(journal.get('release-buyer:ucp', pendingKey));
      assert(journal.get(guestJournalOwner, guestKey));
      assert.equal(journal.db.prepare('SELECT count(*) AS n FROM guests').get()!.n, 1);
      assert((await commerceControls(pool, scope)).every(control => !control.writesEnabled));
      assert.equal((await searchCatalog(pool, scope, 'tee'))[0]!.id, variant.id);
      restoreReady = true;
    });
    if (!restoreReady) return;
    await t.test('restored journal reconciles retailer truth without dispatch; prepared writes stay blocked', async () => {
      const before = dispatches;
      const entry = journal.get('release-buyer:ucp', pendingKey)!;
      const result = await dispatchCommerce(journal, entry, platformUrl, 'buyer', async (_url, method, sent, body) => {
        const response = await secondApi!.inject({ method: method as 'POST', url: '/ucp/carts', headers: { ...sent, host: 'business.example', 'content-type': 'application/json' }, payload: JSON.stringify(body) });
        return { status: response.statusCode, body: response.json() };
      });
      assert.equal(result.status, 201, JSON.stringify(result)); restoredCartId = result.body.id;
      assert.equal(dispatches, before);
      await assert.rejects(executeOperation(pool, scope, { subject: owner.subject, client: 'prepared-client' }, preparedId, adapter()), /cart_writes_disabled/);
      await assert.rejects(executeOperation(pool, scope, checkoutOwner, blockedCheckoutId, adapter()), /checkout_writes_disabled/);
      assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM carts')).rows[0].n, 4);
      assert.equal((await scoped(pool, scope, db => db.query('SELECT count(*)::int AS n FROM ucp_requests WHERE key=$1', [pendingKey]))).rows[0].n, 1);
      assert.equal((await runImportJob(pool, scope, retailerOrigin, token, true))?.accepted, retailerItems.length);
      await setCommerceGrant(pool, scope, owner, 'revoked');
      assert.equal((await api!.inject({ url: `/ucp/carts/${restoredCartId}`, headers: headers() })).statusCode, 403);
      const operation = (await scoped(pool, scope, db => db.query('SELECT operation_id FROM ucp_requests WHERE key=$1', [pendingKey]))).rows[0].operation_id;
      assert.equal((await recoverOperation(pool, scope, owner, operation, adapter())).state, 'succeeded');
      assert.equal(dispatches, before);
    });
    await t.test('guest session and journal survive a cold database restore and reconcile without dispatch', async () => {
      const before = dispatches;
      const restoredOwner = await guestOwner(pool, scope, ucpGuestClient(platformUrl), guestProof);
      assert(restoredOwner.subject.startsWith('guest:'));
      const response = await dispatchCommerce(journal, journal.get(guestJournalOwner, guestKey)!, platformUrl, `Guest ${guestProof}`,
        async (_url, method, sent = {}, body) => {
          assert.equal(sent.authorization, undefined); assert.equal(sent['x-shopping-session'], guestProof);
          const result = await guestApi!.inject({ method: method as 'POST', url: '/ucp/carts', headers: { ...sent, host: 'business.example', 'content-type': 'application/json' }, payload: JSON.stringify(body) });
          return { status: result.statusCode, body: result.json() };
        });
      assert.equal(response.status, 201, JSON.stringify(response));
      assert.equal(dispatches, before); assert.equal((await readCart(pool, scope, restoredOwner, response.body.id, adapter())).total, 150000);
      assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM carts')).rows[0].n, 4);
      await assert.rejects(guestOwner(pool, scope, ucpGuestClient(platformUrl), guestToken()), /shopping_session_required/);
      assert(journal.get(guestJournalOwner, guestKey)!.response);
    });
    await t.test('PostgreSQL request budget is shared between API instances', async () => {
      await scoped(pool, scope, db => db.query('DELETE FROM request_limits'));
      const results = await Promise.all(Array.from({ length: 126 }, (_, index) => (index % 2 ? api! : secondApi!).inject({
        url: '/admin/commerce-controls', headers: { ...headers(), authorization: 'Bearer operator' } })));
      assert.equal(results.filter(result => result.statusCode === 200).length, 120);
      assert.equal(results.filter(result => result.statusCode === 429).length, 6);
      assert(results.filter(result => result.statusCode === 429).every(result => result.headers['retry-after'] === '60'));
    });
  } finally {
    await closeResources();
  }
});
