import {channelPolicy,setChannelPolicy} from '../apps/api/retailer-settings.ts';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { cpus, totalmem, platform, arch } from 'node:os';
import { performance } from 'node:perf_hooks';
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { localPostgres, availablePort } from './local-postgres.ts';
import { database } from '../apps/api/db.ts';
import { apiServer } from '../apps/api/server.ts';
import { approveMapping, searchCatalog } from '../apps/api/catalog.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { guestToken } from '../apps/api/guest-shopping.ts';
import { retailerOperations } from '../apps/api/retailer.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { defaultMapping, type Scope } from '../packages/contracts/catalog.ts';
import { expandedRetailerItems } from '../packages/contracts/retailer-fixture.ts';
import { platformProfile } from '../apps/demo-client/ucp.ts';
import { validateCommerceResponse } from '../apps/demo-client/commerce.ts';
import { AppError } from '../packages/contracts/errors.ts';

const { values } = parseArgs({ options: { seconds: { type: 'string', default: '600' }, shoppers: { type: 'string', default: '10' },
  'cycle-seconds': { type: 'string', default: '60' }, output: { type: 'string', default: '.cache/release/load.json' } } });
const seconds = Number(values.seconds), shoppers = Number(values.shoppers), cycle = Number(values['cycle-seconds']);
assert(Number.isInteger(seconds) && seconds >= 1 && seconds <= 3600, 'seconds must be 1..3600');
assert(Number.isInteger(shoppers) && shoppers >= 1 && shoppers <= 10, 'shoppers must be 1..10');
assert(Number.isFinite(cycle) && cycle >= 1 && cycle <= 600, 'cycle-seconds must be 1..600');
const declaration = { seconds, shoppers, cycleSeconds: cycle, fixture: '30 products / 60 variants',
  topology: 'one API, one worker, one retailer; loopback HTTP; PostgreSQL runtime roles',
  requestLimitPerIpPerMinute: 120, catalogRefreshSeconds: 300, auth: 'anonymous guest capabilities; no buyer login',
  hostedConfirmation: 'real retailer handler via injection; not browser/TLS timing',
  hardware: { platform: platform(), arch: arch(), cpu: cpus()[0]?.model, logicalCpus: cpus().length, memoryBytes: totalmem(), node: process.version } };
