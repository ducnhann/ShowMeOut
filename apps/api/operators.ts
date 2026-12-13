import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import { briefLocks, scoped } from './db.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import type { Scope } from '../../packages/contracts/catalog.ts';

// Portal access for this tenant. Auth0 proves identity; these rows say who may act, so a new retailer is approved in the portal
// rather than in the Auth0 dashboard. Access is read on every admin request (one small indexed read), so a revocation takes
// effect at once and there is no cache to invalidate.
export const AccessSchema = z.object({ subject: z.string().min(1).max(200), email: z.string().max(254).nullable(),
  role: z.enum(['operator', 'super_admin']), state: z.enum(['pending', 'approved', 'revoked', 'rejected']),
  requestedAt: z.string().datetime(), decidedAt: z.string().datetime().nullable(),
  // The shop registration: what the applicant wrote, and the super admin's reason when they rejected or revoked it.
  shopName: z.string().max(120).nullable().optional(), contactName: z.string().max(100).nullable().optional(),
  phone: z.string().max(20).nullable().optional(), reason: z.string().max(300).nullable().optional(),
  // The shop this operator works for (a registered shop's code); absent for the deployment's own retailer staff.
  sellerId: z.string().max(64).nullable().optional() }).strict();
export type Access = z.infer<typeof AccessSchema>;
export const AccessListSchema = z.object({ operators: z.array(AccessSchema).max(200) }).strict();
export const DecisionSchema = z.object({ subject: z.string().min(1).max(200), state: z.enum(['approved', 'revoked', 'rejected']),
  role: z.enum(['operator', 'super_admin']).optional(), reason: z.string().trim().min(1).max(300).optional() }).strict()
  .refine(value => value.state !== 'rejected' || value.reason, { message: 'reason_required', path: ['reason'] });
// A new shop's application. Every field is required by the portal form; the API also accepts the older email-only request.
export const RegistrationSchema = z.object({ email: z.string().trim().min(3).max(254).optional(), shopName: z.string().trim().min(2).max(120).optional(),
  contactName: z.string().trim().min(2).max(100).optional(), phone: z.string().trim().regex(/^\+?[0-9 .()-]{7,20}$/).optional() }).strict();
export type Registration = z.infer<typeof RegistrationSchema>;
const COLUMNS = 'subject,email,role,state,requested_at,decided_at,shop_name,contact_name,phone,decision_reason,seller_id';
const subjectSchema = z.string().trim().min(1).max(200);
const actorHash = (actor: string) => createHash('sha256').update(actor).digest('hex');
const row = (value: Record<string, unknown>): Access => AccessSchema.parse({ subject: String(value.subject),
  email: value.email === null ? null : String(value.email), role: String(value.role), state: String(value.state),
  requestedAt: new Date(String(value.requested_at)).toISOString(),
  decidedAt: value.decided_at ? new Date(String(value.decided_at)).toISOString() : null,
  ...(value.shop_name != null ? { shopName: String(value.shop_name) } : {}), ...(value.contact_name != null ? { contactName: String(value.contact_name) } : {}),
  ...(value.phone != null ? { phone: String(value.phone) } : {}), ...(value.decision_reason != null ? { reason: String(value.decision_reason) } : {}), ...(value.seller_id != null ? { sellerId: String(value.seller_id) } : {}) });

