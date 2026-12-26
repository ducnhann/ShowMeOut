import { boundHttpWork } from '../../packages/contracts/admission.ts';
import { timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { retailerItems } from '../../packages/contracts/retailer-fixture.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { registerRetailerCommerce, useShopCatalogs, type ImportedShops, type ShopCatalog } from './commerce.ts';
import { registerHostedCheckout,hostedFailure } from './hosted.ts';
import { fontFiles, secure } from './page.ts';
import { admitHosted } from './admission.ts';
import { productArt } from '../../packages/contracts/product-art.ts';
import {shopPhotos} from '../../packages/contracts/shop-demo-data.ts';
import { productPhotos, readProductPhoto } from '../../packages/contracts/product-photo-file.ts';
import {registerCheckoutPolicy} from './checkout-policy.ts';
import {registerStorePolicies} from './store-policies.ts';
import {codOrders,type CodOptions} from './cod-orders.ts';
import {registerOrderPages} from './order-pages.ts';
import {registerCodCheckout,codFailure} from './cod-checkout.ts';
import {activeSettings,registerShopCheckout,seedDemoCheckouts} from './shop-checkout.ts';
import type {SaleGate} from './commerce.ts';
import {CaseActionSchema,CaseQuerySchema,CodScopeSchema,OrderQuerySchema,ShopActionSchema} from '../../packages/contracts/cod-orders.ts';
import {defaultSeller} from '../../packages/contracts/commerce.ts';
import {syntheticSellers} from '../../packages/contracts/retailer-fixture.ts';
import { mapCategory } from '../../packages/contracts/system-taxonomy.ts';

export async function seedRetailer(pool: Pool, items = retailerItems, revision = 1) {
  await pool.query('INSERT INTO snapshots(revision,items) VALUES ($1,$2) ON CONFLICT(revision) DO NOTHING', [revision, JSON.stringify(items)]);
}
// Settings for the shops that come with the demo. more: registered demo shops whose databases run here too.
export const seedShopSettings = (pool: Pool, more: Record<string, ShopCatalog> = {}) => seedDemoCheckouts(pool, [{ id: defaultSeller.id, name: defaultSeller.name },
  ...syntheticSellers.map(seller => ({ id: seller.ma, name: seller.ten, fee: seller.fee })), ...Object.entries(more).map(([id, shop]) => ({ id, name: shop.name }))]);
// The paged snapshot feed ShowMeOut imports from: the retailer's own, and each registered shop's own database (apps/shop-feed).
export function registerCatalogFeed(app: FastifyInstance, pool: Pool) {
  app.get('/catalog/snapshot', async (request, reply) => {
    const parsed = z.object({ cursor: z.string().regex(/^[0-9a-f-]{36}:\d{1,5}$/).optional() }).strict().safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid_cursor' });
    const [id, offsetText] = parsed.data.cursor?.split(':') ?? [];
    const result = id ? await pool.query('SELECT * FROM snapshots WHERE id=$1', [id]) : await pool.query('SELECT * FROM snapshots ORDER BY revision DESC LIMIT 1');
    const row = result.rows[0];
    if (!row) return reply.code(404).send({ error: 'snapshot_not_found' });
    const offset = Number(offsetText ?? 0); const items = row.items as unknown[];
    if (offset > items.length) return reply.code(400).send({ error: 'invalid_cursor' });
    // One item per page exercises cursor handling; larger snapshots use bigger pages so they stay within the importer's 100 pages.
    const size = Math.max(1, Math.ceil(items.length / 100));
    const page = items.slice(offset, offset + size); const next = offset + page.length;
    return { snapshot_id: row.id, revision: Number(row.revision), items: page, total: items.length, complete: next >= items.length, next_cursor: next < items.length ? `${row.id}:${next}` : null };
  });
}
// shops: registered shops whose products live in their own databases; their cart lines are priced from there.
// importedShops: every other registered shop, priced from what it imported into ShowMeOut.
export function retailerServer(pool: Pool, token: string, options: { allowTestFaults?: boolean; hostedOrigin?: string; shops?: Record<string, ShopCatalog>; importedShops?: ImportedShops;
  // Shops deliver themselves and are paid on delivery (ADR 0016). Needs a way to send email.
  payOnDelivery?: Omit<CodOptions, 'hostedOrigin'>;
  demoSources?: {adapter:FastifyInstance; feed:()=>Promise<unknown>} } = {}) {
  if (token.length < 32) throw new Error('RETAILER_TOKEN must have at least 32 characters');
  useShopCatalogs(options.shops ?? {}, options.importedShops);
  const hostedOrigin = options.hostedOrigin ?? 'https://retailer.example';
  const orders = options.payOnDelivery && codOrders(pool, { ...options.payOnDelivery, hostedOrigin });
  // Asked again at every step, by whichever way the order comes in: the settings and the shop's standing can change in between.
  const gate: SaleGate | undefined = orders && (async (db, seller) => {
    if (options.payOnDelivery!.newOrders === false) return 'new_orders_closed';
    if (options.payOnDelivery!.shopOpen && !await options.payOnDelivery!.shopOpen(seller)) return 'shop_suspended';
    return await activeSettings(db, seller) ? undefined : 'shop_checkout_not_ready';
  });
  const app = Fastify({ logger: false, bodyLimit: 65536, requestTimeout: 10000, trustProxy: false });
  app.setErrorHandler((error, request, reply) => {
    const code = error instanceof AppError ? error.code : 'invalid_request';
    if (error instanceof AppError && error.status === 429) reply.header('retry-after', '60');
    const order=!!orders&&request.url.startsWith('/orders/');
    if((request.url.startsWith('/checkout/')||order)&&request.headers.accept?.includes('text/html')){secure(reply);return reply.code(error instanceof AppError?error.status:400).type('text/html').send(orders?codFailure(code,order):hostedFailure(code,request.url.match(/^\/checkout\/([0-9a-f-]{36})(?:\/|$)/i)?.[1]));}
    void reply.code(error instanceof AppError ? error.status : 400).send({ error: code });
  });
  boundHttpWork(app, () => true, 1200);
  if(options.demoSources) app.get('/demo-feed.json',async()=>options.demoSources!.feed());
  app.addHook('onRequest', async (request, reply) => {
    if(options.demoSources && request.method==='GET' && request.routeOptions.url==='/demo-feed.json') return;
    // Product illustrations are public like the policy pages: no bearer and no hosted-checkout admission.
    if (request.url.startsWith('/assets/')) return;
    if (request.url.startsWith('/checkout/') || request.url.startsWith('/orders/') || request.url.startsWith('/policies/')) {
      reply.header('cache-control', 'no-store').header('referrer-policy', 'same-origin');
      if (request.headers.origin && request.headers.origin !== new URL(options.hostedOrigin ?? 'https://retailer.example').origin) throw new AppError('origin_denied', 403);
      if (!request.url.startsWith('/policies/')) await admitHosted(pool, request.ip, request.method);
      return;
    }
    const value = Buffer.from(request.headers.authorization ?? ''); const expected = Buffer.from(`Bearer ${token}`);
    if (value.length !== expected.length || !timingSafeEqual(value, expected)) {
      if(options.demoSources && request.method==='GET' && request.routeOptions.url==='/catalog/snapshot'){
        const result=await options.demoSources.adapter.inject({url:request.url,headers:{authorization:request.headers.authorization}});
        return reply.header('cache-control','no-store').code(result.statusCode).send(result.json());
      }
      return reply.code(401).send({ error: 'unauthorized' });
    }
  });
  registerCatalogFeed(app, pool);
  app.get('/catalog/items/:id', async (request, reply) => {
    const id = z.object({ id: z.string().min(1).max(120) }).parse(request.params).id;
    const items = (await pool.query('SELECT items FROM snapshots ORDER BY revision DESC LIMIT 1')).rows[0]?.items as typeof retailerItems | undefined;
    const item = items?.find(item => item.ma_bien_the === id);
    return item ?? reply.code(404).send({ error: 'not_found' });
  });
  app.get('/assets/fonts/:file', async (request, reply) => {
    const { file } = request.params as { file: string };
    if (!fontFiles.has(file)) return reply.code(404).send({ error: 'not_found' });
    return reply.type('font/woff2').header('cache-control', 'public, max-age=31536000, immutable').header('x-content-type-options', 'nosniff').send(await readFile(new URL('../../assets/heycupie/' + file, import.meta.url)));
  });
  // A photograph that ships with the repository, by its name. The checkout shows goods with these from its own origin.
  app.get('/assets/photos/:name', async (request, reply) => {
    const { name } = request.params as { name: string };
    if (!productPhotos.has(name)) return reply.code(404).send({ error: 'not_found' });
    return reply.type('image/jpeg').header('cache-control', 'public, max-age=86400').header('x-content-type-options', 'nosniff').send(await readProductPhoto(name));
  });
  // The image a snapshot row names in anh: a real photograph that ships with the repo, or an illustration drawn from that row's
  // own category and colour. Either way the file must be named by a row of the current snapshot.
  app.get('/assets/:file', async (request, reply) => {
    const parsed = z.object({ file: z.string().regex(/^[a-z0-9-]{1,80}\.(svg|jpg)$/) }).strict().safeParse(request.params);
    if (!parsed.success) return reply.code(404).send({ error: 'not_found' });
    if(options.demoSources && parsed.data.file.endsWith('.jpg') && shopPhotos.has(parsed.data.file.slice(0,-4)))
      return reply.type('image/jpeg').header('x-content-type-options','nosniff').send(await readProductPhoto(parsed.data.file.slice(0,-4)));
    const items = (await pool.query('SELECT items FROM snapshots ORDER BY revision DESC LIMIT 1')).rows[0]?.items as typeof retailerItems | undefined;
    const item = items?.find(row => { try { return new URL(row.anh).pathname === `/assets/${parsed.data.file}`; } catch { return false; } });
    if (!item) return reply.code(404).send({ error: 'not_found' });
    if (parsed.data.file.endsWith('.jpg')) {
      const name = parsed.data.file.slice(0, -4);
      if (!productPhotos.has(name)) return reply.code(404).send({ error: 'not_found' });
      return reply.type('image/jpeg').header('cache-control', 'public, max-age=3600').header('x-content-type-options', 'nosniff')
        .send(await readProductPhoto(name));
    }
    return reply.type('image/svg+xml').header('cache-control', 'public, max-age=3600').header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'")
      .send(productArt({ category: mapCategory(item.danh_muc).category, color: item.thuoc_tinh?.mau, label: item.ten_san_pham ?? item.ten }));
  });
  const hostedUrl = new URL(hostedOrigin);
  if (hostedUrl.protocol !== 'https:' || hostedUrl.pathname !== '/' || hostedUrl.search || hostedUrl.hash || hostedUrl.username || hostedUrl.password) {
    throw new Error('Retailer hosted origin must be an HTTPS origin');
  }
  registerRetailerCommerce(app, pool, options.allowTestFaults, hostedOrigin, !!orders, gate);
  registerCheckoutPolicy(app,pool);
  registerStorePolicies(app,pool);
  if (orders) {
    registerOrderPages(app, pool, orders);
    app.get('/commerce/cod-orders/changes', async request => ({ changes: await orders.changes(z.strictObject({ after: z.coerce.number().int().min(0) }).parse(request.query).after) }));
    const scope = CodScopeSchema, actor = z.string().min(1).max(100), id = (params: unknown) => z.uuid().parse((params as { id: string }).id), large = { bodyLimit: 131072 };
    app.post('/commerce/cod-orders/list', large, async request => { const body = z.strictObject({ query: OrderQuerySchema, scope }).parse(request.body); return orders.list(body.query, body.scope); });
    app.post('/commerce/cod-orders/:id/read', large, async request => orders.readIn(id(request.params), z.strictObject({ scope }).parse(request.body).scope));
    app.post('/commerce/cod-orders/:id', large, async request => {
      const body = z.strictObject({ action: ShopActionSchema, scope, actor }).parse(request.body), order = await orders.shopStep(id(request.params), body.scope, body.action, body.actor);
      void orders.run();
      return order;
    });
    app.post('/commerce/cod-cases/list', large, async request => orders.cases.list(CaseQuerySchema.parse(request.body)));
    app.get('/commerce/cod-cases/:id', async request => orders.cases.file(id(request.params)));
    // With a scope a shop answers its own complaint. Without one ShowMeOut does.
    app.post('/commerce/cod-cases/:id', large, async request => {
      const body = z.strictObject({ action: CaseActionSchema, scope: scope.optional(), actor }).parse(request.body);
      const entry = await orders.cases.act(id(request.params), body.action, { by: body.scope ? 'shop' : 'admin', scope: body.scope, name: body.actor });
      void orders.run();
      return entry;
    });
    app.post('/commerce/cod-photos/:id', large, async request => ({ image: (await orders.cases.photo(id(request.params), z.union([z.strictObject({ scope }), z.strictObject({ admin: z.literal(true) })]).parse(request.body))).toString('base64') }));
    app.post('/commerce/cod-notices', large, async request => {
      const body = z.strictObject({ audience: z.enum(['shop', 'admin']), scope, read: z.boolean().default(false), limit: z.int().min(1).max(100).default(50) }).parse(request.body);
      if (body.read) await orders.cases.readNotices(body.audience, body.scope);
      return orders.cases.notices(body.audience, body.scope, body.limit);
    });
    registerShopCheckout(app, pool, orders.codes, () => options.payOnDelivery!.newOrders !== false);
    app.addHook('onListen', async () => orders.start());
    app.addHook('onClose', async () => orders.stop());
  }
  if (orders) registerCodCheckout(app, pool, orders, gate!); else registerHostedCheckout(app, pool);
  return app;
}
