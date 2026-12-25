import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import type { Scope } from '../../packages/contracts/catalog.ts';
import type { RetailerOperation } from '../../packages/contracts/commerce.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { scoped } from './db.ts';
import { requireGuestLifetime, shoppingLock } from './guest-shopping.ts';
import { requireChannel, recordConfirmedOrder, type Channel } from './retailer-settings.ts';
import { requireCommerceWrites } from './commerce-controls.ts';

export type CommerceOwner = { subject: string; client: string; channel?: Channel };
export type RetailerIntent = RetailerOperation extends infer Operation ? Operation extends RetailerOperation ? Omit<Operation, 'operationId' | 'ownerKey' | 'buyerSubject'> : never : never;
type Outcome = Record<string, unknown> & { status: 'succeeded' | 'failed_confirmed' };
export type RetailerOperations = {
  guarantee: 'durable_idempotency';
  execute(operation: RetailerOperation): Promise<Outcome>;
  lookup(operationId: string, ownerKey: string, operation?: RetailerOperation): Promise<Outcome | null>;
};
export type RetailerCommerce = RetailerOperations & {
  getCart(id: string, ownerKey: string): Promise<Record<string, unknown>>;
  getCheckout(id: string, ownerKey: string): Promise<Record<string, unknown>>;
  getOrder(id: string, ownerKey: string): Promise<Record<string, unknown>>;
};

