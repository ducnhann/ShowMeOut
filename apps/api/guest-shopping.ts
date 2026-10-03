import { createHash, randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { Scope } from '../../packages/contracts/catalog.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { scoped } from './db.ts';
import type { CommerceOwner } from './operations.ts';

export const guestToken = () => randomBytes(32).toString('base64url');
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const proof = (value: unknown): string => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) throw new AppError('shopping_session_required', 401);
  return value;
};
export const ucpGuestClient = (profile: string) => `ucp:${hash(profile)}`;
export async function shoppingLock(db: PoolClient, scope: Scope) {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`shopping:${scope.tenant}:${scope.environment}`]);
}
// Independent buckets: changing either an IP or a session cannot reset the tenant/client budget.
export async function admitShopping(pool: Pool, scope: Scope, ip: string, client: string, action: 'request' | 'mint' | 'write', owner?: CommerceOwner) {
  await scoped(pool, scope, async db => {
    await shoppingLock(db, scope);
    await db.query("DELETE FROM shopping_limits WHERE window_start<date_trunc('minute',now())");
    const buckets: [string, number][] = owner
      ? [[`session:${owner.subject}`, 60], ['tenant:work', 900], [`client:${client}:work`, 600]]
      : [[`ip:${hash(ip)}`, 120], ['tenant:request', 1200], [`client:${client}:request`, 600]];
    if (action === 'mint') buckets.push([`mint:ip:${hash(ip)}`, 10], ['tenant:mint', 100], [`mint:client:${client}`, 60]);
    if (action === 'write') buckets.push(['tenant:write', 300], [`write:client:${client}`, 150], ...(owner ? [[`write:${owner.subject}`, 20] as [string, number]] : []));
    const count = Number((await db.query('SELECT count(*) FROM shopping_limits')).rows[0].count);
    const existing = (await db.query('SELECT key,requests FROM shopping_limits WHERE key=ANY($1)', [buckets.map(([key]) => key)])).rows;
    if (count + buckets.filter(([key]) => !existing.some(row => row.key === key)).length > 4096 ||
      buckets.some(([key, limit]) => Number(existing.find(row => row.key === key)?.requests ?? 0) >= limit)) throw new AppError('shopping_rate_limited', 429);
    for (const [key] of buckets) await db.query(`INSERT INTO shopping_limits VALUES($1,$2,$3,date_trunc('minute',now()),1)
      ON CONFLICT(tenant_id,environment,key,window_start) DO UPDATE SET requests=shopping_limits.requests+1`, [scope.tenant, scope.environment, key]);
  });
}
export async function issueGuestSession(pool: Pool, scope: Scope, client: string, ip: string, supplied?: string) {
  const token = supplied === undefined ? guestToken() : proof(supplied);
  // A browser supplies its already durable cookie proof, so a dropped bootstrap response is safe to replay.
  const existing = await scoped(pool, scope, db => db.query('SELECT id,client_id,expires_at FROM guest_sessions WHERE token_hash=$1', [hash(token)]));
  if (existing.rowCount) {
    const row = existing.rows[0];
    if (row.client_id !== client || new Date(row.expires_at) <= new Date()) throw new AppError('shopping_session_expired', 401);
    return { shoppingSession: token, expiresAt: new Date(row.expires_at).toISOString() };
  }
  await admitShopping(pool, scope, ip, client, 'mint');
  return scoped(pool, scope, async db => {
    await shoppingLock(db, scope);
    // Retained histories are deliberately capped too; uncertain operations are never deleted to make room.
    if (Number((await db.query('SELECT count(*) FROM guest_sessions')).rows[0].count) >= 10000) throw new AppError('shopping_capacity_reached', 503);
    const row = (await db.query(`INSERT INTO guest_sessions(tenant_id,environment,token_hash,client_id) VALUES($1,$2,$3,$4)
      ON CONFLICT(tenant_id,environment,token_hash) DO UPDATE SET token_hash=excluded.token_hash RETURNING id,client_id,expires_at`,
    [scope.tenant, scope.environment, hash(token), client])).rows[0];
    if (row.client_id !== client) throw new AppError('shopping_session_required', 401);
    await db.query(`INSERT INTO commerce_grants(tenant_id,environment,subject,client_id,status) VALUES($1,$2,$3,$4,'active') ON CONFLICT DO NOTHING`,
    [scope.tenant, scope.environment, `guest:${row.id}`, client]);
    return { shoppingSession: token, expiresAt: new Date(row.expires_at).toISOString() };
  });
}
export async function guestOwner(pool: Pool, scope: Scope, client: string, token: unknown): Promise<CommerceOwner> {
  return scoped(pool, scope, async db => {
    const row = (await db.query(`SELECT id FROM guest_sessions WHERE token_hash=$1 AND client_id=$2 AND expires_at>now()`, [hash(proof(token)), client])).rows[0];
    if (!row) throw new AppError('shopping_session_required', 401);
    return { subject: `guest:${row.id}`, client };
  });
}
export async function requireGuestLifetime(db: PoolClient, owner: CommerceOwner) {
  if (owner.subject.startsWith('guest:') && !(await db.query('SELECT 1 FROM guest_sessions WHERE id=$1 AND client_id=$2 AND expires_at>now()',
    [owner.subject.slice(6), owner.client])).rowCount) throw new AppError('shopping_session_expired', 401);
}
