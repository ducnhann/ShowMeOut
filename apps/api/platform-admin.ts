import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { CatalogItem, Scope } from '../../packages/contracts/catalog.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import type { Principal } from './auth.ts';
import { scoped } from './db.ts';

// The ShowMeOut super admin's own work: the platform's administrator, not a retailer. It decides which shops and products the
// platform offers to shoppers, reads the quality of the data retailers send, and keeps an audit trail of every decision. It
// never edits a retailer's catalog, checkout or policies; those stay with the retailer's own operators.

// SQL condition (on table `variants`) that keeps only offers shoppers may see: the product is not hidden or removed, and its
// shop is not suspended or locked. A registered shop must also have turned itself on; shops of the retailer's own feed have no row
// in `shops` and need no switch. Every discovery read (search, lookup, listing) applies it.
// NOT IN, not NOT EXISTS: PostgreSQL then reads the decisions once and looks each offer up. Under row security the other form compares
// every offer with every decision, seconds when thousands of products wait for review. product_id is never null.
export const VISIBLE_OFFER = `coalesce(variants.item->>'productId','') NOT IN (SELECT m.product_id FROM product_moderation m WHERE m.state<>'visible')
  AND NOT EXISTS(SELECT 1 FROM seller_states s WHERE s.seller_id=variants.item->'seller'->>'id' AND s.state<>'active')
  AND coalesce(variants.item->'seller'->>'id','') NOT IN (SELECT r.seller_id FROM shops r WHERE r.visibility<>'live')`;
// What the shop itself may still see of its own products before ShowMeOut has reviewed them.
export const NOT_TAKEN_DOWN = `coalesce(variants.item->>'productId','') NOT IN (SELECT m.product_id FROM product_moderation m WHERE m.state NOT IN ('visible','pending_review'))`;
// For reads that join offers to their decisions: match the two as sets, for the same reason.
export const JOIN_AS_SETS = 'SET LOCAL enable_nestloop=off';

const reason = z.string().trim().min(1).max(300);
export const SellerDecisionSchema = z.object({ sellerId: z.string().regex(/^[a-z0-9-]{1,40}$/), state: z.enum(['active', 'suspended', 'locked']), reason }).strict();
export const ProductDecisionSchema = z.object({ productId: z.string().trim().min(1).max(120), state: z.enum(['visible', 'hidden', 'removed']), reason }).strict();
const iso = z.string().datetime();
export const PlatformSellersSchema = z.object({ sellers: z.array(z.object({ id: z.string(), name: z.string(), products: z.number().int(), offers: z.number().int(),
  state: z.enum(['active', 'suspended', 'locked']), reason: z.string().nullable(), changedAt: iso.nullable() }).strict()).max(200) }).strict();
export const PlatformProductsSchema = z.object({ products: z.array(z.object({ productId: z.string(), title: z.string(), category: z.string().nullable(),
  sourceCategory: z.string().nullable(), sellers: z.array(z.string()).max(50), offers: z.number().int(), state: z.enum(['visible', 'hidden', 'removed', 'pending_review']),
  reason: z.string().nullable(), changedAt: iso.nullable() }).strict()).max(200), truncated: z.boolean() }).strict();
export const QualitySchema = z.object({ checkedProducts: z.number().int(), issues: z.array(z.object({ productId: z.string(), title: z.string(),
  issue: z.enum(['missing_category', 'unmapped_category', 'missing_attributes', 'price_unusually_low', 'price_unusually_high', 'stale_price']),
  detail: z.string().max(200) }).strict()).max(300), counts: z.record(z.string(), z.number().int()) }).strict();
export const AuditSchema = z.object({ events: z.array(z.object({ kind: z.enum(['seller', 'product', 'access', 'source']), target: z.string(), state: z.string(),
  reason: z.string().nullable(), actor: z.string().regex(/^[0-9a-f]{8}$/), at: iso }).strict()).max(100) }).strict();

const actorHash = (label: string) => createHash('sha256').update(label).digest('hex');
const when = (value: unknown) => value ? new Date(String(value)).toISOString() : null;