const canonical = (value: unknown): string => Array.isArray(value) ? `[${value.map(canonical).join(',')}]` :
  value && typeof value === 'object' ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}` : JSON.stringify(value);
const ownerKey = (scope: Scope, owner: CommerceOwner) => createHash('sha256').update(`${scope.tenant}\0${scope.environment}\0${owner.subject}\0${owner.client}`).digest('hex');
const slot = (intent: RetailerIntent) => intent.type === 'create_cart' ? 'cart:create' :
  'cartId' in intent ? `cart:${intent.cartId}` : `checkout:${intent.checkoutId}`;
const stateFor = (outcome: Outcome) => outcome.status === 'succeeded' ? 'succeeded' : 'failed_confirmed';
const retailerOperation = (intent: RetailerIntent, id: string, scope: Scope, owner: CommerceOwner): RetailerOperation =>
  ({ ...intent, operationId: id, ownerKey: ownerKey(scope, owner),
    ...(intent.type === 'create_checkout' && !owner.subject.startsWith('guest:') ? { buyerSubject: owner.subject } : {}),
    ...(intent.type === 'create_checkout' && owner.channel ? { channel: owner.channel } : {}) });

export async function setCommerceGrant(pool: Pool, scope: Scope, owner: CommerceOwner, status: 'active' | 'revoked') {
  if (!owner.subject || !owner.client || owner.subject.length > 200 || owner.client.length > 200) throw new AppError('invalid_owner');
  await scoped(pool, scope, db => db.query(`INSERT INTO commerce_grants(tenant_id,environment,subject,client_id,status)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(tenant_id,environment,subject,client_id)
    DO UPDATE SET status=excluded.status,updated_at=now()`, [scope.tenant, scope.environment, owner.subject, owner.client, status]));
}

export async function provisionCommerceGrant(pool: Pool, scope: Scope, owner: CommerceOwner) {
  if (!owner.subject || !owner.client || owner.subject.length > 200 || owner.client.length > 200) throw new AppError('invalid_owner');
  await scoped(pool, scope, db => db.query(`INSERT INTO commerce_grants(tenant_id,environment,subject,client_id,status)
    VALUES($1,$2,$3,$4,'active') ON CONFLICT DO NOTHING`, [scope.tenant, scope.environment, owner.subject, owner.client]));
}

// The owner's open cart as last recorded: active, unexpired and not yet turned into a checkout (a checkout outcome does not
// carry its cart, so an owned checkout naming the cart marks it checked out). The retailer stays authoritative; readActiveCart
// confirms with it.
async function activeCartId(db: PoolClient, owner: CommerceOwner) {
  return (await db.query(`SELECT c.retailer_id FROM owned_resources c WHERE c.subject=$1 AND c.client_id=$2 AND c.kind='cart'
    AND c.expires_at>now() AND c.state->>'status'='active' AND NOT EXISTS (SELECT 1 FROM owned_resources k
      WHERE k.subject=c.subject AND k.client_id=c.client_id AND k.kind='checkout' AND k.state->>'cartId'=c.retailer_id::text)
    ORDER BY c.expires_at DESC LIMIT 1`, [owner.subject, owner.client])).rows[0]?.retailer_id as string | undefined;
}

// singleCart: reject create_cart while the owner has an open cart (MCP keeps one cart per shopping session). A replay of an
// already prepared operation is still answered, so a lost reply stays recoverable.
export async function prepareOperation(pool: Pool, scope: Scope, owner: CommerceOwner, intent: RetailerIntent, requestedId?: string,
  options: { singleCart?: boolean } = {}) {
  const serialized = canonical(intent); const hash = createHash('sha256').update(serialized).digest('hex'); const operationSlot = slot(intent);
  return scoped(pool, scope, async db => {
    // Take the scope lock before row locks in both preparation and execution.
    await shoppingLock(db, scope);
    await requireGuestLifetime(db, owner);
    const grant = (await db.query('SELECT status FROM commerce_grants WHERE subject=$1 AND client_id=$2 FOR UPDATE', [owner.subject, owner.client])).rows[0];
    if (grant?.status !== 'active') throw new AppError('grant_inactive', 403);
    if (requestedId) {
      const existing = (await db.query('SELECT id,state,request_hash FROM operation_intents WHERE id=$1 AND subject=$2 AND client_id=$3',
        [requestedId, owner.subject, owner.client])).rows[0];
      if (existing) {
        if (existing.request_hash !== hash) throw new AppError('operation_payload_conflict', 409);
        return { id: existing.id as string, state: existing.state as string };
      }
    }
    if (!intent.type.startsWith('cancel_')) await requireChannel(db, owner.channel);
    if (Number((await db.query('SELECT count(*) FROM operation_intents')).rows[0].count) >= 50000) throw new AppError('shopping_capacity_reached', 503);
    if (options.singleCart && intent.type === 'create_cart' && await activeCartId(db, owner)) throw new AppError('active_cart_exists', 409);
    await requireCommerceWrites(db, scope, intent.type.includes('checkout') ? 'checkout' : 'cart');
    const resourceId = 'cartId' in intent ? intent.cartId : 'checkoutId' in intent ? intent.checkoutId : undefined;
    if (resourceId) {
      const kind = 'cartId' in intent ? 'cart' : 'checkout';
      if (!(await db.query('SELECT 1 FROM owned_resources WHERE subject=$1 AND client_id=$2 AND kind=$3 AND retailer_id=$4 AND expires_at>now()',
        [owner.subject, owner.client, kind, resourceId])).rowCount) throw new AppError('ownership_denied', 403);
    }
    await db.query(`UPDATE operation_intents SET state='expired',updated_at=now()
      WHERE subject=$1 AND client_id=$2 AND slot=$3 AND state='prepared' AND valid_until<=now()`,
    [owner.subject, owner.client, operationSlot]);
    const inserted = await db.query(`INSERT INTO operation_intents(tenant_id,environment,subject,client_id,slot,kind,request_hash,input,state,id,channel)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,'prepared',COALESCE($9::uuid,gen_random_uuid()),$10) ON CONFLICT DO NOTHING RETURNING id,state`,
    [scope.tenant, scope.environment, owner.subject, owner.client, operationSlot, intent.type, hash, intent, requestedId ?? null, owner.channel ?? null]);
    if (inserted.rowCount) return inserted.rows[0] as { id: string; state: string };
    if (requestedId) {
      const raced = (await db.query('SELECT id,state,request_hash FROM operation_intents WHERE id=$1 AND subject=$2 AND client_id=$3',
        [requestedId, owner.subject, owner.client])).rows[0];
      if (raced?.request_hash === hash) return { id: raced.id as string, state: raced.state as string };
    }
    const pending = (await db.query(`SELECT id,state,request_hash FROM operation_intents
      WHERE subject=$1 AND client_id=$2 AND slot=$3 AND state IN ('prepared','executing','unknown_outcome') FOR UPDATE`,
    [owner.subject, owner.client, operationSlot])).rows[0];
    if (!pending || pending.request_hash !== hash || (requestedId && pending.id !== requestedId)) throw new AppError('operation_slot_conflict', 409);
    return { id: pending.id as string, state: pending.state as string };
  });
}

async function recordResources(db: PoolClient, scope: Scope, operation: { id: string; subject: string; client_id: string; channel: Channel | null }, outcome: Outcome) {
  for (const [kind, ttl] of [['cart', '24 hours'], ['checkout', '30 minutes']] as const) {
    const value = outcome[kind]; const id = value && typeof value === 'object' ? (value as Record<string, unknown>).id : undefined;
    if (!z.string().uuid().safeParse(id).success) continue;
    await db.query(`INSERT INTO owned_resources(tenant_id,environment,subject,client_id,kind,retailer_id,operation_id,expires_at,state,channel)
      VALUES($1,$2,$3,$4,$5,$6,$7,now()+$8::interval,$9,$10) ON CONFLICT(tenant_id,environment,kind,retailer_id)
      DO UPDATE SET state=excluded.state`,
    [scope.tenant, scope.environment, operation.subject, operation.client_id, kind, id, operation.id, ttl, value, operation.channel]);
  }
}

async function saveOutcome(pool: Pool, scope: Scope, id: string, outcome: Outcome) {
  return scoped(pool, scope, async db => {
    const operation = (await db.query('SELECT id,subject,client_id,channel FROM operation_intents WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!operation) throw new AppError('operation_not_found', 404);
    await db.query('UPDATE operation_intents SET state=$1,outcome=$2,lease=NULL,lease_until=NULL,updated_at=now() WHERE id=$3', [stateFor(outcome), outcome, id]);
    if (outcome.status === 'succeeded') await recordResources(db, scope, operation, outcome);
    return { id, state: stateFor(outcome), outcome };
  });
}

export async function recoverOperation(pool: Pool, scope: Scope, owner: CommerceOwner, id: string, retailer: RetailerOperations) {
  const operation = await scoped(pool, scope, async db => {
    const row = (await db.query('SELECT * FROM operation_intents WHERE id=$1 AND subject=$2 AND client_id=$3', [id, owner.subject, owner.client])).rows[0];
    if (!row) throw new AppError('operation_not_found', 404);
    if (row.state === 'prepared') {
      if (!row.kind.startsWith('cancel_')) await requireChannel(db, row.channel);
      return { terminal: true, row };
    }
    if (['succeeded','failed_confirmed','expired'].includes(row.state)) return { terminal: true, row };
    await db.query('UPDATE operation_intents SET state=$1,last_recovery_at=now(),updated_at=now() WHERE id=$2', ['unknown_outcome', id]);
    return { terminal: false, row };
  });
  if (operation.terminal) return { id, state: operation.row.state, outcome: operation.row.outcome };
  try {
    const outcome = await retailer.lookup(id, ownerKey(scope, owner), retailerOperation(operation.row.input as RetailerIntent, id, scope, owner));
    return outcome ? await saveOutcome(pool, scope, id, outcome) : { id, state: 'unknown_outcome', outcome: null };
  } catch {
    return { id, state: 'unknown_outcome', outcome: null };
  }
}

export async function executeOperation(pool: Pool, scope: Scope, owner: CommerceOwner, id: string, retailer: RetailerOperations,
  options: { singleCart?: boolean } = {}) {
  if (retailer.guarantee !== 'durable_idempotency') throw new AppError('unsafe_retailer_guarantee', 503);
  const claimed = await scoped(pool, scope, async db => {
    await shoppingLock(db, scope);
    const row = (await db.query('SELECT * FROM operation_intents WHERE id=$1 AND subject=$2 AND client_id=$3 FOR UPDATE', [id, owner.subject, owner.client])).rows[0];
    if (!row) throw new AppError('operation_not_found', 404);
    await requireGuestLifetime(db, owner);
    const grant = (await db.query('SELECT status FROM commerce_grants WHERE subject=$1 AND client_id=$2', [owner.subject, owner.client])).rows[0];
    if (row.state !== 'prepared' && grant?.status !== 'active') throw new AppError('grant_inactive', 403);
    if (['succeeded','failed_confirmed','expired'].includes(row.state)) return { dispatch: false, terminal: true, row };
    if (row.state !== 'prepared') return { dispatch: false, terminal: false, row };
    if (grant?.status !== 'active') {
      const outcome = { status: 'failed_confirmed', error: 'grant_inactive' } satisfies Outcome;
      await db.query("UPDATE operation_intents SET state='failed_confirmed',outcome=$1,updated_at=now() WHERE id=$2", [outcome, id]);
      return { dispatch: false, terminal: true, row: { ...row, state: 'failed_confirmed', outcome } };
    }
    if (new Date(row.valid_until) <= new Date()) {
      await db.query("UPDATE operation_intents SET state='expired',updated_at=now() WHERE id=$1", [id]);
      return { dispatch: false, terminal: true, row: { ...row, state: 'expired' } };
    }
    if (options.singleCart && row.kind === 'create_cart' && await activeCartId(db, owner)) {
      const outcome = { status: 'failed_confirmed', error: 'active_cart_exists' } satisfies Outcome;
      await db.query("UPDATE operation_intents SET state='failed_confirmed',outcome=$1,updated_at=now() WHERE id=$2", [outcome, id]);
      return { dispatch: false, terminal: true, row: { ...row, state: 'failed_confirmed', outcome } };
    }
    if (!row.kind.startsWith('cancel_')) await requireChannel(db, row.channel);
    await requireCommerceWrites(db, scope, row.kind.includes('checkout') ? 'checkout' : 'cart');
    if (Number((await db.query("SELECT count(*) FROM operation_intents WHERE state='executing' AND lease_until>now()")).rows[0].count) >= 12) throw new AppError('retailer_busy', 429);
    const lease = randomUUID();
    await db.query("UPDATE operation_intents SET state='executing',dispatched_at=COALESCE(dispatched_at,now()),lease=$1,lease_until=now()+interval '1 minute',updated_at=now() WHERE id=$2", [lease, id]);
    return { dispatch: true, terminal: false, row };
  });
  if (claimed.terminal) return { id, state: claimed.row.state, outcome: claimed.row.outcome };
  if (!claimed.dispatch) return recoverOperation(pool, scope, owner, id, retailer);
  const intent = claimed.row.input as RetailerIntent;
  const operation = retailerOperation(intent, id, scope, owner);
  try { return await saveOutcome(pool, scope, id, await retailer.execute(operation)); }
  catch {
    await scoped(pool, scope, db => db.query("UPDATE operation_intents SET state='unknown_outcome',lease=NULL,lease_until=NULL,updated_at=now() WHERE id=$1", [id]));
    return { id, state: 'unknown_outcome', outcome: null };
  }
}

export async function getOperation(pool: Pool, scope: Scope, owner: CommerceOwner, id: string) {
  return scoped(pool, scope, async db => {
    await requireGuestLifetime(db, owner);
    const grant = (await db.query('SELECT status FROM commerce_grants WHERE subject=$1 AND client_id=$2', [owner.subject, owner.client])).rows[0];
    if (grant?.status !== 'active') throw new AppError('grant_inactive', 403);
    const row = (await db.query(`SELECT id,kind,state,outcome,created_at,updated_at FROM operation_intents
      WHERE id=$1 AND subject=$2 AND client_id=$3`, [id, owner.subject, owner.client])).rows[0];
    if (!row) throw new AppError('operation_not_found', 404);
    return row;
  });
}

// The prepared intent of an owned operation (internal: lets a tool continue a checkout it started).
export async function operationInput(pool: Pool, scope: Scope, owner: CommerceOwner, id: string) {
  return scoped(pool, scope, async db => (await db.query('SELECT input FROM operation_intents WHERE id=$1 AND subject=$2 AND client_id=$3',
    [id, owner.subject, owner.client])).rows[0]?.input as RetailerIntent | undefined);
}

export async function listRecentOperations(pool: Pool, scope: Scope, owner: CommerceOwner) {
  return scoped(pool, scope, async db => {
    await requireGuestLifetime(db, owner);
    const grant = (await db.query('SELECT status FROM commerce_grants WHERE subject=$1 AND client_id=$2', [owner.subject, owner.client])).rows[0];
    if (grant?.status !== 'active') throw new AppError('grant_inactive', 403);
    return (await db.query(`SELECT id,kind,state,outcome,created_at,updated_at FROM operation_intents
      WHERE subject=$1 AND client_id=$2 ORDER BY created_at DESC LIMIT 20`, [owner.subject, owner.client])).rows;
  });
}

export async function readCart(pool: Pool, scope: Scope, owner: CommerceOwner, cartId: string, retailer: RetailerCommerce) {
  await scoped(pool, scope, async db => {
    await requireGuestLifetime(db, owner);
    const grant = (await db.query('SELECT status FROM commerce_grants WHERE subject=$1 AND client_id=$2', [owner.subject, owner.client])).rows[0];
    if (grant?.status !== 'active') throw new AppError('grant_inactive', 403);
    const owned = await db.query(`SELECT 1 FROM owned_resources WHERE subject=$1 AND client_id=$2
      AND kind='cart' AND retailer_id=$3 AND expires_at>now()`, [owner.subject, owner.client, cartId]);
    if (!owned.rowCount) throw new AppError('ownership_denied', 403);
  });
  return retailer.getCart(cartId, ownerKey(scope, owner));
}

// The owner's open cart read from the retailer, or null. A cart the retailer no longer reports as active has its recorded state
// refreshed, so it stops counting as open; the next candidate (normally none) is then tried.
export async function readActiveCart(pool: Pool, scope: Scope, owner: CommerceOwner, retailer: RetailerCommerce) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const id = await scoped(pool, scope, async db => {
      await requireGuestLifetime(db, owner);
      const grant = (await db.query('SELECT status FROM commerce_grants WHERE subject=$1 AND client_id=$2', [owner.subject, owner.client])).rows[0];
      if (grant?.status !== 'active') throw new AppError('grant_inactive', 403);
      return activeCartId(db, owner);
    });
    if (!id) return null;
    const cart = await retailer.getCart(id, ownerKey(scope, owner));
    if (cart.status === 'active') return cart;
    await scoped(pool, scope, db => db.query(`UPDATE owned_resources SET state=$1 WHERE subject=$2 AND client_id=$3 AND kind='cart' AND retailer_id=$4`,
      [cart, owner.subject, owner.client, id]));
  }
  return null;
}

export async function syncCheckout(pool: Pool, scope: Scope, owner: CommerceOwner, checkoutId: string, retailer: RetailerCommerce) {
  const owned = await scoped(pool, scope, async db => {
    await requireGuestLifetime(db, owner);
    const grant = (await db.query('SELECT status FROM commerce_grants WHERE subject=$1 AND client_id=$2', [owner.subject, owner.client])).rows[0];
    if (grant?.status !== 'active') throw new AppError('grant_inactive', 403);
    return (await db.query(`SELECT operation_id,state,channel FROM owned_resources
      WHERE subject=$1 AND client_id=$2 AND kind='checkout' AND retailer_id=$3 AND expires_at>now()-interval '7 days'`, [owner.subject, owner.client, checkoutId])).rows[0];
  });
  if (!owned) throw new AppError('ownership_denied', 403);
  const key = ownerKey(scope, owner); const checkout = await retailer.getCheckout(checkoutId, key);
  if (checkout.cartId !== owned.state.cartId) throw new AppError('retailer_response_rejected', 502);
  const orderId = typeof checkout.orderId === 'string' ? checkout.orderId : undefined;
  const order = orderId ? await retailer.getOrder(orderId, key) : undefined;
  // A shop may lower an order paid on delivery after the checkout. Nothing ever makes it dearer.
  if (order && (order.checkoutId !== checkout.id || order.currency !== checkout.currency || (order.stage ? Number(order.total) > Number(checkout.total) : order.total !== checkout.total)))
    throw new AppError('retailer_response_rejected', 502);
  await scoped(pool, scope, async db => {
    await db.query(`UPDATE owned_resources SET state=$1 WHERE subject=$2 AND client_id=$3 AND kind='checkout' AND retailer_id=$4`,
    [checkout, owner.subject, owner.client, checkoutId]);
    if (orderId && order) await db.query(`INSERT INTO owned_resources(tenant_id,environment,subject,client_id,kind,retailer_id,operation_id,expires_at,state,channel)
      VALUES($1,$2,$3,$4,'order',$5,$6,now()+interval '7 days',$7,$8) ON CONFLICT(tenant_id,environment,kind,retailer_id)
      DO UPDATE SET state=excluded.state`, [scope.tenant, scope.environment, owner.subject, owner.client, orderId, owned.operation_id, order, owned.channel]);
    if (checkout.status === 'completed' && order) await recordConfirmedOrder(db, scope, order, owned.channel, checkout.seller);
  });
  return { checkout, ...(order ? { order } : {}) };
}
