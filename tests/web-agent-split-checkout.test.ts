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

type Wire = { status: number; body: any; etag?: string; cookie?: string };
const wire = (origin: string, uri: string, method: string, headers: Record<string, string> = {}, body?: unknown) => new Promise<Wire>((resolve, reject) => {
  const bytes = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
  const sent = httpRequest(origin + uri, { method, headers: { ...headers, ...(bytes ? { 'content-type': 'application/json', 'content-length': String(bytes.length) } : {}) } }, response => {
    const chunks: Buffer[] = [];
    response.on('data', (chunk: Buffer) => chunks.push(chunk));
    response.on('end', () => { try {
      const text = Buffer.concat(chunks).toString();
      resolve({ status: response.statusCode!, body: String(response.headers['content-type']).includes('application/json') ? JSON.parse(text) : text,
        ...(response.headers.etag ? { etag: String(response.headers.etag) } : {}),
        ...(response.headers['set-cookie'] ? { cookie: response.headers['set-cookie'][0]!.split(';')[0] } : {}) });
    } catch (error) { reject(error); } });
    response.on('error', reject);
  });
  sent.on('error', reject); sent.end(bytes);
});

// The web agent's own shopping panel against the real API and retailer: two shops in one guest cart.
async function twoShopWebAgent(run: (agent: { page: () => Promise<string>; act: (input: object) => Promise<Wire>; ids: { official: string; pho: string } }) => Promise<void>) {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' }; const token = randomUUID() + randomUUID();
  const retailer = retailerServer(retailerDb, token, { hostedOrigin: 'https://retailer.example' });
  const directory = await mkdtemp(path.join(tmpdir(), 'web-agent-split-'));
  let api: ReturnType<typeof apiServer> | undefined; let client: Awaited<ReturnType<typeof demoClient>> | undefined;
  try {
    await seedRetailer(retailerDb, marketplaceRetailerItems(), 3);
    const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const mapping = await approveMapping(pool, scope, defaultMapping, 'web-agent-split');
    await enqueueImport(pool, scope, mapping); await runImportJob(pool, scope, retailerOrigin, token, true);
    const shirts = await searchCatalog(pool, scope, 'ao thun xanh', 1);
    const official = shirts.find(row => row.seller?.id === 'smo-official' && row.options?.size === 'M')!;
    const pho = shirts.find(row => row.seller?.id === 'tiem-ao-pho' && row.options?.size === 'M')!;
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
          const url = new URL(address); return wire(apiOrigin, url.pathname + url.search, method, headers, body);
        } } });
    const origin = await client.listen({ host: '127.0.0.1', port: 0 });
    const landing = await wire(origin, '/', 'GET', { host: 'platform.example' });
    const cookie = landing.cookie!; const csrf = (landing.body as string).match(/data-csrf="([^"]+)"/)![1]!;
    const headers = { host: 'platform.example', origin: 'https://platform.example', cookie, 'x-shopping-action': 'json' };
    await run({ ids: { official: official.id, pho: pho.id },
      page: async () => (await wire(origin, '/', 'GET', headers)).body as string,
      act: input => wire(origin, '/commerce/action', 'POST', headers, { csrf, ...input }) });
  } finally {
    await client?.close(); await api?.close(); await retailer.close(); await pool.end(); await retailerDb.end();
    await pg.postgres.stop(); await rm(pg.directory, { recursive: true, force: true }); await rm(directory, { recursive: true, force: true });
  }
}

