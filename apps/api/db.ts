import { Pool, type PoolClient } from 'pg';
import { ScopeSchema, type Scope } from '../../packages/contracts/catalog.ts';

export function database(connectionString: string) {
  const pool = new Pool({ connectionString, max: 6, connectionTimeoutMillis: 5000, idleTimeoutMillis: 10000 });
  const clients = new Set<Promise<void>>();
  pool.on('connect', client => {
    const closed = new Promise<void>(resolve => client.once('end', resolve));
    clients.add(closed);
    void closed.then(() => clients.delete(closed));
  });
  const close = pool.end.bind(pool);
  function end(): Promise<void>;
  function end(callback: () => void): void;
  function end(callback?: (error?: Error) => void): Promise<void> | void {
    // pg-pool removes clients before their sockets end; a DB shutdown must wait for both.
    if (callback) return close((error?: Error) => {
      if (error) return callback(error);
      void Promise.all(clients).then(() => callback());
    });
    return close().then(() => Promise.all(clients)).then(() => undefined);
  }
  pool.end = end;
  return pool;
}
// A request must not sit on a pooled connection while a long import holds its shop. The server answers 503 shop_busy instead.
export const briefLocks=(db:PoolClient)=>db.query("SET LOCAL lock_timeout='2s'");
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

