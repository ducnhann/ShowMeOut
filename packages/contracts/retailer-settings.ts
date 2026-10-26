import {z} from 'zod';
export const ChannelSchema=z.enum(['claude','web_agent']);
export type Channel=z.infer<typeof ChannelSchema>;
const revision=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const ChannelPolicySchema=z.object({revision,channels:z.object({claude:z.boolean(),web_agent:z.boolean()}).strict()}).strict();
export type ChannelPolicy=z.infer<typeof ChannelPolicySchema>;
// Change history shows only an 8-character prefix of the operator hash, never the operator identity.
export const ChannelHistorySchema=z.object({history:z.array(z.object({revision,channels:ChannelPolicySchema.shape.channels,changedAt:z.string().datetime({offset:true}),actor:z.string().regex(/^[0-9a-f]{8}$/)}).strict()).max(20)}).strict();
export type ChannelHistory=z.infer<typeof ChannelHistorySchema>;
const total=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const measures={orderCount:total,orderAmountMinor:total};
export const SalesSchema=z.object({currency:z.literal('VND'),synthetic:z.literal(true),days:z.union([z.literal(7),z.literal(30),z.literal(90)]),from:z.string().datetime(),to:z.string().datetime(),...measures,pendingCount:total,
  byDay:z.array(z.object({day:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),...measures}).strict()).max(90),
  byChannel:z.array(z.object({channel:z.enum(['claude','web_agent','unknown']),...measures}).strict()).length(3),
  // Per shop (marketplace seller); orders recorded before shops were saved have sellerId null.
  // Checkout creation the retailer (or ShowMeOut) refused in the window: no checkout, no order.
  failedCheckoutCount:total.default(0),
  bySeller:z.array(z.object({sellerId:z.string().max(64).nullable(),sellerName:z.string().max(120).nullable(),...measures}).strict()).max(50).default([])}).strict();
export type Sales=z.infer<typeof SalesSchema>;
