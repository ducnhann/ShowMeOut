import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { localPostgres, availablePort } from '../scripts/local-postgres.ts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { AppError } from '../packages/contracts/errors.ts';
import { database } from '../apps/api/db.ts';
import { marketplaceRetailerItems, retailerItems } from '../packages/contracts/retailer-fixture.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { executeRetailerOperation } from '../apps/mock-retailer/commerce.ts';
import { retailerOperations } from '../apps/api/retailer.ts';
import { approveFixtureMapping as approveMapping } from './fixtures/channels.ts';
import { apiServer } from '../apps/api/server.ts';
import { searchCatalog } from '../apps/api/catalog.ts';
import { defaultMapping, type Scope } from '../packages/contracts/catalog.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { platformProfile } from '../apps/demo-client/ucp.ts';
import { validateCommerceResponse } from '../apps/demo-client/commerce.ts';

// The bill is split per seller: each seller's lines become their own checkout, confirmed on a hosted page branded with that shop.
test('a multi-seller cart is checked out one seller at a time, each on its own shop-branded retailer page', { timeout: 120000 }, async () => {
  const pg = await localPostgres(); const retailerDb = database(pg.retailerUrl); const token = randomUUID() + randomUUID();
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example' });
  try {
    await seedRetailer(retailerDb, marketplaceRetailerItems(), 3);
    const origin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const client = retailerOperations(origin, token, true, 'https://retailer.example');
    const ownerKey = 'split-owner';
    const run = (operation: Record<string, unknown>) => client.execute({ operationId: randomUUID(), ownerKey, ...operation } as never);
    const created = await run({ type: 'create_cart', items: [{ variantId: 'shirt-01-M', quantity: 1 }, { variantId: 'shirt-01-M~tiem-ao-pho', quantity: 2 },
      { variantId: 'shirt-01-L~kho-24h', quantity: 1 }], codes: ['SAVE10'] });
    assert.equal(created.status, 'succeeded');
    const cart = (created as unknown as { cart: { id: string; revision: number; total: number } }).cart;

    // An unknown seller is refused.
    assert.deepEqual(await run({ type: 'create_checkout', cartId: cart.id, expectedRevision: 1, sellerId: 'nobody' }),
      { status: 'failed_confirmed', error: 'seller_not_in_cart' });

    const pho = await run({ type: 'create_checkout', cartId: cart.id, expectedRevision: 1, sellerId: 'tiem-ao-pho' }) as Record<string, any>;
    assert.equal(pho.status, 'succeeded');
    assert.deepEqual(pho.checkout.seller, { id: 'tiem-ao-pho', name: 'Tiệm Áo Phố' });
    assert.equal(pho.checkout.sourceCartId, cart.id); assert.notEqual(pho.checkout.cartId, cart.id);
    assert.deepEqual(pho.checkout.cart.items.map((line: { variantId: string }) => line.variantId), ['shirt-01-M~tiem-ao-pho']);
    assert.equal(pho.checkout.cart.vouchers[0].status, 'accepted'); // The voucher carries over to each part of the bill.
    // The rest stays in the open cart, re-priced, with a new revision.
    const rest = await client.getCart(cart.id, ownerKey) as Record<string, any>;
    assert.equal(rest.status, 'active'); assert.equal(rest.revision, 2);
    assert.deepEqual(rest.items.map((line: { variantId: string }) => line.variantId), ['shirt-01-M', 'shirt-01-L~kho-24h']);
    assert.equal(rest.total + pho.checkout.total <= cart.total + 1, true);

    // The hosted page of that checkout carries the shop's name at the top and in the title.
    const continueUrl = new URL(pho.checkout.continueUrl);
    const page = await retailer.inject({ method: 'GET', url: continueUrl.pathname + continueUrl.search, headers: { accept: 'text/html' } });
    assert.equal(page.statusCode, 200);
    assert.match(page.body, /<p class="shop-name">Tiệm Áo Phố<\/p>/);
    assert.match(page.body, /<title>Continue checkout · Tiệm Áo Phố<\/title>/);
    assert.match(page.body, /2 × Áo thun xanh M · Tiệm Áo Phố/);
    assert.doesNotMatch(page.body, /Kho Thời Trang 24h/);

    const kho = await run({ type: 'create_checkout', cartId: cart.id, expectedRevision: 2, sellerId: 'kho-24h' }) as Record<string, any>;
    assert.equal(kho.checkout.seller.name, 'Kho Thời Trang 24h'); assert.equal(kho.checkout.sourceCartId, cart.id);
    // A seller's checkout cannot take another seller's lines (its page would confirm them under the wrong shop).
    assert.deepEqual(await run({ type: 'update_checkout', checkoutId: kho.checkout.id, expectedRevision: kho.checkout.revision,
      items: [{ variantId: 'shirt-01-L~kho-24h', quantity: 1 }, { variantId: 'shirt-01-M~tiem-ao-pho', quantity: 1 }] }),
    { status: 'failed_confirmed', error: 'seller_mismatch' });
    const khoUrl = new URL(kho.checkout.continueUrl);
    const khoPage = await retailer.inject({ method: 'GET', url: khoUrl.pathname + khoUrl.search, headers: { accept: 'text/html' } });
    assert.match(khoPage.body, /<p class="shop-name">Kho Thời Trang 24h<\/p>/);

    // Without a seller id the seller of the first line is checked out; the last seller takes the open cart itself.
    const last = await run({ type: 'create_checkout', cartId: cart.id, expectedRevision: 3 }) as Record<string, any>;
    assert.equal(last.checkout.cartId, cart.id); assert.equal(last.checkout.sourceCartId, undefined);
    assert.deepEqual(last.checkout.seller, { id: 'smo-official', name: 'ShowMeOut Official' });
    assert.equal((await client.getCart(cart.id, ownerKey) as Record<string, any>).status, 'checked_out');
    const read = await client.getCheckout(pho.checkout.id, ownerKey) as Record<string, any>;
    assert.equal(read.seller.name, 'Tiệm Áo Phố'); assert.equal(read.cart.items.length, 1);

    // A client that sends no seller id (an older shopping card) still gets one checkout: the seller of the first line.
    const mixed = await client.execute({ operationId: randomUUID(), ownerKey: 'old-client', type: 'create_cart',
      items: [{ variantId: 'shirt-01-L~kho-24h', quantity: 1 }, { variantId: 'shirt-01-M~tiem-ao-pho', quantity: 1 }] }) as Record<string, any>;
    const first = await client.execute({ operationId: randomUUID(), ownerKey: 'old-client', type: 'create_checkout', cartId: mixed.cart.id,
      expectedRevision: 1 }) as Record<string, any>;
    assert.equal(first.checkout.seller.id, 'kho-24h'); assert.equal(first.checkout.sourceCartId, mixed.cart.id);
    // Catalog items without a seller belong to the retailer's own store, named on its page.
    await seedRetailer(retailerDb, retailerItems, 4);
    const plain = await executeRetailerOperation(retailerDb, { operationId: randomUUID(), ownerKey: 'plain-owner', type: 'create_cart',
      items: [{ variantId: 'shirt-01-M', quantity: 1 }] }) as Record<string, any>;
    const store = await executeRetailerOperation(retailerDb, { operationId: randomUUID(), ownerKey: 'plain-owner', type: 'create_checkout',
      cartId: plain.cart.id, expectedRevision: 1 }, 'https://retailer.example') as Record<string, any>;
    assert.deepEqual(store.checkout.seller, { id: 'store', name: 'ShowMeOut demo retailer' });
    const storeUrl = new URL(store.checkout.continueUrl);
    const storePage = await retailer.inject({ method: 'GET', url: storeUrl.pathname + storeUrl.search, headers: { accept: 'text/html' } });
    assert.match(storePage.body, /<p class="shop-name">ShowMeOut demo retailer<\/p>/);
  } finally {
    await retailer.close(); await retailerDb.end();
    await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true });
  }
});

