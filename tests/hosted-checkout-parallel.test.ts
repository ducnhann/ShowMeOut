import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import type { FastifyInstance } from 'fastify';
import { localPostgres } from '../scripts/local-postgres.ts';
import { database } from '../apps/api/db.ts';
import { marketplaceRetailerItems } from '../packages/contracts/retailer-fixture.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { executeRetailerOperation } from '../apps/mock-retailer/commerce.ts';
import { seedBuyer } from '../apps/mock-retailer/hosted.ts';
import { hiddenField, syntheticRecipient } from './fixtures/checkout-policy.ts';

// One real browser keeps every cookie a retailer sets, whatever its name, and sends them all back.
function browser(retailer: FastifyInstance) {
  const jar = new Map<string, string>();
  const send = async (method: 'GET' | 'POST', url: string, form?: Record<string, string>) => {
    const response = await retailer.inject({ method, url, headers: { ...(jar.size ? { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') } : {}),
      ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, ...(form ? { payload: new URLSearchParams(form).toString() } : {}) });
    for (const header of [response.headers['set-cookie']].flat().filter(Boolean)) {
      const pair = String(header).split(';')[0]!; const at = pair.indexOf('=');
      jar.set(pair.slice(0, at), pair.slice(at + 1));
    }
    return response;
  };
  return { get: (url: string) => send('GET', url), post: (url: string, form: Record<string, string>) => send('POST', url, form) };
}

test('two retailers\' hosted checkouts open in one browser stay independent: signing in, reviewing or confirming one never touches the other', { timeout: 120000 }, async () => {
  const pg = await localPostgres(); const retailerDb = database(pg.retailerUrl); const token = randomUUID() + randomUUID();
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example' });
  try {
    await seedRetailer(retailerDb, marketplaceRetailerItems(), 3);
    const secret = `${randomUUID()}-${randomUUID()}`; await seedBuyer(retailerDb, 'user-a', secret);
    const ownerKey = 'parallel-owner';
    const run = (operation: Record<string, unknown>) => executeRetailerOperation(retailerDb, { operationId: randomUUID(), ownerKey, ...operation } as never, 'https://retailer.example') as Promise<Record<string, any>>;
    const cart = (await run({ type: 'create_cart', items: [{ variantId: 'shirt-01-M', quantity: 1 }, { variantId: 'shirt-01-M~street-style', quantity: 1 }] })).cart;
    const pho = (await run({ type: 'create_checkout', cartId: cart.id, expectedRevision: 1, sellerId: 'street-style', buyerSubject: 'user-a' })).checkout;
    const official = (await run({ type: 'create_checkout', cartId: cart.id, expectedRevision: 2, sellerId: 'smo-official', buyerSubject: 'user-a' })).checkout;
    const shopper = browser(retailer);
    const link = (checkout: { continueUrl: string }) => { const url = new URL(checkout.continueUrl); return { path: url.pathname + url.search, reference: url.searchParams.get('token')! }; };

    // Both retailer tabs are opened before either is signed in.
    const pages = { pho: link(pho), official: link(official) };
    const phoSignIn = await shopper.get(pages.pho.path); const officialSignIn = await shopper.get(pages.official.path);
    assert.equal(phoSignIn.statusCode, 200); assert.equal(officialSignIn.statusCode, 200);
    // Sign in on one shop first: the other shop's tab is still waiting at the sign-in step, not advanced.
    const officialIn = await shopper.post('/checkout/continue', { token: pages.official.reference, csrf: hiddenField(officialSignIn.body, 'csrf'), buyer: 'user-a', secret });
    assert.equal(officialIn.statusCode, 303, officialIn.body);
    const state = async (id: string) => (await retailerDb.query('SELECT status, continuation_redeemed_at FROM checkouts WHERE id=$1', [id])).rows[0];
    assert.equal((await state(pho.id)).continuation_redeemed_at, null);
    const phoIn = await shopper.post('/checkout/continue', { token: pages.pho.reference, csrf: hiddenField(phoSignIn.body, 'csrf'), buyer: 'user-a', secret });
    assert.equal(phoIn.statusCode, 303, phoIn.body);

    // Review both, then confirm one: the other stays waiting for its own confirmation.
    const reviewed: Record<string, string> = {};
    const termsBlock = (body: string) => { const start = body.indexOf('<details class="shop-policies">'); return body.slice(start, body.indexOf('<form method="post"', start)); };
    const review = async (id: string) => {
      const form = await shopper.get(`/checkout/${id}/requirements`); assert.equal(form.statusCode, 200, form.body);
      assert.equal((await shopper.post(`/checkout/${id}/requirements`, { csrf: hiddenField(form.body, 'csrf'), ...syntheticRecipient })).statusCode, 303);
      const page = await shopper.get(`/checkout/${id}`); assert.equal(page.statusCode, 200, page.body); assert.match(page.body, /Confirm order/);
      // The shop's own terms are on the page where the buyer decides, named after that shop and folded above the button.
      assert.match(page.body, /<details class="shop-policies"><summary>[^<]+’s terms<\/summary>/);
      assert(page.body.indexOf('shop-policies') < page.body.indexOf('Confirm order'), 'the terms sit above the confirm button');
      reviewed[id] = page.body;
      return hiddenField(page.body, 'csrf');
    };
    const phoCsrf = await review(pho.id); const officialCsrf = await review(official.id);
    // Two shops, two different sets of terms: each checkout page carries the terms of the shop it belongs to. Read from the
    // pages already fetched above, because asking for a page again would retire the confirmation token taken with it.
    const streetTerms = termsBlock(reviewed[pho.id]!), officialTerms = termsBlock(reviewed[official.id]!);
    assert.match(streetTerms, /Street Style Shop’s terms/); assert.match(streetTerms, /We ship on Tuesdays and Fridays/);
    assert.match(officialTerms, /ShowMeOut Official’s terms/); assert.match(officialTerms, /free over 500,000 VND/);
    assert(!streetTerms.includes('free over 500,000 VND') && !officialTerms.includes('Tuesdays and Fridays'), 'neither shop shows the other shop\'s terms');
    const placed = await shopper.post(`/checkout/${pho.id}/confirm`, { csrf: phoCsrf });
    assert.equal(placed.statusCode, 303, placed.body);
    assert.equal((await state(pho.id)).status, 'completed'); assert.equal((await state(official.id)).status, 'requires_buyer');
    assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM orders')).rows[0].n, 1);
    assert.equal((await shopper.get(String(placed.headers.location))).statusCode, 200);

    const second = await shopper.post(`/checkout/${official.id}/confirm`, { csrf: officialCsrf });
    assert.equal(second.statusCode, 303, second.body);
    assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM orders')).rows[0].n, 2);
    assert.equal((await shopper.get(String(second.headers.location))).statusCode, 200);
  } finally {
    await retailer.close(); await retailerDb.end(); await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true });
  }
});
