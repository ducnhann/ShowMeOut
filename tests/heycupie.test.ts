import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { localPostgres } from '../scripts/local-postgres.ts';
import { startShopDatabases } from '../scripts/shop-databases.ts';
import { registerHeycupie, shopsAt, siteReader } from '../scripts/heycupie-setup.ts';
import { database, scoped } from '../apps/api/db.ts';
import { apiServer } from '../apps/api/server.ts';
import { searchCatalog, importedOffers } from '../apps/api/catalog.ts';
import { registryResolver } from '../apps/api/catalog-sources.ts';
import { loadSecretsKey } from '../apps/api/source-secrets.ts';
import { retailerOperations, retailerStorePolicies } from '../apps/api/retailer.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { runSourceJob } from '../apps/worker/jobs.ts';
import { scheduleDue } from '../apps/worker/scheduler.ts';
import { heycupieSite } from '../apps/heycupie/server.ts';
import type { Mail } from '../apps/mock-retailer/mailer.ts';
import { heycupieMailer, sender } from '../apps/heycupie/mails.ts';
import { heycupieCode, heycupieShop } from '../packages/contracts/heycupie-shop.ts';
import { demoShops, type DemoShop } from '../packages/contracts/demo-shops.ts';
import { expandedRetailerItems } from '../packages/contracts/retailer-fixture.ts';
import { shopPage } from '../packages/contracts/readiness.ts';
import { websiteProof } from '../packages/contracts/shop-checkout.ts';
import type { Scope } from '../packages/contracts/catalog.ts';
import { setChannelPolicy } from '../apps/api/retailer-settings.ts';

const origin = 'https://heycupie.cv', password = 'mat-khau-thu-nghiem';
type Site = ReturnType<typeof heycupieSite>;
// A buyer's browser: it keeps cookies and sends forms from the page it is on.
function browser(site: Site, host = 'heycupie.cv') {
  const cookies = new Map<string, string>();
  const send = async (method: 'GET' | 'POST', url: string, form?: Record<string, string>, headers: Record<string, string> = {}) => {
    const reply = await site.inject({ method, url, headers: { host, cookie: [...cookies].map(([key, value]) => key + '=' + value).join('; '),
      ...(form ? { origin: 'https://' + host, 'content-type': 'application/x-www-form-urlencoded' } : {}), ...headers }, payload: form && new URLSearchParams(form).toString() });
    for (const { name, value } of reply.cookies) if (value) cookies.set(name, value); else cookies.delete(name);
    return reply;
  };
  return { get: (url: string, headers?: Record<string, string>) => send('GET', url, undefined, headers), post: (url: string, form: Record<string, string>, headers?: Record<string, string>) => send('POST', url, form, headers) };
}
const field = (page: string, name: string) => new RegExp(`name="${name}" value="([^"]*)"`).exec(page)![1]!;
const recipient = { name: 'Khách Thử', phone: '0901 234 567', email: 'khach@mail.example', address: '12 Đường Mẫu, Phường 1, Đà Lạt', note: '' };

test('a product link counts only when it leads to the shop\'s own website', () => {
  assert.equal(shopPage(origin + '/products/khan-len?color=kem', 'heycupie.cv'), origin + '/products/khan-len?color=kem&utm_source=showmeout');
  assert.equal(shopPage('https://www.heycupie.cv/p?utm_source=ads', 'heycupie.cv'), 'https://www.heycupie.cv/p?utm_source=showmeout');
  for (const [url, website] of [['http://heycupie.cv/p', 'heycupie.cv'], ['https://heycupie.cv.evil.example/p', 'heycupie.cv'], ['https://evilheycupie.cv/p', 'heycupie.cv'],
    ['https://user:pass@heycupie.cv/p', 'heycupie.cv'], ['javascript:alert(1)', 'heycupie.cv'], [undefined, 'heycupie.cv'], [origin + '/p', null]] as const) assert.equal(shopPage(url, website), undefined, String(url));
});

