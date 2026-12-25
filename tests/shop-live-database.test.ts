import { approveFixtureMapping } from './fixtures/channels.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID,randomBytes } from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {loadSecretsKey} from '../apps/api/source-secrets.ts';
import {registryResolver} from '../apps/api/catalog-sources.ts';
import {runSourceJob} from '../apps/worker/jobs.ts';
import {scheduleDue} from '../apps/worker/scheduler.ts';
import {seedShopSources} from '../scripts/shop-databases.ts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { localPostgres, availablePort } from '../scripts/local-postgres.ts';
import { startShopDatabases } from '../scripts/shop-databases.ts';
import { database, scoped } from '../apps/api/db.ts';
import { apiServer } from '../apps/api/server.ts';
import { approveMapping } from '../apps/api/catalog.ts';
import { defaultMapping, type Scope } from '../packages/contracts/catalog.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { retailerOperations } from '../apps/api/retailer.ts';
import { expandedRetailerItems } from '../packages/contracts/retailer-fixture.ts';
import { enqueueImport, enqueueShopRefreshes, runImportJob } from '../apps/worker/jobs.ts';
import { demoShops } from '../packages/contracts/demo-shops.ts';
import { AppError } from '../packages/contracts/errors.ts';

type Item = { id: string; title: string; priceMinor: number; seller?: { id: string; name: string } };

test('standalone worker only reads a loopback shared feed that the deployer trusts',async t=>{
  const pg=await localPostgres(),pool=database(pg.databaseUrl),retailerDb=database(pg.retailerUrl);
  const token=randomUUID(),retailer=retailerServer(retailerDb,token);
  t.after(async()=>{await retailer.close();await retailerDb.end();await pool.end();await pg.postgres.stop()});
  await seedRetailer(retailerDb,expandedRetailerItems,2);
  const origin=await retailer.listen({host:'127.0.0.1',port:0});
  const host=new URL(origin).host;
  for(const [local,trusted,read] of [['false','',false],['false','127.0.0.1:1',false],['false','127.0.0.1:1, '+host,true],['true','',true]] as const){
    const scope:Scope={tenant:randomUUID(),environment:'demo'};
    const mapping=await approveMapping(pool,scope,defaultMapping,'bootstrap');
    const worker=spawn(process.execPath,['--import','tsx','apps/worker/main.ts'],{windowsHide:true,stdio:'ignore',
      env:{...process.env,APP_ENVIRONMENT:scope.environment,TENANT_ID:scope.tenant,DATABASE_URL:pg.databaseUrl,
        SOURCE_SECRETS_KEY:randomBytes(32).toString('base64'),SOURCE_SECRETS_KEY_PREVIOUS:undefined,
        MAPPING_ID:mapping,RETAILER_ORIGIN:origin,RETAILER_TOKEN:token,WORKER_CONCURRENCY:'1',
        CATALOG_SOURCE_ORIGIN:'',CATALOG_SOURCE_TOKEN:'',ALLOW_LOCAL_SOURCES:local,TRUSTED_SOURCE_HOSTS:trusted}});
    const exited=once(worker,'exit');
    try{
      const deadline=Date.now()+30000;
      while(true){
        const job=await scoped(pool,scope,async db=>(await db.query('SELECT state,error_code FROM jobs WHERE mapping_id=$1',[mapping])).rows[0]);
        if(job?.error_code||job?.state==='succeeded'){
          if(read)assert.equal(job.state,'succeeded');
          else assert.equal(job.error_code,'https_required');
          break;
        }
        assert(worker.exitCode===null&&Date.now()<deadline,'worker did not process shared job');
        await delay(100);
      }
    }finally{worker.kill();await exited}
  }
});

