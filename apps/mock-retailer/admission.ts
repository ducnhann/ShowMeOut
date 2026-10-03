import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { AppError } from '../../packages/contracts/errors.ts';

export async function admitHosted(pool: Pool, ip: string, method: string) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('hosted:admission',0))");
    await db.query("DELETE FROM hosted_limits WHERE window_start<date_trunc('minute',now())");
    const address = createHash('sha256').update(ip).digest('hex');
    const buckets: [string, number][] = [['global', 1200], [`ip:${address}`, 120]];
    if (method === 'POST') buckets.push(['global:write', 300], [`write:${address}`, 30]);
    const rows = (await db.query('SELECT key,requests FROM hosted_limits WHERE key=ANY($1)', [buckets.map(([key]) => key)])).rows;
    const count = Number((await db.query('SELECT count(*) FROM hosted_limits')).rows[0].count);
    if (count + buckets.filter(([key]) => !rows.some(row => row.key === key)).length > 2048 ||
      buckets.some(([key, limit]) => Number(rows.find(row => row.key === key)?.requests ?? 0) >= limit)) throw new AppError('shopping_rate_limited', 429);
    for (const [key] of buckets) await db.query(`INSERT INTO hosted_limits VALUES($1,date_trunc('minute',now()),1)
      ON CONFLICT(key,window_start) DO UPDATE SET requests=hosted_limits.requests+1`, [key]);
    await db.query('COMMIT');
  } catch (error) { await db.query('ROLLBACK'); throw error; }
  finally { db.release(); }
}