test('the renamed shop keeps its database, and a price changed on its website survives a restart', async t => {
  const pg = await localPostgres(); let again: Awaited<ReturnType<typeof startShopDatabases>> | undefined;
  t.after(async () => { await again?.close(); await pg.postgres.stop(); });
  assert(!demoShops.some(shop => shop.code === 'dalat-knit'));
  const before: DemoShop = { ...demoShops[0]!, code: 'dalat-knit', name: 'Da Lat Knitwear' };
  await (await startShopDatabases(pg.adminUrl, [before])).close();
  const shops = await startShopDatabases(pg.adminUrl, [heycupieShop(origin)]);
  const store = shops.stores.get(heycupieCode)!;
  assert.deepEqual((await store.query('SELECT revision::int AS r FROM snapshots ORDER BY 1')).rows, [{ r: 1 }, { r: 2 }]);
  assert.equal((await store.query("SELECT 1 FROM pg_database WHERE datname='showmeout_shop_dalat_knit'")).rowCount, 0);
  const site = heycupieSite(store, { origin, adminPassword: password }), shop = browser(site);
  assert.equal((await shop.get('/admin')).headers.location, '/admin/sign-in');
  await shop.post('/admin/sign-in', { password: 'sai' }); assert.equal((await shop.get('/admin')).statusCode, 303);
  await shop.post('/admin/sign-in', { password }); assert.equal((await shop.get('/admin')).statusCode, 200);
  const variant = field((await shop.get('/admin/products')).body, 'variant');
  assert.equal((await shop.post('/admin/products', { variant, price: '123000', stock: 'in' })).statusCode, 303);
  await site.close(); await shops.close();
  again = await startShopDatabases(pg.adminUrl, [heycupieShop(origin)]);
  const row = (await again.stores.get(heycupieCode)!.query('SELECT revision::int AS r,items FROM snapshots ORDER BY revision DESC LIMIT 1')).rows[0];
  assert.equal(row.r, 3); assert.equal(row.items.find((item: { ma_bien_the: string }) => item.ma_bien_the === variant).gia_ban, '123000');
});

