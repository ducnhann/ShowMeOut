import { guestIdleMinutes } from '../../packages/contracts/guest-session.ts';
import { boundHttpWork } from '../../packages/contracts/admission.ts';
import { admitShopping, guestOwner, issueGuestSession, scheduleGuestCleanup, ucpGuestClient } from './guest-shopping.ts';
import { createHash, randomUUID } from 'node:crypto';
import Fastify, { type FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z, ZodError } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { AppError } from '../../packages/contracts/errors.ts';
import { ScopeSchema, MappingSchema, type Scope } from '../../packages/contracts/catalog.ts';
import { mergeBounds, parseCatalogQuery } from '../../packages/contracts/search.ts';
import { approveMapping, catalogCategories, catalogImageOrigins, getCatalogItem, preview, searchCatalog } from './catalog.ts';
import { scoped } from './db.ts';
import { enqueueImport } from '../worker/jobs.ts';
import type { Principal } from './auth.ts';
import { acceptShopTerms, joinShop, ownShop, registerShop, registerShops, shopOwner } from './shops.ts';
import { admitted, kindOf } from './admin-gate.ts';
import { decideOperator, listOperators, operatorAccess, operatorHistory, requestAccess, RegistrationSchema, seedOperators, type Access } from './operators.ts';
import { registerUcp, type UcpConfig } from './ucp.ts';
import { registerMcpCommerce } from './mcp-commerce.ts';
import { dataTool, MCP_APP_VERSION, NO_MATCH_NOTICE, NO_PRICE_MATCH_NOTICE, productsView, productView, registerMcpApp, toolResult, viewTool } from './mcp-app.ts';
import type { RetailerCommerce } from './operations.ts';
import { registerUcpCommerce } from './ucp-commerce.ts';
import { commerceCapabilities } from '../../packages/contracts/ucp/commerce.ts';
import { commerceControls, setCommerceControl } from './commerce-controls.ts';
import type {CatalogSource,retailerCheckoutPolicy,retailerCodOrders,retailerStorePolicies} from './retailer.ts';
import {registerCodOrders,registerShopCheckoutAdmin,scheduleOrderSync} from './cod-orders.ts';
import {registerShopWebsite,type WebsiteReader} from './shop-website.ts';
import { registerRetailerAdmin } from './retailer-admin.ts';
import { operationsSummary } from './operations-summary.ts';
import { REQUEST_LIMIT_PER_MINUTE } from '../../packages/contracts/operations.ts';
import { PLATFORM_READ_ROUTES, registerPlatformAdmin } from './platform-admin.ts';
import { platformPolicy, platformPolicyTitle, platformPolicyVersion } from '../../packages/contracts/platform-policy.ts';

// One line per HTTP request, safe to keep: the route pattern (never the query or IDs), status, timing, error code and, for /mcp,
// the JSON-RPC method and tool name. Arguments, shoppingSession, continuation URLs, Authorization, cookies and buyer data are
// never read into it.
export type RequestLogEntry = { at: string; id: string; method: string; route: string; status: number; ms: number;
  error?: string; rpc?: { method: string; tool?: string }[]; toolErrors?: string[] };
const rpcCalls = (body: unknown) => (Array.isArray(body) ? body : [body]).slice(0, 10).flatMap(message => {
  const { method, params } = (message ?? {}) as { method?: unknown; params?: { name?: unknown } };
  if (typeof method !== 'string') return [];
  const safe = /^[a-z][\w/-]{0,63}$/i.test(method) ? method : 'invalid';
  const tool = safe === 'tools/call' ? (typeof params?.name === 'string' && /^[a-z_]{1,64}$/.test(params.name) ? params.name : 'invalid') : undefined;
  return [{ method: safe, ...(tool ? { tool } : {}) }];
});

// Server instructions: hosts give them to the model with the tool list. The commerce part keeps one session and one cart per
// conversation, checked out one seller at a time, which the tool descriptions repeat for hosts that ignore instructions.
const mcpInstructions = (commerce: boolean) => 'ShowMeOut searches the catalog of one synthetic retailer; prices and stock are snapshots the retailer rechecks.' +
  ' Use query for one product type and queries for several kinds in a single call. Omit both only to browse.' +
  ' If a search finds nothing, report that and stop. Do not retry with synonyms or offer unrelated products.' +
  ' Open the interactive shop with search_products once, using all requested terms in that call. Each model call opens a new card.' +
  ' For follow-ups use the results already returned or direct the shopper to Search inside the existing card. Do not repeat a successful search.' +
  ' An offer with buyAtShop is sold on that shop\'s own website: never put it in a cart. Give the shopper its shopPage link, unchanged, for the colour and size they chose;' +
  ' they order there and ShowMeOut does not see that order. An offer with saleBlocked is shown but cannot be bought right now: say so and give no link for it.' +
  ' Search understands Vietnamese and English: pass the shopper\'s own product words without translating them, and set language to the language they write in.' +
  (commerce ? ' Guest shopping: call start_shopping_session once when a cart is needed and no session exists. Call it with {}. Use search_products for product searches.' +
    ' Keep shoppingSession private, pass it to later tools including search_products and get_product, and never restart a valid session.' +
    ' A session has exactly one open cart: before adding items call get_active_cart; if it returns a cart, use replace_cart with all of its' +
    ' lines plus the new ones, otherwise create_cart. Never create a second cart. On revision_conflict read get_active_cart again and retry.' +
    ' The bill is split per seller: when the cart holds lines from several sellers, create one checkout per seller (create_checkout with its' +
    ' sellerId); each has its own retailer page. The buyer confirms each order on that retailer page; you never place it.' +
    ' With payOnDelivery that page is ShowMeOut\'s own: it holds the checkouts of every shop at once, so give one continueUrl. The buyer types the delivery details there,' +
    ' sees the full amount with delivery and orders; never ask for name, phone, address, email or the code in the chat. get_checkout returns the stage of the order; never state a fee, date or link it does not contain.' : '') +
  ' Before filtering by category, call list_categories and choose only category names it returns; a kind of product it does not list is' +
  ' not in this catalog. Never turn the shopper\'s own words into a category. For delivery, returns, payment, data or complaints call' +
  ' get_showmeout_policy and answer from ShowMeOut\'s terms; each shop\'s own delivery fee and return window are on its checkout page.';

