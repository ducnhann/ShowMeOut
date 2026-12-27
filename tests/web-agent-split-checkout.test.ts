import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { rm, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { request as httpRequest } from 'node:http';
import { localPostgres, availablePort } from '../scripts/local-postgres.ts';
import { AppError } from '../packages/contracts/errors.ts';
import { database } from '../apps/api/db.ts';
import { apiServer } from '../apps/api/server.ts';
import { searchCatalog, activate } from '../apps/api/catalog.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { retailerOperations } from '../apps/api/retailer.ts';
import { businessProfile } from '../apps/api/ucp.ts';
import { platformProfile } from '../apps/demo-client/ucp.ts';
import { defaultMapping, type Scope } from '../packages/contracts/catalog.ts';
import { marketplaceRetailerItems } from '../packages/contracts/retailer-fixture.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { approveFixtureMapping as approveMapping } from './fixtures/channels.ts';
import { demoClient } from '../apps/demo-client/main.ts';
import { portalFixture } from './fixtures/retailer-portal.ts';
import { setChannelPolicy } from '../apps/api/retailer-settings.ts';
import { hiddenField, syntheticRecipient } from './fixtures/checkout-policy.ts';

type Wire = { status: number; body: any; etag?: string; cookie?: string; location?: string };
const wire = (origin: string, uri: string, method: string, headers: Record<string, string> = {}, body?: unknown) => new Promise<Wire>((resolve, reject) => {
  const bytes = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  const sent = httpRequest(origin + uri, { method, headers: { ...headers, ...(bytes ? { 'content-type': 'application/json', 'content-length': String(bytes.length) } : {}) } }, response => {
    const chunks: Buffer[] = [];
    response.on('data', (chunk: Buffer) => chunks.push(chunk));
    response.on('end', () => { try {
      const text = Buffer.concat(chunks).toString();
      resolve({ status: response.statusCode!, body: String(response.headers['content-type']).includes('application/json') ? JSON.parse(text) : text,
        ...(response.headers.etag ? { etag: String(response.headers.etag) } : {}), ...(response.headers.location ? { location: String(response.headers.location) } : {}),
        ...(response.headers['set-cookie'] ? { cookie: response.headers['set-cookie'][0]!.split(';')[0] } : {}) });
    } catch (error) { reject(error); } });
    response.on('error', reject);
  });
  sent.on('error', reject); sent.end(bytes);
});

// The web agent's own shopping panel against the real API and retailer: two shops in one guest cart.
async function twoShopWebAgent(run: (agent: { page: () => Promise<string>; act: (input: object) => Promise<Wire>; ids: { official: string; pho: string };
  reprice: (variantId: string, by: number) => Promise<void>; status: (headers?: Record<string, string>) => Promise<Wire>; payOnRetailerPage: (checkoutId: string) => Promise<void>; calls: string[] }) => Promise<void>) {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' }; const token = randomUUID() + randomUUID();
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example' });
  const directory = await mkdtemp(path.join(tmpdir(), 'web-agent-split-')); const calls: string[] = [];
  let api: ReturnType<typeof apiServer> | undefined; let client: Awaited<ReturnType<typeof demoClient>> | undefined;
  try {
    await seedRetailer(retailerDb, marketplaceRetailerItems(), 3);
    const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const mapping = await approveMapping(pool, scope, defaultMapping, 'web-agent-split');
    await enqueueImport(pool, scope, mapping); await runImportJob(pool, scope, retailerOrigin, token, true);
    const shirts = await searchCatalog(pool, scope, 'blue tee', 1);
    const official = shirts.find(row => row.seller?.id === 'smo-official' && row.options?.size === 'M')!;
    const pho = shirts.find(row => row.seller?.id === 'street-style' && row.options?.size === 'M')!;
    const commerce = retailerOperations(retailerOrigin, token, true, 'https://retailer.example');
    const port = await availablePort(); const apiOrigin = `http://127.0.0.1:${port}`;
    api = apiServer(pool, { origin: apiOrigin, issuer: 'https://identity.example/', scope, guestShopping: true,
      authenticate: async () => { throw new AppError('unauthorized', 401); },
      ucp: { platformProfileUrl: 'https://platform.example/.well-known/ucp', platformProfile: platformProfile(true) },
      commerce: { retailer: commerce }, ucpCommerce: { retailer: commerce } });
    await api.listen({ host: '127.0.0.1', port });
    client = await demoClient({ origin: 'https://platform.example', businessProfileUrl: 'https://business.example/.well-known/ucp', guestShopping: true,
      journalPath: path.join(directory, 'journal.sqlite'),
      remote: { loadProfile: async () => businessProfile('https://business.example', true),
        transport: async (address: string, method: 'GET' | 'POST' | 'PUT', headers: Record<string, string> = {}, body?: unknown) => {
          const url = new URL(address); calls.push(method + ' ' + url.pathname.replace(/[0-9a-f-]{36}/g, '*')); return wire(apiOrigin, url.pathname + url.search, method, headers, body);
        } } });
    const origin = await client.listen({ host: '127.0.0.1', port: 0 });
    const landing = await wire(origin, '/', 'GET', { host: 'platform.example' });
    const cookie = landing.cookie!; const csrf = (landing.body as string).match(/data-csrf="([^"]+)"/)![1]!;
    const headers = { host: 'platform.example', origin: 'https://platform.example', cookie, 'x-shopping-action': 'json' };
    await run({ calls, ids: { official: official.id, pho: pho.id },
      reprice: async (variantId, by) => seedRetailer(retailerDb, marketplaceRetailerItems().map(item => item.ma_bien_the === variantId ? { ...item, gia_ban: String(Number(item.gia_ban) + by) } : item), 4),
      page: async () => (await wire(origin, '/', 'GET', headers)).body as string,
      act: input => wire(origin, '/commerce/action', 'POST', headers, { csrf, ...input }),
      status: (extra = {}) => wire(origin, '/shopping/status', 'GET', { ...headers, ...extra }),
      // What the shopper does in the retailer's page: open the link the web agent handed over, fill the form and confirm.
      payOnRetailerPage: async checkoutId => {
        const handoff = await wire(origin, `/shopping/handoff/${checkoutId}`, 'GET', headers); assert.equal(handoff.status, 302, JSON.stringify(handoff.body));
        const jar = new Map<string, string>(); const cookies = () => ({ cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') });
        const send = async (method: 'GET' | 'POST', url: string, form?: Record<string, string>) => {
          const response = await retailer.inject({ method, url, headers: { accept: 'text/html', 'accept-language':'vi-VN', ...(jar.size ? cookies() : {}), ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
            ...(form ? { payload: new URLSearchParams(form).toString() } : {}) });
          for (const header of [response.headers['set-cookie']].flat().filter(Boolean)) { const pair = String(header).split(';')[0]!; const at = pair.indexOf('='); jar.set(pair.slice(0, at), pair.slice(at + 1)); }
          return response;
        };
        const link = new URL(handoff.location!);
        const start = await send('GET', link.pathname + link.search);
        const signed = await send('POST', '/checkout/guest', { token: link.searchParams.get('token')!, csrf: hiddenField(start.body, 'csrf'), ...syntheticRecipient });
        const review = await send('GET', String(signed.headers.location));
        assert.match(start.body,/Đặt hàng không cần tài khoản/);
        assert.match(review.body,/Xác nhận đơn mô phỏng/);
        const placed=await send('POST', `${signed.headers.location}/confirm`, { csrf: hiddenField(review.body, 'csrf') });
        assert.equal(placed.statusCode,303);
        const receipt=await send('GET',String(placed.headers.location));
        assert.match(receipt.body,/Đã đặt đơn mô phỏng. Chưa thu tiền. Bạn có thể đóng tab này và quay lại ShowMeOut/);
      } });
  } finally {
    await client?.close(); await api?.close(); await retailer.close(); await pool.end(); await retailerDb.end();
    await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true }); await rm(directory, { recursive: true, force: true });
  }
}

const handoffs = (html: string) => [...html.matchAll(/href="\/shopping\/handoff\/([0-9a-f-]{36})"/g)].map(match => match[1]!);
const orderButtons = (html: string) => [...html.matchAll(/name="action" value="(checkout[^"]*)"/g)].map(match => match[1]!);
const waitingShops = (html: string) => [...html.matchAll(/checkout-card" data-seller="([^"]+)" data-status="requires_escalation"/g)].map(match => match[1]!);
const cartOf = (html: string) => ({ id: html.match(/data-kind="cart" data-id="([^"]+)"/)![1]!, revision: Number(html.match(/data-kind="cart"[^>]+data-revision="(\d+)"/)![1]) });

test('web agent: checking out one shop leaves the other shop in the cart without a checkout of its own', { timeout: 120000 }, async () => {
  await twoShopWebAgent(async ({ page, act, ids }) => {
    const created = await act({ action: 'create', key: randomUUID(), items: [{ variantId: ids.official, quantity: 1 }, { variantId: ids.pho, quantity: 2 }] });
    assert.equal(created.body.state, 'confirmed', JSON.stringify(created.body));
    let html = await page(); const cart = cartOf(html);
    assert.deepEqual(orderButtons(html), ['checkout_all'], 'one button for the whole cart');
    assert.equal(handoffs(html).length, 0);

    const first = await act({ action: 'checkout', kind: 'cart', id: cart.id, key: randomUUID(), expectedRevision: cart.revision, sellerId: 'street-style' });
    assert.equal(first.body.state, 'confirmed', JSON.stringify(first.body));
    html = await page();
    assert.equal(handoffs(html).length, 1, 'only the shop that was checked out has a retailer link');
    assert.deepEqual(waitingShops(html), ['street-style']);
    assert.match(html, /data-kind="cart"/, 'the other shop is still in the open cart');
    assert.deepEqual(orderButtons(html), ['checkout']);

    // The other shop is then checked out on its own click, from the cart that was left for it.
    const rest = cartOf(html);
    const second = await act({ action: 'checkout', kind: 'cart', id: rest.id, key: randomUUID(), expectedRevision: rest.revision });
    assert.equal(second.body.state, 'confirmed', JSON.stringify(second.body));
    html = await page();
    const links = handoffs(html);
    assert.equal(links.length, 2); assert.equal(new Set(links).size, 2);
    assert.deepEqual(waitingShops(html), ['street-style', 'smo-official']); assert.deepEqual(orderButtons(html), []);
  });
});

// A stale price at one shop is that shop's own problem: the other shop still checks out, the stale shop's lines stay in the cart at the
// old price until its own checkout is refused. The cart then takes the new price by itself, and the same button works again.
test('web agent: a price change at one shop does not block or change checking out the other shop', { timeout: 120000 }, async () => {
  await twoShopWebAgent(async ({ page, act, ids, reprice }) => {
    const created = await act({ action: 'create', key: randomUUID(), items: [{ variantId: ids.official, quantity: 1 }, { variantId: ids.pho, quantity: 2 }] });
    assert.equal(created.body.state, 'confirmed', JSON.stringify(created.body));
    let html = await page(); const cart = cartOf(html);
    await reprice('shirt-01-M', 20000); // The official shop's tee costs more now; Street Style Shop's offer is unchanged.

    const pho = await act({ action: 'checkout', kind: 'cart', id: cart.id, key: randomUUID(), expectedRevision: cart.revision, sellerId: 'street-style' });
    assert.equal(pho.body.state, 'confirmed', JSON.stringify(pho.body));
    html = await page();
    assert.deepEqual(waitingShops(html), ['street-style']);
    assert.match(html, /data-price="150000"/, 'the official line is still at the price it had in the cart');

    const rest = cartOf(html);
    const stale = await act({ action: 'checkout', kind: 'cart', id: rest.id, key: randomUUID(), expectedRevision: rest.revision });
    assert.equal(stale.body.state, 'rejected', JSON.stringify(stale.body));
    html = await page();
    assert.equal(handoffs(html).length, 1, 'the Street Style Shop checkout is still there, untouched');

    assert.match(html, /data-price="170000"/); assert.match(html, /The price just changed\. Check the new total, then order again\./);
    assert.match(stale.body.panel.commerce, /data-price="170000"/, 'the answer already holds the new cart');
    const again = cartOf(html);
    const official = await act({ action: 'checkout', kind: 'cart', id: again.id, key: randomUUID(), expectedRevision: again.revision });
    assert.equal(official.body.state, 'confirmed', JSON.stringify(official.body));
    assert.equal(handoffs(await page()).length, 2);
  });
});

// The model can still check out one shop of the cart (sellerId), and that creates that shop's checkout only. The other shop's lines stay in the open cart with no checkout and no retailer link.
test('web agent: checkout of one shop in a two-shop cart creates only that shop\'s checkout',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');let client:Awaited<ReturnType<typeof demoClient>>|undefined;
  const directory=await mkdtemp(path.join(tmpdir(),'web-agent-split-'));
  try{
    const items=marketplaceRetailerItems();await seedRetailer(f.checkoutDb!,items,3);const mapping=await approveMapping(f.pool,f.scope,defaultMapping,'web-agent-split');
    await activate(f.pool,f.scope,mapping,0,{family:'live',observedAt:new Date().toISOString(),revision:3,items,complete:true,total:items.length});
    const current=(await f.apiCall('/admin/channels')).body;await setChannelPolicy(f.pool,f.scope,{expectedRevision:current.revision,channels:{claude:true,web_agent:true}},'web-agent-split');
    const shirts=await searchCatalog(f.pool,f.scope,'blue tee',10);
    const official=shirts.find(row=>row.seller?.id==='smo-official'&&row.options?.size==='M')!,pho=shirts.find(row=>row.seller?.id==='street-style'&&row.options?.size==='M')!;
    assert(official&&pho);
    const options={origin:'https://platform.example',businessProfileUrl:'https://business.example/.well-known/ucp',guestShopping:true,journalPath:path.join(directory,'journal.sqlite'),
      remote:{loadProfile:async()=>businessProfile('https://business.example',true),transport:async(address:string,method:'GET'|'POST'|'PUT',headers:Record<string,string>={},body?:unknown)=>{
        const url=new URL(address);return wire(f.apiOrigin,url.pathname+url.search,method,headers,body);}}};
    client=await demoClient(options);const origin=await client.listen({host:'127.0.0.1',port:0});
    const landing=await wire(origin,'/','GET',{host:'platform.example'}),cookie=landing.cookie!,csrf=(landing.body as string).match(/data-csrf="([^"]+)"/)![1]!;
    const headers={host:'platform.example',origin:'https://platform.example',cookie,'x-shopping-action':'json'};
    const action=(input:object)=>wire(origin,'/commerce/action','POST',headers,{csrf,...input});
    const added=await action({action:'create',key:randomUUID(),items:[{variantId:official.id,quantity:1},{variantId:pho.id,quantity:2}]});assert.equal(added.body.state,'confirmed',JSON.stringify(added.body));
    let page=(await wire(origin,'/','GET',headers)).body as string;
    assert.deepEqual(orderButtons(page),['checkout_all']);
    const id=page.match(/data-kind="cart" data-id="([^"]+)"/)![1]!,revision=Number(page.match(/data-kind="cart"[^>]+data-revision="(\d+)"/)![1]);
    const made=await action({action:'checkout',sellerId:'street-style',kind:'cart',id,key:randomUUID(),expectedRevision:revision});assert.equal(made.body.state,'confirmed',JSON.stringify(made.body));
    assert.equal((await f.checkoutDb!.query('SELECT count(*)::int AS n FROM checkouts')).rows[0].n,1,'only the chosen shop has a checkout');
    assert.deepEqual((await f.checkoutDb!.query('SELECT seller_id FROM checkouts')).rows,[{seller_id:'street-style'}]);
    page=(await wire(origin,'/','GET',headers)).body as string;
    assert.equal((page.match(/\/shopping\/handoff\//g)??[]).length,1,'one retailer link, for the shop being paid');
    assert(page.includes('name="action" value="checkout"'),'the other shop stays in the open cart and is paid on its own');
    assert(!page.includes('Open Mây Studio'),'no retailer link for the shop not yet paid');
  }finally{await client?.close();await f.close();await rm(directory,{recursive:true,force:true});}
});

test('web agent: "Check out all shops" gives every shop its own checkout and page, and a retried request makes no more', { timeout: 120000 }, async () => {
  await twoShopWebAgent(async ({ page, act, ids }) => {
    const created = await act({ action: 'create', key: randomUUID(), items: [{ variantId: ids.official, quantity: 1 }, { variantId: ids.pho, quantity: 2 }] });
    assert.equal(created.body.state, 'confirmed', JSON.stringify(created.body));
    let html = await page(); const cart = cartOf(html);
    assert.match(html, /value="checkout_all">Order on ShowMeOut/);
    const all = { action: 'checkout_all', kind: 'cart', id: cart.id, key: randomUUID(), expectedRevision: cart.revision };
    const done = await act(all);
    assert.equal(done.body.state, 'confirmed', JSON.stringify(done.body)); assert.match(done.body.summary, /each of the 2 shops/);
    html = await page();
    const links = handoffs(html);
    assert.equal(links.length, 2); assert.equal(new Set(links).size, 2);
    assert.deepEqual(waitingShops(html).sort(), ['smo-official', 'street-style']);
    assert.doesNotMatch(html, /data-kind="cart"/, 'nothing is left in the cart');
    // The same request again (a lost answer, a double click) replays the two checkouts instead of making new ones.
    const again = await act(all);
    assert.equal(again.body.state, 'confirmed', JSON.stringify(again.body));
    assert.deepEqual(handoffs(await page()).sort(), [...links].sort());
    // A stale "all shops" request against a cart that changed is refused before anything is checked out.
    const fresh = await act({ action: 'create', key: randomUUID(), items: [{ variantId: ids.official, quantity: 1 }, { variantId: ids.pho, quantity: 1 }] });
    assert.equal(fresh.body.state, 'confirmed', JSON.stringify(fresh.body));
    const next = cartOf(await page());
    const stale = await act({ action: 'checkout_all', kind: 'cart', id: next.id, key: randomUUID(), expectedRevision: next.revision + 5 });
    assert.equal(stale.body.state, 'rejected'); assert.equal(handoffs(await page()).length, 2);
  });
});

test('web agent: canceling one shop\'s checkout puts its items back in the cart instead of losing them', { timeout: 120000 }, async () => {
  await twoShopWebAgent(async ({ page, act, ids }) => {
    await act({ action: 'create', key: randomUUID(), items: [{ variantId: ids.official, quantity: 1 }, { variantId: ids.pho, quantity: 2 }] });
    let html = await page(); const cart = cartOf(html);
    assert.equal((await act({ action: 'checkout', kind: 'cart', id: cart.id, key: randomUUID(), expectedRevision: cart.revision, sellerId: 'street-style' })).body.state, 'confirmed');
    html = await page();
    const checkout = html.match(/data-kind="checkout" data-id="([^"]+)" data-revision="(\d+)"/)!;
    const canceled = await act({ action: 'cancel', kind: 'checkout', id: checkout[1], key: randomUUID(), expectedRevision: Number(checkout[2]) });
    assert.equal(canceled.body.state, 'confirmed', JSON.stringify(canceled.body));
    assert.match(canceled.body.summary, /Checkout canceled\. Its items are back in your cart\. No payment was collected\./);
    html = await page();
    assert.equal(handoffs(html).length, 0, 'the canceled checkout has no retailer link left');
    // Both shops are in the open cart again, under its one button.
    assert.deepEqual(orderButtons(html), ['checkout_all']); assert.match(html, /data-seller="smo-official"/); assert.match(html, /data-seller="street-style"/);
    assert.match(html, /name="quantity_[^"]+" aria-label="[^"]+" type="number" min="0" max="20" value="2"/);
  });
});

test('web agent: the panel learns by itself that a checkout was paid on the retailer page, without pressing Refresh status', { timeout: 120000 }, async () => {
  await twoShopWebAgent(async ({ page, act, ids, status, payOnRetailerPage }) => {
    await act({ action: 'create', key: randomUUID(), items: [{ variantId: ids.official, quantity: 1 }, { variantId: ids.pho, quantity: 2 }] });
    const cart = cartOf(await page());
    assert.equal((await act({ action: 'checkout_all', kind: 'cart', id: cart.id, key: randomUUID(), expectedRevision: cart.revision })).body.state, 'confirmed');
    const html = await page();
    // Each waiting checkout carries its id, and the page ships the script that polls for it.
    const cards = [...html.matchAll(/<article class="owned-resource checkout-card"[^>]*data-status="requires_escalation" data-id="([0-9a-f-]{36})"/g)].map(match => match[1]!);
    assert.equal(cards.length, 2);
    const waiting = await status(); assert.equal(waiting.status, 200); assert.equal(waiting.body.checkouts.length, 2);
    assert.deepEqual(waiting.body.checkouts.map((entry: { status: string }) => entry.status), ['requires_escalation', 'requires_escalation']);
    assert.deepEqual(Object.keys(waiting.body.checkouts[0]).sort(), ['id', 'status']);
    // One shop is paid on its retailer page: the poll reports it, and the page itself now shows the placed order, not a link.
    await payOnRetailerPage(cards[0]!);
    const paid = (await status()).body.checkouts as { id: string; status: string }[];
    assert.equal(paid.find(entry => entry.id === cards[0])!.status, 'completed'); assert.equal(paid.find(entry => entry.id === cards[1])!.status, 'requires_escalation');
    assert.equal(handoffs(await page()).length, 1);
    // Per guest: a visitor arriving without this guest's cookie is a new guest and sees none of these checkouts.
    assert.deepEqual((await status({ cookie: '' })).body, { checkouts: [] });
  });
});

// Every call to the API is a round trip the shopper waits for. A change asks only for itself, and its answer already draws the new cart.
test('web agent: a cart action costs one call to the shop and answers with the new cart', { timeout: 120000 }, async () => {
  await twoShopWebAgent(async ({ page, act, ids, calls }) => {
    const step = async (input: object) => { calls.length = 0; const answer = await act({ key: randomUUID(), ...input }); assert.equal(answer.body.state, 'confirmed', JSON.stringify(answer.body)); return { made: [...calls], html: answer.body.panel.commerce as string }; };
    await act({ action: 'create', key: randomUUID(), items: [{ variantId: ids.official, quantity: 1 }, { variantId: ids.pho, quantity: 2 }] });
    let cart = cartOf(await page());
    const changed = await step({ action: 'update', kind: 'cart', id: cart.id, expectedRevision: cart.revision, items: [{ variantId: ids.official, quantity: 4 }] });
    assert.deepEqual(changed.made, ['PUT /ucp/carts/*']); assert.match(changed.html, /value="4"/); assert.match(changed.html, /<dd data-total>600,000 VND<\/dd>/);
    cart = cartOf(changed.html);
    const ordered = await step({ action: 'checkout', kind: 'cart', id: cart.id, expectedRevision: cart.revision });
    assert.equal(ordered.made[0], 'POST /ucp/checkout-sessions'); assert(ordered.made.length <= 3, ordered.made.join()); assert.equal(handoffs(ordered.html).length, 1);
    const checkout = ordered.html.match(/data-kind="checkout" data-id="([^"]+)" data-revision="(\d+)"/)!;
    const canceled = await step({ action: 'cancel', kind: 'checkout', id: checkout[1], expectedRevision: Number(checkout[2]) });
    assert.equal(canceled.made[0], 'POST /ucp/checkout-sessions/*/cancel'); assert(canceled.made.length <= 3, canceled.made.join());
    cart = cartOf(canceled.html);
    const emptied = await step({ action: 'cancel', kind: 'cart', id: cart.id, expectedRevision: cart.revision });
    assert.deepEqual(emptied.made, ['POST /ucp/carts/*/cancel']); assert.match(emptied.html, /Your cart is empty/); assert.doesNotMatch(emptied.html, /cart-note/);
  });
});