test('UCP names the seller on every line and checks a multi-seller cart out per seller (seller_id)', { timeout: 120000 }, async () => {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' }; const token = randomUUID() + randomUUID();
  const subject = 'split-buyer'; const platformUrl = 'https://platform.example/.well-known/ucp';
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example' });
  let api: ReturnType<typeof apiServer> | undefined;
  try {
    await seedRetailer(retailerDb, marketplaceRetailerItems(), 3);
    const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const mapping = await approveMapping(pool, scope, defaultMapping, 'split-test');
    await enqueueImport(pool, scope, mapping); await runImportJob(pool, scope, retailerOrigin, token, true);
    const shirts = await searchCatalog(pool, scope, 'ao thun xanh', 1);
    const official = shirts.find(row => row.seller?.id === 'smo-official' && row.options?.size === 'M')!;
    const pho = shirts.find(row => row.seller?.id === 'tiem-ao-pho' && row.options?.size === 'M')!;
    const commerce = retailerOperations(retailerOrigin, token, true, 'https://retailer.example');
    api = apiServer(pool, { origin: 'https://business.example', issuer: 'https://identity.example/', scope,
      authenticate: async (_authorization, required) => ({ subject, client: 'ucp', scopes: [required] }),
      ucp: { platformProfileUrl: platformUrl, platformProfile: platformProfile(true) },
      commerce: { retailer: commerce, buyerSubject: subject }, ucpCommerce: { retailer: commerce, buyerSubject: subject, clients: ['ucp'] } });
    const call = async (method: 'POST' | 'GET', url: string, payload?: unknown) => {
      const response = await api!.inject({ method, url: `/ucp${url}`, headers: { host: 'business.example', authorization: 'Bearer ucp',
        'ucp-agent': `profile="${platformUrl}"`, 'request-id': randomUUID(), 'idempotency-key': randomUUID() }, ...(payload ? { payload } : {}) });
      return { status: response.statusCode, body: response.json() };
    };
    const cart = await call('POST', '/carts', { line_items: [{ item: { id: official.id }, quantity: 1 }, { item: { id: pho.id }, quantity: 2 }] });
    assert.equal(cart.status, 201, JSON.stringify(cart.body));
    assert.deepEqual(cart.body.line_items.map((line: any) => line.seller), [{ id: 'smo-official', name: 'ShowMeOut Official' }, { id: 'tiem-ao-pho', name: 'Tiệm Áo Phố' }]);
    await validateCommerceResponse('cart', cart.body); // The seller extension still validates as a UCP cart (the demo client checks this).
    const split = await call('POST', '/checkout-sessions', { cart_id: cart.body.id, line_items: [], seller_id: 'tiem-ao-pho' });
    assert.equal(split.status, 201, JSON.stringify(split.body)); await validateCommerceResponse('checkout', split.body);
    assert.deepEqual(split.body.line_items.map((line: any) => [line.item.id, line.quantity, line.seller.id]), [[pho.id, 2, 'tiem-ao-pho']]);
    assert.match(split.body.continue_url, /^https:\/\/retailer\.example\/checkout\/continue\?token=/);
    const open = await call('GET', '/active-cart');
    assert.deepEqual(open.body.cart.line_items.map((line: any) => line.item.id), [official.id]);
    const rest = await call('POST', '/checkout-sessions', { cart_id: cart.body.id, line_items: [] }); // No seller_id: the first line's seller.
    assert.equal(rest.status, 201, JSON.stringify(rest.body)); assert.notEqual(rest.body.id, split.body.id);
    assert.equal((await call('GET', '/active-cart')).body.cart, null);
  } finally {
    await api?.close(); await retailer.close(); await pool.end(); await retailerDb.end();
    await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true });
  }
});