console.log('Declared synthetic load:', JSON.stringify(declaration));
const pg = await localPostgres();
const pool = database(pg.databaseUrl), retailerDb = database(pg.retailerUrl);
const scope: Scope = { tenant: randomUUID(), environment: 'test' };
const token = randomUUID();
const retailer = retailerServer(retailerDb, token);
let api: ReturnType<typeof apiServer> | undefined;
const latencies: number[] = [], synchronization: number[] = [];
const errors: Record<string, number> = {};
let requests = 0, journeys = 0, refreshes = 0;
const recordError = (code: string) => { errors[code] = (errors[code] ?? 0) + 1; };
try {
  await seedRetailer(retailerDb, expandedRetailerItems, 2);
  const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: 0 });
  const mapping = await approveMapping(pool, scope, defaultMapping, 'release-load');
  const policy=await channelPolicy(pool,scope);
  await setChannelPolicy(pool,scope,{expectedRevision:policy.revision,channels:{claude:true,web_agent:true}},'synthetic-release-load-opt-in');
  const refresh = async () => { await enqueueImport(pool, scope, mapping); await runImportJob(pool, scope, retailerOrigin, token, true); refreshes++; };
  await refresh();
  const variant = (await searchCatalog(pool, scope, 'ao thun xanh'))[0]!;
  const clients = Array.from({ length: shoppers }, () => guestToken());
  const profileUrl = 'https://load-platform.example/.well-known/ucp';
  const port = await availablePort();
  const origin = `http://127.0.0.1:${port}`;
  api = apiServer(pool, { origin, issuer: 'https://synthetic-identity.example/', scope, guestShopping: true,
    authenticate: async () => { throw new AppError('unauthorized', 401); }, ucp: { platformProfileUrl: profileUrl, platformProfile: platformProfile(true) },
    ucpCommerce: { retailer: retailerOperations(retailerOrigin, token, true), clients: [] } });
  await api.listen({ host: '127.0.0.1', port });
  const call = async (client: string, method: 'GET' | 'POST' | 'PUT', endpoint: string, body?: unknown) => {
    const start = performance.now(); requests++;
    const response = await fetch(`${origin}/ucp${endpoint}`, { method,
      headers: { 'x-shopping-session': client, 'ucp-agent': `profile="${profileUrl}"`,
        'request-id': randomUUID(), 'idempotency-key': randomUUID(), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000) });
    const result = await response.json() as any;
    if (endpoint.startsWith('/catalog/')) latencies.push(performance.now() - start);
    if (!response.ok) throw new Error(`http_${response.status}`);
    if (!endpoint.startsWith('/catalog/') && endpoint !== '/shopping-sessions') await validateCommerceResponse(endpoint.startsWith('/carts') ? 'cart' : 'checkout', result);
    return result;
  };
  const csrf = (body: string) => { const value = /name="csrf" value="([^"]+)"/.exec(body)?.[1]; assert(value, 'hosted csrf missing'); return value; };
  for (const client of clients) await call(client, 'POST', '/shopping-sessions', {});
  const start = performance.now(), end = start + seconds * 1000;
  const background = async () => {
    for (let next = start + 300000; next < end; next += 300000) {
      await pause(Math.max(0, next - performance.now()));
      try { await refresh(); } catch { recordError('catalog_refresh_failed'); }
    }
  };
  const shopper = async (client: string, index: number) => {
    // Pace the declared workload within the same 120/minute proxy IP budget used by the demo.
    for (let next = start + index * cycle * 1000 / shoppers; next < end; next += cycle * 1000) {
      await pause(Math.max(0, next - performance.now()));
      try {
        await call(client, 'POST', '/catalog/search', { query: 'áo thun xanh' });
        await call(client, 'POST', '/catalog/product', { id: variant.id });
        const lines = [{ item: { id: variant.id }, quantity: 1 }];
        const cart = await call(client, 'POST', '/carts', { line_items: lines });
        await call(client, 'PUT', `/carts/${cart.id}`, { line_items: lines, discounts: { codes: ['SAVE10'] } });
        const checkout = await call(client, 'POST', '/checkout-sessions', { cart_id: cart.id, line_items: lines });
        assert.equal(checkout.totals.at(-1).amount, 135000);
        const early = await call(client, 'POST', `/checkout-sessions/${checkout.id}/complete`, { payment: {} });
        assert.equal(early.status, 'requires_escalation');
        const link = new URL(checkout.continue_url);
        const begin = await retailer.inject({ url: link.pathname + link.search });
        assert.equal(begin.statusCode, 200);
        const login = await retailer.inject({ method: 'POST', url: '/checkout/guest',
          headers: { cookie: String(begin.headers['set-cookie']).split(';')[0]! },
          payload: { token: link.searchParams.get('token'), csrf: csrf(begin.body), name: 'Synthetic load recipient', phone: '0901234567', address: 'Synthetic load address' } });
        assert.equal(login.statusCode, 303);
        const cookie = String(login.headers['set-cookie']).split(';')[0]!;
        const review = await retailer.inject({ url: `/checkout/${checkout.id}`, headers: { cookie } });
        assert.equal(review.statusCode, 200);
        const confirmed = await retailer.inject({ method: 'POST', url: `/checkout/${checkout.id}/confirm`, headers: { cookie }, payload: { csrf: csrf(review.body) } });
        assert.equal(confirmed.statusCode, 303);
        const pollStart = performance.now();
        const final = await call(client, 'GET', `/checkout-sessions/${checkout.id}`);
        assert.equal(final.status, 'completed'); assert(final.order.id);
        synchronization.push(performance.now() - pollStart); journeys++;
      } catch (error) { recordError(error instanceof Error && /^http_\d+$/.test(error.message) ? error.message : 'journey_failed'); }
    }
  };
  await Promise.all([background(), ...clients.map(shopper)]);
  await pause(Math.max(0, end - performance.now()));
  const percentile = (samples: number[], fraction: number) => samples.length ? [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * fraction) - 1]! : null;
  const orderCount = (await retailerDb.query('SELECT count(*)::int AS n FROM orders')).rows[0].n as number;
  const lockHash = createHash('sha256').update(await readFile(new URL('../packages/contracts/ucp/manifest.json', import.meta.url))).digest('hex');
  const result = { recordedAt: new Date().toISOString(), declaration, elapsedSeconds: (performance.now() - start) / 1000,
    requests, journeys, orderCount, refreshes, errors, catalog: { samples: latencies.length, p95Ms: percentile(latencies, .95), targetMs: 500 },
    synchronization: { mechanism: 'guest-owned polling; no callback inbox advertised', samples: synchronization.length, p95Ms: percentile(synchronization, .95), targetMs: 60000 },
    ucpLockManifestSha256: lockHash, passed: journeys > 0 && orderCount === journeys && !Object.keys(errors).length &&
      (percentile(latencies, .95) ?? Infinity) < 500 && (percentile(synchronization, .95) ?? Infinity) < 60000 };
  await mkdir(new URL('../.cache/release/', import.meta.url), { recursive: true });
  await writeFile(values.output!, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) process.exitCode = 1;
} finally {
  await api?.close(); await retailer.close(); await pool.end(); await retailerDb.end(); await pg.postgres.stop();
}
// embedded-postgres's beforeExit hook supplies zero; preserve a failed measurement after cleanup.
process.exit(process.exitCode ?? 0);