import {reviewPull} from './source-approval.ts';
import {compareSnapshot} from './platform-sources.ts';
import {registerReadiness} from './readiness.ts';
import {registerShopVisibility} from './shop-visibility.ts';
import {fetchSnapshot} from './retailer.ts';
import {currentGeneration} from './catalog.ts';
import {registryResolver,staticResolver} from './catalog-sources.ts';
import type {SecretsKey} from './source-secrets.ts';
import {registerPlatformSources} from './platform-sources.ts';
import {registerIngest,registerKeys,storableBody} from './ingest.ts';
import {registerIngestAdmin} from './ingest-admin.ts';
import {registerOnboarding} from './onboarding.ts';
import {registerShopSource} from './shop-source.ts';
import {registerCatalogFile} from './catalog-file.ts';
import {registerSyncRuns} from './sync-runs.ts';
import {registerCatalogFeed} from './catalog-feed.ts';
export type ApiConfig = {
  sourceKeys?:SecretsKey;
  sourceRead?:typeof import('./retailer.ts').readJson;
  feedRead?:typeof import('./retailer.ts').readFeed;
  // How a shop's website is read when it is verified. Set by the demo, whose shop website runs on the same computer.
  websiteRead?:WebsiteReader;
  guestShopping?: boolean;
  origin: string; issuer: string; scope: Scope;
  authenticate: (authorization: string | undefined, scope: string) => Promise<Principal>;
  // Seeds for the operators table: these subjects start approved, the super admins with the right to approve the others.
  operatorSubjects?: string[];
  superAdminSubjects?: string[];
  // Hands a sample store to the person who signs in with its address. Only the demo stack sets it.
  claimDemoStore?:(authorization:string,subject:string)=>Promise<boolean>;
  ucp?: UcpConfig;
  catalogSource?: CatalogSource;
  // Set by a deployed API. Tests and the private live stack read their own feed over loopback.
  localCatalogSource?: boolean;
  // Deployment fixtures only. Registry-backed shops use encrypted credentials under ADR 0011.
  shopSources?: Record<string,CatalogSource>;
  checkoutPolicy?:ReturnType<typeof retailerCheckoutPolicy>;
  storePolicies?:ReturnType<typeof retailerStorePolicies>;
  codOrders?:ReturnType<typeof retailerCodOrders>;
  commerce?: { retailer: RetailerCommerce; buyerSubject?: string };
  ucpCommerce?: { retailer: RetailerCommerce; buyerSubject?: string; clients?: string[] };
  webCatalogReady?: () => Promise<boolean>;
  requestLog?: (entry: RequestLogEntry) => void;
  // Minutes between deletions of idle guest shopping while the server runs (default 15; 0 turns the timer off).
  guestCleanupMinutes?: number;
};
export function apiServer(pool: Pool, config: ApiConfig) {
  ScopeSchema.parse(config.scope);
  const registry=config.sourceKeys?registryResolver(pool,config.scope,config.sourceKeys,config.shopSources):undefined;
  const origin = new URL(config.origin);
  const operators=new Set(z.array(z.string().trim().min(1).max(200)).max(100).parse(config.operatorSubjects??[]));
  const superAdmins=new Set(z.array(z.string().trim().min(1).max(200)).max(100).parse(config.superAdminSubjects??[]));
  const verifiedAdmins=new WeakMap<FastifyRequest,Principal>();
  const access=new WeakMap<FastifyRequest,Access>();
  const adminPrincipal=(request:FastifyRequest)=>{const principal=verifiedAdmins.get(request);if(!principal)throw new AppError('operator_not_bound',403);return principal;};
  // The registered shop an approved operator works for; undefined for the retailer's own staff and the super admin.
  const shopOf=(request:FastifyRequest)=>{const standing=access.get(request);return standing?.role==='operator'&&standing.state==='approved'?standing.sellerId??undefined:undefined;};
  // A super admin decides who else may use the portal. Everyone else, approved or not, is refused those routes.
  const superAdminPrincipal=(request:FastifyRequest)=>{
    const principal=adminPrincipal(request);
    if(access.get(request)?.role!=='super_admin')throw new AppError('super_admin_required',403);
    return principal;
  };
  // The configured subjects are written as approved rows once, so the deployment's own operators keep working and the first super
  // admin exists before anyone signs in. It runs at most once per process and never blocks a request twice.
  let seeded:Promise<unknown>|undefined;
  const seedOnce=()=>seeded??=seedOperators(pool,config.scope,{operators:[...operators],superAdmins:[...superAdmins]})
    .catch((error:unknown)=>{seeded=undefined;throw error;});
  const guestRoute = (url: string) => url.split('?')[0] === '/mcp' || Boolean(config.guestShopping && config.ucpCommerce && url.startsWith('/ucp/'));
  const app = Fastify({ logger: false, bodyLimit: 65536, requestTimeout: 10000, trustProxy: false, genReqId: () => randomUUID() });
  const errorCodes = new WeakMap<FastifyRequest, string>(); const loggedInHandler = new WeakSet<FastifyRequest>();
  const startedAt = new WeakMap<FastifyRequest, number>();
  const log = (request: FastifyRequest, status: number, extra: Partial<RequestLogEntry> = {}) => {
    const error = errorCodes.get(request);
    config.requestLog?.({ at: new Date().toISOString(), id: request.id, method: request.method, route: request.routeOptions.url ?? '(unmatched)',
      status, ms: Math.round(performance.now() - startedAt.get(request)!), ...(error ? { error } : {}), ...extra });
  };
  app.setErrorHandler((error, request, reply) => {
    const busy = (error as { code?: string }).code === '55P03';
    // PostgreSQL cannot store a NUL character.
    const unstorable = ['22021', '22P05'].includes((error as { code?: string }).code ?? '');
    const code = busy ? 'shop_busy' : unstorable ? 'invalid_input' : error instanceof AppError ? error.code : error instanceof ZodError ? 'invalid_input' : 'internal_error';
    errorCodes.set(request, code);
    const status = busy ? 503 : unstorable ? 400 : error instanceof AppError ? error.status : error instanceof ZodError ? 400 : [400, 413, 415].find(known => known === (error as { statusCode?: number }).statusCode) ?? 500;
    const ucp = request.url.startsWith('/ucp/');
    if (status === 429) reply.header('retry-after', '60');
    if (busy) reply.header('retry-after', '5');
    if(status===401&&request.url.startsWith('/ingest/'))reply.header('www-authenticate','Bearer realm="ingest"');
    else if (status === 401 && !guestRoute(request.url)) reply.header('www-authenticate', `Bearer resource_metadata="${origin.origin}/.well-known/oauth-protected-resource/${ucp ? 'ucp' : 'admin'}"`);
    if (status === 403 && code === 'insufficient_scope') reply.header('www-authenticate', 'Bearer error="insufficient_scope"');
    if (ucp) {
      const capability = request.url.includes('/checkout-sessions') ? 'dev.ucp.shopping.checkout' : request.url.includes('/carts') ? 'dev.ucp.shopping.cart' :
        request.url.includes('/catalog/search') ? 'dev.ucp.shopping.catalog.search' : 'dev.ucp.shopping.catalog.lookup';
      void reply.code(status).send({ ucp: { version: '2026-08-25', status: 'error', capabilities: { [capability]: [{ version: '2026-08-25' }] } },
        messages: [{ type: 'error', code, content: code, severity: status >= 500 ? 'recoverable' : 'unrecoverable' }] });
    } else void reply.code(status).send({ error: code });
  });
  // Half of a character pair is valid JSON, but PostgreSQL stores it neither as text nor as JSON.
  // The CSV upload checks its own text and explains how to save the file.
  app.addHook('preValidation',async request=>{
    if(request.url.startsWith('/admin/')&&request.url.split('?')[0]!=='/admin/catalog-file'&&!storableBody(request.body))throw new AppError('invalid_input');
  });
  // Registered first so the timer also covers requests the admission hooks reject.
  if (config.requestLog) {
    app.addHook('onRequest', async request => { startedAt.set(request, performance.now()); });
    app.addHook('onResponse', async (request, reply) => { if (!loggedInHandler.has(request)) log(request, reply.statusCode); });
  }
  boundHttpWork(app, url => url.split('?')[0] === '/mcp' || Boolean(config.guestShopping && url.startsWith('/ucp/')));
  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
    if (request.headers.host !== origin.host || (request.headers.origin && request.headers.origin !== origin.origin)) throw new AppError('origin_denied', 403);
    reply.header('x-content-type-options', 'nosniff').header('cache-control', 'no-store');
    if (origin.protocol === 'https:') reply.header('strict-transport-security', 'max-age=31536000');
    // Stateless JSON transport: no standalone SSE stream or session to delete. Answer before body parsing, so an empty JSON DELETE
    // gets 405 rather than a parse error and a GET does not hold a stream open that tunnels without SSE support would break.
    if (request.url.split('?')[0] === '/mcp' && request.method !== 'POST') return reply.code(405).header('allow', 'POST').send({ error: 'method_not_allowed' });
    if (request.url.startsWith('/.well-known/') || request.url === '/health' || request.url === '/ready') return;
    const publicCatalog = Boolean(config.ucp && (request.url.startsWith('/ucp/catalog/') || request.url.split('?')[0] === '/ucp/categories'));
    if (guestRoute(request.url)) { await admitShopping(pool, config.scope, request.ip, request.url.split('?')[0] === '/mcp' ? 'mcp' : ucpGuestClient(config.ucp!.platformProfileUrl), 'request'); return; }
    if (!publicCatalog && !request.headers.authorization) throw new AppError('unauthorized', 401);
    if(request.routeOptions.url?.startsWith('/ingest/v1/'))return; // Separate per-key authentication and admission.
    const path=request.url.split('?')[0]!;
    if(/^\/admin(?:\/|$)/.test(path)){
      if(!operators.size&&!superAdmins.size)throw new AppError('operator_binding_required',403);
      // Asking for access, and reading one's own standing, are the only routes an unapproved signed-in person may use. Asking is
      // a POST but needs no write scope: it changes nothing but the request itself.
      const selfRoute=(request.method==='GET'&&path==='/admin/access')||(request.method==='POST'&&path==='/admin/access/request');
      const read=request.method==='GET'&&(['/admin/capabilities','/admin/source','/admin/mappings','/admin/checkout-policy','/admin/store-policies','/admin/channels','/admin/channels/history','/admin/sales','/admin/orders','/admin/cod-orders','/admin/complaints','/admin/notices','/admin/shop-checkout','/admin/shop-logo','/admin/shop-website','/admin/operations-summary','/admin/access','/admin/operators','/admin/operators/history','/admin/imports','/admin/commerce-controls','/admin/shopping-status',...PLATFORM_READ_ROUTES].includes(path)||['/admin/cod-orders/:id','/admin/complaints/:id','/admin/case-photos/:id','/admin/ingestion-keys','/admin/ingest-snapshots','/admin/catalog-file','/admin/catalog-file/:id/rows','/admin/catalog-source','/admin/catalog-source/removals','/admin/catalog-feed','/admin/onboarding-requests','/admin/platform/onboarding-requests','/admin/source-health','/admin/readiness','/admin/readiness/issues','/admin/readiness/issues.csv','/admin/platform/readiness','/admin/platform/review','/admin/sync-runs','/admin/sync-runs/:id/quarantine','/admin/sync-runs/:id/quarantine.csv','/admin/platform/sync-health','/admin/platform/shops/:shop/source-health','/admin/platform/shops/:shop/catalog-source'].includes(request.routeOptions.url??'')||/^\/admin\/(mappings|imports)\/[0-9a-f-]{36}$/i.test(path));
      // Auth0 proves who this is; the operators table says what they may do. A brand-new Auth0 account carries no role, so
      // demanding an Auth0 permission here would keep an approved operator out of their own workspace.
      const principal=await config.authenticate(request.headers.authorization,'');
      // A token that was issued with narrower rights stays narrow: a session granted catalog:read only cannot write, whatever
      // the operators table says. A token with no granted scope at all is identity, and the table alone decides.
      const needed=read||selfRoute?'catalog:read':'catalog:write';
      // Only this API's own scopes narrow a session. Auth0 also puts openid/profile/email in the scope of an account that has
      // no role, and reading those as "narrowed" refused every page of a newly approved operator with insufficient_scope.
      const granted=principal.scopes.filter(scope=>scope.startsWith('catalog:'));
      // Writing implies reading: a session that may change the catalog may also read what it changes.
      if(granted.length&&!granted.includes(needed)&&!(needed==='catalog:read'&&granted.includes('catalog:write')))throw new AppError('insufficient_scope',403);
      await seedOnce();
      const standing=await operatorAccess(pool,config.scope,principal.subject);
      if(!selfRoute&&standing?.state!=='approved')throw new AppError('operator_not_bound',403);
      if(standing)access.set(request,standing);
      // Each kind of person reaches only their own routes (apps/api/admin-gate.ts); an unknown path is left to answer 404.
      if(request.routeOptions.url&&!admitted(request.method,request.routeOptions.url,standing))
        throw new AppError(kindOf(standing)==='shop'?'shop_scope_forbidden':'admin_route_forbidden',403);
      verifiedAdmins.set(request,principal);
    }
    // Everyone in the Portal reaches this API from the Portal's own address, so an operator is counted by account instead.
    const operator = verifiedAdmins.get(request)?.subject;
    const client = createHash('sha256').update(operator ? 'operator:' + operator : request.ip).digest('hex');
    const allowed = await scoped(pool, config.scope, async db => {
      await db.query("DELETE FROM request_limits WHERE window_start<now()-interval '2 minutes'");
      const row = await db.query(`INSERT INTO request_limits VALUES ($1,$2,$3,date_trunc('minute',now()),1)
        ON CONFLICT(tenant_id,environment,client_key,window_start) DO UPDATE SET requests=request_limits.requests+1 RETURNING requests`, [config.scope.tenant, config.scope.environment, client]);
      return row.rows[0].requests <= REQUEST_LIMIT_PER_MINUTE;
    });
    if (!allowed) { reply.header('retry-after', '60'); throw new AppError('rate_limited', 429); }
  });
  const shopOperator=(r:FastifyRequest)=>{
    const seller=shopOf(r);
    if(!seller)throw new AppError('shop_scope_forbidden',403);
    return {seller,actor:adminPrincipal(r).subject};
  };
  registerIngest(app,pool,config.scope);
  registerKeys(app,pool,config.scope,shopOperator);
  registerIngestAdmin(app,pool,config.scope,shopOperator,r=>superAdminPrincipal(r).subject);
  registerCatalogFile(app,pool,config.scope,shopOperator);
  registerSyncRuns(app,pool,config.scope,shopOperator,superAdminPrincipal);
  registerReadiness(app,pool,config.scope,shopOperator,superAdminPrincipal,config.storePolicies);
  registerShopVisibility(app,pool,config.scope,shopOperator,config.storePolicies);
  registerShopWebsite(app,pool,config.scope,shopOperator,config.websiteRead);
  registerShopCheckoutAdmin(app,pool,config.scope,shopOperator,config.codOrders);
  registerOnboarding(app,pool,config.scope,shopOperator,r=>superAdminPrincipal(r).subject);
  app.get('/health', async () => ({ status: 'ok', release: 'catalog-slice', mcpAuth: 'none', commerce: config.commerce ? 'demo_enabled' : 'blocked', ucpCommerce: config.ucpCommerce ? 'demo_enabled' : 'blocked' }));
  app.get('/ready', async (_request, reply) => {
    if (config.webCatalogReady) {
      if (!await config.webCatalogReady()) return reply.code(503).send({ status: 'catalog_not_ready' });
    } else await pool.query('SELECT 1');
    return { status: 'ready' };
  });
  const metadata = () => ({ resource: `${origin.origin}/admin`, authorization_servers: [config.issuer],
    scopes_supported: ['catalog:read','catalog:write'], bearer_methods_supported: ['header'] });
  app.get('/.well-known/oauth-protected-resource/admin', metadata);
  if (config.ucpCommerce && !config.guestShopping) app.get('/.well-known/oauth-protected-resource/ucp', () => ({ ...metadata(), resource: `${origin.origin}/ucp`, scopes_supported: ['commerce:write'] }));
  app.get('/admin/capabilities', async request => {
    adminPrincipal(request);
    return { catalog: { state: 'enabled', backend:config.catalogSource?'snapshot_http':'synthetic',
      ...(config.catalogSource?{sourceOrigin:config.catalogSource.origin,commerceCompatibility:config.commerce||config.ucpCommerce?'retailer_validated_at_mutation':'catalog_only'}:{}) }, commerce: config.commerce ? { state: 'demo_enabled', backend: 'synthetic' } :
      { state: 'blocked', reason: 'commerce_demo_not_configured' }, commerceControls: await commerceControls(pool, config.scope), ucp: config.ucp ? { state: 'enabled', capabilities: ['dev.ucp.shopping.catalog.search', 'dev.ucp.shopping.catalog.lookup', ...(config.ucpCommerce ? commerceCapabilities : [])] } : { state: 'blocked', reason: 'platform_client_not_configured' } };
  });
  app.get('/admin/commerce-controls', async request => {
    adminPrincipal(request);
    return { controls: await commerceControls(pool, config.scope) };
  });
  app.get('/admin/shopping-status', async request => {
    adminPrincipal(request);
    return scoped(pool, config.scope, async db => ({
      sessions: (await db.query('SELECT count(*)::int AS retained,count(*) FILTER(WHERE expires_at>now())::int AS active FROM guest_sessions')).rows[0],
      operations: (await db.query('SELECT state,count(*)::int AS count FROM operation_intents GROUP BY state')).rows,
      admission: (await db.query('SELECT count(*)::int AS buckets,COALESCE(max(requests),0)::int AS busiest_bucket FROM shopping_limits')).rows[0],
      limits: { retainedSessions: 10000, retainedOperations: 50000, activeDispatches: 12, admissionBuckets: 4096 },
    }));
  });
  app.get('/admin/operations-summary', async request => {
    adminPrincipal(request);
    z.object({}).strict().parse(request.query);
    return operationsSummary(pool, config.scope);
  });
  app.put('/admin/commerce-controls', async request => {
    const principal = adminPrincipal(request);
    await setCommerceControl(pool, config.scope, request.body, `${principal.client}:${principal.subject}`);
    return { controls: await commerceControls(pool, config.scope) };
  });
  app.post('/admin/mappings/preview', async request => {
    adminPrincipal(request);
    const body=z.object({ items:z.array(z.unknown()).max(100),mapping:MappingSchema.optional() }).strict().parse(request.body);
    return preview(body.items,body.mapping);
  });
  app.post('/admin/mappings', async request => {
    const principal = adminPrincipal(request);
    const seller = shopOf(request);
    const {sourceId}=z.strictObject({sourceId:z.uuid().optional()}).parse(request.query);
    const record=seller&&registry?await registry.shopSource(seller,sourceId):undefined;
    if(sourceId&&!record)throw new AppError('source_not_found',404);
    if(record&&['push_api','file_upload','file_feed'].includes(record.kind))throw new AppError('standard_mapping_required',409);
    if(seller&&!record&&!config.shopSources?.[seller])throw new AppError('source_not_configured',409);
    if(record&&!['active','draft'].includes(record.state))throw new AppError('source_superseded',409);
    return { id: await approveMapping(pool, config.scope, request.body, `${principal.client}:${principal.subject}`,seller,record?.id,record?.configVersion) };
  });
  app.post('/admin/imports', async request => {
    adminPrincipal(request);
    const body = z.object({ mappingId: z.string().uuid() }).strict().parse(request.body);
    const seller=shopOf(request);
    if(seller&&registry){
      const mapping=await scoped(pool,config.scope,async db=>(await db.query(`SELECT m.definition,m.source_id,c.created_by FROM mappings m
        JOIN catalog_sources c ON c.id=m.source_id WHERE m.id=$1 AND m.seller_id=$2`,[body.mappingId,seller])).rows[0]);
      if(!mapping)throw new AppError('mapping_not_found',404);
      if(mapping.created_by==='static-fixture' && config.shopSources?.[seller])
        return {id:await enqueueImport(pool,config.scope,body.mappingId,seller)};
      const record=await registry.getSource(seller,mapping.source_id);
      if(!record||record.kind!=='retailer_rest')throw new AppError('mapping_not_found',404);
      if(record.state==='draft'){
        const generation=await currentGeneration(pool,config.scope,seller);
        if(generation!==0)throw new AppError('replacement_required',409);
        const from=await registry.resolveSource(record.id,seller,record.configVersion);
        if(from.kind!=='retailer_rest'||!from.secret)throw new AppError('source_not_configured',409);
        const data=await fetchSnapshot(from.config.origin,from.secret.token,false,config.sourceRead);
        const verification=await compareSnapshot(pool,config.scope,seller,data,MappingSchema.parse(mapping.definition));
        // Nothing is published yet, so a bad row is quarantined as it is for a file or a push.
        if(verification.refusal)throw new AppError(verification.refusal,409);
        return reviewPull(pool,config.scope,record,body.mappingId,adminPrincipal(request).subject,data,generation,[]);
      }
    }
    return { id: await enqueueImport(pool, config.scope, body.mappingId,seller) };
  });
  app.get('/admin/imports', async request => {
    adminPrincipal(request);
    z.object({}).strict().parse(request.query);
    // Each source's own imports: a registered shop's, or the shared feed's for everyone else.
    const shop = shopOf(request) ?? null;
    return scoped(pool, config.scope, async db => ({ catalog: (shop ? await db.query('SELECT generation,source_revision,activated_at FROM shop_catalogs WHERE seller_id=$1', [shop]) : await db.query('SELECT generation,source_revision,activated_at FROM catalogs')).rows[0] ?? null,
      imports: (await db.query('SELECT id,mapping_id,generation,source_revision,received,accepted,quarantined,created_at FROM imports WHERE seller_id IS NOT DISTINCT FROM $1 ORDER BY created_at DESC LIMIT 20', [shop])).rows,
      jobs: (await db.query('SELECT id,mapping_id,state,attempts,error_code,available_at FROM jobs WHERE seller_id IS NOT DISTINCT FROM $1 ORDER BY available_at DESC LIMIT 20', [shop])).rows,
      quarantine: (await db.query(`SELECT q.import_id,q.source_id,q.reason FROM quarantine q
        JOIN imports i ON (i.tenant_id,i.environment,i.id)=(q.tenant_id,q.environment,q.import_id) WHERE i.seller_id IS NOT DISTINCT FROM $1
        ORDER BY i.created_at DESC,q.source_id LIMIT 100`, [shop])).rows,
      // Complete reason counts for the latest import, independent of the record list's limit.
      quarantineReasons: (await db.query(`SELECT q.reason,count(*)::int AS count FROM quarantine q
        WHERE q.import_id=(SELECT id FROM imports WHERE seller_id IS NOT DISTINCT FROM $1 ORDER BY created_at DESC LIMIT 1) GROUP BY q.reason ORDER BY count DESC,q.reason LIMIT 50`, [shop])).rows }));
  });
  // Portal access: anyone signed in can read their own standing and ask once; only a super admin sees or decides the others.
  app.get('/admin/access', async request => {
    const principal = adminPrincipal(request);
    z.object({}).strict().parse(request.query);
    let standing = access.get(request);
    // A sample store's owner signs in for the first time: the store becomes theirs (apps/api/demo-store-owners.ts).
    if ((!standing || standing.state !== 'approved' && !standing.sellerId) && await config.claimDemoStore?.(request.headers.authorization!, principal.subject))
      standing = await operatorAccess(pool, config.scope, principal.subject);
    // Someone may have registered a shop, been refused, and work for another shop now: only the shop they stand for belongs here.
    const own = standing?.sellerId ? await ownShop(pool, config.scope, principal.subject) : undefined;
    const registration = own?.sellerId === standing?.sellerId ? own : undefined;
    return { subject: principal.subject, access: standing ?? null, ...(registration ? { registration } : {}) };
  });
  app.post('/admin/access/request', async request => {
    const principal = adminPrincipal(request);
    // A registration that names a shop code registers a new shop ("Become a seller"); the older form only asks for access.
    const body = request.body && typeof request.body === 'object' && ('shopCode' in request.body || 'acceptTerms' in request.body) ? request.body : undefined;
    if (body) { await registerShop(pool, config.scope, principal.subject, body); return { access: await operatorAccess(pool, config.scope, principal.subject) }; }
    // Joining an active shop as staff: the shop's owner approves it under Portal access.
    if (request.body && typeof request.body === 'object' && 'joinShop' in request.body) {
      await joinShop(pool, config.scope, principal.subject, request.body); return { access: await operatorAccess(pool, config.scope, principal.subject) };
    }
    return { access: await requestAccess(pool, config.scope, principal.subject, RegistrationSchema.parse(request.body ?? {})) };
  });
  // Staff: the super admin sees and decides everyone; a shop's owner only the staff of that shop (shopStaffAdmin refuses anyone else).
  const staffScope = async (request: FastifyRequest) => {
    const shop = shopOf(request);
    if (!shop) { superAdminPrincipal(request); return undefined; }
    const principal = adminPrincipal(request);
    if (!(await shopOwner(pool, config.scope, shop, principal.subject))) throw new AppError('shop_owner_required', 403);
    return shop;
  };
  app.post('/admin/shop-terms', async request => {
    const shop = shopOf(request);
    if (!shop) throw new AppError('shop_scope_forbidden', 403);
    return acceptShopTerms(pool, config.scope, shop, adminPrincipal(request).subject, request.body);
  });
  app.get('/admin/operators', async request => {
    const shop = await staffScope(request);
    z.object({}).strict().parse(request.query);
    return listOperators(pool, config.scope, shop);
  });
  app.get('/admin/operators/history', async request => {
    const shop = await staffScope(request);
    z.object({}).strict().parse(request.query);
    return operatorHistory(pool, config.scope, 20, shop);
  });
  app.put('/admin/operators', async request => {
    const shop = await staffScope(request);
    const principal = adminPrincipal(request);
    return { access: await decideOperator(pool, config.scope, request.body, { subject: principal.subject, label: `${principal.client}:${principal.subject}` }, shop) };
  });
  registerPlatformSources(app,pool,config.scope,superAdminPrincipal,
    registry,config.sourceRead);
  let orderSync:ReturnType<typeof scheduleOrderSync>|undefined;
  registerCodOrders(app,pool,config.scope,request=>{adminPrincipal(request);return access.get(request)!},config.codOrders,()=>void orderSync?.run());
  if(config.codOrders){
    const client=config.codOrders;
    app.addHook('onReady',async()=>{orderSync=scheduleOrderSync(pool,config.scope,client,30000,
      ()=>config.requestLog?.({at:new Date().toISOString(),id:randomUUID(),method:'TIMER',route:'order-sync',status:500,ms:0,error:'order_sync_failed'}))});
    app.addHook('onClose',async()=>{await orderSync?.stop()});
  }
  registerPlatformAdmin(app,pool,config.scope,superAdminPrincipal);
  registerShops(app,pool,config.scope,superAdminPrincipal,registry);
  registerShopSource(app,pool,config.scope,shopOperator,registry,config.sourceRead);
  registerCatalogFeed(app,pool,config.scope,shopOperator,registry,config.feedRead);
  registerRetailerAdmin(app,pool,config.scope,adminPrincipal,staticResolver(config.catalogSource,config.shopSources),config.checkoutPolicy,config.storePolicies,shopOf,registry,config.sourceRead,config.localCatalogSource);
  app.route({ method: ['GET','POST','DELETE'], url: '/mcp', handler: async (request, reply) => {
    // The server version names the view too, for hosts that key their cached views by server version rather than by URI.
    const server = new McpServer({ name: 'showmeout', version: `0.1.0-view.${MCP_APP_VERSION}` }, { instructions: mcpInstructions(Boolean(config.commerce)) });
    const toolErrors: string[] = []; const onError = (code: string) => { toolErrors.push(code); };
    const result = toolResult('catalog_unavailable', onError);
    registerMcpApp(server, () => catalogImageOrigins(pool, config.scope));
    // With guest commerce on, catalog tools also take the shopping session, so the view rendering their results acts on the
    // same session (and cart) as Claude. It is only checked, never echoed: catalog results are identical with or without it.
    const sessionArg = config.commerce ? { shoppingSession: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional() } : {};
    const checkSession = async (session: unknown) => { if (session !== undefined) await guestOwner(pool, config.scope, 'mcp', session); };
    const searchLimit = z.number().int().min(1).max(50);
    const searchInput = z.object({ query: z.string().max(200).optional().describe('Product words for one search, e.g. dress. Omit when using queries.'), queries: z.array(z.string().trim().min(1).max(200)).min(1).max(5).optional(),
        limit: searchLimit.default(10).describe('Maximum products per query; every size, colour and seller offer of each product is returned'),
        minPrice: z.number().int().min(0).optional().describe('Only offers priced at least this many VND'),
        maxPrice: z.number().int().min(0).optional().describe('Only offers priced at most this many VND'),
        categories: z.array(z.string().trim().min(1).max(40)).min(1).max(6).optional()
          .describe('Keep only products of these categories or types, exactly as list_categories names them. Call list_categories first; never pass a word the shopper said unless list_categories returned it. It may be passed on its own, with no query') }).strict();
    // Only the card reads it, to show itself in the language the shopper writes in.
    const languageArg = { language: z.enum(['vi', 'en']).optional().describe('The language the shopper writes in; the card is shown in it') };
    const search = async (args: z.infer<typeof searchInput>) => {
      const { query, queries, limit, minPrice, maxPrice, categories } = args;
      // An omitted query browses like an empty search. Accept a repeated term but never discard a distinct filter.
      if (queries && query?.trim() && !queries.includes(query.trim())) throw new AppError('invalid_search');
      // A category is only ever one the catalog really has: a word the model made up from the shopper's request is sent back with
      // the real list, instead of quietly returning nothing.
      if (categories?.length) {
        const real = await catalogCategories(pool, config.scope);
        const known = new Set(real.categories.flatMap(entry => [entry.name, ...entry.types.map(type => type.name)]));
        const unknown = categories.filter(name => !known.has(name.trim().toLowerCase()));
        if (unknown.length) return { groups: (queries ?? [query ?? '']).map(text => ({ query: text, items: [] })),
          notice: `unknown_category: ${unknown.join(', ')} is not a category of this catalog. Call list_categories and choose among: ${real.categories.map(entry => entry.name).join(', ') || 'none'}.` };
      }
      const price = { ...(minPrice === undefined ? {} : { min: minPrice }), ...(maxPrice === undefined ? {} : { max: maxPrice }) };
      const bounded = (text: string) => Object.keys(price).length > 0 || Object.keys(mergeBounds(parseCatalogQuery(text))).length > 0;
      try {
      if (queries === undefined) {
        const items = await searchCatalog(pool, config.scope, query ?? '', limit, 'claude', price, categories ?? []);
        return items.length || !bounded(query ?? '') ? items : { groups: [{ query: query ?? '', items }], notice: NO_PRICE_MATCH_NOTICE };
      }
      const groups = [];
      for (const each of queries) groups.push({ query: each, items: await searchCatalog(pool, config.scope, each, limit, 'claude', price, categories ?? []) });
      if (groups.every(group => group.items.length === 0) && queries.some(bounded)) return { groups, notice: NO_PRICE_MATCH_NOTICE };
      return { groups };
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== 'channel_disabled') throw error;
        return { groups: (queries ?? [query ?? '']).map(query => ({query,items:[]})), notice: 'channel_disabled: Retailer disabled MCP discovery. Products are hidden until the retailer enables this channel.' };
      }
    };
    const searchHint = (value: Awaited<ReturnType<typeof search>>) => 'notice' in value ? value.notice : ('groups' in value ? value.groups.every(group => group.items.length === 0) : value.length === 0) ? NO_MATCH_NOTICE : undefined;
    const searchHelp = 'Search with {"query":"dress"} for one product type or {"queries":["shirts","trousers"]} for several. Omit both only to browse. Freshness is shown; guest shopping tools are available when the synthetic commerce demo is enabled. Pass either query, or queries (up to 5) when the shopper asks for several kinds of products in one message (for example shirts and trousers): one call returns one result grouped by query, so everything picked goes into the same cart. Keep the colour and price conditions the shopper states in the query itself ("black jeans", "tee over 200k", "polo shirt under 300k"); the price is applied as a bound, not searched as a word. For one price limit across all queries pass minPrice/maxPrice in VND. If it finds nothing, this shop does not sell the item: tell the shopper and stop, do not retry with other words.';
    // Older Claude connections still send the first search to the session opener. Keep {} session-only.
    if (config.commerce) {
      server.registerTool('start_shopping_session', {
        title: 'Start guest shopping', annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
        description: 'For cart operations only, call with {} if no session exists. Use search_products to open the shop. Search fields here are for legacy clients only. Reuse the session until shopping_session_expired (' + guestIdleMinutes() + ' idle minutes). Buyer information is collected only on the retailer page.',
        inputSchema: searchInput.extend({ limit: searchLimit.optional() }),
      }, args => {
        const sessionResult = toolResult('commerce_unavailable', onError);
        const issue = () => issueGuestSession(pool, config.scope, 'mcp', request.ip);
        if (!Object.keys(args).length) return sessionResult(issue);
        return sessionResult(async () => {
          const results = await search(searchInput.parse(args));
          return { ...await issue(), results };
        }, value => productsView(value.results), value => searchHint(value.results));
      });
    }
    server.registerTool('search_products', {
      title: 'Search products', description: 'Open the interactive shop. Call once for the initial request. For refinements use the search box in the same card. ' +
        (config.commerce ? 'Pass shoppingSession if already available. ' : '') + searchHelp,
      inputSchema: searchInput.extend({ ...languageArg, ...sessionArg }),
      annotations: { readOnlyHint: true, openWorldHint: false }, ...viewTool,
    }, args => result(async () => {
      await checkSession((args as { shoppingSession?: string }).shoppingSession);
      return search(args);
    }, productsView, searchHint));
    server.registerTool('get_product', {
      title: 'Product details', description: 'Retrieve a canonical sellable variant by the ID returned by search_products. Stale commercial values are suppressed.' +
        (config.commerce ? ' Pass the shoppingSession from start_shopping_session when you have one.' : ''),
      inputSchema: z.object({ id: z.string().uuid(), ...sessionArg }).strict(), annotations: { readOnlyHint: true, openWorldHint: false }, ...dataTool,
    }, args => result(async () => {
      await checkSession((args as { shoppingSession?: string }).shoppingSession);
      return getCatalogItem(pool, config.scope, args.id, 'claude');
    }, productView));
    server.registerTool('list_categories', {
      title: 'Shop categories', description: 'List the categories this catalog really has right now (ShowMeOut taxonomy, anchored to the Google Product Taxonomy), each with its number of products, the specific types inside it and the occasions those products suit. Call it before using categories in search_products, and choose only names it returns: never turn the shopper\'s own words into a category. No shopping session is needed.' +
        (config.commerce ? ' Pass the shoppingSession from start_shopping_session when you have one.' : ''),
      inputSchema: z.object({ ...sessionArg }).strict(), annotations: { readOnlyHint: true, openWorldHint: false },
    }, args => result(async () => {
      await checkSession((args as { shoppingSession?: string }).shoppingSession);
      return catalogCategories(pool, config.scope, 'claude');
    }, value => value, value => value.total ? `${value.categories.length} categories with ${value.total} products. Choose among these names only.` : 'This catalog has no products right now.'));
    server.registerTool('get_showmeout_policy', {
      title: 'ShowMeOut terms', description: 'Read ShowMeOut\'s own terms: what the platform does, orders and payment, prices, delivery and returns (who is responsible), data, the assistant and complaints. Call it when the shopper asks about delivery, returns, payment, privacy or who to contact, and answer only from this text. Each shop\'s own delivery fee, return window and contact are shown on that shop\'s checkout page, not here.',
      inputSchema: z.object({ ...sessionArg }).strict(), annotations: { readOnlyHint: true, openWorldHint: false },
    }, () => result(async () => ({ title: platformPolicyTitle, version: platformPolicyVersion, sections: platformPolicy }), value => value,
      value => `${value.title} (${value.version}). Quote them; each shop's own terms are on its checkout page.`));
    if (config.commerce) registerMcpCommerce(server, pool, config.scope, config.commerce.retailer, request.ip, onError);
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
    await server.connect(transport);
    reply.hijack();
    reply.raw.setHeader('cache-control', 'no-store');
    reply.raw.setHeader('x-content-type-options', 'nosniff');
    reply.raw.setHeader('x-request-id', request.id);
    try { await transport.handleRequest(request.raw, reply.raw, request.body); }
    finally {
      await server.close();
      // The reply is hijacked, so Fastify's onResponse hook does not cover it; log here once the transport has answered.
      if (config.requestLog) { loggedInHandler.add(request); log(request, reply.raw.statusCode, { rpc: rpcCalls(request.body), ...(toolErrors.length ? { toolErrors } : {}) }); }
    }
  } });
  if (config.ucp) registerUcp(app, pool, config.scope, origin.origin, config.ucp, Boolean(config.ucpCommerce));
  if (config.ucpCommerce) {
    if (!config.ucp || (!config.guestShopping && !config.ucpCommerce.clients?.length)) throw new Error('UCP commerce requires a platform profile and separate authorized clients');
    registerUcpCommerce(app, pool, config.scope, origin.origin, config.ucp, config.ucpCommerce, config.authenticate, config.guestShopping);
  }
  // ShowMeOut extension, not a UCP capability (UCP 2026-08-25 has no category listing, so the pinned profile is unchanged): the
  // categories the catalog really has, for the web agent to choose among before it searches. Same platform and channel gates as search.
  if (config.ucp) app.get('/ucp/categories', async (request, reply) => {
    if (request.headers['ucp-agent'] !== `profile="${config.ucp!.platformProfileUrl}"`) throw new AppError('unsupported_platform');
    const requestId = request.headers['request-id'];
    if (typeof requestId !== 'string' || !requestId || requestId.length > 128) throw new AppError('invalid_request');
    z.object({}).strict().parse(request.query ?? {});
    return reply.header('cache-control', 'no-store').send(await catalogCategories(pool, config.scope, 'web_agent'));
  });
  if (config.guestShopping && config.ucpCommerce && config.ucp) app.post('/ucp/shopping-sessions', async request => {
    if (request.headers['ucp-agent'] !== `profile="${config.ucp!.platformProfileUrl}"`) throw new AppError('unsupported_platform');
    z.object({}).strict().parse(request.body ?? {});
    const proof = z.string().regex(/^[A-Za-z0-9_-]{43}$/).parse(request.headers['x-shopping-session']);
    const issued = await issueGuestSession(pool, config.scope, ucpGuestClient(config.ucp!.platformProfileUrl), request.ip, proof);
    return { expiresAt: issued.expiresAt };
  });
  if (config.guestShopping && config.guestCleanupMinutes !== 0) {
    let cleanup: ReturnType<typeof scheduleGuestCleanup> | undefined;
    app.addHook('onReady', async () => { cleanup = scheduleGuestCleanup(pool, config.scope, (config.guestCleanupMinutes ?? 15) * 60000,
      () => config.requestLog?.({ at: new Date().toISOString(), id: randomUUID(), method: 'TIMER', route: 'guest-cleanup', status: 500, ms: 0, error: 'guest_cleanup_failed' })); });
    app.addHook('onClose', async () => { await cleanup?.stop(); });
  }
  return app;
}
