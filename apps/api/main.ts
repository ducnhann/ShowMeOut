import {loadSecretsKey} from './source-secrets.ts';
import {productionGate} from './production-gate.ts';
import { database } from './db.ts';
import { authenticator } from './auth.ts';
import { apiServer } from './server.ts';
import { ScopeSchema } from '../../packages/contracts/catalog.ts';
import { fetchUcpProfile } from '../../packages/contracts/ucp/remote.ts';
import { allowsLoopback, retailerOperations, catalogSource,retailerCheckoutPolicy,retailerStorePolicies, retailerCodOrders } from './retailer.ts';
import { guestIdleMinutes } from '../../packages/contracts/guest-session.ts';

const unmet=productionGate(process.env);
if(unmet.length)throw new Error(unmet.join(', '));
const { DATABASE_URL, PUBLIC_ORIGIN, AUTH_ISSUER, AUTH_AUDIENCE, AUTH_CLIENT_IDS } = process.env;
if (!DATABASE_URL || !PUBLIC_ORIGIN || !AUTH_ISSUER || !AUTH_AUDIENCE || !AUTH_CLIENT_IDS) throw new Error('Managed auth/database configuration is required; no public demo-auth fallback');
if (new URL(PUBLIC_ORIGIN).protocol !== 'https:' || AUTH_AUDIENCE !== `${new URL(PUBLIC_ORIGIN).origin}/mcp`) throw new Error('HTTPS origin and exact MCP audience required');
guestIdleMinutes(); // A bad GUEST_IDLE_MINUTES fails at startup, not on every guest request.
function guestCleanupMinutes() {
  const raw = process.env.GUEST_CLEANUP_MINUTES?.trim(); if (!raw) return 15;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 1440) throw new Error('GUEST_CLEANUP_MINUTES must be a whole number of minutes from 0 (off) to 1440');
  return value;
}
guestCleanupMinutes();
const scope = ScopeSchema.parse({ tenant: process.env.TENANT_ID, environment: process.env.APP_ENVIRONMENT });
const subjectList=(value:string|undefined)=>value?.split(',').map(entry=>entry.trim()).filter(Boolean)??[];
const operatorSubjects=subjectList(process.env.AUTH_OPERATOR_SUBJECTS);
// Both lists seed the operators table; from then on the portal decides. At least one subject must be named, or nobody could ever
// approve anyone. A super admin is the one who may approve the rest.
const superAdminSubjects=subjectList(process.env.AUTH_SUPER_ADMIN_SUBJECTS);
if(!operatorSubjects.length&&!superAdminSubjects.length)throw new Error('AUTH_SUPER_ADMIN_SUBJECTS (or AUTH_OPERATOR_SUBJECTS) binding to this retailer scope is required');
const sourceKeys=loadSecretsKey(process.env);
const commerceEnabled = process.env.MCP_COMMERCE_DEMO === 'enabled';
const ucpCommerceEnabled = process.env.UCP_COMMERCE_DEMO === 'enabled';
if ((commerceEnabled || ucpCommerceEnabled) && (!process.env.RETAILER_ORIGIN || !process.env.RETAILER_TOKEN || !process.env.RETAILER_HOSTED_ORIGIN)) {
  throw new Error('Commerce demo requires RETAILER_ORIGIN, RETAILER_TOKEN and RETAILER_HOSTED_ORIGIN');
}
const feed=catalogSource(process.env);
const localRetailer=allowsLoopback(process.env,process.env.RETAILER_ORIGIN?.trim());
const retailer = commerceEnabled || ucpCommerceEnabled ? retailerOperations(process.env.RETAILER_ORIGIN!, process.env.RETAILER_TOKEN!, localRetailer,
  process.env.RETAILER_HOSTED_ORIGIN!.trim()) : undefined;
const pool = database(DATABASE_URL);
const policySource=catalogSource({RETAILER_ORIGIN:process.env.RETAILER_ORIGIN,RETAILER_TOKEN:process.env.RETAILER_TOKEN});
const platformProfileUrl = process.env.UCP_PLATFORM_PROFILE_URL?.trim();
const ucp = platformProfileUrl ? {
  platformProfileUrl,
  platformProfile: await fetchUcpProfile(platformProfileUrl) } : undefined;
if (ucpCommerceEnabled && !ucp) throw new Error('UCP_COMMERCE_DEMO requires a platform profile');
const app = apiServer(pool, { scope, sourceKeys, operatorSubjects, superAdminSubjects, origin: PUBLIC_ORIGIN, issuer: AUTH_ISSUER, catalogSource:feed, localCatalogSource:allowsLoopback(process.env,feed?.origin), guestShopping: commerceEnabled || ucpCommerceEnabled,
  checkoutPolicy:policySource?retailerCheckoutPolicy(policySource.origin,policySource.token,localRetailer):undefined,
  storePolicies:policySource?retailerStorePolicies(policySource.origin,policySource.token,localRetailer):undefined,
  codOrders:policySource?retailerCodOrders(policySource.origin,policySource.token,localRetailer):undefined,
  authenticate: authenticator({ issuer: AUTH_ISSUER, audience: AUTH_AUDIENCE, clients: AUTH_CLIENT_IDS.split(',').map(value => value.trim()).filter(Boolean) }), ucp,
  commerce: commerceEnabled ? { retailer: retailer! } : undefined,
  ucpCommerce: ucpCommerceEnabled ? { retailer: retailer!,
    clients: [] } : undefined,
  // Secret-filtered: route pattern, status, timing, error code and MCP method/tool name only (see RequestLogEntry).
  guestCleanupMinutes: guestCleanupMinutes(),
  requestLog: entry => console.log(JSON.stringify(entry)) });
await app.listen({ host: '127.0.0.1', port: 3100 });
console.log('ShowMeOut API listening on loopback:3100; put the configured HTTPS proxy in front');
for (const signal of ['SIGINT','SIGTERM'] as const) process.on(signal, () => { void app.close().then(() => pool.end()); });
