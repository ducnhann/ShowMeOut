import { randomUUID } from 'node:crypto';
import { localPostgres } from './local-postgres.ts';
import { database } from '../apps/api/db.ts';
import { authenticator } from '../apps/api/auth.ts';
import { apiServer } from '../apps/api/server.ts';
import { approveMapping } from '../apps/api/catalog.ts';
import { retailerServer, seedRetailer } from '../apps/mock-retailer/server.ts';
import { seedBuyer } from '../apps/mock-retailer/hosted.ts';
import { retailerOperations, catalogSource,retailerCheckoutPolicy } from '../apps/api/retailer.ts';
import { enqueueImport, runImportJob } from '../apps/worker/jobs.ts';
import { defaultMapping, MappingSchema, ScopeSchema } from '../packages/contracts/catalog.ts';
import { marketplaceRetailerItems } from '../packages/contracts/retailer-fixture.ts';
import { fetchUcpProfile } from '../packages/contracts/ucp/remote.ts';

const { PUBLIC_ORIGIN, AUTH_ISSUER, AUTH_AUDIENCE, AUTH_CLIENT_IDS } = process.env;
if (!PUBLIC_ORIGIN || !AUTH_ISSUER || !AUTH_AUDIENCE || !AUTH_CLIENT_IDS) throw new Error('PUBLIC_ORIGIN and managed Auth0 settings are required');
if (new URL(PUBLIC_ORIGIN).protocol !== 'https:' || AUTH_AUDIENCE !== `${new URL(PUBLIC_ORIGIN).origin}/mcp`) throw new Error('AUTH_AUDIENCE must be the public HTTPS origin plus /mcp');
const scope = ScopeSchema.parse({ tenant: process.env.TENANT_ID, environment: process.env.APP_ENVIRONMENT });
const operatorSubjects=process.env.AUTH_OPERATOR_SUBJECTS?.split(',').map(value=>value.trim()).filter(Boolean);
if(!operatorSubjects?.length)throw new Error('AUTH_OPERATOR_SUBJECTS binding to this retailer scope is required');
if (scope.environment === 'production') throw new Error('The local live stack cannot run as production');
const commerceEnabled = process.env.MCP_COMMERCE_DEMO === 'enabled';
const ucpCommerceEnabled = process.env.UCP_COMMERCE_DEMO === 'enabled';
const anyCommerce = commerceEnabled || ucpCommerceEnabled;
const mappingDefinition=(()=>{
  const raw=process.env.CATALOG_SOURCE_MAPPING?.trim();if(!raw)return defaultMapping;
  try{return MappingSchema.parse(JSON.parse(raw));}catch{throw new Error('Invalid trusted catalog mapping configuration');}
})();
const hostedOrigin = process.env.RETAILER_HOSTED_ORIGIN?.trim();
if (anyCommerce && !hostedOrigin) {
  throw new Error('Commerce demo requires RETAILER_HOSTED_ORIGIN');
}

try {
  const running = await fetch('http://127.0.0.1:3100/health', {
    headers: { host: new URL(PUBLIC_ORIGIN).host }, signal: AbortSignal.timeout(1000),
  });
  if (running.ok && (await running.json()).release === 'catalog-slice') {
    console.log('ShowMeOut is already running on port 3100. Stop that process before restarting with new code or .env values.');
    process.exit(0);
  }
  throw new Error('Port 3100 is occupied by another service');
} catch (error) {
  if (!(error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError'))) throw error;
}

const platformProfileUrl = process.env.UCP_PLATFORM_PROFILE_URL?.trim();
const ucp = platformProfileUrl ? {
  platformProfileUrl,
  platformProfile: await fetchUcpProfile(platformProfileUrl) } : undefined;
if (ucpCommerceEnabled && !ucp) throw new Error('UCP_COMMERCE_DEMO requires a platform profile');

const pg = await localPostgres();
if (Boolean(process.env.DEMO_BUYER_SUBJECT) !== Boolean(process.env.DEMO_BUYER_SECRET)) throw new Error('Set both optional retailer buyer credentials or neither');
const pool = database(pg.databaseUrl); const retailerDb = database(pg.retailerUrl);
const retailerToken = randomUUID();
const retailer = retailerServer(retailerDb, retailerToken, { hostedOrigin: anyCommerce ? hostedOrigin : undefined });
let api: ReturnType<typeof apiServer> | undefined; let refresh: NodeJS.Timeout | undefined; let refreshing = false;
try {
  await seedRetailer(retailerDb, marketplaceRetailerItems(anyCommerce ? hostedOrigin : undefined), 3);
  if (anyCommerce && process.env.DEMO_BUYER_SUBJECT && process.env.DEMO_BUYER_SECRET) await seedBuyer(retailerDb, process.env.DEMO_BUYER_SUBJECT!, process.env.DEMO_BUYER_SECRET!);
  const retailerOrigin = await retailer.listen({ host: '127.0.0.1', port: anyCommerce ? 3101 : 0 });
  const source=catalogSource({CATALOG_SOURCE_ORIGIN:process.env.CATALOG_SOURCE_ORIGIN,CATALOG_SOURCE_TOKEN:process.env.CATALOG_SOURCE_TOKEN,RETAILER_ORIGIN:retailerOrigin,RETAILER_TOKEN:retailerToken})!;
  const mapping = await approveMapping(pool, scope, mappingDefinition, 'local-live-bootstrap');
  await enqueueImport(pool, scope, mapping);
  await runImportJob(pool, scope, source.origin, source.token, true);
  const authenticate = authenticator({ issuer: AUTH_ISSUER, audience: AUTH_AUDIENCE,
    clients: AUTH_CLIENT_IDS.split(',').map(value => value.trim()).filter(Boolean) });
  const commerceRetailer = anyCommerce ? retailerOperations(retailerOrigin, retailerToken, true, hostedOrigin!) : undefined;
  api = apiServer(pool, { origin: PUBLIC_ORIGIN, issuer: AUTH_ISSUER, scope, operatorSubjects, authenticate, ucp, catalogSource:source, guestShopping: anyCommerce,
    checkoutPolicy:retailerCheckoutPolicy(retailerOrigin,retailerToken,true),
    commerce: commerceEnabled ? { retailer: commerceRetailer! } : undefined,
    ucpCommerce: ucpCommerceEnabled ? { retailer: commerceRetailer!, clients: [] } : undefined,
    requestLog: entry => console.log(JSON.stringify(entry)) });
  await api.listen({ host: '127.0.0.1', port: 3100 });
  refresh = setInterval(async () => {
    if (refreshing) return;
    refreshing = true;
    try { await enqueueImport(pool, scope, mapping); await runImportJob(pool, scope, source.origin, source.token, true); }
    catch (error) { console.error(error instanceof Error ? error.message : 'catalog_refresh_failed'); }
    finally { refreshing = false; }
  }, 5 * 60 * 1000);
  console.log('ShowMeOut is ready on http://127.0.0.1:3100 for the configured HTTPS tunnel. Press Ctrl+C to stop.');
  await new Promise<void>(resolve => {
    process.once('SIGINT', resolve); process.once('SIGTERM', resolve);
  });
} finally {
  if (refresh) clearInterval(refresh);
  await api?.close(); await retailer.close(); await pool.end(); await retailerDb.end(); await pg.postgres.stop();
}