test('MCP: create_checkout without a seller on a two-seller cart returns both checkouts, each with its own retailer link', { timeout: 120000 }, async () => {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' }; const token = randomUUID() + randomUUID();
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example' });
  let mcp: ReturnType<typeof apiServer> | undefined; let agent: Client | undefined;
  try {
    await seedRetailer(retailerDb, marketplaceRetailerItems(), 3);
    const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const mapping = await approveMapping(pool, scope, defaultMapping, 'split-mcp-test');
    await enqueueImport(pool, scope, mapping); await runImportJob(pool, scope, retailerOrigin, token, true);
    const shirts = await searchCatalog(pool, scope, 'ao thun xanh', 1);
    const official = shirts.find(row => row.seller?.id === 'smo-official' && row.options?.size === 'M')!;
    const kho = shirts.find(row => row.seller?.id === 'kho-24h' && row.options?.size === 'M')!;
    const port = await availablePort(); const origin = `http://127.0.0.1:${port}`;
    mcp = apiServer(pool, { origin, issuer: 'https://identity.example/', scope, guestShopping: true,
      authenticate: async () => { throw new AppError('unauthorized', 401); },
      commerce: { retailer: retailerOperations(retailerOrigin, token, true, 'https://retailer.example') } });
    await mcp.listen({ host: '127.0.0.1', port });
    agent = new Client({ name: 'split-mcp', version: '1' });
    await agent.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)));
    const client = agent;
    const run = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      const text = (result.content as { text: string }[])[0]!.text;
      assert(!result.isError, `${name}: ${text}`);
      return { value: JSON.parse(text), structured: result.structuredContent as Record<string, any> };
    };
    const { shoppingSession } = (await run('start_shopping_session')).value;
    const mutate = async (args: Record<string, unknown>) => {
      const prepared = (await run('prepare_mutation', { shoppingSession, ...args })).value;
      return run('execute_mutation', { shoppingSession, id: prepared.id });
    };
    const cart = (await mutate({ type: 'create_cart', items: [{ variantId: official.id, quantity: 1 }, { variantId: kho.id, quantity: 1 }] })).value.outcome.cart;
    // As a model would: one create_checkout, no seller named.
    const done = await mutate({ type: 'create_checkout', cartId: cart.id, expectedRevision: cart.revision });
    // Kind 'checkout' (the first seller) keeps older cached copies of the view working; checkouts lists every seller.
    assert.equal(done.structured.kind, 'checkout'); assert.equal(done.structured.checkouts.length, 2);
    assert.deepEqual(done.structured.checkouts.map((entry: any) => entry.checkout.seller.name).sort(), ['Kho Thời Trang 24h', 'ShowMeOut Official']);
    const links = done.structured.checkouts.map((entry: any) => entry.checkout.continueUrl);
    assert.equal(new Set(links).size, 2); assert(links.every((url: string) => url.startsWith('https://retailer.example/checkout/continue?token=')));
    assert(done.structured.checkouts.every((entry: any) => entry.cart.items.length === 1));
    assert.equal(done.value.more.length, 1);
    assert.equal((await run('get_active_cart', { shoppingSession })).value.cart, null); // Every seller checked out.
    // A retried execute of the same operation sends nothing new and still lists both.
    const checkouts = (await retailerDb.query('SELECT count(*)::int AS n FROM checkouts')).rows[0].n;
    const again = await run('execute_mutation', { shoppingSession, id: done.value.id });
    assert.equal(again.structured.checkouts.length, 2);
    assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM checkouts')).rows[0].n, checkouts);
  } finally {
    await agent?.close(); await mcp?.close(); await retailer.close(); await pool.end(); await retailerDb.end();
    await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true });
  }
});
