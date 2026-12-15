import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { localPostgres } from '../scripts/local-postgres.ts';
import { startShopDatabases } from '../scripts/shop-databases.ts';
import { demoCatalogAvailable, enableDemoChannels, seededDemoChannels, probeDemoCatalog } from '../scripts/demo-readiness.ts';
import { database, scoped } from '../apps/api/db.ts';
import { activate, approveMapping, catalogCategories, searchCatalog } from '../apps/api/catalog.ts';
import { channelPolicy, setChannelPolicy } from '../apps/api/retailer-settings.ts';
import { apiServer } from '../apps/api/server.ts';
import { businessProfile } from '../apps/api/ucp.ts';
import { catalogCall, platformProfile, type ClientTransport } from '../apps/demo-client/ucp.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { defaultMapping, type Scope } from '../packages/contracts/catalog.ts';
import { demoShops } from '../packages/contracts/demo-shops.ts';
import { marketplaceRetailerItems } from '../packages/contracts/retailer-fixture.ts';

test('only seeded demo channels opt in, including the standalone Claude launcher', () => {
  const env = { APP_ENVIRONMENT: 'demo', UCP_COMMERCE_DEMO: 'enabled', MCP_COMMERCE_DEMO: 'enabled' };
  assert.deepEqual(seededDemoChannels(env, true), { web_agent: true, claude: true });
  assert.deepEqual(seededDemoChannels({ ...env, MCP_COMMERCE_DEMO: 'disabled' }, true), { web_agent: true, claude: false });
  assert.deepEqual(seededDemoChannels({ ...env, UCP_COMMERCE_DEMO: 'disabled' }, false), { web_agent: false, claude: true });
  for (const override of [{ APP_ENVIRONMENT: 'production' }, { APP_ENVIRONMENT: 'test' }, { LIVE_EMPTY_CATALOG: '1' },
    { CATALOG_SOURCE_ORIGIN: 'https://store.example' }, { CATALOG_SOURCE_TOKEN: 'token' }])
    assert.deepEqual(seededDemoChannels({ ...env, ...override }, true), { web_agent: false, claude: false });
});

test('Web Agent sees fresh mock offers and a reviewed PostgreSQL shop in the same process', async t => {
  const pg = await localPostgres();
  const pool = database(pg.databaseUrl);
  let shops: Awaited<ReturnType<typeof startShopDatabases>> | undefined;
  const scope: Scope = { tenant: randomUUID(), environment: 'demo' };
  const origin = 'https://business.example';
  const platformProfileUrl = 'https://platform.example/.well-known/ucp';
  let verified = false;
  const api = apiServer(pool, { origin, scope, issuer: 'https://identity.example/',
    authenticate: async () => { throw new Error('unexpected auth'); },
    ucp: { platformProfileUrl, platformProfile: platformProfile() },
    webCatalogReady: async () => verified && demoCatalogAvailable(pool, scope) });
  t.after(async () => { await api.close(); await shops?.close(); await pool.end(); await pg.postgres.stop(); });
  const ready = async () => (await api.inject({ url: '/ready', headers: { host: 'business.example' } })).statusCode;
  const client = {
    businessProfileUrl: origin + '/.well-known/ucp', platformProfileUrl,
    loadProfile: async () => businessProfile(origin),
    transport: async (url, method, headers, body) => {
      const response = await api.inject({ url: new URL(url).pathname, method, headers: { host: 'business.example', ...headers },
        ...(body ? { payload: body as object } : {}) });
      return { status: response.statusCode, body: response.json() };
    }
  } satisfies ClientTransport & { businessProfileUrl: string; platformProfileUrl: string };
  const search = async (query: string) => (await catalogCall(client, 'search', { query })).result.products as unknown[];
  await assert.rejects(enableDemoChannels(pool, { ...scope, environment: 'test' }, { web_agent: true, claude: true }), /demo tenant/);
  const mapping = await approveMapping(pool, scope, defaultMapping, 'bootstrap');
  const items = marketplaceRetailerItems();
  await activate(pool, scope, mapping, 0, { family: 'live', observedAt: new Date().toISOString(), revision: 3, items, total: items.length, complete: true });
  assert.equal(await demoCatalogAvailable(pool, scope), false);
  await assert.rejects(probeDemoCatalog(client), /categories_failed:403/);
  await assert.rejects(catalogCategories(pool, scope, 'claude'), /channel_disabled/);
  const channels = { web_agent: true, claude: true };
  await enableDemoChannels(pool, scope, channels);
  await enableDemoChannels(pool, scope, channels);
  assert.ok((await catalogCategories(pool, scope, 'claude')).categories.length);
  assert.ok((await searchCatalog(pool, scope, 'tee', 1, 'claude')).length);
  assert.deepEqual(await channelPolicy(pool, scope), { revision: 2, channels: { claude: true, web_agent: true } });
  assert.equal(await ready(), 503);
  const total = await probeDemoCatalog(client);
  verified = true;
  assert.equal(await ready(), 200);
  assert.deepEqual(await search('running shoes under 500k'), []);
  assert.ok((await search('running shoes')).length);

  const shop = demoShops.find(s => s.code === 'saigon-street')!;
  shops = await startShopDatabases(pg.adminUrl, [shop]);
  await scoped(pool, scope, db => db.query(`INSERT INTO shops(tenant_id,environment,seller_id,name,contact_name,email,phone,state,owner_subject,terms_version)
    VALUES($1,$2,$3,$4,'Owner','owner@shop.example','0901 234 567','active','owner','2026-11-16')`, [scope.tenant, scope.environment, shop.code, shop.name]));
  const id = await approveMapping(pool, scope, defaultMapping, 'owner', shop.code);
  await enqueueImport(pool, scope, id, shop.code);
  const imported = await runImportJob(pool, scope, 'https://unused.example', randomUUID(), true, shops.sources);
  assert.ok(imported?.accepted);
  assert.equal(await probeDemoCatalog(client), total);
  await scoped(pool, scope, async db => {
    await db.query("UPDATE product_moderation SET state='visible',reason='Reviewed' WHERE product_id='ss-cargo-pants@saigon-street'");
    await db.query("UPDATE shops SET visibility='live' WHERE seller_id=$1", [shop.code]);
  });
  assert.equal(await probeDemoCatalog(client), total + 1);
  assert.match(JSON.stringify(await search('cargo pants')), /saigon-street/);
  assert.ok((await search('running shoes')).length);
  await setChannelPolicy(pool, scope, { expectedRevision: 2, channels: { claude: true, web_agent: false } }, 'operator');
  assert.equal(await ready(), 503);
  await enableDemoChannels(pool, scope, { web_agent: true, claude: false });
  assert.equal((await channelPolicy(pool, scope)).channels.claude, true);
  await scoped(pool, scope, db => db.query("UPDATE variants SET commercial_expires_at=now() WHERE NOT starts_with(source_id,'shop:')"));
  assert.equal(await ready(), 503, 'a live shop must not mask expired mock offers');
});
