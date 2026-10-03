import { z } from 'zod';

const base = z.object({ operationId: z.string().uuid(), ownerKey: z.string().min(1).max(200) });
const lines = z.array(z.object({ variantId: z.string().min(1).max(120), quantity: z.number().int().min(1).max(20) }).strict()).max(50);
const cartMutation = base.extend({ cartId: z.string().uuid(), expectedRevision: z.number().int().positive() });
const codes = z.array(z.string().trim().min(1).max(40)).max(10);

export const RetailerOperationSchema = z.discriminatedUnion('type', [
  base.extend({ type: z.literal('create_cart'), items: lines, codes: codes.optional() }).strict(),
  cartMutation.extend({ type: z.literal('replace_cart'), items: lines, codes: codes.optional() }).strict(),
  cartMutation.extend({ type: z.literal('set_vouchers'), codes: z.array(z.string().trim().min(1).max(40)).max(10) }).strict(),
  cartMutation.extend({ type: z.literal('cancel_cart') }).strict(),
  cartMutation.extend({ type: z.literal('create_checkout'), buyerSubject: z.string().min(1).max(200).optional() }).strict(),
  base.extend({ type: z.literal('cancel_checkout'), checkoutId: z.string().uuid(), expectedRevision: z.number().int().positive() }).strict(),
  base.extend({ type: z.literal('update_checkout'), checkoutId: z.string().uuid(), expectedRevision: z.number().int().positive(), items: lines, codes: codes.optional() }).strict(),
]);
export type RetailerOperation = z.infer<typeof RetailerOperationSchema>;
export const RetailerOutcomeSchema = z.object({ status: z.enum(['succeeded', 'failed_confirmed']) }).passthrough();
