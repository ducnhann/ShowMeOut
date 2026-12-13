import {prepareFixtureOperation as prepareOperation} from './fixtures/channels.ts';
import {approveFixtureMapping as approveMapping} from './fixtures/channels.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { localPostgres, availablePort } from '../scripts/local-postgres.ts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { database, scoped } from '../apps/api/db.ts';
import { apiServer, type RequestLogEntry } from '../apps/api/server.ts';
import { MCP_APP_URI } from '../apps/api/mcp-app.ts';
import { searchCatalog } from '../apps/api/catalog.ts';
import { defaultMapping, type Scope } from '../packages/contracts/catalog.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { seedBuyer } from '../apps/mock-retailer/hosted.ts';
import {reviewWithRecipient} from './fixtures/checkout-policy.ts';
import { retailerOperations } from '../apps/api/retailer.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { platformProfile } from '../apps/demo-client/ucp.ts';
import { businessProfile } from '../apps/api/ucp.ts';
import { demoClient } from '../apps/demo-client/main.ts';
import { CommerceJournal } from '../apps/demo-client/journal.ts';
import { guestToken, guestOwner, admitShopping, issueGuestSession, ucpGuestClient } from '../apps/api/guest-shopping.ts';
import { executeOperation, setCommerceGrant } from '../apps/api/operations.ts';
import { setCommerceControl } from '../apps/api/commerce-controls.ts';
import { admitHosted } from '../apps/mock-retailer/admission.ts';
import { AppError } from '../packages/contracts/errors.ts';

const field = (html: string, name: string) => html.match(new RegExp(`name="${name}" value="([^"]+)"`))![1]!;
const cookie = (value: unknown) => String(Array.isArray(value) ? value[0] : value).split(';')[0]!;

