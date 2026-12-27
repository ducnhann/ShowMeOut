import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { apiServer } from '../apps/api/server.ts';
import { ADMIN_ROUTES } from '../apps/api/admin-gate.ts';
import { scoped } from '../apps/api/db.ts';
import { portalFixture } from './fixtures/retailer-portal.ts';

test('every admin route the API registers has an entry in the access table, so a new route cannot open by default', async () => {
  const pool = { connect: async () => { throw new Error('database unavailable'); } } as unknown as Pool;
  const app = apiServer(pool, { origin: 'https://showmeout.example', issuer: 'https://identity.example/',
    scope: { tenant: '00000000-0000-4000-8000-000000000001', environment: 'test' }, authenticate: async () => { throw new Error('unused'); } });
  await app.ready();
  const registered = app.printRoutes({ commonPrefix: false }).split('\n').map(line => /── (\/admin\S*) \(([^)]+)\)/.exec(line)).filter(match => match !== null)
    .flatMap(match => match![2]!.split(', ').filter(method => method !== 'HEAD').map(method => method + ' ' + match![1]));
  assert(registered.length > 20, registered.join('\n'));
  assert.deepEqual(registered.filter(route => !ADMIN_ROUTES[route]), []);
  await app.close();
});

test('two shops on one platform: each operator sees and changes only their own shop, and the super admin no retailer setting', { timeout: 240000 }, async () => {
  const f = await portalFixture('https://operator.example', 'https://retailer.example', { superAdminSubjects: ['operator'] });
  try {
    const tokens = { a: await f.issueFor('owner-a'), b: await f.issueFor('owner-b'), staff: await f.issueFor('staff-a'), boss: f.token };
    const api = async (token: string, route: string, method = 'GET', body?: unknown) => {
      const response = await fetch(new URL(route, f.apiOrigin), { method, headers: { authorization: 'Bearer ' + token, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: response.status, body: await response.json() as any };
    };
    const register = (token: string, code: string, name: string) => api(token, '/admin/access/request', 'POST',
      { shopCode: code, shopName: name, contactName: 'Owner ' + code, email: code + '@shop.example', phone: '0901 234 567', acceptTerms: true });
    assert.equal((await register(tokens.a, 'shop-a', 'Shop A')).status, 200);
    assert.equal((await register(tokens.b, 'shop-b', 'Shop B')).status, 200);
    // Joining needs an active shop.
    assert.equal((await api(tokens.staff, '/admin/access/request', 'POST', { joinShop: 'shop-a', contactName: 'Staff A', email: 'staff@shop.example' })).body.error, 'shop_not_active');
    for (const code of ['shop-a', 'shop-b']) assert.equal((await api(tokens.boss, '/admin/platform/shops', 'PUT', { sellerId: code, state: 'active' })).status, 200);
    assert.equal((await api(tokens.staff, '/admin/access/request', 'POST', { joinShop: 'shop-a', contactName: 'Staff A', email: 'staff@shop.example' })).status, 200);

    // Orders of three shops, one of them the feed's own.
    await scoped(f.pool, f.scope, async db => {
      for (const [seller, amount] of [['shop-a', 100000], ['shop-b', 200000], ['smo-official', 300000]] as const)
        await db.query(`INSERT INTO retailer_order_summaries(tenant_id,environment,order_id,status,currency,amount,placed_at,channel,seller_id,seller_name)
          VALUES($1,$2,$3,'placed','VND',$4,now(),'claude',$5,$5)`, [f.scope.tenant, f.scope.environment, randomUUID(), amount, seller]);
    });

    // Staff: shop A's owner sees and approves A's staff only; B's owner and the staff member themselves are refused.
    const staffOfA = (await api(tokens.a, '/admin/operators')).body.operators as { subject: string }[];
    assert.deepEqual(staffOfA.map(row => row.subject).sort(), ['owner-a', 'staff-a']);
    assert.equal((await api(tokens.b, '/admin/operators', 'PUT', { subject: 'staff-a', state: 'approved' })).body.error, 'operator_not_found');
    assert.equal((await api(tokens.a, '/admin/operators', 'PUT', { subject: 'staff-a', state: 'approved', role: 'super_admin' })).body.error, 'shop_cannot_set_role');
    assert.equal((await api(tokens.a, '/admin/operators', 'PUT', { subject: 'owner-b', state: 'revoked' })).body.error, 'operator_not_found');
    assert.equal((await api(tokens.a, '/admin/operators', 'PUT', { subject: 'staff-a', state: 'approved' })).status, 200);
    assert.equal((await api(tokens.staff, '/admin/operators')).body.error, 'shop_owner_required');
    assert.deepEqual(((await api(tokens.b, '/admin/operators/history')).body.history as { subject: string }[]).map(row => row.subject).filter(subject => subject !== 'owner-b'), []);

    // Orders and sales: only the shop's own, whatever seller filter it sends.
    for (const [token, seller, amount] of [[tokens.a, 'shop-a', 100000], [tokens.staff, 'shop-a', 100000], [tokens.b, 'shop-b', 200000]] as const) {
      const orders = (await api(token, '/admin/orders?days=7&seller=smo-official')).body;
      assert.deepEqual(orders.orders.map((order: { seller_id: string }) => order.seller_id), [seller]);
      assert.deepEqual(orders.sellers.map((entry: { id: string }) => entry.id), [seller]);
      assert.deepEqual([orders.failedCheckouts, orders.uncertain], [[], []]);
      const sales = (await api(token, '/admin/sales?days=7')).body;
      assert.deepEqual({ count: sales.orderCount, amount: sales.orderAmountMinor, sellers: sales.bySeller.map((entry: { sellerId: string }) => entry.sellerId) },
        { count: 1, amount, sellers: [seller] });
    }
    // The super admin runs the platform: no order, sale or store policy is theirs to read.
    for (const route of ['/admin/orders?days=7', '/admin/sales?days=7', '/admin/cod-orders', '/admin/store-policies'])
      assert.equal((await api(tokens.boss, route)).body.error, 'admin_route_forbidden', route);

    // Store policies: a shop writes its own text, never the marketplace text other shops fall back to.
    const before = (await api(tokens.a, '/admin/store-policies')).body;
    assert.equal(before.own, false);
    const marketplace = (await api(tokens.b, '/admin/store-policies')).body.policies;
    const saved = await api(tokens.a, '/admin/store-policies', 'PUT', { expectedRevision: before.policies.revision, shipping: 'Shop A ships in 2 days', returns: 'Shop A returns', contact: 'a@shop.example', faq: [] });
    assert.equal(saved.status, 200, JSON.stringify(saved.body)); assert.equal(saved.body.own, true);
    assert.equal((await api(tokens.b, '/admin/store-policies')).body.policies.shipping, marketplace.shipping);
    assert.deepEqual((await api(tokens.b, '/admin/store-policies')).body.policies, marketplace);

    // Every setting shared by the shops is closed to a shop; its catalog reads are empty until it has a source.
    assert.deepEqual((await api(tokens.a, '/admin/source')).body, { state: 'not_configured', fields: [] });
    assert.deepEqual((await api(tokens.a, '/admin/mappings')).body, { mappings: [] });
    assert.deepEqual((await api(tokens.a, '/admin/imports')).body.imports, []);
    // A shop imports only its own mappings (shop catalog import is covered in shop-catalog.test.ts).
    assert.equal((await api(tokens.a, '/admin/imports', 'POST', { mappingId: randomUUID() })).body.error, 'mapping_not_found');
    for (const [method, route, body] of [['PUT', '/admin/channels', {}],
      ['GET', '/admin/channels', undefined], ['PUT', '/admin/checkout-policy', {}], ['GET', '/admin/commerce-controls', undefined], ['GET', '/admin/operations-summary', undefined],
      ['GET', '/admin/platform/sellers', undefined], ['PUT', '/admin/platform/shops', { sellerId: 'shop-b', state: 'active' }]] as const) {
      const refused = await api(tokens.a, route, method, body);
      assert.equal(refused.status, 403, method + ' ' + route); assert.equal(refused.body.error, 'shop_scope_forbidden', method + ' ' + route);
    }
    // The super admin reads the platform and the retailer, and changes no retailer setting except the AI channels.
    assert.equal((await api(tokens.boss, '/admin/channels', 'PUT', {})).body.error, 'invalid_input');
    for (const [method, route, body] of [['PUT', '/admin/store-policies', {}], ['POST', '/admin/imports', { mappingId: randomUUID() }], ['PUT', '/admin/checkout-policy', {}]] as const)
      assert.equal((await api(tokens.boss, route, method, body)).body.error, 'admin_route_forbidden', method + ' ' + route);
    assert.equal((await api(tokens.boss, '/admin/platform/shops')).status, 200);

  } finally { await f.close(); }
});

test('the portal gives a shop operator its own reduced workspace: no shared settings, no shared feed', async () => {
  const { retailerPortal } = await import('../apps/retailer-portal/server.ts');
  const { createHash, randomBytes } = await import('node:crypto');
  const path = await import('node:path');
  const seen: string[] = [];
  const shopStanding = { subject: 'owner-a', access: { subject: 'owner-a', email: 'a@shop.example', role: 'operator', state: 'approved', requestedAt: '2026-11-22T00:00:00.000Z',
    decidedAt: '2026-11-22T00:00:00.000Z', shopName: 'Shop A', sellerId: 'shop-a' } };
  const app = await retailerPortal({ origin: 'https://operator.example', middlewareOrigin: 'https://api.example', journalPath: path.resolve('.cache/r2', randomUUID() + '.sqlite'),
    login: { issuer: 'https://identity.example/', clientId: 'portal', clientSecret: 'secret-client', audience: 'api' },
    registerLogin: (app, journal) => { app.get('/login', async (_request, reply) => {
      const raw = randomBytes(32).toString('base64url');
      journal.db.prepare('INSERT INTO sessions(id,owner,access_token,csrf,expires,account) VALUES(?,?,?,?,?,?)').run(createHash('sha256').update(raw).digest('hex'), 'owner-a', 'tok', 'csrf-fixture', Date.now() + 60000, 'a');
      return reply.header('set-cookie', `__Host-smo_operator=${raw}; Path=/; Secure; HttpOnly; SameSite=Lax`).redirect('/');
    }); },
    remote: async endpoint => {
      seen.push(endpoint.pathname);
      if (endpoint.pathname === '/admin/access') return { status: 200, body: shopStanding };
      if(endpoint.pathname==='/admin/source-health')return {status:200,body:{kind:null,state:'not_configured',status:null,failedAttempts:0,overdue:false,alert:null,
        lastSuccessAt:null,lastObservedAt:null,lastErrorCode:null,nextRunAt:null,offers:{total:0,commercialFresh:0,commercialStale:0,descriptiveExpired:0}}};
      if(['/admin/sync-runs','/admin/readiness','/admin/catalog-source','/admin/catalog-feed','/admin/onboarding-requests','/admin/catalog-file','/admin/ingest-snapshots'].includes(endpoint.pathname))
        return {status:503,body:{error:'temporarily_unavailable'}};
      if (endpoint.pathname === '/admin/source') return { status: 200, body: { state: 'not_configured', fields: [] } };
      if (endpoint.pathname === '/admin/imports') return { status: 200, body: { catalog: null, imports: [], jobs: [], quarantine: [] } };
      if (endpoint.pathname === '/admin/mappings') return { status: 200, body: { mappings: [] } };
      if (endpoint.pathname === '/admin/sales') return { status: 200, body: { currency: 'VND', synthetic: true, days: 7, from: '2026-11-16T00:00:00.000Z', to: '2026-11-22T00:00:00.000Z', orderCount: 1,
        orderAmountMinor: 100000, pendingCount: 0, failedCheckoutCount: 0, byDay: [],
        byChannel: ['claude', 'web_agent', 'unknown'].map(channel => ({ channel, orderCount: 0, orderAmountMinor: 0 })), bySeller: [] } };
      if (endpoint.pathname === '/admin/store-policies') return { status: 200, body: { state: 'connected', own: false,
        policies: { revision: 3, shipping: 'Marketplace shipping', returns: 'Marketplace returns', contact: 'help@showmeout.example', faq: [] } } };
      return { status: 403, body: { error: 'shop_scope_forbidden' } };
    } });
  try {
    const cookie = String((await app.inject({ url: '/login', headers: { host: 'operator.example' } })).headers['set-cookie']).split(';')[0]!;
    const get = (url: string) => app.inject({ url, headers: { host: 'operator.example', cookie } });
    for (const route of ['/channels', '/checkout']) assert.equal((await get(route)).headers.location, '/', route);
    assert.equal((await get('/imports')).statusCode, 200, 'a shop reads its own import history');
    // Store policies: the shop sees the marketplace text, labelled as such, until it saves its own.
    const policies = await get('/policies');
    assert.equal(policies.statusCode, 200, policies.body); assert.match(policies.body, /Shop chưa có chính sách riêng/);
    const saved = await app.inject({ method: 'POST', url: '/actions/store-policies', headers: { host: 'operator.example', cookie, origin: 'https://operator.example', 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ csrf: 'csrf-fixture', expectedRevision: '3', shipping: 'Ships in 2 days', returns: '7 days', contact: 'a@shop.example' }).toString() });
    assert.equal(saved.headers.location, '/policies#store-policies', saved.body);
    const catalog = await get('/catalog');
    assert.equal(catalog.statusCode, 200, catalog.body);
    assert.match(catalog.body, /QUẢN TRỊ SHOP · shop-a/); assert.match(catalog.body, /Sản phẩm của bạn đang ở đâu/);
    assert.doesNotMatch(catalog.body, /Xem trước cách ghép cột|Kênh AI|href="\/checkout"/);
    assert.match(catalog.body, /<a href="\/access" >Nhân viên<\/a>/);
    const english=await app.inject({url:'/catalog?method=choose',headers:{host:'operator.example',cookie:cookie+'; __Host-portal-language=en; __Host-portal-theme=dark'}});
    assert.match(english.body,/Where do you keep your products/);
    assert.match(english.body,/color-scheme:dark/);
    assert.equal((await get('/catalog?method=unknown')).statusCode,400);
    const start=seen.length;
    const unavailable=await get('/catalog?method=feed');
    assert.match(unavailable.body,/role="alert">Chưa đọc được cấu hình/);
    assert.match(unavailable.body,/class="button" href="\/catalog\?method=feed"/);
    assert.doesNotMatch(unavailable.body,/action="\/actions\/feed-connect"/);
    assert(seen.slice(start).includes('/admin/catalog-feed'));
    assert(!seen.slice(start).some(path=>['/admin/source','/admin/ingestion-keys','/admin/catalog-file'].includes(path)));
    assert(!seen.includes('/admin/channels'), 'a shop page never asks for the shared channel settings');
    const overview = await get('/');
    assert.equal(overview.statusCode, 200, overview.body); assert.match(overview.body, /id="shop-catalog"/);
    // A shop operator sends only their own shop's forms.
    const refused = await app.inject({ method: 'POST', url: '/actions/channels', headers: { host: 'operator.example', cookie, origin: 'https://operator.example', 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ csrf: 'csrf-fixture', expectedRevision: '1' }).toString() });
    assert.equal(refused.statusCode, 403);
  } finally { await app.close(); }
});
