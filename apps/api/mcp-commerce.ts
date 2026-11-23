import { admitShopping, guestOwner, issueGuestSession } from './guest-shopping.ts';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Scope } from '../../packages/contracts/catalog.ts';
import { SellerIdSchema } from '../../packages/contracts/commerce.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { guestIdleMinutes } from '../../packages/contracts/guest-session.ts';
import { catalogLinesByRetailerVariant, getCatalogItem } from './catalog.ts';
import { enrichedViews, toolResult, viewTool } from './mcp-app.ts';
import { createHash } from 'node:crypto';
import { executeOperation, getOperation, listRecentOperations, operationInput, prepareOperation, readActiveCart, readCart, recoverOperation, syncCheckout,
  type RetailerCommerce, type RetailerIntent } from './operations.ts';

const line = z.object({ variantId: z.string().uuid(), quantity: z.number().int().min(1).max(20) }).strict();
const input = z.object({
  type: z.enum(['create_cart','replace_cart','set_vouchers','cancel_cart','create_checkout','cancel_checkout']),
  items: z.array(line).min(1).max(50).optional(), cartId: z.string().uuid().optional(),
  checkoutId: z.string().uuid().optional(), expectedRevision: z.number().int().positive().optional(),
  codes: z.array(z.string().trim().min(1).max(40)).max(10).optional(), sellerId: SellerIdSchema.optional(),
}).strict();
const id = z.object({ id: z.string().uuid() }).strict();