test('local registry binds an approved demo shop, rotates its endpoint and preserves the mapping on restart',async t=>{
  const pg=await localPostgres(),pool=database(pg.databaseUrl);
  const scope:Scope={tenant:randomUUID(),environment:'demo'};
  const keys=loadSecretsKey({SOURCE_SECRETS_KEY:randomBytes(32).toString('base64')});
  const demo=demoShops[0]!,seller=demo.code;
  let shops=await startShopDatabases(pg.adminUrl,[demo]);
  t.after(async()=>{await shops.close();await pool.end();await pg.postgres.stop()});
  const query=(text:string,values:unknown[]=[])=>scoped(pool,scope,async db=>(await db.query(text,values)).rows);
  await query('INSERT INTO tenants VALUES($1,$2)',[scope.tenant,scope.environment]);
  await query(`INSERT INTO shops(tenant_id,environment,seller_id,name,contact_name,email,phone,state,owner_subject,terms_version)
    SELECT *,$1,$2,'Owner','test@example.com','0901234567','active','owner','1' FROM tenants`,[seller,demo.name]);
  let registry=registryResolver(pool,scope,keys,shops.sources);
  await seedShopSources(pool,scope,registry,shops.sources);
  const first=(await registry.activeSource(seller))!;
  assert(first.hasSecret);
  assert(!JSON.stringify(first).includes(shops.sources[seller]!.token));
  await assert.rejects(registryResolver(pool,scope,keys).resolveSource(first.id,seller),/source_not_configured/);
  const mappings=()=>query('SELECT id,source_id FROM mappings WHERE seller_id=$1',[seller]);
  const approved=await mappings();
  assert.equal(approved.length,1);assert.equal(approved[0].source_id,first.id);
  assert.equal(await scheduleDue(pool,scope,registry),1);
  const run=()=>runSourceJob(pool,scope,{registry,allowLocal:true});
  assert.equal((await run())!.accepted,demo.items(1).length);
  const oldJob=await enqueueImport(pool,scope,approved[0].id,seller);
  await shops.close();
  shops=await startShopDatabases(pg.adminUrl,[demo]);
  registry=registryResolver(pool,scope,keys,shops.sources);
  await seedShopSources(pool,scope,registry,shops.sources);
  assert.deepEqual(await mappings(),approved);
  assert.equal((await registry.activeSource(seller))!.configVersion,first.configVersion+1);
  const mapping=await approveMapping(pool,scope,defaultMapping,'local-live-bootstrap');
  const jobId=await enqueueImport(pool,scope,mapping);
  const shared=shops.sources[seller]!;
  assert.equal((await runSourceJob(pool,scope,{shared,registry,allowLocal:true,jobId}))!.generation,1);
  assert.equal((await query('SELECT state FROM jobs WHERE id=$1',[oldJob]))[0].state,'pending');
  await assert.rejects(run(),/source_superseded/);
  assert.equal(await scheduleDue(pool,scope,registry),1);
  assert.equal((await run())!.generation,2);
});

