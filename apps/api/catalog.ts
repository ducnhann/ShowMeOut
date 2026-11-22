import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { MappingSchema, mapItem, sourceIdentity, normalizeSearch, searchableText, defaultMapping, type Mapping, type Scope, type CatalogItem } from '../../packages/contracts/catalog.ts';
import { mergeBounds, parsePriceQuery, searchTerms, wordStartRegex } from '../../packages/contracts/search.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { requireChannel, type Channel } from './retailer-settings.ts';
import { scoped } from './db.ts';
import { VISIBLE_OFFER } from './platform-admin.ts';
import { systemCategories, systemTaxonomy, type SystemCategory } from '../../packages/contracts/system-taxonomy.ts';

// shop: a registered shop's own mapping, for its own source; undefined: the shared feed's mapping.
export async function approveMapping(pool: Pool, scope: Scope, input: unknown, approver: string, shop?: string) {
  const mapping = MappingSchema.parse(input);
  if (!approver.trim() || approver.length > 200) throw new AppError('invalid_approver');
  return scoped(pool, scope, async db => {
    await db.query('INSERT INTO tenants VALUES ($1,$2) ON CONFLICT DO NOTHING', [scope.tenant, scope.environment]);
    await db.query('INSERT INTO catalogs(tenant_id,environment) VALUES ($1,$2) ON CONFLICT DO NOTHING', [scope.tenant, scope.environment]);
    if (shop) await db.query('INSERT INTO shop_catalogs(tenant_id,environment,seller_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [scope.tenant, scope.environment, shop]);
    const result = await db.query('INSERT INTO mappings(tenant_id,environment,definition,approved_by,seller_id) VALUES ($1,$2,$3,$4,$5) RETURNING id', [scope.tenant, scope.environment, mapping, approver, shop ?? null]);
    return result.rows[0].id as string;
  });
}

export async function currentGeneration(pool: Pool, scope: Scope, shop?: string) {
  return scoped(pool, scope, async db => (shop ? await db.query('SELECT generation FROM shop_catalogs WHERE seller_id=$1', [shop]) : await db.query('SELECT generation FROM catalogs')).rows[0]?.generation as number | undefined);
}
// A registered shop's offers live beside the shared feed's in one table. Their source ids carry the shop so the two never meet, and
// their product and variant ids carry it too ("<id>@<shop>"): two shops may both call a product "p1", and the commerce engine reads
// the shop from the variant id to price the line from that shop's own database.
export const shopSourcePrefix = (shop: string) => `shop:${shop}:`;
export const shopOfferId = (id: string, shop: string) => `${id}@${shop}`;

export function preview(items: unknown[], mapping: Mapping = defaultMapping) {
  mapping = MappingSchema.parse(mapping);
  return items.map(input => {
    try { return { item: mapItem(input,mapping), issue: null }; }
    catch { return { item: null, issue: 'invalid_source_item' }; }
  });
}

async function identity(db: PoolClient, scope: Scope, kind: string, sourceId: string): Promise<string> {
  const result = await db.query(`INSERT INTO identities(tenant_id,environment,kind,source_id) VALUES ($1,$2,$3,$4)
    ON CONFLICT(tenant_id,environment,kind,source_id) DO UPDATE SET source_id=excluded.source_id RETURNING canonical_id`,
  [scope.tenant, scope.environment, kind, sourceId]);
  return result.rows[0].canonical_id;
}

export type CompleteSnapshot = {
  source?: 'retailer-rest-v1'; mode?: 'full_snapshot'; revision: number; items: unknown[]; complete: true; total: number;
} | {
  source?: 'retailer-rest-v1'; mode: 'delta'; revision: number; items: unknown[]; tombstones: string[]; complete: true; total: number;
};
// shop: import a registered shop's own catalog. Its offers are named for the shop whatever the feed says (a shop cannot publish as
// another shop), it replaces only that shop's offers, and a product the platform has not seen waits for the super admin's review.
export async function activate(pool: Pool, scope: Scope, mappingId: string, expectedGeneration: number,
  snapshot: CompleteSnapshot, lease?: { jobId: string; token: string }, shop?: { id: string; name: string }) {
  if (snapshot.source !== undefined && snapshot.source !== 'retailer-rest-v1') throw new AppError('non_authoritative_source', 409);
  if (snapshot.complete !== true || snapshot.items.length !== snapshot.total || snapshot.total > 10000 || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0) throw new AppError('incomplete_snapshot');
  const mode = snapshot.mode ?? 'full_snapshot';
  const rawTombstones = snapshot.mode === 'delta' ? snapshot.tombstones.map(id => id.trim()) : [];
  if (rawTombstones.some(id => !id || id.length > 120) || new Set(rawTombstones).size !== rawTombstones.length) throw new AppError('invalid_tombstone');
  const prefix = shop ? shopSourcePrefix(shop.id) : '';
  const tombstones = rawTombstones.map(id => prefix + id);
  return scoped(pool, scope, async db => {
    const mapping = (await db.query('SELECT definition,seller_id FROM mappings WHERE id=$1', [mappingId])).rows[0];
    if (!mapping || (mapping.seller_id ?? undefined) !== shop?.id) throw new AppError('mapping_not_approved', 409);
    const approved = MappingSchema.parse(mapping.definition);
    const seen = new Set<string>(tombstones);
    const rows = snapshot.items.map(input => {
      let sourceId: string;
      try { sourceId = prefix + sourceIdentity(input,approved); } catch { throw new AppError('unidentifiable_record'); }
      if (seen.has(sourceId)) throw new AppError('duplicate_variant');
      seen.add(sourceId);
      let item: CatalogItem | null;
      try { item = mapItem(input,approved); } catch { item = null; }
      if (item && shop) item = { ...item, productId: shopOfferId(item.productId, shop.id), variantId: shopOfferId(item.variantId, shop.id), seller: { id: shop.id, name: shop.name } };
      if (item && item.sourceRevision > snapshot.revision) throw new AppError('inconsistent_revision');
      return { sourceId, item };
    });
    const hash = createHash('sha256').update(JSON.stringify({ ...(approved.version === 2 ? {mapping:approved} : {}), mode, rows: [...rows].sort((a,b) => a.sourceId.localeCompare(b.sourceId)), tombstones: [...tombstones].sort() })).digest('hex');
    if (lease) {
      const owned = await db.query("SELECT id FROM jobs WHERE id=$1 AND lease=$2 AND state='running' AND lease_until>now() FOR UPDATE", [lease.jobId, lease.token]);
      if (!owned.rowCount) throw new AppError('job_lease_lost', 409);
    }
    const catalog = (shop ? await db.query('SELECT * FROM shop_catalogs WHERE seller_id=$1 FOR UPDATE', [shop.id]) : await db.query('SELECT * FROM catalogs FOR UPDATE')).rows[0];
    if (!catalog || catalog.generation !== expectedGeneration) throw new AppError('activation_conflict', 409);
    if (BigInt(snapshot.revision) < BigInt(catalog.source_revision)) throw new AppError('older_snapshot', 409);
    if (String(snapshot.revision) === catalog.source_revision && catalog.source_hash !== hash) throw new AppError('same_revision_conflict', 409);
    const generation = expectedGeneration + 1;
    const accepted = rows.filter(row => row.item).length;
    const job = await db.query(`INSERT INTO imports(tenant_id,environment,mapping_id,generation,source_revision,received,accepted,quarantined,seller_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [scope.tenant, scope.environment, mappingId, generation, snapshot.revision, rows.length, accepted, rows.length-accepted, shop?.id ?? null]);
    const importId: string = job.rows[0].id;
    for (const row of rows) {
      if (!row.item) {
        await db.query('INSERT INTO quarantine VALUES ($1,$2,$3,$4,$5)', [scope.tenant, scope.environment, importId, row.sourceId, 'invalid_source_item']);
        continue;
      }
      const item = row.item;
      const previous = (await db.query('SELECT item, tombstone_revision FROM variants WHERE source_id=$1', [row.sourceId])).rows[0];
      if (previous?.tombstone_revision !== null && previous?.tombstone_revision !== undefined) throw new AppError('tombstoned_identifier', 409);
      if (previous && item.sourceRevision < previous.item.sourceRevision) throw new AppError('older_item_revision', 409);
      if (previous && item.productId !== previous.item.productId) throw new AppError('variant_parent_changed', 409);
      if (previous && item.sourceRevision === previous.item.sourceRevision) {
        const same = await db.query('SELECT item=$2::jsonb AS same FROM variants WHERE source_id=$1', [row.sourceId, item]);
        if (!same.rows[0].same) throw new AppError('same_item_revision_conflict', 409);
      }
      const productId = await identity(db, scope, 'product', item.productId);
      const variantId = await identity(db, scope, 'variant', item.variantId);
      await db.query(`INSERT INTO variants(tenant_id,environment,source_id,canonical_id,product_id,mapping_id,item,search_text,observed_at,commercial_expires_at,descriptive_expires_at,generation)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now(),now()+interval '15 minutes',now()+interval '24 hours',$9)
        ON CONFLICT(tenant_id,environment,source_id) DO UPDATE SET item=excluded.item,search_text=excluded.search_text,mapping_id=excluded.mapping_id,
          observed_at=excluded.observed_at,commercial_expires_at=excluded.commercial_expires_at,descriptive_expires_at=excluded.descriptive_expires_at,generation=excluded.generation`,
      [scope.tenant, scope.environment, row.sourceId, variantId, productId, mappingId, item, searchableText(item), generation]);
      if (shop) await db.query(`INSERT INTO product_moderation(tenant_id,environment,product_id,state,reason) VALUES($1,$2,$3,'pending_review',$4)
        ON CONFLICT(tenant_id,environment,product_id) DO NOTHING`, [scope.tenant, scope.environment, item.productId, 'New product from ' + shop.name + ': waiting for review']);
    }
    for (const sourceId of tombstones) {
      const previous = (await db.query('SELECT item,tombstone_revision FROM variants WHERE source_id=$1 FOR UPDATE', [sourceId])).rows[0];
      if (previous?.tombstone_revision === null && BigInt(snapshot.revision) <= BigInt(previous.item.sourceRevision)) throw new AppError('older_tombstone', 409);
      if (previous) await db.query('UPDATE variants SET tombstone_revision=$1,generation=$2 WHERE source_id=$3 AND tombstone_revision IS NULL', [snapshot.revision, generation, sourceId]);
    }
    if (mode === 'full_snapshot') {
      // Only this source's offers: a shop's import never touches the shared feed or another shop, and the shared feed never a shop.
      await db.query(`UPDATE variants SET tombstone_revision=$1,generation=$2 WHERE NOT(source_id=ANY($3::text[])) AND tombstone_revision IS NULL
        AND ${shop ? "starts_with(source_id,$4)" : "NOT starts_with(source_id,'shop:')"}`, [snapshot.revision, generation, [...seen], ...(shop ? [prefix] : [])]);
    }
    if (shop) await db.query('UPDATE shop_catalogs SET generation=$1,source_revision=$2,source_hash=$3,activated_at=now() WHERE seller_id=$4', [generation, snapshot.revision, hash, shop.id]);
    else await db.query('UPDATE catalogs SET generation=$1,source_revision=$2,source_hash=$3,activated_at=now()', [generation, snapshot.revision, hash]);
    if (lease) await db.query("UPDATE jobs SET state='succeeded',lease_until=NULL WHERE id=$1 AND lease=$2", [lease.jobId, lease.token]);
    return { importId, generation, accepted, quarantined: rows.length-accepted };
  });
}

// limit counts products, not rows: every matching offer (size, colour, seller) of the first `limit` products is returned, so a
// product card can offer all of its variants and sellers. Rows of one product stay together, in source order.
// A price condition in the query ("tee over 200k") or in `price` (VND) bounds the offers; only offers with a fresh price can satisfy it.
export async function searchCatalog(pool: Pool, scope: Scope, query: string, limit = 10, channel?: Channel, price: { min?: number; max?: number } = {},
  // System categories ("tops", "shoes") or specific types ("sandals"); any listed one matches, and an empty list means every category.
  categories: readonly string[] = []) {
  if (query.length > 200 || !Number.isInteger(limit) || limit < 1 || limit > 50) throw new AppError('invalid_search');
  if (categories.length > 10 || categories.some(value => typeof value !== 'string' || !value.trim() || value.length > 40)) throw new AppError('invalid_search');
  const wanted = categories.map(value => value.trim().toLowerCase());
  const parsed = parsePriceQuery(normalizeSearch(query));
  const bounds = mergeBounds(parsed, price);
  const terms = searchTerms(parsed.text).map(wordStartRegex);
  return scoped(pool, scope, async db => {
    if (channel) await requireChannel(db, channel);
    const result = await db.query(`WITH matched AS (SELECT canonical_id AS id, product_id, source_id, item, mapping_id, generation, observed_at,
        commercial_expires_at, commercial_expires_at>now() AS fresh
        FROM variants WHERE tombstone_revision IS NULL AND descriptive_expires_at>now() AND ${VISIBLE_OFFER} AND (' ' || search_text || ' ') ~ ALL($1::text[])
          AND ($3::bigint IS NULL OR (commercial_expires_at>now() AND (item->>'priceMinor')::bigint >= $3))
          AND ($4::bigint IS NULL OR (commercial_expires_at>now() AND (item->>'priceMinor')::bigint <= $4))
          AND ($5::text[] IS NULL OR lower(item->>'category')=ANY($5) OR lower(item->'attributes'->>'type')=ANY($5))),
      products AS (SELECT product_id, min(source_id) AS first FROM matched GROUP BY product_id ORDER BY first LIMIT $2)
      SELECT matched.* FROM matched JOIN products USING (product_id) ORDER BY products.first, matched.source_id LIMIT 600`,
    [terms, limit, bounds.min ?? null, bounds.max ?? null, wanted.length ? wanted : null]);
    return result.rows.map(publicItem);
  });
}
function publicItem(row: { item: CatalogItem; id: string; product_id: string; fresh: boolean; observed_at: Date; commercial_expires_at: Date; mapping_id: string; generation: number }) {
  const item = row.item as CatalogItem;
  return { id: row.id, productId: row.product_id, title: item.title, retailerVariantId: item.variantId,
    priceMinor: row.fresh ? item.priceMinor : null, currency: item.currency, availability: row.fresh ? item.availability : 'unknown',
    snapshotFresh: row.fresh, observedAt: row.observed_at, commercialExpiresAt: row.commercial_expires_at,
    mappingId: row.mapping_id, generation: row.generation, retailerUrl: item.url, imageUrl: item.imageUrl,
    // Offer facts when the retailer supplies them. The delivery fee is commercial, so it is suppressed with the price when stale.
    ...(item.productTitle ? { productTitle: item.productTitle } : {}), ...(item.category ? { category: item.category } : {}), ...(item.attributes ? { attributes: item.attributes } : {}),
    ...(item.sourceCategory ? { sourceCategory: item.sourceCategory } : {}), ...(item.googleCategory ? { googleCategory: item.googleCategory } : {}),
    ...(item.options ? { options: item.options } : {}), ...(item.seller ? { seller: item.seller } : {}),
    ...(item.delivery ? { delivery: { ...item.delivery, feeMinor: row.fresh ? item.delivery.feeMinor : null } } : {}) };
}
export async function getCatalogItem(pool: Pool, scope: Scope, id: string, channel?: Channel) {
  return scoped(pool, scope, async db => {
    if (channel) await requireChannel(db, channel);
    const result = await db.query(`SELECT canonical_id AS id,product_id,item,mapping_id,generation,observed_at,commercial_expires_at,
      commercial_expires_at>now() AS fresh FROM variants WHERE canonical_id=$1 AND tombstone_revision IS NULL AND descriptive_expires_at>now() AND ${VISIBLE_OFFER}`, [id]);
    if (!result.rowCount) throw new AppError('not_found', 404);
    return publicItem(result.rows[0]);
  });
}

// What the cart view shows about a cart line besides the retailer's own fields: the canonical catalog id (replace_cart takes
// canonical ids, cart lines carry the retailer's variant id) and the offer facts that draw the line (picture, options, seller).
export type CatalogLine = { id: string; productId: string; productTitle?: string; category?: string; imageUrl?: string;
  options?: { size?: string; color?: string }; seller?: { id: string; name: string };
  delivery?: { feeMinor: number | null; minDays: number; maxDays: number } };
export async function catalogLinesByRetailerVariant(pool: Pool, scope: Scope, retailerIds: string[]) {
  const ids = [...new Set(retailerIds)].slice(0, 200);
  if (!ids.length) return new Map<string, CatalogLine>();
  return scoped(pool, scope, async db => {
    const result = await db.query(`SELECT canonical_id AS id, product_id, item, commercial_expires_at>now() AS fresh FROM variants
      WHERE item->>'variantId' = ANY($1::text[]) AND tombstone_revision IS NULL`, [ids]);
    return new Map<string, CatalogLine>(result.rows.map(row => {
      const item = row.item as CatalogItem;
      return [item.variantId, { id: row.id as string, productId: row.product_id as string,
        ...(item.productTitle ? { productTitle: item.productTitle } : {}), ...(item.category ? { category: item.category } : {}),
        ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}), ...(item.options ? { options: item.options } : {}),
        ...(item.seller ? { seller: item.seller } : {}),
        ...(item.delivery ? { delivery: { ...item.delivery, feeMinor: row.fresh ? item.delivery.feeMinor : null } } : {}) }];
    }));
  });
}

// Origins the retailer feed serves product pictures from, so the view's CSP allows exactly those and nothing else.
export async function catalogImageOrigins(pool: Pool, scope: Scope) {
  return scoped(pool, scope, async db => {
    const result = await db.query(`SELECT DISTINCT substring(item->>'imageUrl' from '^https://[^/?#]+') AS origin FROM variants
      WHERE tombstone_revision IS NULL LIMIT 6`);
    const origins = new Set<string>();
    for (const row of result.rows) { try { if (row.origin) origins.add(new URL(row.origin).origin); } catch { /* skip malformed origin */ } }
    return [...origins].filter(origin => origin.startsWith('https://')).slice(0, 5);
  });
}

export async function listCatalogItems(pool: Pool, scope: Scope, channel?: Channel) {
  return scoped(pool, scope, async db => {
    if (channel) await requireChannel(db, channel);
    // ponytail: bounded full scan serves the 60-variant demo; use product-key pagination when the catalog grows.
    const result = await db.query(`SELECT canonical_id AS id, product_id, item, mapping_id, generation, observed_at,
      commercial_expires_at, commercial_expires_at>now() AS fresh
      FROM variants WHERE tombstone_revision IS NULL AND descriptive_expires_at>now() AND ${VISIBLE_OFFER}
      ORDER BY product_id, source_id LIMIT 10001`);
    if (result.rows.length > 10000) throw new AppError('catalog_too_large', 503);
    return result.rows.map(publicItem);
  });
}

// The categories this catalog really has right now, in the system taxonomy: each with its product count, the specific types inside
// it and the occasions its products suit. An agent reads this before it chooses a category, so it chooses among what exists instead
// of turning the shopper's own words into a category. Only offers shoppers may see are counted.
export type CatalogCategories = { total: number; uncategorised: number;
  categories: { name: string; label: string; googleCategory: { id: number; path: string } | null; products: number;
    types: { name: string; products: number }[]; occasions: { name: string; products: number }[] }[] };
export async function catalogCategories(pool: Pool, scope: Scope, channel?: Channel): Promise<CatalogCategories> {
  return scoped(pool, scope, async db => {
    if (channel) await requireChannel(db, channel);
    const rows = (await db.query(`SELECT max(item->>'category') AS category,max(item->'attributes'->>'type') AS type,
        (array_agg(item->'attributes'->'occasions'))[1] AS occasions
      FROM variants WHERE tombstone_revision IS NULL AND descriptive_expires_at>now() AND commercial_expires_at>now() AND ${VISIBLE_OFFER}
      GROUP BY product_id LIMIT 10000`)).rows;
    const byCategory = new Map<string, { products: number; types: Map<string, number>; occasions: Map<string, number> }>();
    let uncategorised = 0;
    for (const row of rows) {
      if (!row.category) { uncategorised++; continue; }
      const entry = byCategory.get(row.category) ?? { products: 0, types: new Map(), occasions: new Map() };
      entry.products++;
      if (row.type) entry.types.set(row.type, (entry.types.get(row.type) ?? 0) + 1);
      for (const occasion of Array.isArray(row.occasions) ? row.occasions : []) entry.occasions.set(String(occasion), (entry.occasions.get(String(occasion)) ?? 0) + 1);
      byCategory.set(row.category, entry);
    }
    const ranked = (counts: Map<string, number>) => [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, products]) => ({ name, products }));
    const order = systemCategories as readonly string[];
    return { total: rows.length, uncategorised, categories: [...byCategory].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([name, entry]) => ({
      name, label: systemTaxonomy[name as SystemCategory]?.label ?? name,
      googleCategory: systemTaxonomy[name as SystemCategory]?.google ?? null, products: entry.products, types: ranked(entry.types), occasions: ranked(entry.occasions) })) };
  });
}
