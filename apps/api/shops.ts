import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { Scope } from '../../packages/contracts/catalog.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { industries, numberedCode, orderModes, shopCodeFrom, ShopCodeSchema, ShopRegistrationSchema, shopSizes, shopTermsVersion } from '../../packages/contracts/shop-profile.ts';
import type { Principal } from './auth.ts';
import { briefLocks, scoped } from './db.ts';
import { operatorAccess } from './operators.ts';
import {sourceHealth,SourceHealthSchema,type Registry} from './catalog-sources.ts';

// "Become a seller": someone signed in registers a new shop on ShowMeOut. The shop and its first operator wait for the ShowMeOut
// super admin, who approves (the shop becomes active and its owner an operator of that shop only) or rejects with a reason the
// owner sees. A rejected registration can be corrected and sent again. Shops already in the retailer feed need no registration.
export const ShopSchema = z.object({ sellerId: z.string(), name: z.string(), contactName: z.string(), email: z.string(), phone: z.string(),
  state: z.enum(['pending', 'active', 'rejected']), reason: z.string().nullable(), owner: z.string(), termsVersion: z.string(),
  requestedAt: z.string().datetime(), decidedAt: z.string().datetime().nullable(),
  // Empty for shops registered before the form asked for them.
  website: z.string().nullable(), industry: z.enum(industries).nullable(), catalogSize: z.enum(shopSizes).nullable(), taxCode: z.string().nullable(), orderMode: z.enum(orderModes) }).strict();
export type Shop = z.infer<typeof ShopSchema>;
export const ShopListSchema = z.object({ shops: z.array(ShopSchema.extend({health:SourceHealthSchema.optional()})).max(200) }).strict();
export const ShopDecisionSchema = z.object({ sellerId: ShopCodeSchema, state: z.enum(['active', 'rejected']), reason: z.string().trim().min(1).max(300).optional() }).strict()
  .refine(value => value.state !== 'rejected' || value.reason, { message: 'reason_required', path: ['reason'] });

const shop = (row: Record<string, any>): Shop => ShopSchema.parse({ sellerId: row.seller_id, name: row.name, contactName: row.contact_name, email: row.email,
  phone: row.phone, state: row.state, reason: row.reason ?? null, owner: row.owner_subject, termsVersion: row.terms_version,
  requestedAt: new Date(row.requested_at).toISOString(), decidedAt: row.decided_at ? new Date(row.decided_at).toISOString() : null,
  website: row.website ?? null, industry: row.industry ?? null, catalogSize: row.catalog_size ?? null, taxCode: row.tax_code ?? null, orderMode: row.order_mode });
const actorHash = (label: string) => createHash('sha256').update(label).digest('hex');

// Where a shop hears about its orders. Shops of the shared feed never registered, so they have no address.
export const shopEmail = (pool: Pool, scope: Scope, seller: string) => scoped(pool, scope, async db =>
  (await db.query("SELECT email FROM shops WHERE seller_id=$1 AND state='active'", [seller])).rows[0]?.email as string | undefined);

// Whether a shop may take new orders as far as ShowMeOut is concerned: not suspended or locked, and approved if it registered here.
export const shopOpen = (pool: Pool, scope: Scope, seller: string) => scoped(pool, scope, async db =>
  !(await db.query(`SELECT 1 FROM seller_states WHERE seller_id=$1 AND state<>'active' UNION ALL SELECT 1 FROM shops WHERE seller_id=$1 AND state<>'active' LIMIT 1`, [seller])).rowCount);

