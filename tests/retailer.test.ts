import {prepareFixtureOperation as prepareOperation} from './fixtures/channels.ts';
import {approveFixtureMapping as approveMapping} from './fixtures/channels.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { setTimeout } from 'node:timers/promises';
import { retailerOperations } from '../apps/api/retailer.ts';
import { AppError } from '../packages/contracts/errors.ts';
import { localPostgres } from '../scripts/local-postgres.ts';
import { database, scoped } from '../apps/api/db.ts';
import { defaultMapping } from '../packages/contracts/catalog.ts';
import { executeRetailerOperation, lookupRetailerOperation } from '../apps/mock-retailer/commerce.ts';
import { seedRetailer } from '../apps/mock-retailer/server.ts';
import { retailerItems } from '../packages/contracts/retailer-fixture.ts';
import { executeOperation, recoverOperation, setCommerceGrant } from '../apps/api/operations.ts';
import { shoppingLock } from '../apps/api/guest-shopping.ts';
import type { RetailerOperation } from '../packages/contracts/commerce.ts';

test('retailer HTTP boundary rejects malformed resources, wrong linkage and unsafe handoffs', async () => {
  const cart = { id: randomUUID(), status: 'active', revision: 1, currency: 'VND',
    items: [{ variantId: 'variant', title: 'Product', quantity: 2, unitPrice: 100 }],
    vouchers: [{ code: 'SAVE10', status: 'accepted' }], subtotal: 200, discount: 20, total: 180 };
  const checkout = { id: randomUUID(), cartId: cart.id, status: 'requires_buyer', revision: 1, currency: 'VND', total: 180,
    expiresAt: new Date(Date.now() + 60000).toISOString(), cart: { ...cart, status: 'checked_out' },
    continueUrl: 'https://retailer.example/checkout/continue?token=private' };
  const order = { id: randomUUID(), checkoutId: checkout.id, status: 'placed', revision: 1, currency: 'VND', total: 180,
    created_at: new Date().toISOString() };
  let body: unknown;
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(body));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address(); assert(address && typeof address !== 'string');
    const origin = `http://127.0.0.1:${address.port}`;
    const adapter = retailerOperations(origin, 'test', true);
    const rejected = (error: unknown) => error instanceof AppError && error.code === 'retailer_response_rejected' && error.status === 502;
    body = cart; assert.deepEqual(await adapter.getCart(cart.id, 'owner'), cart);
    for (const invalid of [null, [], {}, { ...cart, id: randomUUID() }, { ...cart, status: 'paid' },
      { ...cart, revision: 1.5 }, { ...cart, revision: Number.MAX_SAFE_INTEGER + 1 }, { ...cart, currency: 'USD' },
      { ...cart, total: 1 }, { ...cart, subtotal: 200.5 }, { ...cart, discount: -20 },
      { ...cart, items: [{ ...cart.items[0], quantity: 0 }] }, { ...cart, items: [{ ...cart.items[0], unitPrice: 100.5 }] },
      { ...cart, items: [cart.items[0], cart.items[0]] }, { ...cart, vouchers: [{ code: 'SAVE10', status: 'invented' }] }]) {
      body = invalid; await assert.rejects(adapter.getCart(cart.id, 'owner'), rejected);
    }
    body = checkout; assert.deepEqual(await adapter.getCheckout(checkout.id, 'owner'), checkout);
    for (const invalid of [{ ...checkout, id: randomUUID() }, { ...checkout, cartId: randomUUID() },
      { ...checkout, total: 179 }, { ...checkout, expiresAt: 'tomorrow' }, { ...checkout, status: 'incomplete' },
      { ...checkout, status: 'completed' }, { ...checkout, cart: undefined }, { ...checkout, orderId: order.id },
      ...['http://retailer.example/checkout', 'https://foreign.example/checkout', 'https://user:pass@retailer.example/checkout',
        'javascript:alert(1)', 'https://retailer.example/checkout#secret'].map(continueUrl => ({ ...checkout, continueUrl })),
      { ...checkout, continueUrl: undefined }]) {
      body = invalid; await assert.rejects(adapter.getCheckout(checkout.id, 'owner'), rejected);
    }
    body = { ...checkout, continueUrl: 'https://configured.example/checkout' };
    assert.equal((await retailerOperations(origin, 'test', true, 'https://configured.example').getCheckout(checkout.id, 'owner')).id, checkout.id);
    body = order; assert.deepEqual(await adapter.getOrder(order.id, 'owner'), order);
    for (const invalid of [{ ...order, id: randomUUID() }, { ...order, checkoutId: undefined }, { ...order, status: 'paid' },
      { ...order, total: Number.MAX_SAFE_INTEGER + 1 }, { ...order, created_at: 'invalid' }]) {
      body = invalid; await assert.rejects(adapter.getOrder(order.id, 'owner'), rejected);
    }
    const operation: RetailerOperation = { type: 'replace_cart', operationId: randomUUID(), ownerKey: 'owner',
      cartId: cart.id, expectedRevision: 1, items: [{ variantId: 'variant', quantity: 2 }] };
    for (const invalid of [{ status: 'succeeded' }, { status: 'failed_confirmed' },
      { status: 'succeeded', checkout }, { status: 'succeeded', cart: { ...cart, revision: 2, id: randomUUID() } },
      { status: 'succeeded', cart }, { status: 'succeeded', cart: { ...cart, revision: 2 }, checkout }]) {
      body = invalid; await assert.rejects(adapter.execute(operation), rejected);
      await assert.rejects(adapter.lookup(operation.operationId, 'owner', operation), rejected);
    }
    body = { status: 'succeeded', cart: { ...cart, revision: 2 } };
    assert.deepEqual(await adapter.execute(operation), body);
    assert.deepEqual(await adapter.lookup(operation.operationId, 'owner', operation), body);
    body = { status: 'failed_confirmed', error: 'out_of_stock' }; assert.deepEqual(await adapter.execute(operation), body);
  } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});