const handoffs = (html: string) => [...html.matchAll(/href="\/shopping\/handoff\/([0-9a-f-]{36})"/g)].map(match => match[1]!);
const cartOf = (html: string) => ({ id: html.match(/data-kind="cart" data-id="([^"]+)"/)![1]!, revision: Number(html.match(/data-kind="cart"[^>]+data-revision="(\d+)"/)![1]) });

test('web agent: checking out one shop leaves the other shop in the cart without a checkout of its own', { timeout: 120000 }, async () => {
  await twoShopWebAgent(async ({ page, act, ids }) => {
    const created = await act({ action: 'create', key: randomUUID(), items: [{ variantId: ids.official, quantity: 1 }, { variantId: ids.pho, quantity: 2 }] });
    assert.equal(created.body.state, 'confirmed', JSON.stringify(created.body));
    let html = await page(); const cart = cartOf(html);
    assert.match(html, /value="checkout:smo-official"/); assert.match(html, /value="checkout:tiem-ao-pho"/);
    assert.equal(handoffs(html).length, 0);

    const first = await act({ action: 'checkout', kind: 'cart', id: cart.id, key: randomUUID(), expectedRevision: cart.revision, sellerId: 'tiem-ao-pho' });
    assert.equal(first.body.state, 'confirmed', JSON.stringify(first.body));
    html = await page();
    assert.equal(handoffs(html).length, 1, 'only the shop that was checked out has a retailer link');
    assert.match(html, /Checkout · Tiệm Áo Phố/); assert.doesNotMatch(html, /Checkout · ShowMeOut Official/);
    assert.match(html, /data-kind="cart"/, 'the other shop is still in the open cart');
    assert.match(html, /Phần còn lại vẫn ở trong giỏ\./); assert.match(html, /Xem giỏ còn lại/);

    // The other shop is then checked out on its own click, from the cart that was left for it.
    const rest = cartOf(html);
    const second = await act({ action: 'checkout', kind: 'cart', id: rest.id, key: randomUUID(), expectedRevision: rest.revision });
    assert.equal(second.body.state, 'confirmed', JSON.stringify(second.body));
    html = await page();
    const links = handoffs(html);
    assert.equal(links.length, 2); assert.equal(new Set(links).size, 2);
    assert.match(html, /Đơn được tách thành 2 phần/); assert.match(html, /Tổng tất cả/); assert.doesNotMatch(html, /Xem giỏ còn lại/);
  });
});

// The web agent (UCP) pays one shop at a time, like the MCP view: one checkout button per shop, and pressing one creates
// that shop's checkout only. The other shop's lines stay in the open cart with no checkout and no retailer link.
test('web agent: checkout of one shop in a two-shop cart creates only that shop\'s checkout',{timeout:120000},async()=>{
  const f=await portalFixture('https://operator.example','https://retailer.example');let client:Awaited<ReturnType<typeof demoClient>>|undefined;
  const directory=await mkdtemp(path.join(tmpdir(),'web-agent-split-'));
  try{
    const items=marketplaceRetailerItems();await seedRetailer(f.checkoutDb!,items,3);const mapping=await approveMapping(f.pool,f.scope,defaultMapping,'web-agent-split');
    await activate(f.pool,f.scope,mapping,0,{revision:3,items,complete:true,total:items.length});
    const current=(await f.apiCall('/admin/channels')).body;await setChannelPolicy(f.pool,f.scope,{expectedRevision:current.revision,channels:{claude:true,web_agent:true}},'web-agent-split');
    const shirts=await searchCatalog(f.pool,f.scope,'ao thun xanh',10);
    const official=shirts.find(row=>row.seller?.id==='smo-official'&&row.options?.size==='M')!,pho=shirts.find(row=>row.seller?.id==='tiem-ao-pho'&&row.options?.size==='M')!;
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
    assert(page.includes('value="checkout:smo-official"'));assert(page.includes('value="checkout:tiem-ao-pho"'));
    assert(!page.includes('value="checkout">'),'a two-shop cart has no single all-shops checkout button');
    const id=page.match(/data-kind="cart" data-id="([^"]+)"/)![1]!,revision=Number(page.match(/data-kind="cart"[^>]+data-revision="(\d+)"/)![1]);
    const made=await action({action:'checkout',sellerId:'tiem-ao-pho',kind:'cart',id,key:randomUUID(),expectedRevision:revision});assert.equal(made.body.state,'confirmed',JSON.stringify(made.body));
    assert.equal((await f.checkoutDb!.query('SELECT count(*)::int AS n FROM checkouts')).rows[0].n,1,'only the chosen shop has a checkout');
    assert.deepEqual((await f.checkoutDb!.query('SELECT seller_id FROM checkouts')).rows,[{seller_id:'tiem-ao-pho'}]);
    page=(await wire(origin,'/','GET',headers)).body as string;
    assert.equal((page.match(/\/shopping\/handoff\//g)??[]).length,1,'one retailer link, for the shop being paid');
    assert(page.includes('name="action" value="checkout"'),'the other shop stays in the open cart and is paid on its own');
    assert(!page.includes('Open ShowMeOut Official'),'no retailer link for the shop not yet paid');
  }finally{await client?.close();await f.close();await rm(directory,{recursive:true,force:true});}
});