export async function platformSellers(pool: Pool, scope: Scope) {
  return scoped(pool, scope, async db => {
    // Shops known from the accepted catalog, approved registered shops (which may have no offer yet), plus any shop a decision names.
    const rows = (await db.query(`WITH feed AS (SELECT item->'seller'->>'id' AS id,max(item->'seller'->>'name') AS name,count(DISTINCT product_id)::int AS products,count(*)::int AS offers
        FROM variants WHERE tombstone_revision IS NULL AND item->'seller'->>'id' IS NOT NULL GROUP BY 1),
      offers AS (SELECT coalesce(f.id,r.seller_id) AS id,coalesce(f.name,r.name) AS name,coalesce(f.products,0) AS products,coalesce(f.offers,0) AS offers
        FROM feed f FULL JOIN (SELECT seller_id,name FROM shops WHERE state='active') r ON r.seller_id=f.id)
      SELECT coalesce(o.id,s.seller_id) AS id,coalesce(o.name,s.seller_id) AS name,coalesce(o.products,0) AS products,coalesce(o.offers,0) AS offers,
        coalesce(s.state,'active') AS state,s.reason,s.changed_at FROM offers o FULL JOIN seller_states s ON s.seller_id=o.id ORDER BY 2,1 LIMIT 200`)).rows;
    return PlatformSellersSchema.parse({ sellers: rows.map(row => ({ id: String(row.id), name: String(row.name), products: row.products, offers: row.offers,
      state: row.state, reason: row.reason ?? null, changedAt: when(row.changed_at) })) });
  });
}
export async function decideSeller(pool: Pool, scope: Scope, input: unknown, actor: string) {
  const decision = SellerDecisionSchema.parse(input);
  return scoped(pool, scope, async db => {
    await db.query(`INSERT INTO seller_states(tenant_id,environment,seller_id,state,reason) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(tenant_id,environment,seller_id) DO UPDATE SET state=excluded.state,reason=excluded.reason,changed_at=now()`,
    [scope.tenant, scope.environment, decision.sellerId, decision.state, decision.reason]);
    await db.query('INSERT INTO platform_events(tenant_id,environment,kind,target,state,reason,actor_hash) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [scope.tenant, scope.environment, 'seller', decision.sellerId, decision.state, decision.reason, actorHash(actor)]);
    return decision;
  });
}

export const ProductQuerySchema = z.object({ after:z.string().min(1).max(120).optional(), q: z.string().trim().max(100).optional(), state: z.enum(['', 'visible', 'hidden', 'removed', 'pending_review']).optional() }).strict();
export async function platformProducts(pool: Pool, scope: Scope, input: unknown) {
  const query = ProductQuerySchema.parse(input);
  const pattern = query.q ? '%' + query.q.toLowerCase().replace(/[\\%_]/g, char => '\\' + char) + '%' : null;
  return scoped(pool, scope, async db => {
    await db.query(JOIN_AS_SETS);
    // Products are named by the retailer's product id (item.productId), the id the retailer and the super admin both recognise.
    const rows = (await db.query(`SELECT v.item->>'productId' AS product_id,max(coalesce(v.item->>'productTitle',v.item->>'title')) AS title,max(v.item->>'category') AS category,
        max(v.item->>'sourceCategory') AS source_category,array_remove(array_agg(DISTINCT v.item->'seller'->>'name'),NULL) AS sellers,count(*)::int AS offers,
        coalesce(max(m.state),'visible') AS state,max(m.reason) AS reason,max(m.changed_at) AS changed_at
      FROM variants v LEFT JOIN product_moderation m ON m.product_id=v.item->>'productId'
      WHERE v.tombstone_revision IS NULL AND ($1::text IS NULL OR lower(v.item->>'productId') LIKE $1 OR lower(v.search_text) LIKE $1)
      AND ($3::text IS NULL OR (v.item->>'productId') > $3)
      GROUP BY v.item->>'productId' HAVING ($2::text IS NULL OR coalesce(max(m.state),'visible')=$2) ORDER BY 1 LIMIT 201`,
    [pattern, query.state || null, query.after ?? null])).rows;
    return PlatformProductsSchema.parse({ truncated: rows.length > 200, products: rows.slice(0, 200).map(row => ({ productId: String(row.product_id),
      title: String(row.title ?? row.product_id), category: row.category ?? null, sourceCategory: row.source_category ?? null, sellers: (row.sellers ?? []).slice(0, 50),
      offers: row.offers, state: row.state, reason: row.reason ?? null, changedAt: when(row.changed_at) })) });
  });
}
export async function decideProduct(pool: Pool, scope: Scope, input: unknown, actor: string) {
  const decision = ProductDecisionSchema.parse(input);
  return scoped(pool, scope, async db => {
    if (!(await db.query("SELECT 1 FROM variants WHERE item->>'productId'=$1 LIMIT 1", [decision.productId])).rowCount) throw new AppError('product_not_found', 404);
    await db.query(`INSERT INTO product_moderation(tenant_id,environment,product_id,state,reason) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(tenant_id,environment,product_id) DO UPDATE SET state=excluded.state,reason=excluded.reason,changed_at=now()`,
    [scope.tenant, scope.environment, decision.productId, decision.state, decision.reason]);
    await db.query('INSERT INTO platform_events(tenant_id,environment,kind,target,state,reason,actor_hash) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [scope.tenant, scope.environment, 'product', decision.productId, decision.state, decision.reason, actorHash(actor)]);
    return decision;
  });
}

// Data quality of what retailers sent: products with no category, with a retailer category the system taxonomy does not know,
// without the facts an agent reasons on, and offers priced far from their category's median (a likely typo in the feed).
export async function qualityReport(pool: Pool, scope: Scope) {
  return scoped(pool, scope, async db => {
    const rows = (await db.query(`SELECT item->>'productId' AS product_id,item,commercial_expires_at>now() AS fresh FROM variants WHERE tombstone_revision IS NULL ORDER BY 1,source_id LIMIT 10000`)).rows;
    const products = new Map<string, { title: string; items: { item: CatalogItem & { sourceCategory?: string }; fresh: boolean }[] }>();
    for (const row of rows) {
      const item = row.item as CatalogItem & { sourceCategory?: string };
      const entry = products.get(row.product_id) ?? { title: item.productTitle ?? item.title, items: [] };
      entry.items.push({ item, fresh: row.fresh }); products.set(row.product_id, entry);
    }
    const median = new Map<string, number>();
    const byCategory = new Map<string, number[]>();
    for (const { items } of products.values()) for (const { item } of items) if (item.category) byCategory.set(item.category, [...byCategory.get(item.category) ?? [], item.priceMinor]);
    for (const [category, prices] of byCategory) { const sorted = prices.sort((a, b) => a - b); median.set(category, sorted[Math.floor(sorted.length / 2)]!); }
    const issues: z.infer<typeof QualitySchema>['issues'] = [];
    const vnd = (value: number) => new Intl.NumberFormat('en-US').format(value) + ' VND';
    for (const [productId, { title, items }] of products) {
      const first = items[0]!.item;
      if (!first.category && first.sourceCategory) issues.push({ productId, title, issue: 'unmapped_category', detail: `Retailer category "${first.sourceCategory.slice(0, 60)}" is not in the system taxonomy` });
      else if (!first.category) issues.push({ productId, title, issue: 'missing_category', detail: 'The feed gives no category' });
      if (!first.attributes) issues.push({ productId, title, issue: 'missing_attributes', detail: 'No type, occasion, season or material: agents cannot match needs to it' });
      const typical = first.category ? median.get(first.category) : undefined;
      if (typical) for (const { item } of items) {
        if (item.priceMinor < typical / 5) { issues.push({ productId, title, issue: 'price_unusually_low', detail: `${item.variantId}: ${vnd(item.priceMinor)}, category median ${vnd(typical)}` }); break; }
        if (item.priceMinor > typical * 5) { issues.push({ productId, title, issue: 'price_unusually_high', detail: `${item.variantId}: ${vnd(item.priceMinor)}, category median ${vnd(typical)}` }); break; }
      }
      if (items.every(entry => !entry.fresh)) issues.push({ productId, title, issue: 'stale_price', detail: 'Every offer has an expired price snapshot: the feed has not refreshed it' });
    }
    const counts: Record<string, number> = {};
    for (const entry of issues) counts[entry.issue] = (counts[entry.issue] ?? 0) + 1;
    return QualitySchema.parse({ checkedProducts: products.size, issues: issues.slice(0, 300), counts });
  });
}

// One audit trail: shop and product decisions, and portal access decisions (operator_events).
export async function auditLog(pool: Pool, scope: Scope) {
  return scoped(pool, scope, async db => {
    const rows = (await db.query(`(SELECT kind,target,state,reason,actor_hash,changed_at FROM platform_events ORDER BY changed_at DESC LIMIT 100)
      UNION ALL (SELECT 'access',subject,state,NULL,actor_hash,changed_at FROM operator_events ORDER BY changed_at DESC LIMIT 100)
      ORDER BY changed_at DESC LIMIT 100`)).rows;
    return AuditSchema.parse({ events: rows.map(row => ({ kind: row.kind, target: String(row.target), state: String(row.state), reason: row.reason ?? null,
      actor: String(row.actor_hash).slice(0, 8), at: new Date(row.changed_at).toISOString() })) });
  });
}

export const PLATFORM_READ_ROUTES = ['/admin/platform/sellers', '/admin/platform/products', '/admin/platform/quality', '/admin/platform/audit', '/admin/platform/shops'];
export function registerPlatformAdmin(app: FastifyInstance, pool: Pool, scope: Scope, superAdmin: (request: FastifyRequest) => Principal) {
  const label = (principal: Principal) => `${principal.client}:${principal.subject}`;
  app.get('/admin/platform/sellers', async request => { superAdmin(request); z.object({}).strict().parse(request.query); return platformSellers(pool, scope); });
  app.put('/admin/platform/sellers', async request => { const principal = superAdmin(request); return { seller: await decideSeller(pool, scope, request.body, label(principal)) }; });
  app.get('/admin/platform/products', async request => { superAdmin(request); return platformProducts(pool, scope, request.query); });
  app.put('/admin/platform/products', async request => { const principal = superAdmin(request); return { product: await decideProduct(pool, scope, request.body, label(principal)) }; });
  app.get('/admin/platform/quality', async request => { superAdmin(request); z.object({}).strict().parse(request.query); return qualityReport(pool, scope); });
  app.get('/admin/platform/audit', async request => { superAdmin(request); z.object({}).strict().parse(request.query); return auditLog(pool, scope); });
}
