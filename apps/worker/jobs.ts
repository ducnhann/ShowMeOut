import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { Scope } from '../../packages/contracts/catalog.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { scoped } from '../api/db.ts';
import { activate, currentGeneration } from '../api/catalog.ts';
import { fetchSnapshot } from '../api/retailer.ts';

export async function enqueueImport(pool: Pool, scope: Scope, mappingId: string) {
  return scoped(pool, scope, async db => {
    if (!(await db.query('SELECT id FROM mappings WHERE id=$1', [mappingId])).rowCount) throw new AppError('mapping_not_found',404);
    const job = await db.query(`INSERT INTO jobs(tenant_id,environment,mapping_id) VALUES($1,$2,$3)
      ON CONFLICT(tenant_id,environment,mapping_id) WHERE state IN ('pending','running') DO UPDATE SET mapping_id=excluded.mapping_id RETURNING id`, [scope.tenant, scope.environment, mappingId]);
    return job.rows[0].id as string;
  });
}
export async function runImportJob(pool: Pool, scope: Scope, origin: string, token: string, allowLocal = false) {
  const lease = randomUUID();
  const job = await scoped(pool, scope, async db => {
    const result = await db.query(`WITH candidate AS (
      SELECT id FROM jobs WHERE (state='pending' AND available_at<=now()) OR (state='running' AND lease_until<now())
      ORDER BY available_at FOR UPDATE SKIP LOCKED LIMIT 1
    ) UPDATE jobs SET state='running',lease=$1,lease_until=now()+interval '10 minutes',attempts=attempts+1
      WHERE id IN (SELECT id FROM candidate) RETURNING id,mapping_id,attempts`, [lease]);
    return result.rows[0] as { id: string; mapping_id: string; attempts: number } | undefined;
  });
  if (!job) return null;
  try {
    const generation = await currentGeneration(pool, scope);
    if (generation === undefined) throw new AppError('catalog_not_initialized');
    const snapshot = await fetchSnapshot(origin, token, allowLocal);
    return await activate(pool, scope, job.mapping_id, generation, snapshot, { jobId: job.id, token: lease });
  } catch (error) {
    const code = error instanceof AppError ? error.code : 'source_or_validation_failure';
    await scoped(pool, scope, db => db.query(`UPDATE jobs SET state=$1,error_code=$2,available_at=now()+($3*interval '1 second'),lease_until=NULL
      WHERE id=$4 AND lease=$5 AND state='running'`, [job.attempts >= 3 ? 'dead' : 'pending', code, Math.min(60, 2 ** job.attempts) + Math.random(), job.id, lease]));
    throw new AppError(code, 502);
  }
}