test('a shop with its own database: imported from it, hidden until reviewed, then bought at its own price under its own name', { timeout: 240000 }, async () => {
  const pg = await localPostgres(); const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
  const scope: Scope = { tenant: randomUUID(), environment: 'test' }; const retailerToken = randomUUID();
  const [street, denim] = [demoShops.find(shop => shop.code === 'saigon-street')!, demoShops.find(shop => shop.code === 'hanoi-denim')!];
  const shops = await startShopDatabases(pg.adminUrl, [street, denim]);
  const retailer = retailerServer(retailerDb, retailerToken, { hostedOrigin: 'https://retailer.example', shops: shops.catalogs });
  let api: ReturnType<typeof apiServer> | undefined; let agent: Client | undefined;
  try {
    await seedRetailer(retailerDb, expandedRetailerItems, 2);
    const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
    const run = (mapping: string, shop?: string) => enqueueImport(pool, scope, mapping, shop).then(() => runImportJob(pool, scope, retailerOrigin, retailerToken, true, shops.sources));
    const shared = await approveFixtureMapping(pool, scope, defaultMapping, 'shop-live-test');
    await run(shared);
    // Both shops registered and were approved (the registration itself is covered in shop-registry.test.ts).
    await scoped(pool, scope, async db => {
      for (const shop of [street, denim]) await db.query(`INSERT INTO shops(tenant_id,environment,seller_id,name,contact_name,email,phone,state,owner_subject,terms_version)
        VALUES($1,$2,$3,$4,'Owner',$5,'0901 234 567','active',$6,'2026-11-16')`, [scope.tenant, scope.environment, shop.code, shop.name, shop.code + '@shop.example', 'owner-' + shop.code]);
    });
    const streetMapping = await approveMapping(pool, scope, defaultMapping, 'owner-saigon-street', street.code);
    const imported = await run(streetMapping, street.code);
    assert.equal(imported?.accepted, street.items(1).length);

    const port = await availablePort(); const origin = `http://127.0.0.1:${port}`;
    api = apiServer(pool, { origin, issuer: 'https://identity.example/', scope, guestShopping: true, shopSources: shops.sources,
      authenticate: async () => { throw new AppError('unauthorized', 401); }, commerce: { retailer: retailerOperations(retailerOrigin, retailerToken, true) } });
    await api.listen({ host: '127.0.0.1', port });
    agent = new Client({ name: 'shop-live', version: '1' });
    await agent.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`)));
    const client = agent;
    const tool = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      const text = (result.content as { text: string }[])[0]!.text;
      return result.isError ? { error: text } : JSON.parse(text);
    };
    const session = (await tool('start_shopping_session')).shoppingSession as string;
    const cargo = async () => ((await tool('search_products', { query: 'cargo pants', shoppingSession: session })) as Item[]).filter(item => item.seller?.id === street.code);

    // Waiting for review: shoppers do not see the shop's products yet.
    assert.deepEqual(await cargo(), []);
    await scoped(pool, scope, db => db.query("UPDATE product_moderation SET state='visible',reason='Reviewed' WHERE product_id=$1", ['ss-cargo-pants@saigon-street']));
    assert.deepEqual(await cargo(), [], 'reviewed, but the shop has not turned itself on');
    await scoped(pool, scope, db => db.query("UPDATE shops SET visibility='live',hosted_ready=true WHERE seller_id=$1", [street.code]));
    const found = await cargo();
    assert(found.length > 0, 'approved: the shop\'s product is found');
    assert(found.every(item => item.seller!.name === street.name && item.priceMinor === 349000));
    const inStock = found.find(item => /M$/.test(item.title))!;

    // The shop raises its price in its own database; the cart is priced from there, not from the catalog snapshot.
    const raised = street.items(2).map(row => row.ma_san_pham === 'ss-cargo-pants' ? { ...row, gia_ban: '369000' } : row);
    const streetDb = database(new URL('/showmeout_shop_saigon_street', pg.adminUrl.replace(/\/postgres$/, '/')).href);
    try { await streetDb.query('INSERT INTO snapshots(revision,items) VALUES(2,$1)', [JSON.stringify(raised)]); } finally { await streetDb.end(); }
    const createId = randomUUID();
    await tool('prepare_mutation', { shoppingSession: session, operationId: createId, type: 'create_cart', items: [{ variantId: inStock.id, quantity: 2 }] });
    const cart = (await tool('execute_mutation', { shoppingSession: session, id: createId })).outcome.cart;
    assert.equal(cart.total, 2 * 369000, JSON.stringify(cart));
    const checkoutId = randomUUID();
    await tool('prepare_mutation', { shoppingSession: session, operationId: checkoutId, type: 'create_checkout', cartId: cart.id, expectedRevision: cart.revision });
    const checkout = (await tool('execute_mutation', { shoppingSession: session, id: checkoutId })).outcome.checkout;
    assert.equal(checkout.total, 2 * 369000);
    const sold = (await retailerDb.query('SELECT seller_id,seller_name FROM checkouts WHERE cart_id=$1', [cart.id])).rows[0];
    assert.deepEqual(sold, { seller_id: street.code, seller_name: street.name }, 'the checkout belongs to the shop, so its order lands in that shop\'s Orders');

    // The other shop's import, and another shared import, leave this shop's offers alone.
    const offersOf = (code: string) => scoped(pool, scope, async db => (await db.query(`SELECT source_id FROM variants WHERE tombstone_revision IS NULL AND starts_with(source_id,$1) ORDER BY 1`, ['shop:' + code + ':'])).rows);
    // Shop prices expire like the feed's, so the regular refresh re-imports each active shop's catalog.
    const expiry = () => scoped(pool, scope, async db => (await db.query("SELECT max(commercial_expires_at) AS at FROM variants WHERE starts_with(source_id,'shop:saigon-street:')")).rows[0].at as Date);
    const expiredAt = await expiry();
    await new Promise(resolve => setTimeout(resolve, 1100));
    assert.equal(await enqueueShopRefreshes(pool, scope, shops.sources), 1);
    await runImportJob(pool, scope, retailerOrigin, retailerToken, true, shops.sources);
    assert((await expiry()).getTime() > expiredAt.getTime(), 'the refresh renewed the prices of the shop');
    const before = await offersOf(street.code);
    await run(await approveMapping(pool, scope, defaultMapping, 'owner-hanoi-denim', denim.code), denim.code);
    await run(shared);
    assert.deepEqual(await offersOf(street.code), before);
    assert.equal((await offersOf(denim.code)).length, denim.items(1).length);
  } finally {
    await agent?.close(); await api?.close(); await retailer.close(); await shops.close(); await pool.end(); await retailerDb.end(); await pg.postgres.stop();
  }
});