test('malformed post-commit HTTP replies stay unknown and recover the original effect without redispatch', { timeout: 120000 }, async t => {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  const scope = { tenant: randomUUID(), environment: 'test' as const }; const owner = { subject: 'boundary-buyer', client: 'test' };
  let malformed = true; let dispatches = 0;
  const server = createServer(async (request, response) => {
    try {
      let outcome: unknown;
      if (request.method === 'POST') {
        const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk));
        dispatches++; outcome = await executeRetailerOperation(retailerDb, JSON.parse(Buffer.concat(chunks).toString()));
      } else {
        const url = new URL(request.url!, 'http://127.0.0.1');
        outcome = await lookupRetailerOperation(retailerDb, url.pathname.split('/').at(-1)!, url.searchParams.get('ownerKey')!);
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(malformed ? { status: 'succeeded', cart: { id: randomUUID() } } : outcome));
    } catch { response.writeHead(500, { 'content-type': 'application/json' }); response.end('{}'); }
  });
  try {
    await seedRetailer(retailerDb); await approveMapping(pool, scope, defaultMapping, 'boundary-test');
    await setCommerceGrant(pool, scope, owner, 'active');
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address(); assert(address && typeof address !== 'string');
    const adapter = retailerOperations(`http://127.0.0.1:${address.port}`, 'test', true);
    const intent = { type: 'create_cart' as const, items: [{ variantId: retailerItems[0]!.ma_bien_the, quantity: 1 }] };
    const prepared = await prepareOperation(pool, scope, owner, intent);
    assert.equal((await executeOperation(pool, scope, owner, prepared.id, adapter)).state, 'unknown_outcome');
    assert.equal((await recoverOperation(pool, scope, owner, prepared.id, adapter)).state, 'unknown_outcome');
    assert.equal((await scoped(pool, scope, db => db.query('SELECT count(*)::int AS n FROM owned_resources'))).rows[0].n, 0);
    await assert.rejects(prepareOperation(pool, scope, owner, intent, randomUUID()), /operation_slot_conflict/);
    malformed = false;
    assert.equal((await executeOperation(pool, scope, owner, prepared.id, adapter)).state, 'succeeded');
    assert.equal(dispatches, 1);
    assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM carts')).rows[0].n, 1);
    assert.equal((await scoped(pool, scope, db => db.query('SELECT count(*)::int AS n FROM owned_resources'))).rows[0].n, 1);
    await t.test('preparation and execution avoid an inverted shopping/operation lock order', async () => {
      const cart = (await retailerDb.query('SELECT id,revision FROM carts')).rows[0];
      const cancel = { type: 'cancel_cart' as const, cartId: cart.id as string, expectedRevision: cart.revision as number };
      const pending = await prepareOperation(pool, scope, owner, cancel);
      const barrier = await pool.connect();
      const waitForWaiters = async (count: number) => {
        const deadline = Date.now() + 5000;
        while (Number((await barrier.query(`SELECT count(*) AS n FROM pg_locks WHERE locktype='advisory' AND NOT granted
          AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`)).rows[0].n) < count) {
          assert(Date.now() < deadline, 'Timed out arranging the lock-order overlap');
          await setTimeout(5);
        }
      };
      try {
        await barrier.query('BEGIN'); await shoppingLock(barrier, scope);
        const preparing = Promise.allSettled([prepareOperation(pool, scope, owner, cancel)]);
        await waitForWaiters(1);
        const executing = Promise.allSettled([executeOperation(pool, scope, owner, pending.id, adapter)]);
        await waitForWaiters(2);
        await barrier.query('COMMIT');
        const [preparation] = await preparing; const [execution] = await executing;
        assert.equal(preparation!.status, 'fulfilled', preparation!.status === 'rejected' ? String(preparation!.reason) : '');
        assert.equal(execution!.status, 'fulfilled', execution!.status === 'rejected' ? String(execution!.reason) : '');
        if (execution!.status === 'fulfilled') assert.equal(execution!.value.state, 'succeeded');
      } finally { await barrier.query('ROLLBACK'); barrier.release(); }
    });
  } finally {
    if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
    await pool.end(); await retailerDb.end(); await pg.postgres.stop();
  }
});