// Subjects configured for this deployment start out approved, so an existing .env keeps working and the first super admin exists
// before anyone can sign in. Seeding never lowers an existing row: a subject already in the table keeps the state the portal gave it.
export async function seedOperators(pool: Pool, scope: Scope, seeds: { operators?: string[]; superAdmins?: string[] }) {
  const rows = [
    ...(seeds.superAdmins ?? []).map(subject => [subjectSchema.parse(subject), 'super_admin'] as const),
    ...(seeds.operators ?? []).map(subject => [subjectSchema.parse(subject), 'operator'] as const),
  ];
  if (!rows.length) return 0;
  // A subject named as both is a super admin: that row is inserted first and the later insert cannot change it.
  const seen = new Set<string>();
  return scoped(pool, scope, async db => {
    let written = 0;
    for (const [subject, role] of rows) {
      if (seen.has(subject)) continue;
      seen.add(subject);
      // A configured super admin is always made one, even if the row already exists as a plain operator: the deployment's own
      // configuration is the trust root, and without this nobody could ever approve anyone. A plain operator is only ever
      // inserted, so a revocation decided in the portal survives a restart.
      const result = role === 'super_admin'
        ? await db.query(`INSERT INTO operators(tenant_id,environment,subject,role,state,decided_at,decided_by)
            VALUES($1,$2,$3,'super_admin','approved',now(),'deployment-configuration')
            ON CONFLICT(tenant_id,environment,subject) DO UPDATE SET role='super_admin',state='approved',decided_at=now(),decided_by='deployment-configuration'
            WHERE operators.role<>'super_admin' OR operators.state<>'approved'`, [scope.tenant, scope.environment, subject])
        : await db.query(`INSERT INTO operators(tenant_id,environment,subject,role,state,decided_at,decided_by)
            VALUES($1,$2,$3,'operator','approved',now(),'deployment-configuration') ON CONFLICT(tenant_id,environment,subject) DO NOTHING`,
        [scope.tenant, scope.environment, subject]);
      written += result.rowCount ?? 0;
    }
    return written;
  });
}
export async function operatorAccess(pool: Pool, scope: Scope, subject: string) {
  const value = subjectSchema.parse(subject);
  return scoped(pool, scope, async db => {
    const result = await db.query(`SELECT ${COLUMNS} FROM operators WHERE subject=$1`, [value]);
    return result.rows[0] ? row(result.rows[0]) : undefined;
  });
}
// Anyone who signs in with a valid token may register a shop once; asking again changes nothing, so a revocation cannot be undone
// by re-requesting, and a request can never grant anything by itself. The one exception is a rejected application: the applicant
// may correct it and send it again, which puts it back in the super admin's queue.
export async function requestAccess(pool: Pool, scope: Scope, subject: string, input: Registration = {}) {
  const value = subjectSchema.parse(subject); const form = RegistrationSchema.parse(input);
  return scoped(pool, scope, async db => {
    await briefLocks(db);
    await db.query(`INSERT INTO operators(tenant_id,environment,subject,email,shop_name,contact_name,phone) VALUES($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT(tenant_id,environment,subject) DO UPDATE SET email=excluded.email,shop_name=excluded.shop_name,contact_name=excluded.contact_name,
        phone=excluded.phone,state='pending',requested_at=now(),decided_at=NULL,decided_by=NULL,decision_reason=NULL WHERE operators.state='rejected'`,
    [scope.tenant, scope.environment, value, form.email ?? null, form.shopName ?? null, form.contactName ?? null, form.phone ?? null]);
    const result = await db.query(`SELECT ${COLUMNS} FROM operators WHERE subject=$1`, [value]);
    return row(result.rows[0]);
  });
}
// shop: only that shop's people (a shop owner's view of their staff); undefined: everyone (the super admin's view).
export async function listOperators(pool: Pool, scope: Scope, shop?: string) {
  return scoped(pool, scope, async db => AccessListSchema.parse({ operators: (await db.query(
    `SELECT ${COLUMNS} FROM operators WHERE ($1::text IS NULL OR seller_id=$1)
     ORDER BY CASE state WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,requested_at,subject LIMIT 200`, [shop ?? null])).rows.map(row) }));
}
// Only a super admin may decide, and never about their own access: that keeps one approved super admin from locking themselves
// out or quietly promoting themselves, and makes every change traceable to another person.
// shop: the deciding shop owner's shop. They decide only that shop's staff, never a role, and never the shop's own registration.
export async function decideOperator(pool: Pool, scope: Scope, input: unknown, actor: { subject: string; label: string }, shop?: string) {
  const decision = DecisionSchema.parse(input);
  if (decision.subject === actor.subject) throw new AppError('cannot_decide_own_access', 409);
  if (shop && decision.role) throw new AppError('shop_cannot_set_role', 403);
  return scoped(pool, scope, async db => {
    // An import in progress holds the row of the person who approved it.
    await briefLocks(db);
    const current = (await db.query('SELECT role,state,seller_id FROM operators WHERE subject=$1 FOR UPDATE', [decision.subject])).rows[0];
    if (!current) throw new AppError('operator_not_found', 404);
    // A new shop's owner is decided with the shop itself, under Retailers, so the shop and its owner never disagree.
    if (current.seller_id && current.state === 'pending' && (await db.query("SELECT 1 FROM shops WHERE seller_id=$1 AND state='pending'", [current.seller_id])).rowCount)
      throw new AppError('decide_shop_in_retailers', 409);
    // A shop owner reaches only the operators of their own shop; anyone else is "not found", so other shops' people stay unknown.
    if (shop && (current.seller_id !== shop || current.role !== 'operator')) throw new AppError('operator_not_found', 404);
    // Rejecting answers an application; access already given is revoked instead.
    if (decision.state === 'rejected' && current.state !== 'pending') throw new AppError('only_pending_can_be_rejected', 409);
    const role = decision.role ?? String(current.role);
    const updated = await db.query(`UPDATE operators SET state=$2,role=$3,decided_at=now(),decided_by=$4,decision_reason=$5 WHERE subject=$1
      RETURNING ${COLUMNS}`, [decision.subject, decision.state, role, actor.subject, decision.state === 'approved' ? null : decision.reason ?? null]);
    await db.query('INSERT INTO operator_events(tenant_id,environment,subject,state,role,actor_hash,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [scope.tenant, scope.environment, decision.subject, decision.state, role, actorHash(actor.label), decision.reason ?? null]);
    return row(updated.rows[0]);
  });
}
export async function operatorHistory(pool: Pool, scope: Scope, limit = 20, shop?: string) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new AppError('invalid_history_limit');
  // Events carry no shop: a shop owner sees the events of the people who belong to their shop now.
  return scoped(pool, scope, async db => ({ history: (await db.query(
    `SELECT e.subject,e.state,e.role,e.actor_hash,e.changed_at,e.reason FROM operator_events e
     WHERE $2::text IS NULL OR EXISTS(SELECT 1 FROM operators o WHERE o.subject=e.subject AND o.seller_id=$2) ORDER BY e.changed_at DESC LIMIT $1`, [limit, shop ?? null])).rows
    .map(value => ({ subject: String(value.subject), state: String(value.state), role: String(value.role),
      actor: String(value.actor_hash).slice(0, 8), changedAt: new Date(String(value.changed_at)).toISOString(),
      ...(value.reason != null ? { reason: String(value.reason) } : {}) })) }));
}
