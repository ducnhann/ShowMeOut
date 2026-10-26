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
    const created = await run({ type: 'create_cart', items: [{ variantId: 'shirt-01-M', quantity: 1 }, { variantId: 'shirt-01-M~street-style', quantity: 2 },
      { variantId: 'shirt-01-L~depot-24h', quantity: 1 }], codes: ['SAVE10'] });
    assert.equal(created.status, 'succeeded');
    const cart = (created as unknown as { cart: { id: string; revision: number; total: number } }).cart;

    // An unknown seller is refused.
    assert.deepEqual(await run({ type: 'create_checkout', cartId: cart.id, expectedRevision: 1, sellerId: 'nobody' }),
      { status: 'failed_confirmed', error: 'seller_not_in_cart' });

    const pho = await run({ type: 'create_checkout', cartId: cart.id, expectedRevision: 1, sellerId: 'street-style' }) as Record<string, any>;
    assert.equal(pho.status, 'succeeded');
    assert.deepEqual(pho.checkout.seller, { id: 'street-style', name: 'Street Style Shop' });
    assert.equal(pho.checkout.sourceCartId, cart.id); assert.notEqual(pho.checkout.cartId, cart.id);
    assert.deepEqual(pho.checkout.cart.items.map((line: { variantId: string }) => line.variantId), ['shirt-01-M~street-style']);
    assert.equal(pho.checkout.cart.vouchers[0].status, 'accepted'); // The voucher carries over to each part of the bill.
    // The rest stays in the open cart as it was, with a new revision. Pricing is per seller, so the parts add up to the cart exactly.
    const rest = await client.getCart(cart.id, ownerKey) as Record<string, any>;
    assert.equal(rest.status, 'active'); assert.equal(rest.revision, 2);
    assert.deepEqual(rest.items.map((line: { variantId: string }) => line.variantId), ['shirt-01-M', 'shirt-01-L~depot-24h']);
    assert.equal(rest.total + pho.checkout.total, cart.total);

    // The hosted page of that checkout carries the shop's name at the top and in the title.
    const continueUrl = new URL(pho.checkout.continueUrl);
    const page = await retailer.inject({ method: 'GET', url: continueUrl.pathname + continueUrl.search, headers: { accept: 'text/html' } });
    assert.equal(page.statusCode, 200);
    assert.match(page.body, /<p class="shop-name">Street Style Shop<\/p>/);
    assert.match(page.body, /<title>Continue checkout · Street Style Shop<\/title>/);
    assert.match(page.body, /2 × Blue tee M · Street Style Shop/);
    assert.doesNotMatch(page.body, /Fashion Depot 24h/);

    const kho = await run({ type: 'create_checkout', cartId: cart.id, expectedRevision: 2, sellerId: 'depot-24h' }) as Record<string, any>;
    assert.equal(kho.checkout.seller.name, 'Fashion Depot 24h'); assert.equal(kho.checkout.sourceCartId, cart.id);
    // A seller's checkout cannot take another seller's lines (its page would confirm them under the wrong shop).
    assert.deepEqual(await run({ type: 'update_checkout', checkoutId: kho.checkout.id, expectedRevision: kho.checkout.revision,
      items: [{ variantId: 'shirt-01-L~depot-24h', quantity: 1 }, { variantId: 'shirt-01-M~street-style', quantity: 1 }] }),
    { status: 'failed_confirmed', error: 'seller_mismatch' });
    const khoUrl = new URL(kho.checkout.continueUrl);
    const khoPage = await retailer.inject({ method: 'GET', url: khoUrl.pathname + khoUrl.search, headers: { accept: 'text/html' } });
    assert.match(khoPage.body, /<p class="shop-name">Fashion Depot 24h<\/p>/);

    // Without a seller id the seller of the first line is checked out; the last seller takes the open cart itself.
    const last = await run({ type: 'create_checkout', cartId: cart.id, expectedRevision: 3 }) as Record<string, any>;
    assert.equal(last.checkout.cartId, cart.id); assert.equal(last.checkout.sourceCartId, undefined);
    assert.deepEqual(last.checkout.seller, { id: 'smo-official', name: 'ShowMeOut Official' });
    assert.equal((await client.getCart(cart.id, ownerKey) as Record<string, any>).status, 'checked_out');
    const read = await client.getCheckout(pho.checkout.id, ownerKey) as Record<string, any>;
    assert.equal(read.seller.name, 'Street Style Shop'); assert.equal(read.cart.items.length, 1);

    // A client that sends no seller id (an older shopping card) still gets one checkout: the seller of the first line.
    const mixed = await client.execute({ operationId: randomUUID(), ownerKey: 'old-client', type: 'create_cart',
      items: [{ variantId: 'shirt-01-L~depot-24h', quantity: 1 }, { variantId: 'shirt-01-M~street-style', quantity: 1 }] }) as Record<string, any>;
    const first = await client.execute({ operationId: randomUUID(), ownerKey: 'old-client', type: 'create_checkout', cartId: mixed.cart.id,
      expectedRevision: 1 }) as Record<string, any>;
    assert.equal(first.checkout.seller.id, 'depot-24h'); assert.equal(first.checkout.sourceCartId, mixed.cart.id);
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

