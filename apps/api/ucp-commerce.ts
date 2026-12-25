import { guestOwner, admitShopping, ucpGuestClient, shoppingLock } from './guest-shopping.ts';
import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { Scope } from '../../packages/contracts/catalog.ts';
import { AppError } from '../../packages/contracts/errors.ts';
import { CodStageSchema, codReview, stageInChat } from '../../packages/contracts/cod-orders.ts';
import { commerceResponseValidator, requestSchema } from '../../packages/contracts/ucp/commerce.ts';
import { ucpValidator } from '../../packages/contracts/ucp/validate.ts';
import { getCatalogItem, listCatalogItems } from './catalog.ts';
import { scoped } from './db.ts';
import { executeOperation, getOperation, prepareOperation, provisionCommerceGrant, readCart, readActiveCart, syncCheckout,
  type CommerceOwner, type RetailerCommerce, type RetailerIntent } from './operations.ts';
import type { Principal } from './auth.ts';
import type { UcpConfig } from './ucp.ts';

const version = '2026-08-25';
const uuid = z.string().uuid();
const operationId = (value: string) => {
  const bytes = createHash('sha256').update(value).digest(); bytes[6] = (bytes[6]! & 15) | 80; bytes[8] = (bytes[8]! & 63) | 128;
  const hex = bytes.subarray(0, 16).toString('hex'); return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
};
type Config = { retailer: RetailerCommerce; buyerSubject?: string; clients?: string[] };
type Row = Record<string, any>;

