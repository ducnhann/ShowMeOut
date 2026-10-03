import { Pool, type PoolClient } from 'pg';
import { ScopeSchema, type Scope } from '../../packages/contracts/catalog.ts';

export function database(connectionString: string) {
  return new Pool({ connectionString, max: 6, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000 });
}
export async function scoped<T>(pool: Pool, input: Scope, run: (db: PoolClient) => Promise<T>): Promise<T> {
  const scope = ScopeSchema.parse(input);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query("SELECT set_config('app.tenant', $1, true), set_config('app.environment', $2, true)", [scope.tenant, scope.environment]);
    const result = await run(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { db.release(); }
}