test('guest UCP and MCP shopping, browser recovery, late retailer identity and admission', { timeout: 120000 }, async t => {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' }; const retailerToken = randomUUID();
  const platformUrl = 'https://platform.example/.well-known/ucp'; const client = ucpGuestClient(platformUrl);
  const retailer = retailerServer(retailerDb, retailerToken, { hostedOrigin: 'https://retailer.example' });
  const directory = await mkdtemp(path.join(tmpdir(), 'guest-shopping-'));
  const apps: ReturnType<typeof apiServer>[] = []; let browser: Awaited<ReturnType<typeof demoClient>> | undefined;
  try {
    await seedRetailer(retailerDb);
    const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const mapping = await approveMapping(pool, scope, defaultMapping, 'guest-test');
    await enqueueImport(pool, scope, mapping); await runImportJob(pool, scope, retailerOrigin, retailerToken, true);
    const variant = (await searchCatalog(pool, scope, 'tee'))[0]!;
    const remote = retailerOperations(retailerOrigin, retailerToken, true); let lose = false;
    const commerce = { ...remote, execute: async (operation: Parameters<typeof remote.execute>[0]) => {
      const result = await remote.execute(operation); if (lose) { lose = false; throw new Error('lost_after_commit'); } return result;
    } };
    const make = () => {
      const app = apiServer(pool, { origin: 'https://business.example', issuer: 'https://identity.example/', scope, guestShopping: true,
        authenticate: async () => { throw new AppError('unauthorized', 401); },
        ucp: { platformProfileUrl: platformUrl, platformProfile: platformProfile(true) },
        ucpCommerce: { retailer: commerce, clients: [] } }); apps.push(app); return app;
    };
    let api = make(); const second = make(); const proof = guestToken(); const other = guestToken();
    const headers = (token = proof, key: string = randomUUID()) => ({ host: 'business.example', 'content-type': 'application/json', 'ucp-agent': `profile="${platformUrl}"`,
      'x-shopping-session': token, 'request-id': randomUUID(), 'idempotency-key': key });
    const preconditions = new Map<string,string>();
    const call = async (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown, token = proof, key: string = randomUUID()) => {
      const target = method !== 'GET' && (/^\/(carts|checkout-sessions)\//.test(url) ? url.replace(/\/(cancel|complete)$/, '') :
        (payload as {cart_id?:string})?.cart_id ? '/carts/'+(payload as {cart_id:string}).cart_id : undefined);
      if (target && !preconditions.has(key)) {
        const current = await api.inject({ url:'/ucp'+target, headers:headers(token) });
        if (current.headers.etag) preconditions.set(key,String(current.headers.etag));
      }
      return api.inject({ method, url: `/ucp${url}`, headers: {...headers(token,key),...(preconditions.has(key)?{'if-match':preconditions.get(key)}:{})}, ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }) });
    };
    const lines = (quantity = 1) => [{ item: { id: variant.id }, quantity }];
    let cartId = ''; let checkoutId = ''; let continuation = '';
    await t.test('bootstrap is idempotent and anonymous admin access remains denied', async () => {
      assert.equal((await call('POST', '/shopping-sessions', {})).statusCode, 200);
      assert.equal((await second.inject({ method: 'POST', url: '/ucp/shopping-sessions', headers: headers(), payload: {} })).statusCode, 200);
      assert.equal((await scoped(pool, scope, db => db.query('SELECT count(*)::int AS n FROM guest_sessions'))).rows[0].n, 1);
      assert.equal((await call('POST', '/shopping-sessions', {}, other)).statusCode, 200);
      const admin = await api.inject({ url: '/admin/imports', headers: { host: 'business.example' } });
      assert.equal(admin.statusCode, 401); assert(String(admin.headers['www-authenticate']).startsWith('Bearer '));
      assert.equal((await api.inject({ method: 'POST', url: '/ucp/carts', headers: { host: 'business.example' }, payload: {} })).statusCode, 401);
    });
    await t.test('anonymous cart, replay, foreign proof denial and lost result across API restart', async () => {
      const key = randomUUID(); lose = true;
      assert.equal((await call('POST', '/carts', { line_items: lines() }, proof, key)).statusCode, 503);
      await api.close(); api = make();
      const recovered = await call('POST', '/carts', { line_items: lines() }, proof, key);
      assert.equal(recovered.statusCode, 201, recovered.body); cartId = recovered.json().id;
      assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM carts')).rows[0].n, 1);
      assert.equal((await call('POST', '/carts', { line_items: lines(2) }, proof, key)).statusCode, 409);
      assert.equal((await call('GET', `/carts/${cartId}`, undefined, other)).statusCode, 403);
      assert.equal((await call('GET', `/carts/${cartId}`, undefined, guestToken())).statusCode, 401);
      const voucher = await call('PUT', `/carts/${cartId}`, { line_items: lines(), discounts: { codes: ['SAVE10', 'SALE10'] } });
      assert.equal(voucher.statusCode, 200); assert.equal(voucher.json().totals.at(-1).amount, 135000);
      assert.equal(voucher.json().messages[0].code, 'discount_code_not_applied');
      const conversionKey = randomUUID(); const conversion = { cart_id: cartId, line_items: [] };
      lose = true;
      assert.equal((await call('POST', '/checkout-sessions', conversion, proof, conversionKey)).statusCode, 503);
      assert.equal((await call('POST', '/checkout-sessions', conversion)).statusCode, 409);
      const checkout = await call('POST', '/checkout-sessions', conversion, proof, conversionKey);
      assert.equal(checkout.statusCode, 201, checkout.body); checkoutId = checkout.json().id; continuation = new URL(checkout.json().continue_url).search;
      assert.equal((await retailerDb.query('SELECT buyer_subject FROM checkouts WHERE id=$1', [checkoutId])).rows[0].buyer_subject, null);
      const reused = await call('POST', '/checkout-sessions', { cart_id: cartId, line_items: lines(20) });
      assert.equal(reused.statusCode, 201, reused.body); assert.equal(reused.json().id, checkoutId);
      assert.equal(reused.json().continue_url, checkout.json().continue_url);
      assert.equal(reused.json().expires_at, checkout.json().expires_at);
      const keys = [randomUUID(), randomUUID()];
      const raced = await Promise.all(keys.map(key => call('POST', '/checkout-sessions', conversion, proof, key)));
      for (let index = 0; index < raced.length; index++) {
        assert([201, 409].includes(raced[index]!.statusCode), raced[index]!.body);
        const result = raced[index]!.statusCode === 201 ? raced[index]! : await call('POST', '/checkout-sessions', conversion, proof, keys[index]);
        assert.equal(result.statusCode, 201, result.body); assert.equal(result.json().id, checkoutId);
      }
      assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM checkouts WHERE cart_id=$1', [cartId])).rows[0].n, 1);
    });
    await t.test('link previews do not redeem; invalid guest information/CSRF rejected, exactly one late-bound order', async () => {
      const preview = await retailer.inject({ url: `/checkout/continue${continuation}` });
      assert.equal(preview.statusCode, 200); assert(preview.body.includes('action="/checkout/guest"'));
      // Browsers send `Origin: null` on same-origin form posts under no-referrer, which the origin check would reject.
      assert.equal(preview.headers['referrer-policy'], 'same-origin');
      assert.equal((await retailerDb.query('SELECT continuation_redeemed_at FROM checkouts WHERE id=$1', [checkoutId])).rows[0].continuation_redeemed_at, null);
      const form = { token: field(preview.body, 'token'), csrf: field(preview.body, 'csrf'), name: 'Synthetic Buyer', phone: '0901234567', address: 'Synthetic test address' };
      const hostHeaders = { cookie: cookie(preview.headers['set-cookie']), origin: 'https://retailer.example' };
      assert.equal((await retailer.inject({ method: 'POST', url: '/checkout/guest', headers: hostHeaders, payload: { ...form, phone: 'wrong' } })).statusCode, 400);
      assert.equal((await retailer.inject({ method: 'POST', url: '/checkout/guest', payload: form })).statusCode, 403);
      assert.equal((await retailer.inject({ method: 'POST', url: '/checkout/guest', headers: { ...hostHeaders, origin: 'null' }, payload: form })).statusCode, 403);
      const bound = await retailer.inject({ method: 'POST', url: '/checkout/guest', headers: hostHeaders, payload: form });
      assert.equal(bound.statusCode, 303, bound.body);
      assert.equal((await retailer.inject({ method: 'POST', url: '/checkout/guest', headers: hostHeaders, payload: form })).statusCode, 403);
      const buyerHeaders = { cookie: cookie(bound.headers['set-cookie']), origin: 'https://retailer.example' };
      const review = await retailer.inject({ url: `/checkout/${checkoutId}`, headers: buyerHeaders }); assert.equal(review.statusCode, 200);
      assert(review.body.includes('No payment is collected or processed'));
      const confirmations = await Promise.all([1, 2].map(() => retailer.inject({ method: 'POST', url: `/checkout/${checkoutId}/confirm`, headers: buyerHeaders, payload: { csrf: field(review.body, 'csrf') } })));
      assert(confirmations.every(result => result.statusCode === 303)); assert.equal(confirmations[0]!.headers.location, confirmations[1]!.headers.location);
      assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM orders')).rows[0].n, 1);
      const minimal = await call('GET', `/checkout-sessions/${checkoutId}`);
      assert.equal(minimal.json().status, 'completed'); assert(minimal.json().order.id);
      assert(minimal.json().messages.some((message: { code: string }) => message.code === 'order_placed_unpaid'));
      for (const sensitive of ['Synthetic Buyer', '0901234567', 'Synthetic test address', 'retailer-guest:']) assert(!minimal.body.includes(sensitive));
    });
    await t.test('browser cookie and journal survive restart and retained-cookie backup restoration', async () => {
      const journalPath = path.join(directory, 'browser.sqlite'); let drop = false;
      const options = { origin: 'https://platform.example', businessProfileUrl: 'https://business.example/.well-known/ucp', guestShopping: true, journalPath,
        remote: { loadProfile: async () => businessProfile('https://business.example', true), transport: async (address: string, method: 'GET' | 'POST' | 'PUT', extra: Record<string, string> = {}, payload?: unknown) => {
          const result = await api.inject({ method, url: new URL(address).pathname, headers: { host: 'business.example', 'content-type': 'application/json', ...extra }, ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }) });
          if (drop && new URL(address).pathname === '/ucp/carts') { drop = false; throw new Error('network_lost'); }
          return { status: result.statusCode, body: result.json(), ...(result.headers.etag ? {etag:String(result.headers.etag)} : {}) };
        } } };
      browser = await demoClient(options);
      const landing = await browser.inject({ url: '/', headers: { host: 'platform.example' } });
      const browserCookie = cookie(landing.headers['set-cookie']); assert(browserCookie.startsWith('__Host-smo_guest='));
      assert(!landing.body.includes('/login')); assert(String(landing.headers['set-cookie']).includes('Secure; HttpOnly; SameSite=Lax'));
      const browserHeaders = { host: 'platform.example', cookie: browserCookie, origin: 'https://platform.example' };
      const product = await browser.inject({ url: `/product/${variant.id}`, headers: browserHeaders }); assert.equal(product.statusCode, 200, product.body);
      const key = field(product.body, 'key'); const csrf = field(product.body, 'csrf'); drop = true;
      const submitted = await browser.inject({ method: 'POST', url: '/commerce/action', headers: browserHeaders,
        payload: { csrf, key, action: 'create', [`quantity_${variant.id}`]: '1' } }); assert.equal(submitted.statusCode, 502);
      const pending = await browser.inject({ url: '/shopping', headers: browserHeaders }); assert(pending.body.includes('Recover original request'));
      await browser.close(); browser = undefined;
      const journal = new CommerceJournal(journalPath); journal.backupRequests(path.join(directory, 'backup.sqlite'));
      assert(!JSON.stringify(journal.db.prepare('SELECT * FROM guests').all()).includes(browserCookie.split('=')[1]!)); journal.close();
      browser = await demoClient({ ...options, journalPath: path.join(directory, 'backup.sqlite') });
      const recovered = await browser.inject({ method: 'POST', url: '/commerce/recover', headers: browserHeaders, payload: { csrf, key } });
      assert.equal(recovered.statusCode, 302, recovered.body);
      const after = await browser.inject({ url: '/shopping', headers: browserHeaders }); assert(!after.body.includes('Recover original request')); assert(after.body.includes('Read current cart'));
      assert.equal((await retailerDb.query('SELECT count(*)::int AS n FROM carts')).rows[0].n, 2);
      const missing = await browser.inject({ method: 'POST', url: '/commerce/action', headers: { host: 'platform.example', origin: 'https://platform.example' }, payload: { csrf, key, action: 'create' } }); assert.equal(missing.statusCode, 401);
    });
    await t.test('official MCP client shops without login, isolates ownership, recovers and binds a retailer account late', async () => {
      const port = await availablePort(); const origin = `http://127.0.0.1:${port}`;
      const logged: RequestLogEntry[] = [];
      const mcp = apiServer(pool, { origin, issuer: 'https://identity.example/', scope, guestShopping: true,
        authenticate: async () => { throw new AppError('unauthorized', 401); }, commerce: { retailer: commerce }, requestLog: entry => { logged.push(entry); } });
      apps.push(mcp); await mcp.listen({ host: '127.0.0.1', port });
      const agent = new Client({ name: 'guest-acceptance', version: '1' });
      try {
        await agent.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)));
        const listed = (await agent.listTools()).tools; const tools = listed.map(tool => tool.name);
        assert(tools.includes('start_shopping_session')); assert(tools.includes('prepare_mutation'));
        // MCP Apps: the display tools point at one ui:// view; session and preparation tools stay view-less.
        const withView = ['search_products', 'get_product', 'execute_mutation', 'recover_mutation', 'get_active_cart', 'get_cart', 'get_checkout'];
        for (const name of withView) assert.equal((listed.find(tool => tool.name === name)?._meta?.ui as { resourceUri?: string } | undefined)?.resourceUri, MCP_APP_URI, name);
        for (const name of ['start_shopping_session', 'prepare_mutation', 'get_operation', 'recent_operations']) assert(!listed.find(tool => tool.name === name)?._meta?.ui, name);
        // View tools declare their display output, so the client validates every structuredContent below against it.
        for (const name of withView) assert.equal(listed.find(tool => tool.name === name)?.outputSchema?.type, 'object', name);
        for (const tool of listed) assert(tool.title && tool.annotations, tool.name);
        const writes = listed.filter(tool => !tool.annotations?.readOnlyHint).map(tool => tool.name).sort();
        assert.deepEqual(writes, ['execute_mutation', 'prepare_mutation', 'start_shopping_session']);
        assert.equal(listed.find(tool => tool.name === 'execute_mutation')?.annotations?.destructiveHint, true);
        const view = (await agent.readResource({ uri: MCP_APP_URI })).contents[0]!;
        const viewHtml = 'text' in view ? view.text : '';
        assert.equal(view.mimeType, 'text/html;profile=mcp-app'); assert(viewHtml.includes('ui/initialize'));
        assert(!viewHtml.includes('http://') && !viewHtml.includes('https://'));
        // The CSP lists only https picture origins taken from the catalog; the view still has no connect domain.
        const csp = (view._meta?.ui as { csp?: { connectDomains?: string[]; resourceDomains?: string[] } } | undefined)?.csp;
        assert.deepEqual(csp?.connectDomains, []); assert(Array.isArray(csp?.resourceDomains));
        assert(csp!.resourceDomains!.every(origin => /^https:\/\/[^/]+$/.test(origin)));
        const run = async (name: string, args: Record<string, unknown> = {}) => {
          const result = await agent.callTool({ name, arguments: args });
          const content = result.content as { type: string; text: string }[];
          return { error: Boolean(result.isError), text: content[0]!.text, value: result.isError ? undefined : JSON.parse(content[0]!.text),
            structured: result.structuredContent as Record<string, any> | undefined };
        };
        const found = await run('search_products', { query: 'tee' }); assert(found.value.length);
        assert.equal(found.structured?.kind, 'products'); assert.equal(found.structured?.items.length, found.value.length);
        // The display copy carries a picture only when it is https, and never the retailer page link.
        assert((found.structured?.items as { imageUrl?: string }[]).every(item => item.imageUrl === undefined || item.imageUrl.startsWith('https://')));
        assert(!JSON.stringify(found.structured).includes('retailerUrl'));
        const issued = (await run('start_shopping_session')).value; const shoppingSession = issued.shoppingSession;
        assert.equal(shoppingSession.length, 43);
        assert.equal((await run('start_shopping_session')).structured, undefined);
        const operationId = randomUUID(); const mutation = { shoppingSession, operationId, type: 'create_cart', items: [{ variantId: variant.id, quantity: 2 }] };
        const prepared = (await run('prepare_mutation', mutation)).value; assert.equal(prepared.id, operationId);
        assert.equal((await run('prepare_mutation', { ...mutation, items: [{ variantId: variant.id, quantity: 1 }] })).text, 'operation_payload_conflict');
        const missingProof = await run('execute_mutation', { id: operationId });
        assert(missingProof.error); assert(missingProof.text.includes('shoppingSession'));
        lose = true; const lost = (await run('execute_mutation', { shoppingSession, id: operationId })).value; assert.equal(lost.state, 'unknown_outcome');
        const recoveredCall = await run('recover_mutation', { shoppingSession, id: operationId }); const recovered = recoveredCall.value;
        assert.equal(recovered.state, 'succeeded'); const cart = recovered.outcome.cart;
        assert.equal(recoveredCall.structured?.kind, 'cart'); assert.equal(recoveredCall.structured?.cart.id, cart.id);
        assert.equal(recoveredCall.structured?.cart.total, cart.total);
        // Cart lines carry the canonical catalog id so the view can send replace_cart without a model round trip.
        assert.equal(recoveredCall.structured?.cart.items[0].catalogId, variant.id);
        assert.equal((await run('prepare_mutation', mutation)).value.id, operationId);
        assert.equal((await run('execute_mutation', { shoppingSession, id: operationId })).value.outcome.cart.id, cart.id);
        const foreign = (await run('start_shopping_session')).value.shoppingSession;
        assert.equal((await run('get_cart', { shoppingSession: foreign, id: cart.id })).text, 'ownership_denied');
        assert.equal((await run('get_cart', { shoppingSession: proof, id: cart.id })).text, 'shopping_session_required');
        assert.equal((await call('GET', `/carts/${cart.id}`, undefined, shoppingSession)).statusCode, 401);
        const checkoutOp = (await run('prepare_mutation', { shoppingSession, operationId: randomUUID(), type: 'create_checkout', cartId: cart.id, expectedRevision: cart.revision })).value;
        const checkout = (await run('execute_mutation', { shoppingSession, id: checkoutOp.id })).value.outcome.checkout;
        const secret = randomUUID(); await seedBuyer(retailerDb, 'separate-retailer-account', secret);
        const page = await retailer.inject({ url: new URL(checkout.continueUrl).pathname + new URL(checkout.continueUrl).search });
        const bound = await retailer.inject({ method: 'POST', url: '/checkout/continue', headers: { cookie: cookie(page.headers['set-cookie']), origin: 'https://retailer.example' },
          payload: { token: field(page.body, 'token'), csrf: field(page.body, 'csrf'), buyer: 'separate-retailer-account', secret } });
        assert.equal(bound.statusCode, 303, bound.body);
        const buyerHeaders = { cookie: cookie(bound.headers['set-cookie']), origin: 'https://retailer.example' };
        const review = await reviewWithRecipient(retailer,checkout.id,buyerHeaders.cookie);
        const placed = await retailer.inject({ method: 'POST', url: `/checkout/${checkout.id}/confirm`, headers: buyerHeaders, payload: { csrf: field(review.body, 'csrf') } });
        assert.equal(placed.statusCode, 303);
        const finished = await run('get_checkout', { shoppingSession, id: checkout.id }); const outcome = finished.value;
        assert.equal(outcome.checkout.status, 'completed'); assert.equal(outcome.order.total, 300000);
        assert(!JSON.stringify(outcome).includes('separate-retailer-account'));
        assert.equal(finished.structured?.kind, 'checkout'); assert.equal(finished.structured?.checkout.status, 'completed');
        assert.equal(finished.structured?.order.id, outcome.order.id);
        // The display copy never carries the guest proof or the retailer-side buyer credentials.
        for (const structured of [found.structured, recoveredCall.structured, finished.structured]) {
          const text = JSON.stringify(structured); assert(!text.includes(shoppingSession)); assert(!text.includes('separate-retailer-account')); assert(!text.includes(secret));
        }
        assert((await run('recent_operations', { shoppingSession })).value.length >= 2);
        // The log names each tool call and its error code, never arguments, proofs, continuation URLs or buyer data.
        const calls = logged.flatMap(entry => (entry.rpc ?? []).map(rpc => rpc.tool)).filter(Boolean);
        for (const name of ['search_products', 'start_shopping_session', 'prepare_mutation', 'execute_mutation', 'recover_mutation', 'get_cart', 'get_checkout']) assert(calls.includes(name), name);
        assert(logged.some(entry => entry.rpc?.[0]?.tool === 'get_cart' && entry.toolErrors?.includes('ownership_denied')));
        assert(logged.some(entry => entry.toolErrors?.includes('operation_payload_conflict')));
        assert(logged.every(entry => entry.route === '/mcp' && entry.status < 500));
        const logText = JSON.stringify(logged);
        for (const hidden of [shoppingSession, foreign, checkout.continueUrl, new URL(checkout.continueUrl).search, 'separate-retailer-account', secret, variant.id]) assert(!logText.includes(hidden));
      } finally { await agent.close(); }
    });
    await t.test('guest shutdown switches and revocation apply even to cached responses', async () => {
      const issued = await issueGuestSession(pool, scope, client, 'control-test-ip');
      const owner = await guestOwner(pool, scope, client, issued.shoppingSession); const key = randomUUID();
      await setCommerceControl(pool, scope, { capability: 'cart', writesEnabled: false }, 'guest-test-operator');
      assert.equal((await call('POST', '/carts', { line_items: lines() }, issued.shoppingSession, key)).statusCode, 503);
      await setCommerceControl(pool, scope, { capability: 'cart', writesEnabled: true }, 'guest-test-operator');
      const created = await call('POST', '/carts', { line_items: lines() }, issued.shoppingSession, key);
      assert.equal(created.statusCode, 201, created.body);
      await setCommerceGrant(pool, scope, owner, 'revoked');
      assert.equal((await call('POST', '/carts', { line_items: lines() }, issued.shoppingSession, key)).statusCode, 403);
      assert.equal((await call('GET', `/carts/${created.json().id}`, undefined, issued.shoppingSession)).statusCode, 403);
      await issueGuestSession(pool, scope, client, 'control-test-ip', issued.shoppingSession);
      assert.equal((await call('POST', '/carts', { line_items: lines() }, issued.shoppingSession, key)).statusCode, 403);
    });
    await t.test('expired proof fails in the shared core and expiry cannot mint a fresh owner', async () => {
      const owner = await guestOwner(pool, scope, client, other);
      await scoped(pool, scope, db => db.query("UPDATE guest_sessions SET expires_at=now()-interval '1 second' WHERE id=$1", [owner.subject.slice(6)]));
      await assert.rejects(prepareOperation(pool, scope, owner, { type: 'create_cart', items: [] }), /shopping_session_expired/);
      assert.equal((await call('POST', '/shopping-sessions', {}, other)).statusCode, 401);
    });
    await t.test('independent shared quotas reject before allocation, including spoofed forwarded IP', async () => {
      const before = (await scoped(pool, scope, db => db.query('SELECT count(*)::int AS n FROM guest_sessions'))).rows[0].n;
      await scoped(pool, scope, db => db.query(`INSERT INTO shopping_limits VALUES($1,$2,$3,date_trunc('minute',now()),10)
        ON CONFLICT(tenant_id,environment,key,window_start) DO UPDATE SET requests=10`, [scope.tenant, scope.environment, `mint:ip:${createHash('sha256').update('127.0.0.1').digest('hex')}`]));
      const refused = await second.inject({ method: 'POST', url: '/ucp/shopping-sessions', headers: { ...headers(guestToken()), 'x-forwarded-for': '8.8.8.8' }, payload: {} });
      assert.equal(refused.statusCode, 429); assert.equal(refused.headers['retry-after'], '60');
      assert.equal((await scoped(pool, scope, db => db.query('SELECT count(*)::int AS n FROM guest_sessions'))).rows[0].n, before);
      await scoped(pool, scope, db => db.query('UPDATE shopping_limits SET requests=300 WHERE key=$1', ['tenant:write']));
      await assert.rejects(admitShopping(pool, scope, 'different-ip', 'different-client', 'write'), /shopping_rate_limited/);
      const owner = await guestOwner(pool, scope, client, proof);
      const prepared = await prepareOperation(pool, scope, owner, { type: 'create_cart', items: [] });
      // Saturate shared dispatch leases: no retailer effect and operation stays prepared.
      await scoped(pool, scope, async db => {
        for (let i = 0; i < 12; i++) await db.query(`INSERT INTO operation_intents(tenant_id,environment,subject,client_id,slot,kind,request_hash,input,state,lease_until)
          VALUES($1,$2,$3,$4,$5,'create_cart','test','{}','executing',now()+interval '1 minute')`, [scope.tenant, scope.environment, owner.subject, client, `capacity-${i}`]);
      });
      await assert.rejects(executeOperation(pool, scope, owner, prepared.id, commerce), /retailer_busy/);
      assert.equal((await scoped(pool, scope, db => db.query('SELECT state FROM operation_intents WHERE id=$1', [prepared.id]))).rows[0].state, 'prepared');
    });
    await t.test('hosted origin rejects floods before checkout work and still keeps secrets out of responses', async () => {
      let last;
      // The limiter counts per clock minute: a flood that straddles a minute boundary starts over, so it gets one more try.
      for (let attempt = 0; attempt < 2 && last?.statusCode !== 429; attempt++)
        for (let i = 0; i < 121; i++) last = await retailer.inject({ url: `/checkout/continue?token=${guestToken()}` });
      assert.equal(last!.statusCode, 429); assert.equal(last!.headers['retry-after'], '60');
      assert(!last!.body.includes('token='));
      await assert.rejects(admitHosted(retailerDb, '127.0.0.1', 'GET'), /shopping_rate_limited/);
      // All hosted instances share the retailer database budget; changing IP cannot reset its global budget.
      await retailerDb.query("UPDATE hosted_limits SET requests=1200 WHERE key='global'");
      await assert.rejects(admitHosted(retailerDb, 'new-ip', 'GET'), /shopping_rate_limited/);
    });
    await t.test('session, ledger and limiter row caps reject growth without deleting uncertain history; RLS isolates scopes', async () => {
      await scoped(pool, scope, async db => {
        await db.query(`INSERT INTO guest_sessions(tenant_id,environment,token_hash,client_id)
          SELECT $1,$2,'cap-session-'||g,'capacity' FROM generate_series(1,10000) g`, [scope.tenant, scope.environment]);
      });
      await assert.rejects(issueGuestSession(pool, scope, 'capacity-client', 'capacity-ip'), /shopping_capacity_reached/);
      const empty = await scoped(pool, { tenant: randomUUID(), environment: 'test' }, db => db.query('SELECT count(*)::int AS n FROM guest_sessions'));
      assert.equal(empty.rows[0].n, 0);
      const owner = await guestOwner(pool, scope, client, proof);
      await scoped(pool, scope, db => db.query(`INSERT INTO operation_intents(tenant_id,environment,subject,client_id,slot,kind,request_hash,input,state)
        SELECT $1,$2,$3,$4,'cap-history-'||g,'create_cart','retained','{}','failed_confirmed' FROM generate_series(1,50000) g`, [scope.tenant, scope.environment, owner.subject, client]));
      await assert.rejects(prepareOperation(pool, scope, owner, { type: 'create_cart', items: [] }, randomUUID()), /shopping_capacity_reached/);
      assert.equal((await scoped(pool, scope, db => db.query("SELECT count(*)::int AS n FROM operation_intents WHERE state='executing'"))).rows[0].n, 12);
      await scoped(pool, scope, db => db.query(`INSERT INTO shopping_limits SELECT $1,$2,'cap-bucket-'||g,date_trunc('minute',now()),1 FROM generate_series(1,4096) g`, [scope.tenant, scope.environment]));
      const before = (await scoped(pool, scope, db => db.query('SELECT count(*)::int AS n FROM shopping_limits'))).rows[0].n;
      await assert.rejects(admitShopping(pool, scope, 'new-cap-ip', 'new-cap-client', 'request'), /shopping_rate_limited/);
      assert.equal((await scoped(pool, scope, db => db.query('SELECT count(*)::int AS n FROM shopping_limits'))).rows[0].n, before);
    });
  } finally {
    await browser?.close(); for (const app of apps) await app.close();
    await retailer.close(); await pool.end(); await retailerDb.end(); await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); await rm(directory, { recursive: true, force: true });
  }
});