test('the website sells on its own: exact product page, cart, one order per form, and its private link', async t => {
  const pg = await localPostgres(), shops = await startShopDatabases(pg.adminUrl, [heycupieShop(origin)]), store = shops.stores.get(heycupieCode)!;
  const site = heycupieSite(store, { origin });
  t.after(async () => { await site.close(); await shops.close(); await pg.postgres.stop(); });
  const buyer = browser(site);
  assert.equal((await browser(site, 'evil.example').get('/')).statusCode, 421);
  assert.equal((await browser(site, 'www.heycupie.cv').get('/products/khan-len?color=kem')).headers.location, origin + '/products/khan-len?color=kem');
  assert.equal((await buyer.get('/admin')).statusCode, 404, 'no password, no order page');
  assert.equal((await buyer.get('/catalog/snapshot')).statusCode, 404, 'no feed token, no feed');
  for (const path of ['/', '/products', '/products?q=' + encodeURIComponent('khăn'), '/cart', '/sitemap.xml', '/robots.txt']) assert.equal((await buyer.get(path)).statusCode, 200, path);
  assert.match((await buyer.get('/products?q=' + encodeURIComponent('<script>'))).body, /&lt;script&gt;/);

  // Every link this shop gives ShowMeOut opens that very variant.
  const items = heycupieShop(origin).items(1);
  for (const item of items) {
    const url = new URL(item.url!), page = await buyer.get(url.pathname + url.search);
    assert.equal(page.statusCode, 200);
    assert.equal(field(page.body, 'variant'), item.ma_bien_the, item.url);
  }
  const first = items.find(item => item.ton_kho === 'con_hang')!, url = new URL(shopPage(first.url, 'heycupie.cv')!);
  assert.match((await buyer.get(url.pathname + url.search)).body, /Bạn chuyển từ ShowMeOut sang/);

  assert.equal((await buyer.post('/cart/add', { variant: first.ma_bien_the, quantity: '2' }, { origin: 'https://evil.example' })).statusCode, 403);
  assert.equal((await buyer.post('/cart/add', { variant: first.ma_bien_the, quantity: '2' })).statusCode, 303);
  const form = (await buyer.get('/checkout')).body, key = field(form, 'key'), total = field(form, 'total');
  assert.equal((await buyer.post('/checkout', { key, total, ...recipient, phone: '123' })).statusCode, 422);
  for (const email of ['', 'khach', 'a@b.vn\r\nBcc: x@y.vn']) assert.match((await buyer.post('/checkout', { key, total, ...recipient, email })).body, /id="email-e">Nhập email đúng/);
  assert.equal((await buyer.post('/checkout', { key, total: '1', ...recipient })).statusCode, 422, 'never at a total the buyer did not see');
  const cart = await Promise.all([1, 2].map(() => buyer.post('/checkout', { key, total, ...recipient })));
  assert(cart.every(reply => reply.statusCode === 303));
  const orders = (await store.query('SELECT * FROM site_orders')).rows;
  assert.equal(orders.length, 1, 'the same form sent twice is one order');
  assert.equal(orders[0].source, 'showmeout'); assert.equal(orders[0].status, 'placed');
  const place = cart[0]!.headers.location!;
  assert.equal(cart[1]!.headers.location, place);
  assert(!JSON.stringify(orders).includes(place.split('/').at(-1)!), 'the link itself is not stored');
  assert.match((await buyer.get(place)).body, /Khách Thử/);
  assert.equal((await buyer.get('/orders/' + 'A'.repeat(43))).statusCode, 404);
  await buyer.post(place + '/cancel', {});
  assert.equal((await store.query('SELECT status FROM site_orders')).rows[0].status, 'canceled');
});

