import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { Scope } from '../../packages/contracts/catalog.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { scoped } from '../api/db.ts';
import { activate, currentGeneration } from '../api/catalog.ts';
import { fetchSnapshot } from '../api/retailer.ts';

// The catalog source of each registered shop, from deployment configuration: the token never goes into the database.
export type ShopSources = Record<string, { origin: string; token: string }>;
// shop: the registered shop asking; it may only import its own mapping. The job carries the mapping's shop, so the worker reads
// that shop's source.
export async function enqueueImport(pool: Pool, scope: Scope, mappingId: string, shop?: string) {
  return scoped(pool, scope, async db => {
    const mapping = (await db.query('SELECT id,seller_id FROM mappings WHERE id=$1', [mappingId])).rows[0];
    if (!mapping || (mapping.seller_id ?? undefined) !== shop) throw new AppError('mapping_not_found',404);
    const job = await db.query(`INSERT INTO jobs(tenant_id,environment,mapping_id,seller_id) VALUES($1,$2,$3,$4)
      ON CONFLICT(tenant_id,environment,mapping_id) WHERE state IN ('pending','running') DO UPDATE SET mapping_id=excluded.mapping_id RETURNING id`, [scope.tenant, scope.environment, mappingId, shop ?? null]);
    return job.rows[0].id as string;
  });
}
// Shop prices expire like the shared feed's (15 minutes), so each active shop's latest mapping is re-imported on the same refresh
// as the shared feed. Only shops whose source is configured are queued; a queued job is reused while it is pending.
export async function enqueueShopRefreshes(pool: Pool, scope: Scope, shops: ShopSources) {
  const mappings = await scoped(pool, scope, async db => (await db.query(`SELECT DISTINCT ON (m.seller_id) m.id,m.seller_id FROM mappings m
    JOIN shops s ON s.seller_id=m.seller_id AND s.state='active' WHERE m.seller_id=ANY($1::text[]) ORDER BY m.seller_id,m.approved_at DESC`, [Object.keys(shops)])).rows as { id: string; seller_id: string }[]);
  for (const mapping of mappings) await enqueueImport(pool, scope, mapping.id, mapping.seller_id);
  return mappings.length;
}
export async function runImportJob(pool: Pool, scope: Scope, origin: string, token: string, allowLocal = false, shops: ShopSources = {}) {
  const lease = randomUUID();
  const job = await scoped(pool, scope, async db => {
    const result = await db.query(`WITH candidate AS (
      SELECT id FROM jobs WHERE (state='pending' AND available_at<=now()) OR (state='running' AND lease_until<now())
      ORDER BY available_at FOR UPDATE SKIP LOCKED LIMIT 1
    ) UPDATE jobs SET state='running',lease=$1,lease_until=now()+interval '10 minutes',attempts=attempts+1
      WHERE id IN (SELECT id FROM candidate) RETURNING id,mapping_id,attempts,seller_id`, [lease]);
    return result.rows[0] as { id: string; mapping_id: string; attempts: number; seller_id: string | null } | undefined;
  });
  if (!job) return null;
  try {
    const seller = job.seller_id ?? undefined;
    const source = seller ? shops[seller] : { origin, token };
    if (!source) throw new AppError('shop_source_not_configured');
    const shop = seller ? await scoped(pool, scope, async db => (await db.query("SELECT seller_id AS id,name FROM shops WHERE seller_id=$1 AND state='active'", [seller])).rows[0] as { id: string; name: string } | undefined) : undefined;
    if (seller && !shop) throw new AppError('shop_not_active');
    const generation = await currentGeneration(pool, scope, seller);
    if (generation === undefined) throw new AppError('catalog_not_initialized');
    const snapshot = await fetchSnapshot(source.origin, source.token, allowLocal);
    return await activate(pool, scope, job.mapping_id, generation, snapshot, { jobId: job.id, token: lease }, shop);
  } catch (error) {
    const code = error instanceof AppError ? error.code : 'source_or_validation_failure';
    await scoped(pool, scope, db => db.query(`UPDATE jobs SET state=$1,error_code=$2,available_at=now()+($3*interval '1 second'),lease_until=NULL
      WHERE id=$4 AND lease=$5 AND state='running'`, [job.attempts >= 3 ? 'dead' : 'pending', code, Math.min(60, 2 ** job.attempts) + Math.random(), job.id, lease]));
    throw new AppError(code, 502);
  }
}

