import { boundHttpWork } from '../../packages/contracts/admission.ts';
import { admitShopping, issueGuestSession, ucpGuestClient } from './guest-shopping.ts';
import { createHash } from 'node:crypto';
import Fastify from 'fastify';
import type { Pool } from 'pg';
import { z, ZodError } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { AppError } from '../../packages/contracts/errors.ts';
import { ScopeSchema, type Scope } from '../../packages/contracts/catalog.ts';
import { approveMapping, getCatalogItem, preview, searchCatalog } from './catalog.ts';
import { scoped } from './db.ts';
import { enqueueImport } from '../worker/jobs.ts';
import type { Principal } from './auth.ts';
import { registerUcp, type UcpConfig } from './ucp.ts';
import { registerMcpCommerce } from './mcp-commerce.ts';
import { appToolMeta, productsView, productView, registerMcpApp } from './mcp-app.ts';
import type { RetailerCommerce } from './operations.ts';
import { registerUcpCommerce } from './ucp-commerce.ts';
import { commerceCapabilities } from '../../packages/contracts/ucp/commerce.ts';
import { commerceControls, setCommerceControl } from './commerce-controls.ts';

export type ApiConfig = {
  guestShopping?: boolean;
  origin: string; issuer: string; scope: Scope;
  authenticate: (authorization: string | undefined, scope: string) => Promise<Principal>;
  ucp?: UcpConfig;
  commerce?: { retailer: RetailerCommerce; buyerSubject?: string };
  ucpCommerce?: { retailer: RetailerCommerce; buyerSubject?: string; clients?: string[] };
};
export function apiServer(pool: Pool, config: ApiConfig) {
  ScopeSchema.parse(config.scope);
  const origin = new URL(config.origin);
  const guestRoute = (url: string) => url.split('?')[0] === '/mcp' || Boolean(config.guestShopping && config.ucpCommerce && url.startsWith('/ucp/'));
  const app = Fastify({ logger: false, bodyLimit: 65536, requestTimeout: 10000, trustProxy: false });
  app.setErrorHandler((error, request, reply) => {
    const code = error instanceof AppError ? error.code : error instanceof ZodError ? 'invalid_input' : 'internal_error';
    const status = error instanceof AppError ? error.status : error instanceof ZodError ? 400 : (error as { statusCode?: number }).statusCode === 413 ? 413 : (error as { statusCode?: number }).statusCode === 400 ? 400 : 500;
    const ucp = request.url.startsWith('/ucp/');
    if (status === 429) reply.header('retry-after', '60');
    if (status === 401 && !guestRoute(request.url)) reply.header('www-authenticate', `Bearer resource_metadata="${origin.origin}/.well-known/oauth-protected-resource/${ucp ? 'ucp' : 'admin'}"`);
    if (status === 403 && code === 'insufficient_scope') reply.header('www-authenticate', 'Bearer error="insufficient_scope"');
    if (ucp) {
      const capability = request.url.includes('/checkout-sessions') ? 'dev.ucp.shopping.checkout' : request.url.includes('/carts') ? 'dev.ucp.shopping.cart' :
        request.url.includes('/catalog/search') ? 'dev.ucp.shopping.catalog.search' : 'dev.ucp.shopping.catalog.lookup';
      void reply.code(status).send({ ucp: { version: '2026-08-25', status: 'error', capabilities: { [capability]: [{ version: '2026-08-25' }] } },
        messages: [{ type: 'error', code, content: code, severity: status >= 500 ? 'recoverable' : 'unrecoverable' }] });
    } else void reply.code(status).send({ error: code });
  });
  boundHttpWork(app, url => url.split('?')[0] === '/mcp' || Boolean(config.guestShopping && url.startsWith('/ucp/')));
  app.addHook('onRequest', async (request, reply) => {
    if (request.headers.host !== origin.host || (request.headers.origin && request.headers.origin !== origin.origin)) throw new AppError('origin_denied', 403);
    reply.header('x-content-type-options', 'nosniff').header('cache-control', 'no-store');
    if (origin.protocol === 'https:') reply.header('strict-transport-security', 'max-age=31536000');
    // Stateless JSON transport: no standalone SSE stream or session to delete. Answer before body parsing, so an empty JSON DELETE
    // gets 405 rather than a parse error and a GET does not hold a stream open that tunnels without SSE support would break.
    if (request.url.split('?')[0] === '/mcp' && request.method !== 'POST') return reply.code(405).header('allow', 'POST').send({ error: 'method_not_allowed' });
    if (request.url.startsWith('/.well-known/') || request.url === '/health' || request.url === '/ready') return;
    const publicCatalog = Boolean(config.ucp && request.url.startsWith('/ucp/catalog/'));
    if (guestRoute(request.url)) { await admitShopping(pool, config.scope, request.ip, request.url.split('?')[0] === '/mcp' ? 'mcp' : ucpGuestClient(config.ucp!.platformProfileUrl), 'request'); return; }
    if (!publicCatalog && !request.headers.authorization) throw new AppError('unauthorized', 401);
    const client = createHash('sha256').update(request.ip).digest('hex');
    const allowed = await scoped(pool, config.scope, async db => {
      await db.query("DELETE FROM request_limits WHERE window_start<now()-interval '2 minutes'");
      const row = await db.query(`INSERT INTO request_limits VALUES ($1,$2,$3,date_trunc('minute',now()),1)
        ON CONFLICT(tenant_id,environment,client_key,window_start) DO UPDATE SET requests=request_limits.requests+1 RETURNING requests`, [config.scope.tenant, config.scope.environment, client]);
      return row.rows[0].requests <= 120;
    });
    if (!allowed) { reply.header('retry-after', '60'); throw new AppError('rate_limited', 429); }
  });
  app.get('/health', async () => ({ status: 'ok', release: 'catalog-slice', mcpAuth: 'none', commerce: config.commerce ? 'demo_enabled' : 'blocked', ucpCommerce: config.ucpCommerce ? 'demo_enabled' : 'blocked' }));
  app.get('/ready', async () => { await pool.query('SELECT 1'); return { status: 'ready' }; });
  const metadata = () => ({ resource: `${origin.origin}/admin`, authorization_servers: [config.issuer],
    scopes_supported: ['catalog:read','catalog:write'], bearer_methods_supported: ['header'] });
  app.get('/.well-known/oauth-protected-resource/admin', metadata);
  if (config.ucpCommerce && !config.guestShopping) app.get('/.well-known/oauth-protected-resource/ucp', () => ({ ...metadata(), resource: `${origin.origin}/ucp`, scopes_supported: ['commerce:write'] }));
  app.get('/admin/capabilities', async request => {
    await config.authenticate(request.headers.authorization, 'catalog:read');
    return { catalog: { state: 'enabled', backend: 'synthetic' }, commerce: config.commerce ? { state: 'demo_enabled', backend: 'synthetic' } :
      { state: 'blocked', reason: 'commerce_demo_not_configured' }, commerceControls: await commerceControls(pool, config.scope), ucp: config.ucp ? { state: 'enabled', capabilities: ['dev.ucp.shopping.catalog.search', 'dev.ucp.shopping.catalog.lookup', ...(config.ucpCommerce ? commerceCapabilities : [])] } : { state: 'blocked', reason: 'platform_client_not_configured' } };
  });
  app.get('/admin/commerce-controls', async request => {
    await config.authenticate(request.headers.authorization, 'catalog:write');
    return { controls: await commerceControls(pool, config.scope) };
  });
  app.get('/admin/shopping-status', async request => {
    await config.authenticate(request.headers.authorization, 'catalog:write');
    return scoped(pool, config.scope, async db => ({
      sessions: (await db.query('SELECT count(*)::int AS retained,count(*) FILTER(WHERE expires_at>now())::int AS active FROM guest_sessions')).rows[0],
      operations: (await db.query('SELECT state,count(*)::int AS count FROM operation_intents GROUP BY state')).rows,
      admission: (await db.query('SELECT count(*)::int AS buckets,COALESCE(max(requests),0)::int AS busiest_bucket FROM shopping_limits')).rows[0],
      limits: { retainedSessions: 10000, retainedOperations: 50000, activeDispatches: 12, admissionBuckets: 4096 },
    }));
  });
  app.put('/admin/commerce-controls', async request => {
    const principal = await config.authenticate(request.headers.authorization, 'catalog:write');
    await setCommerceControl(pool, config.scope, request.body, `${principal.client}:${principal.subject}`);
    return { controls: await commerceControls(pool, config.scope) };
  });
  app.post('/admin/mappings/preview', async request => {
    await config.authenticate(request.headers.authorization, 'catalog:write');
    return preview(z.object({ items: z.array(z.unknown()).max(100) }).strict().parse(request.body).items);
  });
  app.post('/admin/mappings', async request => {
    const principal = await config.authenticate(request.headers.authorization, 'catalog:write');
    return { id: await approveMapping(pool, config.scope, request.body, `${principal.client}:${principal.subject}`) };
  });
  app.post('/admin/imports', async request => {
    await config.authenticate(request.headers.authorization, 'catalog:write');
    const body = z.object({ mappingId: z.string().uuid() }).strict().parse(request.body);
    return { id: await enqueueImport(pool, config.scope, body.mappingId) };
  });
  app.get('/admin/imports', async request => {
    await config.authenticate(request.headers.authorization, 'catalog:write');
    return scoped(pool, config.scope, async db => ({ imports: (await db.query('SELECT * FROM imports ORDER BY created_at DESC LIMIT 20')).rows,
      jobs: (await db.query('SELECT id,state,attempts,error_code FROM jobs ORDER BY available_at DESC LIMIT 20')).rows,
      quarantine: (await db.query(`SELECT q.import_id,q.source_id,q.reason FROM quarantine q
        JOIN imports i ON (i.tenant_id,i.environment,i.id)=(q.tenant_id,q.environment,q.import_id)
        ORDER BY i.created_at DESC LIMIT 100`)).rows }));
  });
  app.route({ method: ['GET','POST','DELETE'], url: '/mcp', handler: async (request, reply) => {
    const server = new McpServer({ name: 'showmeout', version: '0.1.0' });
    // Text stays the fallback for hosts without MCP Apps; structuredContent is the display-only copy for the view.
    const result = async <T>(run: () => Promise<T>, view?: (value: T) => Record<string, unknown>) => {
      try { const value = await run(); return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], ...(view ? { structuredContent: view(value) } : {}) }; }
      catch (error) { return { isError: true, content: [{ type: 'text' as const, text: error instanceof AppError ? error.code : 'catalog_unavailable' }] }; }
    };
    registerMcpApp(server);
    server.registerTool('search_products', {
      description: 'Search synthetic Vietnamese catalog snapshots. Freshness is shown; guest shopping tools are available when the synthetic commerce demo is enabled. Hosts that support MCP Apps also show selectable product cards.',
      inputSchema: z.object({ query: z.string().max(200), limit: z.number().int().min(1).max(50).default(10) }).strict(),
      annotations: { readOnlyHint: true, openWorldHint: false }, _meta: appToolMeta,
    }, ({ query, limit }) => result(() => searchCatalog(pool, config.scope, query, limit), productsView));
    server.registerTool('get_product', {
      description: 'Retrieve a canonical sellable variant by the ID returned by search_products. Stale commercial values are suppressed.',
      inputSchema: z.object({ id: z.string().uuid() }).strict(), annotations: { readOnlyHint: true, openWorldHint: false }, _meta: appToolMeta,
    }, ({ id }) => result(() => getCatalogItem(pool, config.scope, id), productView));
    if (config.commerce) registerMcpCommerce(server, pool, config.scope, config.commerce.retailer, request.ip);
    const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
    await server.connect(transport);
    reply.hijack();
    reply.raw.setHeader('cache-control', 'no-store');
    reply.raw.setHeader('x-content-type-options', 'nosniff');
    try { await transport.handleRequest(request.raw, reply.raw, request.body); }
    finally { await server.close(); }
  } });
  if (config.ucp) registerUcp(app, pool, config.scope, origin.origin, config.ucp, Boolean(config.ucpCommerce));
  if (config.ucpCommerce) {
    if (!config.ucp || (!config.guestShopping && !config.ucpCommerce.clients?.length)) throw new Error('UCP commerce requires a platform profile and separate authorized clients');
    registerUcpCommerce(app, pool, config.scope, origin.origin, config.ucp, config.ucpCommerce, config.authenticate, config.guestShopping);
  }
  if (config.guestShopping && config.ucpCommerce && config.ucp) app.post('/ucp/shopping-sessions', async request => {
    if (request.headers['ucp-agent'] !== `profile="${config.ucp!.platformProfileUrl}"`) throw new AppError('unsupported_platform');
    z.object({}).strict().parse(request.body ?? {});
    const proof = z.string().regex(/^[A-Za-z0-9_-]{43}$/).parse(request.headers['x-shopping-session']);
    const issued = await issueGuestSession(pool, config.scope, ucpGuestClient(config.ucp!.platformProfileUrl), request.ip, proof);
    return { expiresAt: issued.expiresAt };
  });
  return app;
}