export function registerMcpCommerce(server: McpServer, pool: Pool, scope: Scope, retailer: RetailerCommerce, guestIp: string,
  onError?: (code: string) => void) {
  const sessionProof = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
  const sessionFields = { shoppingSession: sessionProof };
  const mutationSchema = input.extend({ ...sessionFields, operationId: z.string().uuid().optional() });
  const ownedSchema = id.extend(sessionFields);
  const recentSchema = z.object(sessionFields).strict();
  const ownerFor = async (args: { shoppingSession?: string }, write = false) => {
    const owner = await guestOwner(pool, scope, 'mcp', args.shoppingSession);
    await admitShopping(pool, scope, guestIp, 'mcp', write ? 'write' : 'request', owner);
    return { ...owner, channel: 'claude' as const };
  };
  const result = toolResult('commerce_unavailable', onError);
  const { cartView, checkoutView, operationView } = enrichedViews(ids => catalogLinesByRetailerVariant(pool, scope, ids));
  // Annotations describe the synthetic retailer as a closed domain. Only execute_mutation changes retailer state, and it can cancel.
  const read = { readOnlyHint: true, openWorldHint: false };
  const intentFor = async (raw: z.infer<typeof input>): Promise<RetailerIntent> => {
    const allowed = raw.type === 'create_cart' ? ['type','items'] : raw.type === 'cancel_checkout' ?
      ['type','checkoutId','expectedRevision'] : raw.type === 'replace_cart' ?
      ['type','cartId','expectedRevision','items'] : raw.type === 'set_vouchers' ?
      ['type','cartId','expectedRevision','codes'] : raw.type === 'create_checkout' ?
      ['type','cartId','expectedRevision','sellerId'] : ['type','cartId','expectedRevision'];
    if (Object.keys(raw).some(key => !allowed.includes(key))) throw new AppError('invalid_mutation_input');
    const lines = async () => {
      if (!raw.items?.length) throw new AppError('items_required');
      const mapped = [];
      for (const item of raw.items) {
        const variant = await getCatalogItem(pool, scope, item.variantId, 'claude');
        if (!variant.snapshotFresh || variant.availability !== 'in_stock') throw new AppError('variant_unavailable', 409);
        mapped.push({ variantId: variant.retailerVariantId, quantity: item.quantity });
      }
      return mapped;
    };
    if (raw.type === 'create_cart') return { type: raw.type, items: await lines() };
    if (raw.type === 'cancel_checkout') {
      if (!raw.checkoutId || !raw.expectedRevision) throw new AppError('checkout_revision_required');
      // A shopper on Claude always shops from a cart: a canceled checkout puts its items back there.
      return { type: raw.type, checkoutId: raw.checkoutId, expectedRevision: raw.expectedRevision, returnToCart: true };
    }
    if (!raw.cartId || !raw.expectedRevision) throw new AppError('cart_revision_required');
    if (raw.type === 'replace_cart') return { type: raw.type, cartId: raw.cartId, expectedRevision: raw.expectedRevision, items: await lines() };
    if (raw.type === 'set_vouchers') return { type: raw.type, cartId: raw.cartId, expectedRevision: raw.expectedRevision, codes: raw.codes ?? [] };
    if (raw.type === 'create_checkout') return { type: raw.type, cartId: raw.cartId, expectedRevision: raw.expectedRevision,
      ...(raw.sellerId ? { sellerId: raw.sellerId } : {}) };
    return { type: raw.type, cartId: raw.cartId, expectedRevision: raw.expectedRevision };
  };
  server.registerTool('start_shopping_session', {
    title: 'Start guest shopping', annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    description: 'Start anonymous shopping without a buyer login. Call this once per conversation, before the first search, and reuse the returned shoppingSession: keep it private and pass it to every later tool call, including search_products and get_product, so the shopping view and you work on one cart. Do not start another session while this one is valid: it ends after ' + guestIdleMinutes() + ' minutes without any shopping tool call, and its cart and checkouts are deleted then (start a new one only after shopping_session_expired). Buyer information is collected only on the retailer page. A cart ID alone grants no access.',
    inputSchema: z.object({}).strict(),
  }, () => result(() => issueGuestSession(pool, scope, 'mcp', guestIp)));
  server.registerTool('prepare_mutation', {
    title: 'Prepare cart or checkout change', annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    description: 'For guest shopping, pass the private shoppingSession returned by start_shopping_session to every commerce tool. Supply a stable operationId UUID to replay preparation after a lost response. Prepare one synthetic cart, voucher or checkout change. Use canonical variant UUIDs from search_products; no charge or order is placed here. Then call execute_mutation with the returned operation ID. A pending slot is reused for the same request and conflicts for a changed one. One session has at most one open cart: call get_active_cart first; when it returns a cart, add items with replace_cart (all existing lines plus the new ones, its revision as expectedRevision), otherwise create_cart. create_cart fails with active_cart_exists while a cart is open. A revision_conflict outcome means the cart changed: read get_active_cart again and retry. Checkout is per seller: when the cart holds lines from several sellers (seller.id on each line), call create_checkout once per seller with its sellerId; each checkout gets its own retailer page, and the lines of the other sellers stay in the open cart (with a new revision). Without sellerId, create_checkout checks out the seller of the first line. Vouchers live on the cart and carry into the checkout, so a code must be applied before create_checkout: when the shopper buys right away ("buy now") without opening the cart, ask once whether they have a discount code; if they give one, run set_vouchers with all codes already accepted on the cart plus the new one, on the revision the add returned, then create_checkout on the revision set_vouchers returned. If the retailer rejects the code, show the cart and let the shopper decide before checking out. replace_cart does not keep codes: apply them again with set_vouchers after changing lines.',
    inputSchema: mutationSchema,
  }, args => result(async () => {
    const owner = await ownerFor(args, true);
    const { shoppingSession: _session, operationId, ...mutation } = args;
    return prepareOperation(pool, scope, owner, await intentFor(mutation), operationId, { singleCart: true });
  }));
  // A checkout without a seller on a cart with several sellers: the retailer checks out the first seller, and the remaining
  // sellers are checked out here in turn, so one action gives every seller its own checkout and retailer page. Each follow-up
  // has an operation id derived from the first, so a retried execute_mutation finds and reuses them instead of sending more.
  const derivedId = (id: string, n: number) => {
    const bytes = createHash('sha256').update(`${id}:seller:${n}`).digest(); bytes[6] = (bytes[6]! & 15) | 80; bytes[8] = (bytes[8]! & 63) | 128;
    const hex = bytes.subarray(0, 16).toString('hex'); return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  };
  const checkoutEverySeller = async (owner: Awaited<ReturnType<typeof ownerFor>>, id: string, first: { state: string; outcome: unknown }) => {
    const outcome = first.outcome as { checkout?: { sourceCartId?: string } } | null;
    if (first.state !== 'succeeded' || !outcome?.checkout?.sourceCartId) return first;
    const input = await operationInput(pool, scope, owner, id);
    if (input?.type !== 'create_checkout' || input.sellerId) return first;
    const more = []; let last = outcome;
    for (let n = 1; n < 10 && last?.checkout?.sourceCartId; n++) {
      const next = derivedId(id, n);
      const known = await getOperation(pool, scope, owner, next).then(() => true, error => {
        if (error instanceof AppError && error.code === 'operation_not_found') return false; throw error; });
      if (!known) {
        const cart = await readCart(pool, scope, owner, input.cartId, retailer);
        if (cart.status !== 'active') break;
        await prepareOperation(pool, scope, owner, { type: 'create_checkout', cartId: input.cartId, expectedRevision: cart.revision as number }, next, { singleCart: true });
      }
      const step = await executeOperation(pool, scope, owner, next, retailer);
      more.push(step);
      if (step.state !== 'succeeded') break;
      last = step.outcome as typeof outcome;
    }
    // The last seller's checkout takes the open cart itself and comes back without its lines: read them for the view.
    for (const step of more) {
      const checkout = (step.outcome as { checkout?: { id: string; cart?: unknown } } | null)?.checkout;
      if (step.state === 'succeeded' && checkout && !checkout.cart)
        step.outcome = { ...(step.outcome as object), checkout: { ...checkout, cart: (await syncCheckout(pool, scope, owner, checkout.id, retailer)).checkout.cart } };
    }
    return { ...first, more };
  };
  server.registerTool('execute_mutation', {
    description: 'Execute a prepared synthetic operation once. If the result is unknown_outcome, use recover_mutation or recent_operations; never prepare a new operation to work around uncertainty. Creating a checkout returns a retailer-hosted continueUrl (the confirmation page of that seller) for buyer confirmation; a create_checkout without sellerId on a cart with several sellers checks out every seller and returns them all under more, each with its own continueUrl: give the shopper every link. A succeeded result already contains (and on supporting hosts displays) the updated cart or checkout, so do not call get_cart or get_checkout just to show it again.',
    title: 'Apply prepared change', annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    inputSchema: ownedSchema, ...viewTool,
  }, args => result(async () => {
    const owner = await ownerFor(args, true);
    return checkoutEverySeller(owner, args.id, await executeOperation(pool, scope, owner, args.id, retailer));
  }, operationView));
  server.registerTool('recover_mutation', {
    description: 'Look up the retailer outcome of an uncertain operation without sending another mutation.', inputSchema: ownedSchema,
    title: 'Recover uncertain change', annotations: read, ...viewTool,
  }, args => result(async () => { const owner = await ownerFor(args); await getOperation(pool, scope, owner, args.id); return recoverOperation(pool, scope, owner, args.id, retailer); }, operationView));
  server.registerTool('get_operation', { description: 'Read an owned operation and its last known outcome.', inputSchema: ownedSchema,
    title: 'Read operation', annotations: read }, args => result(async () => getOperation(pool, scope, await ownerFor(args), args.id)));
  server.registerTool('recent_operations', { description: 'List recent owned operations after a lost result or reconnect.', inputSchema: recentSchema,
    title: 'Recent operations', annotations: read }, args => result(async () => listRecentOperations(pool, scope, await ownerFor(args))));
  server.registerTool('get_active_cart', { description: 'Read the one open cart of this shopping session from the retailer (current revision, lines, authoritative total and vouchers), or cart: null when the session has none. Call it before adding items to decide between replace_cart and create_cart.',
    inputSchema: recentSchema, title: 'Show open cart', annotations: read, ...viewTool },
  args => result(async () => ({ cart: await readActiveCart(pool, scope, await ownerFor(args), retailer) }),
    async value => value.cart ? cartView(value.cart) : { v: 1, kind: 'cart' }));
  server.registerTool('get_cart', { description: 'Read an owned cart from the retailer, including its current revision, authoritative total and voucher feedback.', inputSchema: ownedSchema,
    title: 'Show cart', annotations: read, ...viewTool }, args => result(async () => readCart(pool, scope, await ownerFor(args), args.id, retailer), cartView));
  server.registerTool('get_checkout', { description: 'Poll an owned checkout and its retailer-confirmed order, if the buyer has completed the hosted flow. A prepared checkout is not an order.', inputSchema: ownedSchema,
    title: 'Checkout status', annotations: read, ...viewTool }, args => result(async () => syncCheckout(pool, scope, await ownerFor(args), args.id, retailer), checkoutView));
}
