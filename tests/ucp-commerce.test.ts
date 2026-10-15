import {approveFixtureMapping as approveMapping} from './fixtures/channels.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer, request as httpRequest } from 'node:http';
import { localPostgres, availablePort } from '../scripts/local-postgres.ts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { database, scoped } from '../apps/api/db.ts';
import { apiServer } from '../apps/api/server.ts';
import { searchCatalog } from '../apps/api/catalog.ts';
import { defaultMapping, type Scope } from '../packages/contracts/catalog.ts';
import { retailerItems } from '../packages/contracts/retailer-fixture.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { seedBuyer } from '../apps/mock-retailer/hosted.ts';
import {reviewWithRecipient} from './fixtures/checkout-policy.ts';
import { retailerOperations } from '../apps/api/retailer.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { platformProfile } from '../apps/demo-client/ucp.ts';
import { businessProfile } from '../apps/api/ucp.ts';
import { CommerceJournal } from '../apps/demo-client/journal.ts';
import { dispatchCommerce, redactExchange, validateCommerceResponse } from '../apps/demo-client/commerce.ts';
import { demoClient } from '../apps/demo-client/main.ts';
import { requestSchema } from '../packages/contracts/ucp/commerce.ts';
import { ucpValidator } from '../packages/contracts/ucp/validate.ts';
import { handoff, completed, discountedCart } from '../packages/contracts/ucp/fixtures.ts';
import { AppError } from '../packages/contracts/errors.ts';
import { setCommerceGrant } from '../apps/api/operations.ts';

test('locked UCP mutation projections, independent fixtures and opt-in profiles', async () => {
  const ajv = await ucpValidator();
  const create = ajv.compile(requestSchema(ajv, 'cart', 'create', true));
  assert(create({ line_items: [{ item: { id: 'variant' }, quantity: 1 }], discounts: { codes: ['SAVE10'] } }));
  assert(!create({ line_items: [{ item: { id: 'variant', price: 1 }, quantity: 1 }] }));
  assert(!create({ line_items: [{ item: { id: 'variant' }, quantity: 0 }] }));
  assert(create({ line_items: [{ item: { id: 'variant', quantity_unit: { unit: 'C62', display_text: 'item', increment: 1 } }, quantity: 1 }] }));
  assert(!create({ line_items: [], operation_id: randomUUID() }));
  assert(!ajv.compile(requestSchema(ajv, 'cart', 'update', false))({ line_items: [], discounts: { codes: [] } }));
  const complete = ajv.compile(requestSchema(ajv, 'checkout', 'complete', true));
  assert(complete({ payment: {} })); assert(!complete({})); assert(!complete({ payment: {}, line_items: [] }));
  for (const fixture of [handoff, completed]) await validateCommerceResponse('checkout', fixture);
  await validateCommerceResponse('cart', discountedCart);
  await assert.rejects(validateCommerceResponse('cart', { ...discountedCart, totals: [{ type: 'subtotal', amount: 150000 },
    { type: 'discount', amount: 15000 }, { type: 'total', amount: 135000 }] }), /invalid_commerce_response/);
  await assert.rejects(validateCommerceResponse('checkout', { ...handoff, status: 'paid' }), /invalid_commerce_response/);
  for (const [kind, profile] of [['business', businessProfile('https://business.example', true)], ['platform', platformProfile(true)]] as const) {
    const validate = ajv.getSchema(`https://ucp.dev/schemas/ucp.json#/$defs/${kind}_schema`)!;
    assert(validate(profile.ucp), JSON.stringify(validate.errors));
    assert(!('dev.ucp.shopping.order' in profile.ucp.capabilities));
  }
  assert(!('dev.ucp.shopping.cart' in businessProfile('https://business.example').ucp.capabilities));
  assert.deepEqual(redactExchange({ authorization: 'Bearer secret', continue_url: 'https://retailer.example/checkout/continue?token=secret' }),
    { authorization: '<redacted>', continue_url: 'https://retailer.example/checkout/continue' });
});

