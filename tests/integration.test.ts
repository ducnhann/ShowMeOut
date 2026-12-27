import {prepareFixtureOperation as prepareOperation} from './fixtures/channels.ts';
import {approveFixtureMapping as approveMapping} from './fixtures/channels.ts';
import { guestOwner } from '../apps/api/guest-shopping.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { localPostgres, availablePort } from '../scripts/local-postgres.ts';
import { database, scoped } from '../apps/api/db.ts';
import { activate, searchCatalog, getCatalogItem } from '../apps/api/catalog.ts';
import { defaultMapping, type Scope } from '../packages/contracts/catalog.ts';
import { retailerItems } from '../packages/contracts/retailer-fixture.ts';
import { expandedRetailerItems } from '../packages/contracts/retailer-fixture.ts';
import { platformProfile } from '../apps/demo-client/ucp.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { apiServer } from '../apps/api/server.ts';
import { AppError } from '../packages/contracts/errors.ts';
import { fetchSnapshot, retailerOperations } from '../apps/api/retailer.ts';
import { executeRetailerOperation } from '../apps/mock-retailer/commerce.ts';
import { executeOperation, getOperation, listRecentOperations, recoverOperation, setCommerceGrant, syncCheckout } from '../apps/api/operations.ts';
import { seedBuyer } from '../apps/mock-retailer/hosted.ts';
import {reviewWithRecipient} from './fixtures/checkout-policy.ts';