test('ShowMeOut lists HeyCupie, sends buyers to the exact page, and follows the website\'s prices', { timeout: 240000 }, async t => {
  const pg = await localPostgres(), pool = database(pg.databaseUrl), retailerDb = database(pg.retailerUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'demo' }, token = randomUUID() + randomUUID(), keys = loadSecretsKey({ SOURCE_SECRETS_KEY: randomBytes(32).toString('base64') });
  const shops = await startShopDatabases(pg.adminUrl, shopsAt(origin)), store = shops.stores.get(heycupieCode)!;
  assert(!shops.catalogs[heycupieCode], 'the commerce engine has no copy of this shop');
  const registry = registryResolver(pool, scope, keys, shops.sources), site = heycupieSite(store, { origin, adminPassword: password, proof: websiteProof(scope.tenant, heycupieCode) });
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example', shops: shops.catalogs, importedShops: importedOffers(pool, scope) });
  await seedRetailer(retailerDb, expandedRetailerItems, 2);
  const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 }), storePolicies = retailerStorePolicies(retailerOrigin, token, true);
  const commerce = retailerOperations(retailerOrigin, token, true, 'https://retailer.example');
  const api = apiServer(pool, { origin: 'https://api.example', issuer: 'https://identity.example/', scope, sourceKeys: keys, shopSources: shops.sources, storePolicies, guestShopping: true, superAdminSubjects: ['admin'], commerce: { retailer: commerce },
    authenticate: async auth => ({ subject: auth!.slice(7), client: 'test', scopes: ['catalog:read', 'catalog:write'] }) });
  t.after(async () => { await api.close(); await site.close(); await retailer.close(); await shops.close(); await pool.end(); await retailerDb.end(); await pg.postgres.stop(); });
  const refresh = async () => {
    await scoped(pool, scope, db => db.query('UPDATE catalog_sources SET next_run_at=NULL'));
    await scheduleDue(pool, scope, registry); while (await runSourceJob(pool, scope, { registry, allowLocal: true, fixtures: shops.sources }));
  };
  await scoped(pool, scope, async db => { await db.query('INSERT INTO tenants VALUES($1,$2)', [scope.tenant, scope.environment]); await db.query('INSERT INTO catalogs(tenant_id,environment) VALUES($1,$2)', [scope.tenant, scope.environment]); });
  const setup = { scope, sourceKeys: keys, storePolicies, shopSources: shops.sources, websiteRead: siteReader(site) };
  assert.equal(await registerHeycupie(pool, setup, origin, refresh), true);
  assert.equal(await registerHeycupie(pool, setup, origin, refresh), false, 'nothing to do at the next start');
  await setChannelPolicy(pool, scope, { expectedRevision: 1, channels: { claude: true, web_agent: true } }, 'test').catch(() => undefined);

  const find = async () => (await searchCatalog(pool, scope, 'khăn len', 20)).filter(item => item.seller?.id === heycupieCode);
  const found = await find();
  assert(found.length > 0);
  for (const item of found) {
    assert.equal(item.buyAtShop, true);
    const url = new URL(item.shopPage!), page = await browser(site).get(url.pathname + url.search);
    assert.equal(url.origin, origin); assert.equal(url.searchParams.get('utm_source'), 'showmeout');
    assert.equal(field(page.body, 'variant') + '@' + heycupieCode, item.retailerVariantId, 'the page opens on the colour and size that were chosen');
  }
  const wanted = found.find(item => item.availability === 'in_stock')!;
  const rpc = async (name: string, args: object = {}) => {
    const reply = await api.inject({ method: 'POST', url: '/mcp', headers: { host: 'api.example', accept: 'application/json, text/event-stream' }, payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } });
    const text = /^data: (.*)$/m.exec(reply.body)?.[1] ?? reply.body, result = JSON.parse(text).result;
    return result.isError ? { error: result.content[0].text } : JSON.parse(result.content[0].text);
  };
  const shoppingSession = (await rpc('start_shopping_session')).shoppingSession;
  const add = async () => rpc('prepare_mutation', { shoppingSession, operationId: randomUUID(), type: 'create_cart', items: [{ variantId: wanted.id, quantity: 1 }] });
  assert.deepEqual(await add(), { error: 'buy_at_shop' });

  // The shop changes a price on its own website: the next import shows it here, and the page has the same price.
  const shop = browser(site); await shop.post('/admin/sign-in', { password });
  await shop.post('/admin/products', { variant: wanted.retailerVariantId.split('@')[0]!, price: '177000', stock: 'in' });
  await refresh();
  const later = (await find()).find(item => item.id === wanted.id)!;
  assert.equal(later.priceMinor, 177000);
  const page = new URL(later.shopPage!); assert.match((await browser(site).get(page.pathname + page.search)).body, /177\.000/);

  // The website moved to another address: the next start follows it, links included.
  const act = (payload: object) => api.inject({ method: 'POST', url: '/admin/shop-orders', headers: { host: 'api.example', authorization: 'Bearer demo:' + heycupieCode }, payload });
  assert.equal((await act({ mode: 'website', website: 'https://other.example' })).statusCode, 200);
  assert.equal((await find())[0]!.shopPage, undefined, 'a link to another site is never offered');
  await registerHeycupie(pool, setup, origin, refresh);
  assert.equal((await find()).find(item => item.id === wanted.id)!.shopPage, wanted.shopPage);

  // The same shop taking orders through ShowMeOut instead: sold at the price it imported, without the demo shops' promotions.
  assert.equal((await act({ mode: 'showmeout' })).json().error, 'shop_checkout_incomplete', 'not before its delivery settings are in use');
  await scoped(pool, scope, db => db.query('UPDATE shops SET hosted_ready=true'));
  assert.deepEqual((await act({ mode: 'showmeout' })).json(), { mode: 'showmeout', website: 'heycupie.cv' });
  assert.equal((await find())[0]!.buyAtShop, undefined);
  const prepared = await add(); assert(!prepared.error, prepared.error);
  const { outcome } = await rpc('execute_mutation', { shoppingSession, id: prepared.id });
  assert.equal(outcome.cart.total, 177000); assert.deepEqual(outcome.cart.promotions, []);
});