test('independent commerce journal survives restart and rejects changed keys, foreign owners and uncertain replacements', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ucp-journal-')); const file = path.join(directory, 'journal.sqlite');
  let journal = new CommerceJournal(file);
  try {
    const input = { owner: 'user-a:client-a', key: randomUUID(), method: 'POST' as const, path: '/carts', endpoint: 'https://business.example/ucp', body: { line_items: [] } };
    const first = journal.prepare(input);
    journal.close(); assert.doesNotThrow(() => journal.close()); journal = new CommerceJournal(file);
    assert.deepEqual(journal.get(input.owner, input.key), first);
    assert.equal(journal.get('user-a:client-b', input.key), undefined);
    assert.throws(() => journal.prepare({ ...input, body: { changed: true } }), /journal_key_conflict/);
    assert.throws(() => journal.prepare({ ...input, key: randomUUID() }), /pending_request_recover_first/);
    const pending = await dispatchCommerce(journal, first, 'https://platform.example/.well-known/ucp', 'secret', async () => ({ status: 503, body: { messages: [] } }));
    assert.equal(pending.status, 503); assert.equal(journal.get(input.owner, input.key)?.response, undefined);
    journal.finish(input.owner, input.key, { status: 409, body: { messages: [{ code: 'out_of_stock' }] } });
    journal.prepare({ ...input, key: randomUUID() });
  } finally { journal.close(); await rm(directory, { recursive: true, force: true }); }
});

test('UCP browser profile/login remains public; private shopping and unsafe form origins fail closed', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'ucp-browser-'));
  const app = await demoClient({ origin: 'https://platform.example', businessProfileUrl: 'https://business.example/.well-known/ucp',
    login: { issuer: 'https://identity.example/', clientId: 'ucp', clientSecret: 'test-secret', audience: 'https://business.example/mcp' }, journalPath: path.join(directory, 'journal.sqlite') });
  try {
    const headers = { host: 'platform.example' };
    assert.equal((await app.inject({ url: '/', headers })).statusCode, 200);
    assert.equal((await app.inject({ url: '/shopping', headers })).statusCode, 401);
    assert.equal((await app.inject({ method: 'POST', url: '/commerce/action', headers: { ...headers, origin: 'https://foreign.example' }, payload: {} })).statusCode, 403);
    const login = await app.inject({ url: '/login', headers });
    assert.equal(login.statusCode, 302);
    const authorize = new URL(String(login.headers.location));
    assert.equal(authorize.origin, 'https://identity.example'); assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
    assert(String(login.headers['set-cookie']).includes('Secure; HttpOnly; SameSite=Lax'));
    assert.equal((await app.inject({ url: `/auth/callback?code=unused&state=${authorize.searchParams.get('state')}`, headers })).statusCode, 403);
  } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});

