import sharp from 'sharp';
import { MCP_APP_URI } from '../apps/api/mcp-app.ts';
import { mcpAppHtml } from '../apps/api/mcp-app-view.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { approveFixtureMapping as approveMapping } from './fixtures/channels.ts';
import { mountView, tick, type FakeNode, type Posted } from './fixtures/view-harness.ts';
import { localPostgres, availablePort } from '../scripts/local-postgres.ts';
import { database } from '../apps/api/db.ts';
import { apiServer } from '../apps/api/server.ts';
import { defaultMapping, type Scope } from '../packages/contracts/catalog.ts';
import { marketplaceRetailerItems } from '../packages/contracts/retailer-fixture.ts';
import { readProductPhoto } from '../packages/contracts/product-photo-file.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { retailerOperations } from '../apps/api/retailer.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { AppError } from '../packages/contracts/errors.ts';
import { hiddenField, syntheticRecipient } from './fixtures/checkout-policy.ts';
import type { FastifyInstance } from 'fastify';
// One browser that keeps the cookies the retailer sets.
function hostedBrowser(retailer: FastifyInstance) {
  const jar = new Map<string, string>();
  const send = async (method: 'GET' | 'POST', url: string, form?: Record<string, string>) => {
    const response = await retailer.inject({ method, url, headers: { accept: 'text/html', ...(jar.size ? { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') } : {}),
      ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, ...(form ? { payload: new URLSearchParams(form).toString() } : {}) });
    for (const header of [response.headers['set-cookie']].flat().filter(Boolean)) { const pair = String(header).split(';')[0]!; const at = pair.indexOf('='); jar.set(pair.slice(0, at), pair.slice(at + 1)); }
    return response;
  };
  return { get: (url: string) => send('GET', url), post: (url: string, form: Record<string, string>) => send('POST', url, form) };
}

// The real view script, driven like a shopper, against a real API and retailer: the host forwards every tools/call to MCP.
test('MCP view with two shops: checking out one shop shows only that shop, a paid order is never offered again, and "all shops" lists each shop', { timeout: 120000 }, async () => {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' }; const token = randomUUID() + randomUUID();
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example' });
  let mcp: ReturnType<typeof apiServer> | undefined; let agent: Client | undefined;
  try {
    await seedRetailer(retailerDb, marketplaceRetailerItems(), 3);
    const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const mapping = await approveMapping(pool, scope, defaultMapping, 'mcp-view-shops');
    await enqueueImport(pool, scope, mapping); await runImportJob(pool, scope, retailerOrigin, token, true);
    const port = await availablePort(); const origin = `http://127.0.0.1:${port}`;
    mcp = apiServer(pool, { origin, issuer: 'https://identity.example/', scope, guestShopping: true,
      authenticate: async () => { throw new AppError('unauthorized', 401); },
      commerce: { retailer: retailerOperations(retailerOrigin, token, true, 'https://retailer.example') } });
    await mcp.listen({ host: '127.0.0.1', port });
    agent = new Client({ name: 'mcp-view-shops', version: '1' });
    await agent.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)));
    const client = agent;
    // A host may forward only structuredContent and forbid all external images and resource reads.
    const tools = (await client.listTools()).tools;
    const search = tools.find(tool => tool.name === 'search_products');
    const uri = (search?._meta?.ui as { resourceUri?: string } | undefined)?.resourceUri;
    assert.ok(uri && uri === MCP_APP_URI);
    assert.equal(search?._meta?.['ui/resourceUri'], uri);
    const [page] = (await client.readResource({ uri })).contents;
    assert.ok(page && 'text' in page && page.text === mcpAppHtml && Buffer.byteLength(mcpAppHtml) < 1024 * 1024);
    for (const version of ['c4a32ac313d8', '5e9c25de9d1c']) {
      const oldUri = 'ui://showmeout/shop-' + version + '.html';
      const [old] = (await client.readResource({ uri: oldUri })).contents;
      assert.ok(old && old.uri === oldUri && 'text' in old && old.text === mcpAppHtml);
    }
    const dresses = await client.callTool({ name: 'search_products', arguments: { query: 'dress' } });
    const gallery = mountView();
    gallery.reply('ui/initialize', {});
    await tick();
    gallery.notify('ui/notifications/tool-result', { structuredContent: dresses.structuredContent });
    const cards = gallery.app.find(node => node.className === 'product-rail')!.children;
    assert.equal(cards.length, 5);
    for (const card of cards) {
      assert.match(String(card.find(node => node.tag === 'img')?.src), /^data:image\/webp;base64,UklGR/);
    }
    const white = cards.find(card => card.textContent.includes('White dress'))!;
    const jpeg = await readProductPhoto('dress-02-white');
    const preview = await sharp(jpeg).resize(224, 224, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 62, effort: 2 }).toBuffer();
    assert.ok(white.find(node => node.tag === 'img')?.src === 'data:image/webp;base64,' + preview.toString('base64'));
    assert.ok(!JSON.stringify(dresses).includes(preview.toString('base64')));
    const shopper = async () => {
      let pending = 0;
      const view = mountView((message: Posted) => {
        if (message.id === undefined) return;
        if (message.method !== 'tools/call') {
          queueMicrotask(() => view.send({ id: message.id, result: message.method === 'ui/initialize' ? { hostCapabilities: { serverTools: {}, updateModelContext: {} }, hostContext: {} } : {} }));
          return;
        }
        pending++;
        client.callTool({ name: message.params!.name, arguments: message.params!.arguments }).then(result => { pending--; view.send({ id: message.id, result }); },
          error => { pending--; view.send({ id: message.id, error: { code: -32000, message: String(error) } }); });
      }, { fastWatch: true });
      const settle = async () => { for (let n = 0; n < 300; n++) { await tick(); await new Promise(resolve => setTimeout(resolve, 10)); if (!pending) { await tick(); if (!pending) return; } } };
      const find = (label: string) => view.app.find((node: FakeNode) => node.tag === 'button' && (node.attributes['aria-label'] === label || node.textContent === label));
      const press = async (label: string) => { const node = find(label); assert(node, `no button "${label}" in: ${labels().join(' | ')}`); node.fire('click'); await settle(); };
      const labels = () => { const out: string[] = []; view.app.find((node: FakeNode) => { if (node.tag === 'button') out.push(String(node.attributes['aria-label'] ?? node.textContent)); return false; }); return out; };
      await settle();
      const session = JSON.parse((((await client.callTool({ name: 'start_shopping_session', arguments: {} })).content) as { text: string }[])[0]!.text).shoppingSession;
      view.notify('ui/notifications/tool-input', { arguments: { query: 'blue tee', shoppingSession: session } });
      view.notify('ui/notifications/tool-result', await client.callTool({ name: 'search_products', arguments: { query: 'blue tee', shoppingSession: session } })); await settle();
      // A blue tee sold by three shops: the card opens the list of shops first, and a shop opens its own colours and sizes.
      const card = () => view.app.find((node: FakeNode) => node.className === 'product-card')!;
      const chooseShop = async (name: string) => {
        const node = view.app.find((candidate: FakeNode) => candidate.tag === 'button' && String(candidate.attributes['aria-label'] ?? '').startsWith(`Choose shop ${name} - `));
        assert(node, `no shop "${name}" in: ${labels().join(' | ')}`); node.fire('click'); await settle();
      };
      card().fire('click'); await settle(); await chooseShop('Mây Studio'); await press('Add to cart');
      await press('Back'); card().fire('click'); await settle(); await chooseShop('Street Style Shop'); await press('Add to cart');
      return { view, press, find, labels, settle, text: () => view.text() };
    };
    const one = await shopper();
    assert.match(one.text(), /items from 2 shops/);
    assert(one.find('Check out only Mây Studio') && one.find('Check out only Street Style Shop') && one.find('Check out all 2 shops'));

    // One shop: only its own link, back to the cart or the shop; nothing about the other shop.
    await one.press('Check out only Street Style Shop');
    assert.deepEqual(one.labels(), ['Open the confirmation page of Street Style Shop', 'Back to cart', 'Back to shop', 'Already confirmed? Check order status']);
    assert.doesNotMatch(one.text(), /Mây Studio/);
    await one.press('Open the confirmation page of Street Style Shop');
    const link = new URL([...one.view.posted].reverse().find(message => message.method === 'ui/open-link')!.params!.url);
    const browser = hostedBrowser(retailer);
    const start = await browser.get(link.pathname + link.search); assert.equal(start.statusCode, 200);
    const signed = await browser.post('/checkout/guest', { token: link.searchParams.get('token')!, csrf: hiddenField(start.body, 'csrf'), ...syntheticRecipient });
    assert.equal(signed.statusCode, 303);
    const review = await browser.get(String(signed.headers.location));
    assert.equal((await browser.post(`${signed.headers.location}/confirm`, { csrf: hiddenField(review.body, 'csrf') })).statusCode, 303);
    // Nobody presses "Check order status": the screen reads the order again by itself and turns into the placed order.
    for (let n = 0; n < 200 && !/Order placed/.test(one.text()); n++) await new Promise(resolve => setTimeout(resolve, 25));
    await one.settle();
    assert.match(one.text(), /Order placed/); assert.match(one.text(), /The synthetic order has been placed/); assert.match(one.text(), /Sold by\s*Street Style Shop/);
    assert.equal(one.find('Open the confirmation page of Street Style Shop'), undefined);
    // The used link, opened again: this browser goes on to its placed order; another browser reads why, not an error code.
    const again = await browser.get(link.pathname + link.search);
    assert.equal(again.statusCode, 303); assert.equal(again.headers.location, signed.headers.location);
    assert.match((await browser.get(String(again.headers.location))).body, /Order already placed/);
    const elsewhere = await hostedBrowser(retailer).get(link.pathname + link.search);
    assert.equal(elsewhere.statusCode, 404); assert.match(elsewhere.body, /already been used or is no longer valid/);

    // Back in the cart: the other shop is still there as it was, and the paid order is not offered for confirmation again.
    await one.press('Back to cart');
    assert.match(one.text(), /Mây Studio/); assert.match(one.text(), /150,000 VND/);
    assert.doesNotMatch(one.text(), /Street Style Shop/); assert.doesNotMatch(one.text(), /waiting for your confirmation/);
    await one.press('Create checkout');
    assert.deepEqual(one.labels(), ['Open the confirmation page of Mây Studio', 'Back to cart', 'Back to shop', 'Already confirmed? Check order status']);

    // All shops at once: every shop with its own items, total and confirmation page.
    const all = await shopper();
    await all.press('Check out all 2 shops');
    assert.match(all.text(), /Checkout of every shop/); assert.match(all.text(), /Grand total\s*290,000 VND/);
    assert(all.find('Open the confirmation page of Mây Studio') && all.find('Open the confirmation page of Street Style Shop'));
    assert.equal(all.find('Back to cart'), undefined);
    // One shop's page confirmed: that shop turns into a placed order by itself, the other one keeps waiting for its confirmation.
    await all.press('Open the confirmation page of Street Style Shop');
    const second = new URL([...all.view.posted].reverse().find(message => message.method === 'ui/open-link')!.params!.url);
    const other = hostedBrowser(retailer), begun = await other.get(second.pathname + second.search);
    const bound = await other.post('/checkout/guest', { token: second.searchParams.get('token')!, csrf: hiddenField(begun.body, 'csrf'), ...syntheticRecipient });
    const reviewed = await other.get(String(bound.headers.location));
    assert.equal((await other.post(`${bound.headers.location}/confirm`, { csrf: hiddenField(reviewed.body, 'csrf') })).statusCode, 303);
    for (let n = 0; n < 200 && !/Synthetic order placed/.test(all.text()); n++) await new Promise(resolve => setTimeout(resolve, 25));
    await all.settle();
    assert.match(all.text(), /Synthetic order placed/); assert.match(all.text(), /Waiting for you to confirm on the retailer page/);
    assert.equal(all.find('Open the confirmation page of Street Style Shop'), undefined); assert(all.find('Open the confirmation page of Mây Studio'));
  } finally {
    await agent?.close(); await mcp?.close(); await retailer.close(); await pool.end(); await retailerDb.end();
    await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true });
  }
});