test('real PostgreSQL + retailer HTTP + durable import + official MCP client', { timeout: 120000 }, async t => {
  const pg = await localPostgres();
  const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' };
  const other: Scope = { tenant: randomUUID(), environment: 'test' };
  const token = randomUUID(); await seedRetailer(retailerDb);
  let retailer = retailerServer(retailerDb, token, { allowTestFaults: true }); const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
  let api: ReturnType<typeof apiServer> | undefined;
  let hostedCheckout: { id: string; continueUrl: string } | undefined;
  try {
    const mapping = await approveMapping(pool, scope, defaultMapping, 'test-operator');
    await approveMapping(pool, other, defaultMapping, 'other-operator');
    const job = await enqueueImport(pool, scope, mapping);
    assert.equal(await enqueueImport(pool, scope, mapping), job);
    await t.test('worker imports complete snapshot and observes approval', async () => {
      const result = await runImportJob(pool, scope, retailerOrigin, token, true);
      assert.equal(result?.accepted, 2); assert.equal(await runImportJob(pool, scope, retailerOrigin, token, true), null);
      assert.equal((await searchCatalog(pool, scope, 'tee')).length, 2);
    });
    await t.test('retailer operations are durable, idempotent and revision-checked', async () => {
      const ownerKey = 'principal-a:client-a'; const operationId = randomUUID();
      const create = { operationId, ownerKey, type: 'create_cart' as const,
        items: [{ variantId: retailerItems[0]!.ma_bien_the, quantity: 2 }] };
      const [first, replay] = await Promise.all([executeRetailerOperation(retailerDb, create), executeRetailerOperation(retailerDb, create)]);
      assert.deepEqual(replay, first);
      const cart = first.cart as { id: string; revision: number; total: number };
      assert.equal(cart.total, 300000);
      assert.equal((await retailerDb.query('SELECT count(*)::int AS count FROM carts')).rows[0].count, 1);
      await assert.rejects(executeRetailerOperation(retailerDb, { ...create,
        items: [{ variantId: retailerItems[0]!.ma_bien_the, quantity: 1 }] }), /operation_payload_conflict/);

      const stale = await executeRetailerOperation(retailerDb, { operationId: randomUUID(), ownerKey, type: 'replace_cart',
        cartId: cart.id, expectedRevision: cart.revision + 1, items: create.items });
      assert.deepEqual(stale, { status: 'failed_confirmed', error: 'revision_conflict' });
      const edited = (await executeRetailerOperation(retailerDb, { operationId: randomUUID(), ownerKey, type: 'replace_cart',
        cartId: cart.id, expectedRevision: cart.revision, items: [{ ...create.items[0]!, quantity: 3 }] })).cart as { revision: number; subtotal: number; total: number };
      assert.deepEqual({ subtotal: edited.subtotal, total: edited.total }, { subtotal: 450000, total: 450000 });

      const checkoutInputs = [randomUUID(), randomUUID()].map(id => ({ operationId: id, ownerKey, type: 'create_checkout' as const,
        cartId: cart.id, expectedRevision: edited.revision, buyerSubject: 'user-a' }));
      const checkoutResults = await Promise.all(checkoutInputs.map(input => executeRetailerOperation(retailerDb, input)));
      assert.equal(checkoutResults.filter(result => result.status === 'succeeded').length, 1);
      hostedCheckout = checkoutResults.find(result => result.status === 'succeeded')!.checkout as typeof hostedCheckout;
      assert.equal((await retailerDb.query('SELECT count(*)::int AS count FROM checkouts')).rows[0].count, 1);
      const lookup = await retailer.inject({ method: 'GET', url: `/commerce/operations/${operationId}?ownerKey=${encodeURIComponent(ownerKey)}`,
        headers: { authorization: `Bearer ${token}` } });
      assert.equal(lookup.statusCode, 200);
      assert.deepEqual(lookup.json(), first);
      assert.equal((await retailer.inject({ method: 'GET', url: `/commerce/carts/${cart.id}?ownerKey=other`,
        headers: { authorization: `Bearer ${token}` } })).statusCode, 404);

      const lostOperation = randomUUID();
      await assert.rejects(fetch(`${retailerOrigin}/commerce/operations`, { method: 'POST', headers: {
        authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-test-fault': 'drop_after_commit', connection: 'close',
      }, body: JSON.stringify({ operationId: lostOperation, ownerKey: 'principal-b:client-a', type: 'create_cart',
        items: [{ variantId: retailerItems[1]!.ma_bien_the, quantity: 1 }] }) }));
      await retailer.close();
      retailer = retailerServer(retailerDb, token, { allowTestFaults: true });
      await retailer.listen({ host: '127.0.0.1', port: Number(new URL(retailerOrigin).port) });
      const recovered = await retailer.inject({ method: 'GET',
        url: `/commerce/operations/${lostOperation}?ownerKey=${encodeURIComponent('principal-b:client-a')}`,
        headers: { authorization: `Bearer ${token}` } });
      assert.equal(recovered.statusCode, 200);
      assert.equal(recovered.json().status, 'succeeded');
    });
    await t.test('hosted checkout binds the original buyer and confirms only after POST', async () => {
      assert(hostedCheckout);
      const buyerSecret = `${randomUUID()}-${randomUUID()}`;
      const wrongSecret = `${randomUUID()}-${randomUUID()}`;
      await seedBuyer(retailerDb, 'user-a', buyerSecret);
      await seedBuyer(retailerDb, 'user-wrong', wrongSecret);
      const continuation = new URL(hostedCheckout.continueUrl);
      const preview = await retailer.inject({ method: 'GET', url: `${continuation.pathname}${continuation.search}` });
      assert.equal(preview.statusCode, 200);
      assert.equal((await retailerDb.query('SELECT continuation_redeemed_at FROM checkouts WHERE id=$1', [hostedCheckout.id])).rows[0].continuation_redeemed_at, null);
      const preCookie = String(preview.headers['set-cookie']).split(';')[0]!;
      const csrf = preview.body.match(/name="csrf" value="([^"]+)"/)![1]!;
      const reference = continuation.searchParams.get('token')!;
      const form = (buyer: string, secret: string, csrfValue = csrf) => new URLSearchParams({ token: reference, csrf: csrfValue, buyer, secret }).toString();
      assert.equal((await retailer.inject({ method: 'POST', url: '/checkout/continue', headers: {
        cookie: preCookie, 'content-type': 'application/x-www-form-urlencoded',
      }, payload: form('user-wrong', wrongSecret) })).statusCode, 403);

      const freshPreview = await retailer.inject({ method: 'GET', url: `${continuation.pathname}${continuation.search}` });
      const freshPre = String(freshPreview.headers['set-cookie']).split(';')[0]!;
      const freshCsrf = freshPreview.body.match(/name="csrf" value="([^"]+)"/)![1]!;
      const login = await retailer.inject({ method: 'POST', url: '/checkout/continue', headers: {
        cookie: freshPre, 'content-type': 'application/x-www-form-urlencoded',
      }, payload: form('user-a', buyerSecret, freshCsrf) });
      assert.equal(login.statusCode, 303, login.body);
      const sessionCookie = String(login.headers['set-cookie']).split(';')[0]!;
      assert.equal((await retailer.inject({ method: 'GET', url: `${continuation.pathname}${continuation.search}` })).statusCode, 404);
      assert.equal((await retailer.inject({ method: 'GET', url: `/checkout/${hostedCheckout.id}` })).statusCode, 401);

      const checkout = await reviewWithRecipient(retailer,hostedCheckout.id,sessionCookie);
      assert.equal(checkout.statusCode, 200);
      const confirmCsrf = checkout.body.match(/name="csrf" value="([^"]+)"/)![1]!;
      assert.equal((await retailer.inject({ method: 'POST', url: `/checkout/${hostedCheckout.id}/confirm`, headers: {
        cookie: sessionCookie, 'content-type': 'application/x-www-form-urlencoded',
      }, payload: new URLSearchParams({ csrf: 'wrong-token-that-is-long-enough' }).toString() })).statusCode, 403);
      const confirm = () => retailer.inject({ method: 'POST', url: `/checkout/${hostedCheckout!.id}/confirm`, headers: {
        cookie: sessionCookie, 'content-type': 'application/x-www-form-urlencoded',
      }, payload: new URLSearchParams({ csrf: confirmCsrf }).toString() });
      const placed = await confirm();
      assert.equal(placed.statusCode, 303);
      assert.equal((await confirm()).headers.location, placed.headers.location);
      const order = await retailer.inject({ method: 'GET', url: String(placed.headers.location), headers: { cookie: sessionCookie } });
      assert.equal(order.statusCode, 200); assert.match(order.body, /placed/);
      assert.equal((await retailerDb.query('SELECT count(*)::int AS count FROM orders')).rows[0].count, 1);

      const expiringCart = await executeRetailerOperation(retailerDb, { operationId: randomUUID(), ownerKey: 'principal-expiring',
        type: 'create_cart', items: [{ variantId: retailerItems[0]!.ma_bien_the, quantity: 1 }] });
      const expiringCartState = expiringCart.cart as { id: string; revision: number };
      const expiringCheckout = await executeRetailerOperation(retailerDb, { operationId: randomUUID(), ownerKey: 'principal-expiring',
        type: 'create_checkout', cartId: expiringCartState.id, expectedRevision: expiringCartState.revision, buyerSubject: 'user-a' });
      const expiring = expiringCheckout.checkout as { id: string; continueUrl: string };
      await retailerDb.query("UPDATE checkouts SET continuation_expires_at=now()-interval '1 second' WHERE id=$1", [expiring.id]);
      const expiredUrl = new URL(expiring.continueUrl);
      assert.equal((await retailer.inject({ method: 'GET', url: `${expiredUrl.pathname}${expiredUrl.search}` })).statusCode, 404);
    });
    await t.test('middleware persists intent, ownership and unknown-outcome recovery before dispatch', async () => {
      const adapter = retailerOperations(retailerOrigin, token, true);
      const owner = { subject: 'user-c', client: 'claude-c' };
      await setCommerceGrant(pool, scope, owner, 'active');
      const intent = { type: 'create_cart' as const, items: [{ variantId: retailerItems[0]!.ma_bien_the, quantity: 1 }] };
      const prepared = await prepareOperation(pool, scope, owner, intent);
      assert.deepEqual(await prepareOperation(pool, scope, owner, intent), prepared);
      await assert.rejects(prepareOperation(pool, scope, owner, { ...intent,
        items: [{ variantId: retailerItems[0]!.ma_bien_the, quantity: 2 }] }), /operation_slot_conflict/);
      const created = await executeOperation(pool, scope, owner, prepared.id, adapter);
      assert.equal(created.state, 'succeeded');
      assert.equal((await getOperation(pool, scope, owner, prepared.id)).state, 'succeeded');
      assert((await listRecentOperations(pool, scope, owner)).some(operation => operation.id === prepared.id));
      const cart = (created.outcome as { cart: { id: string; revision: number } }).cart;

      const other = { subject: 'user-other', client: owner.client };
      await setCommerceGrant(pool, scope, other, 'active');
      await assert.rejects(prepareOperation(pool, scope, other, { type: 'replace_cart', cartId: cart.id,
        expectedRevision: cart.revision, items: intent.items }), /ownership_denied/);
      const otherClient = { subject: owner.subject, client: 'claude-other' };
      await setCommerceGrant(pool, scope, otherClient, 'active');
      await assert.rejects(prepareOperation(pool, scope, otherClient, { type: 'replace_cart', cartId: cart.id,
        expectedRevision: cart.revision, items: intent.items }), /ownership_denied/);
      await assert.rejects(getOperation(pool, scope, otherClient, prepared.id), /operation_not_found/);

      const cancel = await prepareOperation(pool, scope, owner, { type: 'cancel_cart', cartId: cart.id, expectedRevision: cart.revision });
      assert.equal((await executeOperation(pool, scope, owner, cancel.id, adapter)).state, 'succeeded');
      const nextLifecycle = await prepareOperation(pool, scope, owner, intent);
      assert.notEqual(nextLifecycle.id, prepared.id);
      const nextCreated = await executeOperation(pool, scope, owner, nextLifecycle.id, adapter);
      assert.equal(nextCreated.state, 'succeeded');
      const nextCart = (nextCreated.outcome as { cart: { id: string; revision: number } }).cart;
      const checkoutIntent = await prepareOperation(pool, scope, owner, { type: 'create_checkout', cartId: nextCart.id, expectedRevision: nextCart.revision });
      const checkoutResult = await executeOperation(pool, scope, owner, checkoutIntent.id, adapter);
      const ownedCheckout = (checkoutResult.outcome as { checkout: { id: string } }).checkout;
      const retailerConnection = await retailerDb.connect();
      try {
        await retailerConnection.query('BEGIN');
        const checkoutRow = (await retailerConnection.query('SELECT * FROM checkouts WHERE id=$1 FOR UPDATE', [ownedCheckout.id])).rows[0];
        await retailerConnection.query("UPDATE checkouts SET status='completed',revision=revision+1 WHERE id=$1", [ownedCheckout.id]);
        await retailerConnection.query(`INSERT INTO orders(checkout_id,owner_key,status,currency,total) VALUES($1,$2,'placed',$3,$4)`,
        [ownedCheckout.id, checkoutRow.owner_key, checkoutRow.currency, checkoutRow.total]);
        await retailerConnection.query('COMMIT');
      } catch (error) { await retailerConnection.query('ROLLBACK'); throw error; }
      finally { retailerConnection.release(); }
      const synchronized = await syncCheckout(pool, scope, owner, ownedCheckout.id, adapter);
      assert.equal((synchronized.order as { status: string }).status, 'placed');
      assert.equal(await scoped(pool, scope, async db => (await db.query("SELECT count(*)::int AS count FROM owned_resources WHERE kind='order'")).rows[0].count), 1);

      const recoveringOwner = { subject: 'user-recover', client: 'claude-c' };
      await setCommerceGrant(pool, scope, recoveringOwner, 'active');
      const recovering = await prepareOperation(pool, scope, recoveringOwner, intent);
      const lostAdapter = { ...adapter, execute: async (operation: Parameters<typeof executeRetailerOperation>[1]) => {
        await executeRetailerOperation(retailerDb, operation); throw new Error('response_lost');
      } };
      assert.equal((await executeOperation(pool, scope, recoveringOwner, recovering.id, lostAdapter)).state, 'unknown_outcome');
      await setCommerceGrant(pool, scope, recoveringOwner, 'revoked');
      assert.equal((await recoverOperation(pool, scope, recoveringOwner, recovering.id, adapter)).state, 'succeeded');
      await assert.rejects(getOperation(pool, scope, recoveringOwner, recovering.id), /grant_inactive/);
      await assert.rejects(executeOperation(pool, scope, recoveringOwner, recovering.id, adapter), /grant_inactive/);
      await assert.rejects(prepareOperation(pool, scope, recoveringOwner, intent), /grant_inactive/);

      const delayedOwner = { subject: 'user-delayed', client: 'claude-c' };
      await setCommerceGrant(pool, scope, delayedOwner, 'active');
      const delayedIntent = await prepareOperation(pool, scope, delayedOwner, intent);
      let delayedCommit: Promise<unknown> | undefined;
      const delayedAdapter = { ...adapter, execute: async (operation: Parameters<typeof executeRetailerOperation>[1]) => {
        delayedCommit = new Promise((resolve, reject) => setTimeout(() => void executeRetailerOperation(retailerDb, operation).then(resolve, reject), 200));
        throw new Error('dispatch_timeout');
      } };
      assert.equal((await executeOperation(pool, scope, delayedOwner, delayedIntent.id, delayedAdapter)).state, 'unknown_outcome');
      assert.equal((await recoverOperation(pool, scope, delayedOwner, delayedIntent.id, adapter)).state, 'unknown_outcome');
      await delayedCommit;
      assert.equal((await recoverOperation(pool, scope, delayedOwner, delayedIntent.id, adapter)).state, 'succeeded');

      const expiringOwner = { subject: 'user-expiring', client: 'claude-c' };
      await setCommerceGrant(pool, scope, expiringOwner, 'active');
      const expiringIntent = await prepareOperation(pool, scope, expiringOwner, intent);
      await scoped(pool, scope, db => db.query("UPDATE operation_intents SET valid_until=now()-interval '1 second' WHERE id=$1", [expiringIntent.id]));
      let expiredDispatches = 0;
      const expiryAdapter = { ...adapter, execute: async (operation: Parameters<typeof executeRetailerOperation>[1]) => {
        expiredDispatches++; return executeRetailerOperation(retailerDb, operation);
      } };
      assert.equal((await executeOperation(pool, scope, expiringOwner, expiringIntent.id, expiryAdapter)).state, 'expired');
      assert.equal(expiredDispatches, 0);

      const unsafeOwner = { subject: 'user-unsafe', client: 'claude-c' };
      await setCommerceGrant(pool, scope, unsafeOwner, 'active');
      const unsafeIntent = await prepareOperation(pool, scope, unsafeOwner, intent);
      await assert.rejects(executeOperation(pool, scope, unsafeOwner, unsafeIntent.id,
        { ...adapter, guarantee: 'none' } as never), /unsafe_retailer_guarantee/);

      const revokedBeforeDispatch = { subject: 'user-revoked', client: 'claude-c' };
      await setCommerceGrant(pool, scope, revokedBeforeDispatch, 'active');
      const blocked = await prepareOperation(pool, scope, revokedBeforeDispatch, intent);
      await setCommerceGrant(pool, scope, revokedBeforeDispatch, 'revoked');
      let dispatches = 0;
      const countingAdapter = { ...adapter, execute: async (operation: Parameters<typeof executeRetailerOperation>[1]) => {
        dispatches++; return executeRetailerOperation(retailerDb, operation);
      } };
      assert.equal((await executeOperation(pool, scope, revokedBeforeDispatch, blocked.id, countingAdapter)).state, 'failed_confirmed');
      assert.equal(dispatches, 0);
    });
    const initial = await searchCatalog(pool, scope, ''); const variant = initial[0]!;
    await t.test('public MCP commerce uses guest ownership and completes the retailer-hosted order', async () => {
      const port = await availablePort(); const origin = `http://127.0.0.1:${port}`;
      const commerceApi = apiServer(pool, { origin, issuer: 'https://identity.example/', scope,
        authenticate: async () => { throw new AppError('unauthorized', 401); }, commerce: { retailer: retailerOperations(retailerOrigin, token, true) } });
      await commerceApi.listen({ host: '127.0.0.1', port });
      const connect = async (bearer?: string) => {
        const client = new Client({ name: 'commerce-integration', version: '0.1.0' });
        await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { requestInit: { headers: bearer ? { authorization: bearer } : {} } }));
        return client;
      };
      const catalogClient = await connect(); const commerceClient = await connect();
      const otherClient = await connect('Bearer stale-auth0-token');
      let shoppingSession = '';
      const call = async (name: string, args: Record<string, unknown>) => {
        const response = await commerceClient.callTool({ name, arguments: name === 'start_shopping_session' ? args : { shoppingSession, ...args } });
        assert.notEqual(response.isError, true, name);
        return JSON.parse((response.content as { text: string }[])[0]!.text);
      };
      try {
        assert((await catalogClient.listTools()).tools.some(tool => tool.name === 'start_shopping_session'));
        assert.deepEqual((await otherClient.listTools()).tools.map(tool => tool.name), (await commerceClient.listTools()).tools.map(tool => tool.name));
        shoppingSession = (await call('start_shopping_session', {})).shoppingSession;
        assert((await commerceClient.listTools()).tools.some(tool => tool.name === 'prepare_mutation'));
        const secret = `${randomUUID()}-${randomUUID()}`;
        await seedBuyer(retailerDb, 'mcp-buyer', secret);
        const before = (await retailerDb.query('SELECT count(*)::int AS count FROM carts')).rows[0].count as number;
        const prepared = await call('prepare_mutation', { type: 'create_cart', items: [{ variantId: variant.id, quantity: 1 }] });
        assert.equal((await commerceClient.callTool({ name: 'prepare_mutation', arguments: {
          type: 'create_cart', items: [{ variantId: variant.id, quantity: 1 }], cartId: randomUUID(),
        } })).isError, true);
        assert.equal((await retailerDb.query('SELECT count(*)::int AS count FROM carts')).rows[0].count, before);
        const created = await call('execute_mutation', { id: prepared.id });
        assert.equal(created.state, 'succeeded');
        assert.equal((await retailerDb.query('SELECT count(*)::int AS count FROM carts')).rows[0].count, before + 1);
        const cart = created.outcome.cart as { id: string; revision: number; total: number };
        assert.equal(cart.total, variant.priceMinor);
        assert.equal((await call('get_cart', { id: cart.id })).id, cart.id);
        assert.equal((await commerceClient.callTool({ name: 'prepare_mutation', arguments: { shoppingSession, type: 'set_vouchers', cartId: cart.id, expectedRevision: cart.revision, codes: ['SAVE10'] } })).isError, true);
        const change = await call('prepare_mutation', { type: 'replace_cart', cartId: cart.id, expectedRevision: cart.revision, items: [{ variantId: variant.id, quantity: 2 }] });
        const edited = (await call('execute_mutation', { id: change.id })).outcome.cart as { revision: number; total: number };
        assert.equal(edited.total, 2 * cart.total);
        const checkoutIntent = await call('prepare_mutation', { type: 'create_checkout', cartId: cart.id, expectedRevision: edited.revision });
        const checkout = (await call('execute_mutation', { id: checkoutIntent.id })).outcome.checkout as { id: string; continueUrl: string };
        assert.equal((await call('get_checkout', { id: checkout.id })).checkout.status, 'requires_buyer');
        const continueUrl = new URL(checkout.continueUrl);
        const preview = await retailer.inject({ method: 'GET', url: `${continueUrl.pathname}${continueUrl.search}` });
        const pre = String(preview.headers['set-cookie']).split(';')[0]!;
        const csrf = preview.body.match(/name="csrf" value="([^"]+)"/)![1]!;
        const login = await retailer.inject({ method: 'POST', url: '/checkout/continue', headers: {
          cookie: pre, 'content-type': 'application/x-www-form-urlencoded',
        }, payload: new URLSearchParams({ token: continueUrl.searchParams.get('token')!, csrf, buyer: 'mcp-buyer', secret }).toString() });
        assert.equal(login.statusCode, 303);
        const session = String(login.headers['set-cookie']).split(';')[0]!;
        const page = await reviewWithRecipient(retailer,checkout.id,session);
        const confirmation = await retailer.inject({ method: 'POST', url: `/checkout/${checkout.id}/confirm`, headers: {
          cookie: session, 'content-type': 'application/x-www-form-urlencoded',
        }, payload: new URLSearchParams({ csrf: page.body.match(/name="csrf" value="([^"]+)"/)![1]! }).toString() });
        assert.equal(confirmation.statusCode, 303);
        assert.equal((await call('get_checkout', { id: checkout.id })).order.status, 'placed');
        assert((await call('recent_operations', {})).some((entry: { id: string }) => entry.id === checkoutIntent.id));
        const owner = await guestOwner(pool, scope, 'mcp', shoppingSession);
        await setCommerceGrant(pool, scope, owner, 'revoked');
        assert.equal((await commerceClient.callTool({ name: 'recover_mutation', arguments: { shoppingSession, id: checkoutIntent.id } })).isError, true);
        assert.equal((await commerceClient.callTool({ name: 'get_cart', arguments: { shoppingSession, id: cart.id } })).isError, true);
      } finally { await otherClient.close(); await commerceClient.close(); await catalogClient.close(); await commerceApi.close(); }
    });
    await t.test('C2 truncated traversal cannot activate or delete catalog rows', async () => {
      let requests = 0;
      const fault = createServer((_request, response) => {
        response.setHeader('content-type', 'application/json');
        if (requests++ === 0) response.end(JSON.stringify({ snapshot_id: 'fault-snapshot', revision: 2,
          items: [retailerItems[0]], next_cursor: 'next', complete: false, total: 2 }));
        else { response.statusCode = 503; response.end('{}'); }
      });
      await new Promise<void>(resolve => fault.listen(0, '127.0.0.1', resolve));
      const address = fault.address();
      assert(address && typeof address === 'object');
      try { await assert.rejects(fetchSnapshot(`http://127.0.0.1:${address.port}`, token, true), /source_response_rejected/); }
      finally { await new Promise<void>((resolve, reject) => fault.close(error => error ? reject(error) : resolve())); }
      assert.equal((await searchCatalog(pool, scope, '')).length, 2);
    });
    await t.test('RLS and pooled transaction context isolate tenants and environments', async () => {
      assert.equal((await searchCatalog(pool, other, '')).length, 0);
      assert.equal((await searchCatalog(pool, { ...scope, environment: 'demo' }, '')).length, 0);
      assert.equal((await pool.query('SELECT * FROM variants')).rowCount, 0);
      const role = (await pool.query('SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0];
      assert.equal(role.rolsuper, false); assert.equal(role.rolbypassrls, false);
      await assert.rejects(getCatalogItem(pool, other, variant.id), /not_found/);
      await assert.rejects(scoped(pool, scope, db => db.query('INSERT INTO tenants VALUES($1,$2)', [other.tenant, 'demo'])), /row-level security/);
    });
    await t.test('repeated import preserves IDs and rejects inconsistent source revisions or late activation', async () => {
      await activate(pool, scope, mapping, 1, {family:'live',observedAt:new Date().toISOString(), revision: 1, items: retailerItems, total: 2, complete: true });
      assert.equal((await searchCatalog(pool, scope, ''))[0]!.id, variant.id);
      await assert.rejects(activate(pool, scope, mapping, 1, {family:'live',observedAt:new Date().toISOString(), revision: 1, items: retailerItems, total: 2, complete: true }), /activation_conflict/);
      await assert.rejects(activate(pool, scope, mapping, 2, {family:'live',observedAt:new Date().toISOString(), revision: 1, items: [{ ...retailerItems[0], gia_ban: '1' }, retailerItems[1]], total: 2, complete: true }), /same_revision_conflict/);
      await assert.rejects(activate(pool, scope, mapping, 2, {family:'live',observedAt:new Date().toISOString(), revision: 2, items: [retailerItems[0]], total: 2, complete: true }), /incomplete_snapshot/);
      assert.equal((await searchCatalog(pool, scope, '')).length, 2);
    });
    await t.test('quarantine keeps prior expiry; no accidental deletion or fresh price', async () => {
      const before = await getCatalogItem(pool, scope, variant.id);
      const bad = retailerItems.map(item => item.ma_bien_the === before.retailerVariantId ? { ...item, gia_ban: 'bad', revision: 2 } : { ...item, revision: 2 });
      const result = await activate(pool, scope, mapping, 2, {family:'live',observedAt:new Date().toISOString(), revision: 2, items: bad, total: 2, complete: true });
      assert.equal(result.quarantined, 1);
      const after = await getCatalogItem(pool, scope, variant.id);
      assert.equal(after.commercialExpiresAt.toISOString(), before.commercialExpiresAt.toISOString());
      await scoped(pool, scope, db => db.query("UPDATE variants SET commercial_expires_at=now()-interval '1 second' WHERE canonical_id=$1", [variant.id]));
      const stale = await getCatalogItem(pool, scope, variant.id);
      assert.equal(stale.priceMinor, null); assert.equal(stale.availability, 'unknown');
    });
    await t.test('C3/C7 delta omission preserves rows and non-authoritative patches are rejected', async () => {
      const updated = { ...retailerItems[0], gia_ban: '160000', revision: 3 };
      await activate(pool, scope, mapping, 3, {family:'live',observedAt:new Date().toISOString(), source: 'retailer-rest-v1', mode: 'delta', revision: 3,
        items: [updated], tombstones: [], total: 1, complete: true });
      const rows = await searchCatalog(pool, scope, '');
      assert.equal(rows.length, 2);
      assert.equal(rows.find(row => row.retailerVariantId === updated.ma_bien_the)?.priceMinor, 160000);
      await assert.rejects(activate(pool, scope, mapping, 4, {family:'live',observedAt:new Date().toISOString(), source: 'untrusted-patch', mode: 'delta', revision: 4,
        items: [], tombstones: [], total: 0, complete: true } as never), /non_authoritative_source/);
    });
    await t.test('expired worker lease can be reclaimed and job failure is durable', async () => {
      const pending = await enqueueImport(pool, scope, mapping);
      await scoped(pool, scope, db => db.query("UPDATE jobs SET state='running',lease=$1,lease_until=now()-interval '1 second' WHERE id=$2", [randomUUID(), pending]));
      await assert.rejects(runImportJob(pool, scope, retailerOrigin, 'wrong-token-long-enough-for-http', true), /source_unauthorized/);
      const row = await scoped(pool, scope, async db => (await db.query('SELECT state,attempts,error_code FROM jobs WHERE id=$1', [pending])).rows[0]);
      assert.equal(row.state, 'pending'); assert.equal(row.attempts, 1); assert.equal(row.error_code, 'source_unauthorized');
    });
    await t.test('official MCP SDK discovers and invokes real catalog tools over HTTP', async () => {
      const port = await availablePort();
      const origin = `http://127.0.0.1:${port}`;
      api = apiServer(pool, { origin, issuer: 'https://identity.example/', scope, operatorSubjects: ['test'],
        // Both scopes, as this operator's token really carries: /admin/imports is read by the portal but counts as a write route,
        // and the gate now holds a token to the scopes it reports.
        authenticate: async header => { if (header !== 'Bearer local-test-only') throw new AppError('unauthorized', 401); return { subject: 'test', client: 'test-client', scopes: ['catalog:read', 'catalog:write'] }; } });
      await api.listen({ host: '127.0.0.1', port });
      const denied = await fetch(`${origin}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', connection: 'close' }, body: '{}' });
      assert.equal(denied.status, 400); assert.equal(denied.headers.get('www-authenticate'), null);
      // Stateless transport: GET (no SSE stream) and DELETE (no session), even with an empty JSON body, answer 405 immediately.
      for (const [method, headers] of [['GET', { accept: 'text/event-stream' }], ['DELETE', { 'content-type': 'application/json' }]] as const) {
        const response = await fetch(`${origin}/mcp`, { method, headers: { ...headers, connection: 'close' }, signal: AbortSignal.timeout(5000) });
        assert.equal(response.status, 405); assert.equal(response.headers.get('allow'), 'POST'); await response.body?.cancel();
      }
      const client = new Client({ name: 'showmeout-integration-check', version: '0.1.0' });
      try {
        await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)));
        assert.deepEqual((await client.listTools()).tools.map(tool => tool.name).sort(), ['get_product','get_showmeout_policy','list_categories','search_products']);
        const found = await client.callTool({ name: 'search_products', arguments: { query: 'tee' } });
        const content = found.content as { type: string; text: string }[];
        assert.equal(JSON.parse(content[0]!.text).length, 2);
        const product = await client.callTool({ name: 'get_product', arguments: { id: variant.id } });
        assert.notEqual(product.isError, true);
        const imports = await api!.inject({ method: 'GET', url: '/admin/imports', headers: {
          host: new URL(origin).host, authorization: 'Bearer local-test-only',
        } });
        assert.equal(imports.statusCode, 200);
        assert((imports.json() as { quarantine: { source_id: string }[] }).quarantine.some(row => row.source_id === variant.retailerVariantId));
      } finally { await client.close(); }
    });
    await t.test('UCP discovery, search, lookup and detail use the same catalog over HTTP', async () => {
      const origin = 'https://showmeout.example';
      const platformUrl = 'https://platform.example/.well-known/ucp';
      const capabilities = Object.fromEntries(['search', 'lookup'].map(name => [`dev.ucp.shopping.catalog.${name}`, [{
        version: '2026-08-25', spec: `https://ucp.dev/2026-08-25/specification/shopping/catalog/${name}`,
        schema: `https://ucp.dev/2026-08-25/schemas/shopping/catalog_${name}.json`,
      }]]));
      const app = apiServer(pool, { origin, issuer: 'https://identity.example/', scope,
        authenticate: async () => ({ subject: 'test', client: 'claude', scopes: ['catalog:read'] }),
        ucp: { platformProfileUrl: platformUrl,
          platformProfile: { ucp: { version: '2026-08-25', services: { 'dev.ucp.shopping': [{ version: '2026-08-25',
            transport: 'rest', spec: 'https://ucp.dev/2026-08-25/specification/overview',
            schema: 'https://ucp.dev/2026-08-25/services/shopping/rest.openapi.json' }] }, capabilities, payment_handlers: {} } } },
      });
      const headers = { host: 'showmeout.example', 'content-type': 'application/json',
        'ucp-agent': `profile="${platformUrl}"`, 'request-id': randomUUID() };
      const post = (path: string, payload: unknown, overrides = {}) => app.inject({ method: 'POST', url: `/ucp/catalog/${path}`, headers: { ...headers, ...overrides }, payload: JSON.stringify(payload) });
      try {
        const discovery = await app.inject({ method: 'GET', url: '/.well-known/ucp', headers: { host: 'showmeout.example' } });
        assert.equal(discovery.statusCode, 200);
        assert.deepEqual(Object.keys(discovery.json().ucp.capabilities).sort(), ['dev.ucp.shopping.catalog.lookup', 'dev.ucp.shopping.catalog.search']);
        const publicSearch = await post('search', { query: 'tee' });
        assert.equal(publicSearch.statusCode, 200);
        const protectedAdmin = await app.inject({ method: 'GET', url: '/admin/capabilities', headers: { host: 'showmeout.example' } });
        assert.equal(protectedAdmin.statusCode, 401);
        const searched = await post('search', { query: 'tee', pagination: { limit: 1 } });
        assert.equal(searched.statusCode, 200, searched.body);
        assert.equal(searched.json().products.length, 1);
        const productId = searched.json().products[0].id;
        const variantId = searched.json().products[0].variants[0].id;
        const looked = await post('lookup', { ids: [productId, variantId, 'missing'] });
        assert.equal(looked.statusCode, 200, looked.body);
        assert.deepEqual(looked.json().products[0].variants[0].inputs.map((input: { match: string }) => input.match), ['featured', 'exact']);
        const deduplicated = await post('lookup', { ids: [variantId, variantId] });
        assert.equal(deduplicated.json().products[0].variants[0].inputs.length, 1);
        const priceFilter = { price: { min: 999999 } };
        assert.deepEqual((await post('lookup', { ids: [variantId], filters: priceFilter, context: { currency: 'VND' } })).json().products, []);
        assert.equal((await post('product', { id: productId, filters: priceFilter, context: { currency: 'VND' } })).json().ucp.status, 'error');
        assert.equal((await post('lookup', { ids: [variantId], filters: { categories: ['shirts'] } })).statusCode, 400);
        const detail = await post('product', { id: productId });
        assert.equal(detail.statusCode, 200, detail.body);
        assert.equal(detail.json().product.id, productId);
        assert.equal((await post('product', { id: 'missing' })).json().ucp.status, 'error');
        assert.equal((await post('search', { query: 'tee' }, { 'ucp-agent': 'profile="https://foreign.example/.well-known/ucp"' })).statusCode, 400);
        assert.equal((await post('search', { query: 'tee', pagination: { limit: 0 } })).statusCode, 400);
      } finally { await app.close(); }
    });
    await t.test('C6/C8 explicit tombstones survive replay and stale rollback', async () => {
      await activate(pool, scope, mapping, 4, {family:'live',observedAt:new Date().toISOString(), source: 'retailer-rest-v1', mode: 'delta', revision: 4,
        items: [], tombstones: [retailerItems[0]!.ma_bien_the], total: 0, complete: true });
      assert.equal((await searchCatalog(pool, scope, '')).length, 1);
      await assert.rejects(activate(pool, scope, mapping, 5, {family:'live',observedAt:new Date().toISOString(), revision: 3, items: retailerItems, total: 2, complete: true }), /older_snapshot/);
      await assert.rejects(activate(pool, scope, mapping, 5, {family:'live',observedAt:new Date().toISOString(), source: 'retailer-rest-v1', mode: 'delta', revision: 5,
        items: [{ ...retailerItems[0], revision: 5 }], tombstones: [], total: 1, complete: true }), /tombstoned_identifier/);
      await activate(pool, scope, mapping, 5, {family:'live',observedAt:new Date().toISOString(), revision: 6, items: [], total: 0, complete: true });
      assert.equal((await searchCatalog(pool, scope, '')).length, 0);
    });
    await t.test('C9 unordered notifications coalesce and refetch current retailer state', async () => {
      const notificationScope: Scope = { tenant: randomUUID(), environment: 'test' };
      const notificationMapping = await approveMapping(pool, notificationScope, defaultMapping, 'test-operator');
      const latest = retailerItems.map(item => ({ ...item, gia_ban: '170000', revision: 7 }));
      await seedRetailer(retailerDb, latest, 7);
      const [first, second] = await Promise.all([
        enqueueImport(pool, notificationScope, notificationMapping),
        enqueueImport(pool, notificationScope, notificationMapping),
      ]);
      assert.equal(first, second);
      await runImportJob(pool, notificationScope, retailerOrigin, token, true);
      assert((await searchCatalog(pool, notificationScope, '')).every(row => row.priceMinor === 170000));
      await assert.rejects(activate(pool, notificationScope, notificationMapping, 1,
        {family:'live',observedAt:new Date().toISOString(), revision: 6, items: retailerItems.map(item => ({ ...item, revision: 6 })), total: 2, complete: true }), /older_snapshot/);
      assert((await searchCatalog(pool, notificationScope, '')).every(row => row.priceMinor === 170000));
    });
    await t.test('30-product catalog supports relevance and UCP cursor pages', async () => {
      const expanded: Scope = { tenant: randomUUID(), environment: 'test' };
      const mapping = await approveMapping(pool, expanded, defaultMapping, 'test-operator');
      const imported = await activate(pool, expanded, mapping, 0, {family:'live',observedAt:new Date().toISOString(), revision: 2, items: expandedRetailerItems, total: 60, complete: true });
      assert.equal(imported.accepted, 60);
      const cases = [
        ['blue tee', 'shirt-01'], ['white tee', 'shirt-02'], ['black tee', 'shirt-03'], ['red tee', 'shirt-04'],
        ['yellow tee', 'shirt-05'], ['blue polo', 'polo-01'], ['white polo', 'polo-02'], ['grey hoodie', 'hoodie-01'],
        ['black hoodie', 'hoodie-02'], ['windbreaker', 'jacket-01'], ['denim jacket', 'jacket-02'], ['blue jeans', 'jeans-01'],
        ['black jeans', 'jeans-02'], ['brown chinos', 'pants-01'], ['grey trousers', 'pants-02'], ['beige shorts', 'shorts-01'],
        ['blue shorts', 'shorts-02'], ['black skirt', 'skirt-01'], ['floral dress', 'dress-01'], ['leather belt', 'belt-01'],
      ] as const;
      for (const [query, expected] of cases) {
        const result = await searchCatalog(pool, expanded, query);
        assert.equal(result.length, 2, query);
        assert(result.every(item => item.retailerVariantId.startsWith(expected)), query);
      }
      const origin = 'https://showmeout.example';
      const platformUrl = 'https://platform.example/.well-known/ucp';
      const app = apiServer(pool, { origin, issuer: 'https://identity.example/', scope: expanded,
        authenticate: async () => ({ subject: 'test', client: 'claude', scopes: ['catalog:read'] }),
        ucp: { platformProfileUrl: platformUrl, platformProfile: platformProfile() } });
      try {
        const seen = new Set<string>(); let cursor: string | undefined;
        for (let page = 0; page < 3; page++) {
          const response = await app.inject({ method: 'POST', url: '/ucp/catalog/search', headers: {
            host: 'showmeout.example', 'content-type': 'application/json',
            'ucp-agent': `profile="${platformUrl}"`, 'request-id': randomUUID(),
          }, payload: JSON.stringify({ query: ' ', filters: { price: { min: 0 } }, context: { currency: 'VND' }, pagination: { limit: 10, ...(cursor ? { cursor } : {}) } }) });
          assert.equal(response.statusCode, 200, response.body);
          const body = response.json();
          assert.equal(body.pagination.total_count, 30);
          for (const product of body.products) seen.add(product.id);
          cursor = body.pagination.cursor;
          assert.equal(body.pagination.has_next_page, page < 2);
        }
        assert.equal(seen.size, 30);
      } finally { await app.close(); }
    });
  } finally { await api?.close(); await retailer.close(); await pool.end(); await retailerDb.end(); await pg.postgres.stop(); }
});