test('the shop itself writes to the buyer at every step, once, and tries again after a failure', async t => {
  const pg = await localPostgres(), shops = await startShopDatabases(pg.adminUrl, [heycupieShop(origin)]), store = shops.stores.get(heycupieCode)!;
  const sent: Mail[] = []; let down = true;
  const site = heycupieSite(store, { origin, adminPassword: password, mailer: async mail => { if (down) throw new Error('down'); sent.push(mail); } });
  t.after(async () => { await site.close(); await shops.close(); await pg.postgres.stop(); });
  const buyer = browser(site), shop = browser(site), until = async (sql: string) => {
    for (let turn = 0; turn < 100; turn++) { if ((await store.query(sql)).rowCount) return; await new Promise(done => setTimeout(done, 50)); }
    assert.fail(sql);
  };
  const item = heycupieShop(origin).items(1).find(row => row.ton_kho === 'con_hang')!;
  await buyer.post('/cart/add', { variant: item.ma_bien_the, quantity: '1' });
  const form = (await buyer.get('/checkout')).body, place = (await buyer.post('/checkout', { key: field(form, 'key'), total: field(form, 'total'), ...recipient, name: 'Khách <b>Thử</b>' })).headers.location!;
  await until('SELECT 1 FROM site_mails WHERE tries=1 AND done_at IS NULL');
  assert.equal((await buyer.get(place)).statusCode, 200, 'the order stands when the email fails');
  assert.equal(sent.length, 0);
  down = false; await store.query('UPDATE site_mails SET next_at=now()');
  await shop.post('/admin/sign-in', { password });
  const code = (await store.query('SELECT code FROM site_orders')).rows[0].code as string;
  // The first email is late now: the order has moved on, and the next step has its own.
  await shop.post('/admin/orders/' + code, { to: 'accepted' });
  await until('SELECT 1 FROM site_mails HAVING count(done_at)=2');
  assert.deepEqual(sent.map(mail => mail.subject), ['HeyCupie đang chuẩn bị đơn ' + code]);
  await shop.post('/admin/orders/' + code, { to: 'sent' }); await until('SELECT 1 FROM site_mails HAVING count(done_at)=3');
  await buyer.post(place + '/received', {}); await until('SELECT 1 FROM site_mails HAVING count(done_at)=4');
  await buyer.post(place + '/received', {});
  assert.deepEqual(sent.map(mail => mail.subject.replace(' ' + code, '')), ['HeyCupie đang chuẩn bị đơn', 'Đang giao đơn', 'Đã giao xong đơn']);
  for (const mail of sent) {
    assert.equal(mail.to, recipient.email); assert(mail.text.includes(origin + place)); assert(mail.html.includes(origin + place));
    assert(!mail.html.includes('<b>Thử')); assert(!/ShowMeOut/.test(mail.text));
  }
});

test('the emails carry the name of the shop', () => {
  assert.equal(heycupieMailer({}), undefined);
  const smtp = { SMTP_HOST: 'smtp.mail.example', SMTP_USER: 'orders@mail.example', SMTP_PASSWORD: 'secret' };
  assert(heycupieMailer(smtp));
  assert.equal(sender({ ...smtp, MAIL_FROM: 'ShowMeOut <orders@mail.example>' }), 'HeyCupie <orders@mail.example>');
  assert.equal(sender(smtp), 'HeyCupie <orders@mail.example>');
  assert.equal(sender({ ...smtp, HEYCUPIE_MAIL_FROM: 'Shop <a@b.example>' }), 'Shop <a@b.example>');
});