export function registerUcpCommerce(app: FastifyInstance, pool: Pool, scope: Scope, origin: string, ucp: UcpConfig,
  config: Config, authenticate: (authorization: string | undefined, scope: string) => Promise<Principal>, guest = false) {
  const validators = ucpValidator();
  const validated = new Map<string, ReturnType<Awaited<typeof validators>['compile']>>();
  const platform = ucp.platformProfile as { ucp?: { version?: string; capabilities?: Record<string, { version: string }[]>; services?: Record<string, { version: string; transport: string }[]> } };
  const negotiated = (name: string) => platform.ucp?.capabilities?.[name]?.some(entry => entry.version === version);
  const discount = Boolean(negotiated('dev.ucp.shopping.discount'));
  const authorize = async (request: FastifyRequest, method: 'GET' | 'POST' | 'PUT', kind: 'cart' | 'checkout') => {
    const owner = guest ? await guestOwner(pool, scope, ucpGuestClient(ucp.platformProfileUrl), request.headers['x-shopping-session']) : await authenticate(request.headers.authorization, 'commerce:write');
    if (!guest && (owner.subject !== config.buyerSubject || !config.clients?.includes(owner.client))) throw new AppError('commerce_client_denied', 403);
    if (!guest) await provisionCommerceGrant(pool, scope, owner);
    if (guest) await admitShopping(pool, scope, request.ip, owner.client, method === 'GET' ? 'request' : 'write', owner);
    await scoped(pool, scope, async db => {
      if ((await db.query('SELECT status FROM commerce_grants WHERE subject=$1 AND client_id=$2', [owner.subject, owner.client])).rows[0]?.status !== 'active')
        throw new AppError('grant_inactive', 403);
    });
    if (request.headers['ucp-agent'] !== `profile="${ucp.platformProfileUrl}"` || platform.ucp?.version !== version ||
      !platform.ucp.services?.['dev.ucp.shopping']?.some(entry => entry.version === version && entry.transport === 'rest') ||
      !negotiated(`dev.ucp.shopping.${kind}`)) throw new AppError('unsupported_platform');
    uuid.parse(request.headers['request-id']);
    if (!(await validators).getSchema('https://ucp.dev/schemas/ucp.json#/$defs/platform_schema')!(platform.ucp)) throw new AppError('unsupported_platform');
    return { ...owner, channel: 'web_agent' as const };
  };
  const currentCheckout = async (owner: CommerceOwner, id: string): Promise<Row> => {
    const { checkout, order } = await syncCheckout(pool, scope, owner, id, config.retailer);
    return { ...checkout, ...(order ? { order } : {}) };
  };
  const render = async (kind: 'cart' | 'checkout', owner: CommerceOwner, resource: Row, messages: Row[] = []) => {
    const ajv = await validators;
    const cart = kind === 'cart' ? resource : resource.cart ?? await readCart(pool, scope, owner, resource.cartId, config.retailer);
    const catalog = await listCatalogItems(pool, scope);
    const lines = (cart.items as Row[]).map((line, index) => ({ id: String(index + 1),
      item: { id: catalog.find(item => item.retailerVariantId === line.variantId)?.id ?? line.variantId, title: line.title, price: line.unitPrice },
      // ShowMeOut extension: the seller of the line, so a client can split the bill into one checkout per seller.
      ...((seller => seller ? { seller: { id: seller.id, name: seller.name } } : {})(catalog.find(item => item.retailerVariantId === line.variantId)?.seller)),
      quantity: line.quantity, totals: [{ type: 'subtotal', amount: line.unitPrice * line.quantity }, { type: 'total', amount: line.unitPrice * line.quantity }] }));
    const capabilities = [`dev.ucp.shopping.${kind}`, ...(discount ? ['dev.ucp.shopping.discount'] : []),
      ...(kind === 'checkout' && negotiated('dev.ucp.shopping.cart') ? ['dev.ucp.shopping.cart'] : [])];
    const feedback = (cart.vouchers as Row[]).filter(entry => entry.status === 'rejected').map(entry => ({ type: 'warning',
      code: 'discount_code_not_applied', content: `Discount code ${entry.code} was rejected by the retailer.` }));
    const status = resource.status === 'completed' ? 'completed' : resource.status === 'canceled' ? 'canceled' :
      resource.expiresAt && new Date(resource.expiresAt) <= new Date() ? 'incomplete' : 'requires_escalation';
    const retailerOrigin = resource.continueUrl ? new URL(resource.continueUrl).origin : origin;
    const response: Row = { ucp: { version, status: 'success', capabilities: Object.fromEntries(capabilities.map(name => [name, [{ version }]])),
      ...(kind === 'checkout' ? { payment_handlers: {} } : {}) }, id: resource.id, line_items: lines, currency: cart.currency,
      totals: [{ type: 'subtotal', amount: cart.subtotal }, ...(Number(cart.discount) > 0 ? [{ type: 'discount', amount: -Number(cart.discount) }] : []), { type: 'total', amount: cart.total }],
      messages: [...messages, ...feedback, ...(kind === 'cart' && resource.status !== 'active' ? [{ type: 'info',
        code: `cart_${resource.status}`, content: `This cart is ${resource.status}. Create a new cart to shop again.` }] : [])],
      // The retailer discount is its automatic bundle promotions plus the accepted voucher (the remainder).
      ...(discount ? { discounts: { codes: (cart.vouchers as Row[]).map(entry => entry.code), applied: [
        ...((cart.promotions ?? []) as Row[]).map(entry => ({ title: entry.title, amount: entry.amount, automatic: true })),
        ...(cart.vouchers as Row[]).filter(entry => entry.status === 'accepted').map(entry => ({ code: entry.code, title: entry.code,
          amount: entry.amount ?? cart.discount - ((cart.promotions ?? []) as Row[]).reduce((sum: number, promotion) => sum + promotion.amount, 0) }))] } } : {}) };
    if (kind === 'checkout') {
      Object.assign(response, { status, links: [{ type: 'privacy_policy', url: `${retailerOrigin}/policies/privacy` },
        { type: 'terms_of_service', url: `${retailerOrigin}/policies/terms` }], expires_at: new Date(resource.expiresAt).toISOString() });
      if (status === 'requires_escalation') {
        response.continue_url = resource.continueUrl;
        response.messages.push({ type: 'error', code: 'buyer_review_required', content: resource.payOnDelivery ? codReview[0] :
          'Confirm this synthetic order on the retailer page. No payment is collected or processed.', severity: 'requires_buyer_review' });
        if (!response.continue_url) throw new AppError('checkout_handoff_unavailable', 503);
      }
      if (status === 'incomplete') response.messages.push({ type: 'error', code: 'checkout_expired',
        content: 'This checkout has expired. Start a new cart.', severity: 'unrecoverable' });
      if (resource.orderId) response.order = { id: resource.orderId, ...(resource.order?.code ? { label: resource.order.code } : {}), permalink_url: `${retailerOrigin}/orders/${resource.orderId}` };
      const stage = CodStageSchema.safeParse(resource.order?.stage).data;
      if (status === 'completed') response.messages.push(stage ? { type: 'info', code: `cod_${stage}`, content: stageInChat[stage].about[0] } :
        { type: 'info', code: 'order_placed_unpaid', content: 'Synthetic order placed. No payment was collected or processed.' });
      // Delivery depends on the address, and the shop may have lowered the order since the checkout: only the order knows both.
      if (resource.order?.shippingFee !== undefined) response.totals = [...response.totals.slice(0, -1),
        ...(resource.order.total < cart.total ? [{ type: 'items_discount', amount: resource.order.total - cart.total }] : []),
        { type: 'fulfillment', amount: resource.order.shippingFee }, { type: 'total', amount: resource.order.total + resource.order.shippingFee }];
    }
    const validate = commerceResponseValidator(ajv, kind, discount);
    if (!validate(response)) throw new Error(`Invalid locked commerce response: ${JSON.stringify(validate.errors)}`);
    return response;
  };
  app.get('/ucp/active-cart', async (request, reply) => {
    const owner = await authorize(request, 'GET', 'cart');
    const cart = await readActiveCart(pool, scope, owner, config.retailer);
    if (!cart) return { cart: null };
    reply.header('etag', '"' + cart.revision + '"');
    return { cart: await render('cart', owner, cart) };
  });
  for (const kind of ['cart', 'checkout'] as const) {
    const base = kind === 'cart' ? '/ucp/carts' : '/ucp/checkout-sessions';
    for (const [method, suffix, action] of [
      ['POST', '', 'create'], ['GET', '/:id', 'read'], ['PUT', '/:id', 'update'], ['POST', '/:id/cancel', 'cancel'],
      ...(kind === 'checkout' ? [['POST', '/:id/complete', 'complete']] : []),
    ] as const) {
      app.route({ method: method as 'GET' | 'POST' | 'PUT', url: base + suffix, handler: async (request, reply) => {
        const owner = await authorize(request, method as 'GET' | 'POST' | 'PUT', kind);
        const id = suffix ? uuid.parse((request.params as { id: string }).id) : undefined;
        const ajv = await validators;
        const body = request.body ?? {};
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError('invalid_request');
        if (action === 'cancel' && Object.keys(body as object).length) throw new AppError('invalid_request');
        if (['create','update','complete'].includes(action)) {
          const schemaKey = `${kind}:${action}:${discount}`;
          if (!validated.has(schemaKey)) validated.set(schemaKey, ajv.compile(requestSchema(ajv, kind, action as 'create' | 'update' | 'complete', discount)));
          if (!validated.get(schemaKey)!(body)) throw new AppError('invalid_request');
        }
        const input = body as Row;
        const convertingCart = kind === 'checkout' && action === 'create' && Boolean(input.cart_id);
        if ((!convertingCart && ['buyer','context','signals','attribution'].some(field => input[field] !== undefined)) ||
          (input.payment && Object.keys(input.payment).length)) throw new AppError('unsupported_field');
        // A checkout made from a cart the shopper built hands its items back to the cart when canceled. A direct checkout (line items
        // only, its cart made for it under the request's key) does not, so a platform that never uses carts is not left with one.
        const fromShopperCart = async (checkoutId: string) => scoped(pool, scope, async db => {
          const owned = (await db.query(`SELECT operation_id,state->>'cartId' AS cart FROM owned_resources WHERE subject=$1 AND client_id=$2 AND kind='checkout' AND retailer_id=$3`,
            [owner.subject, owner.client, checkoutId])).rows[0];
          if (!owned) return false;
          return !(await db.query(`SELECT 1 FROM owned_resources WHERE subject=$1 AND client_id=$2 AND kind='cart' AND retailer_id::text=$3 AND operation_id=$4`,
            [owner.subject, owner.client, owned.cart, operationId(`${owned.operation_id}:cart`)])).rowCount;
        });
        const load = async () => kind === 'cart' ? await readCart(pool, scope, owner, id!, config.retailer) :
          await currentCheckout(owner, id!);
        if (action === 'read') {
          const resource = await load(); reply.header('etag', '"' + resource.revision + '"');
          return render(kind, owner, resource);
        }
        const key = uuid.parse(request.headers['idempotency-key']);
        const path = request.url;
        const opId = operationId(`${scope.tenant}\0${scope.environment}\0${owner.subject}\0${owner.client}\0${key}`);
        const rawTag = request.headers['if-match'];
        let expectedRevision: number | undefined;
        if (rawTag !== undefined) {
          if (typeof rawTag !== 'string' || !/^"[1-9][0-9]{0,15}"$/.test(rawTag) || !Number.isSafeInteger(Number(rawTag.slice(1,-1))))
            throw new AppError('invalid_precondition', 400);
          expectedRevision = Number(rawTag.slice(1,-1));
        }
        const findRequest = () => scoped(pool, scope, async db => (await db.query('SELECT * FROM ucp_requests WHERE subject=$1 AND client_id=$2 AND key=$3', [owner.subject, owner.client, key])).rows[0]);
        let existing = await findRequest();
        const requiresRevision = guest && (Boolean(id) || convertingCart);
        if (!existing && requiresRevision) {
          if (expectedRevision === undefined) throw new AppError('precondition_required', 428);
          const reviewed = convertingCart ? await readCart(pool, scope, owner, uuid.parse(input.cart_id), config.retailer) : await load();
          if (reviewed.revision !== expectedRevision) {
            existing = await findRequest(); // An identical concurrent replay may have committed while the resource was read.
            if (!existing) throw new AppError('precondition_failed', 412);
          }
        }
        const cached = await scoped(pool, scope, async db => {
          await shoppingLock(db, scope);
          if (!(await db.query('SELECT 1 FROM ucp_requests WHERE subject=$1 AND client_id=$2 AND key=$3', [owner.subject, owner.client, key])).rowCount && Number((await db.query('SELECT count(*) FROM ucp_requests')).rows[0].count) >= 50000) throw new AppError('shopping_capacity_reached', 503);
          await db.query(`INSERT INTO ucp_requests(tenant_id,environment,subject,client_id,key,operation_id,method,path,input,expected_revision)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`, [scope.tenant, scope.environment, owner.subject, owner.client, key, opId, method, path, body, expectedRevision ?? null]);
          const row = (await db.query(`SELECT *,input=$4::jsonb AS same_input FROM ucp_requests WHERE subject=$1 AND client_id=$2 AND key=$3`,
            [owner.subject, owner.client, key, body])).rows[0];
          if (!row.same_input || row.method !== method || row.path !== path || (row.expected_revision === null ? undefined : Number(row.expected_revision)) !== expectedRevision)
            throw new AppError('idempotency_conflict', 409);
          if (Date.now() - new Date(row.created_at).getTime() > 7 * 86400000) throw new AppError('idempotency_expired', 409);
          return row;
        });
        if (cached.response) {
          if (cached.response_revision !== null) reply.header('etag', `"${cached.response_revision}"`);
          return reply.code(cached.http_status).send(cached.response);
        }
        const mappedLines = async () => {
          const raw = input.line_items as Row[];
          if (raw.length > 50) throw new AppError('invalid_line_items');
          const result = [];
          for (const line of raw) {
            if (line.quantity > 20 || line.parent_id || (line.item.quantity_unit &&
              (line.item.quantity_unit.unit !== 'C62' || (line.item.quantity_unit.scale ?? 0) !== 0))) throw new AppError('unsupported_quantity');
            const variant = await getCatalogItem(pool, scope, uuid.parse(line.item.id), 'web_agent');
            if (variant.buyAtShop) throw new AppError('buy_at_shop', 409);
            if (variant.saleBlocked) throw new AppError('shop_checkout_not_ready', 409);
            result.push({ variantId: variant.retailerVariantId, quantity: line.quantity });
          }
          return result;
        };
        const codes = (current?: Row) => z.array(z.string().trim().min(1).max(40)).max(10)
          .parse(input.discounts?.codes ?? current?.vouchers?.map((entry: Row) => entry.code) ?? []);
        const run = async (operation: string, intent: () => Promise<RetailerIntent>) => {
          try { await getOperation(pool, scope, owner, operation); }
          catch (error) {
            if (!(error instanceof AppError && error.code === 'operation_not_found')) throw error;
            await prepareOperation(pool, scope, owner, await intent(), operation, { singleCart: guest });
          }
          const result = await executeOperation(pool, scope, owner, operation, config.retailer, { singleCart: guest });
          if (result.state === 'unknown_outcome') throw new AppError('outcome_pending_retry_same_key', 503);
          if (result.state === 'expired') throw new AppError('request_expired', 409);
          return result.outcome as Row;
        };
        let resource: Row; let messages: Row[] = []; let httpStatus = action === 'create' ? 201 : 200;
        if (action === 'complete') resource = await load(); // Buyer confirmation is exclusively retailer-hosted.
        else {
          let createdCart: Row | undefined;
          if (input.seller_id !== undefined && !input.cart_id) throw new AppError('invalid_request');
        if (kind === 'checkout' && action === 'create' && !input.cart_id) {
            if (!input.line_items.length) throw new AppError('empty_checkout', 409);
            const cart = await run(operationId(`${opId}:cart`), async () => ({ type: 'create_cart', items: await mappedLines(), codes: codes() }));
            if (cart.status !== 'succeeded') throw new AppError(String(cart.error), 409);
            createdCart = cart.cart;
          }
          const outcome = await run(opId, async () => {
            if (kind === 'cart' && action === 'create') return { type: 'create_cart', items: await mappedLines(), codes: codes() };
            if (kind === 'checkout' && action === 'create') {
              const cart = createdCart ?? await readCart(pool, scope, owner, uuid.parse(input.cart_id), config.retailer);
              if (requiresRevision && expectedRevision === undefined) throw new AppError('precondition_required', 428);
              return { type: 'create_checkout', cartId: cart.id as string, expectedRevision: expectedRevision ?? cart.revision as number,
                ...(input.seller_id ? { sellerId: String(input.seller_id) } : {}) };
            }
            const current: Row = await load();
            if (requiresRevision && expectedRevision === undefined) throw new AppError('precondition_required', 428);
            const revision = expectedRevision ?? current.revision as number;
            if (kind === 'cart') return action === 'cancel' ? { type: 'cancel_cart', cartId: id!, expectedRevision: revision } :
              { type: 'replace_cart', cartId: id!, expectedRevision: revision, items: await mappedLines(), codes: codes(current) };
            return action === 'cancel' ? { type: 'cancel_checkout', checkoutId: id!, expectedRevision: revision, ...(await fromShopperCart(id!) ? { returnToCart: true as const } : {}) } :
              { type: 'update_checkout', checkoutId: id!, expectedRevision: revision, items: await mappedLines(), codes: codes(current.cart) };
          });
          if (outcome.status === 'succeeded') {
            resource = kind === 'cart' ? outcome.cart : await currentCheckout(owner, outcome.checkout.id);
            // A canceled checkout's lines went back to the shopper's open cart.
            if (kind === 'checkout' && action === 'cancel' && 'cart' in outcome && outcome.cart)
              messages = [{ type: 'info', code: 'items_returned_to_cart', content: 'Its items are back in your cart.' }];
          }
          else if (id) {
            resource = await load(); messages = [{ type: 'error', code: outcome.error, content: outcome.error, severity: 'recoverable' }];
          } else throw new AppError(String(outcome.error), 409);
        }
        const response = await render(kind, owner, resource!, messages);
        // First completed wire response wins under concurrent identical retries.
        const saved = await scoped(pool, scope, async db => (await db.query(`UPDATE ucp_requests SET response=COALESCE(response,$4),http_status=COALESCE(http_status,$5),response_revision=COALESCE(response_revision,$6)
          WHERE subject=$1 AND client_id=$2 AND key=$3 RETURNING response,http_status,response_revision`, [owner.subject, owner.client, key, response, httpStatus, resource!.revision])).rows[0]);
        reply.header('etag', `"${saved.response_revision}"`);
        return reply.code(saved.http_status).send(saved.response);
      } });
    }
  }
}