// Checking out one seller must not touch another seller's lines: a stale price or an out-of-stock line of seller B does not block
// seller A's checkout, the lines left for B keep their price and total, and promotions never combine lines of different sellers.
test('checking out one seller leaves the other sellers\' lines, prices and promotions as they were', { timeout: 120000 }, async () => {
  const pg = await localPostgres(); const retailerDb = database(pg.retailerUrl); const token = randomUUID() + randomUUID();
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example' });
  try {
    const items = marketplaceRetailerItems();
    await seedRetailer(retailerDb, items, 3);
    const origin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const client = retailerOperations(origin, token, true, 'https://retailer.example');
    const ownerKey = 'independent-owner';
    const run = (operation: Record<string, unknown>) => client.execute({ operationId: randomUUID(), ownerKey, ...operation } as never) as Promise<Record<string, any>>;
    // A top from the official shop and jeans from Fashion Depot 24h: different sellers, so no top + bottom combo between them.
    // Jeans and a tee from Fashion Depot 24h do make a combo inside that seller.
    const created = await run({ type: 'create_cart', codes: ['SAVE10'], items: [{ variantId: 'shirt-01-M', quantity: 1 },
      { variantId: 'jeans-01-M~depot-24h', quantity: 1 }, { variantId: 'shirt-01-L~depot-24h', quantity: 1 }] });
    assert.equal(created.status, 'succeeded', JSON.stringify(created));
    const cart = created.cart;
    assert.deepEqual(cart.promotions.map((promotion: { code: string; amount: number }) => [promotion.code, promotion.amount]), [['TOP_BOTTOM_COMBO', 50000]]);
    const depotSubtotal = cart.items.filter((line: { variantId: string }) => line.variantId.endsWith('~depot-24h'))
      .reduce((sum: number, line: { quantity: number; unitPrice: number }) => sum + line.quantity * line.unitPrice, 0);
    const officialSubtotal = cart.subtotal - depotSubtotal;
    assert.equal(cart.discount, 50000 + Math.floor((depotSubtotal - 50000) / 10) + Math.floor(officialSubtotal / 10));

    // The retailer changes Fashion Depot 24h's jeans price and runs out of its tee: only that seller's lines are stale.
    await seedRetailer(retailerDb, items.map(item => item.ma_bien_the === 'jeans-01-M~depot-24h' ? { ...item, gia_ban: String(Number(item.gia_ban) + 30000) } :
      item.ma_bien_the === 'shirt-01-L~depot-24h' ? { ...item, ton_kho: 'tam_het' as const } : item), 4);
    const official = await run({ type: 'create_checkout', cartId: cart.id, expectedRevision: 1, sellerId: 'smo-official' });
    assert.equal(official.status, 'succeeded', JSON.stringify(official));
    assert.deepEqual(official.checkout.cart.items.map((line: { variantId: string }) => line.variantId), ['shirt-01-M']);
    assert.equal(official.checkout.total, officialSubtotal - Math.floor(officialSubtotal / 10));
    // Fashion Depot 24h's lines stay in the open cart exactly as they were: same lines, prices, promotion and total.
    const rest = await client.getCart(cart.id, ownerKey) as Record<string, any>;
    assert.equal(rest.status, 'active');
    assert.deepEqual(rest.items, cart.items.filter((line: { variantId: string }) => line.variantId.endsWith('~depot-24h')));
    assert.deepEqual(rest.promotions, cart.promotions);
    assert.equal(rest.total, cart.total - official.checkout.total);
    // Its own checkout then reports its own stale line, and the official checkout is untouched by that.
    assert.equal((await run({ type: 'create_checkout', cartId: cart.id, expectedRevision: rest.revision, sellerId: 'depot-24h' })).error, 'out_of_stock');
    const kept = await client.getCheckout(official.checkout.id, ownerKey) as Record<string, any>;
    assert.equal(kept.status, 'requires_buyer'); assert.equal(kept.total, official.checkout.total);
    // Canceling the official checkout puts its tee back in the open cart; the other seller's stale lines keep their price and do not
    // stop the return.
    const canceled = await run({ type: 'cancel_checkout', checkoutId: official.checkout.id, expectedRevision: official.checkout.revision, returnToCart: true });
    assert.equal(canceled.checkout.status, 'canceled');
    assert.equal(canceled.cart.id, cart.id); assert.equal(canceled.cart.revision, rest.revision + 1);
    const back = await client.getCart(cart.id, ownerKey) as Record<string, any>;
    assert.deepEqual(back.items, [...rest.items, ...official.checkout.cart.items]);
    assert.deepEqual(back.promotions, cart.promotions); assert.equal(back.total, cart.total);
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
    const shirts = await searchCatalog(pool, scope, 'blue tee', 1);
    const official = shirts.find(row => row.seller?.id === 'smo-official' && row.options?.size === 'M')!;
    const pho = shirts.find(row => row.seller?.id === 'street-style' && row.options?.size === 'M')!;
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
    assert.deepEqual(cart.body.line_items.map((line: any) => line.seller), [{ id: 'smo-official', name: 'ShowMeOut Official' }, { id: 'street-style', name: 'Street Style Shop' }]);
    await validateCommerceResponse('cart', cart.body); // The seller extension still validates as a UCP cart (the demo client checks this).
    const split = await call('POST', '/checkout-sessions', { cart_id: cart.body.id, line_items: [], seller_id: 'street-style' });
    assert.equal(split.status, 201, JSON.stringify(split.body)); await validateCommerceResponse('checkout', split.body);
    assert.deepEqual(split.body.line_items.map((line: any) => [line.item.id, line.quantity, line.seller.id]), [[pho.id, 2, 'street-style']]);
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
    const shirts = await searchCatalog(pool, scope, 'blue tee', 1);
    const official = shirts.find(row => row.seller?.id === 'smo-official' && row.options?.size === 'M')!;
    const kho = shirts.find(row => row.seller?.id === 'depot-24h' && row.options?.size === 'M')!;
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
    assert.deepEqual(done.structured.checkouts.map((entry: any) => entry.checkout.seller.name).sort(), ['Fashion Depot 24h', 'ShowMeOut Official']);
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

// Changing one's mind about a shop must not lose its items: canceling a checkout puts them back in the cart the shopper keeps shopping in.
test('a canceled checkout puts its items back: into the open cart, adding up the same item, or into a new open cart', { timeout: 120000 }, async () => {
  const pg = await localPostgres(); const retailerDb = database(pg.retailerUrl); const token = randomUUID() + randomUUID();
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example' });
  try {
    await seedRetailer(retailerDb, marketplaceRetailerItems(), 3);
    const origin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const client = retailerOperations(origin, token, true, 'https://retailer.example');
    const ownerKey = 'return-owner';
    const run = (operation: Record<string, unknown>) => client.execute({ operationId: randomUUID(), ownerKey, ...operation } as never) as Promise<Record<string, any>>;
    // One shop only: its cart becomes the checkout, so there is no open cart left; canceling opens a new one with the same lines.
    const single = (await run({ type: 'create_cart', items: [{ variantId: 'shirt-01-M~street-style', quantity: 2 }], codes: ['SAVE10'] })).cart;
    const checkout = (await run({ type: 'create_checkout', cartId: single.id, expectedRevision: single.revision })).checkout;
    assert.equal(checkout.cartId, single.id);
    const canceled = await run({ type: 'cancel_checkout', checkoutId: checkout.id, expectedRevision: checkout.revision, returnToCart: true });
    assert.equal(canceled.checkout.status, 'canceled'); assert.notEqual(canceled.cart.id, single.id);
    assert.equal(canceled.cart.status, 'active'); assert.deepEqual(canceled.cart.items, single.items); assert.equal(canceled.cart.total, single.total);
    assert.deepEqual(canceled.cart.vouchers, single.vouchers);
    // The shopper adds the same tee again and checks out a second time; after another cancel the quantities add up in the open cart.
    const reopened = canceled.cart;
    const again = (await run({ type: 'create_checkout', cartId: reopened.id, expectedRevision: reopened.revision })).checkout;
    const fresh = (await run({ type: 'create_cart', items: [{ variantId: 'shirt-01-M~street-style', quantity: 1 }, { variantId: 'shirt-01-M', quantity: 1 }] })).cart;
    const merged = await run({ type: 'cancel_checkout', checkoutId: again.id, expectedRevision: again.revision, returnToCart: true });
    assert.equal(merged.cart.id, fresh.id); assert.equal(merged.cart.revision, fresh.revision + 1);
    assert.deepEqual(merged.cart.items.map((line: { variantId: string; quantity: number }) => [line.variantId, line.quantity]), [['shirt-01-M', 1], ['shirt-01-M~street-style', 3]]);
    // Without returnToCart (a direct checkout) a cancel puts nothing back.
    const direct = (await run({ type: 'create_checkout', cartId: fresh.id, expectedRevision: merged.cart.revision, sellerId: 'street-style' })).checkout;
    const plain = await run({ type: 'cancel_checkout', checkoutId: direct.id, expectedRevision: direct.revision });
    assert.equal(plain.checkout.status, 'canceled'); assert.equal(plain.cart, undefined);
    assert.deepEqual((await client.getCart(fresh.id, ownerKey) as Record<string, any>).items.map((line: { variantId: string }) => line.variantId), ['shirt-01-M']);
    // A sold-out item cannot go back: the checkout is still canceled and the open cart is left as it was.
    const third = (await run({ type: 'create_checkout', cartId: fresh.id, expectedRevision: merged.cart.revision + 1 })).checkout;
    const left = await client.getCart(fresh.id, ownerKey) as Record<string, any>;
    await seedRetailer(retailerDb, marketplaceRetailerItems().map(item => item.ma_bien_the === 'shirt-01-M' ? { ...item, ton_kho: 'tam_het' as const } : item), 4);
    const soldOut = await run({ type: 'cancel_checkout', checkoutId: third.id, expectedRevision: third.revision, returnToCart: true });
    assert.equal(soldOut.checkout.status, 'canceled'); assert.equal(soldOut.cart, undefined);
    assert.deepEqual(await client.getCart(fresh.id, ownerKey), left);
  } finally {
    await retailer.close(); await retailerDb.end();
    await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true });
  }
});