test('UCP HTTP commerce, hosted confirmation, ownership and durable lost-response recovery', { timeout: 120000 }, async t => {
  const pg = await localPostgres(); let pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' }; const token = randomUUID();
  const subject = 'ucp-buyer'; const secret = randomUUID(); const origin = 'https://business.example';
  const platformUrl = 'https://platform.example/.well-known/ucp';
  const retailer = retailerServer(retailerDb, token, { allowTestFaults: true, hostedOrigin: 'https://retailer.example' });
  let api: ReturnType<typeof apiServer> | undefined;
  const directory = await mkdtemp(path.join(tmpdir(), 'ucp-wire-')); let journal = new CommerceJournal(path.join(directory, 'journal.sqlite'));
  let proxy: ReturnType<typeof createServer> | undefined;
  try {
    await seedRetailer(retailerDb); await seedBuyer(retailerDb, subject, secret);
    const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const mapping = await approveMapping(pool, scope, defaultMapping, 'ucp-test');
    await enqueueImport(pool, scope, mapping); await runImportJob(pool, scope, retailerOrigin, token, true);
    const variant = (await searchCatalog(pool, scope, 'ao thun'))[0]!;
    const retailerClient = retailerOperations(retailerOrigin, token, true);
    let loseRetailerResponse = false;
    const commerce = { ...retailerClient, execute: async (operation: Parameters<typeof retailerClient.execute>[0]) => {
      const outcome = await retailerClient.execute(operation);
      if (loseRetailerResponse) { loseRetailerResponse = false; throw new Error('response_lost_after_retailer_commit'); }
      return outcome;
    } };
    const makeApi = () => apiServer(pool, { origin, issuer: 'https://identity.example/', scope,
      authenticate: async (authorization, required) => {
        if (!authorization) throw new AppError('unauthorized', 401);
        if (authorization === 'Bearer catalog') throw new AppError('insufficient_scope', 403);
        return { subject: authorization === 'Bearer foreign-user' ? 'foreign' : subject,
          client: authorization === 'Bearer client-b' ? 'client-b' : authorization === 'Bearer claude' ? 'claude' : 'ucp', scopes: [required] };
      }, ucp: { platformProfileUrl: platformUrl, platformProfile: platformProfile(true) },
      commerce: { retailer: commerce, buyerSubject: subject }, ucpCommerce: { retailer: commerce, buyerSubject: subject, clients: ['ucp', 'client-b'] } });
    api = makeApi(); const localOrigin = await api.listen({ host: '127.0.0.1', port: 0 });
    const headers = (auth = 'ucp', key: string = randomUUID()) => ({ host: 'business.example', authorization: `Bearer ${auth}`,
      'ucp-agent': `profile="${platformUrl}"`, 'request-id': randomUUID(), 'idempotency-key': key });
    const call = async (method: 'POST' | 'PUT' | 'GET', url: string, payload?: unknown, key?: string, auth = 'ucp') => {
      const response = await api!.inject({ method, url: `/ucp${url}`, headers: headers(auth, key), ...(payload ? { payload } : {}) });
      return { status: response.statusCode, body: response.json() };
    };
    const lines = (quantity = 1) => [{ item: { id: variant.id }, quantity }];
    let cartId = ''; let checkoutId = '';
    await t.test('headers, schemas and credentials reject writes before effects', async () => {
      assert.equal((await api!.inject({ method: 'POST', url: '/ucp/carts', headers: { host: 'business.example' }, payload: {} })).statusCode, 401);
      assert.equal((await call('POST', '/carts', { line_items: lines() }, undefined, 'catalog')).status, 403);
      assert.equal((await call('POST', '/carts', { line_items: lines() }, undefined, 'foreign-user')).status, 403);
      assert.equal((await call('POST', '/carts', { line_items: lines(), operationId: randomUUID() })).status, 400);
      assert.equal((await call('POST', '/carts', { line_items: lines(), buyer: { first_name: 'Ignored buyer' } })).status, 400);
      assert.equal((await api!.inject({ method: 'POST', url: '/ucp/carts', headers: { ...headers(), 'request-id': 'bad' }, payload: { line_items: lines() } })).statusCode, 400);
      assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM carts')).rows[0].n, 0);
    });
    await t.test('create/replay, full cart edits, voucher feedback and cross-client ownership', async () => {
      const key = randomUUID(); const payload = { line_items: lines(2), discounts: { codes: ['SAVE10','SALE10'] } };
      const first = await call('POST', '/carts', payload, key); assert.equal(first.status, 201, JSON.stringify(first));
      cartId = first.body.id; assert.equal(first.body.totals.at(-1).amount, 270000);
      assert.equal(first.body.messages[0].code, 'discount_code_not_applied');
      assert.deepEqual(await call('POST', '/carts', payload, key), first);
      assert.equal((await call('POST', '/carts', { ...payload, line_items: lines(1) }, key)).status, 409);
      assert.equal((await call('GET', `/carts/${cartId}`, undefined, undefined, 'client-b')).status, 403);
      assert.equal((await call('GET', `/carts/${cartId}`, undefined, undefined, 'claude')).status, 403);
      const retained = await call('PUT', `/carts/${cartId}`, { line_items: lines(1) });
      assert.equal(retained.body.totals.at(-1).amount, 135000); assert.deepEqual(retained.body.discounts.codes, ['SAVE10','SALE10']);
      const edited = await call('PUT', `/carts/${cartId}`, { line_items: lines(1), discounts: { codes: [] } });
      assert.equal(edited.status, 200, JSON.stringify(edited)); assert.equal(edited.body.totals.at(-1).amount, 150000);
      assert.equal(edited.body.discounts.applied.length, 0);
      const empty = await call('PUT', `/carts/${cartId}`, { line_items: [] });
      assert.equal(empty.body.line_items.length, 0); assert.equal(empty.body.totals.at(-1).amount, 0);
      assert.equal((await call('POST', '/checkout-sessions', { cart_id: cartId, line_items: [] })).status, 409);
      await call('PUT', `/carts/${cartId}`, { line_items: lines() });
    });
    await t.test('checkout ignores overlapping cart payload; update and pre-review complete cannot place orders', async () => {
      const key = randomUUID();
      const payload = { cart_id: cartId, line_items: lines(20), discounts: { codes: ['SAVE10'] },
        buyer: { first_name: 'Ignored buyer' }, context: { currency: 'USD', language: 'en' } };
      const checkout = await call('POST', '/checkout-sessions', payload, key);
      assert.equal(checkout.status, 201, JSON.stringify(checkout)); checkoutId = checkout.body.id;
      assert.equal(checkout.body.status, 'requires_escalation'); assert.equal(checkout.body.totals.at(-1).amount, 150000);
      assert.equal(checkout.body.line_items[0].quantity, 1); assert(checkout.body.continue_url);
      assert.equal(checkout.body.buyer, undefined); assert.equal(checkout.body.context, undefined);
      assert.deepEqual(await call('POST', '/checkout-sessions', payload, key), checkout);
      assert.equal((await call('POST', '/checkout-sessions', { ...payload, line_items: lines() }, key)).status, 409);
      assert.equal((await call('POST', '/checkout-sessions', payload, undefined, 'client-b')).status, 403);
      const reused = await call('POST', '/checkout-sessions', { cart_id: cartId, line_items: [], discounts: { codes: ['SALE10'] },
        buyer: { first_name: 'Another ignored buyer' }, context: { currency: 'USD' } });
      assert.equal(reused.status, 201, JSON.stringify(reused));
      assert.equal(reused.body.id, checkoutId); assert.equal(reused.body.continue_url, checkout.body.continue_url);
      assert.equal(reused.body.expires_at, checkout.body.expires_at); assert.equal(reused.body.totals.at(-1).amount, 150000);
      const edit = await call('PUT', `/checkout-sessions/${checkoutId}`, { line_items: lines(2), discounts: { codes: ['SAVE10'] } });
      assert.equal(edit.status, 200, JSON.stringify(edit)); assert.equal(edit.body.totals.at(-1).amount, 270000);
      const complete = await call('POST', `/checkout-sessions/${checkoutId}/complete`, { payment: {} });
      assert.equal(complete.body.status, 'requires_escalation');
      const empty = await call('PUT', `/checkout-sessions/${checkoutId}`, { line_items: [] });
      assert.equal(empty.body.messages[0].code, 'empty_checkout'); assert.equal(empty.body.totals.at(-1).amount, 270000);
      assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM orders')).rows[0].n, 0);
      const current = await call('POST', '/checkout-sessions', { cart_id: cartId, line_items: lines() });
      assert.equal(current.status, 201, JSON.stringify(current)); assert.equal(current.body.id, checkoutId);
      assert.equal(current.body.totals.at(-1).amount, 270000); assert.equal(current.body.line_items[0].quantity, 2);
      await retailerDb.query('UPDATE checkouts SET total=total+1 WHERE id=$1', [checkoutId]);
      assert.equal((await call('POST', '/checkout-sessions', { cart_id: cartId, line_items: [] })).status, 409);
      await retailerDb.query('UPDATE checkouts SET total=total-1 WHERE id=$1', [checkoutId]);
      assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM checkouts WHERE cart_id=$1', [cartId])).rows[0].n, 1);
    });
    await t.test('hosted review fences changed revisions; confirmation produces one minimal order', async () => {
      const wire = (await call('GET', `/checkout-sessions/${checkoutId}`)).body;
      const url = new URL(wire.continue_url);
      const begin = await retailer.inject({ url: url.pathname + url.search });
      const pre = String(begin.headers['set-cookie']).split(';')[0]!;
      const csrf = /name="csrf" value="([^"]+)"/.exec(begin.body)![1]!;
      const login = await retailer.inject({ method: 'POST', url: '/checkout/continue', headers: { cookie: pre },
        payload: { token: url.searchParams.get('token'), csrf, buyer: subject, secret } });
      const cookie = String(login.headers['set-cookie']).split(';')[0]!;
      const review = await reviewWithRecipient(retailer,checkoutId,cookie);
      const reviewCsrf = /name="csrf" value="([^"]+)"/.exec(review.body)![1]!;
      await call('PUT', `/checkout-sessions/${checkoutId}`, { line_items: lines(), discounts: { codes: ['SAVE10'] } });
      assert.equal((await retailer.inject({ method: 'POST', url: `/checkout/${checkoutId}/confirm`, headers: { cookie }, payload: { csrf: reviewCsrf } })).statusCode, 409);
      const rereview = await retailer.inject({ url: `/checkout/${checkoutId}`, headers: { cookie } });
      const nextCsrf = /name="csrf" value="([^"]+)"/.exec(rereview.body)![1]!;
      for (let attempt = 0; attempt < 2; attempt++) assert.equal((await retailer.inject({ method: 'POST', url: `/checkout/${checkoutId}/confirm`, headers: { cookie }, payload: { csrf: nextCsrf } })).statusCode, 303);
      const final = (await call('GET', `/checkout-sessions/${checkoutId}`)).body;
      assert.equal(final.status, 'completed'); assert(final.order.id); assert.equal(final.totals.at(-1).amount, 135000);
      assert(final.messages.some((message: any) => message.code === 'order_placed_unpaid'));
      assert.equal((await call('POST', '/checkout-sessions', { cart_id: cartId, line_items: [] })).status, 409);
      assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM orders')).rows[0].n, 1);
      assert.equal((await call('POST', `/checkout-sessions/${checkoutId}/complete`, { payment: {} })).body.status, 'completed');
    });
    await t.test('retailer commit with a lost response is reconciled with the same UCP key', async () => {
      loseRetailerResponse = true; const key = randomUUID(); const payload = { line_items: lines() };
      assert.equal((await call('POST', '/carts', payload, key)).status, 503);
      const recovered = await call('POST', '/carts', payload, key);
      assert.equal(recovered.status, 201, JSON.stringify(recovered));
      const cancel = await call('POST', `/carts/${recovered.body.id}/cancel`, {}); assert.equal(cancel.status, 200);
    });
    await t.test('all enabled UCP retailer writes recover a committed effect without redispatch', async () => {
      let cart = ''; let checkout = '';
      for (const step of ['create','replace','cancel_cart','create','checkout','update_checkout','cancel_checkout']) {
        const method = ['replace','update_checkout'].includes(step) ? 'PUT' : 'POST';
        const url = step === 'create' ? '/carts' : step === 'replace' ? `/carts/${cart}` : step === 'cancel_cart' ? `/carts/${cart}/cancel` :
          step === 'checkout' ? '/checkout-sessions' : step === 'update_checkout' ? `/checkout-sessions/${checkout}` : `/checkout-sessions/${checkout}/cancel`;
        const payload = step === 'checkout' ? { cart_id: cart, line_items: lines() } : step.startsWith('cancel') ? {} :
          { line_items: lines(step === 'replace' ? 2 : 1), discounts: { codes: ['SAVE10'] } };
        const key = randomUUID(); loseRetailerResponse = true;
        assert.equal((await call(method, url, payload, key, 'client-b')).status, 503, step);
        const recovered = await call(method, url, payload, key, 'client-b');
        assert(recovered.status < 300, JSON.stringify(recovered));
        assert.deepEqual(await call(method, url, payload, key, 'client-b'), recovered);
        if (step === 'create') cart = recovered.body.id;
        if (step === 'checkout') checkout = recovered.body.id;
      }
    });
    await t.test('official MCP and UCP yield equivalent retailer totals and completed orders with separate ownership', async () => {
      const port = await availablePort(); const mcpOrigin = `http://127.0.0.1:${port}`;
      const mcpApi = apiServer(pool, { origin: mcpOrigin, issuer: 'https://identity.example/', scope,
        authenticate: async (_header, required) => ({ subject, client: 'claude', scopes: [required] }), commerce: { retailer: commerce, buyerSubject: subject } });
      await mcpApi.listen({ host: '127.0.0.1', port });
      const client = new Client({ name: 'route-comparison', version: '0.1.0' });
      try {
        await client.connect(new StreamableHTTPClientTransport(new URL(`${mcpOrigin}/mcp`)));
        let shoppingSession = '';
        const tool = async (name: string, args: Record<string, unknown>) => {
          const result = await client.callTool({ name, arguments: name === 'start_shopping_session' ? args : { shoppingSession, ...args } }); assert.notEqual(result.isError, true);
          return JSON.parse((result.content as { text: string }[])[0]!.text);
        };
        shoppingSession = (await tool('start_shopping_session', {})).shoppingSession;
        const mutate = async (args: Record<string, unknown>) => {
          const intent = await tool('prepare_mutation', args); return (await tool('execute_mutation', { id: intent.id })).outcome;
        };
        const cart = (await mutate({ type: 'create_cart', items: [{ variantId: variant.id, quantity: 1 }] })).cart;
        assert.equal((await call('GET', `/carts/${cart.id}`)).status, 403);
        assert.equal((await client.callTool({ name: 'get_cart', arguments: { id: cartId } })).isError, true);
        const discounted = (await mutate({ type: 'set_vouchers', cartId: cart.id, expectedRevision: cart.revision, codes: ['SAVE10','SALE10'] })).cart;
        assert.equal(discounted.total, 135000); assert.equal(discounted.vouchers.find((row: any) => row.code === 'SALE10').status, 'rejected');
        const checkout = (await mutate({ type: 'create_checkout', cartId: cart.id, expectedRevision: discounted.revision })).checkout;
        const url = new URL(checkout.continueUrl); const begin = await retailer.inject({ url: url.pathname + url.search });
        const login = await retailer.inject({ method: 'POST', url: '/checkout/continue', headers: { cookie: String(begin.headers['set-cookie']).split(';')[0]! },
          payload: { token: url.searchParams.get('token'), csrf: /name="csrf" value="([^"]+)"/.exec(begin.body)![1], buyer: subject, secret } });
        const cookie = String(login.headers['set-cookie']).split(';')[0]!;
        const review = await reviewWithRecipient(retailer,checkout.id,cookie);
        assert.equal((await retailer.inject({ method: 'POST', url: `/checkout/${checkout.id}/confirm`, headers: { cookie },
          payload: { csrf: /name="csrf" value="([^"]+)"/.exec(review.body)![1] } })).statusCode, 303);
        const mcp = await tool('get_checkout', { id: checkout.id }); const ucp = (await call('GET', `/checkout-sessions/${checkoutId}`)).body;
        assert.notEqual(mcp.checkout.id, ucp.id); assert.notEqual(mcp.order.id, ucp.order.id);
        assert.equal(mcp.checkout.total, ucp.totals.at(-1).amount); assert.equal(mcp.checkout.status, ucp.status);
        assert.equal(mcp.order.status, 'placed');
      } finally { await client.close(); await mcpApi.close(); }
    });
    await t.test('client and middleware restart after wire-response loss recover one committed effect', async () => {
      const before = (await retailerDb.query('SELECT count(*)::int AS n FROM carts')).rows[0].n;
      let drop = true;
      proxy = createServer(async (request, response) => {
        const chunks: Buffer[] = []; for await (const chunk of request) chunks.push(Buffer.from(chunk));
        const upstream = await new Promise<{ status: number; bytes: Buffer }>((resolve, reject) => {
          const req = httpRequest(`${localOrigin}${request.url}`, { method: request.method, headers: { ...headers(), 'content-type': 'application/json',
            'idempotency-key': String(request.headers['idempotency-key']) } }, res => {
            const bytes: Buffer[] = []; res.on('data', chunk => bytes.push(chunk));
            res.on('end', () => resolve({ status: res.statusCode!, bytes: Buffer.concat(bytes) })); res.on('error', reject);
          });
          req.on('error', reject); req.end(Buffer.concat(chunks));
        });
        if (drop) { drop = false; response.destroy(); return; }
        response.writeHead(upstream.status, { 'content-type': 'application/json' }); response.end(upstream.bytes);
      });
      await new Promise<void>(resolve => proxy!.listen(0, '127.0.0.1', resolve));
      const address = proxy.address(); assert(address && typeof address !== 'string');
      const proxyOrigin = `http://127.0.0.1:${address.port}`;
      const key = randomUUID(); const entry = journal.prepare({ owner: 'ucp-buyer:ucp', key, endpoint: `${origin}/ucp`, method: 'POST', path: '/carts', body: { line_items: lines() } });
      const transport: Parameters<typeof dispatchCommerce>[4] = async (url, method, sentHeaders, body) => {
        const res = await fetch(`${proxyOrigin}${new URL(url).pathname}`, { method, headers: { ...sentHeaders, 'content-type': 'application/json' }, body: JSON.stringify(body) });
        return { status: res.status, body: await res.json() };
      };
      await assert.rejects(dispatchCommerce(journal, entry, platformUrl, 'ucp', transport));
      journal.close(); journal = new CommerceJournal(path.join(directory, 'journal.sqlite'));
      await api!.close(); await pool.end(); pool = database(pg.databaseUrl); api = makeApi();
      await api.listen({ host: '127.0.0.1', port: Number(new URL(localOrigin).port) });
      const recovered = await dispatchCommerce(journal, journal.get(entry.owner, key)!, platformUrl, 'ucp', transport);
      assert.equal(recovered.status, 201, JSON.stringify(recovered));
      const count = await scoped(pool, scope, db => db.query('SELECT count(*)::int AS n FROM ucp_requests WHERE key=$1', [key]));
      assert.equal(count.rows[0].n, 1);
      assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM carts')).rows[0].n, before + 1);
      const cartOutcome = await call('POST', `/carts/${recovered.body.id}/cancel`, {}); assert.equal(cartOutcome.status, 200);
    });
    await t.test('retailer price and stock changes are surfaced; cancellation and expiry are authoritative', async () => {
      const changed = retailerItems.map(item => ({ ...item, gia_ban: '180000' }));
      await seedRetailer(retailerDb, changed, 2);
      const cart = await call('POST', '/carts', { line_items: lines() }); assert.equal(cart.body.totals.at(-1).amount, 180000);
      await seedRetailer(retailerDb, changed.map(item => ({ ...item, ton_kho: 'tam_het' as const })), 3);
      const rejected = await call('PUT', `/carts/${cart.body.id}`, { line_items: lines() });
      assert.equal(rejected.body.messages[0].code, 'out_of_stock'); assert.equal(rejected.body.totals.at(-1).amount, 180000);
      assert.equal((await call('POST', '/checkout-sessions', { cart_id: cart.body.id, line_items: lines() })).status, 409);
      await call('POST', `/carts/${cart.body.id}/cancel`, {});
      await seedRetailer(retailerDb, retailerItems, 4);
      const direct = await call('POST', '/checkout-sessions', { line_items: lines(), discounts: { codes: ['SAVE10'] } });
      assert.equal(direct.status, 201, JSON.stringify(direct)); assert.equal(direct.body.totals.at(-1).amount, 135000);
      assert.equal((await call('POST', `/checkout-sessions/${direct.body.id}/cancel`, {})).body.status, 'canceled');
      const canceledCart = (await retailerDb.query('SELECT cart_id FROM checkouts WHERE id=$1', [direct.body.id])).rows[0].cart_id;
      assert.equal((await call('POST', '/checkout-sessions', { cart_id: canceledCart, line_items: [] })).status, 409);
      const expired = await call('POST', '/checkout-sessions', { line_items: lines() }); assert.equal(expired.status, 201);
      await retailerDb.query("UPDATE checkouts SET continuation_expires_at=now()-interval '1 minute' WHERE id=$1", [expired.body.id]);
      const result = await call('POST', `/checkout-sessions/${expired.body.id}/complete`, { payment: {} });
      assert.equal(result.body.status, 'incomplete'); assert.equal(result.body.order, undefined);
      const expiredCart = (await retailerDb.query('SELECT cart_id FROM checkouts WHERE id=$1', [expired.body.id])).rows[0].cart_id;
      assert.equal((await call('POST', '/checkout-sessions', { cart_id: expiredCart, line_items: [] })).status, 409);
    });
    await t.test('revoked grants reject cached responses and cannot be auto-provisioned active again', async () => {
      const owner = { subject, client: 'ucp' };
      await setCommerceGrant(pool, scope, owner, 'revoked');
      assert.equal((await call('GET', `/checkout-sessions/${checkoutId}`)).status, 403);
      const old = await scoped(pool, scope, db => db.query('SELECT key,input,path,method FROM ucp_requests WHERE subject=$1 AND client_id=$2 LIMIT 1', [subject, 'ucp']));
      const row = old.rows[0];
      assert.equal((await call(row.method, row.path.replace('/ucp',''), row.input, row.key)).status, 403);
      assert.equal((await scoped(pool, scope, db => db.query('SELECT status FROM commerce_grants WHERE subject=$1 AND client_id=$2', [subject, 'ucp']))).rows[0].status, 'revoked');
    });
  } finally {
    if (proxy) await new Promise<void>(resolve => proxy!.close(() => resolve()));
    journal.close(); await api?.close(); await retailer.close(); await pool.end(); await retailerDb.end(); await pg.postgres.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
