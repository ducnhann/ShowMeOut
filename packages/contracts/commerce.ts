import { z } from 'zod';
import { CodStageSchema } from './cod-orders.ts';

const base = z.object({ operationId: z.string().uuid(), ownerKey: z.string().min(1).max(200) });
const lines = z.array(z.object({ variantId: z.string().min(1).max(120), quantity: z.number().int().min(1).max(20) }).strict()).max(50);
const cartMutation = base.extend({ cartId: z.string().uuid(), expectedRevision: z.number().int().positive() });
const codes = z.array(z.string().trim().min(1).max(40)).max(10);
// A marketplace seller (snapshot nguoi_ban.ma); lines without one belong to the retailer's own store.
export const defaultSeller = { id: 'store', name: 'ShowMeOut demo retailer' } as const;
export const SellerIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const seller = z.object({ id: SellerIdSchema, name: z.string().min(1).max(120) }).strict();

export const RetailerOperationSchema = z.discriminatedUnion('type', [
  base.extend({ type: z.literal('create_cart'), items: lines, codes: codes.optional() }).strict(),
  cartMutation.extend({ type: z.literal('replace_cart'), items: lines, codes: codes.optional() }).strict(),
  cartMutation.extend({ type: z.literal('set_vouchers'), codes: z.array(z.string().trim().min(1).max(40)).max(10) }).strict(),
  cartMutation.extend({ type: z.literal('cancel_cart') }).strict(),
  cartMutation.extend({ type: z.literal('create_checkout'), buyerSubject: z.string().min(1).max(200).optional(),
    // Checks out only this seller's lines; without it, the seller of the cart's first line is checked out.
    sellerId: SellerIdSchema.optional(),
    // Where the shopper is talking to an assistant. Only kept with the order.
    channel: z.string().max(40).optional() }).strict(),
  // returnToCart: put the checkout's lines back in the shopper's open cart (or a new one) instead of dropping them.
  base.extend({ type: z.literal('cancel_checkout'), checkoutId: z.string().uuid(), expectedRevision: z.number().int().positive(),
    returnToCart: z.literal(true).optional() }).strict(),
  base.extend({ type: z.literal('update_checkout'), checkoutId: z.string().uuid(), expectedRevision: z.number().int().positive(), items: lines, codes: codes.optional() }).strict(),
]);
export type RetailerOperation = z.infer<typeof RetailerOperationSchema>;
const money = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const currency = z.literal('VND');
const timestamp = z.string().datetime({ offset: true }).refine(value => Number.isFinite(Date.parse(value)), 'invalid_timestamp');
export const RetailerCartSchema = z.object({
  id: z.string().uuid(), status: z.enum(['active', 'canceled', 'checked_out']), revision, currency,
  items: z.array(z.object({ variantId: z.string().min(1).max(120), title: z.string().min(1),
    quantity: z.number().int().min(1).max(20), unitPrice: money }).strict()).max(50),
  vouchers: z.array(z.object({ code: z.string().min(1).max(40), status: z.enum(['accepted', 'rejected']),amount:money.optional() }).strict()).max(10),
  // Automatic bundle promotions included in discount; absent from retailers that have none.
  promotions: z.array(z.object({ code: z.string().regex(/^[A-Z0-9_]{1,40}$/), title: z.string().min(1).max(120),
    amount: money.min(1) }).strict()).max(10).optional(),
  subtotal: money, discount: money, total: money,
}).strict().refine(cart => new Set(cart.items.map(line => line.variantId)).size === cart.items.length &&
  (cart.promotions ?? []).reduce((sum, promotion) => sum + promotion.amount, 0) <= cart.discount &&
  new Set(cart.vouchers.map(voucher => voucher.code)).size === cart.vouchers.length &&
  (!cart.vouchers.some(v=>v.amount!==undefined)||cart.vouchers.every(v=>v.status==='accepted'?v.amount!==undefined:v.amount===undefined)&&
    cart.vouchers.reduce((sum,v)=>sum+(v.amount??0),0)+(cart.promotions??[]).reduce((sum,p)=>sum+p.amount,0)===cart.discount) &&
  cart.items.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0) === cart.subtotal &&
  cart.discount <= cart.subtotal && cart.total === cart.subtotal - cart.discount, 'inconsistent_cart');
export const RetailerCheckoutSchema = z.object({
  id: z.string().uuid(), cartId: z.string().uuid(), status: z.enum(['requires_buyer', 'canceled', 'completed']),
  revision, currency, total: money, expiresAt: timestamp, cart: RetailerCartSchema.optional(),
  continueUrl: z.string().url().optional(), orderId: z.string().uuid().optional(),
  // The seller whose lines this checkout holds, and the open cart they were split from (when the cart had other sellers too).
  seller: seller.optional(), sourceCartId: z.string().uuid().optional(),
  // The page sends the shop a request, and the buyer pays on delivery (ADR 0016). Absent when the page confirms the order itself.
  payOnDelivery: z.literal(true).optional(),
}).strict().refine(checkout => (!checkout.cart || (checkout.cart.id === checkout.cartId &&
  checkout.cart.status === 'checked_out' && checkout.cart.items.length > 0 &&
  checkout.cart.currency === checkout.currency && checkout.cart.total === checkout.total)) &&
  (checkout.status === 'completed' || !checkout.orderId), 'inconsistent_checkout');
export const RetailerOrderSchema = z.object({
  id: z.string().uuid(), checkoutId: z.string().uuid(), status: z.enum(['placed', 'canceled']),
  // total is the goods, as in its checkout. An order paid on delivery also has a stage, the short code its emails show and its delivery
  // fee, and its total can become lower than the checkout's when the shop cannot send everything.
  revision, currency, total: money, created_at: timestamp, stage: CodStageSchema.optional(), code: z.string().max(20).optional(), shippingFee: money.optional(),
}).strict();
// Orders paid on delivery whose stage changed, for ShowMeOut's own reports: no recipient and no items.
export const CodChangesSchema = z.object({ changes: z.array(z.object({ change: z.number().int().positive(), order: RetailerOrderSchema,
  seller: z.object({ id: z.string().max(64), name: z.string().max(120) }).strict() }).strict()).max(200) }).strict();
export const RetailerOutcomeSchema = z.union([
  z.object({ status: z.literal('failed_confirmed'), error: z.string().regex(/^[a-z][a-z0-9_]{0,119}$/) }).strict(),
  z.object({ status: z.literal('succeeded'), cart: RetailerCartSchema }).strict(),
  // cart: on a canceled checkout, the open cart its lines went back to.
  z.object({ status: z.literal('succeeded'), checkout: RetailerCheckoutSchema, cart: RetailerCartSchema.optional() }).strict(),
]);
