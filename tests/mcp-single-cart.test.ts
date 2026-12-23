import {approveFixtureMapping as approveMapping} from './fixtures/channels.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { localPostgres, availablePort } from '../scripts/local-postgres.ts';
import { database } from '../apps/api/db.ts';
import { apiServer, type RequestLogEntry } from '../apps/api/server.ts';
import { MCP_APP_URI } from '../apps/api/mcp-app.ts';
import { defaultMapping, type Scope } from '../packages/contracts/catalog.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { retailerOperations } from '../apps/api/retailer.ts';
import { expandedRetailerItems } from '../packages/contracts/retailer-fixture.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { guestToken } from '../apps/api/guest-shopping.ts';
import { AppError } from '../packages/contracts/errors.ts';

type Item = { id: string; title: string; priceMinor: number };
type Cart = { id: string; revision: number; total: number; items: { variantId: string; quantity: number }[] };

test('one MCP shopping session keeps one cart: grouped search, active cart, refused second cart', { timeout: 120000 }, async () => {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' }; const retailerToken = randomUUID();
  const retailer = retailerServer(retailerDb, retailerToken, { hostedOrigin: 'https://retailer.example' });
  const logged: RequestLogEntry[] = [];
  let mcp: ReturnType<typeof apiServer> | undefined; let agent: Client | undefined;
  try {
    await seedRetailer(retailerDb, expandedRetailerItems, 2);
    const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const mapping = await approveMapping(pool, scope, defaultMapping, 'single-cart-test');
    await enqueueImport(pool, scope, mapping); await runImportJob(pool, scope, retailerOrigin, retailerToken, true);
    const port = await availablePort(); const origin = `http://127.0.0.1:${port}`;
    mcp = apiServer(pool, { origin, issuer: 'https://identity.example/', scope, guestShopping: true,
      authenticate: async () => { throw new AppError('unauthorized', 401); },
      commerce: { retailer: retailerOperations(retailerOrigin, retailerToken, true) }, requestLog: entry => { logged.push(entry); } });
    await mcp.listen({ host: '127.0.0.1', port });
    agent = new Client({ name: 'single-cart', version: '1' });
    await agent.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)));
    const client = agent;
    const run = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      const text = (result.content as { text: string }[])[0]!.text;
      return { error: Boolean(result.isError), text, value: result.isError ? undefined : JSON.parse(text),
        structured: result.structuredContent as Record<string, any> | undefined };
    };
    const carts = async () => (await retailerDb.query('SELECT count(*)::int AS n FROM carts')).rows[0].n as number;

    // The server tells the model to keep one session and one cart; the tools repeat it for hosts that ignore instructions.
    assert.match(client.getInstructions() ?? '', /start_shopping_session once/); assert.match(client.getInstructions() ?? '', /get_active_cart/);
    const listed = (await client.listTools()).tools;
    const activeTool = listed.find(tool => tool.name === 'get_active_cart')!;
    assert.equal(activeTool.annotations?.readOnlyHint, true);
    assert.equal(activeTool._meta?.ui, undefined);
    assert.deepEqual(listed.filter(tool => tool._meta?.['ui/resourceUri'] === MCP_APP_URI).map(tool => tool.name), ['search_products']);
    for (const name of ['search_products', 'get_product']) assert(listed.find(tool => tool.name === name)?.inputSchema.properties?.shoppingSession, name);
    assert.deepEqual(listed.find(tool => tool.name === 'search_products')?.inputSchema.properties?.queries, {
      type: 'array', items: { type: 'string', minLength: 1, maxLength: 200 }, minItems: 1, maxItems: 5 });

    const legacy = await run('start_shopping_session', { query: 'shirts' });
    assert.equal(legacy.error, false);
    assert.equal(legacy.structured?.kind, 'products');
    assert(legacy.value.results.length > 0);
    assert(!JSON.stringify(legacy.structured).includes(legacy.value.shoppingSession));
    assert.deepEqual(legacy.structured, (await run('search_products', { query: 'shirts' })).structured);
    assert.equal((await run('start_shopping_session', { query: 'shirts', unexpected: true })).error, true);
    const opened = await run('start_shopping_session');
    const session = opened.value.shoppingSession as string;
    assert.equal(opened.structured, undefined);
    // "Tees and jeans" in one message: one call, one result grouped by query.
    const found = await run('search_products', { queries: ['tee', 'jeans'], limit: 3, shoppingSession: session });
    assert(!JSON.stringify(found.structured).includes(session));
    const groups = found.value.groups as { query: string; items: Item[] }[];
    assert.deepEqual(groups.map(group => group.query), ['tee', 'jeans']);
    // limit counts products: each group has at most 3 products, with all of their offers.
    assert(groups.every(group => group.items.length > 0 && new Set(group.items.map(item => (item as Item & { productId: string }).productId)).size <= 3));
    assert.equal(found.structured?.kind, 'products');
    assert.deepEqual(found.structured?.groups, groups.map(group => ({ query: group.query, itemIds: group.items.map(item => item.id) })));
    assert.equal(found.structured?.items.length, new Set(groups.flatMap(group => group.items.map(item => item.id))).size);
    const shirt = groups[0]!.items[0]!; const jeans = groups[1]!.items[0]!;
    assert.match(shirt.title, /tee/); assert.match(jeans.title, /jeans/);
    // Colour and price stated in a query narrow the answer, also in a grouped call; explicit bounds apply to every query.
    const narrowed = (await run('search_products', { queries: ['black jeans', 'tee over 100k'], shoppingSession: session })).value.groups as { items: Item[] }[];
    assert(narrowed[0]!.items.length > 0 && narrowed[0]!.items.every(item => /^Black jeans /.test(item.title)));
    assert(narrowed[1]!.items.length > 0 && narrowed[1]!.items.every(item => /tee/.test(item.title) && item.priceMinor >= 100000));
    const capped = (await run('search_products', { queries: ['tee', 'black tee'], maxPrice: 100000 })).value.groups as { items: Item[] }[];
    assert(capped.every(group => group.items.length > 0 && group.items.every(item => item.priceMinor <= 100000)));
    // Nothing in the price range is not "the shop does not sell it".
    const pricey = await run('search_products', { query: 'tee over 5 million', shoppingSession: session });
    assert.deepEqual(pricey.structured?.items, []); assert.match(String(pricey.structured?.notice), /that price/);
    // Nothing matches: the part of the result hosts pass to the model says to report it and stop, so it does not retry.
    // The shopper's language only changes how the card is shown; Vietnamese words find the same products.
    assert.deepEqual((await run('search_products', { query: 'áo thun', language: 'vi' })).structured, (await run('search_products', { query: 'tee' })).structured);
    const nothing = await run('search_products', { query: 'sunglasses', shoppingSession: session });
    assert.deepEqual(nothing.structured?.items, []); assert.match(String(nothing.structured?.notice), /does not sell it/);
    assert.equal(found.structured?.notice, undefined);
    const repeated = await run('search_products', { query: 'tee', queries: ['tee'] });
    assert.deepEqual(repeated.value.groups.map((group: { query: string }) => group.query), ['tee']);
    assert.equal((await run('search_products', { query: 'tee', queries: ['jeans'] })).text, 'invalid_search');
    const browse = await run('search_products', {});
    assert.ok(Array.isArray(browse.value) && browse.value.length > 0);
    assert((await run('search_products', { queries: ['a', 'b', 'c', 'd', 'e', 'f'] })).error);
    assert.equal((await run('search_products', { query: 'tee', shoppingSession: guestToken() })).text, 'shopping_session_required');
    assert.equal((await run('get_product', { id: shirt.id, shoppingSession: session })).value.id, shirt.id);
    assert.equal((await run('get_product', { id: shirt.id })).value.id, shirt.id); // The session stays optional.

    const none = await run('get_active_cart', { shoppingSession: session });
    assert.deepEqual(none.value, { cart: null }); assert.deepEqual(none.structured, { v: 1, kind: 'cart' });
    const createId = randomUUID(); const create = { shoppingSession: session, operationId: createId, type: 'create_cart', items: [{ variantId: shirt.id, quantity: 1 }] };
    await run('prepare_mutation', create);
    const first = (await run('execute_mutation', { shoppingSession: session, id: createId })).value.outcome.cart as Cart;

    // A second cart is refused before anything reaches the retailer; replaying the first preparation is still answered.
    const before = await carts();
    assert.equal((await run('prepare_mutation', { shoppingSession: session, type: 'create_cart', items: [{ variantId: jeans.id, quantity: 1 }] })).text, 'active_cart_exists');
    assert.equal((await run('prepare_mutation', create)).value.id, createId);
    assert.equal(await carts(), before);

    const active = await run('get_active_cart', { shoppingSession: session });
    assert.equal(active.value.cart.id, first.id); assert.equal(active.structured?.cart.items[0].catalogId, shirt.id);
    const merge = (await run('prepare_mutation', { shoppingSession: session, type: 'replace_cart', cartId: first.id,
      expectedRevision: active.value.cart.revision, items: [{ variantId: shirt.id, quantity: 1 }, { variantId: jeans.id, quantity: 1 }] })).value;
    const merged = (await run('execute_mutation', { shoppingSession: session, id: merge.id })).value.outcome.cart as Cart;
    assert.equal(merged.id, first.id); assert.equal(merged.items.length, 2);
    assert.equal(merged.total, shirt.priceMinor + jeans.priceMinor); // Retailer-computed total.
    assert.equal(await carts(), before);

    // An edit against the old revision is confirmed as a conflict by the retailer, and the cart is unchanged.
    const stale = (await run('prepare_mutation', { shoppingSession: session, type: 'replace_cart', cartId: first.id,
      expectedRevision: active.value.cart.revision, items: [{ variantId: jeans.id, quantity: 2 }] })).value;
    assert.deepEqual((await run('execute_mutation', { shoppingSession: session, id: stale.id })).value.outcome, { status: 'failed_confirmed', error: 'revision_conflict' });
    assert.equal((await run('get_active_cart', { shoppingSession: session })).value.cart.revision, merged.revision);

    // Another session sees no cart of its own and cannot read this one.
    const other = (await run('start_shopping_session')).value.shoppingSession as string;
    assert.deepEqual((await run('get_active_cart', { shoppingSession: other })).value, { cart: null });
    assert.equal((await run('get_cart', { shoppingSession: other, id: first.id })).text, 'ownership_denied');

    // Once checked out, the cart is no longer open and the session may start a new one.
    const checkout = (await run('prepare_mutation', { shoppingSession: session, type: 'create_checkout', cartId: first.id, expectedRevision: merged.revision })).value;
    assert.equal((await run('execute_mutation', { shoppingSession: session, id: checkout.id })).value.state, 'succeeded');
    assert.deepEqual((await run('get_active_cart', { shoppingSession: session })).value, { cart: null });
    assert.equal((await run('prepare_mutation', { shoppingSession: session, type: 'create_cart', items: [{ variantId: jeans.id, quantity: 1 }] })).error, false);

    // Canceling that checkout puts its items back: the view shows the open cart again and the session has its cart back.
    const placed = (await run('execute_mutation', { shoppingSession: session, id: checkout.id })).value.outcome.checkout as { id: string; revision: number };
    const cancel = (await run('prepare_mutation', { shoppingSession: session, type: 'cancel_checkout', checkoutId: placed.id, expectedRevision: placed.revision })).value;
    const canceled = await run('execute_mutation', { shoppingSession: session, id: cancel.id });
    assert.equal(canceled.value.outcome.checkout.status, 'canceled'); assert.equal(canceled.structured?.kind, 'cart');
    const returned = canceled.value.outcome.cart as Cart;
    assert.deepEqual(returned.items.map(line => line.quantity), merged.items.map(line => line.quantity)); assert.equal(returned.total, merged.total);
    assert.equal((await run('get_active_cart', { shoppingSession: session })).value.cart.id, returned.id);

    // Neither the session nor the queries reach the request log.
    const logText = JSON.stringify(logged);
    for (const hidden of [session, other, 'jeans', shirt.id]) assert(!logText.includes(hidden), hidden);
    assert(logged.some(entry => entry.rpc?.[0]?.tool === 'prepare_mutation' && entry.toolErrors?.includes('active_cart_exists')));
  } finally {
    await agent?.close(); await mcp?.close(); await retailer.close();
    await pool.end(); await retailerDb.end(); await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true });
  }
});
