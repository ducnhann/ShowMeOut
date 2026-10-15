import {z} from 'zod';
export const ChannelSchema=z.enum(['claude','web_agent']);
export type Channel=z.infer<typeof ChannelSchema>;
const revision=z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const ChannelPolicySchema=z.object({revision,channels:z.object({claude:z.boolean(),web_agent:z.boolean()}).strict()}).strict();
export type ChannelPolicy=z.infer<typeof ChannelPolicySchema>;
const total=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const measures={orderCount:total,orderAmountMinor:total};
export const SalesSchema=z.object({currency:z.literal('VND'),synthetic:z.literal(true),days:z.union([z.literal(7),z.literal(30),z.literal(90)]),from:z.string().datetime(),to:z.string().datetime(),...measures,pendingCount:total,
  byDay:z.array(z.object({day:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),...measures}).strict()).max(90),
  byChannel:z.array(z.object({channel:z.enum(['claude','web_agent','unknown']),...measures}).strict()).length(3)}).strict();
export type Sales=z.infer<typeof SalesSchema>;