export async function registerShop(pool: Pool, scope: Scope, subject: string, input: unknown) {
  const form = ShopRegistrationSchema.parse(input);
  const standing = await operatorAccess(pool, scope, subject);
  // Staff of the deployment's own retailer, a super admin, or an approved operator already has a workspace.
  if (standing && standing.state !== 'rejected' && !(standing.state === 'pending' && !standing.sellerId)) throw new AppError('already_registered', 409);
  return scoped(pool, scope, async db => {
    await briefLocks(db);
    // One registration at a time, so that two shops of the same name get two codes.
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`shop-registration:${scope.tenant}:${scope.environment}`]);
    const mine = (await db.query('SELECT seller_id,state FROM shops WHERE owner_subject=$1 FOR UPDATE', [subject])).rows[0];
    if (mine && mine.state !== 'rejected') throw new AppError('already_registered', 409);
    // A code is a shop's identity everywhere (search, orders, policies): it cannot be one a shop in the feed or another registration uses.
    const taken = async (code: string) => Boolean((await db.query(`SELECT 1 FROM shops WHERE seller_id=$1 AND owner_subject<>$2
      UNION ALL SELECT 1 FROM variants WHERE item->'seller'->>'id'=$1 AND tombstone_revision IS NULL LIMIT 1`, [code, subject])).rowCount);
    // A code the owner chose is theirs to change; one made from the name takes the next free number.
    let code = form.shopCode ?? shopCodeFrom(form.shopName);
    if (form.shopCode) { if (await taken(code)) throw new AppError('shop_code_taken', 409); }
    else for (let n = 2; await taken(code); n++) { if (n > 50) throw new AppError('shop_code_taken', 409); code = numberedCode(shopCodeFrom(form.shopName), n); }
    const values = [subject, code, form.shopName, form.contactName, form.email, form.phone, shopTermsVersion, form.website ?? null, form.industry ?? null, form.catalogSize ?? null, form.taxCode ?? null, form.orderMode];
    if (mine) await db.query('UPDATE shops SET seller_id=$2,name=$3,contact_name=$4,email=$5,phone=$6,state=\'pending\',reason=NULL,terms_version=$7,terms_accepted_at=now(),website=$8,industry=$9,catalog_size=$10,tax_code=$11,order_mode=$12,requested_at=now(),decided_at=NULL,visibility=\'not_live\',visibility_changed_at=NULL WHERE owner_subject=$1', values);
    else await db.query(`INSERT INTO shops(owner_subject,seller_id,name,contact_name,email,phone,terms_version,website,industry,catalog_size,tax_code,order_mode,tenant_id,environment,terms_accepted_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now())`, [...values, scope.tenant, scope.environment]);
    // The owner waits as an operator of that shop only; their standing shows the same details on the access page.
    // A decision made since the check above stands: an approval or a revocation is never turned back into waiting.
    const asked = await db.query(`INSERT INTO operators(tenant_id,environment,subject,email,shop_name,contact_name,phone,seller_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT(tenant_id,environment,subject) DO UPDATE SET email=excluded.email,shop_name=excluded.shop_name,contact_name=excluded.contact_name,phone=excluded.phone,
        seller_id=excluded.seller_id,state='pending',requested_at=now(),decided_at=NULL,decided_by=NULL,decision_reason=NULL
      WHERE operators.state='rejected' OR (operators.state='pending' AND operators.seller_id IS NULL)`,
    [scope.tenant, scope.environment, subject, form.email, form.shopName, form.contactName, form.phone, code]);
    if (!asked.rowCount) throw new AppError('already_registered', 409);
    return shop((await db.query('SELECT * FROM shops WHERE owner_subject=$1', [subject])).rows[0]);
  });
}
export async function listShops(pool: Pool, scope: Scope) {
  return scoped(pool, scope, async db => {
    const shops=(await db.query(`SELECT * FROM shops ORDER BY CASE state WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END,requested_at LIMIT 200`)).rows.map(shop);
    const health=await sourceHealth(db,shops.filter(s=>s.state==='active').map(s=>s.sellerId));
    return ShopListSchema.parse({shops:shops.map(s=>({...s,health:health.get(s.sellerId)}))});
  });
}
export async function decideShop(pool: Pool, scope: Scope, input: unknown, actor: { subject: string; label: string },registry?:Registry) {
  const decision = ShopDecisionSchema.parse(input);
  return scoped(pool, scope, async db => {
    await briefLocks(db);
    const current = (await db.query('SELECT * FROM shops WHERE seller_id=$1 FOR UPDATE', [decision.sellerId])).rows[0];
    if (!current) throw new AppError('shop_not_found', 404);
    if (current.state !== 'pending') throw new AppError('only_pending_can_be_decided', 409);
    if (current.owner_subject === actor.subject) throw new AppError('cannot_decide_own_access', 409);
    const reason = decision.state === 'rejected' ? decision.reason! : decision.reason ?? 'Registration approved';
    const updated = (await db.query('UPDATE shops SET state=$2,reason=$3,decided_at=now() WHERE seller_id=$1 RETURNING *',
      [decision.sellerId, decision.state, decision.state === 'rejected' ? reason : null])).rows[0];
    // The owner follows the shop: approved as an operator of this shop only, or rejected with the same reason.
    const state = decision.state === 'active' ? 'approved' : 'rejected';
    await db.query(`UPDATE operators SET state=$2,role='operator',seller_id=$3,decided_at=now(),decided_by=$4,decision_reason=$5 WHERE subject=$1`,
      [current.owner_subject, state, decision.sellerId, actor.subject, decision.state === 'rejected' ? reason : null]);
    await db.query('INSERT INTO operator_events(tenant_id,environment,subject,state,role,actor_hash,reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [scope.tenant, scope.environment, current.owner_subject, state, 'operator', actorHash(actor.label), decision.state === 'rejected' ? reason : null]);
    await db.query('INSERT INTO platform_events(tenant_id,environment,kind,target,state,reason,actor_hash) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [scope.tenant, scope.environment, 'seller', decision.sellerId, decision.state, reason, actorHash(actor.label)]);
    if(decision.state==='active')await registry?.seedDemo(db,decision.sellerId);
    return shop(updated);
  });
}
// Staff join an active shop by its code and wait for the shop's owner. Shop codes are public (shoppers see them), so anyone may ask;
// nobody gets in without the owner's approval.
export const JoinSchema = z.object({ joinShop: ShopCodeSchema, email: z.string().trim().email().max(254), contactName: z.string().trim().min(2).max(100) }).strict();
export async function joinShop(pool: Pool, scope: Scope, subject: string, input: unknown) {
  const form = JoinSchema.parse(input);
  const standing = await operatorAccess(pool, scope, subject);
  if (standing && standing.state !== 'rejected') throw new AppError('already_registered', 409);
  return scoped(pool, scope, async db => {
    await briefLocks(db);
    if (!(await db.query("SELECT 1 FROM shops WHERE seller_id=$1 AND state='active'", [form.joinShop])).rowCount) throw new AppError('shop_not_active', 409);
    const asked = await db.query(`INSERT INTO operators(tenant_id,environment,subject,email,contact_name,seller_id) VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT(tenant_id,environment,subject) DO UPDATE SET email=excluded.email,contact_name=excluded.contact_name,seller_id=excluded.seller_id,
        shop_name=NULL,phone=NULL,state='pending',requested_at=now(),decided_at=NULL,decided_by=NULL,decision_reason=NULL WHERE operators.state='rejected'`,
    [scope.tenant, scope.environment, subject, form.email, form.contactName, form.joinShop]);
    if (!asked.rowCount) throw new AppError('already_registered', 409);
  });
}
// What the signed-in person registered, for their own page.
export async function ownShop(pool: Pool, scope: Scope, subject: string) {
  return scoped(pool, scope, async db => { const row = (await db.query('SELECT * FROM shops WHERE owner_subject=$1', [subject])).rows[0]; return row ? shop(row) : undefined; });
}
// The owner accepts a new version of the terms. The version comes from the page they read, so a change in between is not accepted unseen.
export async function acceptShopTerms(pool: Pool, scope: Scope, sellerId: string, subject: string, input: unknown) {
  const { version } = z.strictObject({ version: z.string().max(40) }).parse(input);
  if (version !== shopTermsVersion) throw new AppError('terms_changed', 409);
  return scoped(pool, scope, async db => {
    if (!(await db.query("UPDATE shops SET terms_version=$3,terms_accepted_at=now() WHERE seller_id=$1 AND owner_subject=$2 AND state='active'", [sellerId, subject, version])).rowCount)
      throw new AppError('shop_owner_required', 403);
    return { version };
  });
}
// Only the person who registered the shop decides its staff.
export async function shopOwner(pool: Pool, scope: Scope, sellerId: string, subject: string) {
  return scoped(pool, scope, async db => Boolean((await db.query("SELECT 1 FROM shops WHERE seller_id=$1 AND owner_subject=$2 AND state='active'", [sellerId, subject])).rowCount));
}
export function registerShops(app: FastifyInstance, pool: Pool, scope: Scope, superAdmin: (request: FastifyRequest) => Principal,registry?:Registry) {
  app.get('/admin/platform/shops/:shop/source-health',async request=>{
    superAdmin(request);
    z.strictObject({}).parse(request.query);
    const {shop}=z.strictObject({shop:ShopCodeSchema}).parse(request.params);
    const health=await scoped(pool,scope,async db=>(await sourceHealth(db,[shop])).get(shop));
    if(!health)throw new AppError('shop_not_found',404);
    return health;
  });
  app.get('/admin/platform/shops', async request => { superAdmin(request); z.object({}).strict().parse(request.query); return listShops(pool, scope); });
  app.put('/admin/platform/shops', async request => {
    const principal = superAdmin(request);
    return { shop: await decideShop(pool, scope, request.body, { subject: principal.subject, label: `${principal.client}:${principal.subject}` },registry) };
  });
}
