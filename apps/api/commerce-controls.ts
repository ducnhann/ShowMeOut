import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type { Scope } from '../../packages/contracts/catalog.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { scoped } from './db.ts';

export const CommerceControlSchema = z.object({ capability: z.enum(['cart','checkout']), writesEnabled: z.boolean() }).strict();
export type CommerceCapability = z.infer<typeof CommerceControlSchema>['capability'];

export async function commerceControls(pool: Pool, scope: Scope) {
  return scoped(pool, scope, async db => {
    const rows = (await db.query('SELECT * FROM commerce_controls ORDER BY capability')).rows;
    return ['cart','checkout'].map(capability => {
      const row = rows.find(entry => entry.capability === capability);
      return { capability, writesEnabled: row?.writes_enabled ?? true, changedBy: row?.changed_by ?? null, changedAt: row?.changed_at ?? null };
    });
  });
}

export async function setCommerceControl(pool: Pool, scope: Scope, input: unknown, actor: string) {
  const { capability, writesEnabled } = CommerceControlSchema.parse(input);
  if (!actor || actor.length > 401) throw new AppError('invalid_operator');
  await scoped(pool, scope, async db => {
    await db.query(`INSERT INTO commerce_controls VALUES($1,$2,$3,$4,$5,now())
      ON CONFLICT(tenant_id,environment,capability) DO UPDATE SET
      writes_enabled=excluded.writes_enabled,changed_by=excluded.changed_by,changed_at=excluded.changed_at`,
    [scope.tenant, scope.environment, capability, writesEnabled, actor]);
    await db.query(`INSERT INTO commerce_control_events(tenant_id,environment,capability,writes_enabled,changed_by)
      VALUES($1,$2,$3,$4,$5)`, [scope.tenant, scope.environment, capability, writesEnabled, actor]);
  });
}

export async function requireCommerceWrites(db: PoolClient, scope: Scope, capability: CommerceCapability) {
  // Materialize the default so shutdown and dispatch serialize on the same durable row.
  await db.query(`INSERT INTO commerce_controls(tenant_id,environment,capability,writes_enabled,changed_by)
    VALUES($1,$2,$3,true,'initial_default') ON CONFLICT DO NOTHING`, [scope.tenant, scope.environment, capability]);
  const row = (await db.query('SELECT writes_enabled FROM commerce_controls WHERE capability=$1 FOR SHARE', [capability])).rows[0];
  if (!row?.writes_enabled) throw new AppError(`${capability}_writes_disabled`, 503);
}
